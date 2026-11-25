const app = document.getElementById('app');
const toastEl = document.getElementById('toast');

const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const STATUS = {
  pending: { label: 'در انتظار', cls: 'warn' },
  approved: { label: 'تأییدشده', cls: 'ok' },
  rejected: { label: 'ردشده', cls: 'bad' },
};
const ROLE_LABEL = { manager: 'مدیر باشگاه', coach: 'مربی', athlete: 'ورزشکار' };

const state = {
  me: null,
  tab: 'login',
  reg: { role: 'manager' },
  sub: null, // صفحهٔ جزئیات داخل پنل (مثلاً فهرست ورزشکاران مربی)
  classId: null, // کلاس انتخاب‌شدهٔ ورزشکار وقتی چند کلاس دارد
  planAthlete: null, // ورزشکاری که مربی در حال ثبت برنامهٔ اوست
  planKind: 'training', // نوع برنامه: training یا nutrition
};

/* ---------------- helpers ---------------- */

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

async function API(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'content-type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    const err = new Error(data.error || `خطا در ارتباط با سرور (کد ${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// رقم‌های فارسی/عربی را به رقم انگلیسی تبدیل می‌کند (کیبورد فارسی روی موبایل)
function enDigits(value) {
  return String(value ?? '')
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
    .replace(/[^\d]/g, '');
}

function toast(message, kind = 'ok') {
  toastEl.textContent = message;
  toastEl.className = 'toast show ' + kind;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    toastEl.className = 'toast';
  }, 3600);
}

function fmtDate(value) {
  if (!value) return '';
  try {
    const d = new Date(String(value).replace(' ', 'T') + 'Z');
    return d.toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return value;
  }
}

// روز و ساعت‌های کلاس؛ اگر چند روز با یک ساعت باشند یکجا نشان داده می‌شوند
function classSchedules(c) {
  const list = Array.isArray(c.schedules) && c.schedules.length ? c.schedules : [{ weekday: c.weekday, time: c.time }];
  const byTime = new Map();
  for (const s of list) {
    const time = String(s.time || '');
    if (!byTime.has(time)) byTime.set(time, []);
    byTime.get(time).push(WEEKDAYS[Number(s.weekday)] || '');
  }
  return [...byTime].map(([time, days]) => `${days.join('، ')} ساعت ${time}`).join(' · ');
}

/* ---------------- تاریخ شمسی (تقویم جلالی) ---------------- */

const J_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const faNum = (v) => String(v ?? '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
const jdiv = (a, b) => ~~(a / b);
const jmod = (a, b) => a - ~~(a / b) * b;

// تبدیل سال شمسی به مبدأ میلادی (الگوریتم استاندارد jalaali)
function jalCal(jy, withoutLeap) {
  const breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  const bl = breaks.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = breaks[0];
  let jm = 0;
  let jump = 0;
  if (jy < jp || jy >= breaks[bl - 1]) return { leap: 0, gy, march: 20 };
  for (let i = 1; i < bl; i += 1) {
    jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + jdiv(jump, 33) * 8 + jdiv(jmod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ = leapJ + jdiv(n, 33) * 8 + jdiv(jmod(n, 33) + 3, 4);
  if (jmod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = jdiv(gy, 4) - jdiv((jdiv(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  let leap = 0;
  if (!withoutLeap) {
    if (jump - n < 6) n = n - jump + jdiv(jump + 4, 33) * 33;
    leap = jmod(jmod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
  }
  return { leap, gy, march };
}

function g2d(gy, gm, gd) {
  let d = jdiv((gy + jdiv(gm - 8, 6) + 100100) * 1461, 4) + jdiv(153 * jmod(gm + 9, 12) + 2, 5) + gd - 34840408;
  d = d - jdiv(jdiv(gy + 100100 + jdiv(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn) {
  let j = 4 * jdn + 139361631;
  j = j + jdiv(jdiv(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = jdiv(jmod(j, 1461), 4) * 5 + 308;
  const gd = jdiv(jmod(i, 153), 5) + 1;
  const gm = jmod(jdiv(i, 153), 12) + 1;
  const gy = jdiv(j, 1461) - 100100 + jdiv(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy, jm, jd) {
  const r = jalCal(jy, true);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - jdiv(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn) {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy, false);
  const jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;
  let jm;
  let jd;
  if (k >= 0) {
    if (k <= 185) {
      jm = 1 + jdiv(k, 31);
      jd = jmod(k, 31) + 1;
      return { jy, jm, jd };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  jm = 7 + jdiv(k, 30);
  jd = jmod(k, 30) + 1;
  return { jy, jm, jd };
}

function isoToJalali(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return null;
  return d2j(g2d(Number(m[1]), Number(m[2]), Number(m[3])));
}

function jalaliToIso(jy, jm, jd) {
  const { gy, gm, gd } = d2g(j2d(jy, jm, jd));
  return `${gy}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`;
}

function jalaliMonthLength(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return jalCal(jy, false).leap === 0 ? 30 : 29;
}

// تاریخ شمسی خوانا: «۵ آذر ۱۴۰۵»
function jalaliLabel(iso) {
  const j = isoToJalali(iso);
  return j ? `${faNum(j.jd)} ${J_MONTHS[j.jm - 1]} ${faNum(j.jy)}` : '';
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// تاریخ جلسات (YYYY-MM-DD) به تاریخ شمسی کوتاه
function faDate(iso) {
  try {
    return new Date(iso + 'T12:00:00Z').toLocaleDateString('fa-IR', { month: 'long', day: 'numeric' });
  } catch {
    return iso;
  }
}

function faFullDate(iso) {
  try {
    return new Date(iso + 'T12:00:00Z').toLocaleDateString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' });
  } catch {
    return iso;
  }
}

function datesLine(c, max = 8) {
  const all = Array.isArray(c.sessionDates) ? c.sessionDates : [];
  const shown = all.slice(0, max).map(faDate);
  const rest = all.length - shown.length;
  return shown.join(' <span class="sep">·</span> ') + (rest > 0 ? ` <span class="more">+${rest} جلسهٔ دیگر</span>` : '');
}

// نام روز هفتهٔ یک تاریخ (YYYY-MM-DD)
function faWeekday(iso) {
  try {
    const wd = (new Date(iso + 'T12:00:00Z').getUTCDay() + 1) % 7;
    return WEEKDAYS[wd] || '';
  } catch {
    return '';
  }
}

// کاشی آماری قابل کلیک: یا به صفحهٔ جزئیات می‌رود یا به بخش همان صفحه اسکرول می‌کند
function tile(icon, value, label, target) {
  const attr = target.goto ? `data-goto="${target.goto}"` : `data-scroll="${target.scroll}"`;
  return `<button type="button" class="stat" ${attr}>
    <span class="ic">${icon}</span>
    <div><b>${value}</b><small>${label}</small></div>
    <span class="chev">‹</span>
  </button>`;
}

function subHead(title, meta = '') {
  return `<div class="sub-head">
    <button type="button" class="btn ghost small" data-back>بازگشت به پنل</button>
    <div class="sub-title">
      <h2 class="page-title">${esc(title)}</h2>
      ${meta ? `<span class="hint">${esc(meta)}</span>` : ''}
    </div>
  </div>`;
}

/* ---------------- ناوبری و دکمهٔ بازگشت دستگاه ---------------- */

// وضعیتی که با هر گام ناوبری در تاریخچهٔ مرورگر ذخیره می‌شود
function navSnapshot() {
  return {
    sub: state.sub,
    classId: state.classId,
    planAthlete: state.planAthlete,
    planKind: state.planKind,
  };
}

function applyNav(target) {
  const s = target && typeof target === 'object' ? target : {};
  state.sub = s.sub || null;
  state.classId = s.classId ?? null;
  state.planAthlete = s.planAthlete ?? null;
  state.planKind = s.planKind === 'nutrition' ? 'nutrition' : 'training';
}

// رفتن به یک صفحهٔ داخلی؛ یک گام در تاریخچه ثبت می‌شود تا «بک» گوشی/مرورگر
// به مرحلهٔ قبل برگردد و از برنامه خارج نشود.
function goTo(view) {
  Object.assign(state, view);
  history.pushState(navSnapshot(), '');
  if (state.me) renderDashboard();
  else renderAuth();
}

function goBack() {
  if (history.state && typeof history.state === 'object' && 'sub' in history.state) {
    history.back();
    return;
  }
  state.sub = null;
  state.classId = null;
  state.planAthlete = null;
  history.replaceState(navSnapshot(), '');
  renderDashboard();
}

// بستن پنل پروفایل خودش یک گام تاریخچه مصرف می‌کند؛ آن گام نباید صفحه را از نو بسازد
let skipPop = false;

window.addEventListener('popstate', (event) => {
  if (skipPop) {
    skipPop = false;
    return;
  }
  const target = event.state && typeof event.state === 'object' ? event.state : { sub: null };
  // اگر پنل پروفایل باز است، بازگشت فقط همان را می‌بندد
  const sheet = document.getElementById('profileSheet');
  if (sheet && !sheet.hidden && !target.sheet) {
    sheet.hidden = true;
    document.body.classList.remove('sheet-open');
    return;
  }
  if (!state.me) {
    renderAuth();
    return;
  }
  applyNav(target);
  renderDashboard();
});

function bindNav(root) {
  root.querySelectorAll('[data-back]').forEach((b) => {
    b.onclick = () => goBack();
  });
  root.querySelectorAll('[data-goto]').forEach((b) => {
    b.onclick = () => goTo({ sub: b.dataset.goto });
  });
  root.querySelectorAll('[data-goto-class]').forEach((b) => {
    b.onclick = () => goTo({ classId: Number(b.dataset.class), sub: b.dataset.gotoClass });
  });
  root.querySelectorAll('[data-class-pick]').forEach((b) => {
    b.onclick = () => goTo({ classId: Number(b.dataset.classPick) });
  });
  root.querySelectorAll('[data-plan]').forEach((b) => {
    b.onclick = () =>
      goTo({
        planAthlete: Number(b.dataset.plan),
        planKind: b.dataset.planKind === 'nutrition' ? 'nutrition' : 'training',
        sub: 'coach-plan',
      });
  });
  root.querySelectorAll('[data-scroll]').forEach((b) => {
    b.onclick = () => {
      const target = document.querySelector(b.dataset.scroll);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  });
}

// جعبهٔ «جلسات باقی‌مانده» با تاریخ تک‌تک جلسات آینده
function sessionsBox(c) {
  const total = Number(c.sessions) || 0;
  const remaining = c.remainingSessions == null ? total : Number(c.remainingSessions);
  const dates = Array.isArray(c.sessionDates) ? c.sessionDates : [];
  return `<div class="sessions">
    <div class="sessions-head"><b>${remaining}</b> جلسهٔ باقی‌مانده از ${total} جلسه</div>
    ${
      dates.length
        ? `<div class="session-dates">${datesLine(c)}</div>`
        : '<div class="session-dates">جلسه‌ای برای آینده باقی نمانده است.</div>'
    }
  </div>`;
}

/* ---------------- shell ---------------- */

const APP_VERSION = '۱.۰۳';

function shell(content) {
  const u = state.me.user;
  const g = state.me.gym;
  const initial = (u.name || '؟').trim().charAt(0);
  return `
  <header class="topbar">
    <div class="logo-row"><span class="logo-sm">🏋️</span><b>جیم‌ست</b></div>
    <button class="avatar-btn" id="profileBtn" aria-label="پروفایل و حساب من">${esc(initial)}</button>
  </header>
  <main class="wrap">${content}</main>

  <div class="sheet-backdrop" id="profileSheet" hidden>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="پروفایل من">
      <div class="sheet-head">
        <div class="avatar-lg">${esc(initial)}</div>
        <div class="sheet-id">
          <b>${esc(u.name)}</b>
          <span class="badge soft">${ROLE_LABEL[u.role]}</span>
        </div>
        <button class="sheet-x" id="profileClose" aria-label="بستن">✕</button>
      </div>

      <div class="kv">
        <div class="kv-row"><span>شماره موبایل</span><b dir="ltr">${faNum(esc(u.phone))}</b></div>
        <div class="kv-row"><span>باشگاه</span><b>${esc(g.name)}</b></div>
        <div class="kv-row"><span>کد باشگاه</span><b>${esc(g.code)}</b></div>
        <div class="kv-row"><span>نقش</span><b>${ROLE_LABEL[u.role]}</b></div>
      </div>

      <button class="sheet-item" id="aboutBtn" aria-expanded="false">
        <span>درباره ما</span><span class="chev">›</span>
      </button>
      <div class="about-box" id="aboutBox" hidden>
        <b>جیم‌ست</b>
        <p>مدیریت یکپارچهٔ باشگاه، مربی و ورزشکار</p>
        <div class="about-ver">نسخهٔ ${APP_VERSION}</div>
      </div>

      <button class="btn ghost sheet-logout" id="logoutBtn">خروج از حساب</button>
    </div>
  </div>`;
}

function bindShell() {
  const sheet = $('#profileSheet');
  const aboutBox = $('#aboutBox');
  const aboutBtn = $('#aboutBtn');
  const openSheet = () => {
    sheet.hidden = false;
    document.body.classList.add('sheet-open');
    // یک گام تاریخچه تا «بک» گوشی/مرورگر همین پنل را ببندد
    history.pushState({ ...navSnapshot(), sheet: true }, '');
  };
  const closeSheet = () => {
    sheet.hidden = true;
    document.body.classList.remove('sheet-open');
    if (history.state && history.state.sheet) {
      skipPop = true;
      history.back();
    }
  };

  $('#profileBtn').onclick = openSheet;
  $('#profileClose').onclick = closeSheet;
  sheet.onclick = (e) => {
    if (e.target === sheet) closeSheet();
  };

  aboutBtn.onclick = () => {
    const show = aboutBox.hidden;
    aboutBox.hidden = !show;
    aboutBtn.classList.toggle('open', show);
    aboutBtn.setAttribute('aria-expanded', String(show));
  };

  const btn = $('#logoutBtn');
  if (btn) {
    btn.onclick = async () => {
      try {
        await API('/auth/logout', { method: 'POST' });
      } catch {
        /* ignore */
      }
      state.me = null;
      state.sub = null;
      state.classId = null;
      state.planAthlete = null;
      state.tab = 'login';
      closeSheet();
      history.replaceState({ sub: null }, '');
      renderAuth();
    };
  }
  bindNav(app);
  // صفحهٔ فعلی در تاریخچه ثبت می‌شود تا مبدأ گام‌های بعدی درست باشد
  history.replaceState(navSnapshot(), '');
}

/* ---------------- auth screen ---------------- */

function renderAuth() {
  app.innerHTML = `
  <div class="auth">
    <div class="brand">
      <div class="logo">🏋️</div>
      <h1>جیم‌ست</h1>
      <p>مدیریت یکپارچهٔ باشگاه، مربی و ورزشکار</p>
    </div>

    <div class="card">
      <div class="seg">
        <button data-tab="login" class="${state.tab === 'login' ? 'on' : ''}">ورود</button>
        <button data-tab="register" class="${state.tab === 'register' ? 'on' : ''}">ثبت‌نام</button>
      </div>
      ${state.tab === 'login' ? loginForm() : registerForm()}
    </div>
  </div>`;

  $$('[data-tab]').forEach((b) => {
    b.onclick = () => {
      state.tab = b.dataset.tab;
      renderAuth();
    };
  });

  if (state.tab === 'login') bindLogin();
  else bindRegister();
}

function phonePassFields() {
  return `
    <div class="field">
      <label for="fPhone">شماره موبایل</label>
      <input id="fPhone" inputmode="numeric" autocomplete="tel" placeholder="09121234567" required>
    </div>
    <div class="field">
      <label for="fPass">رمز ۴ رقمی</label>
      <input id="fPass" type="password" inputmode="numeric" maxlength="4" placeholder="••••" required>
    </div>`;
}

function loginForm() {
  return `
  <form class="form" id="loginForm">
    <div class="field">
      <label for="loginPhone">شماره موبایل</label>
      <input id="loginPhone" inputmode="numeric" autocomplete="tel" placeholder="09xxxxxxxxx" required>
    </div>
    <div class="field">
      <label for="loginPass">رمز ۴ رقمی</label>
      <input id="loginPass" type="password" inputmode="numeric" maxlength="4" placeholder="••••" required>
    </div>
    <button class="btn" type="submit">ورود به حساب</button>
  </form>`;
}

function bindLogin() {
  const form = $('#loginForm');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const me = await API('/auth/login', {
        method: 'POST',
        body: { phone: enDigits($('#loginPhone').value), password: enDigits($('#loginPass').value) },
      });
      state.me = me;
      toast('خوش آمدید ' + me.user.name);
      await renderDashboard();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  };
}

function registerForm() {
  const role = state.reg.role || 'manager';
  return `
  <div class="roles">
    ${[
      ['manager', 'مدیر باشگاه'],
      ['coach', 'مربی'],
      ['athlete', 'ورزشکار'],
    ]
      .map(([key, label]) => `<button type="button" data-role="${key}" class="${role === key ? 'on' : ''}">${label}</button>`)
      .join('')}
  </div>
  <form class="form" id="regForm">
    ${role === 'manager' ? managerFields() : role === 'coach' ? coachFields() : athleteFields()}
    <button class="btn" type="submit" id="regSubmit">ساخت حساب</button>
    <div class="hint" id="regHint"></div>
  </form>`;
}

function managerFields() {
  return `
    <div class="field"><label for="fName">نام و نام خانوادگی مدیر</label>
      <input id="fName" required placeholder="مثلاً علی رضایی"></div>
    <div class="field"><label for="fGymName">نام باشگاه</label>
      <input id="fGymName" required placeholder="باشگاه جیم‌فیت"></div>
    <div class="field"><label for="fAddress">آدرس باشگاه</label>
      <input id="fAddress" required placeholder="شهر، خیابان، پلاک"></div>
    <div class="field"><label for="fGymPhone">تلفن باشگاه</label>
      <input id="fGymPhone" inputmode="tel" required placeholder="02188887777"></div>
    <div class="field"><label for="fCode">نام اختصاری باشگاه (یکتا)</label>
      <input id="fCode" required placeholder="GYMFIT" autocapitalize="characters" style="direction:ltr;text-align:left">
      <div class="hint">مربی‌ها و ورزشکارها با همین کد باشگاه شما را پیدا می‌کنند. به حروف بزرگ/کوچک و فاصله حساس نیست.</div>
    </div>
    ${phonePassFields()}`;
}

function gymSearchBlock() {
  return `
    <div class="field">
      <span class="lbl">انتخاب باشگاه</span>
      <input id="gymSearch" placeholder="نام اختصاری باشگاه را بنویسید… (مثلاً GYMFIT)" autocomplete="off" style="direction:ltr;text-align:left">
      <div class="results" id="gymResults"></div>
      <div id="gymChosen" hidden></div>
      <div class="hint">فقط باشگاه‌هایی نمایش داده می‌شوند که نام اختصاری‌شان با عبارت شما مطابقت دارد.</div>
    </div>`;
}

function coachFields() {
  return `
    <div class="field"><label for="fName">نام و نام خانوادگی مربی</label>
      <input id="fName" required placeholder="مثلاً سارا محمدی"></div>
    ${phonePassFields()}
    ${gymSearchBlock()}
    <div class="field">
      <span class="lbl">رشته‌های ورزشی که تدریس می‌کنید (چندتایی)</span>
      <div class="sports" id="sportChips"></div>
      <div class="hint" id="sportChipsHint">ابتدا نام اختصاری باشگاه را انتخاب کنید تا رشته‌های تعریف‌شدهٔ همان باشگاه نمایش داده شود.</div>
    </div>`;
}

function athleteFields() {
  return `
    <div class="field"><label for="fName">نام و نام خانوادگی ورزشکار</label>
      <input id="fName" required placeholder="مثلاً مهدی احمدی"></div>
    ${phonePassFields()}
    ${gymSearchBlock()}
    <div class="field">
      <span class="lbl">انتخاب مربی</span>
      <div class="results" id="coachOptions"><div class="hint">ابتدا باشگاه را انتخاب کنید.</div></div>
    </div>
    <div class="field">
      <span class="lbl">انتخاب کلاس و ثبت‌نام</span>
      <div class="results" id="classOptions"><div class="hint">ابتدا مربی را انتخاب کنید.</div></div>
    </div>`;
}

function bindRegister() {
  const role = state.reg.role || 'manager';

  $$('[data-role]').forEach((b) => {
    b.onclick = () => {
      state.reg = { role: b.dataset.role };
      renderAuth();
    };
  });

  if (role !== 'manager') {
    bindGymSearch(role === 'athlete' ? onGymPickedForAthlete : onGymPickedForCoach);
  }

  if (role === 'coach') {
    // رشته‌ها بعد از انتخاب باشگاه ساخته می‌شوند، پس کلیک روی خود ظرف شنیده می‌شود
    $('#sportChips').onclick = (e) => {
      const chip = e.target.closest('.sport');
      if (!chip) return;
      state.reg.sports = state.reg.sports || [];
      const s = chip.dataset.sport;
      state.reg.sports = state.reg.sports.includes(s)
        ? state.reg.sports.filter((x) => x !== s)
        : [...state.reg.sports, s];
      chip.classList.toggle('on');
    };
  }

  $('#regForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#regSubmit');
    btn.disabled = true;
    try {
      let me;
      if (role === 'manager') {
        me = await API('/auth/register-manager', {
          method: 'POST',
          body: {
            name: $('#fName').value,
            gymName: $('#fGymName').value,
            address: $('#fAddress').value,
            gymPhone: enDigits($('#fGymPhone').value),
            code: $('#fCode').value,
            phone: enDigits($('#fPhone').value),
            password: enDigits($('#fPass').value),
          },
        });
      } else if (role === 'coach') {
        if (!state.reg.gym) throw new Error('باشگاه خود را از لیست انتخاب کنید');
        if (!(state.reg.sports || []).length) throw new Error('حداقل یک رشتهٔ ورزشی انتخاب کنید');
        me = await API('/auth/register-coach', {
          method: 'POST',
          body: {
            name: $('#fName').value,
            phone: enDigits($('#fPhone').value),
            password: enDigits($('#fPass').value),
            gymCode: state.reg.gym.code,
            sports: state.reg.sports,
          },
        });
      } else {
        if (!state.reg.gym) throw new Error('باشگاه خود را از لیست انتخاب کنید');
        if (!state.reg.coach) throw new Error('مربی خود را انتخاب کنید');
        if (!state.reg.klass) throw new Error('کلاس مورد نظر را انتخاب کنید');
        me = await API('/auth/register-athlete', {
          method: 'POST',
          body: {
            name: $('#fName').value,
            phone: enDigits($('#fPhone').value),
            password: enDigits($('#fPass').value),
            gymCode: state.reg.gym.code,
            coachId: state.reg.coach.id,
            classId: state.reg.klass.id,
          },
        });
      }
      state.me = me;
      toast('حساب شما ساخته شد؛ خوش آمدید ' + me.user.name);
      await renderDashboard();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  };
}

function bindGymSearch(onSelect) {
  const input = $('#gymSearch');
  const results = $('#gymResults');
  const chosen = $('#gymChosen');
  if (!input) return;

  let list = [];
  let timer = null;
  let seq = 0;

  const paint = (gyms) => {
    list = gyms;
    results.innerHTML = gyms.length
      ? gyms
          .map(
            (g, i) =>
              `<button type="button" class="result" data-i="${i}"><b>${esc(g.code)}</b><span>${esc(g.name)}</span></button>`,
          )
          .join('')
      : '<div class="hint block">باشگاهی با این نام اختصاری پیدا نشد.</div>';
  };

  const load = async () => {
    const my = ++seq;
    try {
      const data = await API('/public/gyms?q=' + encodeURIComponent(input.value.trim()));
      if (my !== seq) return; // پاسخ قدیمی نباید نتیجهٔ جدید را بازنویسی کند
      paint(data.gyms || []);
    } catch (err) {
      if (my !== seq) return;
      results.innerHTML = `<div class="hint block">${esc(err.message)}</div>`;
    }
  };

  input.oninput = () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) {
      seq += 1; // پاسخ‌های قبلی نباید نتیجهٔ جدید را بازنویسی کنند
      list = [];
      results.innerHTML = q ? '<div class="hint block">حداقل دو نویسه از نام اختصاری باشگاه را بنویسید.</div>' : '';
      return;
    }
    timer = setTimeout(load, 200);
  };

  results.onclick = (e) => {
    const btn = e.target.closest('.result');
    if (!btn) return;
    const gym = list[Number(btn.dataset.i)];
    if (!gym) return;
    state.reg.gym = gym;
    input.value = `${gym.code} — ${gym.name}`;
    results.innerHTML = '';
    chosen.hidden = false;
    chosen.innerHTML = `<span class="chip">✓ ${esc(gym.code)} — ${esc(gym.name)}</span>`;
    if (onSelect) onSelect(gym);
  };
}

async function onGymPickedForCoach(gym) {
  const box = $('#sportChips');
  const hint = $('#sportChipsHint');
  state.reg.sports = [];
  box.innerHTML = '<div class="hint">در حال خواندن رشته‌های باشگاه از سرور…</div>';
  try {
    const data = await API(`/public/gyms/${gym.id}/sports`);
    if (!data.sports.length) {
      box.innerHTML = '';
      hint.textContent = 'مدیر این باشگاه هنوز رشتهٔ ورزشی تعریف نکرده است؛ بعد از تعریف می‌توانید ثبت‌نام کنید.';
      return;
    }
    box.innerHTML = data.sports
      .map((s) => `<button type="button" class="sport" data-sport="${esc(s.name)}">${esc(s.name)}</button>`)
      .join('');
    hint.textContent = 'فقط رشته‌هایی نمایش داده می‌شوند که مدیر همین باشگاه تعریف کرده است.';
  } catch (err) {
    box.innerHTML = `<div class="hint block">${esc(err.message)}</div>`;
  }
}

async function onGymPickedForAthlete(gym) {
  const box = $('#coachOptions');
  const classBox = $('#classOptions');
  state.reg.coach = null;
  state.reg.klass = null;
  classBox.innerHTML = '<div class="hint">ابتدا مربی را انتخاب کنید.</div>';
  box.innerHTML = '<div class="hint">در حال خواندن مربیان از سرور…</div>';
  try {
    const data = await API(`/public/gyms/${gym.id}/coaches`);
    if (!data.coaches.length) {
      box.innerHTML = '<div class="hint block">این باشگاه هنوز مربی‌ای ندارد.</div>';
      return;
    }
    box.innerHTML = data.coaches
      .map(
        (c) =>
          `<button type="button" class="result" data-coach="${c.id}">
             <b style="direction:rtl">${esc(c.name)}</b>
             <span>${esc(c.sports || 'بدون رشته')} · ${c.classes} کلاس</span>
           </button>`,
      )
      .join('');
    box.onclick = (e) => {
      const btn = e.target.closest('[data-coach]');
      if (!btn) return;
      box.querySelectorAll('.result').forEach((x) => x.classList.remove('selected'));
      btn.classList.add('selected');
      const coach = data.coaches.find((c) => String(c.id) === btn.dataset.coach);
      state.reg.coach = coach;
      const currentGym = state.reg.gym;
      loadClasses(coach, currentGym);
    };
  } catch (err) {
    box.innerHTML = `<div class="hint block">${esc(err.message)}</div>`;
  }
  void classBox;
}

async function loadClasses(coach, gym) {
  const box = $('#classOptions');
  state.reg.klass = null;
  box.innerHTML = '<div class="hint">در حال خواندن کلاس‌ها از سرور…</div>';
  try {
    const data = await API(`/public/coaches/${coach.id}/classes`);
    if (!data.classes.length) {
      box.innerHTML = '<div class="hint block">این مربی هنوز کلاسی نساخته است.</div>';
      return;
    }
    box.innerHTML = data.classes
      .map((c) => {
        const full = c.enrolled >= c.capacity;
        return `<button type="button" class="result" data-class="${c.id}" ${full ? 'disabled' : ''}>
          <b style="direction:rtl">${esc(c.name)}</b>
          <span>${classSchedules(c)} · ${c.enrolled}/${c.capacity} ورزشکار${full ? ' — ظرفیت پر' : ''}</span>
        </button>`;
      })
      .join('');
    box.onclick = (e) => {
      const btn = e.target.closest('[data-class]');
      if (!btn || btn.disabled) return;
      box.querySelectorAll('.result').forEach((x) => x.classList.remove('selected'));
      btn.classList.add('selected');
      state.reg.klass = data.classes.find((c) => String(c.id) === btn.dataset.class);
    };
  } catch (err) {
    box.innerHTML = `<div class="hint block">${esc(err.message)}</div>`;
  }
  void gym;
}

/* ---------------- shared rows ---------------- */

function classRow(c) {
  return `
  <div class="row">
    <div class="row-main">
      <b>${esc(c.name)}</b>
      <span class="sub">${esc(c.sport)} · ${esc(classSchedules(c))}${
        c.coach_name ? ' · مربی: ' + esc(c.coach_name) : ''
      }</span>
    </div>
    <div class="row-side">
      <span class="pill">${c.enrolled}/${c.capacity} ورزشکار</span>
      <span class="pill soft">${c.sessions} جلسه</span>
    </div>
  </div>`;
}

function classPeriod(c) {
  if (!c.start_date && !c.end_date) return '';
  return `${c.start_date ? faFullDate(c.start_date) : '—'} تا ${c.end_date ? faFullDate(c.end_date) : '—'}`;
}

function coachClassRow(c) {
  const period = classPeriod(c);
  return `
  <div class="row class-row">
    <div class="row-main">
      <b>${esc(c.name)}</b>
      <span class="sub">${esc(c.sport)} · ${esc(classSchedules(c))}</span>
      ${period ? `<span class="sub">دوره: ${esc(period)}</span>` : ''}
      ${sessionsBox(c)}
    </div>
    <div class="row-side">
      <span class="pill">${c.enrolled}/${c.capacity} ورزشکار</span>
      <div class="row-actions">
        <button class="btn ghost small" data-edit-class="${c.id}">ویرایش</button>
        <button class="btn danger small" data-del-class="${c.id}">حذف</button>
      </div>
    </div>
  </div>`;
}

function requestRow(r, canDecide) {
  const st = STATUS[r.status] || STATUS.pending;
  const route =
    r.type === 'transfer'
      ? `جلسهٔ <b>${r.from_session ? faDate(r.from_session) : '—'}</b> از «${esc(r.from_class)}»
         به جلسهٔ <b>${r.to_session ? faDate(r.to_session) : '—'}</b> از «${esc(r.to_class || '—')}»`
      : `لغو ثبت‌نام در «${esc(r.from_class)}»`;
  return `
  <div class="req">
    <div class="req-head">
      <b>${esc(r.athlete_name)}</b>
      <span class="badge ${st.cls}">${st.label}</span>
    </div>
    <div class="req-body">
      <span class="tag">${r.type === 'transfer' ? 'جابجایی یک جلسه' : 'لغو'}</span>
      <span>${route}</span>
    </div>
    <div class="meta">مربی: ${esc(r.coach_name)} · ${fmtDate(r.created_at)}</div>
    ${r.athlete_note ? `<div class="note">توضیح ورزشکار: ${esc(r.athlete_note)}</div>` : ''}
    ${r.note ? `<div class="note">توضیح مربی: ${esc(r.note)}</div>` : ''}
    ${
      canDecide && r.status === 'pending'
        ? `<textarea class="note-input" data-note="${r.id}" rows="2" placeholder="توضیح اختیاری برای ورزشکار…"></textarea>
           <div class="actions">
             <button class="btn ok small" data-approve="${r.id}">تأیید</button>
             <button class="btn danger small" data-reject="${r.id}">رد</button>
           </div>`
        : ''
    }
  </div>`;
}

function requestActions(container, after) {
  container.querySelectorAll('[data-approve]').forEach((btn) => {
    btn.onclick = () => decide(btn.dataset.approve, 'approve', after);
  });
  container.querySelectorAll('[data-reject]').forEach((btn) => {
    btn.onclick = () => decide(btn.dataset.reject, 'reject', after);
  });
}

async function decide(id, action, after) {
  const noteEl = document.querySelector(`[data-note="${id}"]`);
  const note = noteEl ? noteEl.value : '';
  try {
    await API(`/coach/requests/${id}/decision`, { method: 'POST', body: { action, note } });
    toast(action === 'approve' ? 'درخواست تأیید شد' : 'درخواست رد شد');
    await after();
  } catch (err) {
    toast(err.message, 'err');
  }
}

/* ---------------- dashboards ---------------- */

async function renderDashboard() {
  if (!state.me) {
    state.sub = null;
    return renderAuth();
  }
  try {
    const role = state.me.user.role;
    if (role === 'manager') await renderManager();
    else if (role === 'coach') await renderCoach();
    else await renderAthlete();
  } catch (err) {
    if (err.status === 401) {
      state.me = null;
      renderAuth();
      toast('نشست شما منقضی شد؛ دوباره وارد شوید', 'err');
      return;
    }
    toast(err.message, 'err');
  }
}

function managerCoachRow(c) {
  return `
  <div class="row">
    <div class="row-main"><b>${esc(c.name)}</b>
      <span class="sub">${esc(c.sports || 'بدون رشته')} · ${esc(c.phone)}</span></div>
    <div class="row-side"><span class="pill">${c.classes} کلاس</span><span class="pill soft">${c.athletes} ورزشکار</span></div>
  </div>`;
}

function managerSportRow(t) {
  return `
  <div class="row">
    <div class="row-main"><b>${esc(t.name)}</b>
      <span class="sub">${t.used} کلاس در این رشته</span></div>
    <div class="row-side">
      <button class="btn danger small" data-del-sport="${t.id}">حذف</button>
    </div>
  </div>`;
}

function managerAthleteRow(a) {
  return `
  <div class="row">
    <div class="row-main"><b>${esc(a.name)}</b>
      <span class="sub">${esc(a.phone)}${a.class_name ? ' · ' + esc(a.class_name) + ' · مربی: ' + esc(a.coach_name || '—') : ' · بدون کلاس'}</span></div>
  </div>`;
}

async function renderManager() {
  const d = await API('/manager/overview');

  // صفحهٔ «رشته‌های ورزشی»: مدیر رشته‌های باشگاه را آزادانه تعریف می‌کند
  if (state.sub === 'mgr-sports') {
    const t = await API('/manager/sports');
    app.innerHTML = shell(`
      ${subHead('رشته‌های ورزشی باشگاه', `${t.sports.length} رشته`) }
      <section class="panel">
        <h3>افزودن رشتهٔ ورزشی</h3>
        <form class="form grid" id="sportForm">
          <label>رشتهٔ ورزشی<input id="sportName" required maxlength="40" placeholder="مثلاً بدنسازی، یوگا، والیبال ساحلی"></label>
          <button class="btn full" type="submit">افزودن رشته</button>
          <div class="full hint">هر نامی که می‌خواهید بنویسید؛ لیست ثابتی وجود ندارد. همین رشته‌ها در فرم ثبت‌نام مربی و فرم ساخت کلاس مربیان باشگاه نمایش داده می‌شود.</div>
        </form>
      </section>
      <section class="panel">
        <h3>رشته‌های تعریف‌شده (${t.sports.length})</h3>
        ${
          t.sports.length
            ? t.sports.map(managerSportRow).join('')
            : '<div class="hint block">هنوز رشته‌ای تعریف نشده است؛ اولین رشته را از فرم بالا اضافه کنید.</div>'
        }
      </section>`);
    bindShell();
    const form = $('#sportForm');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button[type=submit]');
      const name = $('#sportName').value.trim();
      btn.disabled = true;
      try {
        await API('/manager/sports', { method: 'POST', body: { name } });
        toast(`رشتهٔ «${name}» اضافه شد`);
        await renderManager();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
      }
    };
    app.querySelectorAll('[data-del-sport]').forEach((btn) => {
      btn.onclick = async () => {
        const item = t.sports.find((x) => String(x.id) === btn.dataset.delSport);
        if (!item) return;
        if (!confirm(`رشتهٔ «${item.name}» حذف شود؟`)) return;
        btn.disabled = true;
        try {
          await API(`/manager/sports/${item.id}`, { method: 'DELETE' });
          toast('رشته حذف شد');
          await renderManager();
        } catch (err) {
          toast(err.message, 'err');
          btn.disabled = false;
        }
      };
    });
    window.scrollTo({ top: 0 });
    return;
  }

  if (state.sub) {
    const pages = {
      'mgr-athletes': {
        title: 'ورزشکاران باشگاه',
        meta: `${d.athletes.length} ورزشکار`,
        body: d.athletes.length
          ? d.athletes.map(managerAthleteRow).join('')
          : '<div class="hint block">هنوز ورزشکاری ثبت‌نام نکرده است.</div>',
      },
      'mgr-coaches': {
        title: 'مربیان باشگاه',
        meta: `${d.coaches.length} مربی`,
        body: d.coaches.length
          ? d.coaches.map(managerCoachRow).join('')
          : '<div class="hint block">هنوز مربی‌ای ثبت‌نام نکرده است.</div>',
      },
      'mgr-classes': {
        title: 'همهٔ کلاس‌های باشگاه',
        meta: `${d.classes.length} کلاس`,
        body: d.classes.length ? d.classes.map(classRow).join('') : '<div class="hint block">کلاسی ساخته نشده است.</div>',
      },
      'mgr-today': {
        title: `کلاس‌های امروز (${WEEKDAYS[d.todayWeekday]})`,
        meta: `${d.today.length} کلاس`,
        body: d.today.length ? d.today.map(classRow).join('') : '<div class="hint block">امروز کلاسی برگزار نمی‌شود.</div>',
      },
      'mgr-requests': {
        title: 'درخواست‌های جابجایی و لغو',
        meta: `${d.counts.pending} در انتظار`,
        body: d.requests.length
          ? d.requests.map((r) => requestRow(r, false)).join('')
          : '<div class="hint block">درخواستی ثبت نشده است.</div>',
      },
    };
    const page = pages[state.sub];
    if (page) {
      app.innerHTML = shell(`${subHead(page.title, page.meta)}
        <section class="panel">${page.body}</section>`);
      bindShell();
      window.scrollTo({ top: 0 });
      return;
    }
    state.sub = null;
  }

  app.innerHTML = shell(`
    <h2 class="page-title">پنل مدیر باشگاه</h2>

    <section class="stats">
      ${tile('🏃', d.counts.athletes, 'ورزشکار', { goto: 'mgr-athletes' })}
      ${tile('🧑‍🏫', d.counts.coaches, 'مربی', { goto: 'mgr-coaches' })}
      ${tile('🗓', d.counts.classes, 'کلاس', { goto: 'mgr-classes' })}
      ${tile('🏷', d.counts.sports, 'رشتهٔ ورزشی', { goto: 'mgr-sports' })}
      ${tile('⏱', d.today.length, 'کلاس امروز', { goto: 'mgr-today' })}
      ${tile('📩', d.counts.pending, 'درخواست در انتظار', { goto: 'mgr-requests' })}
    </section>

    <div class="hint">برای دیدن جزئیات هر بخش روی کاشی آن بزنید.</div>
  `);
  bindShell();
}

async function renderCoach() {
  const d = await API('/coach/overview');
  const pending = d.requests.filter((r) => r.status === 'pending').length;

  // صفحهٔ «ورزشکاران من»: نام و شمارهٔ ورزشکاران کلاس‌های این مربی
  if (state.sub === 'coach-athletes') {
    app.innerHTML = shell(`
      ${subHead('ورزشکاران من', `${d.athletes.length} ورزشکار در کلاس‌های شما`)}
      <section class="panel">
        ${
          d.athletes.length
            ? d.athletes
                .map(
                  (a) => `
            <div class="athlete-item">
              <div class="row">
                <div class="row-main"><b>${esc(a.name)}</b>
                  <span class="sub">${esc(a.class_name || 'بدون کلاس')}</span></div>
                <div class="row-side"><a class="pill phone" dir="ltr" href="tel:${esc(a.phone)}">${esc(a.phone)}</a></div>
              </div>
              <div class="actions wrap-actions">
                <button type="button" class="btn ghost small" data-plan="${a.id}" data-plan-kind="training">برنامهٔ تمرین${a.training_body ? ' ✓' : ''}</button>
                <button type="button" class="btn ghost small" data-plan="${a.id}" data-plan-kind="nutrition">برنامهٔ تغذیه${a.nutrition_body ? ' ✓' : ''}</button>
              </div>
            </div>`,
                )
                .join('')
            : '<div class="hint block">هنوز ورزشکاری در کلاس‌های شما ثبت‌نام نکرده است.</div>'
        }
      </section>`);
    bindShell();
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «ثبت برنامهٔ تمرین/تغذیه» یک ورزشکار
  if (state.sub === 'coach-plan') {
    const athlete = d.athletes.find((a) => String(a.id) === String(state.planAthlete));
    if (!athlete) {
      state.sub = 'coach-athletes';
      return renderCoach();
    }
    const kind = state.planKind === 'nutrition' ? 'nutrition' : 'training';
    const label = kind === 'nutrition' ? 'برنامهٔ تغذیه' : 'برنامهٔ تمرین';
    const current = (kind === 'nutrition' ? athlete.nutrition_body : athlete.training_body) || '';
    const updated = kind === 'nutrition' ? athlete.nutrition_updated : athlete.training_updated;
    const placeholder =
      kind === 'nutrition'
        ? 'مثلاً:&#10;صبحانه — نان سنگک، پنیر و گردو&#10;ناهار — مرغ گریل با برنج&#10;میان‌وعده — میوه و ماست&#10;شام — ماهی و سبزیجات' +
          '&#10;نکته: روزی ۸ لیوان آب و مکمل طبق نظر مربی'
        : 'مثلاً:&#10;شنبه — سینه و جلو بازو&#10;دوشنبه — پا و شکم';
    app.innerHTML = shell(`
      ${subHead(label, `${athlete.name}${athlete.class_name ? ' — ' + athlete.class_name : ''}`)}
      <section class="panel">
        <form class="form" id="planForm">
          <label>متن ${label} برای ${esc(athlete.name)}
            <textarea id="planBody" rows="14" maxlength="20000" placeholder="${placeholder}">${esc(current)}</textarea>
          </label>
          <div class="hint">این متن با همان شکستن خط‌ها در بخش «برنامه‌های من» پنل ورزشکار نمایش داده می‌شود.</div>
          ${updated ? `<div class="hint">آخرین ذخیره: ${fmtDate(updated)}</div>` : ''}
          <div class="actions wrap-actions">
            <button class="btn" type="submit" id="planSave">ذخیرهٔ ${label}</button>
            <button class="btn ghost" type="button" id="planBack">بازگشت به ورزشکاران من</button>
          </div>
          <div class="hint">برای پاک کردن این برنامه، متن را خالی کنید و ذخیره بزنید.</div>
        </form>
      </section>`);
    bindShell();
    bindPlanForm(athlete, kind);
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «رشته‌های من»
  if (state.sub === 'coach-sports') {
    const rows = d.sports.map((s) => ({ sport: s, list: d.classes.filter((c) => c.sport === s) }));
    app.innerHTML = shell(`
      ${subHead('رشته‌های من', `${d.sports.length} رشته`)}
      <section class="panel">
        ${
          rows.length
            ? rows
                .map(
                  ({ sport, list }) => `
            <div class="row">
              <div class="row-main"><b>${esc(sport)}</b>
                <span class="sub">${list.length ? list.map((c) => esc(c.name)).join('، ') : 'کلاسی در این رشته نساخته‌اید'}</span></div>
              <div class="row-side"><span class="pill">${list.length} کلاس</span></div>
            </div>`,
                )
                .join('')
            : '<div class="hint block">رشته‌ای برای شما ثبت نشده است.</div>'
        }
      </section>`);
    bindShell();
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «کلاس‌های من»: فهرست کلاس‌ها + ساخت/ویرایش
  if (state.sub === 'coach-classes') {
    // همهٔ رشته‌هایی که مدیر باشگاه تعریف کرده (رشته‌های خود مربی اول فهرست می‌آید)
    const gymSportNames = (d.gymSports || []).map((g) => g.name);
    const mySports = gymSportNames.filter((s) => d.sports.includes(s));
    // رشتهٔ کلاس‌های قبلی هم قابل ویرایش بماند
    const sportOptions = [...new Set([...mySports, ...gymSportNames, ...d.classes.map((c) => c.sport)])];
    app.innerHTML = shell(`
      ${subHead('کلاس‌های من', `${d.classes.length} کلاس`)}
      <section class="panel" id="classFormPanel">
      <h3 id="classFormTitle">ساخت کلاس جدید</h3>
      <form class="form grid" id="classForm">
        <label>رشتهٔ ورزشی
          <select id="clsSport" required>
            ${
              sportOptions.length
                ? sportOptions.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')
                : '<option value="">(رشته‌ای توسط مدیر باشگاه تعریف نشده)</option>'
            }
          </select>
          <span class="hint">این فهرست همان رشته‌هایی است که مدیر باشگاه تعریف کرده است.</span>
        </label>
        <label>نام کلاس<input id="clsName" required maxlength="60" placeholder="مثلاً بدنسازی صبح"></label>
        <div class="full hint">نام کلاس را خودتان می‌نویسید؛ فقط رشته باید از فهرست مدیر باشگاه باشد.</div>
        <label>روزها و ساعت‌های کلاس (چند روز در هفته)
          <div class="slots" id="clsSlots"></div>
        </label>
        <div class="full">
          <button class="btn ghost small" type="button" id="addSlot">+ افزودن روز دیگر</button>
        </div>
        <label>تاریخ شروع دوره<input id="clsStart" type="text" readonly placeholder="انتخاب تاریخ شمسی"></label>
        <label>تاریخ پایان دوره<input id="clsEnd" type="text" readonly placeholder="انتخاب تاریخ شمسی"></label>
        <div class="full" id="jpWrap" hidden>
          <div class="jp" id="jp">
            <div class="jp-head">
              <button type="button" class="btn ghost small" data-jp-prev>‹</button>
              <b id="jpTitle"></b>
              <button type="button" class="btn ghost small" data-jp-next>›</button>
            </div>
            <div class="jp-grid jp-days-head">
              ${WEEKDAYS.map((w) => `<span>${w.slice(0, 1)}</span>`).join('')}
            </div>
            <div class="jp-grid" id="jpDays"></div>
            <div class="jp-actions">
              <button type="button" class="btn ghost small" data-jp-today>امروز</button>
              <button type="button" class="btn ghost small" data-jp-clear>پاک کردن تاریخ</button>
            </div>
          </div>
        </div>
        <div class="full hint">تاریخ شروع و پایان دوره اختیاری است؛ اگر خالی بماند جلسات از امروز محاسبه می‌شود.</div>
        <label>ظرفیت ورزشکار<input id="clsCapacity" type="number" min="1" max="200" value="12" required></label>
        <label>تعداد جلسات<input id="clsSessions" type="number" min="1" max="100" value="8" required></label>
        <button class="btn full" type="submit" id="clsSubmit">ساخت کلاس</button>
        <div class="full" id="clsCancelWrap" hidden>
          <button class="btn ghost small" type="button" id="clsCancel">انصراف از ویرایش</button>
        </div>
      </form>
      </section>

      <section class="panel" id="coachClasses">
        <h3>کلاس‌های من (${d.classes.length})</h3>
        ${d.classes.length ? d.classes.map(coachClassRow).join('') : '<div class="hint block">هنوز کلاسی نساخته‌اید.</div>'}
      </section>`);
    bindShell();
    bindClassForm(d);
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «درخواست‌ها»
  if (state.sub === 'coach-requests') {
    app.innerHTML = shell(`
      ${subHead('درخواست‌های ورزشکاران', `${pending} در انتظار بررسی`)}
      <section class="panel" id="coachRequests">
        ${
          d.requests.length
            ? d.requests.map((r) => requestRow(r, true)).join('')
            : '<div class="hint block">درخواستی برای کلاس‌های شما ثبت نشده است.</div>'
        }
      </section>`);
    bindShell();
    requestActions($('#coachRequests'), renderCoach);
    window.scrollTo({ top: 0 });
    return;
  }

  app.innerHTML = shell(`
    <h2 class="page-title">پنل مربی</h2>

    <section class="stats">
      ${tile('🏃', d.athletesCount, 'ورزشکار من', { goto: 'coach-athletes' })}
      ${tile('🗓', d.classes.length, 'کلاس من', { goto: 'coach-classes' })}
      ${tile('📩', pending, 'درخواست در انتظار', { goto: 'coach-requests' })}
      ${tile('🥇', d.sports.length, 'رشته', { goto: 'coach-sports' })}
    </section>

    <div class="hint">برای دیدن کلاس‌ها، ورزشکاران و درخواست‌ها روی کاشی هر بخش بزنید.</div>
  `);
  bindShell();
}

/* ----------------- ثبت برنامهٔ ورزشکار توسط مربی ----------------- */

function bindPlanForm(athlete, kind) {
  const form = $('#planForm');
  const bodyEl = $('#planBody');
  const back = $('#planBack');
  if (back) {
    back.onclick = () => goBack();
  }
  if (!form) return;

  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#planSave');
    btn.disabled = true;
    btn.textContent = 'در حال ذخیره…';
    try {
      const res = await API(`/coach/athletes/${athlete.id}/plans/${kind}`, {
        method: 'PUT',
        body: { body: bodyEl.value },
      });
      toast(res.cleared ? 'برنامه پاک شد' : 'برنامه ذخیره شد');
      state.sub = 'coach-athletes';
      history.replaceState(navSnapshot(), '');
      await renderDashboard();
    } catch (err) {
      toast(err.message || 'ذخیره نشد', 'bad');
      btn.disabled = false;
      btn.textContent = `ذخیرهٔ ${kind === 'nutrition' ? 'برنامهٔ تغذیه' : 'برنامهٔ تمرین'}`;
    }
  };
}

function bindClassForm(d) {
  const form = $('#classForm');
  const slotBox = $('#clsSlots');
  const nameEl = $('#clsName');
  const sportEl = $('#clsSport');
  const slots = [{ weekday: 0, time: '18:00' }];

  const paintSlots = () => {
    slotBox.innerHTML = slots
      .map(
        (s, i) => `
      <div class="slot-row">
        <select data-slot-day="${i}" aria-label="روز هفته">
          ${WEEKDAYS.map((w, j) => `<option value="${j}" ${Number(s.weekday) === j ? 'selected' : ''}>${w}</option>`).join('')}
        </select>
        <input data-slot-time="${i}" type="time" value="${esc(s.time)}" aria-label="ساعت" required>
        ${slots.length > 1 ? `<button type="button" class="btn ghost small" data-slot-remove="${i}">حذف</button>` : ''}
      </div>`,
      )
      .join('');
    slotBox.querySelectorAll('[data-slot-day]').forEach((el) => {
      el.onchange = () => {
        slots[Number(el.dataset.slotDay)].weekday = Number(el.value);
      };
    });
    slotBox.querySelectorAll('[data-slot-time]').forEach((el) => {
      el.onchange = () => {
        slots[Number(el.dataset.slotTime)].time = el.value;
      };
    });
    slotBox.querySelectorAll('[data-slot-remove]').forEach((btn) => {
      btn.onclick = () => {
        slots.splice(Number(btn.dataset.slotRemove), 1);
        paintSlots();
      };
    });
  };
  paintSlots();

  // ---- تقویم شمسی برای تاریخ شروع/پایان دوره ----
  const startEl = $('#clsStart');
  const endEl = $('#clsEnd');
  const jpWrap = $('#jpWrap');
  const jpDays = $('#jpDays');
  const jpTitle = $('#jpTitle');
  let pickerTarget = null;
  let view = null;

  const setPeriod = (el, iso) => {
    el.dataset.iso = iso || '';
    el.value = iso ? jalaliLabel(iso) : '';
  };
  const closePicker = () => {
    jpWrap.hidden = true;
    pickerTarget = null;
  };

  const chooseDay = (iso) => {
    if (pickerTarget === 'end') {
      if (startEl.dataset.iso && iso < startEl.dataset.iso) {
        toast('تاریخ پایان نباید قبل از شروع دوره باشد', 'err');
        return;
      }
      setPeriod(endEl, iso);
    } else {
      setPeriod(startEl, iso);
      if (endEl.dataset.iso && endEl.dataset.iso < iso) {
        setPeriod(endEl, '');
        toast('تاریخ پایان پاک شد چون قبل از شروع بود', 'err');
      }
    }
    closePicker();
  };

  const paintPicker = () => {
    jpTitle.textContent = `${J_MONTHS[view.jm - 1]} ${faNum(view.jy)}`;
    const selected = pickerTarget === 'end' ? endEl.dataset.iso : startEl.dataset.iso;
    const today = todayIso();
    const offset = (new Date(jalaliToIso(view.jy, view.jm, 1) + 'T12:00:00Z').getUTCDay() + 1) % 7;
    const cells = [];
    for (let i = 0; i < offset; i += 1) cells.push('<span></span>');
    for (let d = 1; d <= jalaliMonthLength(view.jy, view.jm); d += 1) {
      const iso = jalaliToIso(view.jy, view.jm, d);
      cells.push(
        `<button type="button" class="jp-day${iso === selected ? ' sel' : ''}${iso === today ? ' today' : ''}" data-jp-day="${iso}">${faNum(d)}</button>`,
      );
    }
    jpDays.innerHTML = cells.join('');
    jpDays.querySelectorAll('[data-jp-day]').forEach((b) => {
      b.onclick = () => chooseDay(b.dataset.jpDay);
    });
  };

  const openPicker = (which) => {
    if (!jpWrap.hidden && pickerTarget === which) {
      closePicker();
      return;
    }
    pickerTarget = which;
    const j = isoToJalali((which === 'end' ? endEl : startEl).dataset.iso) || isoToJalali(todayIso());
    view = { jy: j.jy, jm: j.jm };
    jpWrap.hidden = false;
    paintPicker();
  };

  startEl.onclick = () => openPicker('start');
  endEl.onclick = () => openPicker('end');

  $('[data-jp-prev]').onclick = () => {
    view.jm -= 1;
    if (view.jm < 1) {
      view.jm = 12;
      view.jy -= 1;
    }
    paintPicker();
  };
  $('[data-jp-next]').onclick = () => {
    view.jm += 1;
    if (view.jm > 12) {
      view.jm = 1;
      view.jy += 1;
    }
    paintPicker();
  };
  $('[data-jp-today]').onclick = () => chooseDay(todayIso());
  $('[data-jp-clear]').onclick = () => {
    setPeriod(pickerTarget === 'end' ? endEl : startEl, '');
    closePicker();
  };

  const submitBtn = $('#clsSubmit');
  const cancelWrap = $('#clsCancelWrap');

  const resetForm = () => {
    state.editClassId = null;
    form.reset();
    slots.length = 0;
    slots.push({ weekday: 0, time: '18:00' });
    paintSlots();
    setPeriod(startEl, '');
    setPeriod(endEl, '');
    closePicker();
    $('#classFormTitle').textContent = 'ساخت کلاس جدید';
    submitBtn.textContent = 'ساخت کلاس';
    cancelWrap.hidden = true;
  };

  const startEdit = (c) => {
    state.editClassId = c.id;
    nameEl.value = c.name;
    // رشته‌ای که دیگر در فهرست باشگاه نیست (کلاس‌های قبلی) هم قابل ویرایش بماند
    if (!Array.from(sportEl.options).some((o) => o.value === c.sport)) {
      const opt = document.createElement('option');
      opt.value = c.sport;
      opt.textContent = c.sport;
      sportEl.appendChild(opt);
    }
    sportEl.value = c.sport;
    $('#clsCapacity').value = c.capacity;
    $('#clsSessions').value = c.sessions;
    setPeriod(startEl, c.start_date);
    setPeriod(endEl, c.end_date);
    closePicker();
    slots.length = 0;
    const list = c.schedules && c.schedules.length ? c.schedules : [{ weekday: c.weekday, time: c.time }];
    list.forEach((s) => slots.push({ weekday: Number(s.weekday), time: s.time }));
    paintSlots();
    $('#classFormTitle').textContent = `ویرایش کلاس «${c.name}»`;
    submitBtn.textContent = 'ذخیره تغییرات';
    cancelWrap.hidden = false;
    $('#classFormPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  $('#clsCancel').onclick = () => {
    resetForm();
    toast('ویرایش لغو شد');
  };

  app.querySelectorAll('[data-edit-class]').forEach((btn) => {
    btn.onclick = () => {
      const c = d.classes.find((x) => String(x.id) === btn.dataset.editClass);
      if (c) startEdit(c);
    };
  });

  app.querySelectorAll('[data-del-class]').forEach((btn) => {
    btn.onclick = async () => {
      const c = d.classes.find((x) => String(x.id) === btn.dataset.delClass);
      if (!c) return;
      if (!confirm(`کلاس «${c.name}» حذف شود؟ برنامه و ${c.enrolled} ثبت‌نام آن هم پاک می‌شود.`)) return;
      btn.disabled = true;
      try {
        await API(`/coach/classes/${c.id}`, { method: 'DELETE' });
        toast('کلاس حذف شد');
        if (state.editClassId === c.id) state.editClassId = null;
        await renderCoach();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
      }
    };
  });

  $('#addSlot').onclick = () => {
    if (slots.length >= 10) return toast('حداکثر ۱۰ روز و ساعت برای هر کلاس', 'err');
    slotBox.querySelectorAll('[data-slot-day]').forEach((el) => {
      slots[Number(el.dataset.slotDay)].weekday = Number(el.value);
    });
    slotBox.querySelectorAll('[data-slot-time]').forEach((el) => {
      slots[Number(el.dataset.slotTime)].time = el.value;
    });
    const last = slots[slots.length - 1];
    slots.push({ weekday: (Number(last.weekday) + 1) % 7, time: last.time || '18:00' });
    paintSlots();
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const schedules = Array.from(slotBox.querySelectorAll('.slot-row')).map((row) => ({
        weekday: Number(row.querySelector('[data-slot-day]').value),
        time: row.querySelector('[data-slot-time]').value,
      }));
      const editing = state.editClassId;
      if (startEl.dataset.iso && endEl.dataset.iso && endEl.dataset.iso < startEl.dataset.iso) {
        throw new Error('تاریخ پایان دوره نباید قبل از شروع باشد');
      }
      await API(editing ? `/coach/classes/${editing}` : '/coach/classes', {
        method: editing ? 'PUT' : 'POST',
        body: {
          name: nameEl.value,
          sport: sportEl.value,
          schedules,
          capacity: Number($('#clsCapacity').value),
          sessions: Number($('#clsSessions').value),
          start_date: startEl.dataset.iso || '',
          end_date: endEl.dataset.iso || '',
        },
      });
      toast(editing ? 'تغییرات کلاس ذخیره شد' : 'کلاس ساخته شد');
      state.editClassId = null;
      await renderCoach();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  };

}

async function renderAthlete() {
  const d = await API('/athlete/overview');
  // ورزشکار می‌تواند چند کلاس داشته باشد؛ cc کلاس انتخاب‌شده است
  const my = Array.isArray(d.myClasses) ? d.myClasses : d.currentClass ? [d.currentClass] : [];
  const cc = my.find((c) => String(c.id) === String(state.classId)) || my[0] || null;
  const pendingCount = d.requests.filter((r) => r.status === 'pending').length;
  const pending = pendingCount > 0;
  const plans = d.plans || {};
  const planCount = (plans.training ? 1 : 0) + (plans.nutrition ? 1 : 0);
  const totalRemaining = my.reduce((sum, c) => sum + Number(c.remainingSessions ?? c.sessions ?? 0), 0);
  // کلاس‌های قابل جابجایی: فقط کلاس‌های مربی همان کلاس مبدأ
  const transferTargets = cc ? (d.availableClasses || []).filter((k) => String(k.coach_id) === String(cc.coach_id)) : [];
  // دکمه‌های انتخاب کلاس وقتی ورزشکار بیش از یک کلاس دارد
  const classPick = () =>
    my.length > 1
      ? `<div class="actions wrap-actions">${my
          .map(
            (c) =>
              `<button type="button" class="btn ${String(c.id) === String(cc?.id) ? '' : 'ghost'} small" data-class-pick="${c.id}">${esc(c.name)}</button>`,
          )
          .join('')}</div>`
      : '';

  // جلسه‌های کلاس انتخاب‌شده که قبلاً برای جابجایی ثبت شده‌اند
  const usedFrom = new Set(
    d.requests
      .filter((r) => r.type === 'transfer' && r.status !== 'rejected' && r.from_session && cc && String(r.from_class_id) === String(cc.id))
      .map((r) => r.from_session),
  );
  const transferDates = cc ? (cc.sessionDates || []).filter((dt) => !usedFrom.has(dt)) : [];

  // صفحهٔ «جلسات من»: همهٔ تاریخ‌ها و جلسه‌های منتقل‌شده
  if (state.sub === 'athlete-sessions') {
    app.innerHTML = shell(`
      ${subHead('جلسات من', cc ? `${cc.name} — ${cc.remainingSessions ?? cc.sessions} جلسهٔ باقی‌مانده` : 'بدون کلاس فعال')}
      ${classPick()}
      <section class="panel">
        ${
          cc
            ? `<div class="hint block">مربی: ${esc(cc.coach_name)} · ${esc(classSchedules(cc))}</div>
               <div class="session-list">
                 ${
                   (cc.sessionDates || []).length
                     ? (cc.sessionDates || [])
                         .map((dt) => {
                           const moved = d.requests.find(
                             (r) =>
                               r.type === 'transfer' &&
                               r.status !== 'rejected' &&
                               r.from_session === dt &&
                               String(r.from_class_id) === String(cc.id),
                           );
                           return `<div class="session-item">
                             <span>${faWeekday(dt)} ${faDate(dt)}</span>
                             ${
                               moved
                                 ? `<span class="badge ${moved.status === 'approved' ? 'ok' : 'warn'}">${
                                     moved.status === 'approved'
                                       ? `منتقل شد به ${esc(moved.to_class)} — ${faDate(moved.to_session)}`
                                       : `در انتظار انتقال به ${esc(moved.to_class)}`
                                   }</span>`
                                 : '<span class="badge soft">در کلاس خودم</span>'
                             }
                           </div>`;
                         })
                         .join('')
                     : '<div class="hint block">جلسه‌ای برای آینده باقی نمانده است.</div>'
                 }
               </div>`
            : '<div class="hint block">در حال حاضر در هیچ کلاسی ثبت‌نام نیستید.</div>'
        }
      </section>`);
    bindShell();
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «درخواست جابجایی»
  if (state.sub === 'athlete-transfer') {
    app.innerHTML = shell(`
      ${subHead(
        'درخواست جابجایی یک جلسه',
        cc ? `کلاس «${cc.name}» — ${cc.remainingSessions ?? cc.sessions} جلسهٔ باقی‌مانده` : 'بدون کلاس فعال',
      )}
      ${classPick()}
      ${
        cc
          ? `<section class="panel">
              <div class="sessions">
                <div class="sessions-head">جلسات باقی‌ماندهٔ کلاس فعلی: <b>${cc.remainingSessions ?? cc.sessions}</b> جلسه از ${cc.sessions}</div>
                <div class="session-dates">${
                  (cc.sessionDates || []).length ? datesLine(cc) : 'جلسه‌ای برای آینده باقی نمانده است.'
                }</div>
              </div>
              ${
                transferDates.length && transferTargets.length
                  ? `<form class="form" id="transferForm">
                      <label>۱) جلسهٔ مورد نظر از کلاس «${esc(cc.name)}»
                        <select id="fromSession" required>
                          ${transferDates
                            .map((dt) => `<option value="${dt}">${faWeekday(dt)} ${faDate(dt)}</option>`)
                            .join('')}
                        </select>
                      </label>
                      <label>۲) کلاس مقصد (کلیهٔ کلاس‌های ${esc(cc.coach_name)})
                        <select id="transferTarget" required>
                          ${transferTargets
                            .map((c) => {
                              const full = c.enrolled >= c.capacity;
                              return `<option value="${c.id}" ${full ? 'disabled' : ''}>
                                ${esc(c.name)} — ${esc(classSchedules(c))} (${c.enrolled}/${c.capacity})${full ? ' — پر' : ''}
                              </option>`;
                            })
                            .join('')}
                        </select>
                      </label>
                      <label>۳) جلسهٔ مورد نظر از کلاس مقصد
                        <select id="toSession" required></select>
                      </label>
                      <div class="full" id="transferInfo"></div>
                      <label>توضیح برای مربی (اختیاری)
                        <textarea id="transferNote" rows="2" maxlength="400" placeholder="مثلاً: آن روز مسافرتم…"></textarea>
                      </label>
                      <button class="btn" type="submit" ${pending ? 'disabled' : ''}>ارسال درخواست جابجایی جلسه</button>
                    </form>
                    <div class="hint">با تأیید مربی فقط همان یک جلسه در کلاس مقصد برگزار می‌شود؛ ثبت‌نام شما در کلاس «${esc(cc.name)}» باقی می‌ماند و بقیهٔ جلسات طبق برنامهٔ خودش ادامه پیدا می‌کند.</div>`
                  : `<div class="hint block">${
                      transferTargets.length
                        ? 'جلسهٔ قابل جابجایی برای آینده نمانده است.'
                        : 'کلاس دیگری از این مربی برای جابجایی وجود ندارد.'
                    }</div>`
              }
              <div class="divider"></div>
              <div class="stack">
                <label class="lbl" for="cancelNote">توضیح برای مربی (اختیاری)</label>
                <textarea id="cancelNote" rows="2" maxlength="400" placeholder="مثلاً: به دلیل تغییر ساعت کاری…"></textarea>
                <button class="btn ghost" id="cancelReq" ${pending ? 'disabled' : ''}>ارسال درخواست لغو ثبت‌نام</button>
              </div>
            </section>`
          : '<section class="panel"><div class="hint block">برای جابجایی ابتدا باید در کلاسی ثبت‌نام باشید.</div></section>'
      }`);
    bindShell();
    bindTransfer({ ...d, availableClasses: transferTargets }, pending, cc ? cc.id : null);
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «ثبت‌نام در کلاس»
  if (state.sub === 'athlete-enroll') {
    app.innerHTML = shell(`
      ${subHead('ثبت‌نام در کلاس', my.length ? `${my.length} کلاس فعال دارید` : 'مربی و کلاس مورد نظر را انتخاب کنید')}
      <section class="panel">
        <div class="hint block">می‌توانید در هر تعداد کلاس از این باشگاه ثبت‌نام کنید؛ فقط ساعت کلاس‌ها نباید با کلاس‌های فعلی شما تداخل داشته باشد.</div>
        <form class="form" id="enrollForm">
          <label>انتخاب مربی
            <select id="enrollCoach" required>
              <option value="">— انتخاب مربی —</option>
              ${(d.coaches || [])
                .map(
                  (c) => `<option value="${c.id}" ${c.classes && c.classes.length ? '' : 'disabled'}>
                    ${esc(c.name)}${c.sports ? ' — ' + esc(c.sports) : ''}${c.classes && c.classes.length ? '' : ' (کلاس آزاد ندارد)'}
                  </option>`,
                )
                .join('')}
            </select>
          </label>
          <label>انتخاب کلاس
            <select id="enrollClass" disabled required>
              <option value="">ابتدا مربی را انتخاب کنید</option>
            </select>
          </label>
          <div class="full" id="enrollInfo"></div>
          <button class="btn full" type="submit" id="enrollBtn" disabled>ثبت‌نام در این کلاس</button>
        </form>
      </section>`);
    bindShell();
    bindEnroll(d);
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «برنامه‌های من»: برنامهٔ تمرین و برنامهٔ تغذیه، تفکیک‌شده
  if (state.sub === 'athlete-plans') {
    const planPanel = (kind, icon, title) => {
      const item = plans[kind];
      return `<section class="panel">
        <div class="panel-head">
          <h3>${icon} ${title}</h3>
          ${item ? `<span class="badge ok">${fmtDate(item.updatedAt)}</span>` : '<span class="badge soft">ثبت نشده</span>'}
        </div>
        ${
          item
            ? `<div class="plan-text">${esc(item.body)}</div>
               ${item.coachName ? `<div class="hint">مربی: ${esc(item.coachName)}</div>` : ''}`
            : '<div class="hint block">مربی هنوز برنامه‌ای در این بخش برای شما ثبت نکرده است.</div>'
        }
      </section>`;
    };
    app.innerHTML = shell(`
      ${subHead('برنامه‌های من', 'برنامهٔ تمرین و برنامهٔ تغذیه، جداگانه')}
      ${planPanel('training', '🏋️', 'برنامهٔ تمرین')}
      ${planPanel('nutrition', '🥗', 'برنامهٔ تغذیه')}`);
    bindShell();
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «درخواست‌های من»
  if (state.sub === 'athlete-requests') {
    app.innerHTML = shell(`
      ${subHead('درخواست‌های من', `${d.requests.length} درخواست`)}
      <section class="panel">
        ${
          d.requests.length
            ? d.requests.map((r) => requestRow(r, false)).join('')
            : '<div class="hint block">هنوز درخواستی نساخته‌اید.</div>'
        }
      </section>`);
    bindShell();
    window.scrollTo({ top: 0 });
    return;
  }

  app.innerHTML = shell(`
    <h2 class="page-title">پنل ورزشکار</h2>

    <section class="stats two">
      ${tile('🎫', totalRemaining, 'جلسهٔ باقی‌مانده', { goto: 'athlete-sessions' })}
      ${tile('📩', pendingCount, 'درخواست', { goto: 'athlete-requests' })}
    </section>

    <section class="panel">
      <div class="panel-head">
        <h3>کلاس‌های من</h3>
        <span class="badge ${my.length ? 'ok' : 'soft'}">${my.length} کلاس فعال</span>
      </div>
      ${
        my.length
          ? my
              .map(
                (c) => `<div class="class-card">
                  <b>${esc(c.name)}</b>
                  <div class="meta">${esc(c.sport)} · ${esc(classSchedules(c))}</div>
                  <div class="meta">مربی: ${esc(c.coach_name)} · ${c.enrolled}/${c.capacity} ورزشکار · ${c.remainingSessions ?? c.sessions} جلسهٔ باقی‌مانده</div>
                  <div class="actions wrap-actions">
                    <button type="button" class="btn ghost small" data-goto-class="athlete-sessions" data-class="${c.id}">جلسات این کلاس</button>
                    <button type="button" class="btn ghost small" data-goto-class="athlete-transfer" data-class="${c.id}">جابجایی جلسه / لغو ثبت‌نام</button>
                  </div>
                </div>`,
              )
              .join('')
          : '<div class="hint block">در حال حاضر در هیچ کلاسی ثبت‌نام نیستید.</div>'
      }
      <div class="actions wrap-actions">
        <button type="button" class="btn" data-goto="athlete-enroll">ثبت‌نام در کلاس دیگر</button>
        <button type="button" class="btn ghost" data-goto="athlete-requests">درخواست‌ها</button>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h3>برنامه‌های من</h3>
        <span class="badge ${planCount === 2 ? 'ok' : planCount ? 'warn' : 'soft'}">${planCount ? `${faNum(planCount)} برنامه` : 'ثبت نشده'}</span>
      </div>
      <div class="plan-line">
        <div>
          <b>🏋️ برنامهٔ تمرین</b>
          <span class="sub">${plans.training ? `آخرین به‌روزرسانی: ${fmtDate(plans.training.updatedAt)}` : 'مربی هنوز ثبت نکرده'}</span>
        </div>
      </div>
      <div class="plan-line">
        <div>
          <b>🥗 برنامهٔ تغذیه</b>
          <span class="sub">${plans.nutrition ? `آخرین به‌روزرسانی: ${fmtDate(plans.nutrition.updatedAt)}` : 'مربی هنوز ثبت نکرده'}</span>
        </div>
      </div>
      <div class="actions wrap-actions">
        <button type="button" class="btn" data-goto="athlete-plans">مشاهدهٔ برنامه‌ها</button>
      </div>
    </section>
  `);
  bindShell();
}

/* ----------------- جلسه‌های صفحات ورزشکار ----------------- */

function bindEnroll(d) {
  const enrollCoach = $('#enrollCoach');
  if (enrollCoach) {
    const classSel = $('#enrollClass');
    const info = $('#enrollInfo');
    const enrollBtn = $('#enrollBtn');
    const coaches = d.coaches || [];

    const paintClass = () => {
      const coach = coaches.find((c) => String(c.id) === enrollCoach.value);
      const k = coach && (coach.classes || []).find((x) => String(x.id) === classSel.value);
      if (!k) {
        info.innerHTML = '';
        enrollBtn.disabled = true;
        return;
      }
      // اعلام تداخل ساعت با کلاس‌های فعلی ورزشکار
      const clash = (k.conflicts || [])[0];
      enrollBtn.disabled = !!clash;
      info.innerHTML =
        sessionsBox(k) +
        (clash
          ? `<div class="hint block">⚠ این کلاس با کلاس «${esc(clash.name)}» مربی ${esc(clash.coach_name)} (${esc(clash.schedule)}) تداخل ساعت دارد؛ در یک ساعت نمی‌توانید در دو کلاس باشید.</div>`
          : '');
    };

    const paintClasses = () => {
      const coach = coaches.find((c) => String(c.id) === enrollCoach.value);
      info.innerHTML = '';
      enrollBtn.disabled = true;
      if (!coach || !(coach.classes || []).length) {
        classSel.disabled = true;
        classSel.innerHTML = '<option value="">این مربی کلاسی ندارد</option>';
        return;
      }
      classSel.disabled = false;
      classSel.innerHTML = coach.classes
        .map((k) => {
          const full = k.enrolled >= k.capacity;
          const clash = (k.conflicts || [])[0];
          const note = full ? ' — ظرفیت پر' : clash ? ` — تداخل با «${esc(clash.name)}»` : '';
          return `<option value="${k.id}" ${full ? 'disabled' : ''}>
            ${esc(k.name)} — ${esc(classSchedules(k))} (${k.enrolled}/${k.capacity})${note}
          </option>`;
        })
        .join('');
      paintClass();
    };

    enrollCoach.onchange = paintClasses;
    classSel.onchange = paintClass;

    $('#enrollForm').onsubmit = async (e) => {
      e.preventDefault();
      if (!classSel.value) return toast('کلاس مورد نظر را انتخاب کنید', 'err');
      enrollBtn.disabled = true;
      try {
        await API('/athlete/enroll', { method: 'POST', body: { classId: Number(classSel.value) } });
        toast('در کلاس ثبت‌نام شدید');
        await renderAthlete();
      } catch (err) {
        toast(err.message, 'err');
        enrollBtn.disabled = false;
      }
    };
  }

}

function bindTransfer(d, pending, classId) {
  const targetSel = $('#transferTarget');
  if (targetSel) {
    const toSel = $('#toSession');
    const transferInfo = $('#transferInfo');
    const formBtn = $('#transferForm button[type=submit]');

    const paintTarget = () => {
      const k = d.availableClasses.find((c) => String(c.id) === targetSel.value);
      transferInfo.innerHTML = k ? sessionsBox(k) : '';
      const dates = k && Array.isArray(k.sessionDates) ? k.sessionDates : [];
      toSel.disabled = !dates.length;
      toSel.innerHTML = dates.length
        ? dates.map((dt) => `<option value="${dt}">${faWeekday(dt)} ${faDate(dt)}</option>`).join('')
        : '<option value="">این کلاس جلسه‌ای برای آینده ندارد</option>';
      if (formBtn) formBtn.disabled = !dates.length || pending;
    };
    targetSel.onchange = paintTarget;
    paintTarget();
  }

  const transferForm = $('#transferForm');
  if (transferForm) {
    transferForm.onsubmit = async (e) => {
      e.preventDefault();
      const fromSel = $('#fromSession');
      const toSel = $('#toSession');
      if (!fromSel.value || !toSel.value) return toast('جلسهٔ مبدأ و مقصد را انتخاب کنید', 'err');
      const btn = transferForm.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await API('/athlete/requests', {
          method: 'POST',
          body: {
            type: 'transfer',
            classId: Number(classId),
            toClassId: Number(targetSel.value),
            fromSession: fromSel.value,
            toSession: toSel.value,
            note: $('#transferNote') ? $('#transferNote').value : '',
          },
        });
        toast('درخواست جابجایی جلسه برای مربی ارسال شد');
        await renderAthlete();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
      }
    };
  }

  const cancelBtn = $('#cancelReq');
  if (cancelBtn) {
    cancelBtn.onclick = async () => {
      if (!confirm('درخواست لغو ثبت‌نام در این کلاس برای مربی ارسال شود؟')) return;
      try {
        await API('/athlete/requests', {
          method: 'POST',
          body: { type: 'cancel', classId: Number(classId), note: $('#cancelNote') ? $('#cancelNote').value : '' },
        });
        toast('درخواست لغو برای مربی ارسال شد');
        await renderAthlete();
      } catch (err) {
        toast(err.message, 'err');
      }
    };
  }
}

/* ---------------- boot ---------------- */

(async function boot() {
  try {
    state.me = await API('/me');
    await renderDashboard();
  } catch {
    state.me = null;
    renderAuth();
  }
})();
