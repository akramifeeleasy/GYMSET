// سرور محلی (Bun + SQLite) — همان منطق src/api.js که روی Cloudflare Workers/D1 اجرا می‌شود.
// اجرا:  bun server.js        (پورت پیش‌فرض 8787، قابل تغییر با PORT)
import { Database } from 'bun:sqlite';
import { join } from 'node:path';
import { createApp } from './src/api.js';

const ROOT = import.meta.dir;
const PORT = Number(process.env.PORT || 8787);
const DB_FILE = process.env.DB_FILE || join(ROOT, 'gymset.sqlite');

const sqlite = new Database(DB_FILE, { create: true });
sqlite.exec('PRAGMA journal_mode = WAL;');
sqlite.exec('PRAGMA foreign_keys = ON;');

function makeStatement(sql) {
  // آماده‌سازی تنبل (lazy): مثل D1، ساخت statement تا لحظهٔ اجرا اعتبارسنجی نمی‌شود.
  // این‌طور batch ساخت جدول‌ها روی دیتابیس خالی هم کار می‌کند.
  let prepared = null;
  const stmt = () => (prepared ||= sqlite.prepare(sql));
  const withArgs = (args) => {
    const run = () => {
      const r = stmt().run(...args);
      return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } };
    };
    return {
      _exec: run,
      first: async () => {
        const row = stmt().get(...args);
        return row ?? null;
      },
      all: async () => ({ results: stmt().all(...args) }),
      run: async () => run(),
    };
  };
  const base = withArgs([]);
  base.bind = (...args) => withArgs(args);
  return base;
}

const db = {
  prepare: (sql) => makeStatement(sql),
  batch: async (statements) => {
    const tx = sqlite.transaction(() => statements.map((s) => s._exec()));
    return tx();
  },
};

const handle = createApp(async () => db, () => process.env);

const server = Bun.serve({
  port: PORT,
  hostname: '0.0.0.0',
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handle(request);

    let path = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    if (path.includes('..')) return new Response('Not found', { status: 404 });

    const file = Bun.file(join(ROOT, 'public', path));
    if (await file.exists()) {
      const type =
        path.endsWith('.webmanifest') ? 'application/manifest+json; charset=utf-8' :
        path.endsWith('.png') ? 'image/png' :
        path.endsWith('.js') ? 'text/javascript; charset=utf-8' : undefined;
      return new Response(file, {
        headers: type ? { 'cache-control': 'no-cache', 'content-type': type } : { 'cache-control': 'no-cache' },
      });
    }
    return new Response(Bun.file(join(ROOT, 'public', 'index.html')), {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  },
});

console.log(`جیم‌ست روی http://localhost:${server.port} بالا آمد (دیتابیس: ${DB_FILE})`);
