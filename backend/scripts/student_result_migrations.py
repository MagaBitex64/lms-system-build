"""Public graduate stories; seed the previously published landing content once."""
STUDENT_RESULT_MIGRATIONS = [
    """CREATE TABLE IF NOT EXISTS student_results (
        id BIGSERIAL PRIMARY KEY,
        full_name TEXT NOT NULL,
        score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 140),
        subjects TEXT NOT NULL DEFAULT '',
        initial_score INTEGER CHECK (initial_score BETWEEN 0 AND 140),
        university TEXT NOT NULL DEFAULT '',
        major TEXT NOT NULL DEFAULT '',
        quote TEXT NOT NULL DEFAULT '',
        photo_path TEXT,
        photo_file TEXT,
        published BOOLEAN NOT NULL DEFAULT FALSE,
        position INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CHECK (NOT published OR (length(trim(full_name)) > 0 AND length(trim(subjects)) > 0
            AND (photo_path IS NOT NULL OR photo_file IS NOT NULL)))
    )""",
    """INSERT INTO student_results(full_name,score,subjects,quote,photo_path,published,position) VALUES
    ('Жарқынбай Диана',126,'Химия — Биология','Түсінбеген тақырыптарымды ретке келтіріп, баллымды біртіндеп көтердім.','/landing/results/student-1.jpg',true,0),
    ('Балқыбек Сұңқар',124,'География — Математика','Әр аптадағы бақылау қай жерге көбірек күш салу керек екенін анық көрсетті.','/landing/results/student-2.jpg',true,1),
    ('Түйіш Шыңғысхан',125,'Информатика — Математика','Есептің жауабын жаттағаннан гөрі, шешу жолын үйрендім.','/landing/results/student-3.jpg',true,2),
    ('Хусайнова Медина',121,'Ағылшын тілі — Дүниежүзі тарихы','Сабақтың түсіндірілуі мен мұғалімнің қолдауы өзіме деген сенімді арттырды.','/landing/results/student-4.jpg',true,3)""",
]
