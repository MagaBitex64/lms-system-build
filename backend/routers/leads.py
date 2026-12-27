from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
import re
import json
from datetime import date, timedelta
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo
from pydantic import BaseModel, Field, field_validator

from core.db import get_pool
from core.consultation import ConsultationConfig, UTM_FIELDS
from core.xlsx import workbook
from core.deps import require_admin
from core.rate_limit import check_rate_limit, client_key

router = APIRouter(prefix="/leads", tags=["leads"])
admin_router = APIRouter(prefix="/admin/leads", tags=["admin"])


class LeadCreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    phone: str = Field(min_length=5, max_length=40)
    course: str = Field(min_length=2, max_length=160)
    branch: str = Field(default="", max_length=160)

    @field_validator('name', 'course', 'branch', mode='before')
    @classmethod
    def trim_text(cls, value):
        return ' '.join(value.split()) if isinstance(value, str) else value

    @field_validator('phone', mode='before')
    @classmethod
    def normalize_phone(cls, value):
        if not isinstance(value, str):
            raise ValueError('Телефон нөмірін тексеріңіз')
        phone = value.strip()
        if not re.fullmatch(r'\+?[0-9 ()-]+', phone):
            raise ValueError('Телефон нөмірін тексеріңіз')
        if '(' in phone or ')' in phone:
            if phone.count('(') != 1 or phone.count(')') != 1 or not re.search(r'\([0-9]{2,5}\)', phone):
                raise ValueError('Телефон нөмірін тексеріңіз')
        digits = re.sub(r'[^0-9]', '', phone)
        if phone.startswith('+') and (len(digits) != 11 or digits[0] != '7'):
            raise ValueError('Қазақстанның телефон нөмірін енгізіңіз')
        if len(digits) == 11 and digits[0] in '78':
            digits = digits[1:]
        if not re.fullmatch(r'[67][0-9]{9}', digits):
            raise ValueError('Қазақстанның телефон нөмірін енгізіңіз')
        return '+7' + digits

    @field_validator('course')
    @classmethod
    def allowed_course(cls, value):
        if value not in LEAD_COURSES:
            raise ValueError('Курсты тізімнен таңдаңыз')
        return value


# Public form subject values, not course database IDs or new course records.
LEAD_COURSES = frozenset({
    'Математика', 'Физика', 'Биология', 'Химия', 'Қазақстан тарихы',
    'Оқу сауаттылығы', 'Математикалық сауаттылық', 'Информатика',
})


Status = Literal["new", "contacted", "closed", "no_answer", "consulted", "enrolled", "declined", "archived"]
Audience = Literal["grade10", "grade11", "graduate", "parent"]
StudyFormat = Literal["online", "offline", "undecided"]
Path = Literal["quiz", "quick"]
ZONE = "Asia/Almaty"


class LeadStatusIn(BaseModel):
    status: Status | None = None
    manager_comment: str | None = Field(default=None, max_length=4000)
    assign_self: bool = False


class ConsultationLead(BaseModel):
    attempt_id: UUID
    source: Path
    started_path: Path | None = None
    name: str = Field(default="", max_length=120)
    phone: str = Field(max_length=40)
    audience: Audience | None = None
    study_format: StudyFormat | None = None
    consent: Literal[True]
    utm: dict[str, str] = Field(default_factory=dict, max_length=5)

    @field_validator("phone")
    @classmethod
    def normalize(cls, value):
        return LeadCreateIn.normalize_phone(value)

    @field_validator("utm")
    @classmethod
    def validate_utm(cls, value):
        if any(key not in UTM_FIELDS or len(text) > 200 for key, text in value.items()):
            raise ValueError("UTM параметрлерін тексеріңіз")
        return value


class AttemptEvent(BaseModel):
    attempt_id: UUID
    event: Literal["consultation_start", "consultation_step_1", "consultation_step_2", "consultation_step_3",
                   "consultation_quick_start", "consultation_whatsapp_click"]
    path: Path | None = None


async def settings(conn):
    raw = await conn.fetchval("SELECT published->'consultation' FROM landing_content WHERE singleton")
    return json.loads(raw) if isinstance(raw, str) else raw


async def record_event(conn, attempt_id, path, events):
    await conn.execute("""INSERT INTO consultation_attempts(id,started_path,events) VALUES($1,$2,$3)
        ON CONFLICT(id) DO UPDATE SET
        started_path=COALESCE(consultation_attempts.started_path, EXCLUDED.started_path),
        started_at=CASE WHEN consultation_attempts.started_path IS NULL AND EXCLUDED.started_path IS NOT NULL
                        THEN now() ELSE consultation_attempts.started_at END,
        events=ARRAY(SELECT DISTINCT unnest(consultation_attempts.events || EXCLUDED.events))""",
        attempt_id,path,events)


@router.post("/events")
async def track_event(data: AttemptEvent, request: Request):
    await check_rate_limit("consultation-event:"+client_key(request), 120, 60)
    pool = await get_pool()
    config = await settings(pool)
    if not config or not config["enabled"] or (data.event == "consultation_quick_start" and not config["quick_enabled"]):
        return {"ok": False}
    path = data.path if data.event != "consultation_whatsapp_click" else None
    if path is None and data.event != "consultation_whatsapp_click":
        raise HTTPException(422, "Өтінім жолын көрсетіңіз")
    events = {
        "consultation_step_1": ["consultation_start", "consultation_step_1"],
        "consultation_step_2": ["consultation_start", "consultation_step_1", "consultation_step_2"],
        "consultation_step_3": ["consultation_start", "consultation_step_1", "consultation_step_2", "consultation_step_3"],
        "consultation_quick_start": ["consultation_start", "consultation_quick_start"],
    }.get(data.event, [data.event])
    await record_event(pool, data.attempt_id, path, events)
    return {"ok": True}


@router.post("/consultation")
async def submit_consultation(data: ConsultationLead, request: Request):
    await check_rate_limit("consultation-lead:"+client_key(request), 20, 60)
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        # Serialize retries, including two requests that arrive before an attempt exists.
        await conn.execute("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", str(data.attempt_id))
        existing = await conn.fetchrow("SELECT id,status,phone FROM lead_requests WHERE attempt_id=$1",data.attempt_id)
        if existing:
            if existing["phone"] != data.phone:
                raise HTTPException(409, "Бұл өтінім жіберілген. Жаңа өтінім бастаңыз.")
            return {"id":existing["id"], "status":existing["status"], "created":False}
        config = await settings(conn)
        if not config or not config["enabled"] or (data.source == "quick" and not config["quick_enabled"]):
            raise HTTPException(409, "Бұл өтінім түрі қазір қолжетімсіз.")
        name = " ".join(data.name.split()) if data.source == "quiz" else ""
        audience, mode = (data.audience, data.study_format) if data.source == "quiz" else (None, None)
        if data.source == "quiz" and (len(name)<2 or not audience or not mode):
            raise HTTPException(422, "Аты-жөніңізді және жауаптарды тексеріңіз.")
        await conn.execute("SELECT pg_advisory_xact_lock(hashtextextended($1, 1))", data.phone)
        if await conn.fetchval("""SELECT 1 FROM lead_requests WHERE phone=$1 AND created_at>now()-interval '2 minutes' LIMIT 1""", data.phone):
            raise HTTPException(409, "Бұл нөмірден өтінім жақында жіберілді. Кейінірек қайталаңыз.")
        events = ["consultation_start","consultation_submit_success"]
        events += ["consultation_quick_start"] if data.source == "quick" else ["consultation_step_1","consultation_step_2","consultation_step_3"]
        await record_event(conn,data.attempt_id,data.started_path or data.source,events)
        row=await conn.fetchrow("""INSERT INTO lead_requests
          (name,phone,course,attempt_id,source,audience,audience_label,study_format,format_label,utm,consent_at)
          VALUES($1,$2,'',$3,$4,$5,$6,$7,$8,$9::jsonb,now()) RETURNING id,status""",
          name,data.phone,data.attempt_id,data.source,audience or "",config["audiences"][audience] if audience else "",
          mode or "",ConsultationConfig.label_format(config,audience,mode) if mode else "",json.dumps(data.utm))
        return {**dict(row),"created":True}


def public_lead(row) -> dict:
    fields = ("id", "name", "phone", "course", "branch", "status", "created_at", "updated_at",
              "source", "audience", "audience_label", "study_format", "format_label", "manager_comment", "manager_id", "consent_at")
    return {**{key:row[key] for key in fields}, "utm":json.loads(row["utm"]) if isinstance(row["utm"],str) else row["utm"]}


@router.post("")
async def create_lead(data: LeadCreateIn, request: Request):
    await check_rate_limit('lead:'+client_key(request), 20, 60)
    return await insert_lead(data)


@admin_router.post("")
async def create_admin_lead(data: LeadCreateIn, user: dict = Depends(require_admin)):
    await check_rate_limit('admin-lead:'+str(user['id']), 20, 60)
    return await insert_lead(data)


async def insert_lead(data: LeadCreateIn):
    pool = await get_pool()
    row = await pool.fetchrow(
        """
        INSERT INTO lead_requests (name, phone, course, branch)
        VALUES ($1, $2, $3, $4)
        RETURNING *
        """,
        data.name.strip(),
        data.phone.strip(),
        data.course.strip(),
        data.branch.strip(),
    )
    return {"id": row["id"], "status": row["status"]}


class LeadFilters(BaseModel):
    q: str = Field(default="", max_length=200)
    status: Status | Literal[""] = ""
    audience: Audience | Literal[""] = ""
    study_format: StudyFormat | Literal[""] = ""
    source: Path | Literal["", "legacy"] = ""
    start: date | None = None
    end: date | None = None
    ascending: bool = False
    page: int = Field(default=1, ge=1, le=100000)

    @field_validator("end")
    @classmethod
    def valid_end(cls, value):
        if value == date.max:
            raise ValueError("Күнді тексеріңіз")
        return value


def filters(data):
    if data.start and data.end and data.start > data.end:
        raise HTTPException(422,"Күн аралығын тексеріңіз")
    search=data.q.strip().replace("\\","\\\\").replace("%","\\%").replace("_","\\_")
    digits=re.sub(r"[^0-9]", "",data.q)
    phone = digits[-10:] if len(digits)==11 and digits[0] in "78" else digits
    return (data.status,data.audience,data.study_format,data.source, data.start,
            data.end+timedelta(days=1) if data.end else None, search, phone if not re.search(r"[^+0-9 ()-]",data.q) else "")


WHERE = """WHERE ($1='' OR status=$1) AND ($2='' OR audience=$2)
 AND ($3='' OR study_format=$3) AND ($4='' OR source=$4)
 AND ($5::date IS NULL OR created_at >= ($5::date::timestamp AT TIME ZONE 'Asia/Almaty'))
 AND ($6::date IS NULL OR created_at < ($6::date::timestamp AT TIME ZONE 'Asia/Almaty'))
 AND ($7='' OR name ILIKE '%'||$7||'%' OR course ILIKE '%'||$7||'%'
      OR ($8<>'' AND regexp_replace(phone, '[^0-9]', '', 'g') LIKE '%'||$8||'%'))"""


@admin_router.get("")
async def list_leads(response:Response,status: Status | Literal[""] = "", q: str = Query("",max_length=200), user: dict = Depends(require_admin)):
    response.headers["Cache-Control"]="no-store"
    # Preserve the dashboard and earlier clients.
    pool=await get_pool()
    rows=await pool.fetch(f"""SELECT * FROM lead_requests {WHERE}
        ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 ELSE 2 END,created_at DESC,id DESC LIMIT 500""",
        *filters(LeadFilters(q=q,status=status)))
    return {"items":[public_lead(row) for row in rows]}


@admin_router.post("/search")
async def search_leads(data: LeadFilters, response: Response, user: dict = Depends(require_admin)):
    response.headers["Cache-Control"]="no-store"
    pool=await get_pool()
    args=filters(data)
    direction="ASC" if data.ascending else "DESC"
    async with pool.acquire() as conn, conn.transaction(isolation="repeatable_read",readonly=True):
        total=await conn.fetchval(f"SELECT count(*) FROM lead_requests {WHERE}", *args)
        rows=await conn.fetch(f"SELECT * FROM lead_requests {WHERE} ORDER BY created_at {direction},id {direction} LIMIT 25 OFFSET $9", *args,(data.page-1)*25)
    return {"items":[public_lead(row) for row in rows],"total":total}


@admin_router.post("/export")
async def export_leads(data: LeadFilters,user: dict = Depends(require_admin)):
    pool=await get_pool()
    direction="ASC" if data.ascending else "DESC"
    rows=await pool.fetch(f"SELECT * FROM lead_requests {WHERE} ORDER BY created_at {direction},id {direction} LIMIT 50001",*filters(data))
    if len(rows)>50000:
        raise HTTPException(422,"Excel үшін күн аралығын қысқартыңыз")
    headers=["ID","Аты-жөні","Телефон","Санат","Оқу форматы","Дереккөз","Мәртебе","Күні (Алматы)","Курс","Филиал","Менеджер ID","Пікір",*UTM_FIELDS]
    values=[headers]
    for row in rows:
        lead=public_lead(row)
        values.append([lead["id"],lead["name"],lead["phone"],lead["audience_label"],lead["format_label"],lead["source"],lead["status"],
          lead["created_at"].astimezone(ZoneInfo(ZONE)).strftime("%Y-%m-%d %H:%M"),lead["course"],lead["branch"],
          lead["manager_id"],lead["manager_comment"],*(lead["utm"].get(key,"") for key in UTM_FIELDS)])
    return Response(workbook(values,"Өтінімдер"),media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition":'attachment; filename="fenomen-leads.xlsx"',"Cache-Control":"no-store"})


@admin_router.get("/analytics")
async def lead_analytics(response:Response, start:date|None=None,end:date|None=None,user:dict=Depends(require_admin)):
    response.headers["Cache-Control"]="no-store"
    _,_,_,_,lower,upper,_,_=filters(LeadFilters(start=start,end=end))
    pool=await get_pool()
    counts=await pool.fetchrow("""SELECT count(*) total,
      count(*) FILTER(WHERE created_at >= date_trunc('day',now() AT TIME ZONE 'Asia/Almaty') AT TIME ZONE 'Asia/Almaty') today,
      count(*) FILTER(WHERE status='new') new,count(*) FILTER(WHERE status='enrolled') enrolled FROM lead_requests""")
    rows=await pool.fetch("""SELECT a.started_path,count(*) attempts,count(l.id) submitted,
      count(*) FILTER(WHERE 'consultation_step_1'=ANY(a.events)) step1,
      count(*) FILTER(WHERE 'consultation_step_2'=ANY(a.events)) step2,
      count(*) FILTER(WHERE 'consultation_step_3'=ANY(a.events)) step3,
      count(*) FILTER(WHERE 'consultation_quick_start'=ANY(a.events)) quick,
      count(*) FILTER(WHERE 'consultation_whatsapp_click'=ANY(a.events)) whatsapp
      FROM consultation_attempts a LEFT JOIN lead_requests l ON l.attempt_id=a.id
      WHERE ($1::date IS NULL OR a.started_at>=($1::date::timestamp AT TIME ZONE 'Asia/Almaty'))
      AND ($2::date IS NULL OR a.started_at<($2::date::timestamp AT TIME ZONE 'Asia/Almaty'))
      GROUP BY a.started_path""",lower,upper)
    return {"counts":dict(counts),"paths":[dict(row) for row in rows]}


@admin_router.get("/{lead_id}")
async def lead_details(lead_id:int,response:Response,user:dict=Depends(require_admin)):
    response.headers["Cache-Control"]="no-store"
    pool=await get_pool()
    row=await pool.fetchrow("SELECT * FROM lead_requests WHERE id=$1",lead_id)
    if not row:
        raise HTTPException(404,"Өтінім табылмады")
    history=await pool.fetch("""SELECT actor_name,previous_status,status,created_at FROM lead_status_history
      WHERE lead_id=$1 ORDER BY id DESC""",lead_id)
    return {"lead":public_lead(row),"history":[dict(entry) for entry in history]}


@admin_router.patch("/{lead_id}")
async def update_lead_status(lead_id:int,data:LeadStatusIn,response:Response,user:dict=Depends(require_admin)):
    response.headers["Cache-Control"]="no-store"
    pool=await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        old=await conn.fetchrow("SELECT * FROM lead_requests WHERE id=$1 FOR UPDATE",lead_id)
        if not old:
            raise HTTPException(404,"Өтінім табылмады")
        row=await conn.fetchrow("""UPDATE lead_requests SET status=COALESCE($2,status),
          manager_comment=COALESCE($3,manager_comment),manager_id=COALESCE($4,manager_id),updated_at=now()
          WHERE id=$1 RETURNING *""",lead_id,data.status,data.manager_comment,user["id"] if data.assign_self else None)
        if old["status"]!=row["status"]:
            await conn.execute("""INSERT INTO lead_status_history(lead_id,actor_id,actor_name,previous_status,status)
              VALUES($1,$2,$3,$4,$5)""",lead_id,user["id"],user["full_name"],old["status"],row["status"])
        return public_lead(row)
