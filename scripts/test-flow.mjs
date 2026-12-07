// تست جریان کامل سه‌نقشه روی سرور در حال اجرا.
// اجرا:  bun scripts/test-flow.mjs        یا:  npm test        (BASE=http://127.0.0.1:8787)

const BASE = (process.env.BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    failures.push(name + (detail ? ` — ${detail}` : ''));
    console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`);
  }
}

class Client {
  constructor(label) {
    this.label = label;
    this.cookie = '';
  }

  async call(path, { method = 'GET', body } = {}) {
    const headers = {};
    if (body) headers['content-type'] = 'application/json';
    if (this.cookie) headers.cookie = this.cookie;
    let res;
    // اتصال‌های اینترنتی ممکن است موقتاً قطع شوند؛ فقط خطای شبکه یک‌بار تکرار می‌شود
    for (let attempt = 0; ; attempt += 1) {
      try {
        res = await fetch(BASE + '/api' + path, {
          method,
          headers,
          body: body ? JSON.stringify(body) : undefined,
        });
        break;
      } catch (err) {
        if (attempt >= 2) throw err;
        await new Promise((r) => setTimeout(r, 800));
      }
    }
    const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (setCookie.length) this.cookie = setCookie.map((c) => c.split(';')[0]).join('; ');
    let data = {};
    try {
      data = await res.json();
    } catch {
      /* ignore */
    }
    return { status: res.status, data };
  }
}

// با تأیید یکی از دو طرف (مدیر یا مربی) ثبت‌نام کلاس کامل می‌شود
async function approveEnrollments(manager) {
  const m = await manager.call('/manager/overview');
  for (const e of m.data.pendingEnrollments || []) {
    await manager.call(`/manager/enrollments/${e.id}/approve`, { method: 'POST' });
  }
}

// تأیید از سمت مربی (بدون تأیید مدیر) — برای تست این‌که یک تأیید کافی است
async function approveByCoach(coach) {
  const c = await coach.call('/coach/overview');
  const pending = c.data.pendingEnrollments || [];
  if (!pending.length) return 0;
  await coach.call(`/coach/enrollments/${pending[0].id}/approve`, { method: 'POST' });
  return pending[0].id;
}

const tag = String(Date.now()).slice(-6);
const gymCode = `Gym${tag}`;
let phoneSeq = 0;
const phoneBase = String((Number(tag) % 9000000) + 1000000);
function nextPhone() {
  return '09' + phoneBase + String(phoneSeq++).padStart(2, '0');
}

const phones = {
  manager: nextPhone(),
  manager2: nextPhone(),
  coach1: nextPhone(),
  coach2: nextPhone(),
  coachOtherGym: nextPhone(),
  athlete1: nextPhone(),
  athlete2: nextPhone(),
  athlete3: nextPhone(),
};

async function main() {
  console.log(`\nآزمون جریان کامل روی ${BASE}\n`);

  // 0) داده نمونه
  const health = await fetch(BASE + '/api/health');
  check('سرور پاسخ می‌دهد', health.ok);
  const ana = new Client('anon');
  const sample = await ana.call('/public/gyms?q=gymfit');
  check(
    'باشگاه نمونه GYMFIT از سرور خوانده می‌شود (بدون توجه به بزرگی/کوچکی حروف)',
    sample.status === 200 && sample.data.gyms.some((g) => g.code === 'GYMFIT'),
    JSON.stringify(sample.data),
  );

  const demo = new Client('demo');
  const demoLogin = await demo.call('/auth/login', { method: 'POST', body: { phone: '09120000002', password: '1234' } });
  check('ورود با حساب نمونهٔ مربی (09120000002 / 1234)', demoLogin.status === 200 && demoLogin.data.user.role === 'coach');
  const badLogin = await new Client('bad').call('/auth/login', {
    method: 'POST',
    body: { phone: '09120000002', password: '9999' },
  });
  check('رمز اشتباه رد می‌شود (رمزها هش‌شده مقایسه می‌شوند)', badLogin.status === 401);

  // 1) ثبت‌نام مدیر در «مرورگر اول»
  const manager = new Client('manager');
  const regManager = await manager.call('/auth/register-manager', {
    method: 'POST',
    body: {
      name: 'مدیر تست',
      gymName: 'باشگاه تست',
      address: 'تهران، خیابان تست',
      gymPhone: '02112345678',
      code: gymCode,
      phone: phones.manager,
      password: '1234',
    },
  });
  check('۱) مدیر ثبت‌نام می‌کند و نام اختصاری ساخته می‌شود', regManager.status === 200 && regManager.data.user.role === 'manager',
    JSON.stringify(regManager.data));
  const gymId = regManager.data.gym?.id;

  // مدیر باشگاه رشته‌های ورزشی را آزادانه تعریف می‌کند (لیست ثابتی وجود ندارد)
  const gymSports = ['بدنسازی', 'یوگا', 'فوتبال'];
  for (const name of gymSports) {
    const added = await manager.call('/manager/sports', { method: 'POST', body: { name } });
    check(`مدیر رشتهٔ «${name}» را تعریف می‌کند`, added.status === 200, JSON.stringify(added.data));
  }
  const sportsList = await manager.call('/manager/sports');
  check('رشته‌های تعریف‌شده در پنل مدیر برمی‌گردند',
    sportsList.status === 200 && sportsList.data.sports.length === gymSports.length,
    JSON.stringify(sportsList.data));
  const regSports = await new Client('anon2').call(`/public/gyms/${gymId}/sports`);
  check('فرم ثبت‌نام مربی رشته‌ها را از خود باشگاه می‌خواند',
    regSports.status === 200 && regSports.data.sports.length === gymSports.length,
    JSON.stringify(regSports.data));

  const badSportCoach = await new Client('badSportCoach').call('/auth/register-coach', {
    method: 'POST',
    body: { name: 'مربی رشتهٔ آزاد', phone: nextPhone(), password: '1234', gymCode, sports: ['شنا'] },
  });
  check('ثبت‌نام مربی با رشته‌ای بیرون از فهرست مدیر رد می‌شود', badSportCoach.status === 400);

  const dupCode = await new Client('dup').call('/auth/register-manager', {
    method: 'POST',
    body: {
      name: 'مدیر دیگر', gymName: 'باشگاه تکراری', address: 'آدرس تست',
      gymPhone: '02112345679', code: gymCode.toLowerCase(), phone: phones.manager2, password: '1234',
    },
  });
  check('نام اختصاری تکراری (با حروف کوچک) رد می‌شود', dupCode.status === 409);

  // 2) مربی در «مرورگر دوم» با جستجوی کد
  const searchBrowser2 = new Client('browser2');
  const found = await searchBrowser2.call('/public/gyms?q=' + encodeURIComponent(gymCode.toLowerCase()));
  check('۲) مربی با تایپ کد، باشگاه را از سرور پیدا می‌کند', found.status === 200 && found.data.gyms.some((g) => g.code === gymCode.toUpperCase()));

  const coach1 = new Client('coach1');
  const regCoach = await coach1.call('/auth/register-coach', {
    method: 'POST',
    body: {
      name: 'مربی تست',
      phone: phones.coach1,
      password: '1234',
      gymCode: gymCode.toLowerCase(),
      sports: ['بدنسازی', 'یوگا'],
    },
  });
  check('مربی ثبت‌نام می‌کند (کد با حروف کوچک)', regCoach.status === 200 && regCoach.data.user.role === 'coach', JSON.stringify(regCoach.data));

  const coach2 = new Client('coach2');
  const regCoach2 = await coach2.call('/auth/register-coach', {
    method: 'POST',
    body: { name: 'مربی دوم', phone: phones.coach2, password: '1234', gymCode: gymCode, sports: ['فوتبال'] },
  });
  check('مربی دوم همان باشگاه ثبت‌نام می‌شود', regCoach2.status === 200);

  // 3) مربی کلاس می‌سازد
  const classA = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'کلاس الف', sport: 'بدنسازی', weekday: 1, time: '09:00', capacity: 2, sessions: 8 },
  });
  const classB = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'کلاس ب', sport: 'یوگا', weekday: 3, time: '17:30', capacity: 5, sessions: 10 },
  });
  check('۳) مربی کلاس می‌سازد', classA.status === 200 && classB.status === 200, JSON.stringify(classA.data));

  const badSport = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'کلاس غیرمجاز', sport: 'شنا', weekday: 2, time: '10:00', capacity: 5, sessions: 5 },
  });
  check('رشته‌ای که مدیر باشگاه تعریف نکرده پذیرفته نمی‌شود', badSport.status === 400, JSON.stringify(badSport.data));

  // همهٔ رشته‌های تعریف‌شدهٔ مدیر در فهرست انتخاب مربی هستند و قابل استفاده‌اند
  const gymSportClass = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'کلاس رشتهٔ دیگر باشگاه', sport: 'فوتبال', weekday: 6, time: '08:00', capacity: 5, sessions: 5 },
  });
  check('مربی می‌تواند رشته‌های تعریف‌شدهٔ مدیر باشگاه را انتخاب کند', gymSportClass.status === 200, JSON.stringify(gymSportClass.data));
  if (gymSportClass.status === 200) {
    await coach1.call(`/coach/classes/${gymSportClass.data.id}`, { method: 'DELETE' });
  }

  const classC = await coach2.call('/coach/classes', {
    method: 'POST',
    body: { name: 'کلاس مربی دوم', sport: 'فوتبال', weekday: 2, time: '11:00', capacity: 5, sessions: 6 },
  });
  check('مربی دوم کلاس می‌سازد', classC.status === 200);

  const coachClasses = await coach1.call(`/public/coaches/${regCoach.data.user.id}/classes`);
  check('کلاس‌های مربی از سرور خوانده می‌شوند', coachClasses.status === 200 && coachClasses.data.classes.length === 2, JSON.stringify(coachClasses.data));

  // کلاس چندروزه: چند روز و ساعت در هفته با یک کلاس
  const multiDay = await coach1.call('/coach/classes', {
    method: 'POST',
    body: {
      name: 'کلاس چندروزه',
      sport: 'بدنسازی',
      schedules: [
        { weekday: 0, time: '07:00' },
        { weekday: 2, time: '07:00' },
        { weekday: 4, time: '19:30' },
        { weekday: 0, time: '07:00' },
      ],
      capacity: 10,
      sessions: 12,
    },
  });
  check('مربی کلاس چندروزه در هفته می‌سازد (مورد تکراری حذف می‌شود)',
    multiDay.status === 200 && multiDay.data.schedules.length === 3, JSON.stringify(multiDay.data));

  const coachViewMulti = await coach1.call('/coach/overview');
  const savedMulti = coachViewMulti.data.classes.find((c) => c.id === multiDay.data.id);
  check('برنامهٔ چندروزه در پنل مربی برمی‌گردد',
    savedMulti && savedMulti.schedules.length === 3 && savedMulti.weekday === 0 && savedMulti.time === '07:00',
    JSON.stringify(savedMulti));
  check('کلاس چندروزه در لیست عمومی مربی هم دیده می‌شود',
    (await coach1.call(`/public/coaches/${regCoach.data.user.id}/classes`)).data.classes.some(
      (c) => c.id === multiDay.data.id && c.schedules.length === 3,
    ));

  const badSlotTime = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'ساعت غلط', sport: 'بدنسازی', schedules: [{ weekday: 1, time: '25:00' }], capacity: 5, sessions: 1 },
  });
  check('ساعت نامعتبر در برنامهٔ کلاس رد می‌شود', badSlotTime.status === 400);

  const badSlotDay = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'روز غلط', sport: 'بدنسازی', schedules: [{ weekday: 9, time: '10:00' }], capacity: 5, sessions: 1 },
  });
  check('روز هفتهٔ نامعتبر رد می‌شود', badSlotDay.status === 400);

  const noSlots = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'بدون برنامه', sport: 'بدنسازی', schedules: [], capacity: 5, sessions: 1 },
  });
  check('کلاس بدون روز و ساعت ساخته نمی‌شود', noSlots.status === 400);

  // تعداد جلسات باید با تعداد روزهای کلاس در بازهٔ دورهٔ مشخص‌شده بخواند
  const isoShift = (iso, n) => {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const isoWeekday = (iso) => (new Date(iso + 'T00:00:00Z').getUTCDay() + 1) % 7;
  const todayIsoTest = new Date().toISOString().slice(0, 10);
  const periodStart = isoShift(todayIsoTest, 3);
  const periodEnd = isoShift(periodStart, 55);
  const periodWeekday = isoWeekday(periodStart);
  let periodFit = 0;
  for (let dt = periodStart; dt <= periodEnd; dt = isoShift(dt, 1)) {
    if (isoWeekday(dt) === periodWeekday) periodFit += 1;
  }
  const periodBody = (sessions) => ({
    name: 'کلاس بازه‌دار',
    sport: 'بدنسازی',
    schedules: [{ weekday: periodWeekday, time: '08:30' }],
    capacity: 6,
    sessions,
  });
  const periodOk = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { ...periodBody(periodFit), start_date: periodStart, end_date: periodEnd },
  });
  check('کلاس با تعداد جلسات همخوان با بازهٔ دوره ساخته می‌شود', periodOk.status === 200, JSON.stringify(periodOk.data));

  const periodBad = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { ...periodBody(periodFit + 1), start_date: periodStart, end_date: periodEnd },
  });
  check('تعداد جلسات ناهمخوان با روزهای بازهٔ دوره خطا می‌دهد',
    periodBad.status === 400 && /جلسه برگزار می‌شود/.test(periodBad.data.error || ''), JSON.stringify(periodBad.data));

  const periodOverview = await coach1.call('/coach/overview');
  const periodClass = periodOverview.data.classes.find((c) => c.id === periodOk.data.id);
  check('تاریخ جلسات از تاریخ شروع دوره شروع می‌شود (نه از امروز)',
    periodClass && periodClass.sessionDates.length === periodFit && periodClass.sessionDates[0] >= periodStart &&
      periodClass.sessionDates[0] === isoShift(periodStart, 0) &&
      periodClass.sessionDates.every((dt) => dt >= periodStart && dt <= periodEnd),
    JSON.stringify({ start: periodStart, dates: periodClass?.sessionDates }));

  const periodEditBad = await coach1.call(`/coach/classes/${periodOk.data.id}`, {
    method: 'PUT',
    body: { ...periodBody(periodFit - 1), start_date: periodStart, end_date: periodEnd },
  });
  check('ویرایش کلاس با تعداد جلسات ناهمخوان هم خطا می‌دهد', periodEditBad.status === 400, JSON.stringify(periodEditBad.data));

  const periodEditOk = await coach1.call(`/coach/classes/${periodOk.data.id}`, {
    method: 'PUT',
    body: { ...periodBody(periodFit), start_date: periodStart, end_date: periodEnd },
  });
  check('ویرایش کلاس با تعداد جلسات همخوان پذیرفته می‌شود', periodEditOk.status === 200, JSON.stringify(periodEditOk.data));
  await coach1.call(`/coach/classes/${periodOk.data.id}`, { method: 'DELETE' });

  // 4) ورزشکار در «مرورگر سوم» ثبت‌نام می‌کند
  const athlete1 = new Client('athlete1');
  const regAthlete = await athlete1.call('/auth/register-athlete', {
    method: 'POST',
    body: {
      name: 'ورزشکار تست',
      phone: phones.athlete1,
      password: '1234',
      gymCode: gymCode.toLowerCase(),
      coachId: regCoach.data.user.id,
      classId: classA.data.id,
    },
  });
  check('۴) ورزشکار ثبت‌نام می‌کند و ثبت‌نامش در انتظار تأیید می‌ماند',
    regAthlete.status === 200 && regAthlete.data.user.role === 'athlete',
    JSON.stringify(regAthlete.data));
  const beforeApproval = await athlete1.call('/athlete/overview');
  check('تا تأیید یکی از مدیر یا مربی، ثبت‌نام کلاس تکمیل نمی‌شود',
    beforeApproval.data.currentClass === null && beforeApproval.data.pendingClasses?.length === 1,
    JSON.stringify(beforeApproval.data.pendingClasses));
  await approveEnrollments(manager, [coach1, coach2]);

  const athleteView = await athlete1.call('/athlete/overview');
  check('ورزشکار کلاس فعلی را می‌بیند', athleteView.data.currentClass?.name === 'کلاس الف', JSON.stringify(athleteView.data.currentClass));
  check('ورزشکار کلاس دیگرِ همان مربی را برای جابجایی می‌بیند',
    athleteView.data.availableClasses.some((c) => c.name === 'کلاس ب'));

  // 5) درخواست جابجایی یک جلسهٔ مشخص + تأیید مربی
  const athleteViewA = await athlete1.call('/athlete/overview');
  const fromSession = athleteViewA.data.currentClass.sessionDates[0];
  const targetBView = athleteViewA.data.availableClasses.find((c) => c.id === classB.data.id);
  const toSession = targetBView.sessionDates[1];

  const transfer = await athlete1.call('/athlete/requests', {
    method: 'POST',
    body: { type: 'transfer', toClassId: classB.data.id, fromSession, toSession, note: 'آن روز مسافرم' },
  });
  check('۵) درخواست جابجایی برای یک جلسهٔ مشخص ساخته می‌شود', transfer.status === 200, JSON.stringify(transfer.data));

  const coachView = await coach1.call('/coach/overview');
  const pendingReq = coachView.data.requests.find((r) => r.status === 'pending');
  check('مربی درخواست ورزشکار خودش را با جلسهٔ مبدأ و مقصد می‌بیند',
    !!pendingReq && pendingReq.athlete_name === 'ورزشکار تست' &&
      pendingReq.from_session === fromSession && pendingReq.to_session === toSession,
    JSON.stringify(pendingReq));
  check('توضیح نوشتهٔ ورزشکار به مربی نشان داده می‌شود', pendingReq.athlete_note === 'آن روز مسافرم');

  const approve = await coach1.call(`/coach/requests/${pendingReq.id}/decision`, {
    method: 'POST',
    body: { action: 'approve', note: 'جلسهٔ جبرانی تأیید شد' },
  });
  check('مربی جابجایی یک جلسه را تأیید می‌کند', approve.status === 200 && approve.data.status === 'approved', JSON.stringify(approve.data));

  const afterApprove = await athlete1.call('/athlete/overview');
  check('وضعیت «تأییدشده» با تاریخ هر دو جلسه به ورزشکار برمی‌گردد',
    afterApprove.data.requests[0].status === 'approved' &&
      afterApprove.data.requests[0].from_session === fromSession &&
      afterApprove.data.requests[0].to_session === toSession,
    JSON.stringify(afterApprove.data.requests[0]));
  check('توضیح مربی برای ورزشکار نمایش داده می‌شود', afterApprove.data.requests[0].note === 'جلسهٔ جبرانی تأیید شد');
  check('تأیید جابجایی جلسه، ثبت‌نام ورزشکار را تغییر نمی‌دهد',
    afterApprove.data.currentClass?.id === classA.data.id, JSON.stringify(afterApprove.data.currentClass));

  const classCounts = (await coach1.call(`/public/coaches/${regCoach.data.user.id}/classes`)).data.classes;
  check('ظرفیت کلاس مبدأ و مقصد با جابجایی یک جلسه تغییر نمی‌کند',
    classCounts.find((c) => c.id === classA.data.id).enrolled === 1 &&
      classCounts.find((c) => c.id === classB.data.id).enrolled === 0);

  const sameSessionAgain = await athlete1.call('/athlete/requests', {
    method: 'POST',
    body: { type: 'transfer', toClassId: classB.data.id, fromSession, toSession },
  });
  check('همان جلسه دو بار برای جابجایی ثبت نمی‌شود', sameSessionAgain.status === 409, JSON.stringify(sameSessionAgain.data));

  const wrongFrom = await athlete1.call('/athlete/requests', {
    method: 'POST',
    body: { type: 'transfer', toClassId: classB.data.id, fromSession: '2099-01-01', toSession },
  });
  check('جلسهٔ مبدأیی که در برنامهٔ کلاس نیست رد می‌شود', wrongFrom.status === 400, JSON.stringify(wrongFrom.data));

  const wrongTo = await athlete1.call('/athlete/requests', {
    method: 'POST',
    body: {
      type: 'transfer',
      toClassId: classB.data.id,
      fromSession: athleteViewA.data.currentClass.sessionDates[1],
      toSession: '2099-01-01',
    },
  });
  check('جلسهٔ مقصدی که در برنامهٔ کلاس مقصد نیست رد می‌شود', wrongTo.status === 400, JSON.stringify(wrongTo.data));

  const crossCoach = await athlete1.call('/athlete/requests', {
    method: 'POST',
    body: {
      type: 'transfer',
      toClassId: classC.data.id,
      fromSession: athleteViewA.data.currentClass.sessionDates[2],
      toSession: '2099-01-01',
    },
  });
  check('۶) جابجایی جلسه به کلاس مربی دیگر رد می‌شود', crossCoach.status === 403, JSON.stringify(crossCoach.data));

  const foreignDecision = await coach2.call(`/coach/requests/${pendingReq.id}/decision`, {
    method: 'POST',
    body: { action: 'approve' },
  });
  check('مربی دیگر نمی‌تواند درخواست ورزشکار او را بررسی کند', foreignDecision.status === 403 || foreignDecision.status === 409);

  // کلاس د برای تست ظرفیت و چرخهٔ لغو ثبت‌نام
  const classD = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'کلاس د', sport: 'یوگا', weekday: 5, time: '16:00', capacity: 2, sessions: 8 },
  });
  const athlete2 = new Client('athlete2');
  const regAthlete2 = await athlete2.call('/auth/register-athlete', {
    method: 'POST',
    body: { name: 'ورزشکار دوم', phone: phones.athlete2, password: '1234', gymCode: gymCode, coachId: regCoach.data.user.id, classId: classD.data.id },
  });
  const athlete3 = new Client('athlete3');
  const regAthlete3 = await athlete3.call('/auth/register-athlete', {
    method: 'POST',
    body: { name: 'ورزشکار سوم', phone: phones.athlete3, password: '1234', gymCode: gymCode, coachId: regCoach.data.user.id, classId: classD.data.id },
  });
  check('ثبت‌نام تا ظرفیت کلاس مجاز است',
    regAthlete2.status === 200 && regAthlete3.status === 200,
    JSON.stringify({ a2: regAthlete2.data, a3: regAthlete3.data }));

  // تأیید فقط از طرف مربی (بدون تأیید مدیر) هم ثبت‌نام را تکمیل می‌کند
  const coachOnlyId = await approveByCoach(coach1);
  const athleteCoachOnly = await athlete3.call('/athlete/overview');
  check('تأیید فقط از طرف مربی برای تکمیل ثبت‌نام کافی است',
    Boolean(coachOnlyId) &&
      (athleteCoachOnly.data.pendingClasses || []).length === 0 &&
      athleteCoachOnly.data.currentClass?.name === 'کلاس د',
    JSON.stringify(athleteCoachOnly.data.pendingClasses));

  await approveEnrollments(manager, [coach1, coach2]);

  const athlete4 = new Client('athlete4');
  const overCapacity = await athlete4.call('/auth/register-athlete', {
    method: 'POST',
    body: { name: 'ورزشکار چهارم', phone: nextPhone(), password: '1234', gymCode: gymCode, coachId: regCoach.data.user.id, classId: classD.data.id },
  });
  check('ثبت‌نام در کلاس پر رد می‌شود', overCapacity.status === 409, JSON.stringify(overCapacity.data));

  const cancelReq2 = await athlete2.call('/athlete/requests', { method: 'POST', body: { type: 'cancel', note: 'بیمارم' } });
  check('درخواست لغو با توضیح ورزشکار ساخته می‌شود', cancelReq2.status === 200, JSON.stringify(cancelReq2.data));
  const coachReqs2 = await coach1.call('/coach/overview');
  const cancelPending = coachReqs2.data.requests.find((r) => r.status === 'pending' && r.type === 'cancel');
  check('توضیح ورزشکار در درخواست برای مربی دیده می‌شود', cancelPending?.athlete_note === 'بیمارم');
  const rejected = await coach1.call(`/coach/requests/${cancelPending.id}/decision`, {
    method: 'POST',
    body: { action: 'reject', note: 'امکان لغو نیست' },
  });
  const athlete2Rejected = await athlete2.call('/athlete/overview');
  check('رد درخواست ثبت‌نام را تغییر نمی‌دهد', rejected.status === 200 && athlete2Rejected.data.currentClass?.name === 'کلاس د');
  check('توضیح رد شدن به ورزشکار می‌رسد', athlete2Rejected.data.requests.some((r) => r.status === 'rejected' && r.note === 'امکان لغو نیست'));

  // 6.5) تاریخ جلسات، ویرایش/حذف کلاس و ثبت‌نام از پنل ورزشکار
  const classAView = (await coach1.call(`/public/coaches/${regCoach.data.user.id}/classes`)).data.classes.find(
    (c) => c.id === classA.data.id,
  );
  check('تاریخ جلسات و جلسات باقی‌مانده برای هر کلاس محاسبه می‌شود',
    Array.isArray(classAView.sessionDates) && classAView.sessionDates.length === 8 && classAView.remainingSessions === 8,
    JSON.stringify({ dates: classAView.sessionDates, remaining: classAView.remainingSessions }));
  check('تاریخ هر جلسه با روز هفتهٔ کلاس همخوان است',
    classAView.sessionDates.every((d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 1) % 7 === classAView.weekday));

  const editA = await coach1.call(`/coach/classes/${classA.data.id}`, {
    method: 'PUT',
    body: {
      name: 'کلاس الف ویرایش‌شده',
      sport: 'بدنسازی',
      schedules: [{ weekday: 1, time: '10:00' }, { weekday: 5, time: '10:00' }],
      capacity: 3,
      sessions: 6,
    },
  });
  check('مربی کلاس را ویرایش می‌کند (چندروزه)', editA.status === 200 && editA.data.schedules.length === 2, JSON.stringify(editA.data));

  const afterEdit = await coach1.call('/coach/overview');
  const edited = afterEdit.data.classes.find((c) => c.id === classA.data.id);
  check('ویرایش نام، برنامه، ظرفیت و جلسات ذخیره می‌شود',
    edited && edited.name === 'کلاس الف ویرایش‌شده' && edited.schedules.length === 2 && edited.capacity === 3 && edited.sessions === 6,
    JSON.stringify(edited));

  // کلاس ه برای تست ظرفیت کمتر از تعداد ثبت‌نام‌ها و حذف کلاس
  const classE = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'کلاس ه', sport: 'بدنسازی', weekday: 6, time: '12:00', capacity: 2, sessions: 4 },
  });
  for (const n of [1, 2]) {
    const c = new Client('classE-' + n);
    await c.call('/auth/register-athlete', {
      method: 'POST',
      body: { name: 'ورزشکار کلاس ه ' + n, phone: nextPhone(), password: '1234', gymCode: gymCode, coachId: regCoach.data.user.id, classId: classE.data.id },
    });
  }
  await approveEnrollments(manager, [coach1, coach2]);
  const lowCapacity = await coach1.call(`/coach/classes/${classE.data.id}`, {
    method: 'PUT',
    body: { name: 'کلاس ه', sport: 'بدنسازی', schedules: [{ weekday: 6, time: '12:00' }], capacity: 1, sessions: 4 },
  });
  check('ظرفیت کلاس کمتر از تعداد ثبت‌نام‌شده‌ها پذیرفته نمی‌شود', lowCapacity.status === 400);

  const foreignEdit = await coach2.call(`/coach/classes/${classA.data.id}`, {
    method: 'PUT',
    body: { name: 'دستکاری', sport: 'فوتبال', schedules: [{ weekday: 1, time: '09:00' }], capacity: 5, sessions: 5 },
  });
  check('مربی دیگر نمی‌تواند کلاس او را ویرایش کند', foreignEdit.status === 403);

  const foreignDelete = await coach2.call(`/coach/classes/${classE.data.id}`, { method: 'DELETE' });
  check('مربی دیگر نمی‌تواند کلاس او را حذف کند', foreignDelete.status === 403);

  const coachAthletes = await coach1.call('/coach/overview');
  check('مربی فهرست ورزشکارانش را با نام و شماره می‌گیرد',
    coachAthletes.data.athletes.length >= 2 &&
      coachAthletes.data.athletes.some((a) => a.name === 'ورزشکار تست' && a.phone === phones.athlete1),
    JSON.stringify(coachAthletes.data.athletes));
  check('ورزشکاران مربی به تفکیک کلاس و با وضعیت شهریه می‌آیند',
    (coachAthletes.data.classAthletes || []).length >= 2 &&
      coachAthletes.data.classAthletes.every(
        (r) => r.class_id && r.class_name && r.athlete_id && r.athlete_name && 'fee' in r && 'payment_status' in r,
      ),
    JSON.stringify(coachAthletes.data.classAthletes).slice(0, 400));

  const athlete3View = await athlete3.call('/athlete/overview');
  const classEView = coachAthletes.data.classes.find((c) => c.id === classE.data.id);
  const classETransfer = await athlete3.call('/athlete/requests', {
    method: 'POST',
    body: {
      type: 'transfer',
      toClassId: classE.data.id,
      fromSession: athlete3View.data.currentClass.sessionDates[0],
      toSession: classEView.sessionDates[0],
    },
  });
  check('درخواست جابجایی جلسه برای کلاس دیگر همان مربی ساخته می‌شود', classETransfer.status === 200, JSON.stringify(classETransfer.data));

  const deleteOwn = await coach1.call(`/coach/classes/${classE.data.id}`, { method: 'DELETE' });
  const afterDelete = await coach1.call('/coach/overview');
  check('مربی کلاس خودش را حذف می‌کند و کلاس از لیست می‌رود',
    deleteOwn.status === 200 && !afterDelete.data.classes.some((c) => c.id === classE.data.id), JSON.stringify(deleteOwn.data));
  check('با حذف کلاس، درخواست‌های مرتبط هم پاک می‌شوند',
    !afterDelete.data.requests.some((r) => r.to_class_id === classE.data.id || r.from_class_id === classE.data.id));

  const cancelAgain = await athlete2.call('/athlete/requests', { method: 'POST', body: { type: 'cancel' } });
  const coachReqs3 = await coach1.call('/coach/overview');
  const pendingCancel3 = coachReqs3.data.requests.find((r) => r.status === 'pending' && r.type === 'cancel');
  await coach1.call(`/coach/requests/${pendingCancel3.id}/decision`, { method: 'POST', body: { action: 'approve' } });
  const freeAthlete = await athlete2.call('/athlete/overview');
  check('با تأیید لغو، ورزشکار بدون کلاس می‌شود', cancelAgain.status === 200 && freeAthlete.data.currentClass === null);
  check('ورزشکار مربیان و کلاس‌های باشگاه را برای ثبت‌نام می‌بیند',
    freeAthlete.data.coaches.length >= 2 && freeAthlete.data.coaches.some((c) => c.classes.some((k) => k.id === classB.data.id)));

  const enroll = await athlete2.call('/athlete/enroll', { method: 'POST', body: { classId: classB.data.id } });
  await approveEnrollments(manager, [coach1, coach2]);
  const enrolledView = await athlete2.call('/athlete/overview');
  check('ورزشکار از پنل خودش در کلاس مربی و کلاس انتخابی ثبت‌نام می‌کند',
    enroll.status === 200 && enrolledView.data.currentClass?.id === classB.data.id, JSON.stringify(enroll.data));
  check('برای کلاس تازه ثبت‌نام‌شده هم تاریخ جلسات آینده برمی‌گردد',
    Array.isArray(enrolledView.data.currentClass.sessionDates) && enrolledView.data.currentClass.sessionDates.length === 10,
    JSON.stringify(enrolledView.data.currentClass.sessionDates));

  const enrollAgain = await athlete2.call('/athlete/enroll', { method: 'POST', body: { classId: classC.data.id } });
  check('ورزشکار در کلاس دوم (مربی دیگر) هم ثبت‌نام می‌کند', enrollAgain.status === 200, JSON.stringify(enrollAgain.data));
  await approveEnrollments(manager, [coach1, coach2]);

  const manyClasses = await athlete2.call('/athlete/overview');
  check('همهٔ کلاس‌های فعال ورزشکار با هم برمی‌گردند',
    manyClasses.data.myClasses.length === 2, JSON.stringify(manyClasses.data.myClasses?.map((c) => c.name)));
  check('کلاس‌های ثبت‌نام‌شده از فهرست ثبت‌نام تازه حذف می‌شوند',
    !manyClasses.data.availableClasses.some((c) => c.id === classB.data.id || c.id === classC.data.id));

  const enrollDuplicate = await athlete2.call('/athlete/enroll', { method: 'POST', body: { classId: classC.data.id } });
  check('ثبت‌نام دوباره در همان کلاس رد می‌شود', enrollDuplicate.status === 409, JSON.stringify(enrollDuplicate.data));

  // تداخل ساعت: کلاس هم‌زمان با کلاس فعلی ورزشکار
  const classClash = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'کلاس هم‌زمان', sport: 'بدنسازی', weekday: 2, time: '11:30', capacity: 5, sessions: 4 },
  });
  const clashView = await athlete2.call('/athlete/overview');
  const clashClass = clashView.data.availableClasses.find((c) => c.id === classClash.data.id);
  check('تداخل ساعت از قبل در فهرست کلاس‌ها اعلام می‌شود',
    clashClass?.conflicts?.[0]?.name === 'کلاس مربی دوم', JSON.stringify(clashClass?.conflicts));
  const enrollClash = await athlete2.call('/athlete/enroll', { method: 'POST', body: { classId: classClash.data.id } });
  check('ثبت‌نام در کلاس دارای تداخل ساعت رد می‌شود',
    enrollClash.status === 409 && /تداخل/.test(enrollClash.data.error || ''), JSON.stringify(enrollClash.data));

  const enrollMissing = await athlete1.call('/athlete/enroll', { method: 'POST', body: { classId: 999999 } });
  check('ثبت‌نام در کلاس ناموجود رد می‌شود', enrollMissing.status === 409 || enrollMissing.status === 404);

  // 6.8) ثبت‌نام ورزشکار بدون انتخاب مربی/کلاس + شهریه و پرداخت
  const athlete5 = new Client('athlete5');
  const regNoClass = await athlete5.call('/auth/register-athlete', {
    method: 'POST',
    body: { name: 'ورزشکار بدون کلاس', phone: nextPhone(), password: '1234', gymCode: gymCode },
  });
  const noClassView = await athlete5.call('/athlete/overview');
  check('ورزشکار بدون انتخاب مربی و کلاس ثبت‌نام می‌شود',
    regNoClass.status === 200 && noClassView.data.currentClass === null &&
      (noClassView.data.pendingClasses || []).length === 0,
    JSON.stringify(regNoClass.data) + JSON.stringify(noClassView.data.pendingClasses));
  check('ورزشکار بدون کلاس، کلاس‌ها و مربیان باشگاه را در پنلش می‌بیند',
    noClassView.data.coaches.length >= 2 && noClassView.data.availableClasses.length > 0);

  const classF = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'کلاس شهریه‌دار', sport: 'بدنسازی', weekday: 4, time: '18:30', capacity: 4, sessions: 6, fee: 500000 },
  });
  check('مربی کلاس را با شهریه می‌سازد', classF.status === 200, JSON.stringify(classF.data));

  const reserved = await athlete5.call('/athlete/enroll', { method: 'POST', body: { classId: classF.data.id } });
  check('انتخاب کلاس شهریه‌دار فقط رزرو می‌شود و ثبت‌نام کامل نمی‌شود',
    reserved.status === 200 && reserved.data.reservation === true && reserved.data.fee === 500000 && !!reserved.data.enrollmentId,
    JSON.stringify(reserved.data));

  const reservedView = await athlete5.call('/athlete/overview');
  check('کلاس رزروشده در فهرست رزروهای ورزشکار با شهریه می‌آید',
    reservedView.data.currentClass === null &&
      reservedView.data.pendingClasses.some(
        (e) => e.class_id === classF.data.id && e.payment_status === 'unpaid' && Number(e.fee) === 500000,
      ),
    JSON.stringify(reservedView.data.pendingClasses));

  // پرداخت تا وقتی هیچ‌کدام از مدیر یا مربی تأیید نکرده باشند ممکن نیست
  const payBeforeApproval = await athlete5.call('/payments', { method: 'POST', body: { enrollmentId: reserved.data.enrollmentId } });
  check('پرداخت شهریه قبل از تأیید مدیر یا مربی رد می‌شود',
    payBeforeApproval.status === 409 && /مدیر یا مربی/.test(payBeforeApproval.data.error || ''),
    JSON.stringify(payBeforeApproval.data));

  const earlyApprove = await manager.call(`/manager/enrollments/${reserved.data.enrollmentId}/approve`, { method: 'POST' });
  check('تأیید مدیر بدون پرداخت شهریه ثبت‌نام را کامل نمی‌کند',
    earlyApprove.status === 200 && earlyApprove.data.completed === false && earlyApprove.data.awaitingPayment === true,
    JSON.stringify(earlyApprove.data));

  const stillReserved = await athlete5.call('/athlete/overview');
  check('رزرو تأییدشده تا پرداخت شهریه در فهرست رزروها می‌ماند و کلاس فعال نمی‌شود',
    stillReserved.data.currentClass === null &&
      stillReserved.data.pendingClasses.some((e) => Number(e.class_id) === Number(classF.data.id)),
    JSON.stringify({ current: stillReserved.data.currentClass, pending: stillReserved.data.pendingClasses }));

  const coachApproveF = await coach1.call(`/coach/enrollments/${reserved.data.enrollmentId}/approve`, { method: 'POST' });
  check('مربی ثبت‌نام را تأیید می‌کند و ثبت‌نام بعد از تأیید باز هم منتظر پرداخت می‌ماند',
    coachApproveF.status === 200 && coachApproveF.data.completed === false && coachApproveF.data.awaitingPayment === true,
    JSON.stringify(coachApproveF.data));

  const readyView = await athlete5.call('/athlete/overview');
  check('رزرو بعد از تأیید مربی آمادهٔ پرداخت شهریه است',
    readyView.data.pendingClasses.some(
      (e) => Number(e.class_id) === Number(classF.data.id) && Number(e.coach_approved) === 1 && e.payment_status === 'unpaid',
    ),
    JSON.stringify(readyView.data.pendingClasses));

  const payment = await athlete5.call('/payments', { method: 'POST', body: { enrollmentId: reserved.data.enrollmentId } });
  check('تراکنش شهریه با درگاه آزمایشی ساخته می‌شود',
    payment.status === 200 && payment.data.amount === 500000 && payment.data.testMode === true &&
      /\/api\/payments\/gateway\//.test(payment.data.redirectUrl || ''),
    JSON.stringify(payment.data));

  const gatewayPage = await fetch(payment.data.redirectUrl);
  const gatewayHtml = await gatewayPage.text();
  check('صفحهٔ درگاه پرداخت باز می‌شود و مبلغ را نشان می‌دهد',
    gatewayPage.ok && /پرداخت آزمایشی/.test(gatewayHtml) && gatewayHtml.includes('۵۰۰'), gatewayPage.status);

  const gatewayPay = await fetch(payment.data.redirectUrl + '/pay', { method: 'POST' });
  check('پرداخت آزمایشی بدون کسر وجه انجام می‌شود و نتیجه برمی‌گردد',
    gatewayPay.ok && /status=paid/.test(gatewayPay.url), gatewayPay.url);

  const paidView = await athlete5.call('/athlete/overview');
  check('بعد از پرداخت شهریه، ثبت‌نام کلاس کامل و کلاس فعال می‌شود',
    paidView.data.currentClass?.id === classF.data.id &&
      !(paidView.data.pendingClasses || []).some((e) => e.class_id === classF.data.id),
    JSON.stringify({ current: paidView.data.currentClass, pending: paidView.data.pendingClasses }));

  const payAgain = await athlete5.call('/payments', { method: 'POST', body: { enrollmentId: reserved.data.enrollmentId } });
  check('پرداخت دوبارهٔ شهریهٔ همان کلاس رد می‌شود', payAgain.status === 409, JSON.stringify(payAgain.data));

  // ۶.۹) بارگذاری تصویر رسید واریز به جای پرداخت آنلاین
  const classR = await coach1.call('/coach/classes', {
    method: 'POST',
    body: { name: 'کلاس با رسید واریز', sport: 'بدنسازی', weekday: 5, time: '19:30', capacity: 4, sessions: 4, fee: 300000 },
  });
  const reserveR = await athlete5.call('/athlete/enroll', { method: 'POST', body: { classId: classR.data.id } });
  const receiptImg =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  const receiptBeforeApproval = await athlete5.call('/payments/receipt', {
    method: 'POST',
    body: { enrollmentId: reserveR.data.enrollmentId, image: receiptImg },
  });
  check('ارسال رسید واریز قبل از تأیید مربی رد می‌شود',
    receiptBeforeApproval.status === 409 && /مربی/.test(receiptBeforeApproval.data.error || ''),
    JSON.stringify(receiptBeforeApproval.data));

  const coachApproveR = await coach1.call(`/coach/enrollments/${reserveR.data.enrollmentId}/approve`, { method: 'POST' });
  check('مربی ثبت‌نام را برای پرداخت با رسید تأیید می‌کند',
    coachApproveR.status === 200 && coachApproveR.data.awaitingPayment === true, JSON.stringify(coachApproveR.data));

  const receipt = await athlete5.call('/payments/receipt', {
    method: 'POST',
    body: { enrollmentId: reserveR.data.enrollmentId, image: receiptImg },
  });
  check('بارگذاری تصویر رسید واریز ثبت می‌شود',
    receipt.status === 200 && receipt.data.status === 'receipt' && !!receipt.data.receiptId,
    JSON.stringify(receipt.data));

  const badReceipt = await athlete5.call('/payments/receipt', {
    method: 'POST',
    body: { enrollmentId: reserveR.data.enrollmentId, image: 'not-an-image' },
  });
  check('فایل غیرتصویری به‌عنوان رسید پذیرفته نمی‌شود', badReceipt.status === 400, JSON.stringify(badReceipt.data));

  const receiptView = await athlete5.call('/athlete/overview');
  check('رزرو با رسید واریز در انتظار تأیید می‌ماند',
    receiptView.data.pendingClasses.some(
      (e) => e.class_id === classR.data.id && e.payment_status === 'receipt' &&
        Number(e.receipt_id) === Number(receipt.data.receiptId),
    ),
    JSON.stringify(receiptView.data.pendingClasses));

  const coachReceiptView = await coach1.call('/coach/overview');
  const receiptRow = (coachReceiptView.data.pendingEnrollments || []).find(
    (e) => Number(e.id) === Number(reserveR.data.enrollmentId),
  );
  check('رسید واریز در فهرست تأیید مربی دیده می‌شود',
    !!receiptRow && Number(receiptRow.receipt_id) === Number(receipt.data.receiptId), JSON.stringify(receiptRow));

  const receiptImage = await fetch(`${BASE}/api/payments/receipts/${receipt.data.receiptId}`, {
    headers: { cookie: coach1.cookie },
  });
  check('مربی تصویر رسید را می‌بیند',
    receiptImage.status === 200 && (receiptImage.headers.get('content-type') || '').startsWith('image/'),
    receiptImage.status);

  const receiptOther = await fetch(`${BASE}/api/payments/receipts/${receipt.data.receiptId}`, {
    headers: { cookie: athlete1.cookie },
  });
  check('ورزشکار دیگر به تصویر رسید دسترسی ندارد', receiptOther.status === 403, receiptOther.status);

  const receiptApprove = await manager.call(`/manager/enrollments/${reserveR.data.enrollmentId}/approve`, { method: 'POST' });
  check('تأیید مدیر رسید واریز را به پرداخت تبدیل می‌کند', receiptApprove.status === 200, JSON.stringify(receiptApprove.data));

  const receiptDone = await athlete5.call('/athlete/overview');
  check('با تأیید رسید، ثبت‌نام کلاس کامل می‌شود',
    receiptDone.data.myClasses.some((c) => c.id === classR.data.id),
    JSON.stringify(receiptDone.data.myClasses.map((c) => c.id)));

  const coachGrouped = await coach1.call('/coach/overview');
  const coachClassRows = (coachGrouped.data.classAthletes || []).filter((r) => Number(r.class_id) === Number(classR.data.id));
  check('در پنل مربی، ورزشکار زیر کلاس خودش با وضعیت «پرداخت‌شده» می‌آید',
    coachClassRows.length === 1 && coachClassRows[0].class_name === 'کلاس با رسید واریز' &&
      coachClassRows[0].payment_status === 'paid',
    JSON.stringify(coachClassRows));

  const managerGrouped = await manager.call('/manager/overview');
  const managerClassRows = (managerGrouped.data.classAthletes || []).filter(
    (r) => Number(r.class_id) === Number(classR.data.id),
  );
  check('در پنل مدیر، ورزشکار با نام و وضعیت شهریه در دستهٔ کلاس خودش می‌آید',
    managerClassRows.length === 1 && managerClassRows[0].athlete_name === 'ورزشکار بدون کلاس' &&
      managerClassRows[0].payment_status === 'paid',
    JSON.stringify(managerClassRows));

  // ۶.۱۰) گزارش مالی باشگاه از شهریه‌های واریزشده
  const finance = await manager.call('/manager/finance');
  check('مدیر گزارش مالی شهریه‌های واریزشده را می‌گیرد',
    finance.status === 200 && Number(finance.data.summary.total) >= 800000 && Number(finance.data.summary.count) >= 2,
    JSON.stringify(finance.data.summary));
  const paidClassRow = (finance.data.classes || []).find((c) => Number(c.id) === Number(classF.data.id));
  check('گزارش مالی واریزی هر کلاس را جدا نشان می‌دهد',
    !!paidClassRow && Number(paidClassRow.paid_amount) === 500000 && Number(paidClassRow.paid_count) === 1,
    JSON.stringify(paidClassRow));
  check('آخرین واریزی‌ها شامل پرداخت آنلاین و رسید تأییدشده است',
    (finance.data.recent || []).some((t) => t.method === 'online' && Number(t.amount) === 500000) &&
      (finance.data.recent || []).some((t) => t.method === 'receipt' && Number(t.amount) === 300000),
    JSON.stringify(finance.data.recent));
  check('جمع ماهانهٔ گزارش مالی با واریزی‌ها می‌خواند',
    (finance.data.months || []).length >= 1 && Number(finance.data.months[0].total) >= 800000,
    JSON.stringify(finance.data.months));
  const managerFinanceTile = await manager.call('/manager/overview');
  check('کاشی پنل مدیر جمع واریزی‌ها را نشان می‌دهد',
    Number(managerFinanceTile.data.counts.collected) === Number(finance.data.summary.total),
    JSON.stringify(managerFinanceTile.data.counts));
  const coachFinance = await coach1.call('/manager/finance');
  check('مربی به گزارش مالی مدیر دسترسی ندارد', coachFinance.status === 403, coachFinance.status);

  // ۹) فراموشی رمز با کد پیامکی
  const resetPhone = nextPhone();
  const resetClient = new Client('reset');
  await resetClient.call('/auth/register-athlete', {
    method: 'POST',
    body: { name: 'ورزشکار بازیابی', phone: resetPhone, password: '1234', gymCode: gymCode },
  });
  const forgotUnknown = await new Client('reset-anon').call('/auth/forgot-password', {
    method: 'POST',
    body: { phone: '09120000000' },
  });
  check('فراموشی رمز برای شمارهٔ ثبت‌نشده خطا می‌دهد', forgotUnknown.status === 404, JSON.stringify(forgotUnknown.data));

  const forgot = await resetClient.call('/auth/forgot-password', { method: 'POST', body: { phone: resetPhone } });
  check('درخواست کد بازیابی برای شمارهٔ ثبت‌شده کد ۴ رقمی می‌دهد',
    forgot.status === 200 && /^\d{4}$/.test(forgot.data.code || ''), JSON.stringify(forgot.data));

  const forgotAgain = await resetClient.call('/auth/forgot-password', { method: 'POST', body: { phone: resetPhone } });
  check('ارسال دوبارهٔ کد در فاصلهٔ کوتاه محدود می‌شود', forgotAgain.status === 429, JSON.stringify(forgotAgain.data));

  const wrongCode = await resetClient.call('/auth/verify-code', {
    method: 'POST',
    body: { phone: resetPhone, code: forgot.data.code === '0000' ? '1111' : '0000' },
  });
  check('کد اشتباه پذیرفته نمی‌شود', wrongCode.status === 400, JSON.stringify(wrongCode.data));

  const verified = await resetClient.call('/auth/verify-code', {
    method: 'POST',
    body: { phone: resetPhone, code: forgot.data.code },
  });
  check('کد درست تأیید می‌شود و اجازهٔ تغییر رمز می‌دهد',
    verified.status === 200 && /^[a-f0-9]{32}$/.test(verified.data.resetToken || ''), JSON.stringify(verified.data));

  const badToken = await resetClient.call('/auth/reset-password', {
    method: 'POST',
    body: { resetToken: 'x'.repeat(32), password: '5678' },
  });
  check('اجازهٔ ساختگی برای تغییر رمز رد می‌شود', badToken.status === 400 || badToken.status === 410, badToken.status);

  const shortPass = await resetClient.call('/auth/reset-password', {
    method: 'POST',
    body: { resetToken: verified.data.resetToken, password: '123' },
  });
  check('رمز جدید باید ۴ رقم باشد', shortPass.status === 400, JSON.stringify(shortPass.data));

  const resetDone = await resetClient.call('/auth/reset-password', {
    method: 'POST',
    body: { resetToken: verified.data.resetToken, password: '5678' },
  });
  check('رمز جدید ذخیره می‌شود', resetDone.status === 200, JSON.stringify(resetDone.data));

  const resetReuse = await resetClient.call('/auth/reset-password', {
    method: 'POST',
    body: { resetToken: verified.data.resetToken, password: '9999' },
  });
  check('همان اجازهٔ تغییر رمز دوباره قابل استفاده نیست', resetReuse.status === 410, resetReuse.status);

  const oldPass = await new Client('reset-old').call('/auth/login', { method: 'POST', body: { phone: resetPhone, password: '1234' } });
  check('رمز قبلی بعد از تغییر کار نمی‌کند', oldPass.status === 401, oldPass.status);

  const newPass = await new Client('reset-new').call('/auth/login', { method: 'POST', body: { phone: resetPhone, password: '5678' } });
  check('۹) ورود با رمز جدید انجام می‌شود', newPass.status === 200, JSON.stringify(newPass.data));

  // 7) محدودیت باشگاه
  const manager2 = new Client('manager2');
  const regOther = await manager2.call('/auth/register-manager', {
    method: 'POST',
    body: {
      name: 'مدیر باشگاه دوم', gymName: 'باشگاه دوم', address: 'شهر دیگر', gymPhone: '02155556666',
      code: `Other${tag}`, phone: phones.manager2, password: '1234',
    },
  });
  check('باشگاه دوم ساخته می‌شود', regOther.status === 200, JSON.stringify(regOther.data));
  const otherSport = await manager2.call('/manager/sports', { method: 'POST', body: { name: 'شنا' } });
  check('مدیر باشگاه دوم رشتهٔ خودش را تعریف می‌کند', otherSport.status === 200, JSON.stringify(otherSport.data));
  const coachOther = new Client('coachOther');
  const regCoachOther = await coachOther.call('/auth/register-coach', {
    method: 'POST',
    body: { name: 'مربی باشگاه دوم', phone: phones.coachOtherGym, password: '1234', gymCode: `Other${tag}`, sports: ['شنا'] },
  });
  check('مربی در باشگاه دوم ثبت‌نام می‌شود', regCoachOther.status === 200, JSON.stringify(regCoachOther.data));
  const otherOverview = await coachOther.call('/coach/overview');
  check('۷) مربی باشگاه دیگر هیچ داده‌ای از باشگاه اول نمی‌بیند',
    otherOverview.status === 200 && otherOverview.data.requests.length === 0 && otherOverview.data.classes.length === 0,
    JSON.stringify(otherOverview.data));

  const otherDecide = await coachOther.call(`/coach/requests/${cancelPending.id}/decision`, {
    method: 'POST',
    body: { action: 'approve' },
  });
  check('مربی باشگاه دیگر نمی‌تواند درخواست باشگاه اول را بررسی کند', otherDecide.status === 403, JSON.stringify(otherDecide.data));

  const otherManagerView = await manager2.call('/manager/overview');
  check('مدیر باشگاه دوم فقط دادهٔ باشگاه خودش را می‌بیند',
    otherManagerView.data.athletes.length === 0 && otherManagerView.data.counts.classes === 0,
    JSON.stringify(otherManagerView.data.counts));

  const otherFinance = await manager2.call('/manager/finance');
  check('گزارش مالی باشگاه دوم جدا و خالی است',
    otherFinance.status === 200 && Number(otherFinance.data.summary.total) === 0 &&
      (otherFinance.data.recent || []).length === 0,
    JSON.stringify(otherFinance.data.summary));

  const managerOfFirst = await manager.call('/manager/overview');
  check('مدیر باشگاه اول آمار باشگاه خودش را می‌بیند', managerOfFirst.data.counts.coaches === 2 && managerOfFirst.data.counts.athletes >= 3,
    JSON.stringify(managerOfFirst.data.counts));
  check('مدیر همهٔ کلاس‌های باشگاه را با تاریخ جلسات می‌گیرد',
    managerOfFirst.data.classes.length >= 3 && Array.isArray(managerOfFirst.data.classes[0].sessionDates));

  const unauthenticated = await new Client('anon2').call('/coach/overview');
  check('دسترسی بدون ورود مسدود می‌شود', unauthenticated.status === 401);

  const athleteToManager = await athlete1.call('/manager/overview');
  check('ورزشکار به پنل مدیر دسترسی ندارد', athleteToManager.status === 403);

  // 8) ماندگاری داده بعد از «بستن مرورگر»
  const reloginAthlete = new Client('athlete-relogin');
  const relogin = await reloginAthlete.call('/auth/login', { method: 'POST', body: { phone: phones.athlete1, password: '1234' } });
  const reloginView = await reloginAthlete.call('/athlete/overview');
  check('۸) داده پس از ورود دوباره (نشست جدید) باقی می‌ماند',
    relogin.status === 200 && reloginView.data.currentClass?.name === 'کلاس الف ویرایش‌شده' && reloginView.data.requests.length > 0,
    JSON.stringify(reloginView.data.currentClass));

  const sessionAfterLogout = await manager.call('/auth/logout', { method: 'POST' });
  void sessionAfterLogout;
  const managerAfterLogout = await manager.call('/manager/overview');
  check('خروج، دسترسی نشست را قطع می‌کند', managerAfterLogout.status === 401);

  console.log(`\nنتیجه: ${passed} موفق، ${failed} ناموفق`);
  if (failed) {
    console.log('\nموارد ناموفق:');
    failures.forEach((f) => console.log(' - ' + f));
    process.exit(1);
  }
  void gymId;
}

main().catch((err) => {
  console.error('خطای غیرمنتظره در تست:', err);
  process.exit(1);
});
