from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from core.access import (
    ensure_course_access,
    ensure_course_owner,
    ensure_item_access,
    get_item_or_404,
    is_enrolled,
    is_item_unlocked,
)
from core.db import get_pool
from core.content_access import topic_sql
from core.access_management import AccessIn as ItemAccessIn, QuizAccessRulesIn, validate_targets, write_grants
from core.course_sections import lock_course, normalize_item_order, require_same_ids, validate_section
from core.deps import get_current_user, require_admin, require_teacher
from core.ent_rules import SUBJECT_LABELS
from storage.local import storage

router = APIRouter(prefix="/courses", tags=["courses"])
from routers.course_sections import router as section_router
router.include_router(section_router)


class CourseIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=5000)
    announcement: str = Field(default="", max_length=5000)
    is_published: bool = False
    ent_subject: str | None = None


class CourseCreateIn(CourseIn):
    teacher_id: int | None = Field(default=None, gt=0)
    grade_level: str | None = Field(default=None, pattern=r"^(?:[1-9]|10|11|ent)$")


class CourseSettingsIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=5000)
    announcement: str = Field(default="", max_length=5000)
    grade_level: str | None = Field(default=None, pattern=r"^(?:[1-9]|10|11|ent)$")
    teacher_id: int | None = Field(default=None, gt=0)


class CourseArchiveIn(BaseModel):
    archived: bool


class CourseAnnouncementIn(BaseModel):
    announcement: str = Field(max_length=5000)


class CourseSubjectIn(BaseModel):
    confirm_subject_change: bool = False
    subject: str = Field(min_length=1, max_length=50)


class ItemIn(BaseModel):
    type: str = Field(pattern="^(lesson|quiz|homework)$")
    title: str = Field(min_length=1, max_length=200)
    is_visible: bool = True
    sequential_unlock: bool = False
    note: str = Field(default="", max_length=5000)
    section_id: int | None = Field(default=None, gt=0)


class ItemUpdate(BaseModel):
    title: str | None = None
    is_visible: bool | None = None
    sequential_unlock: bool | None = None
    note: str | None = None


class ReorderIn(BaseModel):
    item_ids: list[int] = Field(max_length=10000)
    section_id: int | None = Field(default=None, gt=0)




class LessonIn(BaseModel):
    content: str = Field(default="", max_length=50000)
    youtube_url: str = Field(default="", max_length=500)


class MaterialIn(BaseModel):
    kind: str = Field(pattern="^(file|link)$")
    file_id: int | None = None
    url: str = Field(default="", max_length=1000)
    label: str = Field(default="", max_length=200)


# ---------- Catalog ----------

@router.get("")
async def list_catalog(
    page: int = Query(1, ge=1),
    per_page: int = Query(12, ge=1, le=50),
    q: str = Query("", max_length=200),
    user: dict = Depends(get_current_user),
):
    """Published course catalog with search + pagination. All roles."""
    pool = await get_pool()
    offset = (page - 1) * per_page
    like = f"%{q}%"
    rows = await pool.fetch(
        """
        SELECT c.id, c.title, c.description, c.is_published, c.created_at, c.ent_subject,
               u.full_name AS teacher_name,
               (SELECT COUNT(*) FROM course_items ci WHERE ci.course_id = c.id AND ci.is_visible) AS item_count,
               (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id AND e.status = 'approved') AS student_count,
               (SELECT e.status FROM enrollments e WHERE e.course_id = c.id AND e.student_id = $5) AS enrollment_status,
               COUNT(*) OVER() AS total
        FROM courses c JOIN users u ON u.id = c.teacher_id
        WHERE c.is_published AND ($1 = '' OR c.title ILIKE $2 OR c.description ILIKE $2 OR u.full_name ILIKE $2)
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT $3 OFFSET $4
        """,
        q,
        like,
        per_page,
        offset,
        user["id"],
    )
    total = rows[0]["total"] if rows else await pool.fetchval(
        """SELECT count(*) FROM courses c JOIN users u ON u.id=c.teacher_id
        WHERE c.is_published AND ($1='' OR c.title ILIKE $2 OR c.description ILIKE $2 OR u.full_name ILIKE $2)""",q,like)
    items = []
    for r in rows:
        d = dict(r)
        d.pop("total")
        d["created_at"] = str(d["created_at"])
        if user["role"] == "student":
            d["enrollment_status"] = r["enrollment_status"]
        else:
            d.pop("enrollment_status", None)
        items.append(d)
    return {"items": items, "total": total, "page": page, "per_page": per_page}


@router.get("/mine")
async def my_courses(user: dict = Depends(get_current_user)):
    pool = await get_pool()
    if user["role"] == "teacher" or user["role"] == "admin":
        rows = await pool.fetch(
            """
            SELECT c.*, u.full_name AS teacher_name,
                   (SELECT COUNT(*) FROM course_items ci WHERE ci.course_id = c.id) AS item_count,
                   (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id AND e.status = 'approved') AS student_count
            FROM courses c JOIN users u ON u.id = c.teacher_id
            WHERE ($1 = 'admin' OR c.teacher_id = $2)
            ORDER BY c.created_at DESC
            """,
            user["role"],
            user["id"],
        )
        return [dict(r) | {"created_at": str(r["created_at"])} for r in rows]
    if user["role"] == "student":
        rows = await pool.fetch(
            """
            SELECT c.id, c.title, c.description, c.is_published, c.created_at, u.full_name AS teacher_name,
                   e.status AS enrollment_status
            FROM enrollments e
            JOIN courses c ON c.id = e.course_id
            JOIN users u ON u.id = c.teacher_id
            WHERE e.student_id = $1 AND e.status IN ('approved','pending')
            ORDER BY e.requested_at DESC
            """,
            user["id"],
        )
        return [dict(r) | {"created_at": str(r["created_at"])} for r in rows]
    return []


# ---------- Course CRUD (teacher) ----------

@router.get("/available-teachers")
async def available_teachers(user: dict = Depends(require_admin)):
    pool = await get_pool()
    rows = await pool.fetch("SELECT id, full_name FROM users WHERE role='teacher' AND NOT is_blocked ORDER BY full_name, id")
    return [dict(row) for row in rows]


@router.post("")
async def create_course(data: CourseCreateIn, user: dict = Depends(require_teacher)):
    if data.ent_subject is not None and data.ent_subject not in SUBJECT_LABELS:
        raise HTTPException(status_code=422, detail="Дұрыс ҰБТ пәнін таңдаңыз")
    if not data.title.strip():
        raise HTTPException(422, "Курс атауын енгізіңіз")
    teacher_id = data.teacher_id or user["id"]
    if teacher_id != user["id"] and user["role"] != "admin":
        raise HTTPException(403, "Мұғалімді тек әкімші тағайындай алады")
    pool = await get_pool()
    row = await pool.fetchrow(
        """
        INSERT INTO courses (teacher_id, title, description, announcement, is_published, ent_subject, grade_level)
        SELECT id, $2, $3, $4, $5, $6, $7 FROM users
        WHERE id = $1 AND NOT is_blocked AND (role = 'teacher' OR id = $8)
        RETURNING *
        """,
        teacher_id,
        data.title.strip(),
        data.description,
        data.announcement,
        data.is_published,
        data.ent_subject,
        data.grade_level,
        user["id"],
    )
    if row is None:
        raise HTTPException(422, "Белсенді мұғалімді таңдаңыз")
    return dict(row) | {"created_at": str(row["created_at"])}


@router.patch("/{course_id}/settings")
async def update_course_settings(course_id: int, data: CourseSettingsIn, user: dict = Depends(require_teacher)):
    await ensure_course_owner(user, course_id)
    if not data.title.strip():
        raise HTTPException(422, "Курс атауын енгізіңіз")
    if data.teacher_id is not None and user['role'] != 'admin':
        raise HTTPException(403, "Мұғалімді тек әкімші тағайындай алады")
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await lock_course(conn, course_id)
        if data.teacher_id is not None and not await conn.fetchval(
            "SELECT EXISTS(SELECT 1 FROM users WHERE id=$1 AND NOT is_blocked AND (role='teacher' OR id=$2))", data.teacher_id, user['id']
        ):
            raise HTTPException(422, "Белсенді мұғалімді таңдаңыз")
        await conn.execute("""UPDATE courses SET title=$2, description=$3, announcement=$4,
            grade_level=$5, teacher_id=COALESCE($6,teacher_id) WHERE id=$1""",
            course_id, data.title.strip(), data.description, data.announcement, data.grade_level, data.teacher_id)
    return {"ok": True}


@router.patch("/{course_id}/archive")
async def archive_course(course_id: int, data: CourseArchiveIn, user: dict = Depends(require_teacher)):
    await ensure_course_owner(user, course_id)
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await lock_course(conn, course_id)
        if data.archived:
            await conn.fetch("SELECT q.item_id FROM quizzes q JOIN course_items ci ON ci.id=q.item_id WHERE ci.course_id=$1 ORDER BY q.item_id FOR UPDATE OF q", course_id)
            if await conn.fetchval("""SELECT EXISTS(SELECT 1 FROM quiz_starts s JOIN course_items ci ON ci.id=s.quiz_id
                WHERE ci.course_id=$1 AND (s.deadline_at IS NULL OR s.deadline_at>now())
                AND NOT EXISTS(SELECT 1 FROM quiz_attempts a WHERE a.quiz_id=s.quiz_id AND a.student_id=s.student_id AND a.attempt_number=s.attempt_number))""", course_id):
                raise HTTPException(409, "Курста аяқталмаған тест бар")
        await conn.execute("UPDATE courses SET is_archived=$2, is_published=false WHERE id=$1", course_id, data.archived)
    return {"ok": True}


@router.patch("/{course_id}/announcement")
async def update_course_announcement(course_id: int, data: CourseAnnouncementIn, user: dict = Depends(require_teacher)):
    await ensure_course_owner(user, course_id)
    pool = await get_pool()
    await pool.execute("UPDATE courses SET announcement=$2 WHERE id=$1", course_id, data.announcement.strip())
    return {"announcement": data.announcement.strip()}


@router.put("/{course_id}/ent-subject")
async def set_course_ent_subject(course_id: int, data: CourseSubjectIn, user: dict = Depends(require_admin)):
    course = await ensure_course_owner(user, course_id)
    if data.subject not in SUBJECT_LABELS:
        raise HTTPException(status_code=422, detail="Дұрыс ҰБТ пәнін таңдаңыз")
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        current = await conn.fetchval("SELECT ent_subject FROM courses WHERE id=$1 FOR UPDATE", course_id)
        if current and current != data.subject and not data.confirm_subject_change:
            raise HTTPException(409, "Пән өзгерісін растаңыз. Бұрынғы нұсқалар мен нәтижелер өзгермейді")
        await conn.execute("UPDATE courses SET ent_subject=$2 WHERE id=$1", course_id, data.subject)
    return {"ok": True, "ent_subject": data.subject}


@router.put("/{course_id}")
async def update_course(course_id: int, data: CourseIn, user: dict = Depends(require_teacher)):
    await ensure_course_owner(user, course_id)
    pool = await get_pool()
    row = await pool.fetchrow(
        """
        UPDATE courses SET title = $1, description = $2, announcement = $3, is_published = $4
        WHERE id = $5 AND (NOT is_archived OR NOT $4) RETURNING *
        """,
        data.title.strip(),
        data.description,
        data.announcement,
        data.is_published,
        course_id,
    )
    if row is None:
        raise HTTPException(409, "Алдымен курсты мұрағаттан шығарыңыз")
    return dict(row) | {"created_at": str(row["created_at"])}


@router.delete("/{course_id}")
async def delete_course(course_id: int, user: dict = Depends(get_current_user)):
    """Delete course. Only teacher/admin with ownership can delete."""
    # Check admin first (can delete any course)
    pool = await get_pool()
    if user["role"] != "admin":
        # Teachers can only delete their own courses
        if user["role"] != "teacher":
            raise HTTPException(status_code=403, detail="Only teachers and admins can delete courses")
        course = await pool.fetchrow("SELECT teacher_id FROM courses WHERE id = $1", course_id)
        if course is None:
            raise HTTPException(status_code=404, detail="Course not found")
        if course["teacher_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="You do not have permission to delete this course")
    else:
        # Admin - just check if course exists
        course = await pool.fetchrow("SELECT 1 FROM courses WHERE id = $1", course_id)
        if course is None:
            raise HTTPException(status_code=404, detail="Course not found")
    
    await pool.execute("DELETE FROM courses WHERE id = $1", course_id)

    return {"ok": True, "message": "Course deleted successfully"}


# ---------- Course detail ----------

@router.get("/{course_id}/student-preview/{student_id}")
async def student_course_preview(course_id: int, student_id: int, user: dict = Depends(require_teacher)):
    await ensure_course_owner(user, course_id)
    pool = await get_pool()
    student = await pool.fetchrow("SELECT id, role FROM users WHERE id=$1 AND role='student' AND NOT is_blocked", student_id)
    if student is None or not await is_enrolled(student_id, course_id):
        raise HTTPException(404, "Курсқа тіркелген оқушы табылмады")
    return await course_detail(course_id, dict(student))


@router.get("/{course_id}")
async def course_detail(course_id: int, user: dict = Depends(get_current_user)):
    pool = await get_pool()
    course = await pool.fetchrow(
        """
        SELECT c.*, u.full_name AS teacher_name FROM courses c
        JOIN users u ON u.id = c.teacher_id WHERE c.id = $1
        """,
        course_id,
    )
    if course is None:
        raise HTTPException(status_code=404, detail="Course not found")

    is_owner = user["role"] == "admin" or (user["role"] == "teacher" and course["teacher_id"] == user["id"])
    if not is_owner and not course["is_published"]:
        raise HTTPException(status_code=403, detail="This course is not published")
    enrolled = user["role"] == "student" and await is_enrolled(user["id"], course_id)

    # Guests / non-enrolled students see only the public summary
    if not is_owner and not enrolled:
        if not course["is_published"]:
            raise HTTPException(status_code=404, detail="Course not found")
        e = None
        if user["role"] == "student":
            e = await pool.fetchrow(
                "SELECT status FROM enrollments WHERE course_id = $1 AND student_id = $2", course_id, user["id"]
            )
        return {
            "id": course["id"],
            "title": course["title"],
            "description": course["description"],
            "grade_level": course["grade_level"],
            "teacher_name": course["teacher_name"],
            "is_published": course["is_published"],
            "enrollment_status": e["status"] if e else None,
            "items": None,
        }

    items_rows = await pool.fetch(
        """
        SELECT ci.*, CASE WHEN q.scoring_mode='points' THEN (SELECT COALESCE(sum(points),0) FROM quiz_questions WHERE quiz_id=ci.id)
                         ELSE q.max_score END AS quiz_max_score, q.weight_pct AS quiz_weight,
               q.open_at AS quiz_open_at, q.deadline_at AS quiz_deadline_at, q.close_at AS quiz_close_at,
               q.time_limit_minutes,
               h.deadline_at AS hw_deadline_at, h.open_at AS hw_open_at, h.close_at AS hw_close_at,
               h.max_score AS hw_max_score, h.weight_pct AS hw_weight
        FROM course_items ci
        LEFT JOIN quizzes q ON q.item_id = ci.id
        LEFT JOIN homework h ON h.item_id = ci.id
        WHERE ci.course_id = $1
        ORDER BY ci.position, ci.id
        """,
        course_id,
    )
    item_ids = [r["id"] for r in items_rows]
    access_group_map: dict[int, list[int]] = {item_id: [] for item_id in item_ids}
    access_student_map: dict[int, list[int]] = {item_id: [] for item_id in item_ids}
    if is_owner and item_ids:
        access_group_rows = await pool.fetch(
            "SELECT item_id, group_id,max_attempts,deadline_at FROM item_group_access WHERE item_id = ANY($1::bigint[])",
            item_ids,
        )
        access_student_rows = await pool.fetch(
            "SELECT item_id, student_id,max_attempts,deadline_at FROM item_student_access WHERE item_id = ANY($1::bigint[])",
            item_ids,
        )
        for row in access_group_rows:
            access_group_map.setdefault(row["item_id"], []).append(row["group_id"])
        for row in access_student_rows:
            access_student_map.setdefault(row["item_id"], []).append(row["student_id"])

    student_states = {}
    first_incomplete_position = None
    if user['role'] == 'student' and item_ids:
        rows = await pool.fetch(
            f"""SELECT ci.id,ci.position,ci.is_visible,ci.type,q.item_id quiz_id,
            qa.id attempt_id,qa.auto_score,qa.manual_score,hs.id submission_id,hs.grade,
            {topic_sql()} topic_open
            FROM course_items ci LEFT JOIN quizzes q ON q.item_id=ci.id
            LEFT JOIN LATERAL (SELECT * FROM quiz_attempts a WHERE a.quiz_id=ci.id AND a.student_id=$2
                ORDER BY (a.auto_score+COALESCE(a.manual_score,0))/NULLIF(COALESCE(a.max_score_snapshot,q.max_score),0) DESC,a.attempt_number DESC LIMIT 1) qa ON true
            LEFT JOIN homework_submissions hs ON hs.homework_id=ci.id AND hs.student_id=$2
            WHERE ci.course_id=$1""",course_id,user['id'])
        student_states = {row['id']:row for row in rows}
        incomplete = [row['position'] for row in rows if row['is_visible'] and row['topic_open']
            and (row['quiz_id'] is not None or row['type']=='homework')
            and (row['attempt_id'] is None if row['quiz_id'] is not None else row['submission_id'] is None)]
        first_incomplete_position = min(incomplete) if incomplete else None

    items = []
    for r in items_rows:
        if user["role"] == "student" and not r["is_visible"]:
            continue
        topic_open = True
        sequential_locked = False
        if user["role"] == "student":
            state = student_states[r['id']]
            topic_open = state['topic_open']
            sequential_locked = bool(r['sequential_unlock'] and first_incomplete_position is not None and first_incomplete_position < r['position'])
        d = {
            "id": r["id"],
            "type": r["type"],
            "title": r["title"],
            "position": r["position"],
            "section_id": r["section_id"],
            "is_visible": r["is_visible"],
            "access_configured": r["access_configured"],
            "sequential_unlock": r["sequential_unlock"],
            "note": r["note"],
            "open_at": str(r["quiz_open_at"] or r["hw_open_at"]) if (r["quiz_open_at"] or r["hw_open_at"]) else None,
            "deadline_at": str(r["quiz_deadline_at"] or r["hw_deadline_at"]) if (r["quiz_deadline_at"] or r["hw_deadline_at"]) else None,
            "close_at": str(r["quiz_close_at"] or r["hw_close_at"]) if (r["quiz_close_at"] or r["hw_close_at"]) else None,
            "time_limit_minutes": r["time_limit_minutes"],
            "weight_pct": float(r["quiz_weight"] or r["hw_weight"] or 0),
            "max_score": r["quiz_max_score"] or r["hw_max_score"],
        }
        if user["role"] == "student":
            d["topic_open"] = topic_open
            d["locked"] = (not topic_open) or sequential_locked
            state = student_states[r['id']]
            if r['quiz_max_score'] is not None:
                d['completed'] = state['attempt_id'] is not None
                d['score'] = float(state['auto_score']+(state['manual_score'] or 0)) if state['attempt_id'] else None
            elif r['type']=='homework':
                d['completed'] = state['submission_id'] is not None
                d['score'] = float(state['grade']) if state['grade'] is not None else None
        if is_owner:
            d["access_group_ids"] = access_group_map.get(r["id"], [])
            d["access_student_ids"] = access_student_map.get(r["id"], [])
            if r['type'] == 'quiz':
                d['quiz_access_rules'] = [{'target_type':'group','target_id':a['group_id'],'max_attempts':a['max_attempts'],'deadline_at':str(a['deadline_at']) if a['deadline_at'] else None} for a in access_group_rows if a['item_id']==r['id']] + [{'target_type':'student','target_id':a['student_id'],'max_attempts':a['max_attempts'],'deadline_at':str(a['deadline_at']) if a['deadline_at'] else None} for a in access_student_rows if a['item_id']==r['id']]
        items.append(d)

    groups = None
    students = None
    if is_owner:
        group_rows = await pool.fetch(
            """
            SELECT g.id, g.code, g.title, g.direction, g.stream, g.capacity,
                   (SELECT COUNT(*) FROM group_students gs WHERE gs.group_id = g.id) AS student_count
            FROM course_groups cg
            JOIN groups g ON g.id = cg.group_id
            WHERE cg.course_id = $1
            ORDER BY g.code
            """,
            course_id,
        )
        groups = [dict(g) for g in group_rows]
        student_rows = await pool.fetch(
            """
            SELECT DISTINCT u.id, u.full_name, u.email, e.direct_enrollment,
                   (e.direct_enrollment IS NULL) AS legacy_access
            FROM enrollments e
            JOIN users u ON u.id = e.student_id
            WHERE e.course_id = $1 AND e.status = 'approved'
            ORDER BY u.full_name
            """,
            course_id,
        )
        student_ids = [student["id"] for student in student_rows]
        group_membership_rows = await pool.fetch(
            """
            SELECT gs.student_id, g.id, g.code
            FROM group_students gs
            JOIN groups g ON g.id = gs.group_id
            JOIN course_groups cg ON cg.group_id = g.id AND cg.course_id = $1
            WHERE gs.student_id = ANY($2::bigint[])
            ORDER BY gs.student_id, g.code
            """,
            course_id,
            student_ids,
        ) if student_ids else []
        groups_by_student: dict[int, list[dict]] = {}
        for group in group_membership_rows:
            groups_by_student.setdefault(group["student_id"], []).append(
                {"id": group["id"], "code": group["code"]}
            )
        students = []
        for student in student_rows:
            students.append(dict(student) | {"groups": groups_by_student.get(student["id"], [])})

    sections = await pool.fetch('SELECT id,title,position,access_restricted FROM course_sections WHERE course_id=$1 ORDER BY position,id', course_id)
    section_data = [dict(s) for s in sections]
    if is_owner:
        for section in section_data:
            section['access_group_ids'] = []
            section['access_student_ids'] = []
            section['quiz_access_rules'] = []
        by_id = {s['id']: s for s in section_data}
        for target in ('group','student'):
            grants = await pool.fetch(f'SELECT a.* FROM section_{target}_access a JOIN course_sections s ON s.id=a.section_id WHERE s.course_id=$1', course_id)
            for grant in grants:
                sec = by_id[grant['section_id']]
                sec[f'access_{target}_ids'].append(grant[f'{target}_id'])
                sec['quiz_access_rules'].append({'target_type':target,'target_id':grant[f'{target}_id'],'max_attempts':grant['max_attempts'],'deadline_at':str(grant['deadline_at']) if grant['deadline_at'] else None})
    return {
        "id": course["id"],
        "title": course["title"],
        "description": course["description"],
        "grade_level": course["grade_level"],
        "announcement": course["announcement"],
        "teacher_id": course["teacher_id"],
        "teacher_name": course["teacher_name"],
        "is_published": course["is_published"],
        "is_archived": course["is_archived"],
        "is_owner": is_owner,
        "ent_subject": course["ent_subject"] if is_owner else None,
        "enrollment_status": "approved" if enrolled else None,
        "items": items,
        "sections": section_data,
        "groups": groups,
        "students": students,
    }


# ---------- Items ----------

@router.post("/{course_id}/items")
async def create_item(course_id: int, data: ItemIn, user: dict = Depends(require_teacher)):
    await ensure_course_owner(user, course_id)
    pool = await get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            await lock_course(conn, course_id)
            await validate_section(conn, course_id, data.section_id)
            pos = await conn.fetchval(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM course_items WHERE course_id = $1", course_id
            )
            item = await conn.fetchrow(
                """
                INSERT INTO course_items (course_id, type, title, position, is_visible, sequential_unlock, note, section_id)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *
                """,
                course_id,
                data.type,
                data.title.strip(),
                pos,
                data.is_visible,
                data.sequential_unlock,
                data.note,
                data.section_id,
            )
            if data.type == "lesson":
                await conn.execute("INSERT INTO lessons (item_id) VALUES ($1)", item["id"])
            elif data.type == "quiz":
                await conn.execute("INSERT INTO quizzes (item_id,scoring_mode) VALUES ($1,'points')", item["id"])
            elif data.type == "homework":
                await conn.execute("INSERT INTO homework (item_id) VALUES ($1)", item["id"])
            await normalize_item_order(conn, course_id)
            item = await conn.fetchrow('SELECT * FROM course_items WHERE id=$1', item['id'])
    return dict(item) | {"created_at": str(item["created_at"])}


@router.post("/items/{item_id}/duplicate")
async def duplicate_item(item_id: int, user: dict = Depends(require_teacher)):
    item = await get_item_or_404(item_id)
    course_id = item['course_id']
    await ensure_course_owner(user, course_id)
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await lock_course(conn, course_id)
        source = await conn.fetchrow('SELECT * FROM course_items WHERE id=$1 FOR UPDATE', item_id)
        if source is None:
            raise HTTPException(404, "Материал табылмады")
        new_id = await conn.fetchval("""INSERT INTO course_items (course_id,type,title,position,is_visible,sequential_unlock,note,section_id)
            SELECT course_id,type,left(title,190)||' (көшірме)',(SELECT COALESCE(max(position),-1)+1 FROM course_items WHERE course_id=$2),false,sequential_unlock,note,section_id
            FROM course_items WHERE id=$1 RETURNING id""", item_id, course_id)
        if source['type'] == 'lesson':
            await conn.execute('INSERT INTO lessons(item_id,content,youtube_url) SELECT $2,content,youtube_url FROM lessons WHERE item_id=$1', item_id, new_id)
            await conn.execute('INSERT INTO lesson_materials(lesson_id,kind,file_id,url,label) SELECT $2,kind,file_id,url,label FROM lesson_materials WHERE lesson_id=$1', item_id, new_id)
        elif source['type'] == 'homework':
            await conn.execute('INSERT INTO homework(item_id,description,max_score,weight_pct) SELECT $2,description,max_score,0 FROM homework WHERE item_id=$1', item_id, new_id)
        elif source['type'] == 'quiz':
            await conn.fetchrow('SELECT item_id FROM quizzes WHERE item_id=$1 FOR UPDATE', item_id)
            await conn.execute('''INSERT INTO quizzes(item_id,max_score,weight_pct,time_limit_minutes,shuffle_questions,shuffle_options,scoring_mode)
                SELECT $2,max_score,0,time_limit_minutes,shuffle_questions,shuffle_options,scoring_mode FROM quizzes WHERE item_id=$1''', item_id, new_id)
            for question in await conn.fetch('SELECT id FROM quiz_questions WHERE quiz_id=$1 ORDER BY position,id', item_id):
                question_id = await conn.fetchval('''INSERT INTO quiz_questions(quiz_id,type,prompt,image_file_id,explanation,points,position)
                    SELECT $2,type,prompt,image_file_id,explanation,points,position FROM quiz_questions WHERE id=$1 RETURNING id''', question['id'], new_id)
                await conn.execute('''INSERT INTO question_options(question_id,text,is_correct,position,image_file_id)
                    SELECT $2,text,is_correct,position,image_file_id FROM question_options WHERE question_id=$1''', question['id'], question_id)
        await normalize_item_order(conn, course_id)
    return {"id": new_id}


@router.patch("/items/{item_id}")
async def update_item(item_id: int, data: ItemUpdate, user: dict = Depends(require_teacher)):
    item = await get_item_or_404(item_id)
    await ensure_course_owner(user, item["course_id"])
    pool = await get_pool()
    row = await pool.fetchrow(
        """
        UPDATE course_items SET
            title = COALESCE($1, title),
            is_visible = COALESCE($2, is_visible),
            sequential_unlock = COALESCE($3, sequential_unlock),
            note = COALESCE($4, note)
        WHERE id = $5 RETURNING *
        """,
        data.title,
        data.is_visible,
        data.sequential_unlock,
        data.note,
        item_id,
    )
    return dict(row) | {"created_at": str(row["created_at"])}


@router.put("/items/{item_id}/access")
async def update_item_access(item_id: int, data: ItemAccessIn, user: dict = Depends(require_teacher)):
    item = await get_item_or_404(item_id)
    await ensure_course_owner(user, item["course_id"])
    if data.quiz_rules is not None and item['type'] != 'quiz':
        raise HTTPException(422, 'Attempt rules are only supported for topical tests')
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await lock_course(conn, item['course_id'])
        await conn.fetchrow('SELECT item_id FROM quizzes WHERE item_id=$1 FOR UPDATE', item_id)
        group_ids, student_ids = await validate_targets(conn, item['course_id'], data)
        await write_grants(conn, 'item', item_id, group_ids, student_ids, data.quiz_rules)
        await conn.execute('UPDATE course_items SET access_configured=true WHERE id=$1',item_id)
    return {"ok": True, "group_ids": group_ids, "student_ids": student_ids}


@router.delete("/items/{item_id}")
async def delete_item(item_id: int, user: dict = Depends(require_teacher)):
    item = await get_item_or_404(item_id)
    await ensure_course_owner(user, item["course_id"])
    pool = await get_pool()
    await pool.execute("DELETE FROM course_items WHERE id = $1", item_id)
    return {"ok": True}


@router.post("/{course_id}/items/reorder")
async def reorder_items(course_id: int, data: ReorderIn, user: dict = Depends(require_teacher)):
    await ensure_course_owner(user, course_id)
    pool = await get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            await lock_course(conn, course_id)
            await validate_section(conn, course_id, data.section_id)
            rows = await conn.fetch('SELECT id,section_id FROM course_items WHERE course_id=$1', course_id)
            scoped = 'section_id' in data.model_fields_set
            require_same_ids(data.item_ids, [row['id'] for row in rows if not scoped or row['section_id'] == data.section_id])
            for pos, item_id in enumerate(data.item_ids):
                await conn.execute(
                    "UPDATE course_items SET position = $1 WHERE id = $2 AND course_id = $3",
                    pos,
                    item_id,
                    course_id,
                )
            await normalize_item_order(conn, course_id)
    return {"ok": True}


# ---------- Lessons ----------

@router.get("/lessons/{item_id}")
async def get_lesson(item_id: int, user: dict = Depends(get_current_user)):
    item, _course = await ensure_item_access(user, item_id)
    if item["type"] != "lesson":
        raise HTTPException(status_code=404, detail="Not a lesson")
    pool = await get_pool()
    lesson = await pool.fetchrow("SELECT * FROM lessons WHERE item_id = $1", item_id)
    materials = await pool.fetch(
        """
        SELECT lm.id, lm.kind, lm.url, lm.label, lm.file_id, f.original_name, f.mime, f.size
        FROM lesson_materials lm LEFT JOIN files f ON f.id = lm.file_id
        WHERE lm.lesson_id = $1 ORDER BY lm.id
        """,
        item_id,
    )
    is_owner = user["role"] == "admin" or (user["role"] == "teacher" and _course["teacher_id"] == user["id"])
    quiz = await pool.fetchrow("SELECT * FROM quizzes WHERE item_id = $1", item_id)
    quiz_data = {}
    if quiz:
        from routers.quizzes import get_quiz
        quiz_data = await get_quiz(item_id, user=user)
    attempt = quiz_data.get('attempt')
    quiz_started = quiz_data.get('quiz_started', False)
    questions = quiz_data.get('questions', [])
    total_points = quiz_data.get('total_points')
    question_count = quiz_data.get('question_count', 0)
    attempt_out = attempt
    return {
        **{key: quiz_data.get(key) for key in ('server_time','attempt_deadline_at','remaining_seconds','revision','saved_answers')},
        "type": "lesson",
        "is_owner": is_owner,
        "item": {"id": item["id"], "title": item["title"], "note": item["note"], "course_id": item["course_id"]},
        "content": lesson["content"],
        "youtube_url": lesson["youtube_url"],
        "materials": [dict(m) for m in materials],
        "has_quiz": quiz is not None,
        "has_history": quiz_data.get("has_history", False),
        "quiz_started": quiz_started,
        "question_count": question_count,
        "max_score": quiz["max_score"] if quiz else None,
        "weight_pct": float(quiz["weight_pct"]) if quiz else None,
        "open_at": str(quiz["open_at"]) if quiz and quiz["open_at"] else None,
        "deadline_at": str(quiz["deadline_at"]) if quiz and quiz["deadline_at"] else None,
        "close_at": str(quiz["close_at"]) if quiz and quiz["close_at"] else None,
        "time_limit_minutes": quiz["time_limit_minutes"] if quiz else None,
        "total_points": total_points,
        "questions": questions,
        "attempt": attempt_out,
    }


@router.put("/lessons/{item_id}")
async def update_lesson(item_id: int, data: LessonIn, user: dict = Depends(require_teacher)):
    item = await get_item_or_404(item_id)
    await ensure_course_owner(user, item["course_id"])
    pool = await get_pool()
    await pool.execute(
        "UPDATE lessons SET content = $1, youtube_url = $2 WHERE item_id = $3",
        data.content,
        data.youtube_url.strip(),
        item_id,
    )
    return {"ok": True}


@router.post("/lessons/{item_id}/materials")
async def add_material(item_id: int, data: MaterialIn, user: dict = Depends(require_teacher)):
    item = await get_item_or_404(item_id)
    await ensure_course_owner(user, item["course_id"])
    if data.kind == "file" and not data.file_id:
        raise HTTPException(status_code=422, detail="file_id required for file materials")
    if data.kind == "link" and not data.url:
        raise HTTPException(status_code=422, detail="url required for link materials")
    pool = await get_pool()
    if data.kind == "file":
        file_exists = await pool.fetchval(
            "SELECT EXISTS(SELECT 1 FROM files WHERE id = $1 AND (owner_id = $2 OR $3))",
            data.file_id,
            user["id"],
            user["role"] == "admin",
        )
        if not file_exists:
            raise HTTPException(status_code=422, detail="File must belong to the current teacher")
    row = await pool.fetchrow(
        "INSERT INTO lesson_materials (lesson_id, kind, file_id, url, label) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        item_id,
        data.kind,
        data.file_id if data.kind == "file" else None,
        data.url.strip() if data.kind == "link" else "",
        data.label.strip(),
    )
    return {"id": row["id"]}


@router.delete("/materials/{material_id}")
async def delete_material(material_id: int, user: dict = Depends(require_teacher)):
    pool = await get_pool()
    mat = await pool.fetchrow("SELECT * FROM lesson_materials WHERE id = $1", material_id)
    if mat is None:
        raise HTTPException(status_code=404, detail="Material not found")
    item = await get_item_or_404(mat["lesson_id"])
    await ensure_course_owner(user, item["course_id"])
    
    await pool.execute("DELETE FROM lesson_materials WHERE id = $1", material_id)
    return {"ok": True}
