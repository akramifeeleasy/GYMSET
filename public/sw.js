// سرویس‌ورکر جیم‌ست — «کش اول» برای پوستهٔ اپ: صفحه آنی باز می‌شود و
// نسخهٔ تازه در پس‌زمینه گرفته و برای باز شدن بعدی جایگزین می‌شود.
// درخواست‌های /api همیشه از شبکه می‌روند و کش نمی‌شوند.
const VERSION = 'gymset-v1.21-r2';
const JS_END = '/*gymset-end*/';
// فقط سه فایل حیاتی پیش‌کش می‌شوند؛ درخواست موازی زیاد روی پروکسی/شبکهٔ ضعیف
// خودش باعث گیرکردن می‌شود. بقیهٔ فایل‌ها در اولین استفاده کش می‌شوند.
const SHELL = ['/', '/styles.css', '/app.js'];

// پاسخ‌های ناقص (وقتی شبکه وسط دانلود می‌بُرد) هرگز کش نمی‌شوند؛
// وگرنه اپ با app.js نصفه برای همیشه روی «در حال بارگذاری…» می‌ماند.
async function putIfComplete(cache, key, res) {
  if (!res || !res.ok || res.type !== 'basic') return;

  const url = typeof key === 'string' ? key : key.url || String(key);
  if (!/\.js(\?|$)/.test(url) && url !== '/app.js') {
    cache.put(key, res.clone()).catch(() => {});
    return;
  }

  try {
    const text = (await res.clone().text()).trimEnd();
    if (!text.endsWith(JS_END)) return;
  } catch {
    return;
  }
  cache.put(key, res.clone()).catch(() => {});
}

// آیا نسخهٔ کش‌شده سالم است؟ (همان نشانهٔ پایان فایل JS)
async function cachedIsComplete(cache, url) {
  const hit = await cache.match(url);
  if (!hit) return false;
  if (!/\.js(\?|$)/.test(url) && url !== '/app.js') return true;
  try {
    return (await hit.clone().text()).trimEnd().endsWith(JS_END);
  } catch {
    return false;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // اسم کش با نسخه عوض می‌شود، پس لازم نیست چیزی را در حین نصب پاک کنیم؛
      // پاک‌کردن هم‌زمان با درخواست‌های صفحه، خودش باعث گیرکردن کش می‌شد.
      const cache = await caches.open(VERSION);
      // تک‌تک و پشت‌سرهم گرفته می‌شود: چند اتصال تازهٔ هم‌زمان روی پروکسی/شبکهٔ
      // ضعیف همه با هم گیر می‌کنند. هر فایل هم محدودیت زمانی دارد.
      for (const url of SHELL) {
        if (await cachedIsComplete(cache, url)) continue;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 28000);
        try {
          const res = await fetch(url, { signal: ctrl.signal, cache: 'reload' });
          await putIfComplete(cache, url, res);
        } catch {
          // فایل در دسترس نبود؛ از شبکه در اولین استفاده گرفته می‌شود.
        } finally {
          clearTimeout(timer);
        }
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== VERSION && k.startsWith('gymset-')).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/cdn-cgi/')) return;

  const isNavigation = request.mode === 'navigate';
  const key = isNavigation ? '/' : request;
  const isJs = url.pathname.endsWith('.js') || url.pathname === '/app.js';

  // JS باید کامل باشد: شبکهٔ ضعیف پاسخ را نصفه تحویل می‌دهد و اگر همان نصفه به
  // مرورگر برسد، اپ برای همیشه روی «در حال بارگذاری…» می‌ماند. پس بدنه کامل خوانده
  // و نشانهٔ پایان بررسی می‌شود؛ در صورت ناقص‌بودن، همان‌جا دوباره تلاش می‌شود.
  async function completeJs(times) {
    for (let i = 0; i < times; i++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 28000);
      try {
        const res = await fetch(request, { signal: ctrl.signal, cache: 'no-store' });
        if (res.ok) {
          const buf = await res.arrayBuffer();
          if (new TextDecoder().decode(buf).trimEnd().endsWith(JS_END)) {
            const headers = new Headers(res.headers);
            headers.delete('content-encoding');
            headers.delete('content-length');
            return new Response(buf, { status: res.status, statusText: res.statusText, headers });
          }
        }
      } catch {
        // تلاش بعدی
      } finally {
        clearTimeout(timer);
      }
      if (i + 1 < times) await new Promise((r) => setTimeout(r, 300));
    }
    return null;
  }

  let background = null;
  const result = (async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(key);
    if (cached && (!isJs || (await cachedIsComplete(cache, key)))) return cached;

    if (isJs) {
      const full = await completeJs(1);
      if (full) {
        cache.put(key, full.clone()).catch(() => {});
        return full;
      }
      // عمداً خطا: لودر صفحه با دیدن آن کش را پاک می‌کند و نسخهٔ تازه را می‌گیرد.
      return new Response('/* نسخهٔ کامل app.js دریافت نشد */', {
        status: 503,
        headers: { 'content-type': 'text/javascript; charset=utf-8' },
      });
    }

    // no-store تا پاسخ ۳۰۴ میان‌راهی هیچ‌وقت به‌جای صفحه به مرورگر برنگردد
    const network = fetch(request, { cache: 'no-store' })
      .then((res) => {
        putIfComplete(cache, key, res);
        return res;
      })
      .catch(() => null);
    background = network;

    const res = await network;
    if (res) return res;
    if (isNavigation) {
      const shell = await cache.match('/');
      if (shell) return shell;
    }
    return new Response('آفلاین هستید و این بخش هنوز ذخیره نشده است.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  })();

  event.respondWith(result);
  event.waitUntil(result.then(() => background).catch(() => {}));
});
