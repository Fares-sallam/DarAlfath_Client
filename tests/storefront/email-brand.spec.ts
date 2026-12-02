import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The pictures and fonts the abandoned-cart email reads from the website (see supabase/functions/_shared/cartReminderEmail.ts).
// Pure checks on the files: the email can only show PNG (Gmail and Outlook ignore SVG), and the dashboard's sandboxed preview can only
// read the fonts if they are served with a cross-origin header.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const png = (p: string) => {
  const b = fs.readFileSync(path.join(root, p));
  return { signature: b.subarray(0, 8).toString('hex'), width: b.readUInt32BE(16), height: b.readUInt32BE(20), colourType: b[25], bytes: b.length };
};
const PNG_SIGNATURE = '89504e470d0a1a0a';

test('النسخة الفاتحة: الشعار والزخرفة PNG شفاف بالمقاسات المظبوطة، وخفيف', () => {
  // transparent on purpose: a white tile showed as a bright patch when Gmail turned the card dark (the lockup carries a thin white outline instead)
  const logo = png('public/branding/email-logo.png');
  expect(logo.signature).toBe(PNG_SIGNATURE);
  expect(logo.width).toBe(1080);
  expect(logo.height).toBe(334);                     // the 960 px lockup (3213.6 × 850.26) centred, shown 270 wide
  expect(logo.colourType).toBe(6);                   // RGBA
  expect(logo.bytes).toBeLessThan(120_000);
  const frieze = png('public/patterns/email-frieze.png');
  expect(frieze.signature).toBe(PNG_SIGNATURE);
  expect(frieze.width).toBe(1200);
  expect(frieze.height).toBe(60);
  expect(frieze.colourType).toBe(6);
  expect(frieze.bytes).toBeLessThan(120_000);
});

test('النسخة الداكنة: الهيدر والشريط الكحليين PNG معتم بالمقاسات المظبوطة، وخفيف', () => {
  const header = png('public/branding/email-header.png');
  expect(header.signature).toBe(PNG_SIGNATURE);
  expect(header.width).toBe(1200);
  expect(header.height).toBe(340);                   // shown 600 wide: 170 high
  expect(header.colourType).toBe(2);                 // RGB, no transparency: a picture on its own navy
  expect(header.bytes).toBeLessThan(120_000);
  const band = png('public/patterns/email-band.png');
  expect(band.signature).toBe(PNG_SIGNATURE);
  expect(band.width).toBe(1200);
  expect(band.height).toBe(60);
  expect(band.colourType).toBe(2);
  expect(band.bytes).toBeLessThan(120_000);
});

test('خطوط الهوية اللي الإيميل بيحمّلها موجودة، وبتتقدّم بهيدر يسمح لصفحة تانية تقراها (معاينة اللوحة)', () => {
  for (const f of ['din-next-arabic-700', 'din-next-arabic-400', 'bahij-400', 'bahij-700']) {
    expect(fs.existsSync(path.join(root, `public/fonts/${f}.woff2`)), f).toBe(true);
  }
  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const rule = config.headers.find((h) => h.source === '/fonts/(.*)');
  expect(rule?.headers).toContainEqual({ key: 'Access-Control-Allow-Origin', value: '*' });
});
