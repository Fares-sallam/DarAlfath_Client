// The real submit-experience-survey function (index.ts, untouched), started as a process and hit with ordinary and hostile
// requests. Its database is a small stand-in server that speaks the REST API the function uses and refuses what Postgres
// would refuse (a lone half of an emoji or a NUL in json, a response bigger than the table's limit).
//   deno test --no-check -A supabase/functions/submit-experience-survey/index.test.ts
import { assert, assertEquals, assertMatch, assertNotMatch } from 'jsr:@std/assert@1';

const Q_NAME = '11111111-1111-4111-8111-111111111111';
const Q_BRANCH = '22222222-2222-4222-8222-222222222222';
const Q_STARS = '33333333-3333-4333-8333-333333333333';
const Q_ISSUES = '44444444-4444-4444-8444-444444444444';
const Q_TEXT = '55555555-5555-4555-8555-555555555555';

const question = (id: string, kind: string, patch: Record<string, unknown> = {}) => ({
  id, sort_order: 0, kind, label: 'سؤال', help: '', is_required: false, is_active: true, options: [], is_name: false, ...patch,
});
const QUESTIONS = [
  question(Q_NAME, 'short_text', { sort_order: 0, label: 'اسمك', is_name: true }),
  question(Q_BRANCH, 'single', { sort_order: 1, label: 'أي فرع زرت لنا؟', is_required: true, options: ['الفرع الرئيسي', 'فرع المعادي'] }),
  question(Q_STARS, 'rating', { sort_order: 2, label: 'كم تقييمك للاستقبال؟', is_required: true }),
  question(Q_ISSUES, 'multi', { sort_order: 3, label: 'ما هي المشكلة؟', options: ['التأخير', 'نقص الكتب', 'أخرى'] }),
  question(Q_TEXT, 'long_text', { sort_order: 4, label: 'اقتراحاتك' }),
];

interface Backend {
  enabled: boolean;
  settingsRow: boolean;
  questions: Record<string, unknown>[];
  failSettings: boolean;
  failQuestions: boolean;
  failInsert: boolean;
  failRateLimit: boolean;
  limitedBuckets: Set<string>;
  inserted: { answers: Record<string, unknown>[] }[];
  rpcCalls: { checks: { bucket: string; max: number; window: number }[] }[];
  rejected: string[];
}
const fresh = (): Backend => ({
  enabled: true, settingsRow: true, questions: QUESTIONS.map((q) => ({ ...q })),
  failSettings: false, failQuestions: false, failInsert: false, failRateLimit: false,
  limitedBuckets: new Set(), inserted: [], rpcCalls: [], rejected: [],
});
let backend = fresh();

// What Postgres would say about a jsonb value: no lone surrogate, no NUL, and the table's size limit.
function postgresRefuses(rows: { answers: unknown }): string | null {
  const text = JSON.stringify(rows.answers);
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text.replace(/\\u([dD][89a-fA-F][0-9a-fA-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16))))) return 'unsupported Unicode escape sequence';
  if (/(?:^|[^\\])(?:\\\\)*\\u0000/.test(text)) return 'unsupported Unicode escape sequence \\u0000';
  if (new TextEncoder().encode(text).length > 300_000) return 'violates check constraint "experience_survey_responses_answers_check"';
  if (!Array.isArray(rows.answers) || rows.answers.length > 40) return 'violates check constraint';
  return null;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

function startBackend(): { url: string; server: Deno.HttpServer } {
  const server = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen: () => {} }, async (req) => {
    const url = new URL(req.url);
    const wantsObject = (req.headers.get('accept') ?? '').includes('vnd.pgrst.object');
    if (req.method === 'GET' && url.pathname === '/rest/v1/experience_survey') {
      if (backend.failSettings) return json({ message: 'connection to server lost: secret db detail', code: 'XX000' }, 500);
      const rows = backend.settingsRow ? [{ is_enabled: backend.enabled }] : [];
      if (wantsObject) return rows.length ? json(rows[0]) : json({ code: 'PGRST116', message: 'no rows' }, 406);
      return json(rows);
    }
    if (req.method === 'GET' && url.pathname === '/rest/v1/experience_survey_questions') {
      if (backend.failQuestions) return json({ message: 'secret db detail', code: 'XX000' }, 500);
      const onlyActive = url.searchParams.get('is_active') === 'eq.true';
      const rows = backend.questions.filter((q) => !onlyActive || q.is_active === true).sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
      return json(rows);
    }
    if (req.method === 'POST' && url.pathname === '/rest/v1/rpc/rate_limit_hits') {
      const body = await req.json();
      backend.rpcCalls.push({ checks: body.p_checks });
      if (backend.failRateLimit) return json({ message: 'rpc exploded', code: 'XX000' }, 500);
      const hit = body.p_checks.find((c: { bucket: string }) => backend.limitedBuckets.has(c.bucket));
      return json(hit ? hit.bucket : null);
    }
    if (req.method === 'POST' && url.pathname === '/rest/v1/experience_survey_responses') {
      const body = await req.json();
      if (backend.failInsert) return json({ message: 'duplicate key value: secret db detail', code: '23505' }, 409);
      const refusal = postgresRefuses(body);
      if (refusal) { backend.rejected.push(refusal); return json({ message: refusal, code: '22P05' }, 400); }
      backend.inserted.push(body);
      return new Response(null, { status: 201 });
    }
    return json({ message: `mock has no route for ${req.method} ${url.pathname}` }, 404);
  });
  return { url: `http://127.0.0.1:${server.addr.port}`, server };
}

// ── start both ───────────────────────────────────────────────────────────────────────────────
const mock = startBackend();
const free = Deno.listen({ port: 0, hostname: '127.0.0.1' });
const fnPort = (free.addr as Deno.NetAddr).port;
free.close();
const here = new URL('./index.ts', import.meta.url).pathname;
const child = new Deno.Command(Deno.execPath(), {
  args: ['run', '-A', '--no-check', here],
  env: { SUPABASE_URL: mock.url, SUPABASE_SERVICE_ROLE_KEY: 'test-service-key', DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${fnPort}` },
  stdout: 'piped', stderr: 'piped',
}).spawn();
const logs: string[] = [];
(async () => { for await (const chunk of child.stderr.pipeThrough(new TextDecoderStream())) logs.push(chunk); })();
(async () => { for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) logs.push(chunk); })();
const base = `http://127.0.0.1:${fnPort}`;
for (let i = 0; i < 100; i += 1) {
  try { const r = await fetch(base, { method: 'OPTIONS' }); await r.body?.cancel(); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
}

let counter = 0;
const nextIp = () => `203.0.113.${(counter += 1) % 250}.${Math.floor(counter / 250)}`.replace(/\.(\d+)\.(\d+)$/, (_m, a, b) => `.${(Number(a) + Number(b)) % 250}`) + `-${counter}`;
const post = (body: unknown, opts: { ip?: string; raw?: string; headers?: Record<string, string> } = {}) =>
  fetch(base, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': opts.ip ?? nextIp(), ...opts.headers },
    body: opts.raw ?? JSON.stringify(body),
  });
const good = (extra: Record<string, unknown>[] = []) => ({
  answers: [{ q: Q_BRANCH, value: 'فرع المعادي' }, { q: Q_STARS, value: 4 }, ...extra],
});
async function read(res: Response) { const text = await res.text(); try { return JSON.parse(text); } catch { return text; } }
const reset = () => { backend = fresh(); };

Deno.test({ name: 'the function process starts and answers', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const r = await fetch(base, { method: 'OPTIONS' });
  assertEquals(r.status, 200);
  assertEquals(r.headers.get('access-control-allow-origin'), '*');
  assertMatch(r.headers.get('access-control-allow-methods') ?? '', /POST/);
  await r.body?.cancel();
} });

Deno.test({ name: 'only POST is accepted', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
    const r = await fetch(base, { method, headers: { 'cf-connecting-ip': nextIp() } });
    assertEquals(r.status, 405, method);
    await r.body?.cancel();
  }
  assertEquals(backend.inserted.length, 0);
} });

Deno.test({ name: 'a good answer is stored once, with the wording of each question, and nothing about who sent it', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  const r = await post({ answers: [
    { q: Q_TEXT, value: 'فقرة\n\nتانية' }, { q: Q_NAME, value: '  منى  ' }, { q: Q_BRANCH, value: 'فرع المعادي' },
    { q: Q_STARS, value: 4 }, { q: Q_ISSUES, value: ['أخرى', 'التأخير'] },
  ], website: '' });
  assertEquals(r.status, 200);
  assertEquals(await read(r), { ok: true });
  assertEquals(backend.inserted.length, 1);
  const row = backend.inserted[0];
  assertEquals(Object.keys(row), ['answers']); // no address, no account, no headers
  assertEquals(row.answers.map((a) => a.q), [Q_NAME, Q_BRANCH, Q_STARS, Q_ISSUES, Q_TEXT]);
  assertEquals(row.answers[0], { q: Q_NAME, kind: 'short_text', label: 'اسمك', value: 'منى', is_name: true });
  assertEquals(row.answers[3].value, ['التأخير', 'أخرى']);
  assertEquals(row.answers[4].value, 'فقرة\n\nتانية');
} });

Deno.test({ name: 'the hidden field: a filled one is answered as if it worked and stores nothing', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  for (const website of ['http://spam.example', 'x', ' y ']) {
    const r = await post({ ...good(), website });
    assertEquals(r.status, 200);
    assertEquals(await read(r), { ok: true });
  }
  assertEquals(backend.inserted.length, 0);
  // a blank one (what a browser sends) is a normal answer; a non-string cannot be the honeypot
  for (const website of ['', '   ', 0, null, false]) { const r = await post({ ...good(), website }); assertEquals(r.status, 200); await r.body?.cancel(); }
  assertEquals(backend.inserted.length, 5);
} });

Deno.test({ name: 'a survey that is off, missing or without questions is closed (403) and nothing is stored', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset(); backend.enabled = false;
  let r = await post(good()); assertEquals(r.status, 403); assertEquals((await read(r)).error, 'الاستبيان مقفول دلوقتي.');
  reset(); backend.settingsRow = false;
  r = await post(good()); assertEquals(r.status, 403); await r.body?.cancel();
  reset(); backend.questions = backend.questions.map((q) => ({ ...q, is_active: false }));
  r = await post(good()); assertEquals(r.status, 403); await r.body?.cancel();
  reset(); backend.questions = [];
  r = await post(good()); assertEquals(r.status, 403); await r.body?.cancel();
  assertEquals(backend.inserted.length, 0);
} });

Deno.test({ name: 'a missing required question, an empty answer or an invented option is refused (400) and nothing is stored', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  let r = await post({ answers: [{ q: Q_STARS, value: 4 }] });
  assertEquals(r.status, 400); assertEquals((await read(r)).error, 'السؤال «أي فرع زرت لنا؟» مطلوب.');
  r = await post({ answers: [] }); assertEquals(r.status, 400); await r.body?.cancel();
  r = await post({ answers: [{ q: Q_BRANCH, value: 'فرع مش موجود' }, { q: Q_STARS, value: 4 }] }); assertEquals(r.status, 400); await r.body?.cancel();
  r = await post({ answers: [{ q: Q_BRANCH, value: 'فرع المعادي' }, { q: Q_STARS, value: 9 }] }); assertEquals(r.status, 400); await r.body?.cancel();
  r = await post({ answers: [{ q: Q_BRANCH, value: 'فرع المعادي' }, { q: Q_STARS, value: '​' }] }); assertEquals(r.status, 400); await r.body?.cancel();
  assertEquals(backend.inserted.length, 0);
} });

Deno.test({ name: 'a question switched off after the window opened is ignored, one that became required is asked for', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset(); backend.questions = backend.questions.map((q) => (q.id === Q_NAME ? { ...q, is_active: false } : q));
  let r = await post(good([{ q: Q_NAME, value: 'منى' }]));
  assertEquals(r.status, 200); await r.body?.cancel();
  assertEquals(backend.inserted[0].answers.some((a) => a.q === Q_NAME), false);
  reset(); backend.questions = backend.questions.map((q) => (q.id === Q_TEXT ? { ...q, is_required: true } : q));
  r = await post(good()); assertEquals(r.status, 400); assertMatch((await read(r)).error, /اقتراحاتك/);
} });

Deno.test({ name: 'malformed bodies are 400, a big one 413, and never a crash', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  for (const raw of ['', '{', 'null', '[]', '5', '"x"', 'true', '{"answers":null}', '{"answers":"x"}', '{"answers":{}}', '{"answers":[null]}', '{"answers":[[]]}', '{"answers":[1,2]}']) {
    const r = await post(null, { raw });
    assertEquals(r.status, 400, raw);
    const body = await read(r);
    assert(typeof body.error === 'string' && body.error.length > 0, raw);
  }
  const big = await post(null, { raw: JSON.stringify({ answers: [{ q: Q_TEXT, value: 'x'.repeat(61_000) }] }) });
  assertEquals(big.status, 413); await big.body?.cancel();
  assertEquals(backend.inserted.length, 0);
  const many = await post({ answers: Array.from({ length: 41 }, () => ({ q: Q_NAME, value: 'a' })) });
  assertEquals(many.status, 400); await many.body?.cancel();
} });

Deno.test({ name: 'hostile values: no crash (never 500), and whatever is stored is something Postgres accepts', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  const hostile: unknown[] = [
    { toString: 'x' }, { valueOf: 1, toString: 2 }, [{ toString: 'x' }], { __proto__: { polluted: 1 } }, JSON.parse('{"__proto__":{"polluted":1}}'),
    '\uD83D', '\uDE00', 'ab\uD83D', 'x'.repeat(119) + '😀😀', '😀'.repeat(900), 'a\u0000b', '\u0000', '‮evil', '​', '𝒜'.repeat(1200),
    '<script>alert(1)</script>', "'; delete from experience_survey_responses; --", 12345, true, null, [[[[[]]]]],
  ];
  const slots = [Q_NAME, Q_TEXT, Q_STARS, Q_BRANCH, Q_ISSUES];
  for (const value of hostile) for (const q of slots) {
    const body = JSON.stringify({ answers: [{ q: Q_BRANCH, value: 'فرع المعادي' }, { q: Q_STARS, value: 4 }, { q, value }] });
    const r = await post(null, { raw: body });
    assert(r.status === 200 || r.status === 400, `${r.status} for ${body.slice(0, 120)}`);
    await r.body?.cancel();
  }
  assertEquals(backend.rejected, []); // the database refused nothing: the function had already cleaned it
  assert(backend.inserted.length > 50);
  // deep nesting: refused or cleaned, never a crash
  const deep = '['.repeat(4000) + ']'.repeat(4000);
  const r = await post(null, { raw: `{"answers":[{"q":"${Q_BRANCH}","value":"فرع المعادي"},{"q":"${Q_STARS}","value":4},{"q":"${Q_TEXT}","value":${deep}}]}` });
  assert(r.status === 200 || r.status === 400, String(r.status)); await r.body?.cancel();
  const polluted = {} as Record<string, unknown>; assertEquals(polluted.polluted, undefined);
} });

Deno.test({ name: 'the biggest honest answer (every long text full of emoji) is stored, not refused by the table', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  backend.questions = Array.from({ length: 40 }, (_, i) => question(`aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`, 'long_text', { sort_order: i, label: '😀'.repeat(100), is_required: true }));
  const answers = backend.questions.map((q) => ({ q: q.id, value: '😀'.repeat(500) }));
  const r = await post({ answers });
  assertEquals(r.status, 200, JSON.stringify(await read(r)));
  assertEquals(backend.inserted.length, 1);
  assertEquals(backend.rejected, []);
} });

Deno.test({ name: 'when the database fails the customer gets a plain Arabic 500 and not one word of the database\'s own message', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  for (const knob of ['failSettings', 'failQuestions', 'failInsert'] as const) {
    reset(); backend[knob] = true;
    const r = await post(good());
    assertEquals(r.status, 500, knob);
    const text = await r.text();
    assertNotMatch(text, /secret|XX000|23505|duplicate|connection/i, knob);
    assertEquals(JSON.parse(text).error, 'تعذّر حفظ رأيك. حاول مرة أخرى بعد قليل.');
    assertEquals(backend.inserted.length, 0);
  }
} });

Deno.test({ name: 'the durable limit: asked with the address and the two windows; over it is 429; if the counter itself breaks the survey keeps working', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  const ip = '198.51.100.7';
  let r = await post(good(), { ip }); assertEquals(r.status, 200); await r.body?.cancel();
  assertEquals(backend.rpcCalls.at(-1)?.checks, [
    { bucket: `survey:ip:${ip}:10m`, max: 6, window: 600 },
    { bucket: `survey:ip:${ip}:1d`, max: 25, window: 86400 },
  ]);
  backend.limitedBuckets.add(`survey:ip:${ip}:1d`);
  r = await post(good(), { ip }); assertEquals(r.status, 429); assertMatch((await read(r)).error, /ردود كتير/);
  assertEquals(backend.inserted.length, 1);
  // another address is not affected
  r = await post(good(), { ip: '198.51.100.8' }); assertEquals(r.status, 200); await r.body?.cancel();
  // the counter breaks: fail open
  reset(); backend.failRateLimit = true;
  r = await post(good()); assertEquals(r.status, 200); await r.body?.cancel();
  assertEquals(backend.inserted.length, 1);
} });

Deno.test({ name: 'the in-memory limit: the seventh from one address in ten minutes is 429 whatever else the request says; another address is free', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  const ip = '192.0.2.99';
  const statuses: number[] = [];
  for (let i = 0; i < 9; i += 1) {
    // a changing x-forwarded-for does not buy a new bucket: the connecting address wins
    const r = await post(good(), { ip, headers: { 'x-forwarded-for': `10.0.0.${i}`, 'x-real-ip': `10.1.0.${i}` } });
    statuses.push(r.status); await r.body?.cancel();
  }
  assertEquals(statuses, [200, 200, 200, 200, 200, 200, 429, 429, 429]);
  assertEquals(backend.inserted.length, 6);
  const other = await post(good(), { ip: '192.0.2.100' }); assertEquals(other.status, 200); await other.body?.cancel();
} });

Deno.test({ name: 'twenty customers at once each get their own answers stored (no mixing)', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  const names = Array.from({ length: 20 }, (_, i) => `عميل ${i}`);
  const results = await Promise.all(names.map((name) => post(good([{ q: Q_NAME, value: name }]))));
  for (const r of results) { assertEquals(r.status, 200); await r.body?.cancel(); }
  assertEquals(backend.inserted.length, 20);
  const stored = backend.inserted.map((row) => row.answers.find((a) => a.q === Q_NAME)?.value).sort();
  assertEquals(stored, [...names].sort());
} });

Deno.test({ name: 'every reply is JSON with the CORS header, and the process wrote nothing alarming', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  reset();
  for (const body of [good(), { answers: [] }, { website: 'x' }]) {
    const r = await post(body);
    assertMatch(r.headers.get('content-type') ?? '', /application\/json/);
    assertEquals(r.headers.get('access-control-allow-origin'), '*');
    await r.body?.cancel();
  }
  const text = logs.join('');
  assertNotMatch(text, /Uncaught|panicked|unhandled|TypeError|RangeError/i);
} });

Deno.test({ name: 'shutdown', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  child.kill();
  await child.status;
  await mock.server.shutdown();
} });
