import copy
import hashlib
import secrets
import datetime as dt
import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from pydantic import BaseModel, Field

from core.access import ensure_course_owner
from core.db import get_pool
from core.exam_lifecycle import lifecycle, timing
from core.ent_authoring import document_text, parse_tagged, export_document, assemble
from storage.local import storage, FileValidationError
from core.ent_review import answer_review, verified_points, saved_subject_scores
from fastapi.responses import Response
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED
from xml.sax.saxutils import escape
from core.deps import get_current_user, require_admin, require_student, require_teacher
from core.ent_rules import (COMBINATIONS, DURATION_SECONDS, RULES_VERSION, SUBJECT_LABELS,
                            blueprint, blueprint_metrics, question_issues, score_question,
                            subject_blueprint, validate_variant, variant_blueprint)

router = APIRouter(prefix="/ent-trial", tags=["ent-trial"])


def now():
    return dt.datetime.now(dt.timezone.utc)


def decoded(value):
    return json.loads(value) if isinstance(value, str) else value


class OptionIn(BaseModel):
    text: str = Field(max_length=2000)
    is_correct: bool = False


class PairIn(BaseModel):
    left_text: str = Field(max_length=1000)
    correct_option_position: int = Field(ge=0, le=3)


class QuestionIn(BaseModel):
    variant_id: int
    subject: str = Field(max_length=50)
    position: int = Field(ge=0, le=39)
    prompt: str = Field(max_length=10000)
    question_type: Literal["single_choice", "context", "matching", "multi_choice"]
    difficulty: Literal["A", "B", "C"] | None = None
    image_url: str = Field(default="", max_length=2000, pattern=r"^(https?://[^\s]+|/[^/\s][^\s]*|)$")
    image_file_id: int | None = None
    image_placement: Literal["before", "after", "marker"] = "after"
    image_width: int = Field(default=640, ge=120, le=1200)
    image_alt: str = Field(default="", max_length=500)
    context_mode: Literal["shared", "addendum", "override"] = "shared"
    context_override: str = Field(default="", max_length=30000)
    explanation: str = Field(default="", max_length=5000)
    options: list[OptionIn] = Field(max_length=6)
    matching_pairs: list[PairIn] = Field(default_factory=list, max_length=2)


class VariantIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=1000)
    combination: str = "infmat"
    exam_mode: Literal["full", "single"] = "full"
    single_subject: str | None = None


class TeacherVariantIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=1000)


class ContextIn(BaseModel):
    content: str = Field(max_length=30000)


class AccessIn(BaseModel):
    variant_id: int
    target_type: Literal["current_students", "global", "group", "student"]
    group_id: int | None = None
    group_ids: list[int] = Field(default_factory=list, max_length=1000)
    opens_at: dt.datetime | None = None
    student_id: int | None = None
    student_ids: list[int] = Field(default_factory=list)
    expires_at: dt.datetime | None = None
    extra_time_minutes: Literal[0, 40] = 0
    camera_required: bool = True
    max_attempts: int = Field(default=1, ge=1, le=100)


class AnswerIn(BaseModel):
    question_id: int
    selected_option_id: int | None = None
    selected_option_ids: list[int] = Field(default_factory=list, max_length=6)
    matching_answer: dict[str, int | str] = Field(default_factory=dict, max_length=10)


class AnswersIn(BaseModel):
    session_id: str | None = Field(default=None, max_length=100)
    proctor_token: str | None = Field(default=None, max_length=100)
    answers: list[AnswerIn] = Field(default_factory=list, max_length=200)
    revision: int = Field(ge=0)


class ProctorActivateIn(BaseModel):
    session_id: str = Field(min_length=16, max_length=100)
    camera_active: bool
    screen_active: bool
    fullscreen: bool


class ProctorEventIn(BaseModel):
    proctor_token: str | None = Field(default=None, max_length=100)
    session_id: str = Field(min_length=16, max_length=100)
    event_type: Literal["heartbeat", "absence_start", "absence_end", "tab_hidden", "window_blur", "fullscreen_exit", "camera_stopped", "screen_share_stopped", "copy", "cut", "paste", "context_menu", "forbidden_shortcut"]
    details: dict = Field(default_factory=dict)


async def variant_or_404(conn, variant_id, lock=False):
    row = await conn.fetchrow("SELECT * FROM ent_variants WHERE id=$1" + (" FOR UPDATE" if lock else ""), variant_id)
    if not row:
        raise HTTPException(404, "Вариант табылмады")
    return row


async def managed_variant_or_404(conn, variant_id: int, user: dict, lock: bool = False):
    """Admins manage every variant; teachers only single-subject variants attached to their own course."""
    variant = await variant_or_404(conn, variant_id, lock)
    if user["role"] == "admin":
        return variant
    if variant["exam_mode"] != "single" or not variant["course_id"]:
        raise HTTPException(status_code=403, detail="Бұл вариантты редакциялауға рұқсат жоқ")
    allowed = await conn.fetchval(
        """SELECT EXISTS(
            SELECT 1 FROM courses
            WHERE id=$1 AND teacher_id=$2
        )""",
        variant["course_id"],
        user["id"],
    )
    if not allowed:
        raise HTTPException(status_code=403, detail="Бұл вариантты редакциялауға рұқсат жоқ")
    return variant


def rules_for_variant(variant):
    return variant_blueprint(variant["combination"], variant.get("exam_mode", "full"), variant.get("single_subject"))


async def load_questions(conn, variant_id=None, attempt_id=None):
    # Legacy attempts retain original question membership; load children in bulk.
    rows = await conn.fetch("SELECT q.* FROM ent_questions q WHERE " +
        ("q.id IN (SELECT question_id FROM ent_trial_answers WHERE attempt_id=$1)" if attempt_id else "q.variant_id=$1") +
        " ORDER BY q.subject,q.position,q.id", attempt_id or variant_id)
    ids = [r["id"] for r in rows]
    options = await conn.fetch("SELECT * FROM ent_options WHERE question_id=ANY($1::bigint[]) ORDER BY position,id", ids)
    pairs = await conn.fetch("SELECT * FROM ent_matching_pairs WHERE question_id=ANY($1::bigint[]) ORDER BY position,id", ids)
    result = []
    for row in rows:
        q = dict(row)
        q.pop("created_at", None)
        q["options"] = [dict(o) for o in options if o["question_id"] == q["id"]]
        q["matching_pairs"] = [dict(p) for p in pairs if p["question_id"] == q["id"]]
        result.append(q)
    return result


async def content(conn, variant):
    qs = await load_questions(conn, variant["id"])
    contexts = [dict(c) for c in await conn.fetch("SELECT * FROM ent_contexts WHERE variant_id=$1 ORDER BY subject,start_position", variant["id"])]
    return qs, contexts, validate_variant(variant["combination"], qs, contexts,
                                          variant.get("exam_mode", "full"), variant.get("single_subject"))


async def content_many(conn, variants):
    variant_ids = [variant["id"] for variant in variants]
    if not variant_ids:
        return {}
    question_rows = await conn.fetch(
        "SELECT q.* FROM ent_questions q WHERE q.variant_id = ANY($1::bigint[]) ORDER BY q.variant_id,q.subject,q.position,q.id",
        variant_ids,
    )
    question_ids = [question["id"] for question in question_rows]
    option_rows = await conn.fetch(
        "SELECT * FROM ent_options WHERE question_id = ANY($1::bigint[]) ORDER BY question_id,position,id",
        question_ids,
    ) if question_ids else []
    pair_rows = await conn.fetch(
        "SELECT * FROM ent_matching_pairs WHERE question_id = ANY($1::bigint[]) ORDER BY question_id,position,id",
        question_ids,
    ) if question_ids else []
    context_rows = await conn.fetch(
        "SELECT * FROM ent_contexts WHERE variant_id = ANY($1::bigint[]) ORDER BY variant_id,subject,start_position",
        variant_ids,
    )
    options_by_question: dict[int, list[dict]] = {}
    pairs_by_question: dict[int, list[dict]] = {}
    questions_by_variant: dict[int, list[dict]] = {}
    contexts_by_variant: dict[int, list[dict]] = {}
    for option in option_rows:
        options_by_question.setdefault(option["question_id"], []).append(dict(option))
    for pair in pair_rows:
        pairs_by_question.setdefault(pair["question_id"], []).append(dict(pair))
    for question in question_rows:
        item = dict(question)
        item.pop("created_at", None)
        item["options"] = options_by_question.get(question["id"], [])
        item["matching_pairs"] = pairs_by_question.get(question["id"], [])
        questions_by_variant.setdefault(question["variant_id"], []).append(item)
    for context in context_rows:
        contexts_by_variant.setdefault(context["variant_id"], []).append(dict(context))
    result = {}
    for variant in variants:
        qs = questions_by_variant.get(variant["id"], [])
        contexts = contexts_by_variant.get(variant["id"], [])
        result[variant["id"]] = (qs, contexts, validate_variant(
            variant["combination"], qs, contexts,
            variant.get("exam_mode", "full"), variant.get("single_subject"),
        ))
    return result


async def ready_content(conn, variant):
    qs, contexts, validation = await content(conn, variant)
    if not validation["ready"]:
        raise HTTPException(409, "Вариант ҰБТ құрылымына сәйкес емес. Редактордағы барлық ескертуді түзетіңіз.")
    return qs, contexts


def make_snapshot(variant, questions, contexts):
    result = []
    rules = rules_for_variant(variant)
    metrics = blueprint_metrics(rules)
    for subject, rule in rules.items():
        for slot in rule["slots"]:
            q = copy.deepcopy(next(q for q in questions if q["subject"] == subject and q["position"] == slot["position"]))
            q["question_id"] = q.pop("id")
            q["max_points"] = slot["max_points"]
            shared = next((c["content"] for c in contexts if c["subject"] == subject and c["start_position"] == slot["context_start"]), "")
            override = q.get("context_override", "").strip()
            mode = q.get("context_mode", "shared")
            q["context_text"] = override if mode == "override" else (f"{shared}\n\n{override}".strip() if mode == "addendum" else shared)
            for pair in q["matching_pairs"]:
                option = q["options"][pair["correct_option_position"]]
                pair["correct_option_id"], pair["right_text"] = option["id"], option["text"]
            result.append(q)
    return {"version": RULES_VERSION, "title": variant["title"], "questions": result,
            "subjects": list(rules), "exam_mode": variant.get("exam_mode", "full"),
            "single_subject": variant.get("single_subject"), **metrics}


async def ensure_snapshot(conn, attempt):
    if attempt["snapshot"] is not None:
        return dict(attempt)
    qs = await load_questions(conn, attempt_id=attempt["id"])
    answers = {r["question_id"]: r for r in await conn.fetch("SELECT * FROM ent_trial_answers WHERE attempt_id=$1", attempt["id"])}
    responses = {}
    for q in qs:
        qid = q.pop("id")
        q["question_id"] = qid
        a = answers[qid]
        matching = decoded(a["matching_answer"])
        if q["question_type"] == "matching":
            q["legacy_matching"] = True
            q["options"] = [{"id": -(i + 1), "text": text} for i, text in enumerate(sorted({p["right_text"] for p in q["matching_pairs"]}))]
            ids = {o["text"]: o["id"] for o in q["options"]}
            for p in q["matching_pairs"]:
                p["correct_option_id"] = ids[p["right_text"]]
            matching = {k: ids[v] for k, v in matching.items() if v in ids}
        if attempt["status"] == "submitted":
            q["legacy_points_earned"] = float(a["points_earned"])
        responses[str(qid)] = {"selected_option_id": a["selected_option_id"], "selected_option_ids": list(a["selected_option_ids"]), "matching_answer": matching}
    snapshot = {"version": "legacy", "title": "Бұрынғы формат", "questions": qs}
    return dict(await conn.fetchrow("UPDATE ent_trial_attempts SET snapshot=$2::jsonb,responses=$3::jsonb WHERE id=$1 RETURNING *", attempt["id"], json.dumps(snapshot), json.dumps(responses)))


async def freeze_legacy(conn, variant_id):
    rows = await conn.fetch("""SELECT * FROM ent_trial_attempts WHERE snapshot IS NULL AND
        (variant_id=$1 OR id IN (SELECT a.attempt_id FROM ent_trial_answers a JOIN ent_questions q ON q.id=a.question_id WHERE q.variant_id=$1))
        ORDER BY id FOR UPDATE""", variant_id)
    for row in rows:
        await ensure_snapshot(conn, row)


@router.get("/rules")
async def get_rules(user: dict = Depends(get_current_user)):
    return {"version": RULES_VERSION, "duration_seconds": DURATION_SECONDS, "combinations": COMBINATIONS,
            "subject_labels": SUBJECT_LABELS, "blueprints": {key: blueprint(key) for key in COMBINATIONS},
            "single_subjects": {key: subject_blueprint(key) for key in SUBJECT_LABELS}}


@router.get("/variants")
async def list_variants(user: dict = Depends(require_admin)):
    pool = await get_pool()
    items = []
    async with pool.acquire() as conn:
        rows = await conn.fetch("SELECT * FROM ent_variants ORDER BY created_at DESC")
        contents = await content_many(conn, rows)
        participants = {r["variant_id"]: r["count"] for r in await conn.fetch(
            "SELECT variant_id,count(DISTINCT student_id) count FROM ent_trial_attempts GROUP BY variant_id"
        )}
        for row in rows:
            qs, _, validation = contents[row["id"]]
            slots = {(subject, slot["position"]) for subject, rule in rules_for_variant(row).items() for slot in rule["slots"]}
            filled = len(slots & {(q["subject"], q["position"]) for q in qs})
            items.append({**dict(row), "filled_count": filled, "participant_count": participants.get(row["id"], 0), **{k: value for k, value in validation.items() if k != "issues"}, "issue_count": len(validation["issues"])})
    return {"items": items}


@router.post("/admin/variants")
async def create_ent_variant(data: VariantIn, user: dict = Depends(require_admin)):
    if (data.combination not in COMBINATIONS or not data.title.strip() or
            (data.exam_mode == "single" and data.single_subject not in SUBJECT_LABELS)):
        raise HTTPException(422, "Вариант атауы мен дұрыс пәндер комбинациясы қажет")
    pool = await get_pool()
    vid = await pool.fetchval("""INSERT INTO ent_variants(title,description,combination,exam_mode,single_subject,created_by_id)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id""", data.title.strip(), data.description, data.combination,
        data.exam_mode, data.single_subject if data.exam_mode == "single" else None, user["id"])
    return {"ok": True, "id": vid}


@router.patch("/admin/variants/{variant_id}")
async def update_ent_variant(variant_id: int, data: VariantIn, user: dict = Depends(require_admin)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        v = await variant_or_404(conn, variant_id, True)
        if (data.combination, data.exam_mode, data.single_subject if data.exam_mode == "single" else None) != (
                v["combination"], v["exam_mode"], v["single_subject"]):
            raise HTTPException(409, "Тест түрін немесе пәндерін өзгерту үшін жаңа вариант жасаңыз")
        if not data.title.strip():
            raise HTTPException(422, "Вариант атауы қажет")
        await conn.execute("UPDATE ent_variants SET title=$2,description=$3 WHERE id=$1", variant_id, data.title.strip(), data.description)
    return {"ok": True}


@router.post("/admin/variants/{variant_id}/duplicate")
async def duplicate_ent_variant(variant_id: int, user: dict = Depends(require_admin)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await variant_or_404(conn,variant_id,True)
        new_id = await conn.fetchval("""INSERT INTO ent_variants(title,description,combination,exam_mode,single_subject,course_id,created_by_id)
            SELECT left(title,190)||' (көшірме)',description,combination,exam_mode,single_subject,course_id,$2 FROM ent_variants WHERE id=$1 RETURNING id""",variant_id,user['id'])
        await conn.execute("""INSERT INTO ent_contexts(variant_id,subject,start_position,content)
            SELECT $2,subject,start_position,content FROM ent_contexts WHERE variant_id=$1""",variant_id,new_id)
        for q in await conn.fetch("SELECT id FROM ent_questions WHERE variant_id=$1",variant_id):
            qid=await conn.fetchval("""INSERT INTO ent_questions(variant_id,subject,prompt,question_type,context_text,image_url,explanation,max_points,position,difficulty,context_mode,context_override,image_file_id,image_placement,image_width,image_alt)
            SELECT $2,subject,prompt,question_type,context_text,image_url,explanation,max_points,position,difficulty,context_mode,context_override,image_file_id,image_placement,image_width,image_alt FROM ent_questions WHERE id=$1 RETURNING id""",q['id'],new_id)
            await conn.execute("INSERT INTO ent_options(question_id,text,is_correct,position) SELECT $2,text,is_correct,position FROM ent_options WHERE question_id=$1",q['id'],qid)
            await conn.execute("INSERT INTO ent_matching_pairs(question_id,left_text,right_text,position,correct_option_position) SELECT $2,left_text,right_text,position,correct_option_position FROM ent_matching_pairs WHERE question_id=$1",q['id'],qid)
    return {'id':new_id}


@router.patch("/admin/variants/{variant_id}/archive")
async def archive_ent_variant(variant_id: int, archived: bool = True, user: dict = Depends(require_admin)):
    pool=await get_pool()
    async with pool.acquire() as conn,conn.transaction():
        await variant_or_404(conn,variant_id,True)
        if archived and await conn.fetchval("SELECT EXISTS(SELECT 1 FROM ent_trial_attempts WHERE variant_id=$1 AND status='in_progress' AND (deadline_at IS NULL OR deadline_at>now()))",variant_id):
            raise HTTPException(409,"Аяқталмаған әрекеттер бар")
        await conn.execute("UPDATE ent_variants SET is_archived=$2 WHERE id=$1",variant_id,archived)
    return {'ok':True}


@router.get("/admin/monitor")
async def exam_monitor(user: dict = Depends(require_admin)):
    pool=await get_pool()
    rows=await pool.fetch("""SELECT t.id,t.access_id,u.full_name,COALESCE(t.snapshot->>'title',v.title) title,
        t.deadline_at,t.proctor_last_seen_at,t.proctor_violations,t.proctor_status,
        CASE WHEN jsonb_typeof(t.snapshot->'questions')='array' THEN jsonb_array_length(t.snapshot->'questions') END question_count,
        (SELECT count(*) FROM jsonb_each(CASE WHEN jsonb_typeof(t.responses)='object' THEN t.responses ELSE '{}'::jsonb END) r
          WHERE COALESCE(r.value->>'selected_option_id','')<>'' OR (jsonb_typeof(r.value->'selected_option_ids')='array' AND r.value->'selected_option_ids'<>'[]'::jsonb)
          OR (jsonb_typeof(r.value->'matching_answer')='object' AND r.value->'matching_answer'<>'{}'::jsonb)) answered,
        CASE WHEN t.deadline_at IS NULL THEN 'pending' WHEN t.proctor_last_seen_at IS NULL OR t.proctor_last_seen_at<now()-interval '45 seconds' THEN 'offline' ELSE 'active' END connection
        FROM ent_trial_attempts t JOIN users u ON u.id=t.student_id LEFT JOIN ent_variants v ON v.id=t.variant_id
        WHERE t.status='in_progress' AND (t.deadline_at IS NULL OR t.deadline_at>now()) ORDER BY t.deadline_at NULLS LAST,t.id""")
    return {'items':[dict(r) for r in rows],'server_now':now()}


@router.get("/admin/results-summary")
async def exam_results_summary(variant_id: int | None = None, user: dict = Depends(require_admin)):
    pool=await get_pool()
    rows=await pool.fetch("""SELECT t.*,u.full_name,COALESCE(t.snapshot->>'title',v.title) title,t.snapshot->>'max_score' maximum
        FROM ent_trial_attempts t JOIN users u ON u.id=t.student_id LEFT JOIN ent_variants v ON v.id=t.variant_id
        WHERE t.status='submitted' AND ($1::bigint IS NULL OR t.variant_id=$1) ORDER BY t.submitted_at DESC,t.id DESC""",variant_id)
    # Only verified historical ledgers contribute to question difficulty.
    subjects={}; questions={}; items=[]
    for row in rows:
        snapshot=decoded(row['snapshot']) or {}
        if not isinstance(snapshot, dict):
            snapshot = {}
        scores=saved_subject_scores(dict(row))
        for subject,score in scores.items():
            if subject in SUBJECT_LABELS and score is not None:
                subjects.setdefault(subject,[]).append(float(score))
        points, _ = verified_points(dict(row), snapshot, decoded(row['responses']))
        if points:
            for q in snapshot.get('questions',[]):
                award=points.get(str(q.get('question_id')))
                if not award or award['maximum'] <= 0:
                    continue
                key=(row['variant_id'],q.get('subject'),q.get('position'),q.get('prompt'))
                questions.setdefault(key,[]).append(100*award['awarded']/award['maximum'])
        items.append({k:row[k] for k in ('id','student_id','variant_id','full_name','title','total_score','submitted_at','maximum')})
    difficulty=sorted([{'variant_id':k[0],'subject':k[1],'position':k[2],'prompt':k[3],'average_pct':round(sum(v)/len(v),2),'count':len(v)} for k,v in questions.items()],key=lambda x:x['average_pct'])[:20]
    return {'items':items,'subjects':[{'subject':k,'label':SUBJECT_LABELS[k],'average':round(sum(v)/len(v),2),'count':len(v)} for k,v in subjects.items()],'difficulty':difficulty}


@router.get("/admin/results-export")
async def exam_results_export(variant_id: int | None = None, user: dict = Depends(require_admin)):
    summary = await exam_results_summary(variant_id, user)
    rows = [["Оқушы", "Нұсқа", "Ұпай", "Максимум", "Аяқталған күні"]]
    rows.extend([r["full_name"], r["title"], r["total_score"], r["maximum"], r["submitted_at"]] for r in summary["items"])
    sheet_rows = []
    for index, row in enumerate(rows, 1):
        cells = []
        for column, value in enumerate(row):
            cell = chr(65 + column) + str(index)
            text = escape(str(value if value is not None else ""))
            cells.append(f'<c r="{cell}" t="inlineStr"><is><t xml:space="preserve">{text}</t></is></c>')
        sheet_rows.append(f'<row r="{index}">{"".join(cells)}</row>')
    output = BytesIO()
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    rel = "http://schemas.openxmlformats.org/package/2006/relationships"
    doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
        archive.writestr("_rels/.rels", f'<Relationships xmlns="{rel}"><Relationship Id="rId1" Type="{doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        archive.writestr("xl/workbook.xml", f'<workbook xmlns="{ns}" xmlns:r="{doc}"><sheets><sheet name="UNT" sheetId="1" r:id="rId1"/></sheets></workbook>')
        archive.writestr("xl/_rels/workbook.xml.rels", f'<Relationships xmlns="{rel}"><Relationship Id="rId1" Type="{doc}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        archive.writestr("xl/worksheets/sheet1.xml", f'<worksheet xmlns="{ns}"><sheetData>{"".join(sheet_rows)}</sheetData></worksheet>')
    return Response(output.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": 'attachment; filename="unt-results.xlsx"'})


@router.delete("/admin/variants/{variant_id}")
async def delete_ent_variant(variant_id: int, user: dict = Depends(require_admin)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await variant_or_404(conn, variant_id, True)
        if await conn.fetchval("SELECT EXISTS(SELECT 1 FROM ent_trial_attempts WHERE variant_id=$1)", variant_id):
            raise HTTPException(409, "Бұл вариант бойынша әрекеттер бар. Тарихты сақтау үшін рұқсатты қайтарып алыңыз.")
        await freeze_legacy(conn, variant_id)
        await conn.execute("DELETE FROM ent_variants WHERE id=$1", variant_id)
    return {"ok": True}


@router.get("/teacher/courses/{course_id}/variants")
async def list_course_ent_variants(course_id: int, user: dict = Depends(require_teacher)):
    course = await ensure_course_owner(user, course_id)
    pool = await get_pool()
    items = []
    async with pool.acquire() as conn:
        rows = await conn.fetch("SELECT * FROM ent_variants WHERE course_id=$1 ORDER BY created_at DESC", course_id)
        contents = await content_many(conn, rows)
        for row in rows:
            _, _, validation = contents[row["id"]]
            items.append({
                **dict(row),
                **{key: value for key, value in validation.items() if key != "issues"},
                "issue_count": len(validation["issues"]),
            })
    return {"items": items, "subject": course.get("ent_subject")}


@router.post("/teacher/courses/{course_id}/variants")
async def create_course_ent_variant(course_id: int, data: TeacherVariantIn, user: dict = Depends(require_teacher)):
    course = await ensure_course_owner(user, course_id)
    if not data.title.strip():
        raise HTTPException(status_code=422, detail="Вариант атауы қажет")
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        # Serialize with subject changes; never rewrite historical variants.
        subject = await conn.fetchval("SELECT ent_subject FROM courses WHERE id=$1 FOR UPDATE", course_id)
        if subject not in SUBJECT_LABELS:
            raise HTTPException(409, "Курс параметрлерінде нақты ҰБТ пәнін белгілеңіз")
        variant_id = await conn.fetchval(
            """INSERT INTO ent_variants(
                title,description,combination,exam_mode,single_subject,course_id,created_by_id
            ) VALUES($1,$2,'infmat','single',$3,$4,$5) RETURNING id""",
            data.title.strip(), data.description, subject, course_id, user["id"],
        )
    return {"ok": True, "id": variant_id}


@router.patch("/teacher/variants/{variant_id}")
async def update_course_ent_variant(variant_id: int, data: TeacherVariantIn, user: dict = Depends(require_teacher)):
    if not data.title.strip():
        raise HTTPException(status_code=422, detail="Вариант атауы қажет")
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await managed_variant_or_404(conn, variant_id, user, True)
        await conn.execute(
            "UPDATE ent_variants SET title=$2,description=$3 WHERE id=$1",
            variant_id, data.title.strip(), data.description,
        )
    return {"ok": True}


@router.delete("/teacher/variants/{variant_id}")
async def delete_course_ent_variant(variant_id: int, user: dict = Depends(require_teacher)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await managed_variant_or_404(conn, variant_id, user, True)
        if await conn.fetchval("SELECT EXISTS(SELECT 1 FROM ent_trial_attempts WHERE variant_id=$1)", variant_id):
            raise HTTPException(status_code=409, detail="Бұл вариантты оқушылар тапсырған, сондықтан оны жоюға болмайды")
        await freeze_legacy(conn, variant_id)
        await conn.execute("DELETE FROM ent_variants WHERE id=$1", variant_id)
    return {"ok": True}


@router.get("/admin/variants/{variant_id}/questions")
async def get_variant_questions(variant_id: int, user: dict = Depends(require_teacher)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction(isolation="repeatable_read", readonly=True):
        v = await managed_variant_or_404(conn, variant_id, user)
        qs, contexts, validation = await content(conn, v)
    return {"items": qs, "contexts": contexts, "rules": rules_for_variant(v), "validation": validation,
            "variant": dict(v)}


@router.put("/admin/variants/{variant_id}/contexts/{subject}/{start_position}")
async def save_ent_context(variant_id: int, subject: str, start_position: int, data: ContextIn, user: dict = Depends(require_teacher)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        v = await managed_variant_or_404(conn, variant_id, user, True)
        if start_position not in [c["start"] for c in rules_for_variant(v).get(subject, {}).get("contexts", [])]:
            raise HTTPException(422, "Бұл орында ортақ контекст жоқ")
        await freeze_legacy(conn, variant_id)
        await conn.execute("""INSERT INTO ent_contexts(variant_id,subject,start_position,content) VALUES($1,$2,$3,$4)
            ON CONFLICT(variant_id,subject,start_position) DO UPDATE SET content=EXCLUDED.content""", variant_id, subject, start_position, data.content)
    return {"ok": True}


@router.post("/admin/questions")
async def save_ent_question(data: QuestionIn, user: dict = Depends(require_teacher)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        v = await managed_variant_or_404(conn, data.variant_id, user, True)
        qid = await write_ent_question(conn, v, data, user)
    return {"ok": True, "id": qid}


async def write_ent_question(conn, v, data: QuestionIn, user):
    rules = rules_for_variant(v)
    slots = rules.get(data.subject, {}).get("slots", [])
    if data.position >= len(slots):
        raise HTTPException(422, "Пән немесе сұрақ нөмірі ҰБТ құрылымына сәйкес емес")
    errors = question_issues(data.model_dump(), slots[data.position])
    context_start = slots[data.position]["context_start"]
    if context_start is not None:
        block = next(c for c in rules[data.subject]["contexts"] if c["start"] == context_start)
        text = await conn.fetchval("SELECT content FROM ent_contexts WHERE variant_id=$1 AND subject=$2 AND start_position=$3", data.variant_id, data.subject, context_start)
        if not text or not text.strip():
            errors.append(f"Алдымен №{block['start'] + 1}–{block['end'] + 1} үшін ортақ контекстті сақтаңыз")
        elif block["word_range"] and not block["word_range"][0] <= len(text.split()) <= block["word_range"][1]:
            errors.append(f"Ортақ контекст көлемі {block['word_range'][0]}–{block['word_range'][1]} сөз болуы тиіс")
    if errors:
        raise HTTPException(422, "; ".join(errors))
    if data.image_file_id is not None and not await conn.fetchval(
            "SELECT 1 FROM files WHERE id=$1 AND mime LIKE 'image/%' AND (owner_id=$2 OR $3)",
            data.image_file_id, user["id"], user["role"] == "admin"):
        raise HTTPException(422, "Жүктелген сурет табылмады немесе файл сурет емес")
    if data.image_placement == "marker" and (data.image_file_id is not None or data.image_url) and "{{image}}" not in data.prompt:
        raise HTTPException(422, "Мәтіндегі сурет орны үшін {{image}} белгісін қойыңыз")
    await freeze_legacy(conn, data.variant_id)
    ids = await conn.fetch("SELECT id FROM ent_questions WHERE variant_id=$1 AND subject=$2 AND position=$3 ORDER BY id", data.variant_id, data.subject, data.position)
    if len(ids) > 1:
        raise HTTPException(409, "Бұл орында бірнеше ескі сұрақ бар. Алдымен артық сұрақтарды жойыңыз.")
    if ids:
        qid = ids[0]["id"]
        await conn.execute("""UPDATE ent_questions SET prompt=$2,question_type=$3,image_url=$4,explanation=$5,max_points=$6,difficulty=COALESCE($7,difficulty),
            image_file_id=$8,image_placement=$9,image_width=$10,image_alt=$11,context_mode=$12,context_override=$13 WHERE id=$1""",
            qid, data.prompt, data.question_type, data.image_url, data.explanation, slots[data.position]["max_points"], data.difficulty,
            data.image_file_id, data.image_placement, data.image_width, data.image_alt, data.context_mode, data.context_override)
        await conn.execute("DELETE FROM ent_options WHERE question_id=$1", qid)
        await conn.execute("DELETE FROM ent_matching_pairs WHERE question_id=$1", qid)
    else:
        qid = await conn.fetchval("""INSERT INTO ent_questions(variant_id,subject,position,prompt,question_type,image_url,explanation,max_points,difficulty,
            image_file_id,image_placement,image_width,image_alt,context_mode,context_override)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id""", data.variant_id, data.subject,
            data.position, data.prompt, data.question_type, data.image_url, data.explanation, slots[data.position]["max_points"], data.difficulty,
            data.image_file_id, data.image_placement, data.image_width, data.image_alt, data.context_mode, data.context_override)
    for i, o in enumerate(data.options):
        await conn.execute("INSERT INTO ent_options(question_id,text,is_correct,position) VALUES($1,$2,$3,$4)", qid, o.text.strip(), o.is_correct if data.question_type != "matching" else False, i)
    if data.question_type == "matching":
        for i, p in enumerate(data.matching_pairs):
            await conn.execute("INSERT INTO ent_matching_pairs(question_id,left_text,right_text,position,correct_option_position) VALUES($1,$2,$3,$4,$5)", qid, p.left_text.strip(), data.options[p.correct_option_position].text.strip(), i, p.correct_option_position)
    return qid


class BatchIn(BaseModel):
    questions: list[QuestionIn] = Field(max_length=120)
    contexts: list[dict] = Field(default_factory=list, max_length=12)


class BankSaveIn(BaseModel):
    subject: str | None = None
    topic: str = Field(default="", max_length=200)


async def write_batch(conn, variant, batch, user):
    vid = variant["id"]
    rules = rules_for_variant(variant)
    existing, existing_contexts, _ = await content(conn, variant)
    occupied = {(q["subject"], q["position"]) for q in existing}
    context_keys = {(c["subject"], c["start_position"]) for c in existing_contexts}
    for c in batch.contexts:
        subject, start, text = c.get("subject"), c.get("start_position"), c.get("content")
        if not isinstance(subject, str) or not isinstance(start, int) or not isinstance(text, str) or len(text) > 30000 or start not in [b["start"] for b in rules.get(subject, {}).get("contexts", [])]:
            raise HTTPException(422, "Контекст пішімі қате")
        if (subject, start) in context_keys:
            raise HTTPException(409, "Бұл контекст бұрын толтырылған")
        context_keys.add((subject, start))
        await conn.execute("INSERT INTO ent_contexts(variant_id,subject,start_position,content) VALUES($1,$2,$3,$4)", vid, subject, start, text)
    for q in batch.questions:
        key = (q.subject, q.position)
        if q.variant_id != vid or key in occupied:
            raise HTTPException(409, "Сұрақ орны бос емес немесе қайталанған")
        occupied.add(key)
        await write_ent_question(conn, variant, q, user)


@router.post("/admin/variants/{variant_id}/import-docx")
async def preview_document(variant_id: int, file: UploadFile = File(...), user: dict = Depends(require_admin)):
    pool = await get_pool()
    async with pool.acquire() as conn:
        await variant_or_404(conn, variant_id)
    raw = await file.read(10*1024*1024+1)
    if len(raw) > 10*1024*1024:
        raise HTTPException(413, "Файл 10 МБ-тан аспауы керек")
    try:
        extension = storage.validate_content(file.filename or "", raw)
        if extension not in (".docx", ".pdf"):
            raise ValueError("Word немесе PDF таңдаңыз")
        parsed = parse_tagged(document_text(raw, extension))
        async with pool.acquire() as conn:
            variant = await variant_or_404(conn, variant_id)
            rules = rules_for_variant(variant)
            existing, existing_contexts, _ = await content(conn, variant)
        occupied = {(q["subject"], q["position"]) for q in existing}
        errors = []
        for q in parsed["questions"]:
            subject, position = q["subject"], q["position"]
            slots = rules.get(subject, {}).get("slots", [])
            if position >= len(slots):
                errors.append(f"{subject} №{position+1}: пән немесе нөмір қате")
            elif (subject,position) in occupied:
                errors.append(f"{subject} №{position+1}: орын бос емес")
            else:
                errors.extend(f"{subject} №{position+1}: {message}" for message in question_issues({**q, "image_file_id": q.get("image_file_id") or (1 if q.get("embedded_image") else None)},slots[position]))
            occupied.add((subject,position))
        return {**parsed, "warnings": errors}
    except Exception as exc:
        raise HTTPException(422, str(exc)[:500]) from exc


@router.post("/admin/variants/{variant_id}/import-confirm")
async def import_confirm(variant_id: int, data: BatchIn, user: dict = Depends(require_admin)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        variant = await variant_or_404(conn, variant_id, True)
        await write_batch(conn, variant, data, user)
    return {"count": len(data.questions)}


@router.get("/admin/variants/{variant_id}/export-docx")
async def export_variant(variant_id: int, user: dict = Depends(require_admin)):
    pool = await get_pool()
    async with pool.acquire() as conn:
        variant = await variant_or_404(conn, variant_id)
        questions, contexts, _ = await content(conn, variant)
    return Response(export_document(questions, contexts), media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document", headers={"Content-Disposition": "attachment; filename=unt.docx"})


@router.post("/admin/variants/{variant_id}/bank")
async def save_to_bank(variant_id: int, data: BankSaveIn, user: dict = Depends(require_admin)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        variant = await variant_or_404(conn, variant_id, True)
        questions, contexts, validation = await content(conn, variant)
        count = 0
        for subject, rule in rules_for_variant(variant).items():
            if data.subject and subject != data.subject:
                continue
            subject_questions = {q["position"]: q for q in questions if q["subject"] == subject}
            blocks = [(b["start"], b["end"], next((c["content"] for c in contexts if c["subject"] == subject and c["start_position"] == b["start"]), "")) for b in rule["contexts"]]
            blocks += [(slot["position"], slot["position"], "") for slot in rule["slots"] if slot["context_start"] is None]
            for start, end, context in blocks:
                if any(position not in subject_questions or question_issues(subject_questions[position], rule["slots"][position]) for position in range(start,end+1)):
                    continue
                if rule["slots"][start]["context_start"] is not None and not context.strip():
                    continue
                items = []
                for position in range(start, end+1):
                    q = subject_questions[position]
                    item = QuestionIn.model_validate({**q, "variant_id": variant_id}).model_dump(exclude={"variant_id","subject","position","difficulty"})
                    items.append(item)
                payload = json.dumps(items, ensure_ascii=False, sort_keys=True)
                fingerprint = hashlib.sha256(json.dumps([subject, context, items], ensure_ascii=False, sort_keys=True).encode()).hexdigest()
                inserted = await conn.fetchval("INSERT INTO ent_question_bank(subject,kind,topic,context,questions,fingerprint) VALUES($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT(fingerprint) DO NOTHING RETURNING id", subject, items[0]["question_type"], data.topic, context, payload, fingerprint)
                count += int(inserted is not None)
    return {"count": count}


@router.get("/admin/bank")
async def list_bank(subject: str | None = None, user: dict = Depends(require_admin)):
    pool = await get_pool()
    return {"items": [{**dict(row), "questions": decoded(row["questions"])} for row in await pool.fetch("SELECT id,subject,kind,topic,context,questions FROM ent_question_bank WHERE ($1::text IS NULL OR subject=$1) ORDER BY id DESC", subject)]}


@router.post("/admin/variants/{variant_id}/assemble")
async def assemble_variant(variant_id: int, user: dict = Depends(require_admin)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        variant = await variant_or_404(conn, variant_id, True)
        bank = [{**dict(row), "questions": decoded(row["questions"])} for row in await conn.fetch("SELECT * FROM ent_question_bank")]
        questions, contexts, missing = assemble(rules_for_variant(variant), bank)
        if missing:
            raise HTTPException(422, "Сұрақтар банкі жеткіліксіз: " + "; ".join(missing))
        batch = BatchIn(questions=[QuestionIn(**q, variant_id=variant_id) for q in questions], contexts=contexts)
        await write_batch(conn, variant, batch, user)
        _, _, validation = await content(conn, variant)
        if not validation["ready"]:
            raise HTTPException(422, "Нұсқа ҰБТ құрылымына сәйкес емес")
    return {"count": len(questions)}


@router.delete("/admin/questions/{question_id}")
async def delete_ent_question(question_id: int, user: dict = Depends(require_teacher)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        row = await conn.fetchrow("SELECT variant_id FROM ent_questions WHERE id=$1", question_id)
        if not row:
            raise HTTPException(404, "Сұрақ табылмады")
        if not row["variant_id"]:
            raise HTTPException(409, "Ескі сұрақтар банкі тек оқу режимінде")
        await managed_variant_or_404(conn, row["variant_id"], user, True)
        await freeze_legacy(conn, row["variant_id"])
        await conn.execute("DELETE FROM ent_questions WHERE id=$1", question_id)
    return {"ok": True}


@router.get("/admin/accesses")
async def list_accesses(user: dict = Depends(require_admin)):
    pool = await get_pool()
    return {"items": [dict(r) for r in await pool.fetch("""SELECT a.*,v.title variant_title,v.exam_mode,v.single_subject,v.is_archived,u.full_name student_name,g.title group_title,g.code group_code
        FROM ent_trial_accesses a LEFT JOIN ent_variants v ON v.id=a.variant_id LEFT JOIN users u ON u.id=a.student_id
        LEFT JOIN groups g ON g.id=a.group_id WHERE a.revoked_at IS NULL ORDER BY a.created_at DESC""")]}


@router.get("/admin/student-options")
async def list_grouped_students(user: dict = Depends(require_admin)):
    pool = await get_pool()
    groups = await pool.fetch("SELECT id,code,title FROM groups ORDER BY title,code")
    members = await pool.fetch("""SELECT gs.group_id,u.id,u.full_name,u.email
        FROM group_students gs JOIN users u ON u.id=gs.student_id
        WHERE u.role='student' AND NOT u.is_blocked
        ORDER BY gs.group_id,u.full_name,u.id""")
    grouped = {group["id"]: [] for group in groups}
    for member in members:
        grouped.setdefault(member["group_id"], []).append({
            "id": member["id"], "full_name": member["full_name"], "email": member["email"],
        })
    ungrouped = await pool.fetch("SELECT id,full_name,email FROM users u WHERE role='student' AND NOT is_blocked AND NOT EXISTS(SELECT 1 FROM group_students gs WHERE gs.student_id=u.id) ORDER BY full_name,id")
    result = [{**dict(group), "students": grouped.get(group["id"], [])} for group in groups]
    if ungrouped:
        result.append({"id": 0,"code":"—","title":"Топсыз оқушылар","students":[dict(row) for row in ungrouped]})
    return {"groups": result}


@router.post("/admin/accesses")
async def grant_ent_access(data: AccessIn, user: dict = Depends(require_admin)):
    if data.extra_time_minutes and data.target_type != "student":
        raise HTTPException(422, "Қосымша 40 минут тек жеке оқушыға тағайындалады")
    if data.opens_at and data.opens_at.tzinfo is None:
        raise HTTPException(422, "Ашылу уақытының уақыт белдеуі қажет")
    if data.expires_at and (data.expires_at.tzinfo is None or data.expires_at <= now() or (data.opens_at and data.expires_at <= data.opens_at)):
        raise HTTPException(422, "Аяқталу уақыты ашылу уақытынан кейін болуы керек")
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        v = await variant_or_404(conn, data.variant_id, True)
        if v['is_archived']:
            raise HTTPException(409, "Нұсқа мұрағатта")
        await ready_content(conn, v)
        student_ids = list(dict.fromkeys(data.student_ids or ([data.student_id] if data.student_id else [])))
        group_ids = list(dict.fromkeys(data.group_ids or ([data.group_id] if data.group_id else [])))
        if data.target_type == 'group':
            if not group_ids or await conn.fetchval("SELECT count(*) FROM groups WHERE id=ANY($1::bigint[])",group_ids)!=len(group_ids):
                raise HTTPException(422, "Топ табылмады")
        if data.target_type == 'student':
            if not student_ids or await conn.fetchval("SELECT count(*) FROM users WHERE id=ANY($1::bigint[]) AND role='student' AND NOT is_blocked",student_ids)!=len(student_ids):
                raise HTTPException(422, "Оқушы табылмады немесе бұғатталған")
        if data.target_type == 'current_students':
            student_ids = [r['id'] for r in await conn.fetch("SELECT id FROM users WHERE role='student' AND NOT is_blocked ORDER BY id")]
            if not student_ids:
                raise HTTPException(422, "Қазіргі тіркелген оқушылар жоқ")
        stored_target = 'student' if data.target_type == 'current_students' else 'all' if data.target_type == 'global' else data.target_type
        audience_mode = data.target_type if data.target_type in {'current_students','global'} else None
        targets = student_ids if stored_target == 'student' else group_ids if stored_target == 'group' else [None]
        access_ids = []
        for target in targets:
            group_id = target if stored_target=='group' else None
            student_id = target if stored_target=='student' else None
            overlap = await conn.fetchval("""SELECT EXISTS(SELECT 1 FROM ent_trial_accesses a
                WHERE a.variant_id=$1 AND a.revoked_at IS NULL
                AND (a.expires_at IS NULL OR a.expires_at>GREATEST(now(),COALESCE($5::timestamptz,now())))
                AND ($6::timestamptz IS NULL OR a.opens_at IS NULL OR a.opens_at<$6)
                AND ((a.target_type='all' AND $2='all') OR
                    (a.target_type=$2 AND a.group_id IS NOT DISTINCT FROM $3 AND a.student_id IS NOT DISTINCT FROM $4)
                    OR ($2='student' AND a.target_type='group' AND EXISTS(SELECT 1 FROM group_students gs WHERE gs.group_id=a.group_id AND gs.student_id=$4))
                    OR ($2='group' AND a.target_type='student' AND EXISTS(SELECT 1 FROM group_students gs WHERE gs.group_id=$3 AND gs.student_id=a.student_id))
                    OR ($2='group' AND a.target_type='group' AND EXISTS(SELECT 1 FROM group_students x JOIN group_students y USING(student_id) WHERE x.group_id=$3 AND y.group_id=a.group_id))))""",
                data.variant_id,stored_target,group_id,student_id,data.opens_at,data.expires_at)
            if overlap:
                raise HTTPException(409, "Осы нұсқаға қабаттасатын рұқсат бар. Алдымен бұрынғы рұқсатты тексеріңіз.")
            access_ids.append(await conn.fetchval("""INSERT INTO ent_trial_accesses(
                granted_by_id,variant_id,combination,target_type,group_id,student_id,expires_at,
                extra_time_minutes,camera_required,max_attempts,audience_mode,opens_at)
                VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id""",
                user['id'],data.variant_id,v['combination'],stored_target,group_id,student_id,data.expires_at,
                data.extra_time_minutes,data.camera_required,data.max_attempts,audience_mode,data.opens_at))
    return {"ok": True, "id": access_ids[0], "ids": access_ids, "count": len(access_ids)}


@router.delete("/admin/accesses/{access_id}")
async def revoke_ent_access(access_id: int, user: dict = Depends(require_admin)):
    pool = await get_pool()
    # Revocation prevents new starts without destroying existing attempts/results.
    if not await pool.fetchval("UPDATE ent_trial_accesses SET revoked_at=now() WHERE id=$1 RETURNING id", access_id):
        raise HTTPException(404, "Рұқсат табылмады")
    return {"ok": True}


@router.get("/admin/accesses/{access_id}/results")
async def get_access_results(access_id: int, user: dict = Depends(require_admin)):
    await finalize_expired()
    pool = await get_pool()
    access = await pool.fetchrow("""SELECT a.*,v.title variant_title,v.exam_mode,v.single_subject,
        u.full_name student_name,g.title group_title,g.code group_code
        FROM ent_trial_accesses a LEFT JOIN ent_variants v ON v.id=a.variant_id
        LEFT JOIN users u ON u.id=a.student_id LEFT JOIN groups g ON g.id=a.group_id
        WHERE a.id=$1""", access_id)
    if not access:
        raise HTTPException(404, "Рұқсат табылмады")
    rows = await pool.fetch("""SELECT a.*,u.full_name,u.email,
        ROW_NUMBER() OVER (PARTITION BY a.student_id ORDER BY a.started_at)::int attempt_number,
        COUNT(ap.id)::int absence_count,
        COALESCE(SUM(COALESCE(ap.duration_seconds, EXTRACT(EPOCH FROM (clock_timestamp()-ap.started_at))::int)), 0)::int absence_seconds
        FROM ent_trial_attempts a JOIN users u ON u.id=a.student_id
        LEFT JOIN ent_absence_periods ap ON ap.attempt_id=a.id
        WHERE a.access_id=$1 GROUP BY a.id,u.full_name,u.email
        ORDER BY (a.status='submitted') DESC,a.total_score DESC,a.started_at DESC""", access_id)
    subject_max = {
        subject: sum(slot["max_points"] for slot in subject_blueprint(subject)["slots"])
        for subject in SUBJECT_LABELS
    }
    items = []
    for row in rows:
        item = dict(row)
        snapshot = decoded(item.get("snapshot")) or {}
        exam_mode = snapshot.get("exam_mode") or access["exam_mode"] or "full"
        single_subject = snapshot.get("single_subject") or access["single_subject"]
        max_score = int(snapshot.get("max_score") or (subject_max.get(single_subject, 0) if exam_mode == "single" else 140))
        scores = decoded(item.get("scores_by_subject")) or {}
        if not scores:
            if exam_mode == "single" and single_subject in SUBJECT_LABELS:
                scores = {single_subject: item["total_score"]}
            else:
                profile1, profile2 = COMBINATIONS.get(item["combination"], (None, None))
                scores = {
                    "kaz_history": item["kaz_history_score"], "reading": item["reading_score"],
                    "math_literacy": item["math_score"], profile1: item["subject1_score"],
                    profile2: item["subject2_score"],
                }
        subjects = []
        for subject, label in SUBJECT_LABELS.items():
            if subject not in scores or scores[subject] is None:
                continue
            score = float(scores[subject])
            part_max = subject_max[subject]
            subjects.append({
                "subject": subject, "label": label, "score": score, "max_score": part_max,
                "percentage": round(score / part_max * 100, 2) if part_max else 0,
            })
        item["max_score"] = max_score
        item["percentage"] = round(float(item["total_score"]) / max_score * 100, 2) if max_score else 0
        item["subjects"] = subjects
        item.pop("snapshot", None)
        item.pop("responses", None)
        item.pop('question_scores', None)
        items.append(item)
    access_data = dict(access)
    combination_subjects = COMBINATIONS.get(access_data["combination"], ())
    access_data["combination_label"] = " – ".join(SUBJECT_LABELS.get(subject, subject) for subject in combination_subjects)
    return {"access": access_data, "items": items}


@router.get("/leaderboard")
async def get_ent_leaderboard(
    mode: Literal['best', 'attempts'] = 'best',
    period: Literal['all', 'week', 'month'] = 'all',
    group_id: int | None = Query(None, gt=0),
    q: str = Query('', max_length=200),
    student_id: int | None = Query(None, gt=0),
    category: str | None = Query(None, max_length=50),
    page: int = Query(1, ge=1, le=10000),
    user: dict = Depends(get_current_user),
):
    await finalize_expired()
    pool = await get_pool()
    if category is not None and category != 'general' and category not in SUBJECT_LABELS:
        raise HTTPException(422, 'Рейтинг пәні дұрыс емес')
    if student_id is not None and user['role'] != 'admin' and (user['role'] != 'student' or student_id != user['id']):
        raise HTTPException(403, 'Нәтижелерге рұқсат жоқ')
    groups = await pool.fetch("""SELECT DISTINCT g.id,g.code,g.title FROM groups g WHERE $1='admin'
        OR ($1='student' AND EXISTS(SELECT 1 FROM group_students gs WHERE gs.group_id=g.id AND gs.student_id=$2))
        OR ($1='teacher' AND EXISTS(SELECT 1 FROM course_groups cg JOIN courses c ON c.id=cg.course_id WHERE cg.group_id=g.id AND c.teacher_id=$2))
        ORDER BY g.code,g.id""", user['role'],user['id'])
    allowed_groups = [g['id'] for g in groups]
    if group_id is not None and group_id not in allowed_groups:
        raise HTTPException(403, 'Топқа рұқсат жоқ')
    # Calendar weeks/months use school time, regardless of browser/server timezone.
    rows = await pool.fetch("""WITH base AS (
        SELECT t.id attempt_id,t.student_id,u.full_name,t.total_score,t.submitted_at,t.started_at,
            COALESCE(t.snapshot->>'title',v.title) variant_title,
            COALESCE(t.snapshot->>'exam_mode',v.exam_mode,'full') exam_mode,
            t.snapshot->>'max_score' snapshot_max,
            CASE WHEN t.scores_by_subject <> '{}'::jsonb THEN t.scores_by_subject
            WHEN COALESCE(t.snapshot->>'exam_mode',v.exam_mode)='single' THEN
                jsonb_build_object(COALESCE(t.snapshot->>'single_subject',v.single_subject,'unknown'),t.total_score)
            ELSE jsonb_build_object('kaz_history',t.kaz_history_score,'reading',t.reading_score,'math_literacy',t.math_score)
                 || jsonb_build_object(COALESCE($1::jsonb->t.combination->>0,'unknown1'),t.subject1_score,
                                       COALESCE($1::jsonb->t.combination->>1,'unknown2'),t.subject2_score) END scores
        FROM ent_trial_attempts t JOIN users u ON u.id=t.student_id AND u.role='student'
        LEFT JOIN ent_variants v ON v.id=t.variant_id WHERE t.status='submitted'
        AND ($3='all' OR t.submitted_at >= (date_trunc(CASE WHEN $3='week' THEN 'week' ELSE 'month' END, now() AT TIME ZONE 'Asia/Almaty') AT TIME ZONE 'Asia/Almaty'))
        AND ($4::bigint IS NULL OR EXISTS(SELECT 1 FROM group_students gs WHERE gs.student_id=t.student_id AND gs.group_id=$4))
    ), entries AS (
        SELECT 'general' category,b.*,total_score score FROM base b WHERE exam_mode='full' AND (snapshot_max IS NULL OR snapshot_max='140')
        UNION ALL SELECT x.key category,b.*,x.value::text::numeric score FROM base b
            CROSS JOIN LATERAL jsonb_each(b.scores) x WHERE x.key=ANY($2::text[]) AND jsonb_typeof(x.value)='number'
    ), numbered AS (
        SELECT e.*,row_number() OVER(PARTITION BY category,student_id ORDER BY started_at,attempt_id) attempt_number,
            count(*) OVER(PARTITION BY category,student_id) attempt_count,
            row_number() OVER(PARTITION BY category,student_id ORDER BY score DESC,attempt_id) best_order,
            row_number() OVER(PARTITION BY category,student_id ORDER BY submitted_at DESC NULLS LAST,attempt_id DESC) recent_order
        FROM entries e WHERE score IS NOT NULL
    ), ranked AS (
        SELECT n.*,row_number() OVER(PARTITION BY category ORDER BY score DESC,attempt_id) rank
        FROM numbered n WHERE $5='attempts' OR best_order=1
    ), best_ranked AS (
        SELECT n.*,row_number() OVER(PARTITION BY category ORDER BY score DESC,attempt_id) best_rank
        FROM numbered n WHERE best_order=1
    ), stats AS (
        SELECT category,count(DISTINCT student_id) participant_count,count(*) completed_attempt_count,
            round(avg(score),2) average_score,max(score) best_score FROM numbered GROUP BY category
    ), visible AS (
        SELECT r.*,row_number() OVER(PARTITION BY category ORDER BY rank) matching_row,
            count(*) OVER(PARTITION BY category) matching_count FROM ranked r
        WHERE ($6='' OR strpos(lower(full_name),lower($6))>0)
          AND ($7::bigint IS NULL OR student_id=$7)
          AND ($8::text IS NULL OR category=$8)
    ), matches AS (SELECT category,count(*) matching_total FROM visible GROUP BY category), personal AS (
        SELECT b.category,b.best_rank,b.score personal_best,b.attempt_count personal_attempts,
            max(n.score) FILTER(WHERE n.recent_order=1) recent_score,
            max(n.score) FILTER(WHERE n.recent_order=2) previous_score
        FROM best_ranked b JOIN numbered n ON n.category=b.category AND n.student_id=b.student_id
        WHERE b.student_id=$9 GROUP BY b.category,b.best_rank,b.score,b.attempt_count
    ) SELECT s.*,v.*,COALESCE(m.matching_total,0) matching_total,p.best_rank,p.personal_best,p.personal_attempts,p.recent_score,p.previous_score,
        COALESCE((SELECT array_agg(g.code ORDER BY g.code) FROM group_students gs JOIN groups g ON g.id=gs.group_id
                  WHERE gs.student_id=v.student_id AND gs.group_id=ANY($12::bigint[])),ARRAY[]::text[]) group_codes
      FROM stats s LEFT JOIN visible v ON v.category=s.category AND v.matching_row BETWEEN $10 AND $11
      LEFT JOIN matches m ON m.category=s.category LEFT JOIN personal p ON p.category=s.category ORDER BY s.category,v.rank""",
        json.dumps(COMBINATIONS),list(SUBJECT_LABELS),period,group_id,mode,q.strip(),student_id,category,
        user['id'] if user['role']=='student' else None,(page-1)*100+1,page*100,allowed_groups)
    subject_max = {subject:sum(slot['max_points'] for slot in subject_blueprint(subject)['slots']) for subject in SUBJECT_LABELS}
    categories = {key: {'label': label,'max_score': maximum,'participant_count':0,'completed_attempt_count':0,
        'average_score':None,'best_score':None,'matching_count':0,'personal':None,'items':[]}
        for key,label,maximum in [('general','Жалпы ҰБТ',140),*((key,label,subject_max[key]) for key,label in SUBJECT_LABELS.items())]}
    for key in SUBJECT_LABELS: categories[key]['subject']=key
    for row in rows:
        # Both stats and visible contain category, so use the stats value by column index.
        group = categories[row[0]]
        for key in ('participant_count','completed_attempt_count','average_score','best_score'):
            group[key]=float(row[key]) if key in ('average_score','best_score') and row[key] is not None else row[key]
        if row['best_rank'] is not None:
            group['personal']={'rank':row['best_rank'],'best_score':float(row['personal_best']), 'attempt_count':row['personal_attempts'],
                'recent_score':float(row['recent_score']), 'previous_score':float(row['previous_score']) if row['previous_score'] is not None else None}
        group['matching_count']=row['matching_total']
        if row['attempt_id'] is None: continue
        detailed = user['role']=='admin' or (user['role']=='student' and row['student_id']==user['id'])
        scores=decoded(row['scores']) if detailed else {}
        parts=[{'subject':key,'label':SUBJECT_LABELS[key],'score':float(scores[key]),'max_score':subject_max[key],
                'percentage':round(float(scores[key])/subject_max[key]*100,2)} for key in SUBJECT_LABELS if key in scores and scores[key] is not None]
        group['items'].append({'attempt_id':row['attempt_id'] if detailed else None,'student_id':row['student_id'],'full_name':row['full_name'],
            'score':float(row['score']),'max_score':group['max_score'],'percentage':round(float(row['score'])/group['max_score']*100,2),
            'submitted_at':row['submitted_at'] if detailed else None,'variant_title':row['variant_title'] if detailed else None,
            'attempt_number':row['attempt_number'],'attempt_count':row['attempt_count'],'rank':row['rank'],'subjects':parts,'groups':list(row['group_codes'])})
    return {'general':categories['general'],'subjects':[categories[key] for key in SUBJECT_LABELS],'limit':100,'groups':[dict(g) for g in groups]}


@router.get('/admin/attempts/{attempt_id}/review')
async def get_admin_attempt_review(attempt_id: int, user: dict = Depends(require_admin)):
    pool = await get_pool()
    # Do not call ensure_snapshot/finalize_expired: a review must not modify data.
    async with pool.acquire() as conn, conn.transaction(isolation='repeatable_read', readonly=True):
        attempt = await conn.fetchrow('''SELECT a.*,u.full_name,u.email,
            (SELECT count(*) FROM ent_trial_attempts other WHERE other.access_id=a.access_id
             AND other.student_id=a.student_id AND (other.started_at,other.id)<=(a.started_at,a.id)) attempt_number
            FROM ent_trial_attempts a JOIN users u ON u.id=a.student_id WHERE a.id=$1''', attempt_id)
        if not attempt:
            raise HTTPException(404, 'Әрекет табылмады')
        if attempt['status'] != 'submitted':
            raise HTTPException(409, 'Тест әлі аяқталмаған. Жауап кілті көрсетілмейді.')
        return answer_review(dict(attempt))


@router.get("/admin/attempts/{attempt_id}/proctor-events")
async def get_proctor_events(attempt_id: int, page: int = Query(1, ge=1), per_page: int = Query(100, ge=1, le=200), user: dict = Depends(require_admin)):
    pool = await get_pool()
    if not await pool.fetchval("SELECT 1 FROM ent_trial_attempts WHERE id=$1", attempt_id):
        raise HTTPException(404, "Әрекет табылмады")
    total = await pool.fetchval('SELECT count(*) FROM ent_proctor_events WHERE attempt_id=$1',attempt_id)
    rows = await pool.fetch("""SELECT id,event_type,severity,details,created_at FROM ent_proctor_events
        WHERE attempt_id=$1 ORDER BY created_at,id LIMIT $2 OFFSET $3""", attempt_id,per_page,(page-1)*per_page)
    absences = await pool.fetch("""SELECT id,started_at,ended_at,
        COALESCE(duration_seconds, GREATEST(0, EXTRACT(EPOCH FROM (clock_timestamp()-started_at))::INTEGER)) duration_seconds
        FROM ent_absence_periods WHERE attempt_id=$1 ORDER BY started_at,id LIMIT $2 OFFSET $3""", attempt_id,per_page,(page-1)*per_page)
    return {"items": [dict(r) for r in rows], "absences": [dict(r) for r in absences], "total": total, "absence_total": await pool.fetchval("SELECT count(*) FROM ent_absence_periods WHERE attempt_id=$1",attempt_id), "page": page, "per_page": per_page}


@router.get("/my-accesses")
async def get_my_accesses(user: dict = Depends(require_student)):
    await finalize_expired(user["id"])
    pool = await get_pool()
    rows = await pool.fetch("""SELECT a.*,v.title variant_title,v.description variant_description,v.exam_mode,v.single_subject,v.is_archived,
        t.id attempt_id,t.status attempt_status,t.total_score attempt_score,
        COALESCE(stats.attempt_count,0)::int attempt_count,
        COALESCE(stats.completed_attempt_count,0)::int completed_attempt_count,stats.best_score
        FROM ent_trial_accesses a
        LEFT JOIN ent_variants v ON v.id=a.variant_id
        LEFT JOIN LATERAL (
            SELECT id,status,total_score FROM ent_trial_attempts
            WHERE access_id=a.id AND student_id=$1 ORDER BY id DESC LIMIT 1
        ) t ON TRUE
        LEFT JOIN LATERAL (
            SELECT COUNT(*) attempt_count,
                   COUNT(*) FILTER (WHERE status='submitted') completed_attempt_count,
                   MAX(total_score) FILTER (WHERE status='submitted') best_score
            FROM ent_trial_attempts WHERE access_id=a.id AND student_id=$1
        ) stats ON TRUE
        WHERE t.id IS NOT NULL OR (a.revoked_at IS NULL AND (a.target_type='all' OR (a.target_type='student' AND a.student_id=$1) OR
        (a.target_type='group' AND a.group_id IN (SELECT group_id FROM group_students WHERE student_id=$1)))) ORDER BY a.created_at DESC""", user["id"])
    readiness = {}
    async with pool.acquire() as conn:
        for row in rows:
            vid = row["variant_id"]
            if vid and vid not in readiness:
                variant = await variant_or_404(conn, vid)
                _, _, validation = await content(conn, variant)
                readiness[vid] = validation
    return {"items": [{**dict(r), "variant_ready": readiness.get(r["variant_id"], {}).get("ready", False),
                       "question_count": readiness.get(r["variant_id"], {}).get("question_count"),
                       "max_score": readiness.get(r["variant_id"], {}).get("max_score"),
                       "duration_seconds": readiness.get(r["variant_id"], {}).get("duration_seconds")} for r in rows]}


@router.post("/accesses/{access_id}/start")
async def start_ent_test(access_id: int, user: dict = Depends(require_student)):
    await finalize_expired(user["id"])
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        # Lock in the same order as authoring: variant, access, then attempt.
        access = await conn.fetchrow("SELECT * FROM ent_trial_accesses WHERE id=$1", access_id)
        if not access:
            raise HTTPException(404, "Рұқсат табылмады")
        if access["variant_id"]:
            v = await variant_or_404(conn, access["variant_id"], True)
        access = await conn.fetchrow("SELECT * FROM ent_trial_accesses WHERE id=$1 FOR UPDATE", access_id)
        if not access:
            raise HTTPException(404, "Рұқсат табылмады")
        authorized = access["target_type"] == "all" or (access["target_type"] == "student" and access["student_id"] == user["id"])
        if access["target_type"] == "group":
            authorized = bool(await conn.fetchval("SELECT 1 FROM group_students WHERE group_id=$1 AND student_id=$2", access["group_id"], user["id"]))
        if access.get("opens_at") and access["opens_at"] > now():
            raise HTTPException(403, "Сынақ әлі ашылған жоқ")
        if not authorized or access["revoked_at"] or (access["expires_at"] and access["expires_at"] <= now()):
            raise HTTPException(403, "Бұл тестке рұқсат жоқ немесе оның мерзімі аяқталған")
        existing = await conn.fetchrow("""SELECT id,status FROM ent_trial_attempts
            WHERE access_id=$1 AND student_id=$2 ORDER BY id DESC LIMIT 1 FOR UPDATE""", access_id, user["id"])
        if existing and existing["status"] == "in_progress":
            return {"ok": True, "attempt_id": existing["id"]}
        if access["variant_id"] and v["is_archived"]:
            raise HTTPException(409, "Нұсқа мұрағатта")
        attempt_count = await conn.fetchval(
            "SELECT COUNT(*) FROM ent_trial_attempts WHERE access_id=$1 AND student_id=$2",
            access_id, user["id"],
        )
        if attempt_count >= access["max_attempts"]:
            raise HTTPException(409, "Бұл рұқсат бойынша әрекет санының лимиті аяқталды")
        if not access["variant_id"]:
            raise HTTPException(409, "Ескі кездейсоқ тест іске қосылмайды. Әкімші құрылымды вариант тағайындауы керек.")
        qs, contexts = await ready_content(conn, v)
        started = now()
        snapshot = make_snapshot(v, qs, contexts)
        snapshot["camera_required"] = access["camera_required"]
        aid = await conn.fetchval("""INSERT INTO ent_trial_attempts(access_id,student_id,variant_id,combination,snapshot,started_at,deadline_at)
            VALUES($1,$2,$3,$4,$5::jsonb,$6,NULL) RETURNING id""", access_id, user["id"], v["id"], v["combination"], json.dumps(snapshot), started)
    return {"ok": True, "attempt_id": aid}


@router.post("/attempts/{attempt_id}/proctor/activate")
async def activate_proctor(attempt_id: int, data: ProctorActivateIn, user: dict = Depends(require_student)):
    pool = await get_pool()
    async with pool.acquire() as conn:
        camera_required = bool(await conn.fetchval("""SELECT a.camera_required FROM ent_trial_attempts t
            JOIN ent_trial_accesses a ON a.id=t.access_id WHERE t.id=$1 AND t.student_id=$2""", attempt_id, user["id"]))
    if (camera_required and not data.camera_active) or not data.screen_active or not data.fullscreen:
        missing = []
        if camera_required and not data.camera_active:
            missing.append("камера")
        if not data.screen_active:
            missing.append("экран демонстрациясы")
        if not data.fullscreen:
            missing.append("толық экран режимі")
        raise HTTPException(422, "Қосылмаған: " + ", ".join(missing))
    async with pool.acquire() as conn, conn.transaction():
        attempt = await owned_attempt(conn, attempt_id, user["id"])
        if attempt["status"] == "submitted" or (attempt["deadline_at"] and attempt["deadline_at"] <= now()):
            attempt = await finish(conn, attempt)
            return {"ok": True, "status": "submitted", "lifecycle": lifecycle(True, attempt["deadline_at"], now(), attempt.get("completion_reason")), **timing(attempt["activated_at"], attempt["deadline_at"], now())}
        if attempt["deadline_at"] is None:
            snapshot = decoded(attempt["snapshot"])
            duration = int(snapshot.get("duration_seconds", DURATION_SECONDS))
            extra = await conn.fetchval("SELECT extra_time_minutes FROM ent_trial_accesses WHERE id=$1", attempt["access_id"])
            started = now()
            attempt = dict(await conn.fetchrow("""UPDATE ent_trial_attempts SET activated_at=$2,started_at=$2,
                deadline_at=$3,proctor_session_id=$4,proctor_status='active',proctor_last_seen_at=$2
                WHERE id=$1 RETURNING *""", attempt_id, started,
                started + dt.timedelta(seconds=duration, minutes=extra or 0), data.session_id))
        else:
            attempt = dict(await conn.fetchrow("""UPDATE ent_trial_attempts SET proctor_session_id=COALESCE(proctor_session_id,$2),
                proctor_status=CASE WHEN proctor_status='pending' THEN 'active' ELSE proctor_status END,proctor_last_seen_at=now()
                WHERE id=$1 RETURNING *""", attempt_id, data.session_id))
        await conn.execute("INSERT INTO ent_proctor_events(attempt_id,event_type,severity,details) VALUES($1,'heartbeat',0,$2::jsonb)",
                           attempt_id, json.dumps({"action": "activated"}))
        await close_absence(conn, attempt_id)
        lease = secrets.token_urlsafe(32)
        await conn.execute("UPDATE ent_trial_attempts SET proctor_session_id=$2,proctor_lease_hash=$3,proctor_last_seen_at=now() WHERE id=$1", attempt_id, data.session_id, hashlib.sha256(lease.encode()).hexdigest())
    return {"proctor_token": lease, "expires_in": 45, "ok": True, "status": attempt["status"], "deadline_at": attempt["deadline_at"],
            "violations": attempt["proctor_violations"], "lifecycle": "active", **timing(attempt["activated_at"], attempt["deadline_at"], now())}


@router.post("/attempts/{attempt_id}/proctor/events")
async def proctor_event(attempt_id: int, data: ProctorEventIn, user: dict = Depends(require_student)):
    if len(json.dumps(data.details)) > 2000:
        raise HTTPException(422, "Прокторинг оқиғасының деректері тым үлкен")
    severity = {"heartbeat": 0, "absence_start": 0, "absence_end": 0, "copy": 1, "cut": 1, "paste": 1, "context_menu": 1,
                "window_blur": 1, "tab_hidden": 1, "forbidden_shortcut": 1,
                "fullscreen_exit": 2, "camera_stopped": 2, "screen_share_stopped": 2}[data.event_type]
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        attempt = await owned_attempt(conn, attempt_id, user["id"])
        if attempt["status"] == "submitted" or (attempt["deadline_at"] and attempt["deadline_at"] <= now()):
            attempt = await finish(conn, attempt)
            return {"ok": True, "status": "submitted", "violations": attempt["proctor_violations"]}
        require_proctor_lease(attempt, data.session_id, data.proctor_token)
        loss = data.event_type in {"absence_start", "fullscreen_exit", "screen_share_stopped"} or (data.event_type == "camera_stopped" and decoded(attempt["snapshot"]).get("camera_required", True))
        if data.event_type == "heartbeat":
            required_camera = decoded(attempt["snapshot"]).get("camera_required", True)
            if not data.details.get("fullscreen") or not data.details.get("screen") or (required_camera and not data.details.get("camera")):
                await conn.execute("UPDATE ent_trial_attempts SET proctor_lease_hash=NULL WHERE id=$1", attempt_id)
                return {"ok": False, "status": attempt["status"], "violations": attempt["proctor_violations"], "requires_reactivation": True}
            attempt = dict(await conn.fetchrow("UPDATE ent_trial_attempts SET proctor_last_seen_at=now() WHERE id=$1 RETURNING *", attempt_id))
            if attempt["deadline_at"] <= now():
                attempt = await finish(conn, attempt)
            return {"ok": True, "status": attempt["status"], "violations": attempt["proctor_violations"],
                    "terminated": attempt["proctor_status"] == "terminated"}
        if loss:
            await conn.execute("UPDATE ent_trial_attempts SET proctor_lease_hash=NULL WHERE id=$1", attempt_id)
        if data.event_type == "absence_start":
            await conn.execute("""INSERT INTO ent_absence_periods(attempt_id)
                SELECT $1 WHERE NOT EXISTS (
                    SELECT 1 FROM ent_absence_periods WHERE attempt_id=$1 AND ended_at IS NULL)""", attempt_id)
        elif data.event_type == "absence_end":
            await close_absence(conn, attempt_id)
        duplicate = False
        if severity:
            duplicate = bool(await conn.fetchval("""SELECT 1 FROM ent_proctor_events WHERE attempt_id=$1 AND event_type=$2
                AND created_at > now() - interval '3 seconds' LIMIT 1""", attempt_id, data.event_type))
        await conn.execute("INSERT INTO ent_proctor_events(attempt_id,event_type,severity,details) VALUES($1,$2,$3,$4::jsonb)",
                           attempt_id, data.event_type, 0 if duplicate else severity, json.dumps(data.details))
        increment = 0
        attempt = dict(await conn.fetchrow("""UPDATE ent_trial_attempts SET proctor_violations=proctor_violations+$2 WHERE id=$1 RETURNING *""", attempt_id, increment))
        if attempt["deadline_at"] <= now():
            attempt = await finish(conn, attempt)
    return {"ok": True, "status": attempt["status"], "violations": attempt["proctor_violations"],
            "terminated": attempt["proctor_status"] == "terminated"}


def require_proctor_lease(attempt, session_id, token):
    # Client reports cannot prove media capture; this capability only authorizes a fresh session.
    digest = hashlib.sha256((token or "").encode()).hexdigest()
    last_seen = attempt.get("proctor_last_seen_at")
    if (not session_id or session_id != attempt.get("proctor_session_id")
        or not token or not attempt.get("proctor_lease_hash")
        or not secrets.compare_digest(digest, attempt["proctor_lease_hash"])
        or not last_seen or last_seen <= now() - dt.timedelta(seconds=45)):
        raise HTTPException(403, "PROCTOR_SESSION_REQUIRED: Экран бөлісу мен толық экранды қайта қосыңыз")


def normalized_answers(snapshot, data):
    questions = {q["question_id"]: q for q in snapshot["questions"]}
    result = {}
    for answer in data.answers:
        q = questions.get(answer.question_id)
        if not q or str(answer.question_id) in result:
            raise HTTPException(422, "Бөтен немесе қайталанған сұрақ")
        ids = {o["id"] for o in q["options"]}
        value = {"selected_option_id": None, "selected_option_ids": [], "matching_answer": {}}
        if q["question_type"] == "matching":
            rows = {str(p["id"]) for p in q["matching_pairs"]}
            for row, option in answer.matching_answer.items():
                if row not in rows:
                    raise HTTPException(422, "Бөтен сәйкестендіру жолы")
                if option == "":
                    continue
                if str(option) not in {str(i) for i in ids}:
                    raise HTTPException(422, "Бөтен жауап нұсқасы")
                value["matching_answer"][row] = int(option)
        elif q["question_type"] == "multi_choice":
            if not set(answer.selected_option_ids) <= ids:
                raise HTTPException(422, "Бөтен жауап нұсқасы")
            value["selected_option_ids"] = sorted(set(answer.selected_option_ids))
        else:
            if answer.selected_option_id is not None and answer.selected_option_id not in ids:
                raise HTTPException(422, "Бөтен жауап нұсқасы")
            value["selected_option_id"] = answer.selected_option_id
        result[str(answer.question_id)] = value
    return result


def question_score(q, response):
    if q.get("legacy_matching"):
        matches = sum(str(response.get("matching_answer", {}).get(str(p["id"]), "")) == str(p["correct_option_id"]) for p in q["matching_pairs"])
        return 2 if matches == len(q["matching_pairs"]) and matches else int(matches >= max(1, len(q["matching_pairs"]) // 2))
    return score_question(q, response)


async def close_absence(conn, attempt_id):
    await conn.execute("""UPDATE ent_absence_periods
        SET ended_at=clock_timestamp(), duration_seconds=GREATEST(0, EXTRACT(EPOCH FROM (clock_timestamp()-started_at))::INTEGER)
        WHERE attempt_id=$1 AND ended_at IS NULL""", attempt_id)


async def finish(conn, attempt):
    if attempt["status"] == "submitted":
        return attempt
    await close_absence(conn, attempt["id"])
    snapshot, responses = decoded(attempt["snapshot"]), decoded(attempt["responses"])
    scores = dict.fromkeys(snapshot.get("subjects") or {q["subject"] for q in snapshot["questions"]}, 0)
    question_scores = {}
    for q in snapshot["questions"]:
        awarded = question_score(q, responses.get(str(q["question_id"]), {}))
        scores[q["subject"]] = scores.get(q["subject"], 0) + awarded
        question_scores[str(q['question_id'])] = {'awarded': awarded, 'maximum': q.get('max_points')}
    s1, s2 = COMBINATIONS[attempt["combination"]]
    reason = "expired" if attempt["deadline_at"] and attempt["deadline_at"] <= now() else "submitted"
    return dict(await conn.fetchrow("""UPDATE ent_trial_attempts SET status='submitted',submitted_at=LEAST(clock_timestamp(),deadline_at),completion_reason=$10,
        kaz_history_score=$2,reading_score=$3,math_score=$4,subject1_score=$5,subject2_score=$6,total_score=$7,
        scores_by_subject=$8::jsonb,question_scores=$9::jsonb,proctor_status=CASE WHEN proctor_status='terminated' THEN 'terminated' ELSE 'finished' END
        WHERE id=$1 RETURNING *""", attempt["id"], scores.get("kaz_history", 0), scores.get("reading", 0),
        scores.get("math_literacy", 0), scores.get(s1, 0), scores.get(s2, 0), sum(scores.values()), json.dumps(scores),
        json.dumps({'version': 1, 'rules_version': snapshot.get('version'), 'points': question_scores}), reason))


async def finalize_expired(student_id=None):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        rows = await conn.fetch("""SELECT * FROM ent_trial_attempts WHERE status='in_progress' AND deadline_at<=now()
            AND ($1::bigint IS NULL OR student_id=$1) ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED""", student_id)
        for row in rows:
            try:
                async with conn.transaction():
                    await finish(conn, await ensure_snapshot(conn, row))
            except Exception:
                import logging
                logging.getLogger(__name__).exception("Expired ENT finalization failed for attempt %s", row["id"])


async def owned_attempt(conn, attempt_id, student_id):
    row = await conn.fetchrow("SELECT * FROM ent_trial_attempts WHERE id=$1 AND student_id=$2 FOR UPDATE", attempt_id, student_id)
    if not row:
        raise HTTPException(404, "Әрекет табылмады")
    return await ensure_snapshot(conn, row)


def public_attempt(attempt):
    snapshot, responses = decoded(attempt["snapshot"]), decoded(attempt["responses"])
    submitted = attempt["status"] == "submitted"
    subjects = snapshot.get("subjects") or list(dict.fromkeys(q["subject"] for q in snapshot["questions"]))
    grouped = {} if submitted else {subject: [] for subject in subjects}
    if not submitted and attempt["deadline_at"] is not None:
        for source in snapshot["questions"]:
            q = copy.deepcopy(source)
            response = responses.get(str(q["question_id"]), {})
            q.update({"selected_option_id": response.get("selected_option_id"), "selected_option_ids": response.get("selected_option_ids", []), "matching_answer": response.get("matching_answer", {})})
            q.pop("explanation", None)
            for option in q["options"]:
                option.pop("is_correct", None)
            for pair in q["matching_pairs"]:
                for key in ("right_text", "correct_option_id", "correct_option_position"):
                    pair.pop(key, None)
            q.pop("legacy_points_earned", None)
            grouped.setdefault(q["subject"], []).append(q)
    deadline = attempt["deadline_at"]
    profile1, profile2 = COMBINATIONS[attempt["combination"]]
    scores_by_subject = decoded(attempt.get("scores_by_subject")) or {}
    if not scores_by_subject:
        calculated = {}
        if submitted:
            for question in snapshot["questions"]:
                calculated[question["subject"]] = calculated.get(question["subject"], 0) + question_score(
                    question, responses.get(str(question["question_id"]), {}),
                )
        if calculated and abs(sum(calculated.values()) - float(attempt["total_score"])) < 0.001:
            scores_by_subject = calculated
        elif snapshot.get("exam_mode") == "single" and snapshot.get("single_subject"):
            scores_by_subject = {snapshot["single_subject"]: float(attempt["total_score"])}
        else:
            scores_by_subject = {
                "kaz_history": float(attempt["kaz_history_score"]), "reading": float(attempt["reading_score"]),
                "math_literacy": float(attempt["math_score"]), profile1: float(attempt["subject1_score"]),
                profile2: float(attempt["subject2_score"]),
            }
    max_score = snapshot.get("max_score", sum(q.get("max_points", 1) for q in snapshot["questions"]))
    subject_results = []
    for subject in subjects:
        subject_max_score = sum(float(q.get("max_points", 1)) for q in snapshot["questions"] if q["subject"] == subject)
        subject_score = float(scores_by_subject.get(subject, 0))
        subject_results.append({
            "subject": subject, "label": SUBJECT_LABELS.get(subject, subject), "score": subject_score,
            "max_score": subject_max_score,
            "percentage": round(subject_score / subject_max_score * 100, 2) if subject_max_score else 0,
        })
    current = now()
    return {"id": attempt["id"], "status": attempt["status"],
            "lifecycle": lifecycle(submitted, deadline, current, attempt.get("completion_reason"), started=deadline is not None),
            "completion_reason": attempt.get("completion_reason"),
            **timing(attempt.get("activated_at") or (attempt["started_at"] if deadline else None), deadline, current),
            "combination": attempt["combination"],
            "variant_id": attempt["variant_id"], "rules_version": snapshot["version"], "title": snapshot["title"],
            "deadline_at": deadline,
            "submitted_at": attempt["submitted_at"], "revision": attempt["response_revision"],
            "requires_proctor_setup": attempt["status"] == "in_progress" and deadline is None,
            "camera_required": snapshot.get("camera_required", True),
            "proctor_status": attempt.get("proctor_status", "legacy"), "proctor_violations": attempt.get("proctor_violations", 0),
            "exam_mode": snapshot.get("exam_mode", "full"), "single_subject": snapshot.get("single_subject"),
            "duration_seconds": snapshot.get("duration_seconds", DURATION_SECONDS), "max_score": max_score,
            "scores_by_subject": {k: float(v) for k, v in scores_by_subject.items()},
            "subjects": subject_results,
            "scores": {"kaz_history": float(attempt["kaz_history_score"]), "reading": float(attempt["reading_score"]),
                       "math_literacy": float(attempt["math_score"]), "subject1": float(attempt["subject1_score"]),
                       "subject2": float(attempt["subject2_score"]), "total": float(attempt["total_score"])}, "questions": grouped}


@router.get("/attempts/{attempt_id}")
async def get_attempt(attempt_id: int, user: dict = Depends(require_student)):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        attempt = await owned_attempt(conn, attempt_id, user["id"])
        if attempt["deadline_at"] is not None and attempt["deadline_at"] <= now():
            attempt = await finish(conn, attempt)
        return public_attempt(attempt)


async def save_or_submit(attempt_id, data, user, submit=False):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        attempt = await owned_attempt(conn, attempt_id, user["id"])
        if attempt["deadline_at"] is None:
            raise HTTPException(409, "Алдымен камера мен толық экранды қосып, прокторингті бастаңыз")
        if attempt["status"] == "submitted" or attempt["deadline_at"] <= now():
            attempt = await finish(conn, attempt)
        else:
            require_proctor_lease(attempt, data.session_id, data.proctor_token)
            if data.revision != attempt["response_revision"]:
                raise HTTPException(409, "Жауаптар басқа терезеде өзгертілген. Бетті жаңартыңыз.")
            responses = decoded(attempt["responses"])
            responses.update(normalized_answers(decoded(attempt["snapshot"]), data))
            attempt = dict(await conn.fetchrow("UPDATE ent_trial_attempts SET responses=$2::jsonb,response_revision=response_revision+1 WHERE id=$1 RETURNING *", attempt_id, json.dumps(responses)))
            if submit:
                attempt = await finish(conn, attempt)
        return {"ok": True, "status": attempt["status"], "revision": attempt["response_revision"], "total_score": float(attempt["total_score"])}


@router.patch("/attempts/{attempt_id}/answers")
async def save_answers(attempt_id: int, data: AnswersIn, user: dict = Depends(require_student)):
    return await save_or_submit(attempt_id, data, user)


@router.post("/attempts/{attempt_id}/submit")
async def submit_attempt(attempt_id: int, data: AnswersIn, user: dict = Depends(require_student)):
    return await save_or_submit(attempt_id, data, user, submit=True)
