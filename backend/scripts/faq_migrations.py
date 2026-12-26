"""Seed the published FAQ and unapproved archive additions once."""
import json
from uuid import NAMESPACE_URL, uuid5


# The first five entries are the original public copy, kept verbatim and in order.
SEED = (
    ('trial', 'Алғашқы апта шынымен тегін бе?', 'Иә. Жеті күн ішінде сабаққа қатысып, оқу форматы мен мұғалімнің әдісін бағалай аласыз.', True),
    ('online', 'Онлайн оқуға бола ма?', 'Әрине. Оқушы жеке кабинеті арқылы бейнесабақтарды көреді. Қаласаңыз, Шымкенттегі филиалға келіп оқуға да болады.', True),
    ('login', 'Жеке кабинетке қалай кіремін?', 'Курсқа тіркелгеннен кейін әкімші сізге жеке кіру деректерін береді.', True),
    ('course-access', 'Курстар қалай ашылады?', 'Төлем мен тіркелу расталған соң, әкімші таңдалған курсты, ал мұғалім қажетті сабақтарды ашады.', True),
    ('offline', 'Филиал қай жерде?', 'Шымкент қаласы, Төле би, 32А.', True),
    ('price', 'Курстың бағасы қанша?', 'Қай пәнге дайындалғың келетінін және онлайн не офлайн оқығың келетінін WhatsApp арқылы жаз. Кеңесші саған курстың қазіргі бағасын айтады.', False),
    ('missed', 'Сабақты өткізіп алсам не болады?', 'Онлайн курста тақырыпты жеке кабинеттегі бейнесабақтан қарап шыға аласың. Филиалдағы сабаққа қатыса алмасаң, мұғалімнен тақырыпты қалай толықтыруға болатынын сұра.', False),
    ('teacher', 'Мұғалімге сұрақ қоя аламын ба?', 'Иә. Мысалы, есептің қай қадамында қиналғаныңды көрсетсең, мұғалім сол тұсын түсіндіріп береді.', False),
    ('tests', 'Сынақ тесттері қаншалықты жиі өтеді?', 'Апта сайын. Тест нәтижесінен қай тақырыптарды қайталау керегін көресің.', False),
)
ITEMS = [
    {"id": str(uuid5(NAMESPACE_URL, f"https://fenomenonline.kz/#faq/{key}")),
     "position": position, "question": question, "answer": answer, "published": published}
    for position, (key, question, answer, published) in enumerate(SEED)
]
SETTINGS = {
    "enabled": True,
    "heading": ["Сұрақтарың", "қалды ма?"],
    "description": "Жауап таппадың ба?\nБізге жаз, көмектесеміз.",
    "whatsapp_label": "WhatsApp-қа жазу",
    "whatsapp_message": "Сәлеметсіз бе! ҰБТ-ға дайындық туралы сұрағым бар.",
    "default_id": ITEMS[0]["id"],
}
settings = json.dumps(SETTINGS, ensure_ascii=False).replace("'", "''")
items = json.dumps(ITEMS, ensure_ascii=False).replace("'", "''")

FAQ_MIGRATIONS = [
    """
    CREATE TABLE IF NOT EXISTS landing_faq (
        singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
        revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
        document JSONB NOT NULL
    )
    """,
    f"""
    INSERT INTO landing_faq(document)
    SELECT jsonb_build_object(
        'settings', '{settings}'::jsonb,
        'items', jsonb_agg(item || jsonb_build_object('created_at', now(), 'updated_at', now()) ORDER BY ordinal)
    )
    FROM jsonb_array_elements('{items}'::jsonb) WITH ORDINALITY AS seed(item, ordinal)
    ON CONFLICT (singleton) DO NOTHING
    """,
]
