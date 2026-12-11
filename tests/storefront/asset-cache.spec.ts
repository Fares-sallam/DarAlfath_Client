import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../fixtures';

// The build's files under /assets carry a hash of their content in the name, so one never changes: the browser may keep it for a year
// without asking again. Their names are what makes that safe; these tests keep the two facts together.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
type Rule = { source: string; headers: { key: string; value: string }[] };
const rules = (JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')) as { headers: Rule[] }).headers;

test('الملفات المبنية تحت /assets بتتحفظ سنة بدون سؤال (immutable)', () => {
  const rule = rules.find((r) => r.source === '/assets/(.*)');
  expect(rule, 'a header rule for /assets/(.*)').toBeDefined();
  const cache = rule!.headers.find((h) => h.key.toLowerCase() === 'cache-control')?.value ?? '';
  expect(cache).toContain('immutable');
  expect(cache).toMatch(/max-age=31536000/);
  expect(cache).toContain('public');
});

test('الحماية: القاعدة دي مخصوصة لـ/assets بس — مفيش حاجة ممكن تتغير باسمها مغطاة بيها', () => {
  // no other rule gives anything a year-long cache (the HTML, the fonts and the favicon keep their names across releases)
  for (const rule of rules.filter((r) => r.source !== '/assets/(.*)')) {
    for (const header of rule.headers) {
      if (header.key.toLowerCase() === 'cache-control') expect(header.value, rule.source).not.toContain('immutable');
    }
  }
  // the app's HTML is never under /assets
  expect('/store'.startsWith('/assets/')).toBe(false);
  expect('/app.html'.startsWith('/assets/')).toBe(false);
});

test('اسم كل ملف مبني فيه hash: مفيش مجلد public/assets بملفات ثابتة الاسم، ولا إعداد بناء بيشيل الـhash', () => {
  expect(fs.existsSync(path.join(ROOT, 'public', 'assets')), 'public/assets would be copied unhashed into /assets').toBe(false);
  const config = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  expect(config).not.toMatch(/assetFileNames|entryFileNames|chunkFileNames/); // a custom naming scheme could drop the hash
  expect(config).not.toMatch(/assetsDir\s*:\s*['"](?!assets['"])/);
});
