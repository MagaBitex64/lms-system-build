"""Validation and public projection for the landing FAQ."""
import json
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class FAQModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class FAQSettings(FAQModel):
    enabled: bool
    heading: tuple[str, str]
    description: str = Field(min_length=1, max_length=400)
    whatsapp_label: str = Field(min_length=1, max_length=80)
    whatsapp_message: str = Field(min_length=1, max_length=500)
    default_id: UUID | None

    @field_validator("heading")
    @classmethod
    def validate_heading(cls, values):
        if not all(1 <= len(line) <= 80 for line in values):
            raise ValueError("Тақырыптың әр жолы 1–80 таңба болуы керек.")
        return values


class FAQItem(FAQModel):
    id: UUID
    question: str = Field(min_length=1, max_length=180)
    answer: str = Field(min_length=1, max_length=1200)
    published: bool


class FAQUpdate(FAQModel):
    revision: int = Field(ge=0, strict=True)
    settings: FAQSettings
    items: list[FAQItem] = Field(max_length=200)

    @model_validator(mode="after")
    def unique_questions(self):
        if len({item.id for item in self.items}) != len(self.items):
            raise ValueError("Сұрақ идентификаторлары қайталанады.")
        return self


def faq_document(update: FAQUpdate, previous: dict, now: datetime) -> dict:
    settings = update.settings.model_dump(mode="json")
    rows = [item.model_dump(mode="json") for item in update.items]
    published = [row["id"] for row in rows if row["published"]]
    if settings["default_id"] not in published:
        settings["default_id"] = next(iter(published), None)

    existing = {row["id"]: row for row in previous["items"]}
    stamp = now.isoformat()
    for position, row in enumerate(rows):
        row["position"] = position
        old = existing.get(row["id"])
        row["created_at"] = old["created_at"] if old else stamp
        changed = not old or any(row[key] != old[key] for key in ("question", "answer", "published", "position"))
        changed = changed or (
            (row["id"] == previous["settings"]["default_id"]) != (row["id"] == settings["default_id"])
        )
        row["updated_at"] = stamp if changed else old["updated_at"]
    return {"settings": settings, "items": rows}


def decode_faq(value):
    return json.loads(value) if isinstance(value, str) else value


def public_faq(document: dict) -> dict | None:
    settings = document["settings"]
    if not settings["enabled"]:
        return None
    items = [
        {key: row[key] for key in ("id", "question", "answer")}
        for row in document["items"] if row["published"]
    ]
    return {"settings": settings, "items": items} if items else None
