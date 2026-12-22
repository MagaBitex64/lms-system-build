"""Admin-managed public graduate stories, independent of exam records."""
import asyncio
import io
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from core.db import get_pool
from core.deps import require_admin
from core.rate_limit import check_rate_limit
from storage.local import storage

router = APIRouter(tags=["student-results"])
ADMIN = Depends(require_admin)
MAX_PHOTO = 5 * 1024 * 1024
COLUMNS = "id,full_name,score,subjects,initial_score,university,major,quote,photo_path,photo_file,published,position,created_at,updated_at,crop_x,crop_y,zoom"


class ResultInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    full_name: str = Field(min_length=1, max_length=160)
    score: int = Field(strict=True, ge=0, le=140)
    subjects: str = Field(default="", max_length=200)
    initial_score: int | None = Field(default=None, strict=True, ge=0, le=140)
    university: str = Field(default="", max_length=180)
    major: str = Field(default="", max_length=180)
    quote: str = Field(default="", max_length=600)
    published: bool = False

    @field_validator("full_name")
    @classmethod
    def name_required(cls, value):
        if not value.strip():
            raise ValueError("Аты-жөнін енгізіңіз")
        return value


def serialize(row, admin=False):
    result = {key: row[key] for key in ("id", "full_name", "score", "subjects", "initial_score", "university", "major", "quote", "crop_x", "crop_y", "zoom")}
    result["photo"] = row["photo_path"] or (f"/public/student-results/{row['id']}/photo" if row["photo_file"] else None)
    if admin:
        result.update(published=row["published"], position=row["position"],
                      uploaded=bool(row["photo_file"]), created_at=row["created_at"].isoformat(),
                      updated_at=row["updated_at"].isoformat())
    return result


def clean_photo(raw: bytes) -> bytes:
    try:
        with Image.open(io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as image:
            if image.width < 32 or image.height < 32 or image.width * image.height > 20_000_000:
                raise ValueError("dimensions")
            if getattr(image, "is_animated", False):
                raise ValueError("animation")
            image = ImageOps.exif_transpose(image).convert("RGB")
            image.thumbnail((1600, 1600))
            output = io.BytesIO()
            # New image and encoder remove metadata, including EXIF, ICC and GPS.
            clean = Image.new("RGB", image.size)
            clean.paste(image)
            clean.save(output, "JPEG", quality=88, optimize=True)
            return output.getvalue()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "JPG, PNG немесе WebP суретін таңдаңыз (32 px–20 Мп).") from exc


async def save_result(result_id, payload, photo, user):
    try:
        data = ResultInput.model_validate_json(payload)
    except ValidationError as exc:
        raise HTTPException(422, "Аты-жөні мен баллды тексеріңіз. Балл 0–140 аралығында бүтін сан болуы керек.") from exc
    stored = None
    if photo:
        await check_rate_limit("student-result-photo:" + str(user["id"]), 30, 60)
        raw = await photo.read(MAX_PHOTO + 1)
        if len(raw) > MAX_PHOTO:
            raise HTTPException(413, "Фото 5 МБ-тан аспауы керек.")
        content = await asyncio.to_thread(clean_photo, raw)
        stored, _ = await asyncio.to_thread(storage.save, "portrait.jpg", content)
    try:
        pool = await get_pool()
        async with pool.acquire() as conn, conn.transaction():
            await conn.execute("SELECT pg_advisory_xact_lock(72419019)")
            old = await conn.fetchrow("SELECT * FROM student_results WHERE id=$1 FOR UPDATE", result_id) if result_id is not None else None
            if result_id is not None and old is None:
                raise HTTPException(404, "Нәтиже табылмады.")
            photo_path = None if stored else old["photo_path"] if old else None
            photo_file = stored or (old["photo_file"] if old else None)
            if data.published and (not data.subjects or not (photo_path or photo_file)):
                raise HTTPException(422, "Жариялау үшін фото және бейіндік пәндер қажет.")
            values = [data.full_name, data.score, data.subjects, data.initial_score,
                      data.university, data.major, data.quote, photo_path, photo_file, data.published]
            if old:
                row = await conn.fetchrow(f"""UPDATE student_results SET full_name=$1,score=$2,subjects=$3,initial_score=$4,
                    university=$5,major=$6,quote=$7,photo_path=$8,photo_file=$9,published=$10,updated_at=now()
                    WHERE id=$11 RETURNING {COLUMNS}""", *values, result_id)
            else:
                row = await conn.fetchrow(f"""INSERT INTO student_results
                    (full_name,score,subjects,initial_score,university,major,quote,photo_path,photo_file,published,position)
                    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(SELECT COALESCE(max(position),-1)+1 FROM student_results))
                    RETURNING {COLUMNS}""", *values)
        return serialize(row, True)
    except Exception:
        if stored:
            storage.delete(stored)
        raise


@router.get("/public/student-results")
async def public_results():
    pool = await get_pool()
    rows = await pool.fetch(f"SELECT {COLUMNS} FROM student_results WHERE published ORDER BY position,id")
    return JSONResponse([serialize(row) for row in rows], headers={"Cache-Control": "no-store"})


@router.get("/admin/student-results")
async def admin_results(user: dict = ADMIN):
    pool = await get_pool()
    rows = await pool.fetch(f"SELECT {COLUMNS} FROM student_results ORDER BY position,id")
    return JSONResponse([serialize(row, True) for row in rows], headers={"Cache-Control": "no-store"})


@router.post("/admin/student-results")
async def create_student_result(payload: Annotated[str, Form()], photo: Annotated[UploadFile | None, File()] = None, user: dict = ADMIN):
    return await save_result(None, payload, photo, user)


@router.put("/admin/student-results/{result_id}")
async def update_student_result(result_id: int, payload: Annotated[str, Form()], photo: Annotated[UploadFile | None, File()] = None, user: dict = ADMIN):
    return await save_result(result_id, payload, photo, user)


class MoveInput(BaseModel):
    direction: int = Field(strict=True, ge=-1, le=1)


@router.post("/admin/student-results/{result_id}/move")
async def move_student_result(result_id: int, data: MoveInput, user: dict = ADMIN):
    if data.direction == 0:
        raise HTTPException(422, "Бағытты таңдаңыз.")
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute("SELECT pg_advisory_xact_lock(72419019)")
        rows = await conn.fetch("SELECT id,position FROM student_results ORDER BY position,id FOR UPDATE")
        index = next((i for i,row in enumerate(rows) if row["id"] == result_id), None)
        if index is None:
            raise HTTPException(404, "Нәтиже табылмады.")
        target = index + data.direction
        if 0 <= target < len(rows):
            await conn.execute("UPDATE student_results SET position=$1,updated_at=now() WHERE id=$2", rows[target]["position"], result_id)
            await conn.execute("UPDATE student_results SET position=$1,updated_at=now() WHERE id=$2", rows[index]["position"], rows[target]["id"])
    return {"ok": True}


@router.delete("/admin/student-results/{result_id}")
async def delete_student_result(result_id: int, user: dict = ADMIN):
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute("SELECT pg_advisory_xact_lock(72419019)")
        if not await conn.fetchval("DELETE FROM student_results WHERE id=$1 RETURNING id", result_id):
            raise HTTPException(404, "Нәтиже табылмады.")
    return {"ok": True}


async def result_photo(result_id, published_only):
    pool = await get_pool()
    row = await pool.fetchrow("SELECT photo_file,published FROM student_results WHERE id=$1", result_id)
    if not row or (published_only and not row["published"]) or not row["photo_file"] or not storage.exists(row["photo_file"]):
        raise HTTPException(404, "Фото табылмады.")
    return FileResponse(storage.path_for(row["photo_file"]), media_type="image/jpeg",
                        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@router.get("/public/student-results/{result_id}/photo")
async def public_result_photo(result_id: int):
    return await result_photo(result_id, True)


@router.get("/admin/student-results/{result_id}/photo")
async def admin_result_photo(result_id: int, user: dict = ADMIN):
    return await result_photo(result_id, False)
