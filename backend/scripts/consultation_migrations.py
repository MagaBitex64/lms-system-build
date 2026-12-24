"""Extend existing lead records and versioned landing settings."""
import json

from core.consultation import ConsultationConfig

settings = json.dumps(ConsultationConfig().model_dump(), ensure_ascii=False).replace("'", "''")

CONSULTATION_MIGRATIONS = [
    """ALTER TABLE lead_requests
       ADD COLUMN IF NOT EXISTS attempt_id UUID UNIQUE,
       ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'legacy' CHECK(source IN ('legacy','quiz','quick')),
       ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT '',
       ADD COLUMN IF NOT EXISTS audience_label TEXT NOT NULL DEFAULT '',
       ADD COLUMN IF NOT EXISTS study_format TEXT NOT NULL DEFAULT '',
       ADD COLUMN IF NOT EXISTS format_label TEXT NOT NULL DEFAULT '',
       ADD COLUMN IF NOT EXISTS manager_comment TEXT NOT NULL DEFAULT '',
       ADD COLUMN IF NOT EXISTS manager_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
       ADD COLUMN IF NOT EXISTS utm JSONB NOT NULL DEFAULT '{}'::jsonb,
       ADD COLUMN IF NOT EXISTS consent_at TIMESTAMPTZ""",
    """ALTER TABLE lead_requests DROP CONSTRAINT IF EXISTS lead_requests_status_check,
       ADD CONSTRAINT lead_requests_status_check CHECK(status IN
       ('new','contacted','closed','no_answer','consulted','enrolled','declined','archived'))""",
    """CREATE TABLE IF NOT EXISTS consultation_attempts(
       id UUID PRIMARY KEY,
       started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
       started_path TEXT CHECK(started_path IN ('quiz','quick')),
       events TEXT[] NOT NULL DEFAULT '{}'
    )""",
    """CREATE TABLE IF NOT EXISTS lead_status_history(
       id BIGSERIAL PRIMARY KEY, lead_id BIGINT NOT NULL REFERENCES lead_requests(id),
       actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL, actor_name TEXT NOT NULL,
       previous_status TEXT NOT NULL, status TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )""",
    "CREATE INDEX IF NOT EXISTS consultation_attempts_started_idx ON consultation_attempts(started_at)",
    "CREATE INDEX IF NOT EXISTS lead_status_history_lead_idx ON lead_status_history(lead_id,id DESC)",
    f"""UPDATE landing_content SET draft=jsonb_set(draft,'{{consultation}}','{settings}'::jsonb),
       revision=revision+1 WHERE NOT (draft ? 'consultation')""",
    f"""UPDATE landing_content SET published=jsonb_set(published,'{{consultation}}','{settings}'::jsonb)
       WHERE NOT (published ? 'consultation')""",
    f"""UPDATE landing_publications SET
       previous=CASE WHEN previous ? 'consultation' THEN previous ELSE jsonb_set(previous,'{{consultation}}','{settings}'::jsonb) END,
       published=CASE WHEN published ? 'consultation' THEN published ELSE jsonb_set(published,'{{consultation}}','{settings}'::jsonb) END
       WHERE NOT (previous ? 'consultation' AND published ? 'consultation')""",
]
