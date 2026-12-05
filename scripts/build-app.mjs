// ساخت فایل کلاینت: src/app.js (خوانا) → public/app.js (مینی‌شده)
// اجرا: npm run build:app
import { build } from 'esbuild';
import { statSync } from 'node:fs';

const BANNER =
  '/* جیم‌ست — این فایل خودکار از src/app.js ساخته می‌شود؛ برای تغییر، src/app.js را ویرایش و npm run build:app را اجرا کنید. */';

await build({
  entryPoints: ['src/app.js'],
  outfile: 'public/app.js',
  minify: true,
  target: 'es2020',
  charset: 'utf8',
  legalComments: 'none',
  banner: { js: BANNER },
  // نشانهٔ پایان فایل: سرویس‌ورکر با آن مطمئن می‌شود app.js کامل دانلود شده
  // و نسخهٔ نصفه‌کاره (شبکهٔ ضعیف) را کش نکند.
  footer: { js: '\n/*gymset-end*/\n' },
  logLevel: 'warning',
});

console.log(`public/app.js ساخته شد: ${statSync('public/app.js').size.toLocaleString('en-US')} بایت (مینی‌شده)`);
