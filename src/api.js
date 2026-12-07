// منطق مشترک اپ «جیم‌ست» — روی Cloudflare Workers (D1) و روی Bun + SQLite اجرا می‌شود.
// تنها سطح دسترسی به دیتابیس که استفاده می‌شود: prepare().bind().first()/.all()/.run() و batch()

import { paymentConfig, startGatewayPayment, verifyGatewayPayment } from './payments.js';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS gyms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    mobile TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL UNIQUE,
    swap_policy TEXT NOT NULL DEFAULT 'coach',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    gym_id INTEGER NOT NULL REFERENCES gyms(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS coach_sports (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sport TEXT NOT NULL,
    PRIMARY KEY (user_id, sport)
  )`,
  `CREATE TABLE IF NOT EXISTS classes (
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
  )`,
  `CREATE TABLE IF NOT EXISTS gym_sports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (gym_id, name)
  )`,
  `CREATE TABLE IF NOT EXISTS class_schedules (
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    weekday INTEGER NOT NULL,
    time TEXT NOT NULL,
    end_time TEXT NOT NULL DEFAULT '',
    ordinal INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (class_id, weekday, time)
  )`,
  `CREATE TABLE IF NOT EXISTS enrollments (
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
  )`,
  `CREATE TABLE IF NOT EXISTS payments (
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
  )`,
  `CREATE INDEX IF NOT EXISTS payments_enrollment ON payments (enrollment_id, id)`,
  `CREATE TABLE IF NOT EXISTS payment_receipts (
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
  )`,
  `CREATE INDEX IF NOT EXISTS payment_receipts_enrollment ON payment_receipts (enrollment_id, id)`,
  `CREATE TABLE IF NOT EXISTS requests (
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
  )`,
  `CREATE TABLE IF NOT EXISTS request_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    sender_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS request_messages_thread ON request_messages (request_id, id)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  // فراموشی رمز: هر درخواست یک ردیف؛ کد و توکن بازیابی فقط به‌صورت هش/تصادفی ذخیره می‌شود
  `CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    phone TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    consumed INTEGER NOT NULL DEFAULT 0,
    channel TEXT NOT NULL DEFAULT 'sandbox',
    reset_token TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    token_expires_at TEXT NOT NULL DEFAULT '',
    used_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets (user_id, id)`,
  `CREATE INDEX IF NOT EXISTS password_resets_token ON password_resets (reset_token)`,
  `CREATE TABLE IF NOT EXISTS athlete_plans (
    athlete_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    coach_id INTEGER NOT NULL REFERENCES users(id),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (athlete_id, kind)
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    gym_id INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  // ایندکس‌های پرس‌وجوهای پرتکرار پنل‌ها (با نسخهٔ ۲ اسکیما اضافه شدند)
  `CREATE INDEX IF NOT EXISTS users_gym_role ON users (gym_id, role)`,
  `CREATE INDEX IF NOT EXISTS classes_gym ON classes (gym_id, weekday, time)`,
  `CREATE INDEX IF NOT EXISTS classes_coach ON classes (coach_id, weekday, time)`,
  `CREATE INDEX IF NOT EXISTS enrollments_athlete ON enrollments (athlete_id, id)`,
  `CREATE INDEX IF NOT EXISTS enrollments_class ON enrollments (class_id, id)`,
  `CREATE INDEX IF NOT EXISTS requests_gym_status ON requests (gym_id, status)`,
  `CREATE INDEX IF NOT EXISTS requests_athlete ON requests (athlete_id, id)`,
  `CREATE INDEX IF NOT EXISTS requests_peer ON requests (peer_athlete_id)`,
  `CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, id)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
];

const SESSION_COOKIE = 'gymset_sid';
const SESSION_DAYS = 30;

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

// اجرای موازی کوئری‌های مستقل: هر تحدید به یک رفت‌وبرگشت D1 تبدیل می‌شود نه n تا.
// D1 برای هر فراخوانی Worker حداکثر ۶ اتصال هم‌زمان می‌دهد، پس موج‌ها ۶تایی‌اند.
const PARALLEL_QUERIES = 6;

async function inWaves(tasks, limit = PARALLEL_QUERIES) {
  const out = new Array(tasks.length);
  for (let start = 0; start < tasks.length; start += limit) {
    const slice = tasks.slice(start, start + limit);
    const done = await Promise.all(slice.map((run) => run()));
    done.forEach((value, index) => {
      out[start + index] = value;
    });
  }
  return out;
}

function toEnDigits(value) {
  return String(value ?? '')
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
}

function normalizePhone(value) {
  let s = toEnDigits(value).replace(/[^\d]/g, '');
  if (s.startsWith('0098')) s = s.slice(4);
  else if (s.startsWith('98') && s.length === 12) s = s.slice(2);
  if (s.length === 10 && s.startsWith('9')) s = '0' + s;
  return s;
}

function normalizeCode(value) {
  return String(value ?? '').toUpperCase().replace(/[\s\u200c\-_]/g, '');
}

function isValidPhone(phone) {
  return /^09\d{9}$/.test(phone);
}

function text(value, label, { min = 1, max = 80 } = {}) {
  const s = String(value ?? '').trim();
  if (s.length < min) throw new HttpError(400, `${label} الزامی است`);
  if (s.length > max) throw new HttpError(400, `${label} بیش از حد طولانی است (حداکثر ${max} نویسه)`);
  return s;
}

function intInRange(value, label, min, max) {
  const n = Number(toEnDigits(value));
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `${label} باید عددی بین ${min} و ${max} باشد`);
  }
  return n;
}

function getCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 1000, hash: 'SHA-256' },
    key,
    256,
  );
  return `pbkdf2$1000$${hex(salt)}$${hex(bits)}`;
}

async function verifyPassword(password, stored) {
  try {
    const [algo, iter, saltHex, hashHex] = String(stored).split('$');
    if (algo !== 'pbkdf2') return false;
    const salt = new Uint8Array(saltHex.match(/.{2}/g).map((b) => parseInt(b, 16)));
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: Number(iter), hash: 'SHA-256' },
      key,
      256,
    );
    return hex(bits) === hashHex;
  } catch {
    return false;
  }
}

function nowIso() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function tehranWeekday() {
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tehran', weekday: 'short' }).format(new Date());
  return { Sat: 0, Sun: 1, Mon: 2, Tue: 3, Wed: 4, Thu: 5, Fri: 6 }[wd] ?? 0;
}

/* ------------------------------------------------------------------ */
/* session dates (تاریخ جلسات)                                         */
/* ------------------------------------------------------------------ */

const pad2 = (n) => String(n).padStart(2, '0');

// تاریخ میلادی یک لحظه به وقت تهران: 'YYYY-MM-DD'
function tehranDate(value) {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function todayDate() {
  return tehranDate(null);
}

// شنبه = ۰ … جمعه = ۶ (هم‌راستا با WEEKDAYS در کلاینت)
function weekdayOf(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 1) % 7;
}

function addDays(dateStr, amount) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + amount));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

// تاریخ جلسات باقی‌مانده از روی روزهای هفته، تعداد جلسات، تاریخ شروع و پایان دوره
function sessionPlan(startAt, schedules, sessions, endDate = '') {
  const total = Math.max(0, Number(sessions) || 0);
  const days = new Set((schedules || []).map((s) => Number(s.weekday)));
  if (!days.size || !total) return { total, held: 0, remaining: total, dates: [] };

  const today = todayDate();
  const start = tehranDate(startAt) || today;
  const last = /^\d{4}-\d{2}-\d{2}$/.test(String(endDate || '')) ? String(endDate) : '';

  let held = 0;
  let cursor = start;
  let guard = 0;
  while (cursor < today && guard < 1200) {
    if (days.has(weekdayOf(cursor))) held += 1;
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  held = Math.min(held, total);
  const remaining = Math.max(0, total - held);

  const dates = [];
  // جلسات آینده از تاریخ شروع دوره حساب می‌شوند، نه از امروز
  cursor = start > today ? start : today;
  guard = 0;
  while (dates.length < remaining && guard < 1200 && (!last || cursor <= last)) {
    if (days.has(weekdayOf(cursor))) dates.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  // اگر دوره تاریخ پایان دارد، جلسات باقی‌مانده همان جلسات داخل دوره است
  return { total, held, remaining: last ? dates.length : remaining, dates };
}

/* ------------------------------------------------------------------ */
/* schema + demo data                                                  */
/* ------------------------------------------------------------------ */

// نسخهٔ ساختار داده: هر بار که SCHEMA یا مایگریشن‌ها عوض شود یکی بالا می‌رود.
// با این نشانه، cold start فقط یک خواندن سبک انجام می‌دهد نه ۲۱ دستور CREATE و ۵ مایگریشن.
const SCHEMA_VERSION = '2';
const MAINTENANCE_MINUTES = 5; // فاصلهٔ مجاز بین دو بار منقضی‌کردن درخواست‌های قدیمی

let ready = null;
let maintenance = null;

async function schemaVersionOf(db) {
  try {
    const row = await db.prepare("SELECT value FROM app_meta WHERE key = 'schema_version'").first();
    return row?.value ?? null;
  } catch {
    return null; // جدول app_meta هنوز ساخته نشده (دیتابیس تازه)
  }
}

// منقضی‌کردن درخواست‌های معلقی که جلسه‌شان گذشته است، حداکثر یک بار در هر چند دقیقه
async function runMaintenance(db) {
  if (maintenance) return maintenance;
  maintenance = (async () => {
    try {
      const row = await db.prepare("SELECT value FROM app_meta WHERE key = 'maintenance_at'").first();
      const last = Number(row?.value ?? 0);
      if (Date.now() - last < MAINTENANCE_MINUTES * 60 * 1000) return;
      await db
        .prepare(
          "INSERT INTO app_meta (key, value) VALUES ('maintenance_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .bind(String(Date.now()))
        .run();
      await expireStaleRequests(db);
    } catch (err) {
      maintenance = null;
      console.error('maintenance error:', err);
    }
  })();
  return maintenance;
}

function ensureDb(db) {
  if (!ready) {
    ready = (async () => {
      if ((await schemaVersionOf(db)) !== SCHEMA_VERSION) await init(db);
      await runMaintenance(db);
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

// کلاس‌های ساخته‌شده با نسخهٔ تک‌روزه (یا seed): روز و ساعتشان به جدول برنامه‌ها منتقل می‌شود
async function backfillSchedules(db) {
  await db
    .prepare(
      `INSERT INTO class_schedules (class_id, weekday, time, ordinal)
       SELECT c.id, c.weekday, c.time, 0 FROM classes c
       WHERE NOT EXISTS (SELECT 1 FROM class_schedules s WHERE s.class_id = c.id)`,
    )
    .run();
}

// جدول قدیمی «عنوان کلاس» به فهرست رشته‌های ورزشی باشگاه تبدیل می‌شود
async function migrateTitles(db) {
  const info = await db.prepare('PRAGMA table_info(class_titles)').all();
  if (!(info.results || []).length) return;
  await db
    .prepare('INSERT OR IGNORE INTO gym_sports (gym_id, name) SELECT DISTINCT gym_id, sport FROM class_titles')
    .run();
  await db.prepare('DROP TABLE class_titles').run();
}

// ستون‌های اضافه‌شده به جدول درخواست‌ها (جابجایی تک‌جلسه‌ای + توضیح ورزشکار)
async function migrateRequests(db) {
  const info = await db.prepare('PRAGMA table_info(requests)').all();
  const names = new Set((info.results || []).map((c) => c.name));
  const columns = [
    ['athlete_note', "athlete_note TEXT NOT NULL DEFAULT ''"],
    ['from_session', "from_session TEXT NOT NULL DEFAULT ''"],
    ['to_session', "to_session TEXT NOT NULL DEFAULT ''"],
    ['pairs', "pairs TEXT NOT NULL DEFAULT ''"],
    ['peer_athlete_id', 'peer_athlete_id INTEGER REFERENCES users(id)'],
    ['peer_note', "peer_note TEXT NOT NULL DEFAULT ''"],
    ['peer_decided_at', 'peer_decided_at TEXT'],
    ['closed_reason', "closed_reason TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [name, ddl] of columns) {
    if (!names.has(name)) await db.prepare(`ALTER TABLE requests ADD COLUMN ${ddl}`).run();
  }
}

// ستون‌های تاریخ شروع و پایان دورهٔ کلاس (برای دیتابیس‌های ساخته‌شده پیش از این قابلیت)
async function migrateClasses(db) {
  const info = await db.prepare('PRAGMA table_info(classes)').all();
  const names = new Set((info.results || []).map((c) => c.name));
  const columns = [
    ['start_date', "start_date TEXT NOT NULL DEFAULT ''"],
    ['end_date', "end_date TEXT NOT NULL DEFAULT ''"],
    ['end_time', "end_time TEXT NOT NULL DEFAULT ''"],
    ['fee', 'fee INTEGER NOT NULL DEFAULT 0'],
  ];
  for (const [name, ddl] of columns) {
    if (!names.has(name)) await db.prepare(`ALTER TABLE classes ADD COLUMN ${ddl}`).run();
  }
}

// ستون‌های ساعت پایان کلاس و موبایل باشگاه (دیتابیس‌های قدیمی‌تر)
async function migrateSchedules(db) {
  const info = await db.prepare('PRAGMA table_info(class_schedules)').all();
  const names = new Set((info.results || []).map((c) => c.name));
  if (!names.has('end_time')) {
    await db.prepare("ALTER TABLE class_schedules ADD COLUMN end_time TEXT NOT NULL DEFAULT ''").run();
  }
}

async function migrateGyms(db) {
  const info = await db.prepare('PRAGMA table_info(gyms)').all();
  const names = new Set((info.results || []).map((c) => c.name));
  if (!names.has('mobile')) {
    await db.prepare("ALTER TABLE gyms ADD COLUMN mobile TEXT NOT NULL DEFAULT ''").run();
  }
  // سیاست تأیید تبادل جلسه: coach | auto | off
  if (!names.has('swap_policy')) {
    await db.prepare("ALTER TABLE gyms ADD COLUMN swap_policy TEXT NOT NULL DEFAULT 'coach'").run();
  }
}

// ثبت‌نام‌های قبلی تأییدشده به حساب می‌آیند؛ ثبت‌نام‌های تازه با تأیید مدیر یا مربی کامل می‌شوند
async function migrateEnrollments(db) {
  const info = await db.prepare('PRAGMA table_info(enrollments)').all();
  const names = new Set((info.results || []).map((c) => c.name));
  const columns = [
    ['manager_approved', 'manager_approved INTEGER NOT NULL DEFAULT 1'],
    ['coach_approved', 'coach_approved INTEGER NOT NULL DEFAULT 1'],
    ['fee', 'fee INTEGER NOT NULL DEFAULT 0'],
    ['payment_status', "payment_status TEXT NOT NULL DEFAULT ''"],
    ['paid_at', 'paid_at TEXT'],
  ];
  for (const [name, ddl] of columns) {
    if (!names.has(name)) await db.prepare(`ALTER TABLE enrollments ADD COLUMN ${ddl}`).run();
  }
}

async function init(db) {
  // همهٔ دستورهای ساخت جدول در یک batch می‌روند: یک رفت‌وبرگشت به D1 به‌جای ۲۱ تا
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
  await migrateRequests(db);
  await migrateClasses(db);
  await migrateSchedules(db);
  await migrateGyms(db);
  await migrateEnrollments(db);
  // داده‌های نمونه فقط یک‌بار (روی دیتابیس خالی و بدون نشانهٔ seed) ساخته می‌شوند
  const seeded = await db.prepare("SELECT value FROM app_meta WHERE key = 'seeded'").first();
  const row = await db.prepare('SELECT COUNT(*) AS n FROM users').first();
  if (!seeded && (!row || Number(row.n) === 0)) await seed(db);
  await migrateTitles(db);
  await backfillSchedules(db);
  // نشانهٔ این که ساختار روی این دیتابیس کامل اعمال شده است؛ از این به بعد cold start
  // دیگر این تابع را اجرا نمی‌کند (منقضی‌کردن درخواست‌ها در runMaintenance است)
  await db
    .prepare(
      "INSERT INTO app_meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(SCHEMA_VERSION)
    .run();
}

async function seed(db) {
  const password = await hashPassword('1234');
  await db
    .prepare("INSERT INTO app_meta (key, value) VALUES ('seeded', '1') ON CONFLICT(key) DO UPDATE SET value = '1'")
    .run();

  const gym = await db
    .prepare('INSERT INTO gyms (name, address, phone, code) VALUES (?, ?, ?, ?)')
    .bind('باشگاه جیم‌فیت', 'تهران، خیابان ولیعصر، پلاک ۱۲', '02188887777', 'GYMFIT')
    .run();
  const gymId = gym.meta.last_row_id;

  const addUser = async (role, name, phone) => {
    const r = await db
      .prepare('INSERT INTO users (role, name, phone, password, gym_id) VALUES (?, ?, ?, ?, ?)')
      .bind(role, name, phone, password, gymId)
      .run();
    return r.meta.last_row_id;
  };

  await addUser('manager', 'علی رضایی', '09120000001');
  const coach1 = await addUser('coach', 'سارا محمدی', '09120000002');
  const coach2 = await addUser('coach', 'رضا کریمی', '09120000003');
  const athlete1 = await addUser('athlete', 'مهدی احمدی', '09120000004');
  const athlete2 = await addUser('athlete', 'نگار حسینی', '09120000005');

  await db.batch([
    db.prepare('INSERT INTO coach_sports (user_id, sport) VALUES (?, ?)').bind(coach1, 'بدنسازی'),
    db.prepare('INSERT INTO coach_sports (user_id, sport) VALUES (?, ?)').bind(coach1, 'یوگا'),
    db.prepare('INSERT INTO coach_sports (user_id, sport) VALUES (?, ?)').bind(coach2, 'فوتبال'),
    db.prepare('INSERT INTO coach_sports (user_id, sport) VALUES (?, ?)').bind(coach2, 'بسکتبال'),
  ]);

  // رشته‌های تعریف‌شدهٔ مدیر باشگاه نمونه (فهرست ثبت‌نام مربی و ساخت کلاس از همین‌جا خوانده می‌شود)
  await db.batch(
    ['بدنسازی', 'یوگا', 'فوتبال', 'بسکتبال'].map((name) =>
      db.prepare('INSERT INTO gym_sports (gym_id, name) VALUES (?, ?)').bind(gymId, name),
    ),
  );

  const addClass = async (coach, sport, name, weekday, time, capacity, sessions) => {
    const r = await db
      .prepare('INSERT INTO classes (gym_id, coach_id, sport, name, weekday, time, capacity, sessions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(gymId, coach, sport, name, weekday, time, capacity, sessions)
      .run();
    return r.meta.last_row_id;
  };

  const k1 = await addClass(coach1, 'بدنسازی', 'بدنسازی صبح', 0, '08:00', 12, 8);
  await addClass(coach1, 'یوگا', 'یوگا عصر', 2, '18:30', 10, 10);
  const k3 = await addClass(coach2, 'فوتبال', 'فوتبال نوجوانان', 1, '17:00', 16, 12);
  await addClass(coach2, 'بسکتبال', 'بسکتبال پایه', 3, '19:00', 12, 10);

  await db.batch([
    db
      .prepare('INSERT INTO enrollments (class_id, athlete_id, manager_approved, coach_approved) VALUES (?, ?, 1, 1)')
      .bind(k1, athlete1),
    db
      .prepare('INSERT INTO enrollments (class_id, athlete_id, manager_approved, coach_approved) VALUES (?, ?, 1, 1)')
      .bind(k3, athlete2),
  ]);
}

/* ------------------------------------------------------------------ */
/* auth helpers                                                        */
/* ------------------------------------------------------------------ */

async function currentUser(request, db) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const row = await db
    .prepare(
      `SELECT u.id, u.name, u.role, u.phone, u.gym_id,
              g.name AS gym_name, g.code AS gym_code, g.phone AS gym_phone, g.mobile AS gym_mobile
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN gyms g ON g.id = u.gym_id
       WHERE s.token = ?`,
    )
    .bind(token)
    .first();
  return row || null;
}

async function requireUser(request, db, role) {
  const user = await currentUser(request, db);
  if (!user) throw new HttpError(401, 'برای ادامه ابتدا وارد حساب خود شوید');
  if (role && user.role !== role) throw new HttpError(403, 'دسترسی به این بخش را ندارید');
  return user;
}

async function startSession(db, userId) {
  const token = crypto.randomUUID().replace(/-/g, '') + Math.random().toString(36).slice(2, 10);
  await db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').bind(token, userId).run();
  const headers = {
    'set-cookie': `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`,
  };
  return headers;
}

function mePayload(user) {
  return {
    user: { id: user.id, name: user.name, role: user.role, phone: user.phone },
    gym: {
      id: user.gym_id,
      name: user.gym_name,
      code: user.gym_code,
      phone: user.gym_phone || '',
      mobile: user.gym_mobile || '',
    },
  };
}

function signedIn(user, db, extra = {}) {
  return startSession(db, user.id).then(async (headers) => json({ ...mePayload(user), ...extra }, 200, headers));
}

/* ------------------------------------------------------------------ */
/* notifications                                                       */
/* ------------------------------------------------------------------ */

async function notifyUsers(db, userIds, { title, body = '', kind = '' }) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(Number))];
  if (!ids.length) return;
  await db.batch(
    ids.map((id) =>
      db
        .prepare(
          `INSERT INTO notifications (user_id, gym_id, kind, title, body, created_at)
           SELECT ?, COALESCE((SELECT gym_id FROM users WHERE id = ?), 0), ?, ?, ?, ?`,
        )
        .bind(id, id, kind, title, body, nowIso()),
    ),
  );
}

async function gymManagerIds(db, gymId) {
  const rows = await db.prepare("SELECT id FROM users WHERE role = 'manager' AND gym_id = ?").bind(gymId).all();
  return (rows.results || []).map((r) => r.id);
}

/* ------------------------------------------------------------------ */
/* تبادل جلسه (swap) — سیاست، قفل جلسه و گفت‌وگو                     */
/* ------------------------------------------------------------------ */

const SWAP_POLICIES = {
  coach: 'با قبول یکی از ورزشکاران کلاس مقصد، مربی تأیید می‌کند',
  auto: 'با قبول یکی از ورزشکاران کلاس مقصد خودکار تأیید می‌شود',
  off: 'غیرفعال',
};

// درخواست‌هایی که جلسه را «قفل» می‌کنند
const ACTIVE_REQUEST_STATUSES = ['pending', 'peer_pending', 'coach_pending', 'approved'];

async function swapPolicyOf(db, gymId) {
  const row = await db.prepare('SELECT swap_policy FROM gyms WHERE id = ?').bind(gymId).first();
  const value = row && row.swap_policy;
  return SWAP_POLICIES[value] ? value : 'coach';
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// جفت‌های جلسهٔ هر درخواست: [{ from, to }, …]
// درخواست‌های قدیمی فقط ستون‌های from_session/to_session دارند و همان یک جفت حساب می‌شوند.
function requestPairs(row) {
  if (!row) return [];
  let raw = row.pairs;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = [];
    }
  }
  const list = Array.isArray(raw) ? raw : [];
  const pairs = list
    .map((p) => ({ from: String((p && p.from) || ''), to: String((p && p.to) || '') }))
    .filter((p) => ISO_DATE_RE.test(p.from) || ISO_DATE_RE.test(p.to));
  if (pairs.length) return pairs;
  return row.from_session ? [{ from: row.from_session, to: row.to_session || '' }] : [];
}

// تاریخ‌های ورودی ورزشکار: آرایهٔ چندجلسه‌ای یا مقدار تک‌جلسه‌ای قدیمی
function dateList(many, one) {
  const raw = Array.isArray(many) && many.length ? many : one === undefined ? [] : [one];
  return [...new Set(raw.map((v) => String(v ?? '').trim()).filter((v) => ISO_DATE_RE.test(v)))];
}

// همهٔ درخواست‌های فعال (جلسه‌هایشان قفل است)
async function activeRequestRows(db, excludeId = 0) {
  const rows = await db
    .prepare(
      `SELECT id, type, status, athlete_id, peer_athlete_id, from_class_id, to_class_id,
              from_session, to_session, pairs
       FROM requests
       WHERE id <> ? AND status IN ('pending', 'peer_pending', 'coach_pending', 'approved')`,
    )
    .bind(excludeId)
    .all();
  return rows.results || [];
}

// یک جلسه فقط یک بار می‌تواند در یک درخواست فعال رزرو شود (هر دو جهت swap و transfer)
async function sessionLock(db, athleteId, classId, date, excludeId = 0) {
  if (!date) return null;
  for (const row of await activeRequestRows(db, excludeId)) {
    for (const pair of requestPairs(row)) {
      if (
        Number(row.athlete_id) === Number(athleteId) &&
        Number(row.from_class_id) === Number(classId) &&
        pair.from === date
      ) {
        return { id: row.id, type: row.type };
      }
      if (
        row.peer_athlete_id &&
        Number(row.peer_athlete_id) === Number(athleteId) &&
        Number(row.to_class_id) === Number(classId) &&
        pair.to === date
      ) {
        return { id: row.id, type: row.type };
      }
    }
  }
  return null;
}

// همهٔ جلسات قفل‌شدهٔ یک ورزشکار: کلید «classId|date»
async function lockedSessionsOf(db, athleteId) {
  return lockedSessionsFrom(await activeRequestRows(db), athleteId);
}

// همان محاسبه، ولی روی ردیف‌هایی که از قبل خوانده شده‌اند (برای صرفه‌جویی در یک کوئری)
function lockedSessionsFrom(rows, athleteId) {
  const set = new Set();
  for (const row of rows || []) {
    for (const pair of requestPairs(row)) {
      if (Number(row.athlete_id) === Number(athleteId) && pair.from) {
        set.add(`${row.from_class_id}|${pair.from}`);
      }
      if (row.peer_athlete_id && Number(row.peer_athlete_id) === Number(athleteId) && pair.to) {
        set.add(`${row.to_class_id}|${pair.to}`);
      }
    }
  }
  return set;
}

function freeDatesOf(klass, locked) {
  return (klass.sessionDates || []).filter((dt) => !locked.has(`${klass.id}|${dt}`));
}

// درخواست‌های معلقی که یکی از جلسه‌هایشان گذشته است منقضی می‌شوند
async function expireStaleRequests(db) {
  const today = todayDate();
  const rows = await db
    .prepare(
      `SELECT id, from_session, to_session, pairs FROM requests
       WHERE status IN ('pending', 'peer_pending', 'coach_pending')`,
    )
    .all();
  for (const row of rows.results || []) {
    const stale = requestPairs(row).some((p) => (p.from && p.from < today) || (p.to && p.to < today));
    if (!stale) continue;
    await db
      .prepare(
        `UPDATE requests SET status = 'expired', closed_reason = 'expired'
         WHERE id = ? AND status IN ('pending', 'peer_pending', 'coach_pending')`,
      )
      .bind(row.id)
      .run();
  }
}

// یک درخواست با همهٔ کلاس‌ها و مالکیت‌های لازم برای تصمیم‌گیری و دسترسی
async function requestFor(db, requestId) {
  return await db
    .prepare(
      `SELECT r.*, fc.coach_id AS from_coach, fc.gym_id AS gym_id, fc.name AS from_name,
              tc.coach_id AS to_coach, tc.name AS to_name, tc.capacity AS to_capacity,
              (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = r.to_class_id) AS to_count
       FROM requests r
       JOIN classes fc ON fc.id = r.from_class_id
       LEFT JOIN classes tc ON tc.id = r.to_class_id
       WHERE r.id = ?`,
    )
    .bind(requestId)
    .first();
}

// خواندن/نوشتن گفت‌وگو فقط برای طرفین درخواست، مربی کلاس‌ها و مدیر باشگاه
function canAccessRequest(user, row) {
  if (!row || !user) return false;
  if (user.role === 'manager') return row.gym_id === user.gym_id;
  if (user.role === 'coach') return row.from_coach === user.id || row.to_coach === user.id;
  return row.athlete_id === user.id || row.peer_athlete_id === user.id;
}

async function addRequestMessage(db, requestId, senderId, body, createdAt = nowIso()) {
  const value = String(body ?? '').trim();
  if (!value) return null;
  const r = await db
    .prepare('INSERT INTO request_messages (request_id, sender_id, body, created_at) VALUES (?, ?, ?, ?)')
    .bind(requestId, senderId, value.slice(0, 600), createdAt)
    .run();
  return r.meta.last_row_id;
}

function swapLink(requestId) {
  return `/?r=athlete-${requestId}`;
}

async function notificationsList(request, db) {
  const user = await requireUser(request, db);
  const rows = await db
    .prepare(
      'SELECT id, kind, title, body, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50',
    )
    .bind(user.id)
    .all();
  const unread = await db
    .prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL')
    .bind(user.id)
    .first();
  return json({ notifications: rows.results || [], unread: Number(unread?.n || 0) });
}

async function markNotificationsRead(request, db) {
  const user = await requireUser(request, db);
  await db
    .prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL')
    .bind(nowIso(), user.id)
    .run();
  return json({ ok: true });
}

// تأیید ثبت‌نام ورزشکار.
// کلاس دارای شهریه: تأیید مربی دکمهٔ «پرداخت شهریه» را برای ورزشکار روشن می‌کند و ثبت‌نام
// بعد از پرداخت (آنلاین یا تأیید رسید) تکمیل می‌شود. کلاس بدون شهریه: تأیید، ثبت‌نام را کامل می‌کند.
async function approveEnrollment(request, db, enrollmentId, role) {
  const user = await requireUser(request, db, role);
  const row = await db
    .prepare(
      `SELECT e.id, e.athlete_id, e.manager_approved, e.coach_approved, e.payment_status, e.fee,
              c.name AS class_name, c.coach_id, c.gym_id
       FROM enrollments e JOIN classes c ON c.id = e.class_id
       WHERE e.id = ?`,
    )
    .bind(enrollmentId)
    .first();
  if (!row) throw new HttpError(404, 'ثبت‌نام پیدا نشد');
  if (role === 'coach' && row.coach_id !== user.id) throw new HttpError(403, 'این ثبت‌نام در کلاس‌های شما نیست');
  if (role === 'manager' && row.gym_id !== user.gym_id) throw new HttpError(403, 'این ثبت‌نام مربوط به باشگاه شما نیست');

  const fee = Math.max(0, Math.round(Number(row.fee) || 0));

  // رسید واریز ارسال‌شده با تأیید مدیر یا مربی به منزلهٔ پرداخت شهریه است
  if (row.payment_status === 'receipt') {
    const now = nowIso();
    await db.prepare("UPDATE enrollments SET payment_status = 'paid', paid_at = ? WHERE id = ?").bind(now, enrollmentId).run();
    await db
      .prepare("UPDATE payment_receipts SET status = 'approved', reviewed_at = ? WHERE enrollment_id = ? AND status = 'pending'")
      .bind(now, enrollmentId)
      .run();
  }

  const column = role === 'coach' ? 'coach_approved' : 'manager_approved';
  if (Number(row[column]) !== 1) {
    await db.prepare(`UPDATE enrollments SET ${column} = 1 WHERE id = ?`).bind(enrollmentId).run();
  }

  // شهریهٔ پرداخت‌نشده: تأیید فقط ثبت می‌شود و دکمهٔ پرداخت شهریه برای ورزشکار روشن می‌شود
  if (fee > 0 && row.payment_status !== 'paid' && row.payment_status !== 'receipt') {
    const by = role === 'coach' ? 'مربی' : 'مدیر باشگاه';
    await notifyUsers(db, [row.athlete_id], {
      kind: 'enrollment',
      title: 'ثبت‌نام شما تأیید شد — پرداخت شهریه',
      body: `ثبت‌نام شما در کلاس «${row.class_name}» توسط ${by} تأیید شد؛ حالا می‌توانید شهریه را پرداخت کنید.`,
    });
    const payReady = Number(row.coach_approved) === 1 || Number(row.manager_approved) === 1 || role === 'coach' || role === 'manager';
    return json({ ok: true, completed: false, awaitingPayment: true, payReady });
  }

  // تأیید نهایی: هر کدام از مدیر یا مربی کافی است
  await db.prepare('UPDATE enrollments SET manager_approved = 1, coach_approved = 1 WHERE id = ?').bind(enrollmentId).run();
  const by = role === 'coach' ? 'مربی' : 'مدیر باشگاه';
  await notifyUsers(db, [row.athlete_id], {
    kind: 'enrollment',
    title: 'ثبت‌نام شما تأیید شد',
    body: `ثبت‌نام شما در کلاس «${row.class_name}» توسط ${by} تأیید شد.`,
  });
  return json({ ok: true, completed: true });
}

/* ------------------------------------------------------------------ */
/* queries used by the panels                                          */
/* ------------------------------------------------------------------ */

const REQUESTS_SELECT = `
  SELECT r.id, r.type, r.status, r.note, r.athlete_note, r.peer_note,
         r.from_session, r.to_session, r.pairs, r.created_at, r.decided_at,
         r.peer_decided_at, r.closed_reason,
         r.athlete_id, r.peer_athlete_id, r.from_class_id, r.to_class_id,
         a.name AS athlete_name,
         p.name AS peer_name,
         fc.name AS from_class, fc.sport AS from_sport, fc.coach_id AS coach_id,
         tc.name AS to_class, tc.sport AS to_sport,
         cu.name AS coach_name,
         (SELECT COUNT(*) FROM request_messages m WHERE m.request_id = r.id) AS message_count,
         (SELECT MAX(m.id) FROM request_messages m WHERE m.request_id = r.id) AS last_message_id
  FROM requests r
  JOIN users a ON a.id = r.athlete_id
  LEFT JOIN users p ON p.id = r.peer_athlete_id
  JOIN classes fc ON fc.id = r.from_class_id
  JOIN users cu ON cu.id = fc.coach_id
  LEFT JOIN classes tc ON tc.id = r.to_class_id`;

const CLASSES_SELECT = `
  SELECT c.id, c.name, c.sport, c.weekday, c.time, c.end_time, c.capacity, c.sessions,
         c.start_date, c.end_date, c.fee, c.coach_id, c.created_at,
         u.name AS coach_name,
         (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id) AS enrolled
  FROM classes c
  JOIN users u ON u.id = c.coach_id`;

// روز و ساعت‌های هر کلاس (چند روز در هفته) از جدول class_schedules خوانده می‌شود
async function attachSchedules(db, list) {
  const classes = (list || []).filter(Boolean);
  if (!classes.length) return classes;
  const ids = classes.map((c) => c.id);
  const rows = await db
    .prepare(
      `SELECT class_id, weekday, time, end_time FROM class_schedules
       WHERE class_id IN (${ids.map(() => '?').join(', ')})
       ORDER BY class_id, ordinal`,
    )
    .bind(...ids)
    .all();
  const map = new Map();
  for (const r of rows.results || []) {
    if (!map.has(r.class_id)) map.set(r.class_id, []);
    map.get(r.class_id).push({ weekday: Number(r.weekday), time: r.time, end_time: r.end_time || '' });
  }
  for (const c of classes) {
    const schedules = map.get(c.id);
    c.schedules = schedules && schedules.length ? schedules : [{ weekday: c.weekday, time: c.time, end_time: c.end_time || '' }];
    c.weekday = c.schedules[0].weekday;
    c.time = c.schedules[0].time;
    c.end_time = c.schedules[0].end_time || c.end_time || '';
    const plan = sessionPlan(c.start_date || c.created_at, c.schedules, c.sessions, c.end_date);
    c.remainingSessions = plan.remaining;
    c.heldSessions = plan.held;
    c.sessionDates = plan.dates;
  }
  return classes;
}

// تاریخ شروع/پایان دوره — اختیاری، ولی اگر بیاید باید معتبر و مرتب باشد
function parsePeriod(body) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const clean = (value, label) => {
    const s = String(value ?? '').trim();
    if (!s) return '';
    if (!iso.test(s) || Number.isNaN(new Date(s + 'T00:00:00Z').getTime())) {
      throw new HttpError(400, `${label} معتبر نیست`);
    }
    return s;
  };
  const startDate = clean(body.start_date, 'تاریخ شروع دوره');
  const endDate = clean(body.end_date, 'تاریخ پایان دوره');
  if (startDate && endDate && endDate < startDate) {
    throw new HttpError(400, 'تاریخ پایان دوره نمی‌تواند قبل از تاریخ شروع باشد');
  }
  return { startDate, endDate };
}

const faDigits = (value) => String(value).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

// تاریخ شمسی برای پیام خطا (اگر محیط از تقویم فارسی پشتیبانی کند)
function faDateLabel(iso) {
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'UTC',
      calendar: 'persian',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(new Date(iso + 'T00:00:00Z'));
  } catch {
    return iso;
  }
}

// چند جلسه از این روزهای هفته در بازهٔ دوره برگزار می‌شود
function sessionsInPeriod(startDate, endDate, schedules) {
  const days = new Set((schedules || []).map((s) => Number(s.weekday)));
  let count = 0;
  let cursor = startDate;
  let guard = 0;
  while (cursor <= endDate && guard < 3650) {
    if (days.has(weekdayOf(cursor))) count += 1;
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return count;
}

// تعداد جلسات باید با تعداد روزهای کلاس در بازهٔ مشخص‌شده بخواند
function assertSessionsFitPeriod(startDate, endDate, schedules, sessions) {
  if (!startDate || !endDate) return;
  const fit = sessionsInPeriod(startDate, endDate, schedules);
  if (fit === sessions) return;
  throw new HttpError(
    400,
    `در بازهٔ ${faDateLabel(startDate)} تا ${faDateLabel(endDate)} با این روزها ${faDigits(fit)} جلسه برگزار می‌شود، نه ${faDigits(sessions)} جلسه. تعداد جلسات یا تاریخ پایان/روزهای کلاس را اصلاح کنید`,
  );
}

function parseSchedules(body) {
  const raw = Array.isArray(body.schedules) ? body.schedules : null;
  const source = raw && raw.length ? raw : [{ weekday: body.weekday, time: body.time, end_time: body.end_time }];
  const list = [];
  const seen = new Set();
  const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  for (const item of source) {
    if (list.length >= 10) throw new HttpError(400, 'برای هر کلاس حداکثر ۱۰ روز و ساعت می‌توانید انتخاب کنید');
    const weekday = intInRange(item?.weekday, 'روز هفته', 0, 6);
    const time = String(item?.time ?? '');
    if (!timeRe.test(time)) throw new HttpError(400, 'ساعت شروع کلاس معتبر نیست');
    let endTime = String(item?.end_time ?? '').trim();
    if (endTime && !timeRe.test(endTime)) throw new HttpError(400, 'ساعت پایان کلاس معتبر نیست');
    // اگر ساعت پایان وارد نشود، یک ساعت بعد از شروع در نظر گرفته می‌شود
    if (!endTime) endTime = addMinutesToTime(time, CLASS_SLOT_MINUTES);
    if (minutesOf(endTime) <= minutesOf(time)) {
      throw new HttpError(400, 'ساعت پایان کلاس باید بعد از ساعت شروع باشد');
    }
    const key = `${weekday}|${time}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ weekday, time, end_time: endTime });
  }
  if (!list.length) throw new HttpError(400, 'حداقل یک روز و ساعت برای کلاس انتخاب کنید');
  return list;
}

/* ورزشکار می‌تواند در هر تعداد کلاس از باشگاه ثبت‌نام کند؛ فقط ساعت کلاس‌ها نباید تداخل داشته باشد */
const FA_WEEKDAYS = ['شنبه', 'یک‌شنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'];
const CLASS_SLOT_MINUTES = 60; // طول هر جلسه برای سنجش تداخل زمانی

function schedulesOf(klass) {
  return Array.isArray(klass.schedules) && klass.schedules.length
    ? klass.schedules
    : [{ weekday: klass.weekday, time: klass.time, end_time: klass.end_time || '' }];
}

function scheduleLabel(klass) {
  return schedulesOf(klass)
    .map((s) => `${FA_WEEKDAYS[Number(s.weekday)] || ''} ساعت ${s.time}${s.end_time ? ' تا ' + s.end_time : ''}`)
    .join('، ');
}

function minutesOf(time) {
  const [h, m] = String(time || '').split(':').map(Number);
  return (Number(h) || 0) * 60 + (Number(m) || 0);
}

function addMinutesToTime(time, amount) {
  const total = (minutesOf(time) + amount) % 1440;
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

// بازهٔ زمانی یک جلسه؛ اگر ساعت پایان ثبت نشده باشد از طول پیش‌فرض استفاده می‌شود
function timeRange(s) {
  const start = minutesOf(s.time);
  const end = s.end_time ? minutesOf(s.end_time) : start + CLASS_SLOT_MINUTES;
  return { start, end: end > start ? end : start + CLASS_SLOT_MINUTES };
}

// تداخل زمانی: همان روز هفته و هم‌پوشانی بازهٔ شروع تا پایان کلاس
function schedulesOverlap(a, b) {
  for (const sa of schedulesOf(a)) {
    for (const sb of schedulesOf(b)) {
      if (Number(sa.weekday) !== Number(sb.weekday)) continue;
      const ra = timeRange(sa);
      const rb = timeRange(sb);
      if (ra.start < rb.end && rb.start < ra.end) return true;
    }
  }
  return false;
}

// همهٔ کلاس‌هایی که ورزشکار در آن‌ها ثبت‌نام است
async function athleteClasses(db, athleteId) {
  const rows = await db
    .prepare(
      `${CLASSES_SELECT}
       JOIN enrollments e ON e.class_id = c.id
       WHERE e.athlete_id = ? AND (e.manager_approved = 1 OR e.coach_approved = 1)
         AND (e.fee = 0 OR e.payment_status = 'paid')
       ORDER BY e.id`,
    )
    .bind(athleteId)
    .all();
  return await attachSchedules(db, rows.results || []);
}

/* ------------------------------------------------------------------ */
/* route handlers                                                      */
/* ------------------------------------------------------------------ */

async function readBody(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    throw new HttpError(400, 'داده‌های ارسالی معتبر نیست');
  }
}

async function registerManager(request, db) {
  const body = await readBody(request);
  const name = text(body.name, 'نام مدیر', { max: 60 });
  const gymName = text(body.gymName, 'نام باشگاه', { max: 80 });
  const address = text(body.address, 'آدرس باشگاه', { min: 3, max: 160 });
  // تلفن ثابت باشگاه اختیاری است؛ اگر پر شود باید معتبر باشد
  const gymPhone = toEnDigits(body.gymPhone).replace(/[^\d]/g, '');
  if (gymPhone && !/^\d{8,13}$/.test(gymPhone)) throw new HttpError(400, 'شماره تلفن باشگاه معتبر نیست');
  // موبایل باشگاه هم اختیاری است و در پنل مربی و ورزشکار نمایش داده می‌شود
  const gymMobile = normalizePhone(body.gymMobile);
  if (gymMobile && !isValidPhone(gymMobile)) throw new HttpError(400, 'شماره موبایل باشگاه معتبر نیست (مثال: 09121234567)');
  const code = normalizeCode(body.code);
  if (!/^[A-Z0-9]{3,20}$/.test(code)) {
    throw new HttpError(400, 'نام اختصاری باید ۳ تا ۲۰ نویسهٔ انگلیسی یا عدد باشد (بدون فاصله)');
  }
  const phone = normalizePhone(body.phone);
  if (!isValidPhone(phone)) throw new HttpError(400, 'شماره موبایل معتبر نیست (مثال: 09121234567)');
  const password = toEnDigits(String(body.password ?? '')).trim();
  if (!/^\d{4}$/.test(password)) throw new HttpError(400, 'رمز باید دقیقاً ۴ رقم باشد');

  const codeTaken = await db.prepare('SELECT id FROM gyms WHERE code = ?').bind(code).first();
  if (codeTaken) throw new HttpError(409, 'این نام اختصاری قبلاً ثبت شده است');
  const phoneTaken = await db.prepare('SELECT id FROM users WHERE phone = ?').bind(phone).first();
  if (phoneTaken) throw new HttpError(409, 'این شماره موبایل قبلاً ثبت‌نام شده است');

  const passwordHash = await hashPassword(password);
  let gymId;
  try {
    const gym = await db
      .prepare('INSERT INTO gyms (name, address, phone, mobile, code) VALUES (?, ?, ?, ?, ?)')
      .bind(gymName, address, gymPhone, gymMobile, code)
      .run();
    gymId = gym.meta.last_row_id;
    await db
      .prepare('INSERT INTO users (role, name, phone, password, gym_id) VALUES (?, ?, ?, ?, ?)')
      .bind('manager', name, phone, passwordHash, gymId)
      .run();
  } catch (err) {
    if (gymId) await db.prepare('DELETE FROM gyms WHERE id = ?').bind(gymId).run();
    if (String(err.message || '').includes('UNIQUE')) throw new HttpError(409, 'این نام اختصاری یا شماره موبایل قبلاً ثبت شده است');
    throw err;
  }

  const user = await db
    .prepare(
      `SELECT u.*, g.name AS gym_name, g.code AS gym_code, g.phone AS gym_phone, g.mobile AS gym_mobile
       FROM users u JOIN gyms g ON g.id = u.gym_id WHERE u.phone = ?`,
    )
    .bind(phone)
    .first();
  return signedIn(user, db);
}

async function registerCoach(request, db) {
  const body = await readBody(request);
  const name = text(body.name, 'نام مربی', { max: 60 });
  const phone = normalizePhone(body.phone);
  if (!isValidPhone(phone)) throw new HttpError(400, 'شماره موبایل معتبر نیست (مثال: 09121234567)');
  const password = toEnDigits(String(body.password ?? '')).trim();
  if (!/^\d{4}$/.test(password)) throw new HttpError(400, 'رمز باید دقیقاً ۴ رقم باشد');

  const code = normalizeCode(body.gymCode);
  const gym = await db.prepare('SELECT * FROM gyms WHERE code = ?').bind(code).first();
  if (!gym) throw new HttpError(404, 'باشگاهی با این نام اختصاری پیدا نشد');

  // فقط رشته‌هایی که مدیر همین باشگاه تعریف کرده است
  const gymSportRows = await db.prepare('SELECT name FROM gym_sports WHERE gym_id = ?').bind(gym.id).all();
  const allowedSports = new Set((gymSportRows.results || []).map((r) => r.name));
  if (!allowedSports.size) throw new HttpError(400, 'مدیر این باشگاه هنوز رشتهٔ ورزشی تعریف نکرده است');
  const sports = [...new Set((Array.isArray(body.sports) ? body.sports : []).map((s) => String(s).trim()))].filter(Boolean);
  if (!sports.length) throw new HttpError(400, 'حداقل یک رشتهٔ ورزشی انتخاب کنید');
  if (sports.some((s) => !allowedSports.has(s))) {
    throw new HttpError(400, 'فقط رشته‌هایی را می‌توانید انتخاب کنید که مدیر باشگاه تعریف کرده است');
  }

  const taken = await db.prepare('SELECT id FROM users WHERE phone = ?').bind(phone).first();
  if (taken) throw new HttpError(409, 'این شماره موبایل قبلاً ثبت‌نام شده است');

  const passwordHash = await hashPassword(password);
  let userId;
  try {
    const r = await db
      .prepare('INSERT INTO users (role, name, phone, password, gym_id) VALUES (?, ?, ?, ?, ?)')
      .bind('coach', name, phone, passwordHash, gym.id)
      .run();
    userId = r.meta.last_row_id;
    await db.batch(
      sports.map((sport) =>
        db.prepare('INSERT INTO coach_sports (user_id, sport) VALUES (?, ?)').bind(userId, sport),
      ),
    );
  } catch (err) {
    if (userId) await db.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
    if (String(err.message || '').includes('UNIQUE')) throw new HttpError(409, 'این شماره موبایل قبلاً ثبت‌نام شده است');
    throw err;
  }

  const user = await db
    .prepare(
      `SELECT u.*, g.name AS gym_name, g.code AS gym_code, g.phone AS gym_phone, g.mobile AS gym_mobile
       FROM users u JOIN gyms g ON g.id = u.gym_id WHERE u.id = ?`,
    )
    .bind(userId)
    .first();
  return signedIn(user, db);
}

async function registerAthlete(request, db) {
  const body = await readBody(request);
  const name = text(body.name, 'نام ورزشکار', { max: 60 });
  const phone = normalizePhone(body.phone);
  if (!isValidPhone(phone)) throw new HttpError(400, 'شماره موبایل معتبر نیست (مثال: 09121234567)');
  const password = toEnDigits(String(body.password ?? '')).trim();
  if (!/^\d{4}$/.test(password)) throw new HttpError(400, 'رمز باید دقیقاً ۴ رقم باشد');

  const code = normalizeCode(body.gymCode);
  const gym = await db.prepare('SELECT * FROM gyms WHERE code = ?').bind(code).first();
  if (!gym) throw new HttpError(404, 'باشگاهی با این نام اختصاری پیدا نشد');

  // در فرم ثبت‌نام ورزشکار، مربی و کلاس انتخاب نمی‌شود؛ انتخاب کلاس بعداً از پنل ورزشکار انجام می‌شود.
  // برای سازگاری با فراخوانی‌های قدیمی API، اگر coachId/classId بفرستد همان‌جا رزرو ساخته می‌شود.
  const classId = Number(body.classId || 0);
  const coachId = Number(body.coachId || 0);
  let coach = null;
  let target = null;
  if (classId) {
    target = await db.prepare('SELECT * FROM classes WHERE id = ?').bind(classId).first();
    if (!target || target.gym_id !== gym.id) throw new HttpError(400, 'کلاس انتخاب‌شده متعلق به این باشگاه نیست');
    coach = await db.prepare('SELECT id, name, role, gym_id FROM users WHERE id = ?').bind(target.coach_id).first();
    if (!coach || coach.role !== 'coach') throw new HttpError(400, 'مربی کلاس انتخاب‌شده معتبر نیست');
  } else if (coachId) {
    coach = await db.prepare('SELECT id, name, role, gym_id FROM users WHERE id = ?').bind(coachId).first();
    if (!coach || coach.role !== 'coach' || coach.gym_id !== gym.id) {
      throw new HttpError(400, 'مربی انتخاب‌شده متعلق به این باشگاه نیست');
    }
  }

  const taken = await db.prepare('SELECT id FROM users WHERE phone = ?').bind(phone).first();
  if (taken) throw new HttpError(409, 'این شماره موبایل قبلاً ثبت‌نام شده است');

  if (target) {
    const count = await db.prepare('SELECT COUNT(*) AS n FROM enrollments WHERE class_id = ?').bind(target.id).first();
    if (Number(count.n) >= target.capacity) throw new HttpError(409, 'ظرفیت این کلاس پر است؛ کلاس دیگری انتخاب کنید');
  }

  const fee = target ? Math.max(0, Math.round(Number(target.fee) || 0)) : 0;
  const passwordHash = await hashPassword(password);
  let userId;
  try {
    const r = await db
      .prepare('INSERT INTO users (role, name, phone, password, gym_id) VALUES (?, ?, ?, ?, ?)')
      .bind('athlete', name, phone, passwordHash, gym.id)
      .run();
    userId = r.meta.last_row_id;
    if (target) {
      const ins = await db
        .prepare(
          `INSERT INTO enrollments (class_id, athlete_id, manager_approved, coach_approved, fee, payment_status)
           SELECT ?, ?, 0, 0, ?, ?
           WHERE (SELECT COUNT(*) FROM enrollments WHERE class_id = ?) < (SELECT capacity FROM classes WHERE id = ?)`,
        )
        .bind(target.id, userId, fee, fee > 0 ? 'unpaid' : '', target.id, target.id)
        .run();
      if (!ins.meta.changes) throw new HttpError(409, 'ظرفیت این کلاس پر است؛ کلاس دیگری انتخاب کنید');
      await notifyUsers(db, [coach.id, ...(await gymManagerIds(db, gym.id))], {
        kind: 'enrollment',
        title: 'ثبت‌نام ورزشکار جدید',
        body:
          fee > 0
            ? `${name} کلاس «${target.name}» را رزرو کرد و منتظر پرداخت شهریه است.`
            : `${name} در کلاس «${target.name}» ثبت‌نام کرد و منتظر تأیید شماست.`,
      });
    } else {
      await notifyUsers(db, await gymManagerIds(db, gym.id), {
        kind: 'enrollment',
        title: 'ورزشکار جدید',
        body: `${name} در باشگاه شما حساب ساخت؛ کلاس را از پنل خودش انتخاب می‌کند.`,
      });
    }
  } catch (err) {
    if (userId) await db.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
    if (err instanceof HttpError) throw err;
    if (String(err.message || '').includes('UNIQUE')) throw new HttpError(409, 'این شماره موبایل قبلاً ثبت‌نام شده است');
    throw err;
  }

  const user = await db
    .prepare(
      `SELECT u.*, g.name AS gym_name, g.code AS gym_code, g.phone AS gym_phone, g.mobile AS gym_mobile
       FROM users u JOIN gyms g ON g.id = u.gym_id WHERE u.id = ?`,
    )
    .bind(userId)
    .first();
  return signedIn(user, db);
}

async function login(request, db) {
  const body = await readBody(request);
  const phone = normalizePhone(body.phone);
  const password = toEnDigits(String(body.password ?? '')).trim();
  if (!isValidPhone(phone) || !password) throw new HttpError(400, 'شماره موبایل و رمز را وارد کنید');

  const user = await db
    .prepare(
      `SELECT u.*, g.name AS gym_name, g.code AS gym_code, g.phone AS gym_phone, g.mobile AS gym_mobile
       FROM users u JOIN gyms g ON g.id = u.gym_id WHERE u.phone = ?`,
    )
    .bind(phone)
    .first();
  if (!user) throw new HttpError(401, 'شماره موبایل یا رمز اشتباه است');
  if (!(await verifyPassword(password, user.password))) throw new HttpError(401, 'شماره موبایل یا رمز اشتباه است');

  return json(mePayload(user), 200, await startSession(db, user.id));
}

/* ------------------------------------------------------------------ */
/* فراموشی رمز: کد یک‌بارمصرف پیامکی + ثبت رمز جدید                     */
/* ------------------------------------------------------------------ */

const RESET_CODE_MINUTES = 5; // عمر کد پیامکی
const RESET_TOKEN_MINUTES = 10; // عمر اجازهٔ ثبت رمز جدید بعد از تأیید کد
const RESET_MAX_ATTEMPTS = 5; // تعداد تلاش برای یک کد
const RESET_RESEND_SECONDS = 60; // فاصلهٔ مجاز بین دو ارسال

// تنظیمات پیامک: با تنظیم KAVENEGAR_API_KEY ارسال واقعی انجام می‌شود.
// تا وقتی کلیدی تنظیم نشده باشد، حالت آزمایشی است و کد در پاسخ API برمی‌گردد
// تا بتوان فلو را کامل تست کرد؛ به‌محض گذاشتن کلید، دیگر کد برنمی‌گردد.
function smsSettings(env) {
  const key = String(env?.KAVENEGAR_API_KEY ?? '').trim();
  return {
    key,
    template: String(env?.KAVENEGAR_TEMPLATE ?? '').trim() || 'gymset-verify',
    sandbox: !key,
  };
}

// ارسال کد با متد verify/lookup کاوه‌نگار (قالب پیامک باید در پنل ساخته شود)
async function sendVerificationSms(settings, phone, code) {
  if (settings.sandbox) return false;
  const qs = new URLSearchParams({ receptor: phone, token: code, template: settings.template });
  let res;
  try {
    res = await fetch(`https://api.kavenegar.com/v1/${encodeURIComponent(settings.key)}/verify/lookup.json?${qs}`);
  } catch {
    throw new HttpError(502, 'ارتباط با سرویس پیامک برقرار نشد؛ چند لحظه بعد دوباره تلاش کنید');
  }
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    /* پاسخ غیر JSON */
  }
  if (!res.ok || Number(payload?.return?.status) !== 200) {
    throw new HttpError(502, 'ارسال پیامک انجام نشد؛ چند لحظه بعد دوباره تلاش کنید');
  }
  return true;
}

// درخواست کد بازیابی رمز
async function forgotPassword(request, db, env) {
  const body = await readBody(request);
  const phone = normalizePhone(body.phone);
  if (!isValidPhone(phone)) throw new HttpError(400, 'شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد');

  const user = await db.prepare('SELECT id FROM users WHERE phone = ?').bind(phone).first();
  if (!user) throw new HttpError(404, 'این شماره در اپ ثبت نشده است؛ اول ثبت‌نام کنید');

  const recent = await db
    .prepare(
      `SELECT id FROM password_resets
       WHERE user_id = ? AND created_at > datetime('now', '-${RESET_RESEND_SECONDS} seconds')
       ORDER BY id DESC LIMIT 1`,
    )
    .bind(user.id)
    .first();
  if (recent) throw new HttpError(429, 'کد قبلی همین حالا فرستاده شده؛ یک دقیقه بعد دوباره تلاش کنید');

  const settings = smsSettings(env);
  const code = String(Number(crypto.getRandomValues(new Uint32Array(1))[0]) % 10000).padStart(4, '0');
  const codeHash = await hashPassword(code);

  // کدهای قبلی همین کاربر باطل می‌شوند تا فقط آخرین کد معتبر باشد
  await db.prepare('UPDATE password_resets SET consumed = 1 WHERE user_id = ? AND consumed = 0').bind(user.id).run();
  await db
    .prepare(
      `INSERT INTO password_resets (user_id, phone, code_hash, channel, expires_at)
       VALUES (?, ?, ?, ?, datetime('now', '+${RESET_CODE_MINUTES} minutes'))`,
    )
    .bind(user.id, phone, codeHash, settings.sandbox ? 'sandbox' : 'kavenegar')
    .run();

  const row = await db
    .prepare('SELECT id FROM password_resets WHERE user_id = ? ORDER BY id DESC LIMIT 1')
    .bind(user.id)
    .first();

  try {
    await sendVerificationSms(settings, phone, code);
  } catch (err) {
    // اگر پیامک نرفت کد را نگه نمی‌داریم تا دوباره بتوان درخواست داد
    await db.prepare('DELETE FROM password_resets WHERE id = ?').bind(row.id).run();
    throw err;
  }

  return json({
    ok: true,
    phone,
    sandbox: settings.sandbox,
    // کد فقط در حالت آزمایشی (بدون کلید پیامک) برمی‌گردد
    code: settings.sandbox ? code : undefined,
    expiresIn: RESET_CODE_MINUTES * 60,
  });
}

// تأیید کد پیامکی و صدور اجازهٔ ثبت رمز جدید
async function verifyResetCode(request, db) {
  const body = await readBody(request);
  const phone = normalizePhone(body.phone);
  const code = toEnDigits(String(body.code ?? '')).trim();
  if (!isValidPhone(phone) || !/^\d{4}$/.test(code)) {
    throw new HttpError(400, 'شماره موبایل و کد ۴ رقمی را وارد کنید');
  }

  const user = await db.prepare('SELECT id FROM users WHERE phone = ?').bind(phone).first();
  if (!user) throw new HttpError(404, 'این شماره در اپ ثبت نشده است');

  const row = await db
    .prepare(
      `SELECT * FROM password_resets
       WHERE user_id = ? AND consumed = 0 AND expires_at > datetime('now')
       ORDER BY id DESC LIMIT 1`,
    )
    .bind(user.id)
    .first();
  if (!row) throw new HttpError(410, 'کد منقضی یا باطل شده است؛ دوباره کد بگیرید');

  if (Number(row.attempts) >= RESET_MAX_ATTEMPTS) {
    await db.prepare('UPDATE password_resets SET consumed = 1 WHERE id = ?').bind(row.id).run();
    throw new HttpError(429, 'تلاش‌های اشتباه زیاد شد؛ دوباره کد بگیرید');
  }

  if (!(await verifyPassword(code, row.code_hash))) {
    await db.prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?').bind(row.id).run();
    throw new HttpError(400, 'کد واردشده درست نیست');
  }

  const token = hex(crypto.getRandomValues(new Uint8Array(16)));
  await db
    .prepare(
      `UPDATE password_resets SET reset_token = ?, token_expires_at = datetime('now', '+${RESET_TOKEN_MINUTES} minutes')
       WHERE id = ?`,
    )
    .bind(token, row.id)
    .run();
  return json({ ok: true, resetToken: token, expiresIn: RESET_TOKEN_MINUTES * 60 });
}

// ثبت رمز جدید با اجازهٔ صادرشده در گام قبل
async function resetPassword(request, db) {
  const body = await readBody(request);
  const token = String(body.resetToken ?? '').trim();
  const password = toEnDigits(String(body.password ?? '')).trim();
  if (!/^\d{4}$/.test(password)) throw new HttpError(400, 'رمز جدید باید دقیقاً ۴ رقم باشد');
  if (!/^[a-f0-9]{32}$/.test(token)) throw new HttpError(400, 'اجازهٔ تغییر رمز معتبر نیست؛ دوباره کد بگیرید');

  const row = await db
    .prepare(
      `SELECT * FROM password_resets
       WHERE reset_token = ? AND consumed = 0 AND token_expires_at > datetime('now')
       ORDER BY id DESC LIMIT 1`,
    )
    .bind(token)
    .first();
  if (!row) throw new HttpError(410, 'زمان تغییر رمز گذشته است؛ دوباره کد بگیرید');

  const passwordHash = await hashPassword(password);
  await db.prepare('UPDATE users SET password = ? WHERE id = ?').bind(passwordHash, row.user_id).run();
  await db
    .prepare("UPDATE password_resets SET consumed = 1, used_at = datetime('now') WHERE id = ?")
    .bind(row.id)
    .run();
  // همهٔ نشست‌های قبلی همین کاربر بسته می‌شوند
  await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id).run();
  return json({ ok: true });
}

async function logout(request, db) {
  const token = getCookie(request, SESSION_COOKIE);
  if (token) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
  return json(
    { ok: true },
    200,
    { 'set-cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` },
  );
}

// جست‌وجوی باشگاه فقط با نام اختصاری (کد)؛ بدون کد هیچ باشگاهی برنمی‌گردد
async function searchGyms(url, db) {
  const q = normalizeCode(url.searchParams.get('q') || '');
  if (q.length < 2) return json({ gyms: [] });
  const like = `%${q}%`;
  const rows = await db
    .prepare(
      `SELECT id, name, code FROM gyms
       WHERE code LIKE ?
       ORDER BY CASE WHEN code = ? THEN 0 WHEN code LIKE ? THEN 1 ELSE 2 END, code
       LIMIT 20`,
    )
    .bind(like, q, `${q}%`)
    .all();
  return json({ gyms: rows.results || [] });
}

async function gymCoaches(db, gymId) {
  const rows = await db
    .prepare(
      `SELECT u.id, u.name,
              (SELECT GROUP_CONCAT(cs.sport, '، ') FROM coach_sports cs WHERE cs.user_id = u.id) AS sports,
              (SELECT COUNT(*) FROM classes c WHERE c.coach_id = u.id) AS classes
       FROM users u
       WHERE u.role = 'coach' AND u.gym_id = ?
       ORDER BY u.name`,
    )
    .bind(gymId)
    .all();
  return json({ coaches: rows.results || [] });
}

/* رشته‌های ورزشی باشگاه — مدیر باشگاه آزادانه تعریف می‌کند و فرم ثبت‌نام مربی و ساخت کلاس از همین فهرست پر می‌شود */

async function managerSports(request, db) {
  const user = await requireUser(request, db, 'manager');
  const rows = await db
    .prepare(
      `SELECT s.id, s.name,
              (SELECT COUNT(*) FROM classes c WHERE c.gym_id = s.gym_id AND c.sport = s.name) AS used
       FROM gym_sports s
       WHERE s.gym_id = ?
       ORDER BY s.name`,
    )
    .bind(user.gym_id)
    .all();
  return json({ sports: rows.results || [] });
}

async function createGymSport(request, db) {
  const user = await requireUser(request, db, 'manager');
  const body = await readBody(request);
  const name = text(body.name, 'رشتهٔ ورزشی', { min: 2, max: 40 });
  const dup = await db
    .prepare('SELECT id FROM gym_sports WHERE gym_id = ? AND name = ?')
    .bind(user.gym_id, name)
    .first();
  if (dup) throw new HttpError(409, 'این رشته قبلاً برای باشگاه ثبت شده است');
  const r = await db.prepare('INSERT INTO gym_sports (gym_id, name) VALUES (?, ?)').bind(user.gym_id, name).run();
  return json({ ok: true, id: r.meta.last_row_id });
}

async function deleteGymSport(request, db, sportId) {
  const user = await requireUser(request, db, 'manager');
  const row = await db
    .prepare('SELECT * FROM gym_sports WHERE id = ? AND gym_id = ?')
    .bind(sportId, user.gym_id)
    .first();
  if (!row) throw new HttpError(404, 'رشته پیدا نشد');
  const used = await db
    .prepare('SELECT COUNT(*) AS n FROM classes WHERE gym_id = ? AND sport = ?')
    .bind(user.gym_id, row.name)
    .first();
  if (Number(used?.n || 0) > 0) {
    throw new HttpError(409, `این رشته در ${Number(used.n)} کلاس استفاده می‌شود؛ اول آن کلاس‌ها را ویرایش یا حذف کنید`);
  }
  await db.prepare('DELETE FROM gym_sports WHERE id = ?').bind(sportId).run();
  return json({ ok: true });
}

async function gymSportsPublic(db, gymId) {
  const rows = await db
    .prepare('SELECT id, name FROM gym_sports WHERE gym_id = ? ORDER BY name')
    .bind(gymId)
    .all();
  return json({ sports: rows.results || [] });
}

async function coachClasses(db, coachId) {
  const rows = await db
    .prepare(`${CLASSES_SELECT} WHERE c.coach_id = ? ORDER BY c.weekday, c.time`)
    .bind(coachId)
    .all();
  return json({ classes: await attachSchedules(db, rows.results) });
}

async function me(request, db) {
  const user = await requireUser(request, db);
  return json(mePayload(user));
}

async function managerOverview(request, db) {
  const user = await requireUser(request, db, 'manager');
  const gymId = user.gym_id;

  const weekday = tehranWeekday();

  // پنج شمارنده در یک کوئری و کوئری‌های مستقل با هم اجرا می‌شوند:
  // پنل مدیر از ده رفت‌وبرگشت پشت‌سرهم به دو موج می‌رسد
  const [counters, today, requests, coaches, athletes, classAthletes] = await inWaves([
    () =>
      db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM users WHERE role = 'athlete' AND gym_id = ?) AS athletes,
             (SELECT COUNT(*) FROM users WHERE role = 'coach' AND gym_id = ?) AS coaches,
             (SELECT COUNT(*) FROM classes WHERE gym_id = ?) AS classes,
             (SELECT COUNT(*) FROM gym_sports WHERE gym_id = ?) AS sports,
             (SELECT COUNT(*) FROM requests WHERE gym_id = ? AND status IN ('pending', 'coach_pending')) AS pending,
             (SELECT COALESCE(SUM(e.fee), 0) FROM enrollments e JOIN classes c ON c.id = e.class_id
               WHERE c.gym_id = ? AND e.payment_status = 'paid') AS collected`,
        )
        .bind(gymId, gymId, gymId, gymId, gymId, gymId)
        .first(),
    () =>
      db
        .prepare(
          `${CLASSES_SELECT}
           WHERE c.gym_id = ?
             AND EXISTS (SELECT 1 FROM class_schedules s WHERE s.class_id = c.id AND s.weekday = ?)
           ORDER BY (SELECT MIN(s.time) FROM class_schedules s WHERE s.class_id = c.id AND s.weekday = ?)`,
        )
        .bind(gymId, weekday, weekday)
        .all(),
    () =>
      db
        .prepare(
          `${REQUESTS_SELECT}
           WHERE r.gym_id = ?
           ORDER BY CASE WHEN r.status IN ('pending', 'coach_pending', 'peer_pending') THEN 0
                         WHEN r.status = 'approved' THEN 1 ELSE 2 END, r.created_at DESC`,
        )
        .bind(gymId)
        .all(),
    () =>
      db
        .prepare(
          `SELECT u.id, u.name, u.phone,
                  (SELECT GROUP_CONCAT(cs.sport, '، ') FROM coach_sports cs WHERE cs.user_id = u.id) AS sports,
                  (SELECT COUNT(*) FROM classes c WHERE c.coach_id = u.id) AS classes,
                  (SELECT COUNT(DISTINCT e.athlete_id) FROM enrollments e JOIN classes c2 ON c2.id = e.class_id WHERE c2.coach_id = u.id) AS athletes
           FROM users u WHERE u.role = 'coach' AND u.gym_id = ? ORDER BY u.name`,
        )
        .bind(gymId)
        .all(),
    () =>
      db
        .prepare(
          `SELECT u.id, u.name, u.phone,
                  (SELECT c.name FROM enrollments e JOIN classes c ON c.id = e.class_id
                    WHERE e.athlete_id = u.id AND (e.manager_approved = 1 OR e.coach_approved = 1) ORDER BY e.id DESC LIMIT 1) AS class_name,
                  (SELECT cu.name FROM enrollments e JOIN classes c ON c.id = e.class_id JOIN users cu ON cu.id = c.coach_id
                    WHERE e.athlete_id = u.id AND (e.manager_approved = 1 OR e.coach_approved = 1) ORDER BY e.id DESC LIMIT 1) AS coach_name
           FROM users u WHERE u.role = 'athlete' AND u.gym_id = ? ORDER BY u.name`,
        )
        .bind(gymId)
        .all(),
    () =>
      db
        .prepare(
          `SELECT c.id AS class_id, c.name AS class_name, cu.name AS coach_name,
                  u.id AS athlete_id, u.name AS athlete_name, u.phone AS athlete_phone,
                  e.fee, e.payment_status
           FROM enrollments e
           JOIN classes c ON c.id = e.class_id
           JOIN users u ON u.id = e.athlete_id
           JOIN users cu ON cu.id = c.coach_id
           WHERE c.gym_id = ? AND (e.manager_approved = 1 OR e.coach_approved = 1)
           ORDER BY c.name, u.name`,
        )
        .bind(gymId)
        .all(),
  ]);

  const [pendingEnrollments, allClasses] = await inWaves([
    () =>
      db
        .prepare(
          `SELECT e.id, e.created_at, e.manager_approved, e.coach_approved, e.fee, e.payment_status,
                  u.name AS athlete_name, u.phone AS athlete_phone,
                  c.name AS class_name, cu.name AS coach_name,
                  (SELECT pr.id FROM payment_receipts pr
                    WHERE pr.enrollment_id = e.id AND pr.status = 'pending' ORDER BY pr.id DESC LIMIT 1) AS receipt_id
           FROM enrollments e
           JOIN users u ON u.id = e.athlete_id
           JOIN classes c ON c.id = e.class_id
           JOIN users cu ON cu.id = c.coach_id
           WHERE c.gym_id = ? AND NOT ((e.manager_approved = 1 OR e.coach_approved = 1)
                  AND (e.fee = 0 OR e.payment_status = 'paid'))
           ORDER BY e.id DESC`,
        )
        .bind(gymId)
        .all(),
    () => db.prepare(`${CLASSES_SELECT} WHERE c.gym_id = ? ORDER BY c.weekday, c.time`).bind(gymId).all(),
  ]);

  const [todayList, classList] = await inWaves([
    () => attachSchedules(db, today.results),
    () => attachSchedules(db, allClasses.results),
  ]);

  const counts = {
    athletes: Number(counters?.athletes || 0),
    coaches: Number(counters?.coaches || 0),
    classes: Number(counters?.classes || 0),
    sports: Number(counters?.sports || 0),
    pending: Number(counters?.pending || 0),
    collected: Number(counters?.collected || 0),
  };

  return json({
    counts,
    today: todayList,
    requests: requests.results || [],
    coaches: coaches.results || [],
    athletes: athletes.results || [],
    classAthletes: classAthletes.results || [],
    pendingEnrollments: pendingEnrollments.results || [],
    classes: classList,
    todayWeekday: weekday,
  });
}

// گزارش مالی باشگاه: شهریه‌های واریزشده (پرداخت آنلاین + رسید تأییدشده)
// جمع کل، این ماه، رسیدهای در انتظار تأیید، تفکیک هر کلاس و آخرین واریزی‌ها
async function managerFinance(request, db) {
  const user = await requireUser(request, db, 'manager');
  const gymId = user.gym_id;
  // ماه جاری به وقت تهران (YYYY-MM)؛ paid_at به وقت UTC ذخیره می‌شود
  const month = String(tehranDate() || '').slice(0, 7);
  const paidMonth = "substr(datetime(e.paid_at, '+3 hours', '+30 minutes'), 1, 7)";

  const [summaryRow, receipts, unpaid, classes, recent, months] = await inWaves([
    () =>
      db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(e.fee), 0) AS total,
                  COALESCE(SUM(CASE WHEN ${paidMonth} = ? THEN e.fee ELSE 0 END), 0) AS month_total,
                  COALESCE(SUM(CASE WHEN ${paidMonth} = ? THEN 1 ELSE 0 END), 0) AS month_count
           FROM enrollments e JOIN classes c ON c.id = e.class_id
           WHERE c.gym_id = ? AND e.payment_status = 'paid'`,
        )
        .bind(month, month, gymId)
        .first(),
    // رسیدهای واریزی که هنوز تأیید نشده‌اند
    () =>
      db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(e.fee), 0) AS total
           FROM enrollments e JOIN classes c ON c.id = e.class_id
           WHERE c.gym_id = ? AND e.payment_status = 'receipt'`,
        )
        .bind(gymId)
        .first(),
    // تأییدشده ولی پرداخت‌نشده (طلب باشگاه)
    () =>
      db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(e.fee), 0) AS total
           FROM enrollments e JOIN classes c ON c.id = e.class_id
           WHERE c.gym_id = ? AND e.fee > 0 AND e.payment_status = 'unpaid'
             AND (e.manager_approved = 1 OR e.coach_approved = 1)`,
        )
        .bind(gymId)
        .first(),
    () =>
      db
        .prepare(
          `SELECT c.id, c.name, c.fee, cu.name AS coach_name,
                  COUNT(e.id) AS enrolled,
                  COALESCE(SUM(CASE WHEN e.payment_status = 'paid' THEN 1 ELSE 0 END), 0) AS paid_count,
                  COALESCE(SUM(CASE WHEN e.payment_status = 'paid' THEN e.fee ELSE 0 END), 0) AS paid_amount,
                  COALESCE(SUM(CASE WHEN e.payment_status = 'receipt' THEN 1 ELSE 0 END), 0) AS receipt_count,
                  COALESCE(SUM(CASE WHEN e.payment_status = 'receipt' THEN e.fee ELSE 0 END), 0) AS receipt_amount,
                  COALESCE(SUM(CASE WHEN e.payment_status = 'unpaid' AND e.fee > 0
                                    AND (e.manager_approved = 1 OR e.coach_approved = 1) THEN 1 ELSE 0 END), 0) AS unpaid_count,
                  COALESCE(SUM(CASE WHEN e.payment_status = 'unpaid' AND e.fee > 0
                                    AND (e.manager_approved = 1 OR e.coach_approved = 1) THEN e.fee ELSE 0 END), 0) AS unpaid_amount
           FROM classes c
           JOIN users cu ON cu.id = c.coach_id
           LEFT JOIN enrollments e ON e.class_id = c.id
           WHERE c.gym_id = ?
           GROUP BY c.id
           HAVING COUNT(e.id) > 0
           ORDER BY paid_amount DESC, receipt_amount DESC, c.name`,
        )
        .bind(gymId)
        .all(),
    // آخرین واریزی‌ها: پرداخت آنلاین و رسید تأییدشده (برای یک ثبت‌نام فقط یکی)
    () =>
      db
        .prepare(
          `SELECT * FROM (
             SELECT p.id AS id, 'online' AS method, p.amount AS amount, p.paid_at AS at,
                    COALESCE(p.ref_id, '') AS ref, p.provider AS provider,
                    u.name AS athlete_name, c.name AS class_name
             FROM payments p
             JOIN users u ON u.id = p.athlete_id
             JOIN classes c ON c.id = p.class_id
             WHERE p.gym_id = ? AND p.status = 'paid'
             UNION ALL
             SELECT pr.id, 'receipt', e.fee, COALESCE(pr.reviewed_at, pr.created_at), '', '',
                    u.name, c.name
             FROM payment_receipts pr
             JOIN enrollments e ON e.id = pr.enrollment_id
             JOIN users u ON u.id = pr.athlete_id
             JOIN classes c ON c.id = pr.class_id
             WHERE pr.gym_id = ? AND pr.status = 'approved'
               AND NOT EXISTS (SELECT 1 FROM payments p2
                               WHERE p2.enrollment_id = pr.enrollment_id AND p2.status = 'paid')
           ) ORDER BY at DESC LIMIT 30`,
        )
        .bind(gymId, gymId)
        .all(),
    () =>
      db
        .prepare(
          `SELECT ${paidMonth} AS month, COUNT(*) AS cnt, COALESCE(SUM(e.fee), 0) AS total
           FROM enrollments e JOIN classes c ON c.id = e.class_id
           WHERE c.gym_id = ? AND e.payment_status = 'paid'
           GROUP BY month ORDER BY month DESC LIMIT 6`,
        )
        .bind(gymId)
        .all(),
  ]);

  const total = Number(summaryRow?.total || 0);
  const count = Number(summaryRow?.cnt || 0);
  return json({
    summary: {
      total,
      count,
      average: count ? Math.round(total / count) : 0,
      month,
      monthTotal: Number(summaryRow?.month_total || 0),
      monthCount: Number(summaryRow?.month_count || 0),
      receiptCount: Number(receipts?.cnt || 0),
      receiptTotal: Number(receipts?.total || 0),
      unpaidCount: Number(unpaid?.cnt || 0),
      unpaidTotal: Number(unpaid?.total || 0),
    },
    classes: classes.results || [],
    recent: recent.results || [],
    months: months.results || [],
  });
}

async function coachOverview(request, db) {
  const user = await requireUser(request, db, 'coach');

  // همهٔ کوئری‌های مستقل این پنل با هم می‌روند: دو موج به‌جای نه رفت‌وبرگشت پشت‌سرهم
  const [sports, classes, athleteRow, requests, athletes, classAthletes] = await inWaves([
    () => db.prepare('SELECT sport FROM coach_sports WHERE user_id = ? ORDER BY sport').bind(user.id).all(),
    () =>
      db
        .prepare(`${CLASSES_SELECT} WHERE c.coach_id = ? AND c.gym_id = ? ORDER BY c.weekday, c.time`)
        .bind(user.id, user.gym_id)
        .all(),
    () =>
      db
        .prepare(
          `SELECT COUNT(DISTINCT e.athlete_id) AS n FROM enrollments e JOIN classes c ON c.id = e.class_id
           WHERE c.coach_id = ? AND (e.manager_approved = 1 OR e.coach_approved = 1)`,
        )
        .bind(user.id)
        .first(),
    () =>
      db
        .prepare(
          `${REQUESTS_SELECT}
           WHERE r.gym_id = ? AND fc.coach_id = ?
           ORDER BY CASE WHEN r.status IN ('pending', 'coach_pending', 'peer_pending') THEN 0
                         WHEN r.status = 'approved' THEN 1 ELSE 2 END, r.created_at DESC`,
        )
        .bind(user.gym_id, user.id)
        .all(),
    // فهرست ورزشکاران کلاس‌های این مربی (برای صفحهٔ «ورزشکاران من»)
    () =>
      db
        .prepare(
          `SELECT u.id, u.name, u.phone,
                  (SELECT c.name FROM enrollments e JOIN classes c ON c.id = e.class_id
                    WHERE e.athlete_id = u.id AND c.coach_id = ? ORDER BY e.id DESC LIMIT 1) AS class_name,
                  (SELECT p.body FROM athlete_plans p
                    WHERE p.athlete_id = u.id AND p.kind = 'training') AS training_body,
                  (SELECT p.body FROM athlete_plans p
                    WHERE p.athlete_id = u.id AND p.kind = 'nutrition') AS nutrition_body,
                  (SELECT p.updated_at FROM athlete_plans p
                    WHERE p.athlete_id = u.id AND p.kind = 'training') AS training_updated,
                  (SELECT p.updated_at FROM athlete_plans p
                    WHERE p.athlete_id = u.id AND p.kind = 'nutrition') AS nutrition_updated
           FROM users u
           WHERE u.role = 'athlete' AND u.gym_id = ?
             AND EXISTS (SELECT 1 FROM enrollments e JOIN classes c ON c.id = e.class_id
                         WHERE e.athlete_id = u.id AND c.coach_id = ?
                           AND (e.manager_approved = 1 OR e.coach_approved = 1))
           ORDER BY u.name`,
        )
        .bind(user.id, user.gym_id, user.id)
        .all(),
    // ورزشکاران کلاس‌های این مربی به تفکیک کلاس، همراه با وضعیت شهریهٔ هر ثبت‌نام
    () =>
      db
        .prepare(
          `SELECT c.id AS class_id, c.name AS class_name, cu.name AS coach_name,
                  u.id AS athlete_id, u.name AS athlete_name, u.phone AS athlete_phone,
                  e.fee, e.payment_status,
                  (SELECT p.body FROM athlete_plans p
                    WHERE p.athlete_id = u.id AND p.kind = 'training') AS training_body,
                  (SELECT p.body FROM athlete_plans p
                    WHERE p.athlete_id = u.id AND p.kind = 'nutrition') AS nutrition_body
           FROM enrollments e
           JOIN classes c ON c.id = e.class_id
           JOIN users u ON u.id = e.athlete_id
           JOIN users cu ON cu.id = c.coach_id
           WHERE c.gym_id = ? AND c.coach_id = ? AND (e.manager_approved = 1 OR e.coach_approved = 1)
           ORDER BY c.name, u.name`,
        )
        .bind(user.gym_id, user.id)
        .all(),
  ]);

  const [pendingEnrollments, gymSportRows, classList] = await inWaves([
    // ثبت‌نام‌های کلاس‌های این مربی که هنوز هیچ‌کدام از مدیر یا مربی تأییدشان نکرده‌اند
    () =>
      db
        .prepare(
          `SELECT e.id, e.created_at, e.manager_approved, e.coach_approved, e.fee, e.payment_status,
                  u.name AS athlete_name, u.phone AS athlete_phone,
                  c.name AS class_name,
                  (SELECT pr.id FROM payment_receipts pr
                    WHERE pr.enrollment_id = e.id AND pr.status = 'pending' ORDER BY pr.id DESC LIMIT 1) AS receipt_id
           FROM enrollments e
           JOIN users u ON u.id = e.athlete_id
           JOIN classes c ON c.id = e.class_id
           WHERE c.coach_id = ? AND (e.coach_approved = 0 OR e.payment_status = 'receipt')
           ORDER BY e.id DESC`,
        )
        .bind(user.id)
        .all(),
    () => db.prepare('SELECT id, name FROM gym_sports WHERE gym_id = ? ORDER BY name').bind(user.gym_id).all(),
    () => attachSchedules(db, classes.results),
  ]);

  return json({
    sports: (sports.results || []).map((r) => r.sport),
    gymSports: gymSportRows.results || [],
    athletesCount: Number(athleteRow?.n || 0),
    classes: classList,
    athletes: athletes.results || [],
    classAthletes: classAthletes.results || [],
    pendingEnrollments: pendingEnrollments.results || [],
    requests: requests.results || [],
  });
}

// برنامهٔ تمرین/تغذیهٔ ورزشکار؛ هر ورزشکار برای هر نوع فقط یک برنامهٔ فعال دارد
const PLAN_KINDS = { training: 'برنامهٔ تمرین', nutrition: 'برنامهٔ تغذیه' };

// ورزشکاری که در یکی از کلاس‌های همین مربی ثبت‌نام است
async function coachAthlete(db, user, athleteId) {
  const athlete = await db
    .prepare('SELECT id, name, phone, role, gym_id FROM users WHERE id = ?')
    .bind(athleteId)
    .first();
  if (!athlete || athlete.gym_id !== user.gym_id) throw new HttpError(404, 'ورزشکار پیدا نشد');
  if (athlete.role !== 'athlete') throw new HttpError(400, 'این کاربر ورزشکار نیست');
  const link = await db
    .prepare(
      `SELECT 1 AS ok FROM enrollments e JOIN classes c ON c.id = e.class_id
       WHERE e.athlete_id = ? AND c.coach_id = ? LIMIT 1`,
    )
    .bind(athleteId, user.id)
    .first();
  if (!link) throw new HttpError(403, 'این ورزشکار در کلاس‌های شما نیست');
  return athlete;
}

async function saveAthletePlan(request, db, athleteId, kind) {
  const user = await requireUser(request, db, 'coach');
  if (!PLAN_KINDS[kind]) throw new HttpError(404, 'نوع برنامه نامعتبر است');
  const athlete = await coachAthlete(db, user, Number(athleteId));
  const body = await readBody(request);

  // متن تایپی؛ خط‌های خالی اضافه حذف می‌شوند ولی شکستن خط‌ها حفظ می‌شود
  const value = String(body.body ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (value.length > 20000) throw new HttpError(400, 'متن برنامه بیش از حد طولانی است (حداکثر ۲۰۰۰۰ نویسه)');

  if (!value) {
    await db.prepare('DELETE FROM athlete_plans WHERE athlete_id = ? AND kind = ?').bind(athlete.id, kind).run();
    return json({ ok: true, cleared: true, athleteId: athlete.id, kind });
  }

  const updatedAt = nowIso();
  await db
    .prepare(
      `INSERT INTO athlete_plans (athlete_id, kind, body, coach_id, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(athlete_id, kind) DO UPDATE SET
         body = excluded.body, coach_id = excluded.coach_id, updated_at = excluded.updated_at`,
    )
    .bind(athlete.id, kind, value, user.id, updatedAt)
    .run();

  return json({ ok: true, athleteId: athlete.id, kind, updatedAt });
}

// نام کلاس را مربی می‌نویسد؛ رشته باید یکی از رشته‌های تعریف‌شدهٔ مدیر باشگاه باشد
async function resolveClassSport(db, user, body) {
  const name = text(body.name, 'نام کلاس', { max: 60 });
  const sport = String(body.sport || '').trim();
  const gymSport = await db
    .prepare('SELECT id FROM gym_sports WHERE gym_id = ? AND name = ?')
    .bind(user.gym_id, sport)
    .first();
  if (!gymSport) throw new HttpError(400, 'رشتهٔ کلاس باید یکی از رشته‌های تعریف‌شدهٔ مدیر باشگاه باشد');
  return { name, sport };
}

async function createClass(request, db) {
  const user = await requireUser(request, db, 'coach');
  const body = await readBody(request);

  const { name, sport } = await resolveClassSport(db, user, body);

  const schedules = parseSchedules(body);
  const capacity = intInRange(body.capacity, 'ظرفیت', 1, 200);
  const sessions = intInRange(body.sessions, 'تعداد جلسات', 1, 100);
  const fee = body.fee === undefined || body.fee === '' ? 0 : intInRange(body.fee, 'شهریه', 0, 1000000000);
  const { startDate, endDate } = parsePeriod(body);
  assertSessionsFitPeriod(startDate, endDate, schedules, sessions);

  const r = await db
    .prepare(
      `INSERT INTO classes (gym_id, coach_id, sport, name, weekday, time, end_time, capacity, sessions, start_date, end_date, fee)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      user.gym_id,
      user.id,
      sport,
      name,
      schedules[0].weekday,
      schedules[0].time,
      schedules[0].end_time,
      capacity,
      sessions,
      startDate,
      endDate,
      fee,
    )
    .run();
  const classId = r.meta.last_row_id;

  try {
    await db.batch(
      schedules.map((s, i) =>
        db
          .prepare('INSERT INTO class_schedules (class_id, weekday, time, end_time, ordinal) VALUES (?, ?, ?, ?, ?)')
          .bind(classId, s.weekday, s.time, s.end_time, i),
      ),
    );
  } catch (err) {
    await db.prepare('DELETE FROM classes WHERE id = ?').bind(classId).run();
    throw err;
  }

  return json({ ok: true, id: classId, schedules });
}

async function coachClassOwned(db, user, classId) {
  const row = await db.prepare('SELECT * FROM classes WHERE id = ?').bind(classId).first();
  if (!row) throw new HttpError(404, 'کلاس پیدا نشد');
  if (row.coach_id !== user.id || row.gym_id !== user.gym_id) {
    throw new HttpError(403, 'این کلاس متعلق به شما نیست');
  }
  return row;
}

async function updateClass(request, db, classId) {
  const user = await requireUser(request, db, 'coach');
  await coachClassOwned(db, user, Number(classId));
  const id = Number(classId);
  const body = await readBody(request);

  const { name, sport } = await resolveClassSport(db, user, body);

  const schedules = parseSchedules(body);
  const capacity = intInRange(body.capacity, 'ظرفیت', 1, 200);
  const sessions = intInRange(body.sessions, 'تعداد جلسات', 1, 100);
  const fee = body.fee === undefined || body.fee === '' ? 0 : intInRange(body.fee, 'شهریه', 0, 1000000000);
  const { startDate, endDate } = parsePeriod(body);
  assertSessionsFitPeriod(startDate, endDate, schedules, sessions);

  const enrolled = await db.prepare('SELECT COUNT(*) AS n FROM enrollments WHERE class_id = ?').bind(id).first();
  if (Number(enrolled?.n || 0) > capacity) {
    throw new HttpError(400, `در این کلاس ${Number(enrolled.n)} ورزشکار ثبت‌نام است؛ ظرفیت را کمتر از این عدد نگذارید`);
  }

  await db.batch([
    db
      .prepare(
        `UPDATE classes SET name = ?, sport = ?, weekday = ?, time = ?, end_time = ?, capacity = ?, sessions = ?,
         start_date = ?, end_date = ?, fee = ? WHERE id = ?`,
      )
      .bind(name, sport, schedules[0].weekday, schedules[0].time, schedules[0].end_time, capacity, sessions, startDate, endDate, fee, id),
    db.prepare('DELETE FROM class_schedules WHERE class_id = ?').bind(id),
    ...schedules.map((s, i) =>
      db
        .prepare('INSERT INTO class_schedules (class_id, weekday, time, end_time, ordinal) VALUES (?, ?, ?, ?, ?)')
        .bind(id, s.weekday, s.time, s.end_time, i),
    ),
  ]);

  return json({ ok: true, id, schedules });
}

async function deleteClass(request, db, classId) {
  const user = await requireUser(request, db, 'coach');
  const id = Number(classId);
  await coachClassOwned(db, user, id);
  const enrolled = await db.prepare('SELECT COUNT(*) AS n FROM enrollments WHERE class_id = ?').bind(id).first();

  // درخواست‌های مرتبط با این کلاس هم پاک می‌شوند تا تاریخچهٔ بی‌مرجع نماند
  await db.batch([
    db.prepare('DELETE FROM requests WHERE from_class_id = ? OR to_class_id = ?').bind(id, id),
    db.prepare('DELETE FROM enrollments WHERE class_id = ?').bind(id),
    db.prepare('DELETE FROM class_schedules WHERE class_id = ?').bind(id),
    db.prepare('DELETE FROM classes WHERE id = ?').bind(id),
  ]);

  return json({ ok: true, removedEnrollments: Number(enrolled?.n || 0) });
}

async function decideRequest(request, db, requestId) {
  const user = await requireUser(request, db, 'coach');
  const body = await readBody(request);
  const action = body.action === 'approve' ? 'approve' : body.action === 'reject' ? 'reject' : null;
  if (!action) throw new HttpError(400, 'عملیات نامعتبر است');
  const note = String(body.note ?? '').trim().slice(0, 400);

  const r = await requestFor(db, requestId);

  if (!r) throw new HttpError(404, 'درخواست پیدا نشد');
  if (r.gym_id !== user.gym_id || r.from_coach !== user.id) {
    throw new HttpError(403, 'این درخواست متعلق به ورزشکاران شما نیست');
  }
  // مربی فقط درخواست‌های در جریان را می‌بیند؛ رد کردن از هر سه وضعیت فعال مجاز است
  const active = ['pending', 'peer_pending', 'coach_pending'];
  if (!active.includes(r.status)) {
    if (r.status === 'expired') throw new HttpError(409, 'این درخواست قبلاً بررسی شده یا منقضی شده است');
    throw new HttpError(409, 'این درخواست قبلاً بررسی شده است');
  }

  const decidedAt = nowIso();
  if (note) await addRequestMessage(db, requestId, user.id, note, decidedAt);

  const notifyParties = async (title, bodyText) => {
    await notifyUsers(db, [r.athlete_id, r.peer_athlete_id].filter(Boolean), { kind: 'request', title, body: bodyText });
  };

  if (action === 'reject') {
    const upd = await db
      .prepare(
        `UPDATE requests SET status = 'rejected', note = ?, decided_at = ?
         WHERE id = ? AND status IN ('pending', 'peer_pending', 'coach_pending')`,
      )
      .bind(note, decidedAt, requestId)
      .run();
    if (!upd.meta.changes) throw new HttpError(409, 'این درخواست قبلاً بررسی شده است');
    await notifyParties('درخواست شما رد شد', `درخواست «${r.from_name}» توسط مربی رد شد.`);
    return json({ ok: true, status: 'rejected' });
  }

  if (r.type === 'swap') {
    if (r.status !== 'coach_pending') throw new HttpError(409, 'این درخواست قبلاً بررسی شده است');
    const today = todayDate();
    if (requestPairs(r).some((p) => (p.from && p.from < today) || (p.to && p.to < today))) {
      await db
        .prepare(`UPDATE requests SET status = 'expired', closed_reason = 'expired' WHERE id = ? AND status = 'coach_pending'`)
        .bind(requestId)
        .run();
      throw new HttpError(409, 'یکی از جلسه‌های این تبادل گذشته است؛ درخواست منقضی شد');
    }
    const upd = await db
      .prepare(`UPDATE requests SET status = 'approved', note = ?, decided_at = ? WHERE id = ? AND status = 'coach_pending'`)
      .bind(note, decidedAt, requestId)
      .run();
    if (!upd.meta.changes) throw new HttpError(409, 'این درخواست همین حالا توسط ورزشکار دیگری پذیرفته یا لغو شده است');
    await notifyParties('تبادل جلسه تأیید شد', 'تبادل جلسهٔ شما توسط مربی تأیید شد.');
    // در تبادل، ثبت‌نام‌ها دست‌نخورده می‌مانند
    return json({ ok: true, status: 'approved' });
  }

  if (r.type === 'transfer') {
    if (r.status !== 'pending') throw new HttpError(409, 'این درخواست قبلاً بررسی شده است');
    if (!r.to_class_id) throw new HttpError(400, 'کلاس مقصد مشخص نیست');
    if (r.to_coach !== user.id) {
      throw new HttpError(403, 'جابجایی فقط بین کلاس‌های خودتان مجاز است');
    }
    // جابجایی یک جلسهٔ مشخص است؛ ثبت‌نام ورزشکار در کلاس مبدأ دست‌نخورده می‌ماند
    if (!r.from_session || !r.to_session) {
      throw new HttpError(400, 'این درخواست جلسهٔ مشخصی ندارد و قابل تأیید نیست');
    }
    if (Number(r.to_count) >= Number(r.to_capacity)) {
      throw new HttpError(
        409,
        `ظرفیت کلاس مقصد (${faDigits(r.to_capacity)} نفر) پر است؛ این جابجایی را نمی‌توان تأیید کرد`,
      );
    }
    const conflict = await sessionLock(db, r.athlete_id, r.from_class_id, r.from_session, requestId);
    if (conflict) throw new HttpError(409, 'این جلسه قبلاً برای جابجایی ثبت شده است');

    const upd = await db
      .prepare(`UPDATE requests SET status = 'approved', note = ?, decided_at = ? WHERE id = ? AND status = 'pending'`)
      .bind(note, decidedAt, requestId)
      .run();
    if (!upd.meta.changes) throw new HttpError(409, 'این درخواست قبلاً بررسی شده است');
    await notifyParties('جابجایی جلسه تأیید شد', 'درخواست جابجایی جلسهٔ شما توسط مربی تأیید شد.');
    return json({ ok: true, status: 'approved' });
  }

  // type === 'cancel' → با تأیید، ثبت‌نام ورزشکار از کلاس حذف می‌شود
  if (r.status !== 'pending') throw new HttpError(409, 'این درخواست قبلاً بررسی شده است');
  await db.batch([
    db.prepare('DELETE FROM enrollments WHERE class_id = ? AND athlete_id = ?').bind(r.from_class_id, r.athlete_id),
    db.prepare(`UPDATE requests SET status = 'approved', note = ?, decided_at = ? WHERE id = ?`).bind(note, decidedAt, requestId),
  ]);
  await notifyParties('لغو ثبت‌نام تأیید شد', `ثبت‌نام شما در «${r.from_name}» لغو شد.`);
  return json({ ok: true, status: 'approved' });
}

async function athleteOverview(request, db) {
  const user = await requireUser(request, db, 'athlete');
  // پنل ورزشکار: کوئری‌های مستقل در دو موج موازی می‌روند (قبلاً ده تا پشت‌سرهم بود)
  const [myClasses, allEnrollRows, pendingRows, gymClassRows, coachRows, requests] = await inWaves([
    () => athleteClasses(db, user.id),
    // کلاس‌هایی که ثبت‌نامشان هنوز تأیید نشده (نباید دوباره قابل ثبت‌نام باشند)
    () => db.prepare('SELECT class_id FROM enrollments WHERE athlete_id = ?').bind(user.id).all(),
    () =>
      db
        .prepare(
          `SELECT e.id, e.created_at, e.manager_approved, e.coach_approved, e.fee, e.payment_status, e.paid_at,
                  c.id AS class_id, c.name AS class_name, cu.name AS coach_name,
                  (SELECT pr.id FROM payment_receipts pr
                    WHERE pr.enrollment_id = e.id ORDER BY pr.id DESC LIMIT 1) AS receipt_id
           FROM enrollments e
           JOIN classes c ON c.id = e.class_id
           JOIN users cu ON cu.id = c.coach_id
           WHERE e.athlete_id = ? AND NOT ((e.manager_approved = 1 OR e.coach_approved = 1)
                  AND (e.fee = 0 OR e.payment_status = 'paid'))
           ORDER BY e.id DESC`,
        )
        .bind(user.id)
        .all(),
    // همهٔ کلاس‌های باشگاه که ورزشکار در آن‌ها ثبت‌نام نیست (برای ثبت‌نام تازه)
    () =>
      db
        .prepare(`${CLASSES_SELECT} WHERE c.gym_id = ? ORDER BY c.coach_id, c.weekday, c.time`)
        .bind(user.gym_id)
        .all(),
    // مربیان باشگاه و کلاس‌های قابل ثبت‌نامشان
    () =>
      db
        .prepare(
          `SELECT u.id, u.name,
                  (SELECT GROUP_CONCAT(cs.sport, '، ') FROM coach_sports cs WHERE cs.user_id = u.id) AS sports
           FROM users u WHERE u.role = 'coach' AND u.gym_id = ? ORDER BY u.name`,
        )
        .bind(user.gym_id)
        .all(),
    () =>
      db
        .prepare(
          `${REQUESTS_SELECT}
           WHERE r.athlete_id = ? AND r.gym_id = ?
           ORDER BY r.created_at DESC`,
        )
        .bind(user.id, user.gym_id)
        .all(),
  ]);

  const enrolledIds = new Set((allEnrollRows.results || []).map((r) => r.class_id));

  // برنامه‌های تایپی مربی، سیاست تبادل و درخواست‌های تبادل هم مستقل‌اند
  const [gymClasses, planRows, swapPolicy, openRows, acceptedRows] = await inWaves([
    () => attachSchedules(db, gymClassRows.results || []),
    () =>
      db
        .prepare(
          `SELECT p.kind, p.body, p.updated_at, u.name AS coach_name
           FROM athlete_plans p LEFT JOIN users u ON u.id = p.coach_id
           WHERE p.athlete_id = ?`,
        )
        .bind(user.id)
        .all(),
    () => swapPolicyOf(db, user.gym_id),
    () =>
      db
        .prepare(
          `${REQUESTS_SELECT}
           WHERE r.type = 'swap' AND r.gym_id = ? AND r.status = 'peer_pending'
             AND r.peer_athlete_id IS NULL AND r.athlete_id <> ?
             AND EXISTS (
               SELECT 1 FROM enrollments e
               WHERE e.class_id = r.to_class_id AND e.athlete_id = ?
                 AND (e.manager_approved = 1 OR e.coach_approved = 1)
             )
           ORDER BY r.created_at DESC`,
        )
        .bind(user.gym_id, user.id, user.id)
        .all(),
    () =>
      db
        .prepare(
          `${REQUESTS_SELECT}
           WHERE r.type = 'swap' AND r.peer_athlete_id = ? AND r.gym_id = ?
           ORDER BY r.created_at DESC`,
        )
        .bind(user.id, user.gym_id)
        .all(),
  ]);

  const available = gymClasses
    .filter((c) => !enrolledIds.has(c.id))
    .map((c) => ({
      ...c,
      // اگر ساعت این کلاس با یکی از کلاس‌های فعلی ورزشکار تداخل داشته باشد، همان‌جا اعلام می‌شود
      conflicts: myClasses
        .filter((m) => schedulesOverlap(c, m))
        .map((m) => ({ id: m.id, name: m.name, coach_name: m.coach_name, schedule: scheduleLabel(m) })),
    }));

  const coaches = (coachRows.results || []).map((c) => ({
    id: c.id,
    name: c.name,
    sports: c.sports || '',
    classes: available.filter((k) => k.coach_id === c.id),
  }));

  const plans = { training: null, nutrition: null };
  for (const row of planRows.results || []) {
    if (!PLAN_KINDS[row.kind]) continue;
    plans[row.kind] = { body: row.body, updatedAt: row.updated_at, coachName: row.coach_name || '' };
  }

  const incomingSwaps = (openRows.results || []).map((r) => ({ ...r, openToClass: true, canAccept: true }));
  const incomingSwapHistory = [
    ...incomingSwaps,
    ...(acceptedRows.results || []).filter((r) => !incomingSwaps.some((x) => Number(x.id) === Number(r.id))),
  ];

  return json({
    myClasses,
    currentClass: myClasses[0] || null,
    pendingClasses: pendingRows.results || [],
    availableClasses: available,
    coaches,
    requests: requests.results || [],
    plans,
    swapPolicy,
    swapPolicyLabel: SWAP_POLICIES[swapPolicy],
    incomingSwaps,
    incomingSwapHistory,
  });
}

async function athleteEnroll(request, db) {
  const user = await requireUser(request, db, 'athlete');
  const body = await readBody(request);
  const classId = Number(body.classId);
  if (!Number.isInteger(classId) || classId <= 0) throw new HttpError(400, 'کلاس مورد نظر را انتخاب کنید');

  const target = await db.prepare('SELECT * FROM classes WHERE id = ?').bind(classId).first();
  if (!target || target.gym_id !== user.gym_id) throw new HttpError(404, 'کلاس پیدا نشد');

  const fee = Math.max(0, Math.round(Number(target.fee) || 0));

  const already = await db
    .prepare(
      'SELECT id, manager_approved, coach_approved, payment_status, fee FROM enrollments WHERE class_id = ? AND athlete_id = ?',
    )
    .bind(classId, user.id)
    .first();
  if (already) {
    // رزرو قبلی که ثبت‌نامش کامل نشده (منتظر تأیید یا پرداخت شهریه) همان رزرو برمی‌گردد
    const alreadyFee = Math.max(0, Math.round(Number(already.fee) || fee));
    const alreadyPaid = already.payment_status === 'paid';
    const active =
      (Number(already.manager_approved) === 1 || Number(already.coach_approved) === 1) &&
      (alreadyFee === 0 || alreadyPaid);
    if (!active) {
      return json({
        ok: true,
        classId,
        enrollmentId: already.id,
        fee: alreadyFee,
        paid: false,
        reservation: alreadyFee > 0,
        existing: true,
        awaitingCoach: Number(already.coach_approved) !== 1,
      });
    }
    throw new HttpError(409, 'شما قبلاً در این کلاس ثبت‌نام کرده‌اید');
  }

  // تداخل ساعت با کلاس‌هایی که ورزشکار همین حالا در آن‌ها ثبت‌نام است
  await attachSchedules(db, [target]);
  const myClasses = await athleteClasses(db, user.id);
  const clash = myClasses.find((m) => schedulesOverlap(target, m));
  if (clash) {
    throw new HttpError(
      409,
      `این کلاس با کلاس «${clash.name}» مربی ${clash.coach_name} (${scheduleLabel(clash)}) تداخل ساعت دارد`,
    );
  }

  const ins = await db
    .prepare(
      `INSERT INTO enrollments (class_id, athlete_id, manager_approved, coach_approved, fee, payment_status)
       SELECT ?, ?, 0, 0, ?, ?
       WHERE (SELECT COUNT(*) FROM enrollments WHERE class_id = ?) < (SELECT capacity FROM classes WHERE id = ?)`,
    )
    .bind(classId, user.id, fee, fee > 0 ? 'unpaid' : '', classId, classId)
    .run();
  if (!ins.meta.changes) throw new HttpError(409, 'ظرفیت این کلاس پر است؛ کلاس دیگری انتخاب کنید');
  const enrollmentId = ins.meta.last_row_id;

  await notifyUsers(db, [target.coach_id, ...(await gymManagerIds(db, user.gym_id))], {
    kind: 'enrollment',
    title: fee > 0 ? 'رزرو کلاس جدید' : 'ثبت‌نام ورزشکار جدید',
    body:
      fee > 0
        ? `${user.name} کلاس «${target.name}» را رزرو کرد و منتظر پرداخت شهریه است.`
        : `${user.name} در کلاس «${target.name}» ثبت‌نام کرد و منتظر تأیید شماست.`,
  });

  return json({ ok: true, classId, enrollmentId, fee, paid: false, reservation: fee > 0, pendingApproval: fee === 0 });
}

/* ------------------------------------------------------------------ */
/* پرداخت شهریه: ساخت تراکنش، درگاه آزمایشی و بازگشت از درگاه بانکی     */
/* ------------------------------------------------------------------ */

const escHtml = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const moneyLabel = (toman) =>
  Number(toman || 0).toLocaleString('fa-IR') + ' تومان';

function htmlPage(body, status = 200) {
  return new Response(
    `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>درگاه پرداخت شهریه | جیم‌ست</title>
    <style>
      :root { color-scheme: dark; }
      * { box-sizing: border-box; }
      body { margin:0; min-height:100vh; display:grid; place-items:center; padding:20px;
        font-family: system-ui, 'Segoe UI', Tahoma, sans-serif;
        background: radial-gradient(120% 120% at 50% 0%, #2a1b3d 0%, #17101f 60%); color:#f3eefb; }
      .card { width:100%; max-width:430px; background:#21182c; border:1px solid #3a2b4d;
        border-radius:20px; padding:24px; box-shadow:0 20px 50px rgba(0,0,0,.45); }
      .bank { display:flex; align-items:center; justify-content:space-between; margin-bottom:18px; }
      .bank b { font-size:15px; }
      .bank span { font-size:11px; color:#a99cc0; }
      h1 { font-size:18px; margin:0 0 6px; }
      .hint { font-size:12px; color:#b4a8c8; line-height:1.9; margin:0 0 16px; }
      .row { display:flex; justify-content:space-between; gap:12px; padding:10px 0;
        border-bottom:1px dashed #3a2b4d; font-size:13px; }
      .row:last-of-type { border-bottom:none; }
      .row span { color:#b4a8c8; }
      .amount { font-size:22px; font-weight:700; margin:16px 0; color:#8ef0c4; }
      button { width:100%; padding:14px; border-radius:14px; border:none; font-size:15px;
        font-family:inherit; cursor:pointer; margin-top:10px; }
      .pay { background:#5ad49b; color:#10261b; font-weight:700; }
      .cancel { background:transparent; color:#c9bbdd; border:1px solid #4b3a61; }
      .badge { display:inline-block; font-size:11px; padding:3px 9px; border-radius:999px;
        background:#3a2b4d; color:#e0d3f5; }
      .warn { background:#4a2233; color:#ffd2de; }
    </style></head><body><div class="card">${body}</div></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  );
}

async function paymentRowByAuthority(db, authority) {
  return await db.prepare('SELECT * FROM payments WHERE authority = ?').bind(String(authority)).first();
}

async function paymentRowById(db, id) {
  return await db.prepare('SELECT * FROM payments WHERE id = ?').bind(Number(id)).first();
}

async function enrollmentForPayment(db, user, enrollmentId) {
  const row = await db
    .prepare(
      `SELECT e.id, e.class_id, e.athlete_id, e.fee, e.payment_status, e.manager_approved, e.coach_approved,
              c.name AS class_name, c.coach_id, c.gym_id
       FROM enrollments e JOIN classes c ON c.id = e.class_id
       WHERE e.id = ?`,
    )
    .bind(enrollmentId)
    .first();
  if (!row) throw new HttpError(404, 'رزرو کلاس پیدا نشد');
  if (row.athlete_id !== user.id) throw new HttpError(403, 'این رزرو مربوط به شما نیست');
  return row;
}

// ساخت تراکنش شهریه و گرفتن آدرس درگاه
async function startTuitionPayment(request, db, env) {
  const user = await requireUser(request, db, 'athlete');
  const body = await readBody(request);
  const enrollmentId = Number(body.enrollmentId);
  if (!Number.isInteger(enrollmentId) || enrollmentId <= 0) throw new HttpError(400, 'رزرو کلاس را انتخاب کنید');

  const enrollment = await enrollmentForPayment(db, user, enrollmentId);
  if (enrollment.payment_status === 'paid') throw new HttpError(409, 'شهریهٔ این کلاس قبلاً پرداخت شده است');
  // پرداخت شهریه فقط بعد از تأیید مدیر یا مربی فعال می‌شود
  if (Number(enrollment.coach_approved) !== 1 && Number(enrollment.manager_approved) !== 1) {
    throw new HttpError(409, 'پرداخت شهریه بعد از تأیید مدیر یا مربی فعال می‌شود؛ هنوز هیچ‌کدام تأیید نکرده‌اند');
  }

  const amount = Math.max(0, Math.round(Number(enrollment.fee) || 0));
  if (!amount) throw new HttpError(400, 'برای این کلاس شهریه‌ای ثبت نشده است؛ پرداختی لازم نیست');

  const config = paymentConfig(env);
  const origin = new URL(request.url).origin;
  const ins = await db
    .prepare(
      `INSERT INTO payments (gym_id, athlete_id, enrollment_id, class_id, amount, status, provider, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
    )
    .bind(enrollment.gym_id, user.id, enrollment.id, enrollment.class_id, amount, config.provider, nowIso())
    .run();
  const paymentId = ins.meta.last_row_id;

  const open = await db
    .prepare("SELECT id, gateway_url FROM payments WHERE enrollment_id = ? AND status = 'pending' AND id <> ?")
    .bind(enrollment.id, paymentId)
    .first();
  if (open && open.gateway_url) {
    // تراکنش باز قبلی همان رزرو دوباره استفاده می‌شود تا چند تراکنش هم‌زمان باز نماند
    await db.prepare('DELETE FROM payments WHERE id = ?').bind(paymentId).run();
    return json({ ok: true, paymentId: open.id, amount, redirectUrl: open.gateway_url, provider: config.provider, testMode: config.testMode });
  }

  let started;
  try {
    started = await startGatewayPayment({
      config,
      amountToman: amount,
      description: `شهریهٔ کلاس «${enrollment.class_name}» — جیم‌ست`,
      callbackUrl: `${origin}/api/payments/callback?p=${paymentId}`,
      mobile: user.phone,
      origin,
    });
  } catch (err) {
    await db.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").bind(paymentId).run();
    throw new HttpError(503, err.message || 'اتصال به درگاه بانکی برقرار نشد');
  }

  await db
    .prepare('UPDATE payments SET authority = ?, gateway_url = ? WHERE id = ?')
    .bind(started.authority, started.gatewayUrl, paymentId)
    .run();

  return json({
    ok: true,
    paymentId,
    amount,
    redirectUrl: started.gatewayUrl,
    provider: config.provider,
    testMode: config.testMode,
  });
}

// ثبت پرداخت موفق: تراکنش بسته می‌شود، شهریه پرداخت و ثبت‌نام کامل می‌شود
async function completePayment(db, payment, refId) {
  const now = nowIso();
  const upd = await db
    .prepare("UPDATE payments SET status = 'paid', ref_id = ?, paid_at = ? WHERE id = ? AND status = 'pending'")
    .bind(String(refId || ''), now, payment.id)
    .run();
  if (!upd.meta.changes) return false;

  await db
    .prepare(
      "UPDATE enrollments SET payment_status = 'paid', paid_at = ?, manager_approved = 1, coach_approved = 1 WHERE id = ?",
    )
    .bind(now, payment.enrollment_id)
    .run();
  await db
    .prepare("UPDATE payment_receipts SET status = 'approved', reviewed_at = ? WHERE enrollment_id = ? AND status = 'pending'")
    .bind(now, payment.enrollment_id)
    .run();

  const cls = await db.prepare('SELECT name, coach_id FROM classes WHERE id = ?').bind(payment.class_id).first();
  const classLabel = cls?.name || 'کلاس';
  await notifyUsers(db, [payment.athlete_id], {
    kind: 'payment',
    title: 'پرداخت شهریه تأیید شد',
    body: `شهریهٔ کلاس «${classLabel}» پرداخت شد و ثبت‌نام شما تکمیل است.`,
  });
  if (cls) {
    await notifyUsers(db, [cls.coach_id, ...(await gymManagerIds(db, payment.gym_id))], {
      kind: 'payment',
      title: 'شهریه پرداخت شد',
      body: `شهریهٔ کلاس «${classLabel}» پرداخت شد و ثبت‌نام ورزشکار تکمیل شد.`,
    });
  }
  return true;
}

function payResultRedirect(origin, paymentId, status) {
  return Response.redirect(`${origin}/?pay=${Number(paymentId)}&status=${status}`, 303);
}

// صفحهٔ درگاه آزمایشی: پرداخت بدون کسر وجه، برای تست و دمو
async function sandboxGatewayPage(request, db, authority) {
  const payment = await paymentRowByAuthority(db, authority);
  if (!payment || payment.status !== 'pending') {
    return htmlPage(
      `<div class="bank"><b>درگاه پرداخت آزمایشی</b><span class="badge warn">بسته‌شده</span></div>
       <h1>این لینک پرداخت معتبر نیست</h1>
       <p class="hint">ممکن است تراکنش قبلاً پرداخت شده یا منقضی شده باشد. از پنل ورزشکار دوباره تلاش کنید.</p>`,
      404,
    );
  }
  const origin = new URL(request.url).origin;
  const cls = await db.prepare('SELECT name FROM classes WHERE id = ?').bind(payment.class_id).first();
  const athlete = await db.prepare('SELECT name FROM users WHERE id = ?').bind(payment.athlete_id).first();
  return htmlPage(`
    <div class="bank"><b>درگاه پرداخت جیم‌ست</b><span class="badge">حالت آزمایشی</span></div>
    <h1>پرداخت شهریهٔ کلاس</h1>
    <div class="row"><span>کلاس</span><b>${escHtml(cls?.name || '—')}</b></div>
    <div class="row"><span>ورزشکار</span><b>${escHtml(athlete?.name || '—')}</b></div>
    <div class="row"><span>شمارهٔ تراکنش</span><b>${escHtml(payment.id)}</b></div>
    <div class="amount">${moneyLabel(payment.amount)}</div>
    <p class="hint">این صفحه درگاه آزمایشی است و هیچ مبلغی از حساب شما کسر نمی‌شود.
    با تأیید، تراکنش موفق ثبت و ثبت‌نام کلاس تکمیل می‌شود — برای تست کامل و دمو.</p>
    <form method="post" action="${origin}/api/payments/gateway/${escHtml(authority)}/pay">
      <button class="pay" type="submit">پرداخت آزمایشی (بدون کسر وجه)</button>
    </form>
    <form method="post" action="${origin}/api/payments/gateway/${escHtml(authority)}/cancel">
      <button class="cancel" type="submit">انصراف از پرداخت</button>
    </form>`);
}

// پرداخت آزمایشی: موفق
async function sandboxGatewayPay(request, db, authority, env) {
  const payment = await paymentRowByAuthority(db, authority);
  const origin = new URL(request.url).origin;
  if (!payment || payment.status !== 'pending') return payResultRedirect(origin, payment?.id || 0, 'failed');
  const config = paymentConfig(env);
  const verified = await verifyGatewayPayment({ config, authority: payment.authority, amountToman: payment.amount });
  if (!verified.ok) {
    await db.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").bind(payment.id).run();
    return payResultRedirect(origin, payment.id, 'failed');
  }
  await completePayment(db, payment, verified.refId);
  return payResultRedirect(origin, payment.id, 'paid');
}

async function sandboxGatewayCancel(request, db, authority) {
  const payment = await paymentRowByAuthority(db, authority);
  const origin = new URL(request.url).origin;
  if (payment && payment.status === 'pending') {
    await db.prepare("UPDATE payments SET status = 'cancelled' WHERE id = ?").bind(payment.id).run();
  }
  return payResultRedirect(origin, payment?.id || 0, 'cancelled');
}

// بازگشت از درگاه بانکی واقعی (زرین‌پال): ?p=<paymentId>&Authority=..&Status=OK
async function paymentCallback(request, db, url, env) {
  const origin = new URL(request.url).origin;
  const paymentId = Number(url.searchParams.get('p') || 0);
  const payment = paymentId ? await paymentRowById(db, paymentId) : null;
  if (!payment) return payResultRedirect(origin, paymentId, 'failed');
  if (payment.status === 'paid') return payResultRedirect(origin, payment.id, 'paid');

  const status = String(url.searchParams.get('Status') || '').toUpperCase();
  const authority = String(url.searchParams.get('Authority') || payment.authority);
  if (status && status !== 'OK') {
    await db.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").bind(payment.id).run();
    return payResultRedirect(origin, payment.id, 'failed');
  }
  if (authority !== payment.authority) {
    await db.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").bind(payment.id).run();
    return payResultRedirect(origin, payment.id, 'failed');
  }

  const config = paymentConfig(env);
  const verified = await verifyGatewayPayment({ config, authority, amountToman: payment.amount });
  if (!verified.ok) {
    await db.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").bind(payment.id).run();
    return payResultRedirect(origin, payment.id, 'failed');
  }
  await completePayment(db, payment, verified.refId);
  return payResultRedirect(origin, payment.id, 'paid');
}

// بارگذاری تصویر رسید واریز (کارت‌به‌کارت/فیش) به جای پرداخت آنلاین
const RECEIPT_MAX_BYTES = 600 * 1024;

async function uploadPaymentReceipt(request, db) {
  const user = await requireUser(request, db, 'athlete');
  const body = await readBody(request);
  const enrollmentId = Number(body.enrollmentId);
  if (!Number.isInteger(enrollmentId) || enrollmentId <= 0) throw new HttpError(400, 'رزرو کلاس را انتخاب کنید');

  const enrollment = await enrollmentForPayment(db, user, enrollmentId);
  if (enrollment.payment_status === 'paid') throw new HttpError(409, 'شهریهٔ این کلاس قبلاً پرداخت شده است');
  // بارگذاری رسید هم فقط بعد از تأیید مدیر یا مربی ممکن است
  if (Number(enrollment.coach_approved) !== 1 && Number(enrollment.manager_approved) !== 1) {
    throw new HttpError(409, 'پرداخت شهریه بعد از تأیید مدیر یا مربی فعال می‌شود؛ هنوز هیچ‌کدام تأیید نکرده‌اند');
  }
  const amount = Math.max(0, Math.round(Number(enrollment.fee) || 0));
  if (!amount) throw new HttpError(400, 'برای این کلاس شهریه‌ای ثبت نشده است؛ پرداختی لازم نیست');

  const image = String(body.image ?? '');
  const match = image.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new HttpError(400, 'تصویر رسید باید از نوع JPG، PNG یا WebP باشد');
  const bytes = Math.floor((match[2].length * 3) / 4);
  if (bytes > RECEIPT_MAX_BYTES) throw new HttpError(413, 'حجم تصویر رسید باید کمتر از ۶۰۰ کیلوبایت باشد');
  const mime = match[1] === 'jpg' ? 'jpeg' : match[1];

  const note = String(body.note ?? '').trim().slice(0, 300);
  const ins = await db
    .prepare(
      `INSERT INTO payment_receipts (gym_id, athlete_id, enrollment_id, class_id, mime, data, status, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    )
    .bind(enrollment.gym_id, user.id, enrollment.id, enrollment.class_id, mime, match[2], note, nowIso())
    .run();
  const receiptId = ins.meta.last_row_id;

  // رسید تازه جای رسید در انتظار قبلی همین رزرو را می‌گیرد
  await db
    .prepare("UPDATE payment_receipts SET status = 'replaced', reviewed_at = ? WHERE enrollment_id = ? AND id <> ? AND status = 'pending'")
    .bind(nowIso(), enrollment.id, receiptId)
    .run();
  await db
    .prepare("UPDATE enrollments SET payment_status = 'receipt' WHERE id = ? AND payment_status <> 'paid'")
    .bind(enrollment.id)
    .run();

  await notifyUsers(db, [enrollment.coach_id, ...(await gymManagerIds(db, enrollment.gym_id))], {
    kind: 'payment',
    title: 'رسید واریز شهریه',
    body: `${user.name} برای کلاس «${enrollment.class_name}» تصویر رسید واریز فرستاد و منتظر تأیید است.`,
  });

  return json({ ok: true, receiptId, enrollmentId: enrollment.id, amount, status: 'receipt' });
}

// نمایش تصویر رسید برای صاحب رزرو، مربی همان کلاس یا مدیر همان باشگاه
async function paymentReceiptImage(request, db, receiptId) {
  const user = await requireUser(request, db);
  const row = await db
    .prepare(
      `SELECT r.id, r.athlete_id, r.gym_id, r.mime, r.data, c.coach_id
       FROM payment_receipts r JOIN classes c ON c.id = r.class_id
       WHERE r.id = ?`,
    )
    .bind(Number(receiptId))
    .first();
  if (!row) throw new HttpError(404, 'رسید پیدا نشد');
  const allowed =
    (user.role === 'athlete' && row.athlete_id === user.id) ||
    (user.role === 'coach' && row.coach_id === user.id) ||
    (user.role === 'manager' && row.gym_id === user.gym_id);
  if (!allowed) throw new HttpError(403, 'به این رسید دسترسی ندارید');

  const binary = atob(row.data || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Response(bytes, {
    status: 200,
    headers: {
      'content-type': `image/${row.mime === 'jpeg' ? 'jpeg' : row.mime}`,
      'cache-control': 'private, no-store',
      'content-disposition': `inline; filename="receipt-${row.id}.${row.mime === 'jpeg' ? 'jpg' : row.mime}"`,
    },
  });
}

async function createAthleteRequest(request, db) {
  const user = await requireUser(request, db, 'athlete');
  const body = await readBody(request);
  if (body.type === 'swap') return await createSwapRequest(db, user, body);
  const type = body.type === 'transfer' ? 'transfer' : body.type === 'cancel' ? 'cancel' : null;
  if (!type) throw new HttpError(400, 'نوع درخواست نامعتبر است');

  const myClasses = await athleteClasses(db, user.id);
  if (!myClasses.length) throw new HttpError(400, 'شما در هیچ کلاسی ثبت‌نام نیستید');
  // کلاس مبدأ: کلاس انتخابی ورزشکار یا اولین کلاس او
  const current = myClasses.find((c) => String(c.id) === String(body.classId ?? '')) || myClasses[0];

  const pending = await db
    .prepare(`SELECT id FROM requests WHERE athlete_id = ? AND from_class_id = ? AND status = 'pending' LIMIT 1`)
    .bind(user.id, current.id)
    .first();
  if (pending) throw new HttpError(409, `یک درخواست در انتظار برای کلاس «${current.name}» دارید؛ تا بررسی آن صبر کنید`);

  const note = String(body.note ?? '').trim().slice(0, 400);
  let toClassId = null;
  let fromSession = '';
  let toSession = '';

  if (type === 'transfer') {
    const toId = Number(body.toClassId);
    if (!Number.isInteger(toId)) throw new HttpError(400, 'کلاس مقصد را انتخاب کنید');
    const target = await db.prepare('SELECT * FROM classes WHERE id = ?').bind(toId).first();
    if (!target) throw new HttpError(404, 'کلاس مقصد پیدا نشد');
    if (target.gym_id !== user.gym_id) throw new HttpError(403, 'این کلاس متعلق به باشگاه شما نیست');
    if (target.coach_id !== current.coach_id) {
      throw new HttpError(403, 'جابجایی فقط به کلاس‌های مربی فعلی خودتان مجاز است');
    }
    if (myClasses.some((c) => c.id === target.id)) throw new HttpError(400, 'شما در همین کلاس ثبت‌نام هستید');

    fromSession = String(body.fromSession ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromSession) || !(current.sessionDates || []).includes(fromSession)) {
      throw new HttpError(400, 'جلسهٔ انتخابی از کلاس فعلی در فهرست جلسات آینده نیست');
    }

    await attachSchedules(db, [target]);
    toSession = String(body.toSession ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(toSession) || !(target.sessionDates || []).includes(toSession)) {
      throw new HttpError(400, 'جلسهٔ انتخابی در کلاس مقصد در فهرست جلسات آینده نیست');
    }

    const used = await sessionLock(db, user.id, current.id, fromSession);
    if (used) throw new HttpError(409, 'این جلسه قبلاً برای جابجایی یا تبادل ثبت شده است');

    toClassId = target.id;
  }

  const r = await db
    .prepare(
      `INSERT INTO requests
         (gym_id, athlete_id, from_class_id, to_class_id, type, status, note, athlete_note, from_session, to_session, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', '', ?, ?, ?, ?)`,
    )
    .bind(user.gym_id, user.id, current.id, toClassId, type, note, fromSession, toSession, nowIso())
    .run();

  const summary =
    type === 'transfer'
      ? `درخواست جابجایی جلسهٔ ${faDateLabel(fromSession)} از کلاس «${current.name}»`
      : `درخواست لغو ثبت‌نام در کلاس «${current.name}»`;
  await notifyUsers(db, [current.coach_id, ...(await gymManagerIds(db, user.gym_id))], {
    kind: 'request',
    title: `درخواست جدید از ${user.name}`,
    body: summary,
  });

  return json({ ok: true, id: r.meta.last_row_id });
}

/* ------------------------------------------------------------------ */
/* تبادل جلسه: تابلوی تبادل، ساخت، پذیرش طرف مقابل، لغو و گفت‌وگو       */
/* ------------------------------------------------------------------ */

// جلسه‌های کلاس‌های مقصد که در یک درخواست تبادل فعال رزرو شده‌اند: کلید «classId|date»
async function lockedTargetSessions(db) {
  return lockedTargetFrom(await activeRequestRows(db));
}

function lockedTargetFrom(rows) {
  const set = new Set();
  for (const row of rows || []) {
    if (row.type !== 'swap' || !row.to_class_id) continue;
    for (const pair of requestPairs(row)) {
      if (pair.to) set.add(`${row.to_class_id}|${pair.to}`);
    }
  }
  return set;
}

// درخواست‌های باز کلاس‌های یک مربی + این که بیننده می‌تواند کدام را قبول کند
async function openSwapRequests(db, viewer, coachId, gymId) {
  // دو کوئری مستقل با هم می‌روند
  const [rows, mine] = await inWaves([
    () =>
      db
        .prepare(
          `${REQUESTS_SELECT}
           WHERE r.type = 'swap' AND r.gym_id = ? AND fc.coach_id = ?
             AND r.status IN ('peer_pending', 'coach_pending')
           ORDER BY r.created_at DESC`,
        )
        .bind(gymId, coachId)
        .all(),
    () =>
      db
        .prepare(
          `SELECT class_id FROM enrollments
           WHERE athlete_id = ? AND (manager_approved = 1 OR coach_approved = 1)`,
        )
        .bind(viewer.id)
        .all(),
  ]);
  const list = (rows.results || []).map((r) => ({
    ...r,
    isMine: Number(r.athlete_id) === Number(viewer.id),
  }));
  if (!list.length) return list;

  const enrolled = new Set();
  for (const row of mine.results || []) enrolled.add(Number(row.class_id));

  for (const r of list) {
    r.openToClass = !r.peer_athlete_id && r.status === 'peer_pending';
    r.canAccept = r.openToClass && !r.isMine && enrolled.has(Number(r.to_class_id || 0));
  }
  return list;
}

async function athleteSwapBoard(request, db, url) {
  const user = await requireUser(request, db, 'athlete');
  // سیاست باشگاه، کلاس‌های ورزشکار و ردیف درخواست‌های فعال با هم خوانده می‌شوند؛
  // قفل جلسات هم از همان ردیف‌ها حساب می‌شود تا دوباره خوانده نشوند
  const [policy, myClasses, activeRows] = await inWaves([
    () => swapPolicyOf(db, user.gym_id),
    () => athleteClasses(db, user.id),
    () => activeRequestRows(db),
  ]);
  const myLocks = lockedSessionsFrom(activeRows, user.id);

  const sources = myClasses.map((c) => ({
    id: c.id,
    name: c.name,
    sport: c.sport,
    coach_id: c.coach_id,
    coach_name: c.coach_name,
    schedule: scheduleLabel(c),
    sessions: c.sessions,
    remainingSessions: c.remainingSessions,
    sessionDates: c.sessionDates || [],
    freeDates: freeDatesOf(c, myLocks),
  }));

  const wanted = url.searchParams.get('classId');
  const source = sources.find((s) => String(s.id) === String(wanted ?? '')) || sources[0] || null;

  // کلاس‌های مقصد: کلاس‌های همان مربی و همان رشته که ورزشکار در آن‌ها ثبت‌نام نیست.
  // درخواست برای «کلاس مقصد» ساخته می‌شود نه برای یک نفر؛ همهٔ ورزشکاران آن کلاس
  // درخواست را می‌بینند و هر کس مایل بود قبول می‌کند (اولین قبول برنده است).
  let targets = [];
  if (source) {
    const rows = await db
      .prepare(
        `${CLASSES_SELECT}
         WHERE c.gym_id = ? AND c.coach_id = ? AND c.sport = ? AND c.id <> ?
           AND c.id NOT IN (
             SELECT e.class_id FROM enrollments e
             WHERE e.athlete_id = ? AND (e.manager_approved = 1 OR e.coach_approved = 1)
           )
         ORDER BY c.weekday, c.time`,
      )
      .bind(user.gym_id, source.coach_id, source.sport, source.id, user.id)
      .all();
    const lockedTo = lockedTargetFrom(activeRows);
    targets = (await attachSchedules(db, rows.results || [])).map((c) => ({
      id: c.id,
      name: c.name,
      sport: c.sport,
      coach_id: c.coach_id,
      coach_name: c.coach_name,
      schedule: scheduleLabel(c),
      enrolled: Number(c.enrolled || 0),
      capacity: c.capacity,
      classmates: Number(c.enrolled || 0),
      sessionDates: c.sessionDates || [],
      freeDates: (c.sessionDates || []).filter((dt) => !lockedTo.has(`${c.id}|${dt}`)),
    }));
  }

  const openRequests = source ? await openSwapRequests(db, user, source.coach_id, user.gym_id) : [];

  return json({
    policy,
    policyLabel: SWAP_POLICIES[policy],
    sources,
    source,
    targets,
    openRequests,
  });
}

async function createSwapRequest(db, user, body) {
  const policy = await swapPolicyOf(db, user.gym_id);
  if (policy === 'off') throw new HttpError(403, 'تبادل جلسه در این باشگاه غیرفعال است');

  const myClasses = await athleteClasses(db, user.id);
  const wanted = body.classId;
  const current = wanted ? myClasses.find((c) => String(c.id) === String(wanted)) : myClasses[0];
  if (!current) throw new HttpError(404, 'کلاس مبدأ پیدا نشد');

  const toId = Number(body.toClassId);
  if (!Number.isInteger(toId) || toId <= 0) throw new HttpError(400, 'کلاس مقصد را انتخاب کنید');

  const target = await db.prepare('SELECT * FROM classes WHERE id = ?').bind(toId).first();
  if (!target) throw new HttpError(404, 'کلاس مقصد پیدا نشد');
  if (target.gym_id !== user.gym_id) throw new HttpError(403, 'این کلاس متعلق به باشگاه شما نیست');
  if (target.coach_id !== current.coach_id) throw new HttpError(400, 'تبادل فقط بین کلاس‌های یک مربی مجاز است');
  if (target.sport !== current.sport) throw new HttpError(400, 'تبادل فقط بین کلاس‌های هم‌رشته مجاز است');
  if (Number(target.id) === Number(current.id)) throw new HttpError(400, 'کلاس مقصد باید غیر از کلاس مبدأ باشد');
  if (myClasses.some((c) => Number(c.id) === Number(target.id))) {
    throw new HttpError(400, 'شما در کلاس مقصد ثبت‌نام هستید');
  }

  await attachSchedules(db, [target]);

  // تاریخ‌های جلسه فقط از محاسبهٔ سرور پذیرفته می‌شوند
  const myLocks = await lockedSessionsOf(db, user.id);
  const freeFrom = freeDatesOf(current, myLocks);
  const lockedTo = await lockedTargetSessions(db);
  const freeTo = (target.sessionDates || []).filter((dt) => !lockedTo.has(`${target.id}|${dt}`));

  let pairs = [];

  // «تبادل همهٔ جلسات باقی‌مانده»: هر دو کلاس باید هم‌تعداد جلسهٔ آزاد داشته باشند
  if (body.all === true) {
    if (!freeFrom.length) throw new HttpError(400, 'جلسهٔ باقی‌مانده‌ای برای تبادل نیست');
    if (freeFrom.length !== freeTo.length) {
      throw new HttpError(
        400,
        'برای تبادل همهٔ جلسات، تعداد جلسات باقی‌ماندهٔ دو کلاس باید برابر باشد',
      );
    }
    pairs = freeFrom.map((dt, i) => ({ from: dt, to: freeTo[i] }));
  } else {
    const fromList = dateList(body.fromSessions, body.fromSession);
    const toList = dateList(body.toSessions, body.toSession);

    if (!fromList.length) throw new HttpError(400, 'جلسهٔ انتخابی از کلاس شما در فهرست جلسات آینده نیست');
    if (!toList.length) throw new HttpError(400, 'جلسهٔ انتخابی در کلاس مقصد در فهرست جلسات آینده نیست');
    for (const dt of fromList) {
      if (!(current.sessionDates || []).includes(dt)) {
        throw new HttpError(400, 'جلسهٔ انتخابی از کلاس شما در فهرست جلسات آینده نیست');
      }
      if (myLocks.has(`${current.id}|${dt}`)) {
        throw new HttpError(409, 'این جلسه قبلاً برای جابجایی یا تبادل ثبت شده است');
      }
    }
    for (const dt of toList) {
      if (!(target.sessionDates || []).includes(dt)) {
        throw new HttpError(400, 'جلسهٔ انتخابی در کلاس مقصد در فهرست جلسات آینده نیست');
      }
      if (lockedTo.has(`${target.id}|${dt}`)) {
        throw new HttpError(409, 'این جلسه از کلاس مقصد قبلاً در یک درخواست تبادل ثبت شده است');
      }
    }
    if (fromList.length !== toList.length) {
      throw new HttpError(400, 'تعداد جلسه‌های دو طرف باید برابر باشد');
    }

    const explicit = Array.isArray(body.pairs) ? body.pairs : [];
    if (explicit.length) {
      // جفت‌بندی دستی کاربر همان‌طور که انتخاب شده ذخیره می‌شود؛ هر جلسه فقط یک بار
      const picked = explicit.map((p) => ({
        from: String((p && p.from) || ''),
        to: String((p && p.to) || ''),
      }));
      const seenFrom = new Set();
      const seenTo = new Set();
      for (const p of picked) {
        if (!fromList.includes(p.from) || !toList.includes(p.to)) {
          throw new HttpError(400, 'جفت‌های جلسه با جلسه‌های انتخابی هم‌خوانی ندارد');
        }
        if (seenFrom.has(p.from) || seenTo.has(p.to)) {
          throw new HttpError(400, 'هر جلسه فقط یک بار می‌تواند در جفت‌ها بیاید');
        }
        seenFrom.add(p.from);
        seenTo.add(p.to);
      }
      if (picked.length !== fromList.length) {
        throw new HttpError(400, 'تعداد جفت‌ها با جلسه‌های دو طرف برابر نیست');
      }
      pairs = picked;
    } else {
      // جفت‌شدن به ترتیب تاریخ تا هر جلسهٔ داده‌شده یک جلسهٔ گرفته‌شده داشته باشد
      const fromSorted = [...fromList].sort();
      const toSorted = [...toList].sort();
      pairs = fromSorted.map((dt, i) => ({ from: dt, to: toSorted[i] }));
    }
  }

  // تداخل ساعت در همان روز هفته با کلاس‌های دیگر ورزشکار
  const clashMine = myClasses.find((m) => Number(m.id) !== Number(current.id) && schedulesOverlap(target, m));
  if (clashMine) {
    throw new HttpError(409, `ساعت کلاس مقصد با کلاس «${clashMine.name}» (${scheduleLabel(clashMine)}) تداخل دارد`);
  }

  const note = String(body.note ?? '').trim().slice(0, 400);
  const r = await db
    .prepare(
      `INSERT INTO requests
         (gym_id, athlete_id, peer_athlete_id, from_class_id, to_class_id, type, status,
          note, athlete_note, from_session, to_session, pairs, created_at)
       VALUES (?, ?, NULL, ?, ?, 'swap', 'peer_pending', '', ?, ?, ?, ?, ?)`,
    )
    .bind(
      user.gym_id,
      user.id,
      current.id,
      target.id,
      note,
      pairs[0].from,
      pairs[0].to,
      JSON.stringify(pairs),
      nowIso(),
    )
    .run();
  const id = r.meta.last_row_id;
  // توضیح اولیه هم اولین پیام گفت‌وگوی همین درخواست است
  if (note) await addRequestMessage(db, id, user.id, note);

  // همهٔ ورزشکاران کلاس مقصد درخواست را می‌بینند؛ مربی و مدیر هم باخبر می‌شوند
  const peers = await db
    .prepare(
      `SELECT e.athlete_id AS id FROM enrollments e
       WHERE e.class_id = ? AND e.athlete_id <> ?
         AND (e.manager_approved = 1 OR e.coach_approved = 1)`,
    )
    .bind(target.id, user.id)
    .all();
  const notice =
    pairs.length === 1
      ? `${user.name} می‌خواهد جلسهٔ ${faDateLabel(pairs[0].from)} از «${current.name}» را با جلسهٔ ${faDateLabel(pairs[0].to)} از «${target.name}» عوض کند.`
      : `${user.name} می‌خواهد ${faDigits(pairs.length)} جلسه از «${current.name}» را با ${faDigits(pairs.length)} جلسه از «${target.name}» عوض کند (${pairs
          .map((p) => faDateLabel(p.to))
          .join('، ')}).`;
  await notifyUsers(
    db,
    [...(peers.results || []).map((p) => p.id), current.coach_id, ...(await gymManagerIds(db, user.gym_id))],
    { kind: 'swap', title: 'درخواست تبادل جلسه', body: notice },
  );

  return json({ ok: true, id, status: 'peer_pending', link: swapLink(id), pairs, sessions: pairs.length });
}

// یکی از ورزشکاران کلاس مقصد درخواست را قبول می‌کند و جلسهٔ خودش را انتخاب می‌کند
async function acceptSwapAsPeer(request, db, requestId) {
  const user = await requireUser(request, db, 'athlete');
  const body = await readBody(request);
  if (body.action !== 'accept') throw new HttpError(400, 'عملیات نامعتبر است');
  const note = String(body.note ?? '').trim().slice(0, 400);

  const r = await requestFor(db, requestId);
  if (!r) throw new HttpError(404, 'درخواست پیدا نشد');
  if (r.type !== 'swap') throw new HttpError(400, 'این درخواست تبادل جلسه نیست');
  if (Number(r.athlete_id) === Number(user.id)) throw new HttpError(403, 'صاحب درخواست نمی‌تواند آن را قبول کند');
  if (r.peer_athlete_id && Number(r.peer_athlete_id) !== Number(user.id)) {
    throw new HttpError(409, 'این درخواست همین حالا توسط ورزشکار دیگری پذیرفته شده است');
  }
  if (r.status !== 'peer_pending') throw new HttpError(409, 'این درخواست قبلاً بررسی شده یا منقضی شده است');
  if (!r.to_class_id) throw new HttpError(400, 'کلاس مقصد این درخواست مشخص نیست');

  const enrolled = await db
    .prepare(
      `SELECT 1 AS ok FROM enrollments
       WHERE class_id = ? AND athlete_id = ? AND (manager_approved = 1 OR coach_approved = 1)`,
    )
    .bind(r.to_class_id, user.id)
    .first();
  if (!enrolled) throw new HttpError(403, 'فقط ورزشکاران کلاس مقصد می‌توانند این درخواست را قبول کنند');

  const pairs = requestPairs(r).filter((p) => p.from && p.to);
  if (!pairs.length) throw new HttpError(400, 'جلسهٔ کلاس مقصد در این درخواست مشخص نیست');

  const today = todayDate();
  if (pairs.some((p) => p.from < today || p.to < today)) {
    await db
      .prepare(
        `UPDATE requests SET status = 'expired', closed_reason = 'expired', peer_decided_at = ?
         WHERE id = ? AND status = 'peer_pending'`,
      )
      .bind(nowIso(), requestId)
      .run();
    throw new HttpError(409, 'جلسهٔ این تبادل گذشته است؛ درخواست منقضی شد');
  }

  const targetRow = await db.prepare('SELECT * FROM classes WHERE id = ?').bind(r.to_class_id).first();
  if (!targetRow) throw new HttpError(404, 'کلاس مقصد پیدا نشد');
  await attachSchedules(db, [targetRow]);

  // جلسه‌های مشخص‌شده در درخواست؛ قبول‌کننده همان جلسه‌ها را از کلاس خودش می‌دهد
  for (const pair of pairs) {
    if (!(targetRow.sessionDates || []).includes(pair.to)) {
      throw new HttpError(400, 'جلسهٔ کلاس مقصد در این درخواست مشخص نیست');
    }
    if (await sessionLock(db, user.id, r.to_class_id, pair.to)) {
      throw new HttpError(409, 'این جلسهٔ شما قبلاً در یک جابجایی یا تبادل ثبت شده است');
    }
  }

  const fromClass = await db.prepare('SELECT * FROM classes WHERE id = ?').bind(r.from_class_id).first();
  if (!fromClass) throw new HttpError(404, 'کلاس مبدأ پیدا نشد');
  await attachSchedules(db, [fromClass]);
  const myClasses = await athleteClasses(db, user.id);
  const clash = myClasses.find((m) => Number(m.id) !== Number(r.to_class_id) && schedulesOverlap(fromClass, m));
  if (clash) {
    throw new HttpError(409, `ساعت کلاس «${fromClass.name}» با کلاس «${clash.name}» (${scheduleLabel(clash)}) تداخل دارد`);
  }

  const policy = await swapPolicyOf(db, r.gym_id);
  const next = policy === 'auto' ? 'approved' : 'coach_pending';
  const decidedAt = nowIso();
  // «اولین قبول برنده»: شرط وضعیت و خالی بودن طرف مقابل در همان UPDATE
  const upd = await db
    .prepare(
      `UPDATE requests SET peer_athlete_id = ?, status = ?, peer_note = ?,
              peer_decided_at = ?, decided_at = ?
       WHERE id = ? AND status = 'peer_pending'
         AND (peer_athlete_id IS NULL OR peer_athlete_id = ?)`,
    )
    .bind(user.id, next, note, decidedAt, next === 'approved' ? decidedAt : null, requestId, user.id)
    .run();
  if (!upd.meta.changes) {
    throw new HttpError(409, 'این درخواست همین حالا توسط ورزشکار دیگری پذیرفته یا لغو شده است');
  }
  if (note) await addRequestMessage(db, requestId, user.id, note, decidedAt);

  const countText = pairs.length === 1 ? 'پیشنهاد تبادل' : `پیشنهاد تبادل ${faDigits(pairs.length)} جلسه‌ای`;
  await notifyUsers(db, [r.athlete_id, r.from_coach].filter(Boolean), {
    kind: 'swap',
    title: next === 'approved' ? 'تبادل جلسه نهایی شد' : 'درخواست تبادل شما پذیرفته شد',
    body:
      next === 'approved'
        ? `${user.name} از کلاس «${targetRow.name}» ${countText} را پذیرفت و تبادل نهایی شد.`
        : `${user.name} از کلاس «${targetRow.name}» ${countText} را پذیرفت؛ منتظر تأیید مربی است.`,
  });

  return json({
    ok: true,
    status: next,
    policy,
    toSession: pairs[0].to,
    toSessions: pairs.map((p) => p.to),
    sessions: pairs.length,
  });
}

async function cancelAthleteRequest(request, db, requestId) {
  const user = await requireUser(request, db, 'athlete');
  const r = await requestFor(db, requestId);
  if (!r) throw new HttpError(404, 'درخواست پیدا نشد');
  if (r.athlete_id !== user.id) throw new HttpError(403, 'فقط صاحب درخواست می‌تواند آن را لغو کند');
  if (!['pending', 'peer_pending', 'coach_pending'].includes(r.status)) {
    throw new HttpError(409, 'این درخواست در وضعیتی نیست که قابل لغو باشد');
  }

  const upd = await db
    .prepare(
      `UPDATE requests SET status = 'cancelled', closed_reason = 'athlete_cancelled', decided_at = ?
       WHERE id = ? AND status IN ('pending', 'peer_pending', 'coach_pending')`,
    )
    .bind(nowIso(), requestId)
    .run();
  if (!upd.meta.changes) throw new HttpError(409, 'این درخواست در وضعیتی نیست که قابل لغو باشد');

  await notifyUsers(db, [r.peer_athlete_id, r.from_coach].filter(Boolean), {
    kind: 'request',
    title: 'درخواست لغو شد',
    body: `${user.name} درخواست خود را لغو کرد.`,
  });
  return json({ ok: true, status: 'cancelled' });
}

async function requestMessages(request, db, requestId) {
  const user = await requireUser(request, db);
  const r = await requestFor(db, requestId);
  if (!r || !canAccessRequest(user, r)) throw new HttpError(403, 'به گفت‌وگوی این درخواست دسترسی ندارید');
  const rows = await db
    .prepare(
      `SELECT m.id, m.body, m.created_at, m.sender_id, u.name AS sender_name, u.role AS sender_role
       FROM request_messages m JOIN users u ON u.id = m.sender_id
       WHERE m.request_id = ? ORDER BY m.id`,
    )
    .bind(requestId)
    .all();
  return json({ messages: rows.results || [] });
}

async function postRequestMessage(request, db, requestId) {
  const user = await requireUser(request, db);
  const r = await requestFor(db, requestId);
  if (!r || !canAccessRequest(user, r)) throw new HttpError(403, 'به گفت‌وگوی این درخواست دسترسی ندارید');

  const body = await readBody(request);
  const value = String(body.body ?? '').trim();
  if (!value) throw new HttpError(400, 'متن پیام خالی است');
  if (value.length > 600) throw new HttpError(400, 'پیام بیش از حد طولانی است (حداکثر ۶۰۰ نویسه)');

  const id = await addRequestMessage(db, requestId, user.id, value);
  await notifyUsers(
    db,
    [r.athlete_id, r.peer_athlete_id, r.from_coach, r.to_coach].filter((x) => x && x !== user.id),
    { kind: 'message', title: `پیام جدید از ${user.name}`, body: value.slice(0, 120) },
  );
  return json({ ok: true, id });
}

async function getSwapPolicy(request, db) {
  const user = await requireUser(request, db, 'manager');
  const policy = await swapPolicyOf(db, user.gym_id);
  return json({
    policy,
    label: SWAP_POLICIES[policy],
    options: Object.entries(SWAP_POLICIES).map(([value, label]) => ({ value, label })),
  });
}

async function setSwapPolicy(request, db) {
  const user = await requireUser(request, db, 'manager');
  const body = await readBody(request);
  const policy = String(body.policy ?? '').trim();
  if (!SWAP_POLICIES[policy]) throw new HttpError(400, 'سیاست انتخابی معتبر نیست');
  await db.prepare('UPDATE gyms SET swap_policy = ? WHERE id = ?').bind(policy, user.gym_id).run();
  return json({ ok: true, policy, label: SWAP_POLICIES[policy] });
}

/* ------------------------------------------------------------------ */
/* router                                                              */
/* ------------------------------------------------------------------ */

export function createApp(getDb, getEnv = () => ({})) {
  return async function handle(request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });

    const path = url.pathname.slice(4) || '/';
    const method = request.method;
    const env = (typeof getEnv === 'function' ? await getEnv() : getEnv) || {};

    try {
      const db = await getDb();
      if (!db) throw new Error('binding DB متصل نشده است');
      await ensureDb(db);

      if (method === 'GET' && path === '/health') return json({ ok: true });

      if (method === 'POST' && path === '/auth/register-manager') return await registerManager(request, db);
      if (method === 'POST' && path === '/auth/register-coach') return await registerCoach(request, db);
      if (method === 'POST' && path === '/auth/register-athlete') return await registerAthlete(request, db);
      if (method === 'POST' && path === '/auth/login') return await login(request, db);
      if (method === 'POST' && path === '/auth/forgot-password') return await forgotPassword(request, db, env);
      if (method === 'POST' && path === '/auth/verify-code') return await verifyResetCode(request, db);
      if (method === 'POST' && path === '/auth/reset-password') return await resetPassword(request, db);
      if (method === 'POST' && path === '/auth/logout') return await logout(request, db);
      if (method === 'GET' && path === '/me') return await me(request, db);

      if (method === 'GET' && path === '/public/gyms') return await searchGyms(url, db);

      const coachesMatch = path.match(/^\/public\/gyms\/(\d+)\/coaches$/);
      if (method === 'GET' && coachesMatch) return await gymCoaches(db, Number(coachesMatch[1]));

      const gymSportsMatch = path.match(/^\/public\/gyms\/(\d+)\/sports$/);
      if (method === 'GET' && gymSportsMatch) return await gymSportsPublic(db, Number(gymSportsMatch[1]));

      const classesMatch = path.match(/^\/public\/coaches\/(\d+)\/classes$/);
      if (method === 'GET' && classesMatch) return await coachClasses(db, Number(classesMatch[1]));

      if (method === 'GET' && path === '/notifications') return await notificationsList(request, db);
      if (method === 'POST' && path === '/notifications/read') return await markNotificationsRead(request, db);

      if (method === 'GET' && path === '/manager/overview') return await managerOverview(request, db);
      if (method === 'GET' && path === '/manager/finance') return await managerFinance(request, db);
      if (method === 'GET' && path === '/manager/sports') return await managerSports(request, db);
      if (method === 'POST' && path === '/manager/sports') return await createGymSport(request, db);

      const mgrEnrollMatch = path.match(/^\/manager\/enrollments\/(\d+)\/approve$/);
      if (method === 'POST' && mgrEnrollMatch) {
        return await approveEnrollment(request, db, Number(mgrEnrollMatch[1]), 'manager');
      }

      const sportMatch = path.match(/^\/manager\/sports\/(\d+)$/);
      if (method === 'DELETE' && sportMatch) return await deleteGymSport(request, db, Number(sportMatch[1]));

      if (method === 'GET' && path === '/coach/overview') return await coachOverview(request, db);
      if (method === 'POST' && path === '/coach/classes') return await createClass(request, db);

      const classEditMatch = path.match(/^\/coach\/classes\/(\d+)$/);
      if (classEditMatch) {
        const classId = Number(classEditMatch[1]);
        if (method === 'PUT' || method === 'PATCH') return await updateClass(request, db, classId);
        if (method === 'DELETE') return await deleteClass(request, db, classId);
      }

      const decisionMatch = path.match(/^\/coach\/requests\/(\d+)\/decision$/);
      if (method === 'POST' && decisionMatch) return await decideRequest(request, db, Number(decisionMatch[1]));

      const coachEnrollMatch = path.match(/^\/coach\/enrollments\/(\d+)\/approve$/);
      if (method === 'POST' && coachEnrollMatch) {
        return await approveEnrollment(request, db, Number(coachEnrollMatch[1]), 'coach');
      }

      const planMatch = path.match(/^\/coach\/athletes\/(\d+)\/plans\/(training|nutrition)$/);
      if ((method === 'PUT' || method === 'PATCH') && planMatch) {
        return await saveAthletePlan(request, db, Number(planMatch[1]), planMatch[2]);
      }

      if (method === 'GET' && path === '/athlete/overview') return await athleteOverview(request, db);
      if (method === 'POST' && path === '/athlete/enroll') return await athleteEnroll(request, db);

      // پرداخت شهریه: ساخت تراکنش، صفحهٔ درگاه آزمایشی و بازگشت از درگاه
      if (method === 'POST' && path === '/payments') return await startTuitionPayment(request, db, env);
      if (method === 'POST' && path === '/payments/receipt') return await uploadPaymentReceipt(request, db);
      if (method === 'GET' && path === '/payments/callback') return await paymentCallback(request, db, url, env);

      const receiptMatch = path.match(/^\/payments\/receipts\/(\d+)$/);
      if (method === 'GET' && receiptMatch) return await paymentReceiptImage(request, db, Number(receiptMatch[1]));

      const gatewayMatch = path.match(/^\/payments\/gateway\/([A-Za-z0-9]+)(\/pay|\/cancel)?$/);
      if (gatewayMatch) {
        const token = gatewayMatch[1];
        const action = gatewayMatch[2] || '';
        if (method === 'GET' && !action) return await sandboxGatewayPage(request, db, token);
        if (method === 'POST' && action === '/pay') return await sandboxGatewayPay(request, db, token, env);
        if (method === 'POST' && action === '/cancel') return await sandboxGatewayCancel(request, db, token);
      }
      if (method === 'POST' && path === '/athlete/requests') return await createAthleteRequest(request, db);
      if (method === 'GET' && path === '/athlete/swap') return await athleteSwapBoard(request, db, url);

      const swapDecisionMatch = path.match(/^\/athlete\/swap\/(\d+)\/decision$/);
      if (method === 'POST' && swapDecisionMatch) return await acceptSwapAsPeer(request, db, Number(swapDecisionMatch[1]));

      const cancelMatch = path.match(/^\/athlete\/requests\/(\d+)\/cancel$/);
      if (method === 'POST' && cancelMatch) return await cancelAthleteRequest(request, db, Number(cancelMatch[1]));

      const messagesMatch = path.match(/^\/requests\/(\d+)\/messages$/);
      if (messagesMatch) {
        const requestId = Number(messagesMatch[1]);
        if (method === 'GET') return await requestMessages(request, db, requestId);
        if (method === 'POST') return await postRequestMessage(request, db, requestId);
      }

      if (method === 'GET' && path === '/manager/swap-policy') return await getSwapPolicy(request, db);
      if (method === 'PUT' && path === '/manager/swap-policy') return await setSwapPolicy(request, db);

      throw new HttpError(404, 'مسیر مورد نظر پیدا نشد');
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error('API error:', err);
      return json({ error: 'خطای داخلی سرور' }, 500);
    }
  };
}
