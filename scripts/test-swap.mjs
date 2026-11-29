// تست API «تبادل جلسه» روی سرور در حال اجرا.
// اجرا:  bun scripts/test-swap.mjs   یا:  npm run test:swap      (BASE=http://127.0.0.1:8787)
//
// مدل تازه: ورزشکار یک درخواست برای «کلاس مقصد» (هم‌رشته و هم‌مربی) می‌سازد و
// همهٔ ورزشکاران آن کلاس درخواست را می‌بینند؛ اولین کسی که قبول کند برنده است و
// جلسهٔ خودش را انتخاب می‌کند.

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

const tag = String(Date.now()).slice(-6);
const gymCode = `Swp${tag}`;
let phoneSeq = 0;
const phoneBase = String((Number(tag) % 9000000) + 1000000);
function nextPhone() {
  return '09' + phoneBase + String(phoneSeq++).padStart(2, '0');
}

async function approveAll(manager) {
  const o = await manager.call('/manager/overview');
  for (const e of o.data.pendingEnrollments || []) {
    await manager.call(`/manager/enrollments/${e.id}/approve`, { method: 'POST' });
  }
}

async function main() {
  console.log(`\nآزمون API تبادل جلسه روی ${BASE}\n`);

  const health = await fetch(BASE + '/api/health');
  check('سرور پاسخ می‌دهد', health.ok);

  // ---------- ساخت باشگاه، مربی، ورزشکاران و کلاس‌ها ----------
  const manager = new Client('manager');
  const reg = await manager.call('/auth/register-manager', {
    method: 'POST',
    body: {
      name: 'مدیر تبادل',
      gymName: 'باشگاه تبادل',
      address: 'تهران، خیابان تبادل',
      code: gymCode,
      phone: nextPhone(),
      password: '1234',
    },
  });
  check('ساخت باشگاه تازه برای تست', reg.status === 200 && reg.data.user.role === 'manager', JSON.stringify(reg.data));

  for (const name of ['یوگا', 'بدنسازی']) {
    await manager.call('/manager/sports', { method: 'POST', body: { name } });
  }

  const coach = new Client('coach');
  const coachReg = await coach.call('/auth/register-coach', {
    method: 'POST',
    body: { name: 'مربی تبادل', phone: nextPhone(), password: '1234', gymCode, sports: ['یوگا', 'بدنسازی'] },
  });
  check('ثبت‌نام مربی باشگاه', coachReg.status === 200 && coachReg.data.user.role === 'coach', JSON.stringify(coachReg.data));
  const coachId = coachReg.data.user.id;

  const addClass = (name, sport, weekday, time) =>
    coach.call('/coach/classes', {
      method: 'POST',
      body: {
        name,
        sport,
        schedules: [{ weekday, time, end_time: time === '18:00' ? '19:00' : '20:00' }],
        capacity: 6,
        sessions: 8,
      },
    });

  const y1 = await addClass('یوگا گروه ۱', 'یوگا', 0, '18:00');
  const y2 = await addClass('یوگا گروه ۲', 'یوگا', 2, '18:00');
  const f1 = await addClass('بدنسازی تبادل', 'بدنسازی', 4, '19:00');
  check('ساخت دو کلاس هم‌رشته و یک کلاس رشتهٔ دیگر', y1.status === 200 && y2.status === 200 && f1.status === 200);
  const y1Id = y1.data.id;
  const y2Id = y2.data.id;
  const f1Id = f1.data.id;

  const registerAthlete = async (name, classId) => {
    const c = new Client(name);
    const r = await c.call('/auth/register-athlete', {
      method: 'POST',
      body: { name, phone: nextPhone(), password: '1234', gymCode, coachId, classId },
    });
    return { client: c, id: r.data.user ? r.data.user.id : 0, res: r };
  };

  const one = await registerAthlete('ورزشکار یک', y1Id);
  const two = await registerAthlete('ورزشکار دو', y2Id);
  const three = await registerAthlete('ورزشکار سه', y2Id);
  const four = await registerAthlete('ورزشکار چهار', f1Id);
  const a1 = one.client;
  const a2 = two.client;
  const a3 = three.client;
  const a4 = four.client;
  check(
    'ثبت‌نام چهار ورزشکار',
    one.res.status === 200 && two.res.status === 200 && three.res.status === 200 && four.res.status === 200,
  );

  await approveAll(manager);

  // ---------- تابلوی تبادل ----------
  const board = await a1.call(`/athlete/swap?classId=${y1Id}`);
  check('تابلوی تبادل با سیاست پیش‌فرض «مربی»', board.status === 200 && board.data.policy === 'coach');
  check(
    'جلسات آزاد کلاس مبدأ برمی‌گردد',
    board.data.source && Array.isArray(board.data.source.freeDates) && board.data.source.freeDates.length >= 2,
  );
  const targetClasses = board.data.targets || [];
  const y2Target = targetClasses.find((c) => Number(c.id) === Number(y2Id));
  check('کلاس هم‌رشتهٔ همان مربی در کلاس‌های مقصد هست', !!y2Target, JSON.stringify(targetClasses.map((c) => c.name)));
  check('کلاس رشتهٔ دیگر در کلاس‌های مقصد نیست', !targetClasses.some((c) => Number(c.id) === Number(f1Id)));
  check('کلاس مبدأ در کلاس‌های مقصد نیست', !targetClasses.some((c) => Number(c.id) === Number(y1Id)));
  check('تعداد ورزشکاران کلاس مقصد برگردانده می‌شود', y2Target && Number(y2Target.classmates) >= 2);
  check(
    'جلسات آزاد کلاس مقصد برای انتخاب برمی‌گردد',
    y2Target && Array.isArray(y2Target.freeDates) && y2Target.freeDates.length >= 1,
  );

  // ---------- ساخت درخواست برای کلاس مقصد ----------
  const freshSwap = async (note = '') => {
    const b = await a1.call(`/athlete/swap?classId=${y1Id}`);
    const dates = (b.data.source && b.data.source.freeDates) || [];
    const t = (b.data.targets || []).find((c) => Number(c.id) === Number(y2Id));
    const toDates = (t && t.freeDates) || [];
    if (!dates.length || !toDates.length) return { status: 0, data: { error: 'جلسهٔ آزاد برای تست نماند' } };
    return a1.call('/athlete/requests', {
      method: 'POST',
      body: {
        type: 'swap',
        classId: y1Id,
        toClassId: y2Id,
        fromSession: dates[0],
        toSession: toDates[0],
        note,
      },
    });
  };

  const sw = await freshSwap('تست تبادل');
  check('ساخت درخواست کلاسی با وضعیت peer_pending', sw.status === 200 && sw.data.status === 'peer_pending', JSON.stringify(sw.data));
  check('لینک اشتراک‌گذاری برگردانده می‌شود', typeof sw.data.link === 'string' && sw.data.link.includes('?r=athlete-'));
  const swapId = sw.data.id;

  const created = (await a1.call('/athlete/overview')).data.requests.find((r) => r.id === swapId);
  check('درخواست تازه طرف مقابل مشخصی ندارد', !created.peer_athlete_id, String(created.peer_athlete_id));

  const dup = await a1.call('/athlete/requests', {
    method: 'POST',
    body: {
      type: 'swap',
      classId: y1Id,
      toClassId: y2Id,
      fromSession: created.from_session,
      toSession: created.to_session,
    },
  });
  check('همان جلسهٔ مبدأ دوباره پذیرفته نمی‌شود (۴۰۹)', dup.status === 409, JSON.stringify(dup.data));

  const dupTarget = await a1.call('/athlete/requests', {
    method: 'POST',
    body: {
      type: 'swap',
      classId: y1Id,
      toClassId: y2Id,
      fromSession: board.data.source.freeDates[3],
      toSession: created.to_session,
    },
  });
  check('همان جلسهٔ کلاس مقصد دوباره رزرو نمی‌شود (۴۰۹)', dupTarget.status === 409, JSON.stringify(dupTarget.data));

  const noToDate = await a1.call('/athlete/requests', {
    method: 'POST',
    body: { type: 'swap', classId: y1Id, toClassId: y2Id, fromSession: board.data.source.freeDates[4] },
  });
  check('جلسهٔ کلاس مقصد الزامی است (۴۰۰)', noToDate.status === 400, JSON.stringify(noToDate.data));

  const otherSport = await a1.call('/athlete/requests', {
    method: 'POST',
    body: { type: 'swap', classId: y1Id, toClassId: f1Id, fromSession: board.data.source.freeDates[1] },
  });
  check('تبادل با کلاس رشتهٔ دیگر رد می‌شود (۴۰۰)', otherSport.status === 400, JSON.stringify(otherSport.data));

  const ownClass = await a1.call('/athlete/requests', {
    method: 'POST',
    body: { type: 'swap', classId: y1Id, toClassId: y1Id, fromSession: board.data.source.freeDates[2] },
  });
  check('کلاس مقصد نمی‌تواند کلاس خودش باشد (۴۰۰)', ownClass.status === 400, JSON.stringify(ownClass.data));

  const noTarget = await a1.call('/athlete/requests', {
    method: 'POST',
    body: { type: 'swap', classId: y1Id, fromSession: board.data.source.freeDates[2] },
  });
  check('کلاس مقصد الزامی است (۴۰۰)', noTarget.status === 400, JSON.stringify(noTarget.data));

  const badDate = await a1.call('/athlete/requests', {
    method: 'POST',
    body: { type: 'swap', classId: y1Id, toClassId: y2Id, fromSession: '2000-01-01' },
  });
  check('تاریخ جلسه باید از جلسات آیندهٔ کلاس باشد (۴۰۰)', badDate.status === 400, JSON.stringify(badDate.data));

  // ---------- دیده شدن برای همهٔ ورزشکاران کلاس مقصد ----------
  const a2Overview = await a2.call('/athlete/overview');
  const a3Overview = await a3.call('/athlete/overview');
  const a4Overview = await a4.call('/athlete/overview');
  const incoming2 = (a2Overview.data.incomingSwaps || []).find((r) => r.id === swapId);
  const incoming3 = (a3Overview.data.incomingSwaps || []).find((r) => r.id === swapId);
  check('هم‌رشتهٔ اول درخواست را در کلاسش می‌بیند', !!incoming2);
  check('هم‌رشتهٔ دوم هم همان درخواست را می‌بیند', !!incoming3);
  check(
    'ورزشکار کلاس دیگر درخواست را نمی‌بیند',
    !(a4Overview.data.incomingSwaps || []).some((r) => r.id === swapId),
  );
  check('درخواست باز برای قبول آماده است (canAccept)', incoming2 && incoming2.canAccept === true);
  check(
    'جلسهٔ خواسته‌شده از کلاس مقصد در درخواست ثبت شده است',
    incoming2 && incoming2.to_session === created.to_session,
    String(incoming2 && incoming2.to_session),
  );
  check(
    'در تابلوی تبادل هم همین درخواست باز دیده می‌شود',
    ((await a2.call(`/athlete/swap?classId=${y2Id}`)).data.openRequests || []).some(
      (r) => r.id === swapId && r.canAccept === true,
    ),
  );

  // ---------- دسترسی‌ها ----------
  const a4Accept = await a4.call(`/athlete/swap/${swapId}/decision`, { method: 'POST', body: { action: 'accept' } });
  check('ورزشکار کلاس دیگر نمی‌تواند قبول کند (۴۰۳)', a4Accept.status === 403, JSON.stringify(a4Accept.data));

  const ownerAccept = await a1.call(`/athlete/swap/${swapId}/decision`, { method: 'POST', body: { action: 'accept' } });
  check('صاحب درخواست نمی‌تواند قبول کند (۴۰۳)', ownerAccept.status === 403, JSON.stringify(ownerAccept.data));

  const rejectAction = await a2.call(`/athlete/swap/${swapId}/decision`, {
    method: 'POST',
    body: { action: 'reject' },
  });
  check('عملیات نامعتبر رد می‌شود (۴۰۰)', rejectAction.status === 400, JSON.stringify(rejectAction.data));

  // ---------- گفت‌وگو ----------
  const m1 = await a1.call(`/requests/${swapId}/messages`, { method: 'POST', body: { body: 'سلام، من موافقم' } });
  check('صاحب درخواست پیام می‌گذارد', m1.status === 200);
  const beforeAcceptMsgs = await a2.call(`/requests/${swapId}/messages`);
  check('ورزشکار کلاس مقصد پیش از قبول به گفت‌وگو دسترسی ندارد (۴۰۳)', beforeAcceptMsgs.status === 403);

  const outsidemsgs = await a4.call(`/requests/${swapId}/messages`);
  check('ورزشکار بیرونی به گفت‌وگو دسترسی ندارد (۴۰۳)', outsidemsgs.status === 403);

  const managerMsgs = await manager.call(`/requests/${swapId}/messages`);
  check('مدیر باشگاه گفت‌وگو را می‌بیند', managerMsgs.status === 200);

  const emptyMsg = await a1.call(`/requests/${swapId}/messages`, { method: 'POST', body: { body: '   ' } });
  check('پیام خالی رد می‌شود (۴۰۰)', emptyMsg.status === 400);

  const longMsg = await a1.call(`/requests/${swapId}/messages`, { method: 'POST', body: { body: 'ب'.repeat(601) } });
  check('پیام بیش از ۶۰۰ نویسه رد می‌شود (۴۰۰)', longMsg.status === 400);

  // ---------- قبول توسط یکی از هم‌رشته‌ها ----------
  const accept = await a2.call(`/athlete/swap/${swapId}/decision`, {
    method: 'POST',
    body: { action: 'accept' },
  });
  check('قبول هم‌رشته ⇒ coach_pending', accept.status === 200 && accept.data.status === 'coach_pending', JSON.stringify(accept.data));
  check('جلسهٔ تبادل همان جلسهٔ درخواست است', accept.data.toSession === created.to_session);

  const accept3 = await a3.call(`/athlete/swap/${swapId}/decision`, {
    method: 'POST',
    body: { action: 'accept' },
  });
  check('قبول هم‌رشتهٔ دوم رد می‌شود؛ اولین قبول برنده است (۴۰۹)', accept3.status === 409, JSON.stringify(accept3.data));

  const acceptAgain = await a2.call(`/athlete/swap/${swapId}/decision`, {
    method: 'POST',
    body: { action: 'accept' },
  });
  check('قبول دوباره رد می‌شود (۴۰۹)', acceptAgain.status === 409);

  const acceptedRow = (await a1.call('/athlete/overview')).data.requests.find((r) => r.id === swapId);
  check('طرف مقابل بعد از قبول ثبت می‌شود', Number(acceptedRow.peer_athlete_id) === Number(two.id));
  check('جلسهٔ کلاس مقصد در درخواست طبق انتخاب درخواست‌دهنده است', acceptedRow.to_session === created.to_session);

  const a2AfterAccept = await a2.call('/athlete/overview');
  check(
    'درخواست از فهرست باز کلاس خارج می‌شود',
    !(a2AfterAccept.data.incomingSwaps || []).some((r) => r.id === swapId),
  );

  const coachOverview = await coach.call('/coach/overview');
  check(
    'درخواست در پنل مربی با coach_pending دیده می‌شود',
    (coachOverview.data.requests || []).some((r) => r.id === swapId && r.status === 'coach_pending'),
  );

  const coachApprove = await coach.call(`/coach/requests/${swapId}/decision`, {
    method: 'POST',
    body: { action: 'approve' },
  });
  check('تأیید مربی ⇒ approved', coachApprove.status === 200 && coachApprove.data.status === 'approved', JSON.stringify(coachApprove.data));

  const a1After = await a1.call('/athlete/overview');
  const a2After = await a2.call('/athlete/overview');
  check('ثبت‌نام ورزشکار اول دست‌نخورده ماند', (a1After.data.myClasses || []).some((c) => Number(c.id) === Number(y1Id)));
  check('ثبت‌نام ورزشکار دوم دست‌نخورده ماند', (a2After.data.myClasses || []).some((c) => Number(c.id) === Number(y2Id)));

  const lockedDate = acceptedRow.from_session;
  const boardLocked = await a1.call(`/athlete/swap?classId=${y1Id}`);
  check('جلسهٔ قفل‌شده در تابلوی تبادل آزاد نیست', !(boardLocked.data.source.freeDates || []).includes(lockedDate));

  const peerMsgs = await a2.call(`/requests/${swapId}/messages`, { method: 'POST', body: { body: 'من هم موافقم' } });
  check('هم‌رشته پس از قبول می‌تواند پیام بگذارد', peerMsgs.status === 200);
  const msgs = await a1.call(`/requests/${swapId}/messages`);
  check(
    'پیام‌ها با نام فرستنده برمی‌گردند',
    msgs.status === 200 && msgs.data.messages.length >= 2 && msgs.data.messages.every((m) => m.sender_name),
  );
  check('توضیح اولیه هم اولین پیام گفت‌وگوست', msgs.data.messages[0].body === 'تست تبادل');

  // ---------- قفل مشترک با جابجایی یک‌طرفه ----------
  const f1Dates = (a1After.data.availableClasses || []).find((c) => Number(c.id) === Number(f1Id));
  const transferClash = await a1.call('/athlete/requests', {
    method: 'POST',
    body: {
      type: 'transfer',
      classId: y1Id,
      toClassId: f1Id,
      fromSession: lockedDate,
      toSession: f1Dates && f1Dates.sessionDates.length ? f1Dates.sessionDates[0] : '',
    },
  });
  check('جلسهٔ قفل‌شده برای جابجایی یک‌طرفه آزاد نیست (۴۰۹)', transferClash.status === 409, JSON.stringify(transferClash.data));

  // ---------- لغو توسط صاحب درخواست ----------
  const sw2 = await freshSwap('قابل لغو');
  check('ساخت تبادل دوم', sw2.status === 200);
  const cancelByOther = await a2.call(`/athlete/requests/${sw2.data.id}/cancel`, { method: 'POST' });
  check('لغو توسط غیرصاحب رد می‌شود (۴۰۳)', cancelByOther.status === 403);
  const cancel = await a1.call(`/athlete/requests/${sw2.data.id}/cancel`, { method: 'POST' });
  check('لغو توسط صاحب ⇒ cancelled', cancel.status === 200 && cancel.data.status === 'cancelled', JSON.stringify(cancel.data));
  const acceptCancelled = await a3.call(`/athlete/swap/${sw2.data.id}/decision`, {
    method: 'POST',
    body: { action: 'accept' },
  });
  check('قبول درخواست لغوشده رد می‌شود (۴۰۹)', acceptCancelled.status === 409);

  // ---------- سیاست باشگاه ----------
  const policyGet = await manager.call('/manager/swap-policy');
  check('خواندن سیاست تبادل', policyGet.status === 200 && policyGet.data.policy === 'coach');
  check('فهرست گزینه‌های سیاست سه‌تایی است', (policyGet.data.options || []).length === 3);

  const setAuto = await manager.call('/manager/swap-policy', { method: 'PUT', body: { policy: 'auto' } });
  check('تغییر سیاست به auto', setAuto.status === 200 && setAuto.data.policy === 'auto');

  const swAuto = await freshSwap('خودکار');
  const acceptAuto = await a3.call(`/athlete/swap/${swAuto.data.id}/decision`, {
    method: 'POST',
    body: { action: 'accept' },
  });
  check('در سیاست auto قبول هم‌رشته ⇒ approved', acceptAuto.status === 200 && acceptAuto.data.status === 'approved', JSON.stringify(acceptAuto.data));

  const setOff = await manager.call('/manager/swap-policy', { method: 'PUT', body: { policy: 'off' } });
  check('تغییر سیاست به off', setOff.status === 200 && setOff.data.policy === 'off');
  const offSwap = await freshSwap('غیرفعال');
  check('ساخت تبادل در حالت off رد می‌شود (۴۰۳)', offSwap.status === 403, JSON.stringify(offSwap.data));

  const badPolicy = await manager.call('/manager/swap-policy', { method: 'PUT', body: { policy: 'whatever' } });
  check('سیاست نامعتبر رد می‌شود (۴۰۰)', badPolicy.status === 400);

  const coachPolicy = await coach.call('/manager/swap-policy');
  check('مربی به سیاست باشگاه دسترسی ندارد (۴۰۳)', coachPolicy.status === 403);

  await manager.call('/manager/swap-policy', { method: 'PUT', body: { policy: 'coach' } });

  // ---------- تبادل چندجلسه‌ای و «همهٔ جلسات باقی‌مانده» ----------
  const multiBoard = await a1.call(`/athlete/swap?classId=${y1Id}`);
  const freeFrom = (multiBoard.data.source && multiBoard.data.source.freeDates) || [];
  const multiTarget = (multiBoard.data.targets || []).find((c) => Number(c.id) === Number(y2Id));
  const freeTo = (multiTarget && multiTarget.freeDates) || [];
  check(
    'برای تبادل چندجلسه‌ای حداقل دو جلسهٔ آزاد هست',
    freeFrom.length >= 2 && freeTo.length >= 2,
    `${freeFrom.length}/${freeTo.length}`,
  );

  const unequal = await a1.call('/athlete/requests', {
    method: 'POST',
    body: {
      type: 'swap',
      classId: y1Id,
      toClassId: y2Id,
      fromSessions: freeFrom.slice(0, 2),
      toSessions: freeTo.slice(0, 1),
    },
  });
  check('تعداد نابرابر جلسه‌های دو طرف رد می‌شود (۴۰۰)', unequal.status === 400, JSON.stringify(unequal.data));

  const badPair = await a1.call('/athlete/requests', {
    method: 'POST',
    body: {
      type: 'swap',
      classId: y1Id,
      toClassId: y2Id,
      fromSessions: freeFrom.slice(0, 2),
      toSessions: freeTo.slice(0, 2),
      pairs: [
        { from: freeFrom[0], to: freeTo[0] },
        { from: freeFrom[0], to: freeTo[1] },
      ],
    },
  });
  check('جفت تکراری رد می‌شود (۴۰۰)', badPair.status === 400, JSON.stringify(badPair.data));

  const multi = await a1.call('/athlete/requests', {
    method: 'POST',
    body: {
      type: 'swap',
      classId: y1Id,
      toClassId: y2Id,
      fromSessions: freeFrom.slice(0, 2),
      toSessions: freeTo.slice(0, 2),
      // جفت‌بندی دستی (برعکس ترتیب تاریخ) باید همان‌طور ذخیره شود
      pairs: [
        { from: freeFrom[1], to: freeTo[0] },
        { from: freeFrom[0], to: freeTo[1] },
      ],
    },
  });
  check(
    'ساخت تبادل دو جلسه‌ای',
    multi.status === 200 && multi.data.sessions === 2 && (multi.data.pairs || []).length === 2,
    JSON.stringify(multi.data),
  );

  const multiRow = (await a1.call('/athlete/overview')).data.requests.find((r) => r.id === multi.data.id);
  let multiPairs = [];
  try {
    multiPairs = JSON.parse((multiRow && multiRow.pairs) || '[]');
  } catch {
    multiPairs = [];
  }
  check('جفت‌های جلسه در خود درخواست ذخیره شدند', multiPairs.length === 2, JSON.stringify(multiRow && multiRow.pairs));
  check('هر جفت تاریخ مبدأ و مقصد دارد', multiPairs.every((p) => p.from && p.to));
  check(
    'ترتیب جفت‌بندی دستی حفظ می‌شود',
    multiPairs.length === 2 && multiPairs[0].from === freeFrom[1] && multiPairs[0].to === freeTo[0],
    JSON.stringify(multiPairs),
  );
  check(
    'جلسه‌های انتخابی جزو جفت‌ها هستند',
    [...freeFrom.slice(0, 2)].sort().every((dt) => multiPairs.some((p) => p.from === dt)),
  );

  const multiAccept = await a2.call(`/athlete/swap/${multi.data.id}/decision`, {
    method: 'POST',
    body: { action: 'accept' },
  });
  check(
    'قبول تبادل دو جلسه‌ای',
    multiAccept.status === 200 && multiAccept.data.sessions === 2 && (multiAccept.data.toSessions || []).length === 2,
    JSON.stringify(multiAccept.data),
  );

  const y2AfterBoard = await a2.call(`/athlete/swap?classId=${y2Id}`);
  const y2FreeAfter = (y2AfterBoard.data.source && y2AfterBoard.data.source.freeDates) || [];
  check(
    'همهٔ جلسه‌های داده‌شدهٔ پذیرنده قفل شدند',
    multiPairs.every((p) => !y2FreeAfter.includes(p.to)),
  );

  const afterAll = await a1.call(`/athlete/swap?classId=${y1Id}`);
  const restFrom = (afterAll.data.source && afterAll.data.source.freeDates) || [];
  const restTo =
    (((afterAll.data.targets || []).find((c) => Number(c.id) === Number(y2Id))) || {}).freeDates || [];
  const allReq = await a1.call('/athlete/requests', {
    method: 'POST',
    body: { type: 'swap', classId: y1Id, toClassId: y2Id, all: true },
  });
  if (restFrom.length && restFrom.length === restTo.length) {
    check(
      'تبادل همهٔ جلسات باقی‌مانده ساخته می‌شود',
      allReq.status === 200 && allReq.data.sessions === restFrom.length,
      JSON.stringify(allReq.data),
    );
  } else {
    check(
      'تبادل کامل با تعداد نابرابر (یا صفر) جلسه رد می‌شود (۴۰۰)',
      allReq.status === 400,
      JSON.stringify(allReq.data),
    );
  }

  // ---------- دسترسی‌های نقش‌ها ----------
  const coachBoard = await coach.call('/athlete/swap');
  check('مربی به تابلوی تبادل دسترسی ندارد (۴۰۳)', coachBoard.status === 403);
  const anon = new Client('anon');
  const anonBoard = await anon.call('/athlete/swap');
  check('بدون ورود ۴۰۱', anonBoard.status === 401);

  console.log(`\nنتیجه: ${passed} موفق / ${failed} ناموفق`);
  if (failures.length) {
    console.log('\nموارد ناموفق:');
    for (const f of failures) console.log(' - ' + f);
  }
  if (failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error('خطای تست:', err);
  process.exitCode = 1;
});
