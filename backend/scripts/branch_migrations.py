"""Seed the existing Shymkent branch in the versioned landing content."""
import json

INITIAL_BRANCHES = [{
    "id": "shymkent-tole-bi", "city": "Шымкент", "heading": "Шымкенттегі филиалымыз",
    "address": "Төле би, 32А", "latitude": 42.304739, "longitude": 69.613946,
    "timezone": "Asia/Almaty", "hours": {day: ["09:00", "18:00"] for day in ("mon", "tue", "wed", "thu", "fri", "sat", "sun")},
    "whatsapp": "77474794383", "whatsapp_message": "Сәлеметсіз бе! Шымкенттегі Fenomen филиалында ҰБТ-ға дайындалғым келеді. Сабақ кестесі мен бағасын білуге бола ма?",
    "route_url": "", "photo": "/landing/branch/fenomen-building.png", "published": True,
}]

seed = json.dumps(INITIAL_BRANCHES, ensure_ascii=False).replace("'", "''")
BRANCH_MIGRATIONS = [
    f"""UPDATE landing_content SET
      draft = CASE WHEN draft ? 'branches' THEN draft ELSE jsonb_set(draft, '{{branches}}', '{seed}'::jsonb) END,
      published = CASE WHEN published ? 'branches' THEN published ELSE jsonb_set(published, '{{branches}}', '{seed}'::jsonb) END,
      revision = revision + 1
      WHERE NOT (draft ? 'branches' AND published ? 'branches')""",
    f"""UPDATE landing_publications SET
      previous = CASE WHEN previous ? 'branches' THEN previous ELSE jsonb_set(previous, '{{branches}}', '{seed}'::jsonb) END,
      published = CASE WHEN published ? 'branches' THEN published ELSE jsonb_set(published, '{{branches}}', '{seed}'::jsonb) END
      WHERE NOT (previous ? 'branches' AND published ? 'branches')""",
]
