import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../fixtures';
import { APP_SHELL, LEGACY_APP_SHELL } from '../../api/_shared';

// How the app's own HTML is named and routed. On Vercel a file called index.html is what the domain root `/` is answered with, ahead
// of any rewrite, so the links page (which the root is) never reached its function: WhatsApp and Facebook were sent the shell's own
// (store home) title, description and canonical instead of the links page's. The production build now renames it to app.html.
// Nothing here needs a browser or a network.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
type Rule = { source: string; destination?: string; headers?: { key: string; value: string }[]; has?: unknown; missing?: unknown };
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')) as { trailingSlash?: boolean; rewrites: Rule[]; redirects: Rule[]; headers: Rule[] };

test('vercel.json: كل مسار مالوش صفحة بيروح لـ app.html، والجذر لدالة صفحة الروابط، والمتجر لدالة الرئيسية', () => {
  const rewrites = config.rewrites;
  // an address that is no page of the site is answered with a real 404 (the app still draws "page not found" in it)
  expect(rewrites[rewrites.length - 1]).toEqual({ source: '/(.*)', destination: '/api/page?kind=notfound' });
  expect(rewrites.find((r) => r.source === '/')?.destination).toBe('/api/page?kind=links');
  expect(rewrites.find((r) => r.source === '/store')?.destination).toBe('/api/page?kind=home');
  // the function's own rules come before the catch-all
  expect(rewrites.findIndex((r) => r.source === '/')).toBeLessThan(rewrites.length - 1);
  // nothing sends anyone to the old name
  expect(JSON.stringify(config)).not.toContain('index.html');
  expect(APP_SHELL).toBe('/app.html');
  expect(LEGACY_APP_SHELL).toBe('/index.html');
});

/** vercel.json's `source` as a pattern: `:name` is one path segment, the rest is already a regular expression. */
const matches = (source: string, pathname: string) => new RegExp(`^${source.replace(/:[A-Za-z]+\*/g, '.*').replace(/:[A-Za-z]+/g, '[^/]+')}/?$`).test(pathname);
/** What the first matching rewrite sends an address to (rewrites are tried in order). */
const routeOf = (pathname: string) => config.rewrites.find((r) => matches(r.source, pathname))?.destination;

test('vercel.json: كل صفحة معرّفة في App.tsx ليها مسار يوصّلها، فمفيش صفحة حقيقية تتحوّل لـ404', () => {
  const app = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  const routes = [...app.matchAll(/<Route\s+(?:index|path="([^"]*)")/g)].map((m) => m[1]).filter((p) => p !== '*');
  expect(routes.length).toBeGreaterThan(15); // the parse found the routes
  for (const route of routes) {
    // `/` is the links page; the store's own routes live under /store
    const pathname = route === undefined || route === '/' ? '/store' : route === '/links' ? '/links' : `/store/${route.replace(/:[A-Za-z]+/g, 'sample')}`;
    // `/links` is the old address of the root: a redirect, answered before any rewrite
    if (pathname === '/links') { expect(config.redirects.some((r) => r.source === '/links')).toBe(true); continue; }
    const destination = routeOf(pathname);
    expect(destination, pathname).toBeTruthy();
    expect(destination, `${pathname} must not be answered with 404`).not.toContain('notfound');
  }
});

test('vercel.json: العناوين اللي مش صفحات (رابط عشوائي، مسار مجهول تحت /store) بتتجاوب 404 حقيقي', () => {
  for (const pathname of ['/7s5sc', '/%D8%B4%D9%87%D8%B1', '/شهر', '/store/nonsense', '/store/books/extra', '/store/book', '/store/account/other', '/index.html']) {
    expect(routeOf(pathname), pathname).toBe('/api/page?kind=notfound');
  }
  // …and the real ones are not caught by it
  expect(routeOf('/store/cart')).toBe(APP_SHELL);
  expect(routeOf('/store/account/orders/abc/edit')).toBe(APP_SHELL);
  expect(routeOf('/store/group/c8a67fe7-4f66-4b6e-9bb9-b11dd7389919')).toBe(APP_SHELL);
  expect(routeOf('/store/departments')).toBe('/api/page?kind=departments');
  expect(routeOf('/store/book/0b617ab5-2d5a-4915-82bb-0f911a2ca678')).toBe('/api/page?kind=book&id=:id');
  expect(routeOf('/sitemap.xml')).toBe('/api/sitemap');
});

test('vercel.json: صفحات الزائر الخاصة (سلة، دفع، حساب، مفضلة، عروض، مجموعة) معلّمة noindex من الـheader', () => {
  // (the rules that only apply on other hosts or with a query, such as the vercel.app one, are not about the site's own pages)
  const noindexed = (pathname: string) => config.headers.some((h) => !('has' in h) && !('missing' in h) && matches(h.source, pathname) && h.headers?.some((x) => x.key === 'X-Robots-Tag' && /noindex/.test(x.value)));
  for (const pathname of ['/store/cart', '/store/checkout', '/store/account', '/store/account/orders', '/store/account/orders/abc/edit', '/store/payment/result', '/store/wishlist', '/store/offers', '/store/group/abc', '/store/unsubscribe-cart']) {
    expect(noindexed(pathname), pathname).toBe(true);
  }
  // public pages are untouched
  for (const pathname of ['/store', '/store/books', '/store/categories', '/store/departments', '/store/contact', '/store/policies', '/store/book/abc']) {
    expect(noindexed(pathname), pathname).toBe(false);
  }
});

test('vercel.json: ملف app.html نفسه مش صفحة تظهر في نتايج البحث', () => {
  const rule = config.headers.find((h) => h.source === '/app.html');
  expect(rule?.headers?.some((h) => h.key === 'X-Robots-Tag' && /noindex/.test(h.value))).toBe(true);
});

test('vercel.json: العنوان اللي في آخره شرطة (/store/) بيتحوّل لنفسه من غير الشرطة بدل ما يقع في 404', () => {
  // The rewrites above are exact: without this, Vercel matches `/store/` against none of them and answers it with the 404 rule.
  // (`routeOf` below tolerates a closing slash, so it cannot catch this by itself.)
  expect(config.trailingSlash).toBe(false);
  // a redirect that sends to an address ending in a slash would now go round in circles
  for (const rule of config.redirects) {
    if (rule.destination !== '/') expect(rule.destination, rule.source).not.toMatch(/\/($|\?)/);
  }
});

/** A production-style build (VERCEL set) or a plain one, into a folder of its own. */
function build(vercel: boolean): string {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-build-'));
  const env = { ...process.env } as Record<string, string | undefined>;
  delete env.VERCEL;
  if (vercel) env.VERCEL = '1';
  execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], { cwd: ROOT, env: env as NodeJS.ProcessEnv, stdio: 'pipe' });
  return out;
}

test('البناء على Vercel: app.html مكان index.html، وcaptcha.html والصور زي ما هم؛ وأي بناء تاني بيسيب index.html', () => {
  test.setTimeout(120_000);
  const production = build(true);
  try {
    expect(fs.existsSync(path.join(production, 'index.html'))).toBe(false); // so `/` is not answered by a file
    const shell = fs.readFileSync(path.join(production, 'app.html'), 'utf8');
    expect(shell).toContain('id="root"');
    expect(shell).toMatch(/<script type="module"[^>]*src="\/assets\/main-/);
    expect(fs.existsSync(path.join(production, 'captcha.html'))).toBe(true); // the app's security check page is untouched
    expect(fs.existsSync(path.join(production, 'favicon.ico'))).toBe(true);
    expect(fs.existsSync(path.join(production, 'branding', 'logo-mark.svg'))).toBe(true);
  } finally {
    fs.rmSync(production, { recursive: true, force: true });
  }

  const plain = build(false);
  try {
    expect(fs.existsSync(path.join(plain, 'index.html'))).toBe(true);
    expect(fs.existsSync(path.join(plain, 'app.html'))).toBe(false);
  } finally {
    fs.rmSync(plain, { recursive: true, force: true });
  }
});
