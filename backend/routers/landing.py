"""Versioned public landing editor. Student results continue using their existing table."""
import asyncio
import json
import uuid
import re
from datetime import datetime, timezone
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException, File, UploadFile
from fastapi.responses import JSONResponse, FileResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator
from core.db import get_pool
from core.consultation import ConsultationConfig
from core.faq import FAQUpdate, decode_faq, faq_document, public_faq
from core.deps import require_admin
from core.rate_limit import check_rate_limit
from storage.local import storage
from routers.student_results import clean_photo, MAX_PHOTO, ResultInput, COLUMNS

router = APIRouter()
ADMIN = Depends(require_admin)
KEYS = ("hero", "story", "steps", "results", "teachers")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Hero(Strict):
    title: str = Field(min_length=1, max_length=45)
    second: str = Field(min_length=1, max_length=36)
    description: str = Field(min_length=1, max_length=200)
    trial_label: str = Field(min_length=1, max_length=35)
    courses_label: str = Field(min_length=1, max_length=35)
    features: list[tuple[Annotated[str, Field(min_length=1, max_length=18)], Annotated[str, Field(min_length=1, max_length=24)]]] = Field(min_length=6, max_length=6)


class Stat(Strict):
    value: int = Field(ge=0, le=999999, strict=True)
    suffix: str = Field(max_length=10)
    label: str = Field(min_length=1, max_length=35)
    published: bool


class Teacher(Strict):
    id: str = Field(min_length=1, max_length=64)
    full_name: str = Field(min_length=1, max_length=160)
    display_name: str = Field(min_length=1, max_length=75)
    subjects: str = Field(max_length=200)
    years: int | None = Field(default=None, ge=0, le=80, strict=True)
    qualification: str = Field(max_length=300)
    education: str = Field(max_length=300)
    achievements: str = Field(max_length=1000)
    method: str = Field(max_length=1000)
    founder: bool
    published: bool
    photo: str | None = None
    crop_x: int = Field(ge=0, le=100)
    crop_y: int = Field(ge=0, le=100)
    zoom: int = Field(ge=100, le=250)

    @model_validator(mode="after")
    def valid_profile(self):
        if not self.full_name.strip() or not self.display_name.strip():
            raise ValueError("Аты-жөнін енгізіңіз")
        if self.published and (not self.photo or not self.subjects.strip()):
            raise ValueError("Жариялау үшін фото және пән қажет")
        return self


DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


class Branch(Strict):
    id: str = Field(min_length=1, max_length=64)
    city: str = Field(min_length=1, max_length=100)
    heading: str = Field(min_length=1, max_length=150)
    address: str = Field(min_length=1, max_length=250)
    latitude: float = Field(ge=-85, le=85, allow_inf_nan=False)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False)
    timezone: str = Field(min_length=1, max_length=100)
    hours: dict[Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"], tuple[str, str] | None] | None
    whatsapp: str = Field(max_length=15, pattern=r"^(?:[1-9][0-9]{6,14})?$")
    whatsapp_message: str = Field(max_length=1000)
    route_url: str = Field(max_length=2048)
    photo: str | None = None
    published: bool

    @model_validator(mode="after")
    def valid_branch(self):
        if not all(value.strip() for value in (self.city, self.heading, self.address)):
            raise ValueError("Қала, тақырып пен мекенжайды енгізіңіз")
        try:
            ZoneInfo(self.timezone)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Уақыт белдеуі жарамсыз")
        if self.hours is not None:
            if set(self.hours) != set(DAYS):
                raise ValueError("Аптаның барлық күндерін көрсетіңіз")
            for pair in self.hours.values():
                if pair and (any(not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", t) for t in pair) or pair[0] >= pair[1]):
                    raise ValueError("Жұмыс уақыты дұрыс емес: жабылу уақыты ашылудан кейін болуы керек")
        if self.route_url:
            try:
                url = urlsplit(self.route_url)
                valid = url.scheme == "https" and bool(url.hostname) and not url.username and not url.password and not any(ch.isspace() for ch in self.route_url)
            except ValueError:
                valid = False
            if not valid:
                raise ValueError("Маршрут сілтемесі HTTPS болуы керек")
        return self


class Section(Strict):
    key: Literal["hero", "story", "steps", "results", "teachers"]
    published: bool


class Content(Strict):
    consultation: ConsultationConfig
    hero: Hero
    stats: list[Stat] = Field(min_length=3, max_length=3)
    teachers: list[Teacher] = Field(max_length=150)
    branches: list[Branch] = Field(max_length=50)
    sections: list[Section] = Field(min_length=5, max_length=5)

    @model_validator(mode="after")
    def unique(self):
        if set(x.key for x in self.sections) != set(KEYS) or len(set(x.id for x in self.teachers)) != len(self.teachers):
            raise ValueError("Duplicate sections or profiles")
        if len({branch.id for branch in self.branches}) != len(self.branches):
            raise ValueError("Duplicate branch IDs")
        return self


class Version(Strict):
    revision: int = Field(ge=0, strict=True)


class Graduate(ResultInput):
    id: int
    photo: str | None = None
    crop_x: int = Field(ge=0, le=100)
    crop_y: int = Field(ge=0, le=100)
    zoom: int = Field(ge=100, le=250)


class Draft(Version):
    content: Content
    results: list[Graduate] | None = Field(default=None, max_length=200)
    result_baseline: list[Graduate] | None = Field(default=None, max_length=200)



def decode(value):
    return json.loads(value) if isinstance(value, str) else value


async def state(conn, lock=False):
    row = await conn.fetchrow("SELECT * FROM landing_content WHERE singleton" + (" FOR UPDATE" if lock else ""))
    live = await snapshot(conn)
    draft = decode(row["result_draft"])
    return {"draft": decode(row["draft"]), "published": decode(row["published"]), "revision": row["revision"],
            "results": result_views(draft if draft is not None else live), "live_results": result_views(live)}



RESULT_FIELDS = ("full_name", "score", "subjects", "initial_score", "university", "major", "quote", "published", "crop_x", "crop_y", "zoom")


async def snapshot(conn):
    rows = await conn.fetch(f"SELECT {COLUMNS} FROM student_results ORDER BY position,id")
    return [{**{k: r[k] for k in RESULT_FIELDS}, "id": r["id"], "photo_path": r["photo_path"], "photo_file": r["photo_file"]} for r in rows]


def result_views(rows):
    return [{**{k: r[k] for k in RESULT_FIELDS}, "id": r["id"], "photo": r["photo_path"] or (f"/public/student-results/{r['id']}/photo" if r["photo_file"] else None)} for r in rows]


async def resolve_results(conn, inputs, live):
    if len({r.id for r in inputs}) != len(inputs):
        raise HTTPException(422, "Duplicate graduate IDs")
    old = {r["id"]: r for r in live}
    result = []
    for item in inputs:
        r = item.model_dump()
        path = r.pop("photo")
        original = old.get(item.id)
        if item.id > 0 and not original:
            raise HTTPException(409, "Нәтиже өзгерді. Бетті жаңартыңыз.")
        if path and path.startswith("/public/landing/media/"):
            try:
                media_id = uuid.UUID(path.rsplit("/", 1)[1])
            except ValueError:
                raise HTTPException(422, "Фото сілтемесі жарамсыз.")
            if not await conn.fetchval("SELECT 1 FROM landing_media WHERE id=$1", media_id):
                raise HTTPException(422, "Фото табылмады.")
            # Keep the immutable media reference in drafts and history.
            r.update(photo_path=path, photo_file=None)
        elif original and path == result_views([original])[0]["photo"]:
            r.update(photo_path=original["photo_path"], photo_file=original["photo_file"])
        elif path is None:
            r.update(photo_path=None, photo_file=None)
        else:
            raise HTTPException(422, "Фото сілтемесі жарамсыз.")
        if item.published and (not item.subjects or not (r["photo_path"] or r["photo_file"])):
            raise HTTPException(422, "Жариялау үшін фото және бейіндік пәндер қажет.")
        result.append(r)
    return result


async def apply_results(conn, rows):
    ids = [r["id"] for r in rows if r["id"] > 0]
    await conn.execute("DELETE FROM student_results WHERE NOT (id=ANY($1::bigint[]))", ids)
    fields = (*RESULT_FIELDS, "photo_path", "photo_file", "position")
    columns = ",".join(fields)
    slots = ",".join(f"${i+1}" for i in range(len(fields)))
    updates = ",".join(f"{k}=EXCLUDED.{k}" for k in fields)
    for position, row in enumerate(rows):
        values = [row[k] for k in fields[:-1]] + [position]
        if row["id"] > 0:
            await conn.execute(f"INSERT INTO student_results({columns},id) VALUES({slots},${len(fields)+1}) ON CONFLICT(id) DO UPDATE SET {updates},updated_at=now()", *values,row["id"])
        else:
            await conn.execute(f"INSERT INTO student_results({columns}) VALUES({slots})", *values)

def check_version(current, revision):
    if current["revision"] != revision:
        raise HTTPException(409, "Өзгерістер басқа терезеде сақталды. Бетті жаңартыңыз.")


def changed(old, new):
    return [key for key in old if old[key] != new[key]]


async def validate_media(conn, content):
    for record in [*content["teachers"], *content["branches"]]:
        path = record["photo"]
        if not path:
            continue
        if path == "/landing/branch/fenomen-building.png" or path in [f"/landing/teachers/teacher-{i:02d}.{ 'png' if i in (7,9) else 'jpg'}" for i in range(1,11)]:
            continue
        try:
            if not path.startswith("/public/landing/media/"):
                raise ValueError("invalid path")
            media_id = uuid.UUID(path.removeprefix("/public/landing/media/"))
        except (ValueError, AttributeError):
            raise HTTPException(422, "Фото сілтемесі жарамсыз.")
        if not await conn.fetchval("SELECT 1 FROM landing_media WHERE id=$1", media_id):
            raise HTTPException(422, "Фото табылмады.")


@router.get("/public/landing")
async def public_landing():
    pool = await get_pool()
    current = await state(pool)
    result = current["published"]
    result["teachers"] = [t for t in result["teachers"] if t["published"]]
    result["branches"] = [branch for branch in result["branches"] if branch["published"]]
    result["faq"] = public_faq(decode_faq(await pool.fetchval("SELECT document FROM landing_faq WHERE singleton")))
    return JSONResponse(result, headers={"Cache-Control":"no-store"})


@router.get("/admin/landing/faq")
async def admin_faq(user: dict = ADMIN):
    pool = await get_pool()
    row = await pool.fetchrow("SELECT revision, document FROM landing_faq WHERE singleton")
    return JSONResponse({"revision": row["revision"], **decode_faq(row["document"])},
                        headers={"Cache-Control": "no-store"})


@router.put("/admin/landing/faq")
async def save_faq(data: FAQUpdate, user: dict = ADMIN):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        row = await conn.fetchrow("SELECT revision, document FROM landing_faq WHERE singleton FOR UPDATE")
        check_version(row, data.revision)
        document = faq_document(data, decode_faq(row["document"]), datetime.now(timezone.utc))
        revision = await conn.fetchval(
            "UPDATE landing_faq SET document=$1::jsonb, revision=revision+1 WHERE singleton RETURNING revision",
            json.dumps(document, ensure_ascii=False),
        )
    return {"revision": revision, **document}


@router.get("/admin/landing")
async def admin_landing(user: dict = ADMIN):
    pool = await get_pool()
    current = await state(pool)
    rows = await pool.fetch("SELECT id,actor_name,changed_sections,created_at FROM landing_publications ORDER BY id DESC LIMIT 30")
    current["history"] = [dict(id=r["id"],actor_name=r["actor_name"],changed_sections=decode(r["changed_sections"]),created_at=r["created_at"].isoformat()) for r in rows]
    return JSONResponse(current, headers={"Cache-Control":"no-store"})


@router.put("/admin/landing/draft")
async def save_draft(data: Draft, user: dict = ADMIN):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        current = await state(conn, True)
        check_version(current, data.revision)
        content = data.content.model_dump(mode="json")
        await validate_media(conn, content)
        await conn.execute("SELECT pg_advisory_xact_lock(72419019)")
        if data.results is not None:
            live = await snapshot(conn)
            base = decode(await conn.fetchval("SELECT result_base FROM landing_content WHERE singleton"))
            if (base is not None and base != live) or (data.result_baseline is not None and [r.model_dump() for r in data.result_baseline] != result_views(live)):
                raise HTTPException(409, "Нәтижелер басқа терезеде өзгертілді.")
            results = await resolve_results(conn, data.results, live)
            await conn.execute("UPDATE landing_content SET result_draft=$1::jsonb,result_base=$2::jsonb WHERE singleton",json.dumps(results),json.dumps(live))
        await conn.execute("UPDATE landing_content SET draft=$1::jsonb,revision=revision+1 WHERE singleton",json.dumps(content))
        return await state(conn)


async def publish(conn, user, current, content, results=None, rollback=False):
    await conn.execute("SELECT pg_advisory_xact_lock(72419019)")
    live = await snapshot(conn)
    stored = await conn.fetchrow("SELECT result_draft,result_base FROM landing_content WHERE singleton")
    if not rollback:
        results = decode(stored["result_draft"])
        if results is not None and decode(stored["result_base"]) != live:
            raise HTTPException(409, "Нәтижелер басқа терезеде өзгертілді.")
    sections = changed(current["published"], content)
    if results is not None and results != live:
        if "results" not in sections:
            sections.append("results")
        await apply_results(conn, results)
    if sections:
        await conn.execute("INSERT INTO landing_publications(actor_id,actor_name,changed_sections,previous,published,previous_results) VALUES($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,$6::jsonb)",user["id"],user["full_name"],json.dumps(sections),json.dumps(current["published"]),json.dumps(content),json.dumps(live))
    await conn.execute("UPDATE landing_content SET published=$1::jsonb,draft=$1::jsonb,result_draft=NULL,result_base=NULL,revision=revision+1 WHERE singleton",json.dumps(content))
    return await state(conn)


@router.post("/admin/landing/publish")
async def publish_landing(data: Version, user: dict = ADMIN):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        current = await state(conn, True)
        check_version(current, data.revision)
        return await publish(conn,user,current,current["draft"])


@router.post("/admin/landing/discard")
async def discard_landing(data: Version, user: dict = ADMIN):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        current = await state(conn, True)
        check_version(current,data.revision)
        await conn.execute("UPDATE landing_content SET draft=published,result_draft=NULL,result_base=NULL,revision=revision+1 WHERE singleton")
        return await state(conn)


@router.post("/admin/landing/rollback/{version_id}")
async def rollback_landing(version_id: int,data: Version,user: dict = ADMIN):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        current=await state(conn,True)
        check_version(current,data.revision)
        previous=await conn.fetchrow("SELECT previous,previous_results FROM landing_publications WHERE id=$1",version_id)
        if previous is None:
            raise HTTPException(404,"Нұсқа табылмады.")
        return await publish(conn,user,current,decode(previous["previous"]),decode(previous["previous_results"]),rollback=True)


@router.post("/admin/landing/media")
async def upload_landing_media(photo: Annotated[UploadFile,File()],user: dict = ADMIN):
    await check_rate_limit("landing-media:"+str(user["id"]),30,60)
    raw=await photo.read(MAX_PHOTO+1)
    if len(raw)>MAX_PHOTO:
        raise HTTPException(413,"Фото 5 МБ-тан аспауы керек.")
    cleaned=await asyncio.to_thread(clean_photo,raw)
    # Original validated separately; published derivative strips metadata.
    from PIL import Image
    import io
    with Image.open(io.BytesIO(raw)) as image:
        extension={"JPEG":"jpg","PNG":"png","WEBP":"webp"}[image.format]
    original,_=await asyncio.to_thread(storage.save,"original."+extension,raw)
    stored=None
    try:
        stored,_=await asyncio.to_thread(storage.save,"portrait.jpg",cleaned)
        media_id=uuid.uuid4()
        pool=await get_pool()
        await pool.execute("INSERT INTO landing_media(id,stored_name,original_file) VALUES($1,$2,$3)",media_id,stored,original)
    except Exception:
        storage.delete(original)
        if stored:storage.delete(stored)
        raise
    return {"photo":f"/public/landing/media/{media_id}"}


async def photo_response(media_id, public):
    pool=await get_pool()
    if public:
        content=(await state(pool))["published"]
        if not any(t["published"] and t["photo"]==f"/public/landing/media/{media_id}" for t in [*content["teachers"], *content["branches"]]) and not await pool.fetchval("SELECT 1 FROM student_results WHERE published AND photo_path=$1 LIMIT 1",f"/public/landing/media/{media_id}"):
            raise HTTPException(404,"Фото табылмады.")
    stored=await pool.fetchval("SELECT stored_name FROM landing_media WHERE id=$1",media_id)
    if not stored or not storage.exists(stored):
        raise HTTPException(404,"Фото табылмады.")
    return FileResponse(storage.path_for(stored), media_type="image/jpeg",headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"})


@router.get("/public/landing/media/{media_id}")
async def public_photo(media_id: uuid.UUID):
    return await photo_response(media_id,True)


@router.get("/admin/landing/media/{media_id}")
async def private_photo(media_id: uuid.UUID,user: dict = ADMIN):
    return await photo_response(media_id,False)
