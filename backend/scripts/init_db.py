"""Idempotent database schema initialization for Phenomenon School LMS.

Run: python -m scripts.init_db  (from the backend/ directory)
"""

import asyncio
import os
import sys
import hashlib

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import asyncpg

from core.config import DATABASE_URL

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student','teacher','admin')),
    is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
    auth_version INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_created
    ON password_reset_tokens(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires
    ON password_reset_tokens(expires_at);

CREATE TABLE IF NOT EXISTS lead_requests (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    course TEXT NOT NULL,
    branch TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','closed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_requests_status_created
    ON lead_requests(status, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL,
    actor_email TEXT NOT NULL,
    actor_role TEXT NOT NULL CHECK (actor_role IN ('teacher','admin')),
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    summary TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created
    ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created
    ON audit_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created
    ON audit_logs(action, created_at DESC);

CREATE TABLE IF NOT EXISTS files (
    id BIGSERIAL PRIMARY KEY,
    owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL UNIQUE,
    mime TEXT NOT NULL,
    size BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_files_owner ON files(owner_id);

CREATE TABLE IF NOT EXISTS courses (
    id BIGSERIAL PRIMARY KEY,
    teacher_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    announcement TEXT NOT NULL DEFAULT '',
    ent_subject TEXT,
    grade_level TEXT,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    is_published BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_courses_teacher ON courses(teacher_id);
CREATE INDEX IF NOT EXISTS idx_courses_title ON courses USING gin (to_tsvector('simple', title || ' ' || description));

CREATE TABLE IF NOT EXISTS course_items (
    id BIGSERIAL PRIMARY KEY,
    course_id BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('lesson','quiz','homework')),
    title TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    is_visible BOOLEAN NOT NULL DEFAULT TRUE,
    sequential_unlock BOOLEAN NOT NULL DEFAULT FALSE,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_items_course_pos ON course_items(course_id, position);

CREATE TABLE IF NOT EXISTS lessons (
    item_id BIGINT PRIMARY KEY REFERENCES course_items(id) ON DELETE CASCADE,
    content TEXT NOT NULL DEFAULT '',
    youtube_url TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS lesson_materials (
    id BIGSERIAL PRIMARY KEY,
    lesson_id BIGINT NOT NULL REFERENCES lessons(item_id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('file','link')),
    file_id BIGINT REFERENCES files(id) ON DELETE SET NULL,
    url TEXT NOT NULL DEFAULT '',
    label TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_materials_lesson ON lesson_materials(lesson_id);

CREATE TABLE IF NOT EXISTS quizzes (
    item_id BIGINT PRIMARY KEY REFERENCES course_items(id) ON DELETE CASCADE,
    max_score INTEGER NOT NULL DEFAULT 100,
    weight_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
    open_at TIMESTAMPTZ,
    deadline_at TIMESTAMPTZ,
    close_at TIMESTAMPTZ,
    time_limit_minutes INTEGER,
    shuffle_questions BOOLEAN NOT NULL DEFAULT TRUE,
    shuffle_options BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS quiz_questions (
    id BIGSERIAL PRIMARY KEY,
    quiz_id BIGINT NOT NULL REFERENCES quizzes(item_id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('single','multiple','short_text','long_text')),
    prompt TEXT NOT NULL,
    image_file_id BIGINT REFERENCES files(id) ON DELETE SET NULL,
    explanation TEXT NOT NULL DEFAULT '',
    points INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_questions_quiz ON quiz_questions(quiz_id, position);

CREATE TABLE IF NOT EXISTS question_options (
    id BIGSERIAL PRIMARY KEY,
    question_id BIGINT NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    is_correct BOOLEAN NOT NULL DEFAULT FALSE,
    position INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE question_options
    ADD COLUMN IF NOT EXISTS image_file_id BIGINT REFERENCES files(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_options_question ON question_options(question_id, position);

CREATE TABLE IF NOT EXISTS quiz_attempts (
    id BIGSERIAL PRIMARY KEY,
    quiz_id BIGINT NOT NULL REFERENCES quizzes(item_id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    auto_score NUMERIC(6,2) NOT NULL DEFAULT 0,
    manual_score NUMERIC(6,2),
    status TEXT NOT NULL DEFAULT 'graded' CHECK (status IN ('pending_review','graded')),
    UNIQUE (quiz_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_attempts_student ON quiz_attempts(student_id);

CREATE TABLE IF NOT EXISTS quiz_starts (
    quiz_id BIGINT NOT NULL REFERENCES quizzes(item_id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (quiz_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_quiz_starts_student ON quiz_starts(student_id);

CREATE TABLE IF NOT EXISTS attempt_answers (
    id BIGSERIAL PRIMARY KEY,
    attempt_id BIGINT NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
    question_id BIGINT NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
    selected_option_ids BIGINT[] NOT NULL DEFAULT '{}',
    text_answer TEXT NOT NULL DEFAULT '',
    awarded_points NUMERIC(6,2)
);
CREATE INDEX IF NOT EXISTS idx_answers_attempt ON attempt_answers(attempt_id);

CREATE TABLE IF NOT EXISTS homework (
    item_id BIGINT PRIMARY KEY REFERENCES course_items(id) ON DELETE CASCADE,
    description TEXT NOT NULL DEFAULT '',
    open_at TIMESTAMPTZ,
    deadline_at TIMESTAMPTZ,
    close_at TIMESTAMPTZ,
    max_score INTEGER NOT NULL DEFAULT 100,
    weight_pct NUMERIC(5,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS homework_submissions (
    id BIGSERIAL PRIMARY KEY,
    homework_id BIGINT NOT NULL REFERENCES homework(item_id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    comment TEXT NOT NULL DEFAULT '',
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    grade NUMERIC(6,2),
    feedback TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','graded')),
    UNIQUE (homework_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_submissions_student ON homework_submissions(student_id);

CREATE TABLE IF NOT EXISTS submission_files (
    submission_id BIGINT NOT NULL REFERENCES homework_submissions(id) ON DELETE CASCADE,
    file_id BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    PRIMARY KEY (submission_id, file_id)
);

CREATE TABLE IF NOT EXISTS enrollments (
    id BIGSERIAL PRIMARY KEY,
    course_id BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ,
    UNIQUE (course_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_enrollments_status ON enrollments(status);
CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments(student_id);

CREATE TABLE IF NOT EXISTS groups (
    id BIGSERIAL PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    direction TEXT NOT NULL,
    stream TEXT NOT NULL,
    capacity INTEGER NOT NULL DEFAULT 20,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS group_students (
    group_id BIGINT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (group_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_group_students_student ON group_students(student_id);

CREATE TABLE IF NOT EXISTS course_groups (
    course_id BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    group_id BIGINT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (course_id, group_id)
);
CREATE INDEX IF NOT EXISTS idx_course_groups_group ON course_groups(group_id);

CREATE TABLE IF NOT EXISTS item_group_access (
    item_id BIGINT NOT NULL REFERENCES course_items(id) ON DELETE CASCADE,
    group_id BIGINT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (item_id, group_id)
);
CREATE INDEX IF NOT EXISTS idx_item_group_access_group ON item_group_access(group_id);

CREATE TABLE IF NOT EXISTS item_student_access (
    item_id BIGINT NOT NULL REFERENCES course_items(id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (item_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_item_student_access_student ON item_student_access(student_id);

CREATE TABLE IF NOT EXISTS ent_variants (
    id BIGSERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    combination TEXT NOT NULL DEFAULT 'infmat',
    course_id BIGINT REFERENCES courses(id) ON DELETE CASCADE,
    created_by_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ent_questions (
    id BIGSERIAL PRIMARY KEY,
    variant_id BIGINT REFERENCES ent_variants(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    prompt TEXT NOT NULL,
    question_type TEXT NOT NULL DEFAULT 'single_choice'
        CHECK (question_type IN ('single_choice', 'context', 'matching', 'multi_choice')),
    context_text TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    explanation TEXT NOT NULL DEFAULT '',
    max_points INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ent_questions_subject ON ent_questions(subject);
CREATE INDEX IF NOT EXISTS idx_ent_questions_variant ON ent_questions(variant_id);

CREATE TABLE IF NOT EXISTS ent_options (
    id BIGSERIAL PRIMARY KEY,
    question_id BIGINT NOT NULL REFERENCES ent_questions(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    is_correct BOOLEAN NOT NULL DEFAULT FALSE,
    position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ent_options_question ON ent_options(question_id);

CREATE TABLE IF NOT EXISTS ent_matching_pairs (
    id BIGSERIAL PRIMARY KEY,
    question_id BIGINT NOT NULL REFERENCES ent_questions(id) ON DELETE CASCADE,
    left_text TEXT NOT NULL,
    right_text TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ent_matching_question ON ent_matching_pairs(question_id);

CREATE TABLE IF NOT EXISTS ent_trial_accesses (
    id BIGSERIAL PRIMARY KEY,
    granted_by_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    variant_id BIGINT REFERENCES ent_variants(id) ON DELETE CASCADE,
    combination TEXT NOT NULL,
    target_type TEXT NOT NULL CHECK (target_type IN ('all','group','student')),
    group_id BIGINT REFERENCES groups(id) ON DELETE CASCADE,
    student_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ,
    allow_retake BOOLEAN NOT NULL DEFAULT FALSE,
    max_attempts INTEGER NOT NULL DEFAULT 1 CHECK (max_attempts BETWEEN 1 AND 100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ent_accesses_student ON ent_trial_accesses(student_id);
CREATE INDEX IF NOT EXISTS idx_ent_accesses_group   ON ent_trial_accesses(group_id);

CREATE TABLE IF NOT EXISTS ent_trial_attempts (
    id BIGSERIAL PRIMARY KEY,
    access_id BIGINT NOT NULL REFERENCES ent_trial_accesses(id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    variant_id BIGINT REFERENCES ent_variants(id) ON DELETE CASCADE,
    combination TEXT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    submitted_at TIMESTAMPTZ,
    kaz_history_score NUMERIC(5,2) NOT NULL DEFAULT 0,
    reading_score     NUMERIC(5,2) NOT NULL DEFAULT 0,
    math_score        NUMERIC(5,2) NOT NULL DEFAULT 0,
    subject1_score    NUMERIC(5,2) NOT NULL DEFAULT 0,
    subject2_score    NUMERIC(5,2) NOT NULL DEFAULT 0,
    total_score       NUMERIC(6,2) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'in_progress'
        CHECK (status IN ('in_progress','submitted'))
);
CREATE INDEX IF NOT EXISTS idx_ent_attempts_student ON ent_trial_attempts(student_id);
CREATE INDEX IF NOT EXISTS idx_ent_attempts_access_student ON ent_trial_attempts(access_id, student_id, id DESC);

CREATE TABLE IF NOT EXISTS ent_trial_answers (
    id BIGSERIAL PRIMARY KEY,
    attempt_id  BIGINT NOT NULL REFERENCES ent_trial_attempts(id) ON DELETE CASCADE,
    question_id BIGINT NOT NULL REFERENCES ent_questions(id) ON DELETE CASCADE,
    selected_option_id BIGINT REFERENCES ent_options(id) ON DELETE SET NULL,
    selected_option_ids BIGINT[] NOT NULL DEFAULT '{}',
    matching_answer JSONB NOT NULL DEFAULT '{}'::jsonb,
    points_earned NUMERIC(4,2) NOT NULL DEFAULT 0,
    is_correct BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_ent_answers_attempt ON ent_trial_answers(attempt_id);
"""

MIGRATIONS = [
    "ALTER TABLE courses ADD COLUMN IF NOT EXISTS ent_subject TEXT",
    "ALTER TABLE courses ADD COLUMN IF NOT EXISTS grade_level TEXT",
    "ALTER TABLE courses ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE",
    "CREATE TABLE IF NOT EXISTS ent_variants (id BIGSERIAL PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', combination TEXT NOT NULL DEFAULT 'infmat', created_at TIMESTAMPTZ NOT NULL DEFAULT now())",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS variant_id BIGINT REFERENCES ent_variants(id) ON DELETE CASCADE",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS question_type TEXT NOT NULL DEFAULT 'single_choice'",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS context_text TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS max_points INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE ent_trial_accesses ADD COLUMN IF NOT EXISTS variant_id BIGINT REFERENCES ent_variants(id) ON DELETE CASCADE",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS variant_id BIGINT REFERENCES ent_variants(id) ON DELETE CASCADE",
    "CREATE TABLE IF NOT EXISTS ent_matching_pairs (id BIGSERIAL PRIMARY KEY, question_id BIGINT NOT NULL REFERENCES ent_questions(id) ON DELETE CASCADE, left_text TEXT NOT NULL, right_text TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0)",
    "CREATE INDEX IF NOT EXISTS idx_ent_matching_question ON ent_matching_pairs(question_id)",
    "ALTER TABLE ent_trial_answers ADD COLUMN IF NOT EXISTS selected_option_ids BIGINT[] NOT NULL DEFAULT '{}'",
    "ALTER TABLE ent_trial_answers ADD COLUMN IF NOT EXISTS matching_answer JSONB NOT NULL DEFAULT '{}'::jsonb",
    "ALTER TABLE ent_trial_answers ADD COLUMN IF NOT EXISTS points_earned NUMERIC(4,2) NOT NULL DEFAULT 0",
    "UPDATE ent_questions SET question_type = 'single_choice' WHERE question_type = 'quiz'",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_version INTEGER NOT NULL DEFAULT 0",
    "UPDATE users SET role = 'student' WHERE role = 'guest'",
    "ALTER TABLE users ALTER COLUMN role SET DEFAULT 'student'",
    "ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check",
    "ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('student','teacher','admin'))",
    "ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS open_at TIMESTAMPTZ",
    "ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ",
    "ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS close_at TIMESTAMPTZ",
    "ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS time_limit_minutes INTEGER",
    "ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS shuffle_questions BOOLEAN NOT NULL DEFAULT TRUE",
    "ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS shuffle_options BOOLEAN NOT NULL DEFAULT TRUE",
    "ALTER TABLE groups ADD COLUMN IF NOT EXISTS capacity INTEGER NOT NULL DEFAULT 20",
]


ENT_MIGRATIONS = [
    """CREATE TABLE IF NOT EXISTS ent_question_bank (
        id BIGSERIAL PRIMARY KEY,
        subject TEXT NOT NULL,
        kind TEXT NOT NULL,
        topic TEXT NOT NULL DEFAULT '',
        context TEXT NOT NULL DEFAULT '',
        questions JSONB NOT NULL,
        fingerprint TEXT NOT NULL UNIQUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )""",
    "ALTER TABLE ent_trial_accesses ADD COLUMN IF NOT EXISTS extra_time_minutes INTEGER NOT NULL DEFAULT 0 CHECK (extra_time_minutes IN (0,40))",
    "ALTER TABLE ent_trial_accesses ADD COLUMN IF NOT EXISTS camera_required BOOLEAN NOT NULL DEFAULT TRUE",
    "ALTER TABLE ent_trial_accesses ADD COLUMN IF NOT EXISTS allow_retake BOOLEAN NOT NULL DEFAULT FALSE",
    "ALTER TABLE ent_trial_accesses ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 1 CHECK (max_attempts BETWEEN 1 AND 100)",
    """UPDATE ent_trial_accesses a SET max_attempts=LEAST(100,GREATEST(3,(
        SELECT COALESCE(MAX(n),0)::int FROM (
            SELECT COUNT(*) n FROM ent_trial_attempts t WHERE t.access_id=a.id GROUP BY student_id
        ) counts
    ))),allow_retake=FALSE WHERE a.allow_retake=TRUE""",
    "ALTER TABLE ent_trial_attempts DROP CONSTRAINT IF EXISTS ent_trial_attempts_access_id_student_id_key",
    "CREATE INDEX IF NOT EXISTS idx_ent_attempts_access_student ON ent_trial_attempts(access_id,student_id,id DESC)",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS difficulty TEXT",
    "ALTER TABLE ent_matching_pairs ADD COLUMN IF NOT EXISTS correct_option_position INTEGER",
    "CREATE TABLE IF NOT EXISTS ent_contexts (id BIGSERIAL PRIMARY KEY, variant_id BIGINT NOT NULL REFERENCES ent_variants(id) ON DELETE CASCADE, subject TEXT NOT NULL, start_position INTEGER NOT NULL, content TEXT NOT NULL DEFAULT '', UNIQUE(variant_id, subject, start_position))",
    "ALTER TABLE ent_trial_accesses ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS snapshot JSONB",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS responses JSONB NOT NULL DEFAULT '{}'::jsonb",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS response_revision INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ",
    """UPDATE ent_trial_attempts t SET deadline_at = started_at + make_interval(secs=>
        COALESCE(NULLIF(snapshot->>'duration_seconds','')::int,
                 NULLIF(jsonb_array_length(COALESCE(snapshot->'questions','[]'::jsonb)),0)*120,14400)
        + COALESCE((SELECT extra_time_minutes*60 FROM ent_trial_accesses WHERE id=t.access_id),0))
        WHERE deadline_at IS NULL AND (snapshot IS NULL OR snapshot->>'version'='legacy')""",
    "CREATE INDEX IF NOT EXISTS idx_ent_attempts_deadline ON ent_trial_attempts(deadline_at) WHERE status = 'in_progress'",
    "ALTER TABLE ent_variants ADD COLUMN IF NOT EXISTS exam_mode TEXT NOT NULL DEFAULT 'full' CHECK (exam_mode IN ('full','single'))",
    "ALTER TABLE ent_variants ADD COLUMN IF NOT EXISTS single_subject TEXT",
    "ALTER TABLE ent_variants ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE",
    "ALTER TABLE ent_trial_accesses ADD COLUMN IF NOT EXISTS opens_at TIMESTAMPTZ",
    "ALTER TABLE ent_variants ADD COLUMN IF NOT EXISTS course_id BIGINT REFERENCES courses(id) ON DELETE CASCADE",
    "ALTER TABLE ent_variants ADD COLUMN IF NOT EXISTS created_by_id BIGINT REFERENCES users(id) ON DELETE SET NULL",
    "CREATE INDEX IF NOT EXISTS idx_ent_variants_course ON ent_variants(course_id,created_at DESC)",
    """UPDATE courses SET ent_subject = CASE title
        WHEN 'Қазақстан тарихы' THEN 'kaz_history'
        WHEN 'Математикалық сауаттылық' THEN 'math_literacy'
        WHEN 'Оқу сауаттылығы' THEN 'reading'
        END
        WHERE ent_subject IS NULL AND title IN ('Қазақстан тарихы','Математикалық сауаттылық','Оқу сауаттылығы')""",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS context_mode TEXT NOT NULL DEFAULT 'shared' CHECK (context_mode IN ('shared','addendum','override'))",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS context_override TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS image_file_id BIGINT REFERENCES files(id) ON DELETE SET NULL",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS image_placement TEXT NOT NULL DEFAULT 'after' CHECK (image_placement IN ('before','after','marker'))",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS image_width INTEGER NOT NULL DEFAULT 640 CHECK (image_width BETWEEN 120 AND 1200)",
    "ALTER TABLE ent_questions ADD COLUMN IF NOT EXISTS image_alt TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS proctor_session_id TEXT",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS proctor_status TEXT NOT NULL DEFAULT 'pending' CHECK (proctor_status IN ('pending','active','legacy','finished','terminated'))",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS proctor_violations INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS proctor_last_seen_at TIMESTAMPTZ",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS scores_by_subject JSONB NOT NULL DEFAULT '{}'::jsonb",
    "UPDATE ent_trial_attempts SET proctor_status='legacy',activated_at=started_at WHERE deadline_at IS NOT NULL AND proctor_status='pending' AND (snapshot IS NULL OR snapshot->>'version'='legacy')",
    """CREATE TABLE IF NOT EXISTS ent_proctor_events (
        id BIGSERIAL PRIMARY KEY,
        attempt_id BIGINT NOT NULL REFERENCES ent_trial_attempts(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        severity INTEGER NOT NULL DEFAULT 0 CHECK (severity BETWEEN 0 AND 3),
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )""",
    "CREATE INDEX IF NOT EXISTS idx_ent_proctor_events_attempt ON ent_proctor_events(attempt_id,created_at DESC)",
    """CREATE TABLE IF NOT EXISTS ent_absence_periods (
        id BIGSERIAL PRIMARY KEY,
        attempt_id BIGINT NOT NULL REFERENCES ent_trial_attempts(id) ON DELETE CASCADE,
        started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        ended_at TIMESTAMPTZ,
        duration_seconds INTEGER
    )""",
    "CREATE INDEX IF NOT EXISTS idx_ent_absence_periods_attempt ON ent_absence_periods(attempt_id,started_at DESC)",
    "ALTER TABLE ent_trial_attempts ADD COLUMN IF NOT EXISTS question_scores JSONB",
]

RELEASE_MIGRATIONS = [
    "ALTER TABLE homework_submissions ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0",
    "CREATE TABLE IF NOT EXISTS request_limits(key TEXT PRIMARY KEY,window_start TIMESTAMPTZ NOT NULL,hits INTEGER NOT NULL)",
    "CREATE INDEX IF NOT EXISTS idx_request_limits_window ON request_limits(window_start)",
    "ALTER TABLE quiz_starts ADD COLUMN IF NOT EXISTS responses JSONB NOT NULL DEFAULT '{}'::jsonb",
    "ALTER TABLE quiz_starts ADD COLUMN IF NOT EXISTS response_revision INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE quiz_starts ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ",
    "ALTER TABLE quiz_starts ADD COLUMN IF NOT EXISTS last_save_request_id TEXT",
    """UPDATE quiz_starts s SET deadline_at=s.started_at+make_interval(mins=>q.time_limit_minutes)
        FROM quizzes q WHERE q.item_id=s.quiz_id AND q.time_limit_minutes IS NOT NULL AND s.deadline_at IS NULL""",
    "CREATE INDEX IF NOT EXISTS idx_quiz_starts_deadline ON quiz_starts(deadline_at) WHERE deadline_at IS NOT NULL",
    """CREATE OR REPLACE FUNCTION protect_started_quiz() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE quiz_id_value BIGINT;
        BEGIN
            IF TG_TABLE_NAME='quizzes' THEN
                quiz_id_value=NEW.item_id;
                IF ROW(NEW.max_score,NEW.weight_pct,NEW.open_at,NEW.deadline_at,NEW.close_at,NEW.time_limit_minutes,NEW.shuffle_questions,NEW.shuffle_options)
                    IS NOT DISTINCT FROM ROW(OLD.max_score,OLD.weight_pct,OLD.open_at,OLD.deadline_at,OLD.close_at,OLD.time_limit_minutes,OLD.shuffle_questions,OLD.shuffle_options) THEN RETURN NEW; END IF;
            ELSIF TG_TABLE_NAME='quiz_questions' THEN
                IF TG_OP='DELETE' THEN quiz_id_value=OLD.quiz_id; ELSE quiz_id_value=NEW.quiz_id; END IF;
            ELSE
                SELECT quiz_id INTO quiz_id_value FROM quiz_questions WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.question_id ELSE NEW.question_id END;
            END IF;
            PERFORM 1 FROM quizzes WHERE item_id=quiz_id_value FOR UPDATE;
            IF EXISTS(SELECT 1 FROM quiz_starts WHERE quiz_id=quiz_id_value)
               OR EXISTS(SELECT 1 FROM quiz_attempts WHERE quiz_id=quiz_id_value) THEN
                RAISE EXCEPTION 'Quiz has started attempts' USING ERRCODE='55000';
            END IF;
            IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
        END $$""",
    "DROP TRIGGER IF EXISTS protect_quiz_questions ON quiz_questions",
    "CREATE TRIGGER protect_quiz_questions BEFORE INSERT OR UPDATE OR DELETE ON quiz_questions FOR EACH ROW EXECUTE FUNCTION protect_started_quiz()",
    "DROP TRIGGER IF EXISTS protect_question_options ON question_options",
    "CREATE TRIGGER protect_question_options BEFORE INSERT OR UPDATE OR DELETE ON question_options FOR EACH ROW EXECUTE FUNCTION protect_started_quiz()",
    "DROP TRIGGER IF EXISTS protect_quiz_settings ON quizzes",
    "CREATE TRIGGER protect_quiz_settings BEFORE UPDATE ON quizzes FOR EACH ROW EXECUTE FUNCTION protect_started_quiz()",
    """CREATE OR REPLACE FUNCTION protect_group_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.capacity < (SELECT count(*) FROM group_students WHERE group_id=NEW.id) THEN
                RAISE EXCEPTION 'Capacity is below current membership' USING ERRCODE='23514';
            END IF;
            RETURN NEW;
        END $$""",
    "DROP TRIGGER IF EXISTS protect_group_capacity ON groups",
    "CREATE TRIGGER protect_group_capacity BEFORE UPDATE OF capacity ON groups FOR EACH ROW EXECUTE FUNCTION protect_group_capacity()",
]
# The database protects history even when insertion races a parent deletion.
for table, column, parent, parent_column in [
    ('quiz_attempts','quiz_id','quizzes','item_id'), ('quiz_attempts','student_id','users','id'),
    ('quiz_starts','quiz_id','quizzes','item_id'), ('quiz_starts','student_id','users','id'),
    ('attempt_answers','question_id','quiz_questions','id'),
    ('homework_submissions','homework_id','homework','item_id'), ('homework_submissions','student_id','users','id'),
    ('ent_trial_attempts','access_id','ent_trial_accesses','id'), ('ent_trial_attempts','variant_id','ent_variants','id'),
    ('ent_trial_attempts','student_id','users','id'), ('ent_trial_accesses','group_id','groups','id'),
    ('ent_trial_accesses','granted_by_id','users','id'), ('ent_trial_accesses','student_id','users','id'),
    ('files','owner_id','users','id'),
]:
    RELEASE_MIGRATIONS.append(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {table}_{column}_fkey")
    RELEASE_MIGRATIONS.append(f"ALTER TABLE {table} ADD CONSTRAINT {table}_{column}_fkey FOREIGN KEY({column}) REFERENCES {parent}({parent_column}) ON DELETE RESTRICT")


async def main() -> None:
    from core.config import validate_production_config
    validate_production_config()
    conn = await asyncpg.connect(dsn=DATABASE_URL)
    try:
        async with conn.transaction():
            await conn.execute('SELECT pg_advisory_xact_lock(72419012)')
            # Legacy tables need columns before SCHEMA can create dependent indexes.
            for migration in MIGRATIONS:
                try:
                    async with conn.transaction():
                        await conn.execute(migration)
                except asyncpg.UndefinedTableError:
                    continue  # Only absent bootstrap tables may be deferred.
            await conn.execute(SCHEMA)
            for migration in MIGRATIONS:
                await conn.execute(migration)
            await conn.execute('CREATE TABLE IF NOT EXISTS schema_migrations(id TEXT PRIMARY KEY,applied_at TIMESTAMPTZ NOT NULL DEFAULT now())')
            from scripts.topical_migrations import TOPICAL_MIGRATIONS
            from scripts.course_section_migrations import COURSE_SECTION_MIGRATIONS
            from scripts.section_access_migrations import SECTION_ACCESS_MIGRATIONS
            from scripts.enrollment_migrations import ENROLLMENT_MIGRATIONS
            from scripts.onboarding_migrations import ONBOARDING_MIGRATIONS
            from scripts.proctor_migrations import PROCTOR_MIGRATIONS
            from scripts.exam_timer_migrations import EXAM_TIMER_MIGRATIONS
            from scripts.ent_audience_migrations import ENT_AUDIENCE_MIGRATIONS
            from scripts.student_result_migrations import STUDENT_RESULT_MIGRATIONS
            from scripts.landing_migrations import LANDING_MIGRATIONS
            from scripts.branch_migrations import BRANCH_MIGRATIONS
            from scripts.consultation_migrations import CONSULTATION_MIGRATIONS
            from scripts.faq_migrations import FAQ_MIGRATIONS
            for migration in PROCTOR_MIGRATIONS + ONBOARDING_MIGRATIONS + ENT_MIGRATIONS + RELEASE_MIGRATIONS + TOPICAL_MIGRATIONS + COURSE_SECTION_MIGRATIONS + SECTION_ACCESS_MIGRATIONS + ENROLLMENT_MIGRATIONS + EXAM_TIMER_MIGRATIONS + ENT_AUDIENCE_MIGRATIONS + STUDENT_RESULT_MIGRATIONS + LANDING_MIGRATIONS + BRANCH_MIGRATIONS + CONSULTATION_MIGRATIONS + FAQ_MIGRATIONS:
                key = hashlib.sha256(migration.encode()).hexdigest()
                if not await conn.fetchval('SELECT 1 FROM schema_migrations WHERE id=$1', key):
                    await conn.execute(migration)
                    await conn.execute('INSERT INTO schema_migrations(id) VALUES($1)', key)
        print("Schema initialized successfully.")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
