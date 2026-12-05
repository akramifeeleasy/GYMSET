// سرویس‌ورکر جیم‌ست — «کش اول» برای پوستهٔ اپ: صفحه آنی باز می‌شود و
// نسخهٔ تازه در پس‌زمینه گرفته و برای باز شدن بعدی جایگزین می‌شود.
// درخواست‌های /api همیشه از شبکه می‌روند و کش نمی‌شوند.
const VERSION = 'gymset-v1.17';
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

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // کش قبلی با همین نام پاک می‌شود تا هیچ نسخهٔ نصفه‌کاره‌ای باقی نماند.
      await caches.delete(VERSION);
      const cache = await caches.open(VERSION);
      // هر فایل جدا و با محدودیت زمانی گرفته می‌شود تا یک درخواستِ گیرکرده
      // نصب سرویس‌ورکر را برای همیشه معلق نگه ندارد.
      await Promise.all(
        SHELL.map(async (url) => {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 8000);
          try {
            const res = await fetch(url, { signal: ctrl.signal, cache: 'reload' });
            await putIfComplete(cache, url, res);
          } catch {
            // فایل در دسترس نبود؛ از شبکه در اولین استفاده گرفته می‌شود.
          } finally {
            clearTimeout(timer);
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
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

  let background = null;
  const result = (async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(key);

    // no-store تا پاسخ ۳۰۴ میان‌راهی هیچ‌وقت به‌جای صفحه به مرورگر برنگردد
    const network = fetch(request, { cache: 'no-store' })
      .then((res) => {
        putIfComplete(cache, key, res);
        return res;
      })
      .catch(() => null);
    background = network;

    if (cached) return cached;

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
