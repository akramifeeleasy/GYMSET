/* ------------------------------------------------------------------ */
/* زیرساخت کد تأیید پیامکی برای «ثبت‌نام» (غیرفعال)                    */
/* ------------------------------------------------------------------ */
/*
 * این فایل عمداً از هیچ‌جای اپ import نمی‌شود و هیچ مسیر API یا دکمه‌ای به آن
 * وصل نیست؛ یعنی رفتار فعلی برنامه، ظاهر آن و دیتابیس دست‌نخورده می‌ماند.
 * هدف: وقتی کلید کاوه‌نگار گرفته شد، اتصال فقط چند خط باشد:
 *
 *   ۱. جدول: در init() (''src/api.js'') این خط اضافه شود:
 *          ...SIGNUP_CODE_SCHEMA
 *      یا در اولین استفاده: await ensureSignupTable(db)
 *   ۲. فرستادن کد (مثلاً در POST /api/auth/signup-code):
 *          const r = await issueSignupCode(db, env, body.phone);
 *          return json({ ok: true, sandbox: r.sandbox, code: r.sandbox ? r.code : undefined, expiresIn: r.expiresIn });
 *   ۳. کنترل کد در registerManager/registerCoach/registerAthlete، فقط اگر
 *      signupVerificationEnabled(env) و signupCodeRequired(env) هر دو true بودند:
 *          await verifySignupCode(db, env, body.phone, body.code);
 *   ۴. خطاها از نوع SmsError با فیلد status هستند؛ در dispatch:
 *          catch (e) { if (e instanceof SmsError) throw new HttpError(e.status, e.message); }
 *
 * تا وقتی SIGNUP_SMS_VERIFY=1 روی Worker تنظیم نشود، signupVerificationEnabled
 * همیشه false است و هیچ ثبت‌نامی به کد نیاز ندارد.
 */

export const SIGNUP_CODE_MINUTES = 5; // عمر کد پیامکی ثبت‌نام
export const SIGNUP_MAX_ATTEMPTS = 5; // تعداد تلاش برای یک کد
export const SIGNUP_RESEND_SECONDS = 60; // فاصلهٔ مجاز بین دو ارسال
export const SIGNUP_CODE_LENGTH = 4;

// جدول کد ثبت‌نام؛ کد فقط به‌صورت هش (SHA-256 با شمارهٔ موبایل به‌عنوان نمک) ذخیره می‌شود.
export const SIGNUP_CODE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS signup_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    consumed INTEGER NOT NULL DEFAULT 0,
    channel TEXT NOT NULL DEFAULT 'sandbox',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    used_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS signup_codes_phone ON signup_codes (phone, id)`,
];

export class SmsError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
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

function isValidPhone(phone) {
  return /^09\d{9}$/.test(phone);
}

// تنظیمات پیامک، هم‌شکل با بخش فراموشی رمز در src/api.js
// (KAVENEGAR_API_KEY و KAVENEGAR_TEMPLATE روی Worker به‌صورت Secret تنظیم می‌شوند)
export function smsSettings(env) {
  const key = String(env?.KAVENEGAR_API_KEY ?? '').trim();
  return {
    key,
    template: String(env?.KAVENEGAR_TEMPLATE ?? '').trim() || 'gymset-verify',
    sandbox: !key,
  };
}

// کد ثبت‌نام فقط وقتی جدی می‌شود که هم کلید پیامک باشد و هم پرچم روشن شود
export function signupVerificationEnabled(env) {
  return smsSettings(env).key !== '' && String(env?.SIGNUP_SMS_VERIFY ?? '').trim() === '1';
}

// همان متد verify/lookup کاوه‌نگار که برای فراموشی رمز استفاده می‌شود
export async function sendVerificationSms(settings, phone, code) {
  if (settings.sandbox) return false;
  const qs = new URLSearchParams({ receptor: phone, token: code, template: settings.template });
  let res;
  try {
    res = await fetch(`https://api.kavenegar.com/v1/${encodeURIComponent(settings.key)}/verify/lookup.json?${qs}`);
  } catch {
    throw new SmsError(502, 'ارتباط با سرویس پیامک برقرار نشد؛ چند لحظه بعد دوباره تلاش کنید');
  }
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    /* پاسخ غیر JSON */
  }
  if (!res.ok || Number(payload?.return?.status) !== 200) {
    throw new SmsError(502, 'ارسال پیامک انجام نشد؛ چند لحظه بعد دوباره تلاش کنید');
  }
  return true;
}

async function hashCode(phone, code) {
  const bytes = new TextEncoder().encode(`${phone}:${code}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// جدول را در اولین استفاده می‌سازد؛ فقط وقتی کد ثبت‌نام واقعاً فعال شود لازم است
export async function ensureSignupTable(db) {
  await db.batch(SIGNUP_CODE_SCHEMA.map((sql) => db.prepare(sql)));
}

function randomCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 10000;
  return String(n).padStart(SIGNUP_CODE_LENGTH, '0');
}

/**
 * ساخت و ارسال کد ثبت‌نام برای یک شمارهٔ موبایل.
 * بدون کلید پیامک، در حالت آزمایشی کد را برمی‌گرداند (مثل فراموشی رمز).
 */
export async function issueSignupCode(db, env, rawPhone) {
  const phone = normalizePhone(rawPhone);
  if (!isValidPhone(phone)) throw new SmsError(400, 'شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد');

  const recent = await db
    .prepare(
      `SELECT id FROM signup_codes
       WHERE phone = ? AND created_at > datetime('now', '-${SIGNUP_RESEND_SECONDS} seconds')
       ORDER BY id DESC LIMIT 1`,
    )
    .bind(phone)
    .first();
  if (recent) throw new SmsError(429, 'کد قبلی همین حالا فرستاده شده؛ یک دقیقه بعد دوباره تلاش کنید');

  const settings = smsSettings(env);
  const code = randomCode();

  // کدهای قبلی همین شماره باطل می‌شوند تا فقط آخرین کد معتبر باشد
  await db.prepare('UPDATE signup_codes SET consumed = 1 WHERE phone = ? AND consumed = 0').bind(phone).run();
  await db
    .prepare(
      `INSERT INTO signup_codes (phone, code_hash, channel, expires_at)
       VALUES (?, ?, ?, datetime('now', '+${SIGNUP_CODE_MINUTES} minutes'))`,
    )
    .bind(phone, await hashCode(phone, code), settings.sandbox ? 'sandbox' : 'kavenegar')
    .run();

  const row = await db.prepare('SELECT id FROM signup_codes WHERE phone = ? ORDER BY id DESC LIMIT 1').bind(phone).first();

  try {
    await sendVerificationSms(settings, phone, code);
  } catch (err) {
    // اگر پیامک نرفت کد را نگه نمی‌داریم تا دوباره بتوان درخواست داد
    await db.prepare('DELETE FROM signup_codes WHERE id = ?').bind(row.id).run();
    throw err;
  }

  return {
    ok: true,
    phone,
    sandbox: settings.sandbox,
    code: settings.sandbox ? code : undefined,
    expiresIn: SIGNUP_CODE_MINUTES * 60,
  };
}

/**
 * بررسی کد ثبت‌نام و مصرف آن.
 * اگر پرچم SIGNUP_SMS_VERIFY روشن نباشد، بدون هیچ بررسی‌ای ok برمی‌گردد
 * تا اتصال این زیرساخت رفتار فعلی را عوض نکند.
 */
export async function verifySignupCode(db, env, rawPhone, rawCode) {
  if (!signupVerificationEnabled(env)) return { ok: true, skipped: true };

  const phone = normalizePhone(rawPhone);
  const code = toEnDigits(String(rawCode ?? '')).trim();
  if (!isValidPhone(phone) || !new RegExp(`^\\d{${SIGNUP_CODE_LENGTH}}$`).test(code)) {
    throw new SmsError(400, 'شماره موبایل و کد ۴ رقمی را وارد کنید');
  }

  const row = await db
    .prepare(
      `SELECT * FROM signup_codes
       WHERE phone = ? AND consumed = 0 AND expires_at > datetime('now')
       ORDER BY id DESC LIMIT 1`,
    )
    .bind(phone)
    .first();
  if (!row) throw new SmsError(410, 'کد منقضی یا باطل شده است؛ دوباره کد بگیرید');

  if (Number(row.attempts) >= SIGNUP_MAX_ATTEMPTS) {
    await db.prepare('UPDATE signup_codes SET consumed = 1 WHERE id = ?').bind(row.id).run();
    throw new SmsError(429, 'تلاش‌های اشتباه زیاد شد؛ دوباره کد بگیرید');
  }

  if ((await hashCode(phone, code)) !== String(row.code_hash)) {
    await db.prepare('UPDATE signup_codes SET attempts = attempts + 1 WHERE id = ?').bind(row.id).run();
    throw new SmsError(400, 'کد واردشده درست نیست');
  }

  await db.prepare("UPDATE signup_codes SET consumed = 1, used_at = datetime('now') WHERE id = ?").bind(row.id).run();
  return { ok: true, phone };
}
