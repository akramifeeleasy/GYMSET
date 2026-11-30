# گزارش بررسی + فهرست اصلاحات لازم (برای دادن به هوش مصنوعیِ نویسندهٔ پروژه)

> این فایل فقط **گزارش** است؛ هیچ خطی از کد اپ تغییر نکرده. همهٔ ریپو به همان کامیت
> `c96b0dd` (نسخهٔ ۱.۱۴) برگشته است. این متن را می‌توانی عیناً به همان هوش مصنوعی بدهی.
>
> اپ بررسی‌شده: **جیم‌ست (GYMSET)** — `Cloudflare Workers + D1` برای Production و `Bun + SQLite`
> برای اجرای محلی. (ریپوی `akramifeeleasy/binesh` با این حساب GitHub در دسترس نبود: 404.)

## خلاصهٔ مدیریتی

معماری درست انتخاب شده و روی Cloudflare بالا آوردنش **درست‌ترین گزینه** است (کد از قبل Worker+D1 است،
هزینهٔ پلن رایگان برای یک باشگاه کافی است، دامنه/SSL/بکاپ دارد). ولی **قبل از تحویل به مشتری واقعی**
سه چیز باید اصلاح شود، به ترتیب اهمیت:

1. **باگ ناوبری `/api/*`** — بدون این اصلاح، بازگشت از درگاه پرداخت و باز کردن تصویر رسید در Production
   به‌جای JSON/تصویر، صفحهٔ HTML اپ را برمی‌گردانند. (تأییدشده با اجرای واقعی روی `wrangler dev`)
2. **اجرای اولیهٔ دیتابیس روی پلن رایگان D1** — ممکن است در Production با سقف ۵۰ کوئری در هر اجرا خطا بدهد.
3. **امنیت ورود** — رمز ۴ رقمی + نبود محدودیت نرخ روی `/api/auth/login` + PBKDF2 با ۱۰۰۰ دور.

بقیهٔ موارد (بندهای ۴ به بعد) «بهتر است» هستند، نه مسدودکننده.

---

## نیازمندی ۱ (بحرانی) — درخواست‌های ناوبری `/api/*` به Worker نمی‌رسند

### چرا
در `wrangler.jsonc`:

```jsonc
"compatibility_date": "2025-06-01",
"assets": { "directory": "./public", "not_found_handling": "single-page-application" }
```

با تاریخ سازگاری `>= 2025-04-01` پرچم `assets_navigation_prefers_asset_serving` فعال است: هر درخواستی که
هدر `Sec-Fetch-Mode: navigate` داشته باشد و به فایل استاتیک نخورد، **بدون صدا زدن Worker** همان
`index.html` را با 200 می‌گیرد. مرورگر این هدر را روی هر «باز کردن آدرس در نوار آدرس / ریدایرکت / لینک»
می‌گذارد.

### شاهد (اجرای واقعی `npx wrangler dev` روی کد اصلی)

| درخواست | نتیجه |
|---|---|
| `GET /api/health` با هدر ناوبری | `200` + `Content-Type: text/html` + بدنهٔ `index.html` ❌ |
| `GET /api/payments/callback?p=1&status=paid` با هدر ناوبری | `200` + `text/html` (به‌جای ریدایرکت/JSON) ❌ |
| `GET /api/payments/receipts/:id` (با هدر ناوبری: تب جدید، لینک، فایل ذخیره‌شده) | `text/html` یعنی تصویر رسید هرگز باز نمی‌شود ❌ |
| `GET /api/payments/gateway/<token>` (صفحهٔ درگاه آزمایشی) | `text/html` → **تصادفاً** همان index.html که درست به نظر می‌رسد، ولی منطق درگاه اجرا نمی‌شود |
| همان آدرس‌ها با `fetch` عادی (بدون هدر ناوبری) | درست ✅ — به همین دلیل در تست‌ها لو نمی‌رفت |

در لاگ wrangler هم صریح نوشته می‌شود:
`` `Sec-Fetch-Mode: navigate` header present - using `not_found_handling` behavior ``

### اصلاح (۳ خط، فقط کانفیگ — هیچ کد JS لازم نیست)

در `wrangler.jsonc`، داخل `assets` این کلید را اضافه کن:

```jsonc
"assets": {
  "directory": "./public",
  "binding": "ASSETS",
  "not_found_handling": "single-page-application",
  "run_worker_first": ["/api/*"]     // ← این خط
}
```

اعتبارسنجی بعد از اصلاح:
```bash
npx wrangler dev
curl -i -H 'Sec-Fetch-Mode: navigate' http://127.0.0.1:8787/api/health   # باید application/json بدهد
```
> راه جایگزین (اگر `run_worker_first` را نمی‌خواهی): `compatibility_date` را **قبل از 2025-04-01** بگذار،
> ولی این کار پرچم‌های جدید runtime را از دستت می‌دهد؛ توصیه نمی‌شود.

---

## نیازمندی ۲ (مهم) — اجرای اولیهٔ دیتابیس و سقف ۵۰ کوئری پلن رایگان D1

### چرا
`ensureDb` → `init()` در هر **ایزولهٔ تازهٔ** Worker یک‌بار اجرا می‌شود و با `for` حلقه، تک‌تک این‌ها را می‌زند:
۱۸ `CREATE TABLE/INDEX ... IF NOT EXISTS` + ۵ تا `PRAGMA table_info` + ALTERها + کل `seed()` (حدود ۲۰ کوئری) +
`migrateTitles` + `backfillSchedules` + `expireStaleRequests`.

اندازه‌گیری روی کد فعلی (شمارش کوئری‌ها عیناً مثل D1):

- اجرای اول روی دیتابیس خالی: **۵۲ تا ۵۴ کوئری** (با `batch` شمرده‌شده) / **۳۹ فراخوانی statement**
- سقف رسمی پلن **Free** در D1: **۵۰ کوئری در هر اجرای Worker**
  (https://developers.cloudflare.com/d1/platform/limits/ → «Queries per Worker invocation»)

یعنی روی پلن رایگان، هر ایزولهٔ تازه که دیتابیسش خالی/نیمه‌کاره باشد در خطر `D1_ERROR: too many queries` است
و پیام «خطای داخلی سرور» به کاربر می‌دهد؛ بدتر از همه، seed ممکن است **نیمه‌کاره** بماند.

### اصلاح پیشنهادی (همه در `src/api.js`)

1. `SCHEMA` را **بدون** `IF NOT EXISTS` بنویس (چون فقط یک‌بار و روی دیتابیس خالی اجرا می‌شود) و یک‌جا بزن:
   ```js
   const hasSchema = await db.prepare(
     "SELECT name FROM sqlite_master WHERE type='table' AND name='app_meta'").first();
   if (!hasSchema) await db.batch(SCHEMA.map((sql) => db.prepare(sql)));   // ۱ کوئری
   ```
2. هر پنج `migrateXxx` را در یک تابع `migrateColumns` جمع کن: برای هر جدول یک `PRAGMA` + در صورت نیاز
   ALTERها را با `db.batch(...)` بزن (۵ PRAGMA + حداکثر چند batch).
3. `seed()` را batch کن: یک batch برای `app_meta`+`gyms`+`users`+`coach_sports`+`gym_sports` و یک batch برای
   `classes`+`enrollments`. برای این کار شناسه‌ها را صریح بده (`id` را خودت بگذار) تا لازم نباشد
   `last_row_id` را دانه‌دانه بخوانی. (`password` را یک‌بار hash کن و برای هر ۵ کاربر همان را bind کن.)
4. `backfillSchedules` را با `INSERT OR IGNORE` بنویس و در همان batch آخر با یک ردیف نشانه
   (`INSERT INTO app_meta (key,value) VALUES ('ready','1')`) بزن.
5. `expireStaleRequests` را با یک `UPDATE ... WHERE id IN (?,?,?)` بزن، نه حلقهٔ N کوئری.
6. `initDb(db)` را از `export` کن و در `src/worker.js` **بیرون از `createApp`** نگه دار:
   ```js
   let boot = null;
   function ensureBoot(env) {
     if (!boot) boot = initDb(env.DB).catch((e) => { boot = null; throw e; });
     return boot;
   }
   ```
   مزیت جانبی: مسیر غیر-API (فایل‌های استاتیک) اصلاً دیتابیس را لمس نمی‌کند.

**نتیجهٔ اندازه‌گیری‌شدهٔ این اصلاح: ۵۴ → ۹ کوئری برای اجرای اول، و درخواست‌های بعدی صفر اضافه.**
(اگر این اصلاح انجام نشود، راه‌حل موقت: پلن Workers Paid، ۵ دلار در ماه.)

### نکتهٔ اتکای اضافه در همین بخش
`seed()` تنظیم `seeded` را روی `app_meta` می‌زند، ولی اگر وسط کار خطا بخورد، `app_meta` ساخته شده و
`users` خالی می‌ماند → شرط `if (!seeded && count(users)===0)` **دوباره seed می‌کند** و ممکن است با
`UNIQUE` روی `gyms.code` یا `users.phone` بشکند. اصلاح: بعد از seed موفق نشانه را بگذار (نه اولش)، یا کل
`init` را داخل یکی‌دو `db.batch` اتمیک کن.

---

## نیازمندی ۳ (امنیت) — ورود ضعیف و بدون محدودیت

| مورد | وضعیت فعلی | اصلاح لازم |
|---|---|---|
| رمز حساب | دقیقاً ۴ رقم (`/^\d{4}$/` در ۳ نقطه: خطوط ۱۰۹۹، ۱۱۴۰، ۱۱۹۴) | حداقل ۶ رقم یا رمز متنی؛ در کلاینت هم همان اعتبارسنجی |
| تلاش ناموفق | **هیچ rate-limit / قفل** روی `/api/auth/login`؛ کد خطای ۴۰۱ هم تفکیک‌کننده نیست (خوب است) | شمارش تلاش در D1 (جدول `login_attempts` با `ip`+`phone`+`created_at`) و قفل موقت بعد از مثلاً ۵ تلاش در ۱۰ دقیقه؛ یا Cloudflare Turnstile روی فرم ورود |
| هش رمز | PBKDF2-SHA256 با **۱۰۰۰ دور** (خط ۲۴۱) | روی Workers پلن Paid می‌شود تا ۱۰۰٬۰۰۰ دور رفت (CPU limit در Free = ۱۰ms). حداقل ۱۰٬۰۰۰ و migration تدریجی در اولین لاگین موفق (تعداد دور داخل خودِ هش ذخیره شده، پس قابل ارتقاست) |
| کوکی نشست | `HttpOnly; SameSite=Lax` بدون `Secure` | `Secure` اضافه شود (روی HTTPS که هستیم هیچ مشکلی نمی‌سازد) |
| نشست‌ها | جدول `sessions` هیچ `expires_at` ندارد؛ `SESSION_DAYS` فقط در `Max-Age` کوکی است؛ ردیف‌ها هرگز پاک نمی‌شوند | ستون `expires_at` + پاک‌سازی دوره‌ای + حذف نشست‌های قدیمی در همان `init` |
| دادهٔ نمونه در Production | حساب‌های `09120000001..5 / 1234` با نقش مدیر | در Production یا seed را خاموش کن (`SEED_DEMO=0`) یا در اولین اجرا رمز مدیر را اجباری عوض کن |

---

## نیازمندی ۴ (کارایی روی D1) — ایندکس‌ها

D1 بر اساس «ردیف خوانده‌شده» هزینه می‌دهد و هر جدول بدون ایندکس = full scan. الان فقط سه ایندکس داری
(`payments_enrollment`، `payment_receipts_enrollment`، `request_messages_thread`). این‌ها را اضافه کن
(به‌صورت `CREATE INDEX IF NOT EXISTS` در انتهای `SCHEMA` — چون SCHEMA فقط روی دیتابیس خالی اجرا می‌شود،
یک تابع `ensureIndexes` جدا لازم است که هر بار ارزان اجرا شود):

```sql
CREATE INDEX IF NOT EXISTS enrollments_class      ON enrollments (class_id);
CREATE INDEX IF NOT EXISTS enrollments_athlete    ON enrollments (athlete_id);
CREATE INDEX IF NOT EXISTS enrollments_coach_appr ON enrollments (coach_approved, payment_status);
CREATE INDEX IF NOT EXISTS requests_gym_status    ON requests (gym_id, status);
CREATE INDEX IF NOT EXISTS requests_from_class    ON requests (from_class_id, status);
CREATE INDEX IF NOT EXISTS requests_to_class      ON requests (to_class_id, status);
CREATE INDEX IF NOT EXISTS requests_athlete       ON requests (athlete_id, status);
CREATE INDEX IF NOT EXISTS notifications_user     ON notifications (user_id, read_at);
CREATE INDEX IF NOT EXISTS classes_coach          ON classes (coach_id);
CREATE INDEX IF NOT EXISTS classes_gym            ON classes (gym_id);
CREATE INDEX IF NOT EXISTS class_schedules_class  ON class_schedules (class_id);
CREATE INDEX IF NOT EXISTS sessions_user          ON sessions (user_id);
```

---

## نیازمندی ۵ (کد) — دو باگ کوچک ولی واقعی

1. **`backfillSchedules` بدون `INSERT OR IGNORE`** — روی `class_schedules` کلید اصلی
   `(class_id, weekday, time)` است؛ اگر ردیفی بین `WHERE NOT EXISTS` و درج اضافه شود، خطای
   `UNIQUE constraint failed` می‌دهد و کل `init` را می‌اندازد. → `INSERT OR IGNORE`.
2. **`server.js` (اجرای محلی Bun) با `batch` سازگار نیست** — `makeStatement` همان لحظهٔ `prepare` را
   صدا می‌زند؛ وقتی بخواهی ساخت جدول‌ها را با `db.batch(...)` انجام دهی، روی فایل خالیِ SQLite خطای
   `no such table` می‌دهد. → آماده‌سازی تنبل:
   ```js
   let prepared = null;
   const stmt = () => (prepared ||= sqlite.prepare(sql));
   ```

---

## نیازمندی ۶ (PWA و تجربهٔ کاربری)

1. `public/index.html` فونت وزیرمتن را از `cdn.jsdelivr.net` می‌گیرد؛ اگر در دسترس نباشد ظاهر عوض می‌شود.
   → فونت را داخل `public/fonts/` بگذار و `@font-face` محلی (هم سریع‌تر، هم آفلاین).
2. سرویس‌ورکر فقط **پوستهٔ** اپ را کش می‌کند و `/api/*` همیشه از شبکه است؛ در حالت آفلاین کاربر پیام
   «503» مبهم می‌بیند. → یک بنر «آفلاین هستید» یا پیام فارسی واضح.
3. شمارهٔ نسخه در سه جا تکرار شده (`public/app.js`، `public/sw.js`، `package.json`) و باید دستی هم‌زمان
   عوض شود؛ اگر یادت برود، کاربر نسخهٔ کش‌شدهٔ قدیمی می‌بیند. → یک فایل `public/version.json`.
4. تصویر رسید در D1 به‌صورت base64 ذخیره می‌شود (سقف ۶۰۰KB، جدول `payment_receipts`). برای شروع خوب است،
   ولی ۵۰۰MB پلن رایگان ≈ ۸۰۰ رسید. برای رشد → **R2** با لینک امضاشده.

---

## نیازمندی ۷ (استقرار) — چیزی که باید در README عوض شود

README الان می‌گوید نسخهٔ آنلاین روی `https://site-rbayak-preview.freebuff.site` است و استقرار با
`sites_deploy` انجام شده. آن آدرس امروز **پاسخ نمی‌دهد** (`curl` → کد ۰۰۰) و یک preview موقت است.
باید با بخش «استقرار روی Cloudflare» عوض شود:

```bash
npm install
npx wrangler login
npx wrangler d1 create gymset-db --location weur     # → database_id را در wrangler.jsonc بگذار
npx wrangler deploy                                  # → https://gymset.<account>.workers.dev
# دامنهٔ اختصاصی: داشبورد → Workers & Pages → gymset → Settings → Domains & Routes → Add → Custom Domain
# درگاه واقعی:  npx wrangler secret put PAYMENT_GATEWAY   (zarinpal)
#               npx wrangler secret put ZARINPAL_MERCHANT_ID
# بکاپ:         npx wrangler d1 export gymset-db --remote --output=backup.sql
```
- `database_id` در `wrangler.jsonc` الان مقدار جعلی `0000...` است و **باید** با شناسهٔ واقعی عوض شود
  (وگرنه `wrangler deploy` روی حسابت خطا می‌دهد).
- تاریخ/تقویم درست پیاده شده (`Asia/Tehran` صریح در `tehranDate`/`tehranWeekday`)، پس `--location` فقط
  برای تأخیر شبکه است؛ `weur` برای ایران/اروپا مناسب‌ترین است.
- بکاپ خودکار: یک GitHub Action هفتگی با `wrangler d1 export` (Time Travel پلن رایگان ۷ روز است).

---

## ترتیب کاری پیشنهادی برای آن هوش مصنوعی

1. `run_worker_first: ["/api/*"]` در `wrangler.jsonc` + تست با `curl -H 'Sec-Fetch-Mode: navigate'` (نیازمندی ۱)
2. بازنویسی `init`/`seed`/migrations با `batch` و صادر کردن `initDb` (نیازمندی ۲)
3. `INSERT OR IGNORE` در backfill + statement تنبل در `server.js` (نیازمندی ۵)
4. ایندکس‌ها (نیازمندی ۴)
5. rate-limit ورود + `Secure` کوکی + `expires_at` نشست (نیازمندی ۳)
6. به‌روزرسانی README و `database_id` (نیازمندی ۷)
7. در آخر: فونت محلی و پیام آفلاین (نیازمندی ۶)

**معیار پذیرش:** بعد از اصلاح‌ها این‌ها باید پاس شوند:
```bash
npx wrangler deploy --dry-run                       # بدون خطا
curl -i -H 'Sec-Fetch-Mode: navigate' <URL>/api/health          # application/json
curl -i -H 'Sec-Fetch-Mode: navigate' '<URL>/api/payments/callback?p=1&status=paid'  # 303/JSON، نه HTML اپ
npx wrangler d1 execute gymset-db --remote --command "EXPLAIN QUERY PLAN SELECT * FROM enrollments WHERE class_id=1"   # USING INDEX
```
و تست‌های خود ریپو (`scripts/test-flow.mjs` = ۱۱۷ بررسی، `scripts/test-swap.mjs` = ۷۸ بررسی) باید
همان‌طور کامل پاس شوند — روی کد فعلی هر دو ۱۰۰٪ پاس می‌شوند (اجرا شده).

---

## ضمیمه: خلاصهٔ وضعیت فعلی کد (بدون تغییر)

- `src/api.js` ۳۱۰۲ خط، `public/app.js` ۳۴۲۲ خط، `src/payments.js` ۷۴ خط، `src/worker.js` ۱۱ خط.
- تست‌ها روی کد اصلی: `test-flow` ۱۱۷/۱۱۷ ✅ و `test-swap` ۷۸/۷۸ ✅ (روی `wrangler dev`).
- معماری، کنترل دسترسی نقش‌ها در سرور، هش رمز، کوکی HttpOnly، تقویم شمسی و PWA: درست پیاده شده.
- تنها چیزی که واقعاً «خراب» است: نیازمندی ۱ (ناوبری API) — بقیه بهبود/سخت‌سازی است.
