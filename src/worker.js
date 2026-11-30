import { createApp, initDb } from './api.js';

// هر اجرای تازهٔ Worker (ایزولهٔ جدید) یک‌بار schema/migration را اجرا می‌کند؛
// بعد از آن هر درخواست /api فقط کوئری‌های کاری خودش را می‌زند و زیر سقف کوئری D1 می‌ماند.
let boot = null;

function ensureBoot(env) {
  if (!boot) {
    boot = initDb(env.DB).catch((err) => {
      boot = null;
      throw err;
    });
  }
  return boot;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      await ensureBoot(env);
      return createApp(async () => env.DB, () => env)(request);
    }
    return env.ASSETS.fetch(request);
  },
};
