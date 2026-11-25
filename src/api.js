// منطق مشترک اپ «جیم‌ست» — روی Cloudflare Workers (D1) و روی Bun + SQLite اجرا می‌شود.
// تنها سطح دسترسی به دیتابیس که استفاده می‌شود: prepare().bind().first()/.all()/.run() و batch()

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS gyms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL UNIQUE,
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
    capacity INTEGER NOT NULL,
    sessions INTEGER NOT NULL,
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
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
    ordinal INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (class_id, weekday, time)
  )`,
  `CREATE TABLE IF NOT EXISTS enrollments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    athlete_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (class_id, athlete_id)
  )`,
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
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    decided_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS athlete_plans (
    athlete_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    coach_id INTEGER NOT NULL REFERENCES users(id),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (athlete_id, kind)
  )`,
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

let ready = null;

function ensureDb(db) {
  if (!ready) {
    ready = init(db).catch((err) => {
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
  ];
  for (const [name, ddl] of columns) {
    if (!names.has(name)) await db.prepare(`ALTER TABLE classes ADD COLUMN ${ddl}`).run();
  }
}

async function init(db) {
  for (const sql of SCHEMA) await db.prepare(sql).run();
  await migrateRequests(db);
  await migrateClasses(db);
  const row = await db.prepare('SELECT COUNT(*) AS n FROM users').first();
  if (!row || Number(row.n) === 0) await seed(db);
  await migrateTitles(db);
  await backfillSchedules(db);
}

async function seed(db) {
  const password = await hashPassword('1234');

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
    db.prepare('INSERT INTO enrollments (class_id, athlete_id) VALUES (?, ?)').bind(k1, athlete1),
    db.prepare('INSERT INTO enrollments (class_id, athlete_id) VALUES (?, ?)').bind(k3, athlete2),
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
      `SELECT u.id, u.name, u.role, u.phone, u.gym_id, g.name AS gym_name, g.code AS gym_code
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
    gym: { id: user.gym_id, name: user.gym_name, code: user.gym_code },
  };
}

function signedIn(user, db, extra = {}) {
  return startSession(db, user.id).then(async (headers) => json({ ...mePayload(user), ...extra }, 200, headers));
}

/* ------------------------------------------------------------------ */
/* queries used by the panels                                          */
/* ------------------------------------------------------------------ */

const REQUESTS_SELECT = `
  SELECT r.id, r.type, r.status, r.note, r.athlete_note, r.from_session, r.to_session,
         r.created_at, r.decided_at,
         r.athlete_id, r.from_class_id, r.to_class_id,
         a.name AS athlete_name,
         fc.name AS from_class, fc.coach_id AS coach_id,
         tc.name AS to_class,
         cu.name AS coach_name
  FROM requests r
  JOIN users a ON a.id = r.athlete_id
  JOIN classes fc ON fc.id = r.from_class_id
  JOIN users cu ON cu.id = fc.coach_id
  LEFT JOIN classes tc ON tc.id = r.to_class_id`;

const CLASSES_SELECT = `
  SELECT c.id, c.name, c.sport, c.weekday, c.time, c.capacity, c.sessions,
         c.start_date, c.end_date, c.coach_id, c.created_at,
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
      `SELECT class_id, weekday, time FROM class_schedules
       WHERE class_id IN (${ids.map(() => '?').join(', ')})
       ORDER BY class_id, ordinal`,
    )
    .bind(...ids)
    .all();
  const map = new Map();
  for (const r of rows.results || []) {
    if (!map.has(r.class_id)) map.set(r.class_id, []);
    map.get(r.class_id).push({ weekday: Number(r.weekday), time: r.time });
  }
  for (const c of classes) {
    const schedules = map.get(c.id);
    c.schedules = schedules && schedules.length ? schedules : [{ weekday: c.weekday, time: c.time }];
    c.weekday = c.schedules[0].weekday;
    c.time = c.schedules[0].time;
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
  const source = raw && raw.length ? raw : [{ weekday: body.weekday, time: body.time }];
  const list = [];
  const seen = new Set();
  for (const item of source) {
    if (list.length >= 10) throw new HttpError(400, 'برای هر کلاس حداکثر ۱۰ روز و ساعت می‌توانید انتخاب کنید');
    const weekday = intInRange(item?.weekday, 'روز هفته', 0, 6);
    const time = String(item?.time ?? '');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new HttpError(400, 'ساعت کلاس معتبر نیست');
    const key = `${weekday}|${time}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ weekday, time });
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
    : [{ weekday: klass.weekday, time: klass.time }];
}

function scheduleLabel(klass) {
  return schedulesOf(klass)
    .map((s) => `${FA_WEEKDAYS[Number(s.weekday)] || ''} ساعت ${s.time}`)
    .join('، ');
}

function minutesOf(time) {
  const [h, m] = String(time || '').split(':').map(Number);
  return (Number(h) || 0) * 60 + (Number(m) || 0);
}

// تداخل زمانی: همان روز هفته و فاصلهٔ شروع کمتر از طول یک جلسه
function schedulesOverlap(a, b) {
  for (const sa of schedulesOf(a)) {
    for (const sb of schedulesOf(b)) {
      if (Number(sa.weekday) !== Number(sb.weekday)) continue;
      const ta = minutesOf(sa.time);
      const tb = minutesOf(sb.time);
      if (ta < tb + CLASS_SLOT_MINUTES && tb < ta + CLASS_SLOT_MINUTES) return true;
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
       WHERE e.athlete_id = ?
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
  const gymPhone = toEnDigits(body.gymPhone).replace(/[^\d]/g, '');
  if (!/^\d{8,13}$/.test(gymPhone)) throw new HttpError(400, 'شماره تلفن باشگاه معتبر نیست');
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
      .prepare('INSERT INTO gyms (name, address, phone, code) VALUES (?, ?, ?, ?)')
      .bind(gymName, address, gymPhone, code)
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
      `SELECT u.*, g.name AS gym_name, g.code AS gym_code FROM users u JOIN gyms g ON g.id = u.gym_id WHERE u.phone = ?`,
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
      `SELECT u.*, g.name AS gym_name, g.code AS gym_code FROM users u JOIN gyms g ON g.id = u.gym_id WHERE u.id = ?`,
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

  const coach = await db
    .prepare('SELECT id, name, role, gym_id FROM users WHERE id = ?')
    .bind(Number(body.coachId))
    .first();
  if (!coach || coach.role !== 'coach' || coach.gym_id !== gym.id) {
    throw new HttpError(400, 'مربی انتخاب‌شده متعلق به این باشگاه نیست');
  }
  const target = await db
    .prepare('SELECT * FROM classes WHERE id = ?')
    .bind(Number(body.classId))
    .first();
  if (!target || target.coach_id !== coach.id || target.gym_id !== gym.id) {
    throw new HttpError(400, 'کلاس انتخاب‌شده متعلق به این مربی نیست');
  }

  const taken = await db.prepare('SELECT id FROM users WHERE phone = ?').bind(phone).first();
  if (taken) throw new HttpError(409, 'این شماره موبایل قبلاً ثبت‌نام شده است');

  const count = await db.prepare('SELECT COUNT(*) AS n FROM enrollments WHERE class_id = ?').bind(target.id).first();
  if (Number(count.n) >= target.capacity) throw new HttpError(409, 'ظرفیت این کلاس پر است؛ کلاس دیگری انتخاب کنید');

  const passwordHash = await hashPassword(password);
  let userId;
  try {
    const r = await db
      .prepare('INSERT INTO users (role, name, phone, password, gym_id) VALUES (?, ?, ?, ?, ?)')
      .bind('athlete', name, phone, passwordHash, gym.id)
      .run();
    userId = r.meta.last_row_id;
    const ins = await db
      .prepare(
        `INSERT INTO enrollments (class_id, athlete_id)
         SELECT ?, ?
         WHERE (SELECT COUNT(*) FROM enrollments WHERE class_id = ?) < (SELECT capacity FROM classes WHERE id = ?)`,
      )
      .bind(target.id, userId, target.id, target.id)
      .run();
    if (!ins.meta.changes) throw new HttpError(409, 'ظرفیت این کلاس پر است؛ کلاس دیگری انتخاب کنید');
  } catch (err) {
    if (userId) await db.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
    if (err instanceof HttpError) throw err;
    if (String(err.message || '').includes('UNIQUE')) throw new HttpError(409, 'این شماره موبایل قبلاً ثبت‌نام شده است');
    throw err;
  }

  const user = await db
    .prepare(
      `SELECT u.*, g.name AS gym_name, g.code AS gym_code FROM users u JOIN gyms g ON g.id = u.gym_id WHERE u.id = ?`,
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
      `SELECT u.*, g.name AS gym_name, g.code AS gym_code FROM users u JOIN gyms g ON g.id = u.gym_id WHERE u.phone = ?`,
    )
    .bind(phone)
    .first();
  if (!user) throw new HttpError(401, 'شماره موبایل یا رمز اشتباه است');
  if (!(await verifyPassword(password, user.password))) throw new HttpError(401, 'شماره موبایل یا رمز اشتباه است');

  return json(mePayload(user), 200, await startSession(db, user.id));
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

  const count = async (sql) => {
    const row = await db.prepare(sql).bind(gymId).first();
    return Number(row?.n || 0);
  };
  const counts = {
    athletes: await count(`SELECT COUNT(*) AS n FROM users WHERE role = 'athlete' AND gym_id = ?`),
    coaches: await count(`SELECT COUNT(*) AS n FROM users WHERE role = 'coach' AND gym_id = ?`),
    classes: await count('SELECT COUNT(*) AS n FROM classes WHERE gym_id = ?'),
    sports: await count('SELECT COUNT(*) AS n FROM gym_sports WHERE gym_id = ?'),
    pending: await count(`SELECT COUNT(*) AS n FROM requests WHERE gym_id = ? AND status = 'pending'`),
  };

  const weekday = tehranWeekday();
  const today = await db
    .prepare(
      `${CLASSES_SELECT}
       WHERE c.gym_id = ?
         AND EXISTS (SELECT 1 FROM class_schedules s WHERE s.class_id = c.id AND s.weekday = ?)
       ORDER BY (SELECT MIN(s.time) FROM class_schedules s WHERE s.class_id = c.id AND s.weekday = ?)`,
    )
    .bind(gymId, weekday, weekday)
    .all();

  const requests = await db
    .prepare(
      `${REQUESTS_SELECT}
       WHERE r.gym_id = ?
       ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, r.created_at DESC`,
    )
    .bind(gymId)
    .all();

  const coaches = await db
    .prepare(
      `SELECT u.id, u.name, u.phone,
              (SELECT GROUP_CONCAT(cs.sport, '، ') FROM coach_sports cs WHERE cs.user_id = u.id) AS sports,
              (SELECT COUNT(*) FROM classes c WHERE c.coach_id = u.id) AS classes,
              (SELECT COUNT(DISTINCT e.athlete_id) FROM enrollments e JOIN classes c2 ON c2.id = e.class_id WHERE c2.coach_id = u.id) AS athletes
       FROM users u WHERE u.role = 'coach' AND u.gym_id = ? ORDER BY u.name`,
    )
    .bind(gymId)
    .all();

  const athletes = await db
    .prepare(
      `SELECT u.id, u.name, u.phone,
              (SELECT c.name FROM enrollments e JOIN classes c ON c.id = e.class_id WHERE e.athlete_id = u.id ORDER BY e.id DESC LIMIT 1) AS class_name,
              (SELECT cu.name FROM enrollments e JOIN classes c ON c.id = e.class_id JOIN users cu ON cu.id = c.coach_id WHERE e.athlete_id = u.id ORDER BY e.id DESC LIMIT 1) AS coach_name
       FROM users u WHERE u.role = 'athlete' AND u.gym_id = ? ORDER BY u.name`,
    )
    .bind(gymId)
    .all();

  const allClasses = await db
    .prepare(`${CLASSES_SELECT} WHERE c.gym_id = ? ORDER BY c.weekday, c.time`)
    .bind(gymId)
    .all();

  return json({
    counts,
    today: await attachSchedules(db, today.results),
    requests: requests.results || [],
    coaches: coaches.results || [],
    athletes: athletes.results || [],
    classes: await attachSchedules(db, allClasses.results),
    todayWeekday: tehranWeekday(),
  });
}

async function coachOverview(request, db) {
  const user = await requireUser(request, db, 'coach');

  const sports = await db
    .prepare('SELECT sport FROM coach_sports WHERE user_id = ? ORDER BY sport')
    .bind(user.id)
    .all();

  const classes = await db
    .prepare(`${CLASSES_SELECT} WHERE c.coach_id = ? AND c.gym_id = ? ORDER BY c.weekday, c.time`)
    .bind(user.id, user.gym_id)
    .all();
  const classList = await attachSchedules(db, classes.results);

  const athleteRow = await db
    .prepare(
      `SELECT COUNT(DISTINCT e.athlete_id) AS n FROM enrollments e JOIN classes c ON c.id = e.class_id WHERE c.coach_id = ?`,
    )
    .bind(user.id)
    .first();

  const requests = await db
    .prepare(
      `${REQUESTS_SELECT}
       WHERE r.gym_id = ? AND fc.coach_id = ?
       ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, r.created_at DESC`,
    )
    .bind(user.gym_id, user.id)
    .all();

  // فهرست ورزشکاران کلاس‌های این مربی (برای صفحهٔ «ورزشکاران من»)
  const athletes = await db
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
                     WHERE e.athlete_id = u.id AND c.coach_id = ?)
       ORDER BY u.name`,
    )
    .bind(user.id, user.gym_id, user.id)
    .all();

  const gymSportRows = await db
    .prepare('SELECT id, name FROM gym_sports WHERE gym_id = ? ORDER BY name')
    .bind(user.gym_id)
    .all();

  return json({
    sports: (sports.results || []).map((r) => r.sport),
    gymSports: gymSportRows.results || [],
    athletesCount: Number(athleteRow?.n || 0),
    classes: classList,
    athletes: athletes.results || [],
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
  const { startDate, endDate } = parsePeriod(body);
  assertSessionsFitPeriod(startDate, endDate, schedules, sessions);

  const r = await db
    .prepare(
      `INSERT INTO classes (gym_id, coach_id, sport, name, weekday, time, capacity, sessions, start_date, end_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      user.gym_id,
      user.id,
      sport,
      name,
      schedules[0].weekday,
      schedules[0].time,
      capacity,
      sessions,
      startDate,
      endDate,
    )
    .run();
  const classId = r.meta.last_row_id;

  try {
    await db.batch(
      schedules.map((s, i) =>
        db
          .prepare('INSERT INTO class_schedules (class_id, weekday, time, ordinal) VALUES (?, ?, ?, ?)')
          .bind(classId, s.weekday, s.time, i),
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
  const { startDate, endDate } = parsePeriod(body);
  assertSessionsFitPeriod(startDate, endDate, schedules, sessions);

  const enrolled = await db.prepare('SELECT COUNT(*) AS n FROM enrollments WHERE class_id = ?').bind(id).first();
  if (Number(enrolled?.n || 0) > capacity) {
    throw new HttpError(400, `در این کلاس ${Number(enrolled.n)} ورزشکار ثبت‌نام است؛ ظرفیت را کمتر از این عدد نگذارید`);
  }

  await db.batch([
    db
      .prepare(
        `UPDATE classes SET name = ?, sport = ?, weekday = ?, time = ?, capacity = ?, sessions = ?,
         start_date = ?, end_date = ? WHERE id = ?`,
      )
      .bind(name, sport, schedules[0].weekday, schedules[0].time, capacity, sessions, startDate, endDate, id),
    db.prepare('DELETE FROM class_schedules WHERE class_id = ?').bind(id),
    ...schedules.map((s, i) =>
      db.prepare('INSERT INTO class_schedules (class_id, weekday, time, ordinal) VALUES (?, ?, ?, ?)').bind(id, s.weekday, s.time, i),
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

  const r = await db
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

  if (!r) throw new HttpError(404, 'درخواست پیدا نشد');
  if (r.gym_id !== user.gym_id || r.from_coach !== user.id) {
    throw new HttpError(403, 'این درخواست متعلق به ورزشکاران شما نیست');
  }
  if (r.status !== 'pending') throw new HttpError(409, 'این درخواست قبلاً بررسی شده است');

  const decidedAt = nowIso();

  if (action === 'reject') {
    await db
      .prepare(`UPDATE requests SET status = 'rejected', note = ?, decided_at = ? WHERE id = ?`)
      .bind(note, decidedAt, requestId)
      .run();
    return json({ ok: true, status: 'rejected' });
  }

  if (r.type === 'transfer') {
    if (!r.to_class_id) throw new HttpError(400, 'کلاس مقصد مشخص نیست');
    if (r.to_coach !== user.id) {
      throw new HttpError(403, 'جابجایی فقط بین کلاس‌های خودتان مجاز است');
    }
    // جابجایی یک جلسهٔ مشخص است؛ ثبت‌نام ورزشکار در کلاس مبدأ دست‌نخورده می‌ماند
    if (!r.from_session || !r.to_session) {
      throw new HttpError(400, 'این درخواست جلسهٔ مشخصی ندارد و قابل تأیید نیست');
    }
    const conflict = await db
      .prepare(
        `SELECT id FROM requests
         WHERE athlete_id = ? AND from_class_id = ? AND from_session = ? AND id <> ?
           AND status IN ('pending', 'approved')`,
      )
      .bind(r.athlete_id, r.from_class_id, r.from_session, requestId)
      .first();
    if (conflict) throw new HttpError(409, 'این جلسه قبلاً برای جابجایی ثبت شده است');

    await db
      .prepare(`UPDATE requests SET status = 'approved', note = ?, decided_at = ? WHERE id = ?`)
      .bind(note, decidedAt, requestId)
      .run();
    return json({ ok: true, status: 'approved' });
  }

  // type === 'cancel' → با تأیید، ثبت‌نام ورزشکار از کلاس حذف می‌شود
  await db.batch([
    db.prepare('DELETE FROM enrollments WHERE class_id = ? AND athlete_id = ?').bind(r.from_class_id, r.athlete_id),
    db.prepare(`UPDATE requests SET status = 'approved', note = ?, decided_at = ? WHERE id = ?`).bind(note, decidedAt, requestId),
  ]);
  return json({ ok: true, status: 'approved' });
}

async function athleteOverview(request, db) {
  const user = await requireUser(request, db, 'athlete');
  const myClasses = await athleteClasses(db, user.id);
  const enrolledIds = new Set(myClasses.map((c) => c.id));

  // همهٔ کلاس‌های باشگاه که ورزشکار در آن‌ها ثبت‌نام نیست (برای ثبت‌نام تازه)
  const gymClassRows = await db
    .prepare(`${CLASSES_SELECT} WHERE c.gym_id = ? ORDER BY c.coach_id, c.weekday, c.time`)
    .bind(user.gym_id)
    .all();
  const gymClasses = await attachSchedules(db, gymClassRows.results || []);
  const available = gymClasses
    .filter((c) => !enrolledIds.has(c.id))
    .map((c) => ({
      ...c,
      // اگر ساعت این کلاس با یکی از کلاس‌های فعلی ورزشکار تداخل داشته باشد، همان‌جا اعلام می‌شود
      conflicts: myClasses
        .filter((m) => schedulesOverlap(c, m))
        .map((m) => ({ id: m.id, name: m.name, coach_name: m.coach_name, schedule: scheduleLabel(m) })),
    }));

  // مربیان باشگاه و کلاس‌های قابل ثبت‌نامشان
  const coachRows = await db
    .prepare(
      `SELECT u.id, u.name,
              (SELECT GROUP_CONCAT(cs.sport, '، ') FROM coach_sports cs WHERE cs.user_id = u.id) AS sports
       FROM users u WHERE u.role = 'coach' AND u.gym_id = ? ORDER BY u.name`,
    )
    .bind(user.gym_id)
    .all();
  const coaches = (coachRows.results || []).map((c) => ({
    id: c.id,
    name: c.name,
    sports: c.sports || '',
    classes: available.filter((k) => k.coach_id === c.id),
  }));

  const requests = await db
    .prepare(
      `${REQUESTS_SELECT}
       WHERE r.athlete_id = ? AND r.gym_id = ?
       ORDER BY r.created_at DESC`,
    )
    .bind(user.id, user.gym_id)
    .all();

  // برنامه‌های تایپی مربی برای همین ورزشکار (تمرین و تغذیه، جداگانه)
  const planRows = await db
    .prepare(
      `SELECT p.kind, p.body, p.updated_at, u.name AS coach_name
       FROM athlete_plans p LEFT JOIN users u ON u.id = p.coach_id
       WHERE p.athlete_id = ?`,
    )
    .bind(user.id)
    .all();
  const plans = { training: null, nutrition: null };
  for (const row of planRows.results || []) {
    if (!PLAN_KINDS[row.kind]) continue;
    plans[row.kind] = { body: row.body, updatedAt: row.updated_at, coachName: row.coach_name || '' };
  }

  return json({
    myClasses,
    currentClass: myClasses[0] || null,
    availableClasses: available,
    coaches,
    requests: requests.results || [],
    plans,
  });
}

async function athleteEnroll(request, db) {
  const user = await requireUser(request, db, 'athlete');
  const body = await readBody(request);
  const classId = Number(body.classId);
  if (!Number.isInteger(classId) || classId <= 0) throw new HttpError(400, 'کلاس مورد نظر را انتخاب کنید');

  const target = await db.prepare('SELECT * FROM classes WHERE id = ?').bind(classId).first();
  if (!target || target.gym_id !== user.gym_id) throw new HttpError(404, 'کلاس پیدا نشد');

  const already = await db
    .prepare('SELECT id FROM enrollments WHERE class_id = ? AND athlete_id = ?')
    .bind(classId, user.id)
    .first();
  if (already) throw new HttpError(409, 'شما قبلاً در این کلاس ثبت‌نام کرده‌اید');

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
      `INSERT INTO enrollments (class_id, athlete_id)
       SELECT ?, ?
       WHERE (SELECT COUNT(*) FROM enrollments WHERE class_id = ?) < (SELECT capacity FROM classes WHERE id = ?)`,
    )
    .bind(classId, user.id, classId, classId)
    .run();
  if (!ins.meta.changes) throw new HttpError(409, 'ظرفیت این کلاس پر است؛ کلاس دیگری انتخاب کنید');

  return json({ ok: true, classId });
}

async function createAthleteRequest(request, db) {
  const user = await requireUser(request, db, 'athlete');
  const body = await readBody(request);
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

    const used = await db
      .prepare(
        `SELECT id FROM requests
         WHERE athlete_id = ? AND from_class_id = ? AND from_session = ?
           AND status IN ('pending', 'approved')`,
      )
      .bind(user.id, current.id, fromSession)
      .first();
    if (used) throw new HttpError(409, 'این جلسه قبلاً برای جابجایی ثبت شده است');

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

  return json({ ok: true, id: r.meta.last_row_id });
}

/* ------------------------------------------------------------------ */
/* router                                                              */
/* ------------------------------------------------------------------ */

export function createApp(getDb) {
  return async function handle(request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });

    const path = url.pathname.slice(4) || '/';
    const method = request.method;

    try {
      const db = await getDb();
      if (!db) throw new Error('binding DB متصل نشده است');
      await ensureDb(db);

      if (method === 'GET' && path === '/health') return json({ ok: true });

      if (method === 'POST' && path === '/auth/register-manager') return await registerManager(request, db);
      if (method === 'POST' && path === '/auth/register-coach') return await registerCoach(request, db);
      if (method === 'POST' && path === '/auth/register-athlete') return await registerAthlete(request, db);
      if (method === 'POST' && path === '/auth/login') return await login(request, db);
      if (method === 'POST' && path === '/auth/logout') return await logout(request, db);
      if (method === 'GET' && path === '/me') return await me(request, db);

      if (method === 'GET' && path === '/public/gyms') return await searchGyms(url, db);

      const coachesMatch = path.match(/^\/public\/gyms\/(\d+)\/coaches$/);
      if (method === 'GET' && coachesMatch) return await gymCoaches(db, Number(coachesMatch[1]));

      const gymSportsMatch = path.match(/^\/public\/gyms\/(\d+)\/sports$/);
      if (method === 'GET' && gymSportsMatch) return await gymSportsPublic(db, Number(gymSportsMatch[1]));

      const classesMatch = path.match(/^\/public\/coaches\/(\d+)\/classes$/);
      if (method === 'GET' && classesMatch) return await coachClasses(db, Number(classesMatch[1]));

      if (method === 'GET' && path === '/manager/overview') return await managerOverview(request, db);
      if (method === 'GET' && path === '/manager/sports') return await managerSports(request, db);
      if (method === 'POST' && path === '/manager/sports') return await createGymSport(request, db);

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

      const planMatch = path.match(/^\/coach\/athletes\/(\d+)\/plans\/(training|nutrition)$/);
      if ((method === 'PUT' || method === 'PATCH') && planMatch) {
        return await saveAthletePlan(request, db, Number(planMatch[1]), planMatch[2]);
      }

      if (method === 'GET' && path === '/athlete/overview') return await athleteOverview(request, db);
      if (method === 'POST' && path === '/athlete/enroll') return await athleteEnroll(request, db);
      if (method === 'POST' && path === '/athlete/requests') return await createAthleteRequest(request, db);

      throw new HttpError(404, 'مسیر مورد نظر پیدا نشد');
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error('API error:', err);
      return json({ error: 'خطای داخلی سرور' }, 500);
    }
  };
}
