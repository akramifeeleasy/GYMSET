-- جیم‌ست — اسکیمای کامل + دادهٔ نمونه (استخراج‌شده از خود اپ)
-- idempotent: اجرای چندباره بی‌خطر است.
-- اجرا:  npx wrangler d1 execute gymset-db --remote --file=gymset-d1-seed.sql

CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT ''
  );
CREATE TABLE IF NOT EXISTS gyms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    mobile TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL UNIQUE,
    swap_policy TEXT NOT NULL DEFAULT 'coach',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    gym_id INTEGER NOT NULL REFERENCES gyms(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE IF NOT EXISTS coach_sports (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sport TEXT NOT NULL,
    PRIMARY KEY (user_id, sport)
  );
CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gym_id INTEGER NOT NULL REFERENCES gyms(id),
    coach_id INTEGER NOT NULL REFERENCES users(id),
    sport TEXT NOT NULL,
    name TEXT NOT NULL,
    weekday INTEGER NOT NULL,
    time TEXT NOT NULL,
    end_time TEXT NOT NULL DEFAULT '',
    capacity INTEGER NOT NULL,
    sessions INTEGER NOT NULL,
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    fee INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE IF NOT EXISTS gym_sports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (gym_id, name)
  );
CREATE TABLE IF NOT EXISTS class_schedules (
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    weekday INTEGER NOT NULL,
    time TEXT NOT NULL,
    end_time TEXT NOT NULL DEFAULT '',
    ordinal INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (class_id, weekday, time)
  );
CREATE TABLE IF NOT EXISTS enrollments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    athlete_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    manager_approved INTEGER NOT NULL DEFAULT 0,
    coach_approved INTEGER NOT NULL DEFAULT 0,
    fee INTEGER NOT NULL DEFAULT 0,
    payment_status TEXT NOT NULL DEFAULT '',
    paid_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (class_id, athlete_id)
  );
CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gym_id INTEGER NOT NULL,
    athlete_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    enrollment_id INTEGER NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    provider TEXT NOT NULL DEFAULT 'sandbox',
    authority TEXT NOT NULL DEFAULT '',
    ref_id TEXT NOT NULL DEFAULT '',
    gateway_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    paid_at TEXT
  );
CREATE TABLE IF NOT EXISTS payment_receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gym_id INTEGER NOT NULL,
    athlete_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    enrollment_id INTEGER NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    mime TEXT NOT NULL DEFAULT 'image/jpeg',
    data TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_at TEXT
  );
CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gym_id INTEGER NOT NULL,
    athlete_id INTEGER NOT NULL REFERENCES users(id),
    from_class_id INTEGER NOT NULL REFERENCES classes(id),
    to_class_id INTEGER REFERENCES classes(id),
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    note TEXT NOT NULL DEFAULT '',
    athlete_note TEXT NOT NULL DEFAULT '',
    from_session TEXT NOT NULL DEFAULT '',
    to_session TEXT NOT NULL DEFAULT '',
    pairs TEXT NOT NULL DEFAULT '',
    peer_athlete_id INTEGER REFERENCES users(id),
    peer_note TEXT NOT NULL DEFAULT '',
    peer_decided_at TEXT,
    closed_reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    decided_at TEXT
  );
CREATE TABLE IF NOT EXISTS request_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    sender_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE IF NOT EXISTS athlete_plans (
    athlete_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    coach_id INTEGER NOT NULL REFERENCES users(id),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (athlete_id, kind)
  );
CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    gym_id INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE INDEX IF NOT EXISTS payments_enrollment ON payments (enrollment_id, id);
CREATE INDEX IF NOT EXISTS payment_receipts_enrollment ON payment_receipts (enrollment_id, id);
CREATE INDEX IF NOT EXISTS request_messages_thread ON request_messages (request_id, id);

-- app_meta (1 ردیف)
INSERT OR IGNORE INTO "app_meta" (key, value) VALUES ('seeded', '1');

-- gyms (1 ردیف)
INSERT OR IGNORE INTO "gyms" (id, name, address, phone, mobile, code, swap_policy, created_at) VALUES (1, 'باشگاه جیم‌فیت', 'تهران، خیابان ولیعصر، پلاک ۱۲', '02188887777', '', 'GYMFIT', 'coach', '2026-12-01 06:20:53');

-- users (5 ردیف)
INSERT OR IGNORE INTO "users" (id, role, name, phone, password, gym_id, created_at) VALUES (1, 'manager', 'علی رضایی', '09120000001', 'pbkdf2$1000$0866555feb8b4ccd1c061cd574e59535$f1740bf10cc4e792be77cf2dba50a2d7e3273e0bda6b61c6eafb07dd43b114fa', 1, '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "users" (id, role, name, phone, password, gym_id, created_at) VALUES (2, 'coach', 'سارا محمدی', '09120000002', 'pbkdf2$1000$0866555feb8b4ccd1c061cd574e59535$f1740bf10cc4e792be77cf2dba50a2d7e3273e0bda6b61c6eafb07dd43b114fa', 1, '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "users" (id, role, name, phone, password, gym_id, created_at) VALUES (3, 'coach', 'رضا کریمی', '09120000003', 'pbkdf2$1000$0866555feb8b4ccd1c061cd574e59535$f1740bf10cc4e792be77cf2dba50a2d7e3273e0bda6b61c6eafb07dd43b114fa', 1, '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "users" (id, role, name, phone, password, gym_id, created_at) VALUES (4, 'athlete', 'مهدی احمدی', '09120000004', 'pbkdf2$1000$0866555feb8b4ccd1c061cd574e59535$f1740bf10cc4e792be77cf2dba50a2d7e3273e0bda6b61c6eafb07dd43b114fa', 1, '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "users" (id, role, name, phone, password, gym_id, created_at) VALUES (5, 'athlete', 'نگار حسینی', '09120000005', 'pbkdf2$1000$0866555feb8b4ccd1c061cd574e59535$f1740bf10cc4e792be77cf2dba50a2d7e3273e0bda6b61c6eafb07dd43b114fa', 1, '2026-12-01 06:20:53');

-- coach_sports (4 ردیف)
INSERT OR IGNORE INTO "coach_sports" (user_id, sport) VALUES (2, 'بدنسازی');
INSERT OR IGNORE INTO "coach_sports" (user_id, sport) VALUES (2, 'یوگا');
INSERT OR IGNORE INTO "coach_sports" (user_id, sport) VALUES (3, 'فوتبال');
INSERT OR IGNORE INTO "coach_sports" (user_id, sport) VALUES (3, 'بسکتبال');

-- classes (4 ردیف)
INSERT OR IGNORE INTO "classes" (id, gym_id, coach_id, sport, name, weekday, time, end_time, capacity, sessions, start_date, end_date, fee, created_at) VALUES (1, 1, 2, 'بدنسازی', 'بدنسازی صبح', 0, '08:00', '', 12, 8, '', '', 0, '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "classes" (id, gym_id, coach_id, sport, name, weekday, time, end_time, capacity, sessions, start_date, end_date, fee, created_at) VALUES (2, 1, 2, 'یوگا', 'یوگا عصر', 2, '18:30', '', 10, 10, '', '', 0, '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "classes" (id, gym_id, coach_id, sport, name, weekday, time, end_time, capacity, sessions, start_date, end_date, fee, created_at) VALUES (3, 1, 3, 'فوتبال', 'فوتبال نوجوانان', 1, '17:00', '', 16, 12, '', '', 0, '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "classes" (id, gym_id, coach_id, sport, name, weekday, time, end_time, capacity, sessions, start_date, end_date, fee, created_at) VALUES (4, 1, 3, 'بسکتبال', 'بسکتبال پایه', 3, '19:00', '', 12, 10, '', '', 0, '2026-12-01 06:20:53');

-- gym_sports (4 ردیف)
INSERT OR IGNORE INTO "gym_sports" (id, gym_id, name, created_at) VALUES (1, 1, 'بدنسازی', '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "gym_sports" (id, gym_id, name, created_at) VALUES (2, 1, 'یوگا', '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "gym_sports" (id, gym_id, name, created_at) VALUES (3, 1, 'فوتبال', '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "gym_sports" (id, gym_id, name, created_at) VALUES (4, 1, 'بسکتبال', '2026-12-01 06:20:53');

-- class_schedules (4 ردیف)
INSERT OR IGNORE INTO "class_schedules" (class_id, weekday, time, end_time, ordinal) VALUES (1, 0, '08:00', '', 0);
INSERT OR IGNORE INTO "class_schedules" (class_id, weekday, time, end_time, ordinal) VALUES (2, 2, '18:30', '', 0);
INSERT OR IGNORE INTO "class_schedules" (class_id, weekday, time, end_time, ordinal) VALUES (3, 1, '17:00', '', 0);
INSERT OR IGNORE INTO "class_schedules" (class_id, weekday, time, end_time, ordinal) VALUES (4, 3, '19:00', '', 0);

-- enrollments (2 ردیف)
INSERT OR IGNORE INTO "enrollments" (id, class_id, athlete_id, manager_approved, coach_approved, fee, payment_status, paid_at, created_at) VALUES (1, 1, 4, 1, 1, 0, '', NULL, '2026-12-01 06:20:53');
INSERT OR IGNORE INTO "enrollments" (id, class_id, athlete_id, manager_approved, coach_approved, fee, payment_status, paid_at, created_at) VALUES (2, 3, 5, 1, 1, 0, '', NULL, '2026-12-01 06:20:53');

