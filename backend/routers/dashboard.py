"""Read models for the administrator overview."""
from calendar import monthrange
from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Response

from core.db import get_pool
from core.deps import require_admin

router = APIRouter(prefix="/admin/dashboard", dependencies=[Depends(require_admin)])
ZONE = ZoneInfo("Asia/Almaty")
Period = Literal["7", "30", "90", "365"]
LEAD_FIELDS = "id, name, audience_label, format_label, course, status, created_at"

EVENTS = """
    SELECT qa.student_id, ci.course_id, qa.submitted_at AS happened
    FROM quiz_attempts qa JOIN course_items ci ON ci.id=qa.quiz_id
    WHERE qa.submitted_at >= $1 AND qa.submitted_at < $3
    UNION ALL
    SELECT hs.student_id, ci.course_id, hs.submitted_at
    FROM homework_submissions hs JOIN course_items ci ON ci.id=hs.homework_id
    WHERE hs.submitted_at >= $1 AND hs.submitted_at < $3
    UNION ALL
    SELECT ea.student_id, v.course_id, ea.submitted_at
    FROM ent_trial_attempts ea JOIN ent_variants v ON v.id=ea.variant_id
    WHERE ea.status='submitted' AND ea.submitted_at >= $1 AND ea.submitted_at < $3
"""


def months_before(day: date, months: int) -> date:
    year, month = divmod(day.year * 12 + day.month - 1 - months, 12)
    return date(year, month + 1, min(day.day, monthrange(year, month + 1)[1]))


def window(period: Period, end: date):
    start = months_before(end, 3 if period == "90" else 12) if period in ("90", "365") else end - timedelta(days=int(period))
    previous = start - (end - start)
    return previous, start, end


def midnight(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=ZONE)


def bins(period: Period, start: date, end: date):
    edges = [start]
    while edges[-1] < end:
        last = edges[-1]
        step = months_before(last.replace(day=1), -1) if period == "365" else last + timedelta(days=7 if period == "90" else 1)
        edges.append(min(step, end))
    return edges


@router.get("/analytics")
async def analytics(response: Response, period: Period = "30"):
    response.headers["Cache-Control"] = "no-store"
    previous, start, end = window(period, datetime.now(ZONE).date())
    bounds = [midnight(day) for day in (previous, start, end)]
    edges = bins(period, start, end)
    prior_edges = [day - (end - start) for day in edges]
    pool = await get_pool()
    # A single statement keeps all series and course shares on the same snapshot.
    row = await pool.fetchrow(f"""
        WITH events AS MATERIALIZED (
            SELECT e.* FROM ({EVENTS}) e JOIN users u ON u.id=e.student_id WHERE u.role='student'
        ), summary AS (
            SELECT count(DISTINCT student_id) FILTER (WHERE happened >= $2) AS active,
                   count(DISTINCT student_id) FILTER (WHERE happened < $2) AS previous_active
            FROM events
        ), by_course AS (
            SELECT course_id, count(DISTINCT student_id) AS count
            FROM events WHERE happened >= $2 AND course_id IS NOT NULL GROUP BY course_id
        ), course_rows AS (
            SELECT c.id, c.title, b.count FROM by_course b JOIN courses c ON c.id=b.course_id
            ORDER BY b.count DESC,c.id LIMIT 50
        ), boundaries AS (
            SELECT * FROM unnest($4::timestamptz[], $5::timestamptz[], $6::timestamptz[], $7::timestamptz[])
                WITH ORDINALITY AS x(a,b,p,q,n)
        ), activity AS (
            SELECT n, count(DISTINCT student_id) FILTER (WHERE happened >= a) AS current,
                count(DISTINCT student_id) FILTER (WHERE happened < b AND happened >= p AND happened < q) AS previous
            FROM boundaries LEFT JOIN events ON (happened >= a AND happened < b) OR (happened >= p AND happened < q)
            GROUP BY n
        ), lead_bins AS (
            SELECT n, count(l.id) FILTER (WHERE l.created_at >= a) AS current,
                count(l.id) FILTER (WHERE l.created_at < q) AS previous
            FROM boundaries LEFT JOIN lead_requests l ON (l.created_at >= a AND l.created_at < b)
                OR (l.created_at >= p AND l.created_at < q)
            GROUP BY n
        )
        SELECT active, previous_active, (SELECT count(*) FROM users WHERE role='student') AS students,
            (SELECT coalesce(sum(count),0)::bigint FROM by_course) AS participations,
            (SELECT count(*) FROM by_course) AS course_count,
            ARRAY(SELECT id FROM course_rows ORDER BY count DESC,id) AS course_ids,
            ARRAY(SELECT title FROM course_rows ORDER BY count DESC,id) AS course_titles,
            ARRAY(SELECT count FROM course_rows ORDER BY count DESC,id) AS course_counts,
            ARRAY(SELECT current FROM activity ORDER BY n) AS active_series,
            ARRAY(SELECT previous FROM activity ORDER BY n) AS prior_series,
            ARRAY(SELECT current FROM lead_bins ORDER BY n) AS lead_series,
            (SELECT coalesce(sum(previous),0)::bigint FROM lead_bins) AS previous_leads
        FROM summary
    """, *bounds, [midnight(d) for d in edges[:-1]], [midnight(d) for d in edges[1:]],
        [midnight(d) for d in prior_edges[:-1]], [midnight(d) for d in prior_edges[1:]])
    return {
        "previous_start": previous, "start": start, "end": end,
        "students": row["students"], "active": row["active"], "previous_active": row["previous_active"],
        "leads": sum(row["lead_series"]), "previous_leads": row["previous_leads"], "lead_series": row["lead_series"],
        "participations": row["participations"], "course_count": row["course_count"],
        "courses": [dict(id=i, title=t, count=n) for i, t, n in zip(row["course_ids"], row["course_titles"], row["course_counts"])],
        "activity": [dict(date=d, previous_date=p, current=c, previous=v)
                     for d, p, c, v in zip(edges, prior_edges, row["active_series"], row["prior_series"])],
    }


@router.get("/leads")
async def leads(response: Response):
    response.headers["Cache-Control"] = "no-store"
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction(isolation="repeatable_read", readonly=True):
        count = await conn.fetchval("SELECT count(*) FROM lead_requests WHERE status='new'")
        recent = await conn.fetch(f"SELECT {LEAD_FIELDS} FROM lead_requests ORDER BY created_at DESC,id DESC LIMIT 5")
        unread = await conn.fetch(f"SELECT {LEAD_FIELDS} FROM lead_requests WHERE status='new' ORDER BY created_at DESC,id DESC LIMIT 5")
    return {"new_count": count, "recent": [dict(r) for r in recent], "unread": [dict(r) for r in unread]}


@router.get("/students")
async def students(response: Response):
    response.headers["Cache-Control"] = "no-store"
    pool = await get_pool()
    rows = await pool.fetch("""
        SELECT u.id,u.full_name,u.created_at, coalesce(c.title,'') AS course
        FROM (SELECT id,full_name,created_at FROM users WHERE role='student' ORDER BY created_at DESC,id DESC LIMIT 5) u
        LEFT JOIN LATERAL (
            SELECT c.title FROM enrollments e JOIN courses c ON c.id=e.course_id
            WHERE e.student_id=u.id AND e.status='approved'
            ORDER BY coalesce(e.decided_at,e.requested_at) DESC,e.id DESC LIMIT 1
        ) c ON true
        ORDER BY u.created_at DESC,u.id DESC
    """)
    return [dict(r) for r in rows]


@router.get("/journal")
async def journal(response: Response):
    response.headers["Cache-Control"] = "no-store"
    pool = await get_pool()
    rows = await pool.fetch("""
        SELECT id,actor_name,summary,created_at FROM audit_logs WHERE actor_role='admin'
        ORDER BY created_at DESC,id DESC LIMIT 5
    """)
    return [dict(r) for r in rows]


@router.get("/search")
async def search(response: Response, q: str = Query(min_length=2, max_length=100)):
    response.headers["Cache-Control"] = "no-store"
    if len(q.strip()) < 2:
        return []
    pattern = "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    pool = await get_pool()
    rows = await pool.fetch("""
        (SELECT id,full_name AS title,role AS kind FROM users
         WHERE role IN ('student','teacher') AND (full_name ILIKE $1 OR email ILIKE $1)
         ORDER BY full_name,id LIMIT 8)
        UNION ALL
        (SELECT id,title,'course' AS kind FROM courses WHERE title ILIKE $1 ORDER BY title,id LIMIT 8)
    """, pattern)
    return [dict(r) for r in rows]
