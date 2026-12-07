const app = document.getElementById('app');
const toastEl = document.getElementById('toast');

const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const STATUS = {
  pending: { label: 'در انتظار', cls: 'warn' },
  peer_pending: { label: 'در انتظار قبول هم‌رشته', cls: 'warn' },
  coach_pending: { label: 'در انتظار مربی', cls: 'warn' },
  approved: { label: 'تأییدشده', cls: 'ok' },
  rejected: { label: 'ردشده', cls: 'bad' },
  cancelled: { label: 'لغوشده', cls: 'soft' },
  expired: { label: 'منقضی', cls: 'soft' },
};
const ROLE_LABEL = { manager: 'مدیر باشگاه', coach: 'مربی', athlete: 'ورزشکار' };

const state = {
  me: null,
  tab: 'login',
  // گام‌های فراموشی رمز: null یعنی فرم ورود؛ وگرنه { step: 'phone'|'code'|'new', phone, sandbox, code, resetToken }
  forgot: null,
  reg: { role: 'athlete' }, // در صفحهٔ ثبت‌نام، ورزشکار پیش‌فرض است
  sub: null, // صفحهٔ جزئیات داخل پنل (مثلاً فهرست ورزشکاران مربی)
  classId: null, // کلاس انتخاب‌شدهٔ ورزشکار وقتی چند کلاس دارد
  planAthlete: null, // ورزشکاری که مربی در حال ثبت برنامهٔ اوست
  planKind: 'training', // نوع برنامه: training یا nutrition
  justRegisteredManager: false, // پیام «رشته‌ها را تعریف کنید» بعد از ثبت‌نام مدیر
  justRegisteredCoach: false, // پیام «اولین کلاس را بسازید» بعد از ثبت‌نام مربی
  chatRequest: null, // درخواستی که گفت‌وگویش باز است
  swapTargetClass: null, // کلاس مقصد (هم‌رشتهٔ همان مربی) در صفحهٔ ساخت تبادل
  swapSent: null, // شمارهٔ درخواست تازه‌ساخته‌شده برای فرستادن لینک
  deepLink: null, // لینک اشتراک‌گذاری درخواست تبادل (?r=athlete-ID)
  payResult: null, // نتیجهٔ بازگشت از درگاه پرداخت (?pay=ID&status=paid|failed)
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
  const list = Array.isArray(c.schedules) && c.schedules.length
    ? c.schedules
    : [{ weekday: c.weekday, time: c.time, end_time: c.end_time }];
  const groups = new Map();
  for (const s of list) {
    const time = String(s.time || '');
    const end = String(s.end_time || '');
    const key = `${time}|${end}`;
    if (!groups.has(key)) groups.set(key, { time, end, days: [] });
    groups.get(key).days.push(WEEKDAYS[Number(s.weekday)] || '');
  }
  return [...groups.values()]
    .map((g) => `${g.days.join('، ')} ساعت ${g.time}${g.end ? ' تا ' + g.end : ''}`)
    .join(' · ');
}

/* ---------------- تاریخ شمسی (تقویم جلالی) ---------------- */

const J_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const faNum = (v) => String(v ?? '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

// مبلغ شهریه به تومان با جداکنندهٔ هزارگان فارسی
const money = (v) => `${faNum(Number(v || 0).toLocaleString('en-US'))} تومان`;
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
    chatRequest: state.chatRequest,
    swapTargetClass: state.swapTargetClass,
    swapSent: state.swapSent,
  };
}

function applyNav(target) {
  const s = target && typeof target === 'object' ? target : {};
  state.sub = s.sub || null;
  state.classId = s.classId ?? null;
  state.planAthlete = s.planAthlete ?? null;
  state.planKind = s.planKind === 'nutrition' ? 'nutrition' : 'training';
  state.chatRequest = s.chatRequest ?? null;
  state.swapTargetClass = s.swapTargetClass ?? null;
  state.swapSent = s.swapSent ?? null;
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

const APP_VERSION = '۱.۲۱';

function shell(content) {
  const u = state.me.user;
  const g = state.me.gym;
  const initial = (u.name || '؟').trim().charAt(0);
  return `
  <header class="topbar">
    <div class="logo-row"><span class="logo-sm">🏋️</span><b>جیم‌ست</b></div>
    <div class="top-actions">
      <button class="bell" id="bellBtn" type="button" aria-label="اعلان‌ها">🔔<span class="bell-dot" id="bellDot" hidden></span></button>
      <button class="avatar-btn" id="profileBtn" aria-label="پروفایل و حساب من">${esc(initial)}</button>
    </div>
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
        ${g.phone ? `<div class="kv-row"><span>تلفن باشگاه</span><b dir="ltr">${faNum(esc(g.phone))}</b></div>` : ''}
        ${g.mobile ? `<div class="kv-row"><span>موبایل باشگاه</span><b dir="ltr">${faNum(esc(g.mobile))}</b></div>` : ''}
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
  const bell = $('#bellBtn');
  if (bell) bell.onclick = () => goTo({ sub: 'notifications' });
  refreshBell();
  bindNav(app);
  bindReceiptViewer();
  // صفحهٔ فعلی در تاریخچه ثبت می‌شود تا مبدأ گام‌های بعدی درست باشد
  history.replaceState(navSnapshot(), '');
}

// باز کردن تصویر رسید واریز: فایل با نشست کاربر گرفته و در پنجرهٔ تازه نشان داده می‌شود.
// لینک مستقیم در نصب PWA و برای درخواست‌های ناوبری، به‌جای تصویر صفحهٔ اپ را برمی‌گرداند.
function bindReceiptViewer() {
  if (bindReceiptViewer.done) return;
  bindReceiptViewer.done = true;
  document.addEventListener('click', async (e) => {
    const link = e.target.closest('[data-receipt-open]');
    if (!link) return;
    e.preventDefault();
    const id = link.dataset.receiptOpen;
    try {
      const res = await fetch(`/api/payments/receipts/${encodeURIComponent(id)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('رسید باز نشد؛ دوباره تلاش کنید');
      const url = URL.createObjectURL(await res.blob());
      const win = window.open(url, '_blank');
      if (!win) {
        // پنجرهٔ تازه باز نشد (PWA)؛ همان تب تصویر را نشان می‌دهد
        window.location.href = url;
        return;
      }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

/* اعلان‌های درون‌برنامه‌ای: شمارندهٔ خوانده‌نشده‌ها روی زنگ بالای صفحه */
let bellTimer = null;
// زنگ اعلان هر دو دقیقه و فقط وقتی تب دیده می‌شود؛ هر درخواست کمتر،
// هم باتری و ترافیک کمتری می‌خواهد و هم نمونهٔ سرور را بیدار نگه نمی‌دارد
const BELL_INTERVAL = 120000;

async function refreshBell() {
  clearTimeout(bellTimer);
  if (!state.me || document.hidden) {
    bellTimer = setTimeout(refreshBell, BELL_INTERVAL);
    return;
  }
  try {
    const d = await API('/notifications');
    const dot = $('#bellDot');
    if (dot) {
      dot.hidden = !d.unread;
      dot.textContent = d.unread > 9 ? '۹+' : faNum(d.unread);
    }
  } catch {
    /* اعلان نباید بقیهٔ صفحه را متوقف کند */
  }
  bellTimer = setTimeout(refreshBell, BELL_INTERVAL);
}

// برگشت به تب: همان لحظه یک‌بار تازه‌سازی (بدون منتظر ماندن تا پایان بازه)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.me) refreshBell();
});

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
      ${
        state.forgot
          ? ''
          : `<div class="seg">
        <button data-tab="login" class="${state.tab === 'login' ? 'on' : ''}">ورود</button>
        <button data-tab="register" class="${state.tab === 'register' ? 'on' : ''}">ثبت‌نام</button>
      </div>`
      }
      ${
        state.deepLink
          ? '<div class="hint block">از لینک یک درخواست تبادل جلسه وارد شده‌اید؛ بعد از ورود مستقیم به همان درخواست می‌روید.</div>'
          : ''
      }
      ${state.forgot ? forgotForm() : state.tab === 'login' ? loginForm() : registerForm()}
    </div>
  </div>`;

  $$('[data-tab]').forEach((b) => {
    b.onclick = () => {
      state.tab = b.dataset.tab;
      state.forgot = null;
      renderAuth();
    };
  });

  if (state.forgot) bindForgot();
  else if (state.tab === 'login') bindLogin();
  else bindRegister();
}

/* اعتبارسنجی لحظه‌ای فیلدهای ثبت‌نام: خطا همان لحظه زیر همان فیلد نشان داده می‌شود */
const REG_RULES = {
  fName: (v) => (String(v).trim().length >= 2 ? '' : 'نام را کامل بنویسید (حداقل ۲ نویسه)'),
  fGymName: (v) => (String(v).trim().length >= 2 ? '' : 'نام باشگاه را بنویسید'),
  fAddress: (v) => (String(v).trim().length >= 3 ? '' : 'آدرس باشگاه را کامل‌تر بنویسید'),
  fGymPhone: (v) => {
    const d = enDigits(v);
    if (!d) return '';
    return /^\d{8,13}$/.test(d) ? '' : 'تلفن باشگاه باید ۸ تا ۱۳ رقم باشد';
  },
  fGymMobile: (v) => {
    const d = enDigits(v);
    if (!d) return '';
    return /^09\d{9}$/.test(d) ? '' : 'موبایل باشگاه باید با ۰۹ شروع شود و ۱۱ رقم باشد';
  },
  fCode: (v) =>
    /^[A-Za-z0-9]{3,20}$/.test(String(v).trim()) ? '' : 'نام اختصاری باید ۳ تا ۲۰ نویسهٔ انگلیسی یا عدد باشد',
  fPhone: (v) => (/^09\d{9}$/.test(enDigits(v)) ? '' : 'شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد'),
  fPass: (v) => (/^\d{4}$/.test(enDigits(v)) ? '' : 'رمز باید دقیقاً ۴ رقم باشد'),
};

function bindRegisterValidation(form) {
  if (!form) return;
  const errBox = (input) => {
    let box = input.parentElement.querySelector('.field-err');
    if (!box) {
      box = document.createElement('div');
      box.className = 'field-err';
      box.hidden = true;
      input.parentElement.appendChild(box);
    }
    return box;
  };
  const validate = (input) => {
    const rule = REG_RULES[input.id];
    if (!rule) return true;
    const msg = rule(input.value);
    const box = errBox(input);
    box.textContent = msg;
    box.hidden = !msg;
    input.classList.toggle('bad', !!msg);
    input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    return !msg;
  };
  form.querySelectorAll('input').forEach((input) => {
    input.addEventListener('blur', () => validate(input));
    input.addEventListener('input', () => {
      if (input.classList.contains('bad')) validate(input);
    });
  });
  form._validateAll = () => {
    const inputs = Array.from(form.querySelectorAll('input'));
    const bad = inputs.filter((input) => !validate(input))[0];
    if (bad) bad.focus();
    return !bad;
  };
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
    <button class="linkbtn" type="button" id="forgotBtn">رمز را فراموش کرده‌ام</button>
  </form>`;
}

function bindLogin() {
  const form = $('#loginForm');
  const forgotBtn = $('#forgotBtn');
  if (forgotBtn) {
    forgotBtn.onclick = () => {
      state.forgot = { step: 'phone', phone: enDigits($('#loginPhone').value) };
      renderAuth();
    };
  }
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
      consumePayResult();
      if (!consumeDeepLink()) await renderDashboard();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  };
}

/* ---------------- فراموشی رمز ---------------- */

function forgotForm() {
  const f = state.forgot;
  if (f.step === 'phone') {
    return `
  <form class="form" id="forgotForm">
    <div class="forgot-head">
      <b>فراموشی رمز</b>
      <span class="sub">شمارهٔ موبایلی که با آن ثبت‌نام کرده‌اید را وارد کنید؛ کد ۴ رقمی برایتان پیامک می‌شود.</span>
    </div>
    <div class="field">
      <label for="fpPhone">شماره موبایل</label>
      <input id="fpPhone" inputmode="numeric" autocomplete="tel" placeholder="09xxxxxxxxx" value="${esc(f.phone || '')}" required>
    </div>
    <button class="btn" type="submit">دریافت کد تأیید</button>
    <button class="linkbtn" type="button" id="fpBack">بازگشت به ورود</button>
  </form>`;
  }

  if (f.step === 'code') {
    return `
  <form class="form" id="forgotForm">
    <div class="forgot-head">
      <b>کد تأیید</b>
      <span class="sub">کد ۴ رقمی فرستاده‌شده به <span dir="ltr">${esc(f.phone)}</span> را وارد کنید.</span>
    </div>
    ${
      f.sandbox && f.code
        ? `<div class="hint block">کد تأیید شما <b dir="ltr">${esc(f.code)}</b> است.</div>`
        : ''
    }
    <div class="field">
      <label for="fpCode">کد ۴ رقمی</label>
      <input id="fpCode" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="4" placeholder="••••" required>
    </div>
    <button class="btn" type="submit">تأیید کد</button>
    <div class="forgot-foot">
      <button class="linkbtn" type="button" id="fpResend">ارسال دوبارهٔ کد</button>
      <button class="linkbtn" type="button" id="fpBack">تغییر شماره</button>
    </div>
  </form>`;
  }

  return `
  <form class="form" id="forgotForm">
    <div class="forgot-head">
      <b>رمز جدید</b>
      <span class="sub">یک رمز ۴ رقمی تازه برای حسابتان انتخاب کنید؛ بعد از ذخیره با همان وارد می‌شوید.</span>
    </div>
    <div class="field">
      <label for="fpPass">رمز جدید</label>
      <input id="fpPass" type="password" inputmode="numeric" maxlength="4" placeholder="••••" required>
    </div>
    <div class="field">
      <label for="fpPass2">تکرار رمز جدید</label>
      <input id="fpPass2" type="password" inputmode="numeric" maxlength="4" placeholder="••••" required>
    </div>
    <button class="btn" type="submit">ذخیرهٔ رمز جدید</button>
    <button class="linkbtn" type="button" id="fpBack">بازگشت به ورود</button>
  </form>`;
}

function bindForgot() {
  const form = $('#forgotForm');
  const back = $('#fpBack');
  if (back) {
    back.onclick = () => {
      state.forgot = null;
      state.tab = 'login';
      renderAuth();
    };
  }

  const resend = $('#fpResend');
  if (resend) {
    resend.onclick = async () => {
      resend.disabled = true;
      try {
        const d = await API('/auth/forgot-password', { method: 'POST', body: { phone: state.forgot.phone } });
        state.forgot = { step: 'code', phone: state.forgot.phone, sandbox: d.sandbox, code: d.code || '' };
        toast('کد تازه فرستاده شد');
        renderAuth();
      } catch (err) {
        toast(err.message, 'err');
        resend.disabled = false;
      }
    };
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const step = state.forgot.step;
    btn.disabled = true;
    try {
      if (step === 'phone') {
        const phone = enDigits($('#fpPhone').value);
        if (!/^09\d{9}$/.test(phone)) {
          toast('شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد', 'err');
          btn.disabled = false;
          return;
        }
        const d = await API('/auth/forgot-password', { method: 'POST', body: { phone } });
        state.forgot = { step: 'code', phone, sandbox: d.sandbox, code: d.code || '' };
        toast('کد تأیید فرستاده شد');
        renderAuth();
        return;
      }

      if (step === 'code') {
        const code = enDigits($('#fpCode').value);
        if (code.length !== 4) {
          toast('کد ۴ رقمی را کامل وارد کنید', 'err');
          btn.disabled = false;
          return;
        }
        const d = await API('/auth/verify-code', { method: 'POST', body: { phone: state.forgot.phone, code } });
        state.forgot = { step: 'new', phone: state.forgot.phone, resetToken: d.resetToken };
        renderAuth();
        return;
      }

      const pass = enDigits($('#fpPass').value);
      const pass2 = enDigits($('#fpPass2').value);
      if (!/^\d{4}$/.test(pass)) {
        toast('رمز باید دقیقاً ۴ رقم باشد', 'err');
        btn.disabled = false;
        return;
      }
      if (pass !== pass2) {
        toast('دو رمزی که وارد کردید یکسان نیستند', 'err');
        btn.disabled = false;
        return;
      }
      await API('/auth/reset-password', { method: 'POST', body: { resetToken: state.forgot.resetToken, password: pass } });
      state.forgot = null;
      state.tab = 'login';
      renderAuth();
      toast('رمز شما تغییر کرد؛ با رمز جدید وارد شوید');
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  };
}

function registerForm() {
  const role = state.reg.role || 'athlete';
  return `
  <div class="roles">
    ${[
      ['athlete', 'ورزشکار'],
      ['coach', 'مربی'],
      ['manager', 'مدیر باشگاه'],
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
    <div class="field"><label for="fGymPhone">تلفن ثابت باشگاه (اختیاری)</label>
      <input id="fGymPhone" inputmode="tel" placeholder="02188887777">
      <div class="hint">اختیاری است؛ در پنل مربی و ورزشکار نمایش داده می‌شود.</div></div>
    <div class="field"><label for="fGymMobile">موبایل باشگاه (اختیاری)</label>
      <input id="fGymMobile" inputmode="tel" placeholder="09121234567">
      <div class="hint">اختیاری است؛ در پنل مربی و ورزشکار نمایش داده می‌شود.</div></div>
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
    <div class="hint block">بعد از ساخت حساب، مستقیم به بخش «ثبت نام کلاس» می‌روید و مربی و کلاس را همان‌جا انتخاب می‌کنید.</div>`;
}

function bindRegister() {
  const role = state.reg.role || 'athlete';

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

  const regForm = $('#regForm');
  bindRegisterValidation(regForm);

  regForm.onsubmit = async (e) => {
    e.preventDefault();
    if (regForm._validateAll && !regForm._validateAll()) {
      toast('فیلدهای مشخص‌شده را اصلاح کنید', 'err');
      return;
    }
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
            gymMobile: enDigits($('#fGymMobile') ? $('#fGymMobile').value : ''),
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
        // انتخاب مربی و کلاس از فرم ثبت‌نام حذف شده؛ بعد از ورود در پنل ورزشکار انجام می‌شود
        if (!state.reg.gym) throw new Error('باشگاه خود را از لیست انتخاب کنید');
        me = await API('/auth/register-athlete', {
          method: 'POST',
          body: {
            name: $('#fName').value,
            phone: enDigits($('#fPhone').value),
            password: enDigits($('#fPass').value),
            gymCode: state.reg.gym.code,
          },
        });
      }
      state.me = me;
      // مدیر تازه‌وارد باید رشته‌های ورزشی باشگاه را تعریف کند
      state.justRegisteredManager = role === 'manager';
      // مربی تازه‌وارد باید اولین کلاس خود را بسازد
      state.justRegisteredCoach = role === 'coach';
      toast(
        role === 'manager'
          ? 'حساب مدیر ساخته شد؛ برای شروع رشته‌های ورزشی را تعریف کنید'
          : role === 'coach'
            ? 'حساب مربی ساخته شد؛ برای شروع اولین کلاس خود را بسازید'
            : 'حساب ساخته شد؛ حالا کلاس خود را انتخاب کنید',
      );
      // ورزشکار تازه‌وارد مستقیم به بخش «ثبت نام کلاس» می‌رود
      if (role === 'athlete') {
        state.sub = 'athlete-enroll';
        state.classId = null;
      }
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

// جفت‌های جلسهٔ هر درخواست: [{ from, to }, …]
function pairsOf(r) {
  let raw = r ? r.pairs : null;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = [];
    }
  }
  const list = Array.isArray(raw) ? raw : [];
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const pairs = list
    .map((p) => ({ from: String((p && p.from) || ''), to: String((p && p.to) || '') }))
    .filter((p) => iso.test(p.from) || iso.test(p.to));
  if (pairs.length) return pairs;
  return r && r.from_session ? [{ from: r.from_session, to: r.to_session || '' }] : [];
}

function swapRouteText(r) {
  const ps = pairsOf(r);
  const peer = r.peer_name ? ` — پذیرفته‌شده توسط <b>${esc(r.peer_name)}</b>` : '';
  if (ps.length > 1) {
    const list = ps.map((p) => `${faDate(p.from)} ↔ ${faDate(p.to)}`).join(' · ');
    return `<b>${faNum(ps.length)} جلسه</b> از «${esc(r.from_class)}» را با <b>${faNum(ps.length)} جلسه</b> از «${esc(
      r.to_class || '—',
    )}» عوض می‌کند<div class="sub">${list}</div>${peer}`;
  }
  const from = (ps[0] && ps[0].from) || r.from_session;
  const to = (ps[0] && ps[0].to) || r.to_session;
  return `جلسهٔ <b>${from ? faDate(from) : '—'}</b> از «${esc(r.from_class)}» را با جلسهٔ <b>${
    to ? faDate(to) : '—'
  }</b> از «${esc(r.to_class || '—')}» عوض می‌کند${peer}`;
}

// متن اشتراک‌گذاری هر درخواست برای دکمه‌های واتساپ/تلگرام/کپی
const shareCache = new Map();

function shareTextFor(r) {
  const link = `${location.origin}/?r=athlete-${r.id}`;
  const ps = pairsOf(r);
  const line =
    r.type === 'swap'
      ? ps.length > 1
        ? `درخواست تبادل ${faNum(ps.length)} جلسه در جیم‌ست: ${ps
            .map((p) => `${faDate(p.from)} از «${r.from_class}» ↔ ${faDate(p.to)} از «${r.to_class || '—'}»`)
            .join(' ، ')}. هر ورزشکار کلاس مقصد که مایل باشد می‌تواند از همین لینک قبول کند.`
        : `درخواست تبادل جلسه در جیم‌ست: جلسهٔ ${ps[0] && ps[0].from ? faDate(ps[0].from) : '—'} از «${
            r.from_class
          }» را با جلسهٔ ${ps[0] && ps[0].to ? faDate(ps[0].to) : '—'} از «${
            r.to_class || '—'
          }» عوض می‌کنم. هر ورزشکار این کلاس که مایل باشد می‌تواند از همین لینک قبول کند.`
      : `درخواست «${r.from_class}» در جیم‌ست`;
  return `${line}\n${link}`;
}

function shareRequest(id, channel) {
  const text = shareCache.get(Number(id)) || '';
  if (!text) return;
  const lines = text.split('\n');
  const link = lines.pop();
  if (channel === 'wa') {
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  } else if (channel === 'tg') {
    window.open(
      'https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(lines.join('\n')),
      '_blank',
    );
  } else {
    navigator.clipboard
      .writeText(link)
      .then(() => toast('لینک درخواست کپی شد'))
      .catch(() => toast('کپی نشد؛ لینک: ' + link, 'err'));
  }
}

function requestRow(r, canDecide) {
  const me = state.me && state.me.user ? state.me.user : null;
  const myId = me ? Number(me.id) : 0;
  const st = STATUS[r.status] || STATUS.pending;
  const isOwner = me && Number(r.athlete_id) === myId;
  const isPeer = me && r.peer_athlete_id && Number(r.peer_athlete_id) === myId;
  const live = ['pending', 'peer_pending', 'coach_pending'].includes(r.status);

  const route =
    r.type === 'swap'
      ? swapRouteText(r)
      : r.type === 'transfer'
        ? `جلسهٔ <b>${r.from_session ? faDate(r.from_session) : '—'}</b> از «${esc(r.from_class)}»
           به جلسهٔ <b>${r.to_session ? faDate(r.to_session) : '—'}</b> از «${esc(r.to_class || '—')}»`
        : `لغو ثبت‌نام در «${esc(r.from_class)}»`;

  const tag = r.type === 'swap' ? 'تبادل جلسه' : r.type === 'transfer' ? 'جابجایی یک جلسه' : 'لغو';
  if (r.type === 'swap') shareCache.set(Number(r.id), shareTextFor(r));

  const swapPairs = r.type === 'swap' ? pairsOf(r) : [];
  const peerDecision =
    r.type === 'swap' && r.canAccept && r.status === 'peer_pending'
      ? `<div class="hint">${
          swapPairs.length > 1
            ? `با قبول شما، <b>${faNum(swapPairs.length)} جلسه</b> از کلاس شما (${swapPairs
                .map((p) => faDate(p.to))
                .join('، ')}) با <b>${faNum(swapPairs.length)} جلسه</b> از «${esc(r.from_class)}» (${swapPairs
                .map((p) => faDate(p.from))
                .join('، ')}) عوض می‌شود.`
            : `با قبول شما، جلسهٔ <b>${swapPairs[0] && swapPairs[0].to ? faDate(swapPairs[0].to) : '—'}</b> از کلاس شما با جلسهٔ <b>${
                swapPairs[0] && swapPairs[0].from ? faDate(swapPairs[0].from) : '—'
              }</b> از «${esc(r.from_class)}» عوض می‌شود.`
        }</div>
         <textarea class="note-input" data-peer-note="${r.id}" rows="2" placeholder="توضیح اختیاری برای هم‌رشته…"></textarea>
         <div class="actions wrap-actions">
           <button class="btn ok small" type="button" data-swap-accept="${r.id}">قبول تبادل</button>
         </div>`
      : '';

  const coachDecision =
    canDecide && (r.status === 'pending' || r.status === 'coach_pending')
      ? `<textarea class="note-input" data-note="${r.id}" rows="2" placeholder="توضیح اختیاری برای ورزشکار…"></textarea>
         <div class="actions wrap-actions">
           <button class="btn ok small" type="button" data-approve="${r.id}">تأیید</button>
           <button class="btn danger small" type="button" data-reject="${r.id}">رد</button>
         </div>`
      : '';

  const actions = [
    `<button type="button" class="btn ghost small" data-chat="${r.id}">گفت‌وگو${
      Number(r.message_count) ? ` (${faNum(r.message_count)})` : ''
    }</button>`,
  ];
  if (isOwner && live) {
    actions.push(`<button type="button" class="btn danger small" data-cancel-req="${r.id}">لغو درخواست</button>`);
  }
  // دکمه‌های ارسال لینک فقط تا وقتی درخواست باز است؛ بعد از قبول/تأیید لزومی ندارد
  const shareOpen = r.status === 'pending' || r.status === 'peer_pending';
  if (r.type === 'swap' && (isOwner || isPeer) && shareOpen) {
    actions.push(`<div class="share-row">
      <button type="button" class="btn ghost small" data-share="wa" data-share-id="${r.id}">واتساپ</button>
      <button type="button" class="btn ghost small" data-share="tg" data-share-id="${r.id}">تلگرام</button>
      <button type="button" class="btn ghost small" data-share="copy" data-share-id="${r.id}">کپی لینک</button>
    </div>`);
  }

  return `
  <div class="req${r.type === 'swap' ? ' swap' : ''}">
    <div class="req-head">
      <b>${esc(r.athlete_name)}</b>
      <span class="badge ${st.cls}">${st.label}</span>
    </div>
    <div class="req-body">
      <span class="tag${r.type === 'swap' ? ' swap' : ''}">${tag}</span>
      <span>${route}</span>
    </div>
    <div class="meta">مربی: ${esc(r.coach_name)} · ${fmtDate(r.created_at)}${
      r.peer_decided_at ? ` · پذیرفته‌شده توسط ${esc(r.peer_name || 'هم‌رشته')}: ${fmtDate(r.peer_decided_at)}` : ''
    }</div>
    ${r.athlete_note ? `<div class="note">توضیح ورزشکار: ${esc(r.athlete_note)}</div>` : ''}
    ${r.peer_note ? `<div class="note">توضیح هم‌رشته: ${esc(r.peer_note)}</div>` : ''}
    ${r.note ? `<div class="note">توضیح مربی: ${esc(r.note)}</div>` : ''}
    ${r.status === 'expired' ? '<div class="note">جلسه گذشته و درخواست منقضی شد.</div>' : ''}
    ${peerDecision}
    ${coachDecision}
    <div class="actions wrap-actions">${actions.join('')}</div>
  </div>`;
}

function requestActions(container, after) {
  bindRequestActions(container, after);
}

function bindRequestActions(root, after) {
  root.querySelectorAll('[data-approve]').forEach((btn) => {
    btn.onclick = () => decide(btn.dataset.approve, 'approve', after);
  });
  root.querySelectorAll('[data-reject]').forEach((btn) => {
    btn.onclick = () => decide(btn.dataset.reject, 'reject', after);
  });
  root.querySelectorAll('[data-swap-accept]').forEach((btn) => {
    btn.onclick = () => decideSwap(btn.dataset.swapAccept, after);
  });
  root.querySelectorAll('[data-cancel-req]').forEach((btn) => {
    btn.onclick = () => cancelRequest(btn.dataset.cancelReq, after);
  });
  root.querySelectorAll('[data-chat]').forEach((btn) => {
    btn.onclick = () => openChat(Number(btn.dataset.chat));
  });
  root.querySelectorAll('[data-share]').forEach((btn) => {
    btn.onclick = () => shareRequest(btn.dataset.shareId, btn.dataset.share);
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

async function decideSwap(id, after) {
  const noteEl = document.querySelector(`[data-peer-note="${id}"]`);
  try {
    const res = await API(`/athlete/swap/${id}/decision`, {
      method: 'POST',
      body: { action: 'accept', note: noteEl ? noteEl.value : '' },
    });
    toast(res.status === 'approved' ? 'تبادل جلسه نهایی شد' : 'قبول کردید؛ منتظر تأیید مربی است');
    await after();
  } catch (err) {
    toast(err.message, 'err');
  }
}

async function cancelRequest(id, after) {
  if (!confirm('این درخواست لغو شود؟')) return;
  try {
    await API(`/athlete/requests/${id}/cancel`, { method: 'POST' });
    toast('درخواست لغو شد');
    await after();
  } catch (err) {
    toast(err.message, 'err');
  }
}

function openChat(id) {
  goTo({ sub: 'request-chat', chatRequest: Number(id) });
}

/* ---------------- dashboards ---------------- */

async function renderDashboard() {
  if (!state.me) {
    state.sub = null;
    return renderAuth();
  }
  try {
    if (state.sub === 'notifications') return await renderNotifications();
    if (state.sub === 'request-chat') return await renderRequestChat();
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

async function renderNotifications() {
  const d = await API('/notifications');
  app.innerHTML = shell(`
    ${subHead('اعلان‌ها', d.unread ? `${faNum(d.unread)} اعلان خوانده‌نشده` : 'همه خوانده شده')}
    <section class="panel">
      ${
        d.notifications.length
          ? d.notifications
              .map(
                (n) => `<div class="notif-item${n.read_at ? '' : ' unread'}">
                  <b>${esc(n.title)}</b>
                  ${n.body ? `<div class="meta">${esc(n.body)}</div>` : ''}
                  <div class="meta">${fmtDate(n.created_at)}</div>
                </div>`,
              )
              .join('')
          : '<div class="hint block">اعلانی ندارید.</div>'
      }
    </section>`);
  bindShell();
  if (d.unread) {
    try {
      await API('/notifications/read', { method: 'POST' });
    } catch {
      /* ignore */
    }
  }
  refreshBell();
  window.scrollTo({ top: 0 });
}

// گفت‌وگوی یک درخواست؛ برای ورزشکار، هم‌رشته، مربی و مدیر
async function renderRequestChat() {
  const id = Number(state.chatRequest);
  const me = state.me.user;
  let data = null;
  let error = '';
  try {
    data = await API(`/requests/${id}/messages`);
  } catch (err) {
    error = err.message;
  }

  const body = error
    ? `<section class="panel"><div class="hint block">${esc(error)}</div></section>`
    : `<section class="panel">
        <div class="chat-thread" id="chatThread">
          ${
            data.messages.length
              ? data.messages
                  .map(
                    (m) => `<div class="chat-msg${Number(m.sender_id) === Number(me.id) ? ' mine' : ''}">
                      <div class="chat-who">${esc(m.sender_name)} · ${esc(ROLE_LABEL[m.sender_role] || '')}</div>
                      <div class="chat-body">${esc(m.body)}</div>
                      <div class="chat-time">${fmtDate(m.created_at)}</div>
                    </div>`,
                  )
                  .join('')
              : '<div class="hint block">هنوز پیامی در این گفت‌وگو نیست.</div>'
          }
        </div>
        <form class="form" id="chatForm">
          <label>پیام تازه
            <textarea id="chatBody" rows="3" maxlength="600" placeholder="مثلاً: آن روز من هم کلاس دیگری دارم…"></textarea>
          </label>
          <button class="btn" type="submit" id="chatSend">ارسال پیام</button>
        </form>
      </section>`;

  app.innerHTML = shell(`${subHead('گفت‌وگوی درخواست', `درخواست شمارهٔ ${faNum(id)}`)}${body}`);
  bindShell();

  const form = $('#chatForm');
  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const value = $('#chatBody').value.trim();
      if (!value) return toast('متن پیام خالی است', 'err');
      const btn = $('#chatSend');
      btn.disabled = true;
      try {
        await API(`/requests/${id}/messages`, { method: 'POST', body: { body: value } });
        await renderRequestChat();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
      }
    };
  }
  window.scrollTo({ top: 0 });
}

function pendingEnrollmentRow(e, role) {
  const withWhom = role === 'coach' ? 'مدیر باشگاه' : 'مربی';
  const fee = Number(e.fee) || 0;
  // تأیید ثبت‌نام با مدیر باشگاه یا مربی کلاس انجام می‌شود؛ هر کدام که زودتر تأیید کند
  // دکمهٔ پرداخت شهریه برای ورزشکار روشن می‌شود.
  const approved = Number(e.coach_approved) === 1 || Number(e.manager_approved) === 1;
  const mine = (role === 'coach' ? Number(e.coach_approved) : Number(e.manager_approved)) === 1;
  const payLine =
    e.payment_status === 'receipt'
      ? '<span class="sub">رسید واریز فرستاده شده — با تأیید شما شهریه پرداخت‌شده ثبت می‌شود</span>'
      : e.payment_status === 'unpaid'
        ? `<span class="sub">شهریه: ${money(fee)} — ${
            approved ? 'پرداخت شهریه برای ورزشکار فعال شد' : 'در انتظار تأیید و بعد پرداخت شهریه'
          }</span>`
        : '';
  const completeLine =
    fee > 0
      ? approved
        ? 'ثبت‌نام بعد از پرداخت شهریه تکمیل می‌شود'
        : 'با تأیید شما دکمهٔ پرداخت شهریه برای ورزشکار روشن می‌شود'
      : `با تأیید شما یا ${withWhom} تکمیل می‌شود`;
  return `
  <div class="row">
    <div class="row-main"><b>${esc(e.athlete_name)}</b>
      <span class="sub">${esc(e.class_name)}${e.coach_name ? ' · مربی: ' + esc(e.coach_name) : ''}${e.athlete_phone ? ' · ' + esc(e.athlete_phone) : ''}</span>
      ${payLine}
      <span class="sub">${completeLine}</span>
    </div>
    <div class="row-side">
      ${e.receipt_id ? `<a class="btn ghost small" href="/api/payments/receipts/${e.receipt_id}" target="_blank" rel="noopener" data-receipt-open="${e.receipt_id}">مشاهدهٔ رسید</a>` : ''}
      ${
        mine && e.payment_status !== 'receipt'
          ? '<span class="pill soft">تأیید شده</span>'
          : `<button class="btn ok small" type="button" data-approve-enroll="${e.id}">تأیید ثبت‌نام</button>`
      }
    </div>
  </div>`;
}

function bindEnrollmentApprovals(root, role, after) {
  root.querySelectorAll('[data-approve-enroll]').forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const res = await API(`/${role}/enrollments/${btn.dataset.approveEnroll}/approve`, { method: 'POST' });
        toast(res && res.awaitingPayment ? 'تأیید شد؛ دکمهٔ پرداخت شهریه برای ورزشکار روشن شد' : 'ثبت‌نام تأیید شد');
        await after();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
      }
    };
  });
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

// وضعیت شهریهٔ یک ثبت‌نام، برای نمایش کنار نام ورزشکار
function payBadge(fee, status) {
  const st = String(status || '');
  if (Number(fee || 0) === 0) return '<span class="badge soft">بدون شهریه</span>';
  if (st === 'paid') return '<span class="badge ok">شهریه پرداخت‌شده</span>';
  if (st === 'receipt') return '<span class="badge warn">رسید در انتظار تأیید</span>';
  return '<span class="badge bad">در انتظار پرداخت شهریه</span>';
}

// ورزشکاران را بر اساس کلاس دسته‌بندی می‌کند (ترتیب کلاس‌ها از سرور می‌آید)
function classAthleteGroups(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = String(r.class_id);
    if (!groups.has(key)) groups.set(key, { name: r.class_name, coach: r.coach_name, rows: [] });
    groups.get(key).rows.push(r);
  }
  return [...groups.values()];
}

function athleteGroupBlock(g, rowFn) {
  return `
  <div class="ath-group">
    <div class="ath-group-head">
      <div class="row-main"><b>${esc(g.name)}</b><span class="sub">${g.coach ? 'مربی: ' + esc(g.coach) : 'بدون کلاس'}</span></div>
      <span class="pill soft">${g.rows.length} ورزشکار</span>
    </div>
    ${g.rows.map(rowFn).join('')}
  </div>`;
}

function managerAthleteRow(a) {
  return `
  <div class="row">
    <div class="row-main"><b>${esc(a.athlete_name)}</b>
      <span class="sub" dir="ltr">${esc(a.athlete_phone)}</span></div>
    <div class="row-side">${payBadge(a.fee, a.payment_status)}</div>
  </div>`;
}

function managerNoClassRow(a) {
  return `
  <div class="row">
    <div class="row-main"><b>${esc(a.name)}</b>
      <span class="sub" dir="ltr">${esc(a.phone)}</span></div>
    <div class="row-side"><span class="badge soft">بدون ثبت‌نام در کلاس</span></div>
  </div>`;
}

// ورزشکاران باشگاه: هر کلاس یک دسته، و ورزشکاران بدون کلاس در دستهٔ آخر
function managerAthletesBody(d) {
  const rows = d.classAthletes || [];
  const inClass = new Set(rows.map((r) => String(r.athlete_id)));
  const blocks = classAthleteGroups(rows).map((g) => athleteGroupBlock(g, managerAthleteRow));
  const noClass = (d.athletes || []).filter((a) => !inClass.has(String(a.id)));
  if (noClass.length) {
    blocks.push(athleteGroupBlock({ name: 'ورزشکاران بدون کلاس', coach: '', rows: noClass }, managerNoClassRow));
  }
  return blocks.length
    ? `<div class="stack">${blocks.join('')}</div>`
    : '<div class="hint block">هنوز ورزشکاری در کلاس‌ها ثبت‌نام نکرده است.</div>';
}

function coachAthleteRow(a) {
  return `
  <div class="athlete-item">
    <div class="row">
      <div class="row-main"><b>${esc(a.athlete_name)}</b></div>
      <div class="row-side">${payBadge(a.fee, a.payment_status)}<a class="pill phone" dir="ltr" href="tel:${esc(a.athlete_phone)}">${esc(a.athlete_phone)}</a></div>
    </div>
    <div class="actions wrap-actions">
      <button type="button" class="btn ghost small" data-plan="${a.athlete_id}" data-plan-kind="training">برنامهٔ تمرین${a.training_body ? ' ✓' : ''}</button>
      <button type="button" class="btn ghost small" data-plan="${a.athlete_id}" data-plan-kind="nutrition">برنامهٔ تغذیه${a.nutrition_body ? ' ✓' : ''}</button>
    </div>
  </div>`;
}

/* ---------------- گزارش مالی باشگاه ---------------- */

// «آبان ۱۴۰۵» از ماه میلادی ذخیره‌شده (YYYY-MM)
function jalaliMonthLabel(ym) {
  const j = isoToJalali(`${String(ym || '').slice(0, 7)}-01`);
  return j ? `${J_MONTHS[j.jm - 1]} ${faNum(j.jy)}` : String(ym || '');
}

const providerLabel = (p) =>
  p === 'zarinpal' ? 'زرین‌پال' : p === 'sandbox' ? 'درگاه آزمایشی' : 'درگاه بانکی';

function financeStat(icon, value, label) {
  return `<div class="stat passive">
    <span class="ic">${icon}</span>
    <div><b>${value}</b><small>${label}</small></div>
  </div>`;
}

function financeClassRow(c) {
  const paid = Number(c.paid_count) || 0;
  const enrolled = Number(c.enrolled) || 0;
  const notes = [];
  if (Number(c.receipt_amount)) {
    notes.push(`رسید در انتظار تأیید: ${money(c.receipt_amount)} (${faNum(c.receipt_count)} نفر)`);
  }
  if (Number(c.unpaid_amount)) {
    notes.push(`در انتظار پرداخت: ${money(c.unpaid_amount)} (${faNum(c.unpaid_count)} نفر)`);
  }
  const cls = !paid ? 'soft' : paid >= enrolled ? 'ok' : 'warn';
  return `
  <div class="row">
    <div class="row-main"><b>${esc(c.name)}</b>
      <span class="sub">${esc(c.coach_name)} · شهریهٔ هر نفر ${money(c.fee)}</span>
      ${notes.length ? `<span class="sub">${notes.join(' · ')}</span>` : ''}</div>
    <div class="row-side">
      <b>${money(c.paid_amount)}</b>
      <span class="badge ${cls}">پرداخت‌شده ${faNum(paid)} از ${faNum(enrolled)}</span>
    </div>
  </div>`;
}

function financeTxRow(t) {
  const online = t.method === 'online';
  const meta = online ? providerLabel(t.provider) : 'رسید بانکی تأییدشده';
  return `
  <div class="row">
    <div class="row-main"><b>${esc(t.athlete_name)}</b>
      <span class="sub">${esc(t.class_name)} — ${meta}${t.ref ? ` — کد پیگیری ${faNum(t.ref)}` : ''}</span></div>
    <div class="row-side">
      <b>${money(t.amount)}</b>
      <span class="sub">${fmtDate(t.at)}</span>
    </div>
  </div>`;
}

function financeMonthRow(m) {
  return `
  <div class="row">
    <div class="row-main"><b>${jalaliMonthLabel(m.month)}</b>
      <span class="sub">${faNum(m.cnt)} پرداخت</span></div>
    <div class="row-side"><b>${money(m.total)}</b></div>
  </div>`;
}

async function renderManager() {
  const d = await API('/manager/overview');

  // صفحهٔ «سیاست تبادل جلسه»: مربی تأیید می‌کند / خودکار / غیرفعال
  if (state.sub === 'mgr-swap-policy') {
    const p = await API('/manager/swap-policy');
    app.innerHTML = shell(`
      ${subHead('سیاست تبادل جلسه', p.label)}
      <section class="panel">
        <div class="hint block">تبادل جلسه بین دو ورزشکار هم‌رشتهٔ یک مربی انجام می‌شود و ظرفیت کلاس‌ها را تغییر نمی‌دهد.</div>
        <form class="form" id="swapPolicyForm">
          ${p.options
            .map(
              (o) => `<label class="radio-row">
                <input type="radio" name="swapPolicy" value="${esc(o.value)}" ${
                  o.value === p.policy ? 'checked' : ''
                }>
                <span>${esc(o.label)}</span>
              </label>`,
            )
            .join('')}
          <button class="btn" type="submit" id="swapPolicySave">ذخیرهٔ سیاست</button>
        </form>
      </section>`);
    bindShell();
    const form = $('#swapPolicyForm');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const picked = (form.querySelector('input[name=swapPolicy]:checked') || {}).value;
      if (!picked) return toast('یکی از گزینه‌ها را انتخاب کنید', 'err');
      const btn = $('#swapPolicySave');
      btn.disabled = true;
      try {
        await API('/manager/swap-policy', { method: 'PUT', body: { policy: picked } });
        toast('سیاست تبادل جلسه ذخیره شد');
        await renderManager();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
      }
    };
    window.scrollTo({ top: 0 });
    return;
  }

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

  // صفحهٔ «گزارش مالی»: شهریه‌های واریزشده به تفکیک کلاس، ماه و آخرین واریزی‌ها
  if (state.sub === 'mgr-finance') {
    const f = await API('/manager/finance');
    const s = f.summary || {};
    const classes = f.classes || [];
    const recent = f.recent || [];
    const months = f.months || [];
    app.innerHTML = shell(`
      ${subHead('گزارش مالی باشگاه', `جمع شهریه‌های واریزشده: ${money(s.total)}`)}
      <section class="panel">
        <h3>شهریه‌های واریزشده</h3>
        <div class="finance-total">${money(s.total)}</div>
        <div class="hint">${faNum(s.count)} پرداخت ثبت‌شده${Number(s.count) ? ` — میانگین هر پرداخت ${money(s.average)}` : ''}</div>
      </section>
      <section class="stats">
        ${financeStat('📅', money(s.monthTotal), `واریزی ${jalaliMonthLabel(s.month)}`)}
        ${financeStat('🧾', money(s.receiptTotal), `${faNum(s.receiptCount)} رسید در انتظار تأیید`)}
        ${financeStat('⏳', money(s.unpaidTotal), `${faNum(s.unpaidCount)} ثبت‌نام در انتظار پرداخت`)}
      </section>
      <section class="panel">
        <h3>شهریه به تفکیک کلاس</h3>
        ${
          classes.length
            ? classes.map(financeClassRow).join('')
            : '<div class="hint block">هنوز ورزشکاری در کلاس‌ها ثبت‌نام نکرده است.</div>'
        }
      </section>
      <section class="panel">
        <h3>آخرین واریزی‌ها</h3>
        ${recent.length ? recent.map(financeTxRow).join('') : '<div class="hint block">هنوز شهریه‌ای واریز نشده است.</div>'}
      </section>
      ${
        months.length
          ? `<section class="panel"><h3>ماه‌های گذشته</h3>${months.map(financeMonthRow).join('')}</section>`
          : ''
      }
      <div class="hint">مبلغ‌ها شامل پرداخت آنلاین و رسیدهای تأییدشده است؛ رسیدهای در انتظار تأیید در بخش «ثبت‌نام‌های در انتظار تأیید شما» در پنل اصلی دیده می‌شوند.</div>`);
    bindShell();
    window.scrollTo({ top: 0 });
    return;
  }

  if (state.sub) {
    const pages = {
      'mgr-athletes': {
        title: 'ورزشکاران باشگاه',
        meta: `${d.athletes.length} ورزشکار`,
        body: d.athletes.length
          ? managerAthletesBody(d)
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
      bindRequestActions(app, renderManager);
      window.scrollTo({ top: 0 });
      return;
    }
    state.sub = null;
  }

  const welcome = state.justRegisteredManager
    ? `<section class="panel welcome">
         <h3>حساب مدیر شما ساخته شد 🎉</h3>
         <p class="hint">برای شروع، لطفاً رشته‌های ورزشی باشگاه را تعریف کنید.</p>
         <div class="actions wrap-actions">
           <button class="btn" type="button" data-goto="mgr-sports">تعریف رشته‌های ورزشی</button>
           <button class="btn ghost" type="button" id="dismissWelcome">بستن</button>
         </div>
       </section>`
    : '';

  app.innerHTML = shell(`
    <h2 class="page-title">پنل مدیر باشگاه</h2>

    ${welcome}

    <section class="stats">
      ${tile('🏃', d.counts.athletes, 'ورزشکار', { goto: 'mgr-athletes' })}
      ${tile('🧑‍🏫', d.counts.coaches, 'مربی', { goto: 'mgr-coaches' })}
      ${tile('🗓', d.counts.classes, 'کلاس', { goto: 'mgr-classes' })}
      ${tile('🏷', d.counts.sports, 'رشتهٔ ورزشی', { goto: 'mgr-sports' })}
      ${tile('⏱', d.today.length, 'کلاس امروز', { goto: 'mgr-today' })}
      ${tile('💰', faNum(Number(d.counts.collected || 0).toLocaleString('en-US')), 'تومان شهریه واریزشده', { goto: 'mgr-finance' })}
      ${tile('📩', d.counts.pending, 'درخواست در انتظار', { goto: 'mgr-requests' })}
      ${tile('🔁', 'تبادل', 'سیاست تبادل جلسه', { goto: 'mgr-swap-policy' })}
    </section>

    ${
      (d.pendingEnrollments || []).length
        ? `<section class="panel" id="mgrPendingEnroll">
             <h3>ثبت‌نام‌های در انتظار تأیید شما (${d.pendingEnrollments.length})</h3>
             <div class="hint">با تأیید شما یا مربی کلاس، دکمهٔ «پرداخت شهریه» برای ورزشکار روشن می‌شود و ثبت‌نام بعد از پرداخت تکمیل می‌شود.</div>
             ${d.pendingEnrollments.map((e) => pendingEnrollmentRow(e, 'manager')).join('')}
           </section>`
        : ''
    }

    <div class="hint">برای دیدن جزئیات هر بخش روی آن کلیک کنید.</div>
  `);
  bindShell();
  bindEnrollmentApprovals(app, 'manager', renderManager);
  const dismiss = $('#dismissWelcome');
  if (dismiss) {
    dismiss.onclick = () => {
      state.justRegisteredManager = false;
      renderManager();
    };
  }
}

async function renderCoach() {
  const d = await API('/coach/overview');
  // «در انتظار» شامل درخواست‌های منتظر مربی هم می‌شود
  const pending = d.requests.filter((r) => r.status === 'pending' || r.status === 'coach_pending').length;

  // صفحهٔ «ورزشکاران من»: نام و شمارهٔ ورزشکاران کلاس‌های این مربی
  if (state.sub === 'coach-athletes') {
    app.innerHTML = shell(`
      ${subHead('ورزشکاران من', `${d.athletes.length} ورزشکار در کلاس‌های شما`)}
      <section class="panel">
        ${
          (d.classAthletes || []).length
            ? `<div class="stack">${classAthleteGroups(d.classAthletes)
                .map((g) => athleteGroupBlock(g, coachAthleteRow))
                .join('')}</div>`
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
          <span class="hint">برای هر روز، ساعت شروع و پایان کلاس را وارد کنید.</span>
        </label>
        <div class="full">
          <button class="btn ghost small" type="button" id="addSlot">+ افزودن روز دیگر</button>
        </div>
        <label>تاریخ شروع دوره<input id="clsStart" type="text" readonly placeholder="انتخاب تاریخ شمسی"></label>
        <div class="full" id="jpWrapStart" hidden>
          <div class="jp">
            <div class="jp-head">
              <button type="button" class="btn ghost small" data-jp-prev>‹</button>
              <b id="jpTitleStart"></b>
              <button type="button" class="btn ghost small" data-jp-next>›</button>
            </div>
            <div class="jp-grid jp-days-head">
              ${WEEKDAYS.map((w) => `<span>${w.slice(0, 1)}</span>`).join('')}
            </div>
            <div class="jp-grid" id="jpDaysStart"></div>
            <div class="jp-actions">
              <button type="button" class="btn ghost small" data-jp-today>امروز</button>
              <button type="button" class="btn ghost small" data-jp-clear>پاک کردن تاریخ</button>
            </div>
          </div>
        </div>
        <label>تاریخ پایان دوره<input id="clsEnd" type="text" readonly placeholder="انتخاب تاریخ شمسی"></label>
        <div class="full" id="jpWrapEnd" hidden>
          <div class="jp">
            <div class="jp-head">
              <button type="button" class="btn ghost small" data-jp-prev>‹</button>
              <b id="jpTitleEnd"></b>
              <button type="button" class="btn ghost small" data-jp-next>›</button>
            </div>
            <div class="jp-grid jp-days-head">
              ${WEEKDAYS.map((w) => `<span>${w.slice(0, 1)}</span>`).join('')}
            </div>
            <div class="jp-grid" id="jpDaysEnd"></div>
            <div class="jp-actions">
              <button type="button" class="btn ghost small" data-jp-today>امروز</button>
              <button type="button" class="btn ghost small" data-jp-clear>پاک کردن تاریخ</button>
            </div>
          </div>
        </div>
        <div class="full hint">تاریخ شروع و پایان دوره اختیاری است؛ اگر خالی بماند جلسات از امروز محاسبه می‌شود.</div>
        <label>ظرفیت ورزشکار<input id="clsCapacity" type="number" min="1" max="200" placeholder="مثلاً ۱۲" required></label>
        <label>تعداد جلسات<input id="clsSessions" type="number" min="1" max="100" placeholder="مثلاً ۸" required></label>
        <label>شهریهٔ کلاس (تومان)<input id="clsFee" type="number" min="0" step="1000" inputmode="numeric" placeholder="مثلاً ۱۲۰۰۰۰۰" value="1200000">
          <span class="hint">ثبت‌نام کلاس‌های دارای شهریه تا پرداخت شهریه توسط ورزشکار تکمیل نمی‌شود. برای کلاس رایگان ۰ بگذارید.</span>
        </label>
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

  const welcome = state.justRegisteredCoach
    ? `<section class="panel welcome">
         <h3>حساب مربی شما ساخته شد 🎉</h3>
         <p class="hint">برای شروع، لطفاً اولین کلاس خود را بسازید.</p>
         <div class="actions wrap-actions">
           <button class="btn" type="button" data-goto="coach-classes">ساخت کلاس جدید</button>
           <button class="btn ghost" type="button" id="dismissWelcome">بستن</button>
         </div>
       </section>`
    : '';

  app.innerHTML = shell(`
    <h2 class="page-title">پنل مربی</h2>

    ${welcome}

    <section class="stats">
      ${tile('🏃', d.athletesCount, 'ورزشکار من', { goto: 'coach-athletes' })}
      ${tile('🗓', d.classes.length, 'کلاس من', { goto: 'coach-classes' })}
      ${tile('📩', pending, 'درخواست در انتظار', { goto: 'coach-requests' })}
      ${tile('🥇', d.sports.length, 'رشته', { goto: 'coach-sports' })}
    </section>

    ${
      (d.pendingEnrollments || []).length
        ? `<section class="panel" id="coachPendingEnroll">
             <h3>ثبت‌نام‌های در انتظار تأیید شما (${d.pendingEnrollments.length})</h3>
             <div class="hint">با تأیید شما دکمهٔ «پرداخت شهریه» برای ورزشکار روشن می‌شود؛ ثبت‌نام بعد از پرداخت شهریه تکمیل می‌شود.</div>
             ${d.pendingEnrollments.map((e) => pendingEnrollmentRow(e, 'coach')).join('')}
           </section>`
        : ''
    }

    <div class="hint">برای دیدن کلاس‌ها، ورزشکاران و درخواست‌ها روی هر بخش کلیک کنید.</div>
  `);
  bindShell();
  bindEnrollmentApprovals(app, 'coach', renderCoach);
  const dismiss = $('#dismissWelcome');
  if (dismiss) {
    dismiss.onclick = () => {
      state.justRegisteredCoach = false;
      renderCoach();
    };
  }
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
  const slots = [{ weekday: 0, time: '', end_time: '' }];

  const paintSlots = () => {
    slotBox.innerHTML = slots
      .map(
        (s, i) => `
      <div class="slot-row">
        <select data-slot-day="${i}" aria-label="روز هفته">
          ${WEEKDAYS.map((w, j) => `<option value="${j}" ${Number(s.weekday) === j ? 'selected' : ''}>${w}</option>`).join('')}
        </select>
        <input data-slot-time="${i}" type="time" value="${esc(s.time || '')}" aria-label="ساعت شروع" required>
        <input data-slot-end="${i}" type="time" value="${esc(s.end_time || '')}" aria-label="ساعت پایان" required>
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
    slotBox.querySelectorAll('[data-slot-end]').forEach((el) => {
      el.onchange = () => {
        slots[Number(el.dataset.slotEnd)].end_time = el.value;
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

  const setPeriod = (el, iso) => {
    el.dataset.iso = iso || '';
    el.value = iso ? jalaliLabel(iso) : '';
  };

  // هر تاریخ تقویم مستقل خودش را دارد تا زیر همان فیلد باز شود
  const pickers = {
    start: { el: startEl, wrap: $('#jpWrapStart'), days: $('#jpDaysStart'), title: $('#jpTitleStart'), view: null },
    end: { el: endEl, wrap: $('#jpWrapEnd'), days: $('#jpDaysEnd'), title: $('#jpTitleEnd'), view: null },
  };
  const closePicker = (which) => {
    pickers[which].wrap.hidden = true;
  };
  const closeAll = () => {
    closePicker('start');
    closePicker('end');
  };
  const isOpen = (which) => !pickers[which].wrap.hidden;

  const chooseDay = (which, iso) => {
    if (which === 'end') {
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
    closePicker(which);
  };

  const paintPicker = (which) => {
    const p = pickers[which];
    p.title.textContent = `${J_MONTHS[p.view.jm - 1]} ${faNum(p.view.jy)}`;
    const selected = p.el.dataset.iso || '';
    const today = todayIso();
    const offset = (new Date(jalaliToIso(p.view.jy, p.view.jm, 1) + 'T12:00:00Z').getUTCDay() + 1) % 7;
    const cells = [];
    for (let i = 0; i < offset; i += 1) cells.push('<span></span>');
    for (let d = 1; d <= jalaliMonthLength(p.view.jy, p.view.jm); d += 1) {
      const iso = jalaliToIso(p.view.jy, p.view.jm, d);
      cells.push(
        `<button type="button" class="jp-day${iso === selected ? ' sel' : ''}${iso === today ? ' today' : ''}" data-jp-day="${iso}">${faNum(d)}</button>`,
      );
    }
    p.days.innerHTML = cells.join('');
    p.days.querySelectorAll('[data-jp-day]').forEach((b) => {
      b.onclick = () => chooseDay(which, b.dataset.jpDay);
    });
  };

  const openPicker = (which) => {
    if (isOpen(which)) {
      closePicker(which);
      return;
    }
    closeAll();
    const p = pickers[which];
    const j = isoToJalali(p.el.dataset.iso) || isoToJalali(todayIso());
    p.view = { jy: j.jy, jm: j.jm };
    p.wrap.hidden = false;
    paintPicker(which);
  };

  startEl.onclick = () => openPicker('start');
  endEl.onclick = () => openPicker('end');

  ['start', 'end'].forEach((which) => {
    const p = pickers[which];
    p.wrap.querySelector('[data-jp-prev]').onclick = () => {
      p.view.jm -= 1;
      if (p.view.jm < 1) {
        p.view.jm = 12;
        p.view.jy -= 1;
      }
      paintPicker(which);
    };
    p.wrap.querySelector('[data-jp-next]').onclick = () => {
      p.view.jm += 1;
      if (p.view.jm > 12) {
        p.view.jm = 1;
        p.view.jy += 1;
      }
      paintPicker(which);
    };
    p.wrap.querySelector('[data-jp-today]').onclick = () => chooseDay(which, todayIso());
    p.wrap.querySelector('[data-jp-clear]').onclick = () => {
      setPeriod(p.el, '');
      closePicker(which);
    };
  });

  const submitBtn = $('#clsSubmit');
  const cancelWrap = $('#clsCancelWrap');

  const resetForm = () => {
    state.editClassId = null;
    form.reset();
    slots.length = 0;
    slots.push({ weekday: 0, time: '', end_time: '' });
    paintSlots();
    setPeriod(startEl, '');
    setPeriod(endEl, '');
    closeAll();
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
    $('#clsFee').value = Number(c.fee) || 0;
    setPeriod(startEl, c.start_date);
    setPeriod(endEl, c.end_date);
    closeAll();
    slots.length = 0;
    const list = c.schedules && c.schedules.length ? c.schedules : [{ weekday: c.weekday, time: c.time, end_time: c.end_time }];
    list.forEach((s) => slots.push({ weekday: Number(s.weekday), time: s.time, end_time: s.end_time || '' }));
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
    slots.push({ weekday: (Number(last.weekday) + 1) % 7, time: last.time || '', end_time: last.end_time || '' });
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
        end_time: row.querySelector('[data-slot-end]').value,
      }));
      const badSlot = schedules.find(
        (s) => !s.time || !s.end_time || (s.end_time <= s.time && s.end_time !== '00:00'),
      );
      if (badSlot) throw new Error('ساعت شروع و پایان هر روز را درست وارد کنید (پایان باید بعد از شروع باشد)');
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
          capacity: Number(enDigits($('#clsCapacity').value)),
          sessions: Number(enDigits($('#clsSessions').value)),
          fee: Number(enDigits($('#clsFee') ? $('#clsFee').value : '0')) || 0,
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
  const incomingCount = (d.incomingSwaps || []).length;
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

  // جلسه‌های تبادل‌شده — چه به‌عنوان درخواست‌دهنده، چه به‌عنوان پذیرنده
  const swapRows = [
    ...d.requests
      .filter((r) => r.type === 'swap' && ['peer_pending', 'coach_pending', 'approved'].includes(r.status))
      .map((r) => ({ ...r, swapRole: 'owner' })),
    ...(d.incomingSwapHistory || [])
      .filter((r) => r.type === 'swap' && r.peer_athlete_id && ['coach_pending', 'approved'].includes(r.status))
      .map((r) => ({ ...r, swapRole: 'peer' })),
  ];

  // جلسه‌های کلاس انتخاب‌شده که قبلاً برای جابجایی ثبت شده‌اند
  const usedFrom = new Set(
    d.requests
      .filter(
        (r) =>
          r.type === 'transfer' &&
          (r.status === 'pending' || r.status === 'approved') &&
          r.from_session &&
          cc &&
          String(r.from_class_id) === String(cc.id),
      )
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
                               (r.status === 'pending' || r.status === 'approved') &&
                               r.from_session === dt &&
                               String(r.from_class_id) === String(cc.id),
                           );
                           // جلسهٔ این تاریخ یا به کلاس دیگری تبادل شده، یا من جلسهٔ کلاس مقصد را پذیرفته‌ام
                           const swapOut = d.requests.find(
                             (r) =>
                               r.type === 'swap' &&
                               (r.status === 'peer_pending' || r.status === 'coach_pending' || r.status === 'approved') &&
                               String(r.from_class_id) === String(cc.id) &&
                               pairsOf(r).some((p) => p.from === dt),
                           );
                           const outPair = swapOut ? pairsOf(swapOut).find((p) => p.from === dt) : null;
                           const swapIn = (d.incomingSwapHistory || []).find(
                             (r) =>
                               r.type === 'swap' &&
                               (r.status === 'coach_pending' || r.status === 'approved') &&
                               String(r.to_class_id) === String(cc.id) &&
                               pairsOf(r).some((p) => p.to === dt),
                           );
                           const inPair = swapIn ? pairsOf(swapIn).find((p) => p.to === dt) : null;
                           const state2 = swapOut
                             ? `<span class="badge ${swapOut.status === 'approved' ? 'ok' : 'warn'}">${
                                 swapOut.status === 'approved'
                                   ? `تبادل شد با جلسهٔ ${faDate(outPair.to)} از «${esc(swapOut.to_class)}»`
                                   : `در انتظار تبادل با جلسهٔ ${faDate(outPair.to)} از «${esc(swapOut.to_class)}»`
                               }</span>`
                             : swapIn
                               ? `<span class="badge ${swapIn.status === 'approved' ? 'ok' : 'warn'}">${
                                   swapIn.status === 'approved'
                                     ? `تبادل شد با جلسهٔ ${faDate(inPair.from)} از «${esc(swapIn.from_class)}»`
                                     : `در انتظار تأیید مربی برای تبادل با «${esc(swapIn.from_class)}»`
                                 }</span>`
                               : moved
                                 ? `<span class="badge ${moved.status === 'approved' ? 'ok' : 'warn'}">${
                                     moved.status === 'approved'
                                       ? `منتقل شد به ${esc(moved.to_class)} — ${faDate(moved.to_session)}`
                                       : `در انتظار انتقال به ${esc(moved.to_class)}`
                                   }</span>`
                                 : '<span class="badge soft">در کلاس خودم</span>';
                           return `<div class="session-item">
                             <span>${faWeekday(dt)} ${faDate(dt)}</span>
                             ${state2}
                           </div>`;
                         })
                         .join('')
                     : '<div class="hint block">جلسه‌ای برای آینده باقی نمانده است.</div>'
                 }
               </div>
               ${
                 swapRows.length
                   ? `<div class="sessions-head">جلسه‌های تبادل‌شدهٔ من</div>
                      <div class="session-list">
                        ${swapRows
                          .map(
                            (r) => `<div class="session-item">
                              <span>${pairsOf(r)
                                .map(
                                  (p) =>
                                    `${faDate(p.from)} از «${esc(r.from_class)}» ↔ ${faDate(p.to)} از «${esc(
                                      r.to_class || '—',
                                    )}»`,
                                )
                                .join('<br>')}</span>
                              <span class="badge ${r.status === 'approved' ? 'ok' : 'warn'}">${
                                r.status === 'approved'
                                  ? 'تبادل تأیید شد'
                                  : r.status === 'coach_pending'
                                    ? 'در انتظار تأیید مربی'
                                    : r.swapRole === 'owner'
                                      ? 'در انتظار پذیرش هم‌رشته'
                                      : 'در انتظار تأیید مربی'
                              }</span>
                            </div>`,
                          )
                          .join('')}
                      </div>`
                   : ''
               }`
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

  // صفحهٔ «تابلوی تبادل»: کلاس مبدأ، کلاس‌های هم‌رشتهٔ همان مربی و درخواست‌های باز
  if (state.sub === 'athlete-swap') {
    const board = await API('/athlete/swap' + (cc ? `?classId=${cc.id}` : ''));
    const src = board.source;
    app.innerHTML = shell(`
      ${subHead('تبادل جلسه', board.policyLabel || '')}
      ${classPick()}
      ${
        board.policy === 'off'
          ? '<section class="panel"><div class="hint block">تبادل جلسه در این باشگاه غیرفعال است.</div></section>'
          : !src
            ? '<section class="panel"><div class="hint block">برای تبادل ابتدا باید در کلاسی ثبت‌نام باشید.</div></section>'
            : `<section class="panel">
                 <div class="swap-alert">
                   کلاس شما: <b>${esc(src.name)}</b> · ${esc(src.sport)} · ${esc(src.schedule)}
                   <div class="meta">${faNum(src.freeDates.length)} جلسهٔ آزاد برای تبادل</div>
                 </div>
                 <div class="hint block">جلسهٔ آزاد یعنی هنوز در هیچ درخواست جابجایی یا تبادلی رزرو نشده است.</div>
               </section>
               <section class="panel">
                 <h3>کلاس‌های هم‌رشتهٔ ${esc(src.coach_name)}</h3>
                 <div class="hint">درخواست برای «کلاس مقصد» ساخته می‌شود، نه برای یک نفر؛ همهٔ ورزشکاران آن کلاس درخواست را می‌بینند و هر کس مایل باشد قبول می‌کند.</div>
                 ${
                   board.targets.length
                     ? board.targets
                         .map(
                           (c) => `<div class="row">
                             <div class="row-main"><b>${esc(c.name)}</b>
                               <span class="sub">${esc(c.sport)} · ${esc(c.schedule)}</span>
                               <span class="sub">${faNum(c.classmates)} ورزشکار در این کلاس</span></div>
                             <div class="row-side">
                               <button class="btn small" type="button" data-swap-target="${c.id}" ${
                                 c.classmates ? '' : 'disabled'
                               }>${c.classmates ? 'درخواست تبادل' : 'کلاس خالی است'}</button>
                             </div>
                           </div>`,
                         )
                         .join('')
                     : '<div class="hint block">کلاس هم‌رشتهٔ دیگری از این مربی برای شما نیست.</div>'
                 }
               </section>`
      }
      ${
        (board.openRequests || []).length
          ? `<section class="panel">
               <h3>درخواست‌های باز کلاس‌های ${src ? esc(src.coach_name) : ''}</h3>
               ${board.openRequests.map((r) => requestRow(r, false)).join('')}
             </section>`
          : ''
      }`);
    bindShell();
    bindRequestActions(app, renderAthlete);
    app.querySelectorAll('[data-swap-target]').forEach((btn) => {
      btn.onclick = () =>
        goTo({
          sub: 'athlete-swap-new',
          classId: src ? src.id : null,
          swapTargetClass: Number(btn.dataset.swapTarget),
        });
    });
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «ساخت درخواست تبادل»: یک درخواست برای کلاس مقصد
  if (state.sub === 'athlete-swap-new') {
    const board = await API('/athlete/swap' + (cc ? `?classId=${cc.id}` : ''));
    const src = board.source;
    const target =
      src && ((board.targets || []).find((c) => Number(c.id) === Number(state.swapTargetClass)) || board.targets[0]);
    app.innerHTML = shell(`
      ${subHead('درخواست تبادل جلسه', target ? `کلاس مقصد: ${target.name}` : '')}
      ${
        !src || !target
          ? '<section class="panel"><div class="hint block">این کلاس دیگر برای تبادل در دسترس نیست؛ از تابلوی تبادل دوباره انتخاب کنید.</div></section>'
          : `<section class="panel">
              <form class="form" id="swapForm">
                <label>کلاس مقصد (هم‌رشتهٔ ${esc(src.coach_name)})
                  <select id="swapTarget" required>
                    ${(board.targets || [])
                      .map(
                        (c) =>
                          `<option value="${c.id}" ${
                            Number(c.id) === Number(target.id) ? 'selected' : ''
                          }>${esc(c.name)} — ${esc(c.schedule)} (${faNum(c.classmates)} ورزشکار)</option>`,
                      )
                      .join('')}
                  </select>
                </label>
                <div class="pair-pick">
                  <label>۱) جلسه از کلاس شما (مبدأ)
                    <select id="swapFromDate">
                      ${
                        src.freeDates.length
                          ? `<option value="">— انتخاب جلسه —</option>${src.freeDates
                              .map((dt) => `<option value="${dt}">${faWeekday(dt)} ${faDate(dt)}</option>`)
                              .join('')}`
                          : '<option value="">جلسهٔ آزادی ندارید</option>'
                      }
                    </select>
                  </label>
                  <label>۲) جلسه از کلاس مقصد
                    <select id="swapToDate">
                      <option value="">— انتخاب جلسه —</option>
                    </select>
                  </label>
                </div>
                <div class="hint">
                  از فهرست اول یک جلسه و از فهرست دوم جلسهٔ متناظر را انتخاب کنید؛ همان جفت به ترتیب در فهرست پایین اضافه می‌شود.
                  جلسه‌ای که جفت شد از فهرست‌ها حذف می‌شود و دیگر قابل انتخاب نیست.
                </div>
                <div class="pairs-box" id="swapPairs"></div>
                <div class="swap-alert" id="swapInfo"></div>
                <div class="check-row">
                  <label class="check-box">
                    <input type="checkbox" id="swapAll">
                    <span>همهٔ جلسات باقی‌ماندهٔ دو کلاس را یک‌جا تبادل کن</span>
                  </label>
                  <div class="hint">
                    برای وقتی که می‌خواهید کل کلاس را با کلاسی دیگر عوض کنید. تعداد جلسات آزاد دو کلاس باید برابر باشد؛
                    در این حالت هر جلسهٔ مبدأ با یک جلسهٔ مقصد به ترتیب تاریخ جفت می‌شود.
                  </div>
                </div>
                <label>توضیح برای هم‌رشته‌ها (اختیاری)
                  <textarea id="swapNote" rows="2" maxlength="400" placeholder="مثلاً: آن روز مسافرتم…"></textarea>
                </label>
                <button class="btn" type="submit" id="swapSubmit" ${
                  src.freeDates.length ? '' : 'disabled'
                }>ثبت درخواست تبادل</button>
              </form>
              <div class="hint">بعد از ثبت، بلافاصله لینک همین درخواست را با دکمه‌های واتساپ/تلگرام برای گروه کلاس می‌فرستید. با قبول یک ورزشکار از کلاس مقصد، ${
                board.policy === 'auto' ? 'تبادل خودکار نهایی می‌شود' : 'درخواست برای تأیید مربی می‌رود'
              }؛ ثبت‌نام هیچ‌کدام از دو نفر تغییر نمی‌کند.</div>
            </section>`
      }`);
    bindShell();
    const form = $('#swapForm');
    const targetSel = $('#swapTarget');
    const toSel = $('#swapToDate');
    const fromSel = $('#swapFromDate');
    const allBox = $('#swapAll');
    const swapInfo = $('#swapInfo');
    const pairsBox = $('#swapPairs');
    const submitBtn = $('#swapSubmit');

    const pickedTarget = () => (board.targets || []).find((c) => String(c.id) === targetSel.value);
    // جفت‌های ساخته‌شده، به ترتیب انتخاب کاربر: [{ from, to }]
    let pairList = [];
    const dtLabel = (dt) => `${faWeekday(dt)} ${faDate(dt)}`;

    // هر فهرست فقط جلسه‌های جفت‌نشده را نشان می‌دهد تا یک جلسه دو بار انتخاب نشود
    const fillSelect = (sel, dates, used, emptyText) => {
      const keep = sel.value;
      const rest = dates.filter((dt) => !used.has(dt));
      sel.innerHTML = rest.length
        ? `<option value="">— انتخاب جلسه —</option>${rest
            .map((dt) => `<option value="${dt}">${dtLabel(dt)}</option>`)
            .join('')}`
        : `<option value="">${emptyText}</option>`;
      sel.disabled = !rest.length;
      sel.value = rest.includes(keep) ? keep : '';
    };

    // فهرست جفت‌ها؛ هر جفت دکمهٔ حذف دارد
    const paintPairList = () => {
      if (!pairList.length) {
        pairsBox.innerHTML =
          '<div class="hint">هنوز جفتی نساخته‌اید: از فهرست اول یک جلسه از کلاس خودتان و از فهرست دوم یک جلسه از کلاس مقصد انتخاب کنید.</div>';
        return;
      }
      pairsBox.innerHTML =
        `<div class="hint">${faNum(pairList.length)} جفت، به ترتیب انتخاب:</div>` +
        pairList
          .map(
            (p, i) => `<div class="pair-line">
              <span class="pair-no">${faNum(i + 1)}</span>
              <span class="pair-dates"><em class="pair-who">مبدأ</em>${dtLabel(p.from)}</span>
              <span class="pair-arrow">↔</span>
              <span class="pair-dates"><em class="pair-who">مقصد</em>${dtLabel(p.to)}</span>
              <button type="button" class="pair-remove" data-pair-remove="${i}" title="حذف این جفت" aria-label="حذف این جفت">×</button>
            </div>`,
          )
          .join('');
      pairsBox.querySelectorAll('[data-pair-remove]').forEach((btn) => {
        btn.onclick = () => {
          if (allBox) allBox.checked = false;
          pairList.splice(Number(btn.dataset.pairRemove), 1);
          paintAll();
        };
      });
    };

    const paintAll = () => {
      const picked = pickedTarget();
      const fromDates = src.freeDates || [];
      const toDates = (picked && picked.freeDates) || [];
      fillSelect(fromSel, fromDates, new Set(pairList.map((p) => p.from)), 'همهٔ جلسات شما جفت شده است');
      fillSelect(
        toSel,
        toDates,
        new Set(pairList.map((p) => p.to)),
        toDates.length ? 'همهٔ جلسات این کلاس جفت شده است' : 'جلسهٔ آزادی در این کلاس نیست',
      );
      paintPairList();
      if (submitBtn) submitBtn.disabled = !pairList.length || !fromDates.length;
    };

    // انتخاب جلسه از هر دو فهرست، همان جفت را به ترتیب به فهرست اضافه می‌کند
    const pickPair = () => {
      const from = fromSel.value;
      const to = toSel.value;
      if (from && to) {
        pairList.push({ from, to });
        fromSel.value = '';
        toSel.value = '';
      }
      paintAll();
    };

    // «همهٔ جلسات باقی‌مانده»: همهٔ جفت‌ها یک‌جا ساخته می‌شوند
    const applyAll = () => {
      if (!allBox) return;
      pairList = [];
      if (allBox.checked) {
        const picked = pickedTarget();
        const fromDates = [...(src.freeDates || [])].sort();
        const toDates = [...((picked && picked.freeDates) || [])].sort();
        if (!fromDates.length || fromDates.length !== toDates.length) {
          allBox.checked = false;
          swapInfo.innerHTML = `برای تبادل همهٔ جلسات، تعداد جلسات آزاد دو کلاس باید برابر باشد (شما ${faNum(
            fromDates.length,
          )} و مقصد ${faNum(toDates.length)} جلسه)؛ جفت‌ها را دستی بسازید.`;
          paintAll();
          return;
        }
        pairList = fromDates.map((dt, i) => ({ from: dt, to: toDates[i] }));
      }
      paintAll();
    };

    const paintTarget = () => {
      const picked = pickedTarget();
      pairList = [];
      if (allBox) allBox.checked = false;
      swapInfo.innerHTML = picked
        ? `کلاس <b>${esc(picked.name)}</b> · ${esc(picked.schedule)} · ${faNum(picked.classmates)} ورزشکار`
        : '';
      paintAll();
    };
    if (form && targetSel) {
      targetSel.onchange = paintTarget;
      fromSel.onchange = pickPair;
      toSel.onchange = pickPair;
      if (allBox) allBox.onchange = applyAll;
      paintAll();
    }
    if (form) {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const btn = $('#swapSubmit');
        btn.disabled = true;
        try {
          if (!pairList.length) throw new Error('حداقل یک جفت جلسه بسازید');
          const res = await API('/athlete/requests', {
            method: 'POST',
            body: {
              type: 'swap',
              classId: src.id,
              toClassId: Number($('#swapTarget').value),
              fromSessions: pairList.map((p) => p.from),
              toSessions: pairList.map((p) => p.to),
              pairs: pairList.map((p) => ({ from: p.from, to: p.to })),
              all: !!($('#swapAll') && $('#swapAll').checked),
              note: $('#swapNote').value,
            },
          });
          toast('درخواست تبادل ثبت شد؛ لینک آن را برای کلاس مقصد بفرستید');
          goTo({ sub: 'athlete-swap-sent', swapSent: res.id });
        } catch (err) {
          toast(err.message, 'err');
          btn.disabled = false;
        }
      };
    }
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «درخواست تبادل ثبت شد»: همان لحظه ارسال به واتساپ/تلگرام و کپی لینک
  if (state.sub === 'athlete-swap-sent') {
    const fresh = await API('/athlete/overview');
    const req = (fresh.requests || []).find((r) => Number(r.id) === Number(state.swapSent));
    app.innerHTML = shell(`
      ${subHead('درخواست تبادل ثبت شد', `درخواست شمارهٔ ${faNum(state.swapSent)}`)}
      ${
        req
          ? `<section class="panel">
               <div class="swap-alert">
                 <b>حالا آن را برای کلاس مقصد بفرستید</b>
                 <div class="hint">لینک زیر را در گروه واتساپ یا کانال تلگرام کلاس بفرستید تا هم‌رشته‌هایی که مایل‌اند قبول کنند.</div>
               </div>
               ${requestRow(req, false)}
               <div class="actions wrap-actions">
                 <button type="button" class="btn ghost small" data-goto="athlete-requests">همهٔ درخواست‌های من</button>
                 <button type="button" class="btn ghost small" data-back>بازگشت به پنل</button>
               </div>
             </section>`
          : '<section class="panel"><div class="hint block">این درخواست پیدا نشد.</div></section>'
      }`);
    bindShell();
    bindRequestActions(app, renderAthlete);
    window.scrollTo({ top: 0 });
    return;
  }

  // صفحهٔ «ثبت نام کلاس»: انتخاب مربی و کلاس + رزرو و پرداخت شهریه
  if (state.sub === 'athlete-enroll') {
    app.innerHTML = shell(`
      ${subHead('ثبت نام کلاس', my.length ? `${faNum(my.length)} کلاس فعال دارید` : 'مربی و کلاس مورد نظر را انتخاب کنید')}
      <section class="panel">
        <div class="hint block">با انتخاب مربی و کلاس، جای شما در آن کلاس <b>رزرو</b> می‌شود. ثبت‌نام بعد از <b>تأیید مربی</b> و پرداخت شهریه کامل می‌شود؛ دکمهٔ «پرداخت شهریه» تا تأیید مربی روشن نمی‌شود.</div>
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
          <div class="actions wrap-actions full">
            <button class="btn" type="submit" id="enrollBtn" disabled>ثبت نام کلاس</button>
            <button class="btn" type="button" id="enrollPayBtn">پرداخت شهریه</button>
          </div>
        </form>
      </section>`);
    bindShell();
    bindEnroll(d);
    bindPayButtons();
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
    const created = d.requests || [];
    const incomingPending = d.incomingSwaps || [];
    const incomingIds = new Set(incomingPending.map((r) => Number(r.id)));
    const incomingHistory = (d.incomingSwapHistory || []).filter((r) => !incomingIds.has(Number(r.id)));
    app.innerHTML = shell(`
      ${subHead('درخواست‌های من', `${faNum(created.length)} درخواست ساخته‌شده`)}
      ${
        incomingPending.length
          ? `<section class="panel">
               <h3>درخواست تبادل به کلاس شما (${faNum(incomingPending.length)})</h3>
               <div class="hint">با انتخاب یکی از جلسات خودتان تبادل را قبول می‌کنید (سیاست باشگاه: ${esc(d.swapPolicyLabel || '')}).</div>
               ${incomingPending.map((r) => requestRow(r, false)).join('')}
             </section>`
          : ''
      }
      ${
        incomingHistory.length
          ? `<section class="panel"><h3>تبادل‌های دریافتی</h3>
               ${incomingHistory.map((r) => requestRow(r, false)).join('')}
             </section>`
          : ''
      }
      <section class="panel">
        <h3>درخواست‌های ساخته‌شده</h3>
        ${
          created.length
            ? created.map((r) => requestRow(r, false)).join('')
            : '<div class="hint block">هنوز درخواستی نساخته‌اید.</div>'
        }
      </section>`);
    bindShell();
    bindRequestActions(app, renderAthlete);
    window.scrollTo({ top: 0 });
    return;
  }

  app.innerHTML = shell(`
    <h2 class="page-title">پنل ورزشکار</h2>

    <section class="stats two">
      ${tile('🎫', totalRemaining, 'جلسهٔ باقی‌مانده', { goto: 'athlete-sessions' })}
      ${tile('📩', pendingCount, 'درخواست', { goto: 'athlete-requests' })}
      ${tile('📋', planCount ? faNum(planCount) : '—', 'برنامه‌های من', { goto: 'athlete-plans' })}
      ${tile('🔁', incomingCount, 'تبادل برای کلاس شما', { goto: 'athlete-requests' })}
    </section>

    ${
      incomingCount
        ? `<section class="panel">
             <div class="swap-alert">
               <b>${faNum(incomingCount)} درخواست تبادل برای کلاس شما</b>
               <div class="hint">هم‌رشته‌های شما می‌خواهند جلسه‌ها را عوض کنند؛ از «درخواست‌ها» با انتخاب یکی از جلسات خودتان قبول کنید.</div>
               <div class="actions wrap-actions">
                 <button class="btn small" type="button" data-goto="athlete-requests">بررسی درخواست‌ها</button>
               </div>
             </div>
           </section>`
        : ''
    }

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
                    <button type="button" class="btn ghost small" data-goto-class="athlete-swap" data-class="${c.id}">تبادل جلسه</button>
                  </div>
                </div>`,
              )
              .join('')
          : '<div class="hint block">در حال حاضر در هیچ کلاسی ثبت‌نام نیستید.</div>'
      }
      <div class="actions wrap-actions">
        <button type="button" class="btn" data-goto="athlete-enroll">ثبت نام کلاس</button>
      </div>
    </section>

    ${
      (d.pendingClasses || []).length
        ? `<section class="panel">
             <h3>رزروهای من (${faNum(d.pendingClasses.length)})</h3>
             ${d.pendingClasses
                               .map((e) => {
                 const fee = Number(e.fee) || 0;
                 // هر کدام از مدیر یا مربی که تأیید کند، پرداخت برای ورزشکار فعال است
                 const approved = Number(e.coach_approved) === 1 || Number(e.manager_approved) === 1;
                 const unpaid = e.payment_status === 'unpaid';
                 const receiptPending = e.payment_status === 'receipt';
                 const canPay = approved && (unpaid || receiptPending);
                 const status = receiptPending
                   ? 'رسید واریز ارسال شده — در انتظار تأیید مدیر یا مربی'
                   : unpaid && !approved
                     ? `کلاس رزرو شده — شهریه: ${money(fee)} — در انتظار تأیید مدیر یا مربی`
                     : unpaid
                       ? `کلاس رزرو شده — شهریه: ${money(fee)} — در انتظار پرداخت`
                       : 'در انتظار تأیید مدیر یا مربی';
                 return `<div class="row">
                   <div class="row-main"><b>${esc(e.class_name)}</b>
                     <span class="sub">مربی: ${esc(e.coach_name)}</span>
                     <span class="sub">${status}</span>
                   </div>
                   ${
                     unpaid || receiptPending
                       ? `<button type="button" class="btn small" data-pay="${e.id}" data-pay-class="${esc(e.class_name)}" data-pay-fee="${fee}" ${
                           canPay ? '' : 'disabled title="پرداخت شهریه بعد از تأیید مدیر یا مربی روشن می‌شود"'
                         }>پرداخت شهریه</button>`
                       : ''
                   }
                 </div>`;
               })
               .join('')}
             <div class="hint">دکمهٔ «پرداخت شهریه» بعد از تأیید مربی روشن می‌شود؛ شهریه را می‌توانید آنلاین پرداخت کنید یا تصویر رسید واریز را همین‌جا بارگذاری کنید.</div>
           </section>`
        : ''
    }

  `);
  bindShell();
  bindPayButtons();
}

/* ----------------- جلسه‌های صفحات ورزشکار ----------------- */

// رزرو کلاس (اگر قبلاً رزرو شده باشد همان رزرو برمی‌گردد) و بعد رفتن به درگاه پرداخت شهریه
async function startTuitionPayment(classId) {
  let enrollmentId = null;
  try {
    const res = await API('/athlete/enroll', { method: 'POST', body: { classId: Number(classId) } });
    enrollmentId = res.enrollmentId;
  } catch (err) {
    if (err.status !== 409) throw err;
    // احتمالاً همین کلاس از قبل رزرو شده و منتظر پرداخت است
    const fresh = await API('/athlete/overview');
    const reserved = (fresh.pendingClasses || []).find((r) => Number(r.class_id) === Number(classId));
    if (!reserved) throw err;
    enrollmentId = reserved.id;
  }
  if (!enrollmentId) throw new Error('رزرو کلاس ساخته نشد؛ دوباره تلاش کنید');
  const pay = await API('/payments', { method: 'POST', body: { enrollmentId } });
  window.location.href = pay.redirectUrl;
}

// دکمه‌های «پرداخت شهریه» روی رزروهای ورزشکار
function bindPayButtons() {
  $$('[data-pay]').forEach((btn) => {
    btn.onclick = () => {
      openPaySheet({
        enrollmentId: Number(btn.dataset.pay),
        className: btn.dataset.payClass || '',
        fee: Number(btn.dataset.payFee) || 0,
      });
    };
  });
}

/* ----------------- روش‌های پرداخت شهریه ----------------- */

function closePaySheet() {
  const el = $('#paySheet');
  if (el) el.remove();
  document.body.classList.remove('sheet-open');
}

// رزرو کلاس (اگر قبلاً رزرو شده باشد همان رزرو برمی‌گردد)
async function reserveEnrollment(opts) {
  if (opts.enrollmentId) return Number(opts.enrollmentId);
  const res = await API('/athlete/enroll', { method: 'POST', body: { classId: Number(opts.classId) } });
  if (!res.enrollmentId) throw new Error('رزرو کلاس ساخته نشد؛ دوباره تلاش کنید');
  return Number(res.enrollmentId);
}

// پنجرهٔ انتخاب روش پرداخت: پرداخت آنلاین یا بارگذاری تصویر واریز
function openPaySheet(opts) {
  closePaySheet();
  const fee = Number(opts.fee) || 0;
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop';
  wrap.id = 'paySheet';
  wrap.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="پرداخت شهریه">
      <div class="sheet-head">
        <div class="sheet-id">
          <b>پرداخت شهریه</b>
          <span class="hint plain">${esc(opts.className || '')}${fee > 0 ? ' — ' + money(fee) : ' — بدون شهریه'}</span>
        </div>
        <button class="sheet-x" type="button" id="paySheetClose" aria-label="بستن">✕</button>
      </div>
      <button class="sheet-item" type="button" id="payOnlineBtn">
        <span>💳 پرداخت آنلاین از طریق درگاه بانکی</span>
        <span class="chev">›</span>
      </button>
      <button class="sheet-item" type="button" id="payReceiptBtn">
        <span>🧾 بارگذاری تصویر واریز</span>
        <span class="chev">›</span>
      </button>
      <div class="receipt-box" id="payReceiptBox" hidden>
        <div class="hint plain">تصویر رسید کارت‌به‌کارت یا فیش بانکی را انتخاب کنید؛ بعد از تأیید مدیر یا مربی ثبت‌نام کامل می‌شود.</div>
        <input type="file" id="payReceiptFile" accept="image/*">
        <img id="payReceiptPreview" alt="پیش‌نمایش رسید واریز" hidden>
        <button class="btn" type="button" id="payReceiptSend" disabled>ارسال رسید</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('sheet-open');

  wrap.onclick = (e) => {
    if (e.target === wrap) closePaySheet();
  };
  $('#paySheetClose').onclick = closePaySheet;

  let receiptData = '';

  $('#payOnlineBtn').onclick = async (e) => {
    if (fee <= 0) return toast('این کلاس شهریه ندارد؛ از دکمهٔ «ثبت نام کلاس» استفاده کنید', 'err');
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const enrollmentId = await reserveEnrollment(opts);
      const pay = await API('/payments', { method: 'POST', body: { enrollmentId } });
      window.location.href = pay.redirectUrl;
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  };

  $('#payReceiptBtn').onclick = () => {
    const box = $('#payReceiptBox');
    box.hidden = !box.hidden;
  };

  $('#payReceiptFile').onchange = async (e) => {
    const file = e.target.files && e.target.files[0];
    const send = $('#payReceiptSend');
    const preview = $('#payReceiptPreview');
    receiptData = '';
    send.disabled = true;
    if (!file) return;
    try {
      receiptData = await compressReceipt(file);
      preview.src = receiptData;
      preview.hidden = false;
      send.disabled = false;
    } catch (err) {
      toast(err.message, 'err');
    }
  };

  $('#payReceiptSend').onclick = async (e) => {
    if (!receiptData) return toast('اول تصویر رسید را انتخاب کنید', 'err');
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const enrollmentId = await reserveEnrollment(opts);
      await API('/payments/receipt', { method: 'POST', body: { enrollmentId, image: receiptData } });
      closePaySheet();
      toast('رسید واریز ارسال شد؛ بعد از تأیید مدیر یا مربی ثبت‌نام کامل می‌شود');
      state.sub = null;
      await renderAthlete();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  };
}

// کوچک‌کردن تصویر رسید در مرورگر تا حجم ارسال کم شود
function compressReceipt(file) {
  return new Promise((resolve, reject) => {
    if (!file || !String(file.type).startsWith('image/')) return reject(new Error('فقط تصویر رسید مجاز است'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 1000;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('تصویر رسید خوانده نشد'));
    };
    img.src = url;
  });
}

function bindEnroll(d) {
  const enrollCoach = $('#enrollCoach');
  if (enrollCoach) {
    const classSel = $('#enrollClass');
    const info = $('#enrollInfo');
    const enrollBtn = $('#enrollBtn');
    const payBtn = $('#enrollPayBtn');
    const coaches = d.coaches || [];
    // پرداخت شهریه فقط برای رزروی که مدیر یا مربی تأییدش کرده روشن می‌شود
    const payReadyFor = (classId) => {
      const resv = (d.pendingClasses || []).find((r) => Number(r.class_id) === Number(classId));
      return !!(resv && (Number(resv.coach_approved) === 1 || Number(resv.manager_approved) === 1));
    };
    const paintPayBtn = (classId) => {
      const ready = classId ? payReadyFor(classId) : false;
      payBtn.disabled = !ready;
      payBtn.title = ready ? '' : 'پرداخت شهریه بعد از تأیید مدیر یا مربی روشن می‌شود';
    };

    const paintClass = () => {
      const coach = coaches.find((c) => String(c.id) === enrollCoach.value);
      const k = coach && (coach.classes || []).find((x) => String(x.id) === classSel.value);
      if (!k) {
        info.innerHTML = '';
        enrollBtn.disabled = true;
        paintPayBtn(null);
        return;
      }
      const fee = Number(k.fee) || 0;
      // اعلام تداخل ساعت با کلاس‌های فعلی ورزشکار
      const clash = (k.conflicts || [])[0];
      enrollBtn.disabled = !!clash;
      paintPayBtn(k.id);
      info.innerHTML =
        sessionsBox(k) +
        `<div class="fee-line">${
          fee > 0
            ? `شهریهٔ این کلاس: <b>${money(fee)}</b> — بعد از تأیید مربی، دکمهٔ پرداخت شهریه روشن می‌شود.`
            : 'این کلاس شهریه ندارد؛ ثبت‌نام با تأیید مربی کامل می‌شود.'
        }</div>` +
        (clash
          ? `<div class="hint block">⚠ این کلاس با کلاس «${esc(clash.name)}» مربی ${esc(clash.coach_name)} (${esc(clash.schedule)}) تداخل ساعت دارد؛ در یک ساعت نمی‌توانید در دو کلاس باشید.</div>`
          : '');
    };

    const paintClasses = () => {
      const coach = coaches.find((c) => String(c.id) === enrollCoach.value);
      info.innerHTML = '';
      enrollBtn.disabled = true;
      paintPayBtn(null);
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
          const fee = Number(k.fee) || 0;
          const note = full ? ' — ظرفیت پر' : clash ? ` — تداخل با «${esc(clash.name)}»` : '';
          return `<option value="${k.id}" ${full ? 'disabled' : ''}>
            ${esc(k.name)} — ${esc(classSchedules(k))} (${k.enrolled}/${k.capacity})${fee > 0 ? ` · شهریه ${money(fee)}` : ' · بدون شهریه'}${note}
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
        const res = await API('/athlete/enroll', { method: 'POST', body: { classId: Number(classSel.value) } });
        if (res.reservation) {
          toast('کلاس رزرو شد؛ بعد از تأیید مربی دکمهٔ «پرداخت شهریه» روشن می‌شود');
          state.sub = null;
          await renderAthlete();
        } else {
          toast('درخواست ثبت‌نام ارسال شد؛ منتظر تأیید مربی');
          await renderAthlete();
        }
      } catch (err) {
        toast(err.message, 'err');
        enrollBtn.disabled = false;
      }
    };

    // دکمهٔ «پرداخت شهریه» کنار ثبت نام کلاس: انتخاب پرداخت آنلاین یا فرستادن تصویر واریز
    payBtn.onclick = () => {
      if (!classSel.value) return toast('کلاس مورد نظر را انتخاب کنید', 'err');
      const coach = coaches.find((c) => String(c.id) === enrollCoach.value);
      const k = coach && (coach.classes || []).find((x) => String(x.id) === classSel.value);
      openPaySheet({
        classId: Number(classSel.value),
        className: k ? k.name : '',
        fee: k ? Number(k.fee) || 0 : 0,
      });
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

// لینک اشتراک‌گذاری درخواست تبادل: /?r=athlete-ID
function readDeepLink() {
  try {
    const raw = new URLSearchParams(location.search).get('r');
    const m = /^(athlete|coach)-(\d+)$/.exec(String(raw || ''));
    return m ? { role: m[1], id: Number(m[2]) } : null;
  } catch {
    return null;
  }
}

// بازگشت از درگاه پرداخت: /?pay=<id>&status=paid|failed|cancelled
function readPayResult() {
  try {
    const u = new URL(location.search);
    const id = Number(u.searchParams.get('pay'));
    if (!id) return null;
    const status = String(u.searchParams.get('status') || '');
    u.searchParams.delete('pay');
    u.searchParams.delete('status');
    history.replaceState({ sub: null }, '', u.pathname + u.search);
    return { id, status };
  } catch {
    return null;
  }
}

function consumePayResult() {
  const result = state.payResult;
  state.payResult = null;
  if (!result) return false;
  if (result.status === 'paid') toast('شهریه پرداخت شد؛ ثبت‌نام کلاس تکمیل شد');
  else if (result.status === 'cancelled') toast('پرداخت شهریه لغو شد؛ کلاس شما رزرو مانده است', 'err');
  else toast('پرداخت شهریه انجام نشد؛ کلاس شما رزرو مانده است', 'err');
  return false;
}

function consumeDeepLink() {
  const link = state.deepLink;
  state.deepLink = null;
  if (!link || !state.me) return false;
  const role = state.me.user.role;
  if (link.role === 'athlete' && role === 'athlete') {
    goTo({ sub: 'request-chat', chatRequest: link.id });
    return true;
  }
  if (link.role === 'coach' && role === 'coach') {
    goTo({ sub: 'coach-requests' });
    return true;
  }
  return false;
}

(async function boot() {
  // اگر لودر صفحه به‌خاطر شبکهٔ کند دوباره app.js را آورد، بوت دوباره اجرا نشود.
  if (window.__gymsetBooted) return;
  window.__gymsetBooted = true;
  state.deepLink = readDeepLink();
  state.payResult = readPayResult();
  try {
    state.me = await API('/me');
    consumePayResult();
    if (!consumeDeepLink()) await renderDashboard();
  } catch {
    state.me = null;
    renderAuth();
  }
})();
