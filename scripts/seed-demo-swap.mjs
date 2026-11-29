// ساخت دادهٔ دموی «تبادل جلسه» روی سرور در حال اجرا با حساب‌های نمونه.
// اجرا:  bun scripts/seed-demo-swap.mjs        (BASE=http://127.0.0.1:8787)
// دو کلاس هم‌رشتهٔ مربی نمونه می‌سازد و دو ورزشکار نمونه را در آن‌ها ثبت‌نام می‌کند.

const BASE = (process.env.BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');

class Client {
  constructor(label) {
    this.label = label;
    this.cookie = '';
  }

  async call(path, { method = 'GET', body } = {}) {
    const headers = {};
    if (body) headers['content-type'] = 'application/json';
    if (this.cookie) headers.cookie = this.cookie;
    const res = await fetch(BASE + '/api' + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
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

const COACH = { phone: '09120000002', password: '1234' };
const ATHLETES = [
  { name: 'مهدی احمدی', phone: '09120000004', password: '1234' },
  { name: 'نگار حسینی', phone: '09120000005', password: '1234' },
];

async function main() {
  const coach = new Client('coach');
  const login = await coach.call('/auth/login', { method: 'POST', body: COACH });
  if (login.status !== 200) {
    throw new Error('ورود مربی نمونه نشد؛ اول سرور را با دادهٔ نمونه اجرا کنید (bun server.js)');
  }

  const overview = await coach.call('/coach/overview');
  const classes = overview.data.classes || [];
  const wanted = [
    { name: 'یوگا گروه ۱', weekday: 0, time: '18:00', end_time: '19:00' },
    { name: 'یوگا گروه ۲', weekday: 2, time: '18:00', end_time: '19:00' },
  ];

  const ids = [];
  for (const w of wanted) {
    const existing = classes.find((c) => c.name === w.name);
    if (existing) {
      ids.push(existing.id);
      continue;
    }
    const r = await coach.call('/coach/classes', {
      method: 'POST',
      body: {
        name: w.name,
        sport: 'یوگا',
        schedules: [{ weekday: w.weekday, time: w.time, end_time: w.end_time }],
        capacity: 10,
        sessions: 8,
      },
    });
    if (r.status !== 200) throw new Error(`ساخت کلاس «${w.name}» نشد: ${JSON.stringify(r.data)}`);
    ids.push(r.data.id);
    console.log(`کلاس «${w.name}» ساخته شد (id=${r.data.id})`);
  }

  for (let i = 0; i < ATHLETES.length; i += 1) {
    const athlete = new Client(ATHLETES[i].name);
    const aLogin = await athlete.call('/auth/login', { method: 'POST', body: ATHLETES[i] });
    if (aLogin.status !== 200) {
      console.log(`ورود ${ATHLETES[i].name} نشد؛ از این ورزشکار صرف‌نظر شد`);
      continue;
    }
    const enroll = await athlete.call('/athlete/enroll', { method: 'POST', body: { classId: ids[i % ids.length] } });
    console.log(
      `${ATHLETES[i].name} در کلاس ${ids[i % ids.length]}: ${enroll.status === 200 ? 'ثبت‌نام شد' : enroll.data.error || enroll.status}`,
    );
  }

  // تأیید ثبت‌نام‌های معلق از سمت مربی (یک تأیید کافی است)
  const after = await coach.call('/coach/overview');
  for (const e of after.data.pendingEnrollments || []) {
    await coach.call(`/coach/enrollments/${e.id}/approve`, { method: 'POST' });
    console.log(`ثبت‌نام ${e.athlete_name} در «${e.class_name}» تأیید شد`);
  }

  console.log('\nآماده است: با ورزشکار ۰۹۱۲۰۰۰۰۰۰۴ وارد شوید → «تبادل جلسه».');
}

main().catch((err) => {
  console.error('خطا:', err.message);
  process.exitCode = 1;
});
