// Generated from the dashboard's src/lib/experienceSurvey.hard.test.ts: the same hard tests, run by Deno (the edge function's engine).
import { describe, it } from 'jsr:@std/testing@1/bdd';
import { expect } from 'jsr:@std/expect@1';
import {
  LIMITS, answersToPayload, cleanSubmission, cleanText, makeQuestion, missingRequired, questionToRow, readAnswer,
  resolveQuestion, resolveResponse, sortQuestions, summarizeResponses,
  type QuestionKind, type StoredAnswer, type SurveyQuestion, type SurveyResponse,
} from './experienceSurvey.ts';

/* The hard tests of the survey's rules: what a hostile or careless customer can send, what the database will
   and will not take, and what the dashboard reads back. Everything here must hold for the browser AND for the
   edge function (the two run the very same file). */

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const codePoints = (s: string) => [...s].length;
const utf8 = (s: string) => new TextEncoder().encode(s).length;

const Q = (kind: QuestionKind, patch: Partial<SurveyQuestion> = {}): SurveyQuestion => ({
  id: crypto.randomUUID(), sort_order: 0, kind, label: 'سؤال', help: '', is_required: false, is_active: true,
  options: kind === 'single' || kind === 'multi' ? ['أ', 'ب', 'ج'] : [], is_name: false, ...patch,
});

describe('a text answer is a string and nothing else', () => {
  const NOT_STRINGS: unknown[] = [{}, [], ['a'], [['a']], { a: 1 }, 12, 0, 1.5, true, false, null, undefined, new Date(0), { toString: () => 'sneaky' }];
  for (const kind of ['short_text', 'long_text'] as const) {
    it(`${kind}: ${NOT_STRINGS.length} non-string values are "not answered", never stored as text like [object Object]`, () => {
      for (const raw of NOT_STRINGS) expect(readAnswer(Q(kind), raw), `${kind} ${String(raw)}`).toBeNull();
    });
  }
  it('Arabic, digits, punctuation and marks survive untouched', () => {
    const t = 'السَّلامُ عليكم ١٢٣ - «ممتاز»! (٥/٥) ـــ ok';
    expect(readAnswer(Q('short_text'), t)).toBe(t);
  });
});

describe('what a text may hold: no control or invisible tricks, no broken emoji, no empty-looking answers', () => {
  it('control characters (including NUL, which the database refuses) become spaces', () => {
    expect(cleanText('a\u0000b', 50)).toBe('a b');
    expect(cleanText('a\u0007b\u001Bc\u007Fd', 50)).toBe('a b c d');
    expect(cleanText('a\u0085b\u0090c\u009Fd', 50)).toBe('a b c d'); // C1 controls too
  });
  it('line breaks stay in a long text only, and never more than one blank line', () => {
    expect(cleanText('a\r\nb\n\n\n\nc', 100, true)).toBe('a\nb\n\nc');
    expect(cleanText('a\nb', 100, false)).toBe('a b');
    expect(cleanText('a b c', 100, true)).toBe('a\nb\nc');
    expect(cleanText('a b', 100, false)).toBe('a b');
  });
  it('a lone half of an emoji is dropped (Postgres refuses it in a json value), a whole emoji stays', () => {
    expect(cleanText('ab\uD83D', 50)).toBe('ab');
    expect(cleanText('\uDE00ab', 50)).toBe('ab');
    expect(cleanText('a\uD83Db', 50)).toBe('ab');
    expect(cleanText('a😀b', 50)).toBe('a😀b');
    expect(LONE_SURROGATE.test(cleanText('x\uD83D😀\uDE00y', 50))).toBe(false);
  });
  it('the cut at the limit never splits an emoji, and the limit counts characters, not halves', () => {
    const cut = cleanText('a'.repeat(119) + '😀😀', 120);
    expect(codePoints(cut)).toBe(120);
    expect(cut.endsWith('😀')).toBe(true);
    expect(LONE_SURROGATE.test(cut)).toBe(false);
    const allEmoji = cleanText('😀'.repeat(500), LIMITS.shortText);
    expect(codePoints(allEmoji)).toBe(LIMITS.shortText);
    expect(LONE_SURROGATE.test(allEmoji)).toBe(false);
    // the very case that broke an insert: the limit falls between the two halves
    for (let pad = 0; pad < 4; pad += 1) {
      const t = cleanText('x'.repeat(pad) + '😀'.repeat(300), 121);
      expect(LONE_SURROGATE.test(t)).toBe(false);
    }
  });
  it('right-to-left overrides and isolates (they reorder the owner\'s screen) are removed; the marks Arabic needs stay', () => {
    expect(cleanText('‮evil‬', 50)).toBe('evil');
    expect(cleanText('a‪‫‭⁦⁧⁨⁩b', 50)).toBe('ab');
    expect(cleanText('ز‌د', 50)).toBe('ز‌د'); // zero-width non-joiner inside a word
    expect(cleanText('ل‍ا', 50)).toBe('ل‍ا');
    expect(cleanText('abc‏', 50)).toBe('abc‏'); // right-to-left mark
  });
  it('an answer made only of spaces and invisible characters is NOT an answer (so it cannot satisfy a required question)', () => {
    for (const t of ['', ' ', '\t', ' ', '​', '​​​', '‌', '﻿', '⁠', '­', ' ​ ‍ ', '‮', ' ']) {
      expect(readAnswer(Q('short_text'), t), JSON.stringify(t)).toBeNull();
      expect(readAnswer(Q('long_text'), t), JSON.stringify(t)).toBeNull();
    }
    const required = Q('short_text', { is_required: true, is_name: true });
    expect(Object.keys(missingRequired([required], { [required.id]: '​​' }))).toEqual([required.id]);
    expect(cleanSubmission([required], [{ q: required.id, value: '​' }]).ok).toBe(false);
  });
  it('cleaning twice is the same as cleaning once', () => {
    const samples = ['  a  \u0000 b  ', 'x\uD83D', '‮ab​', 'سلام\n\n\n\nعليكم', '😀'.repeat(200), ' \t\n ', 'ز‌د'];
    for (const s of samples) for (const lines of [false, true]) {
      const once = cleanText(s, 100, lines);
      expect(cleanText(once, 100, lines)).toBe(once);
    }
  });
});

describe('stars, one choice and many choices', () => {
  const stars = Q('rating');
  it('only the whole numbers 1 to 5 are a rating', () => {
    for (const ok of [1, 2, 3, 4, 5, '1', '5', ' 3 ']) expect(readAnswer(stars, ok), String(ok)).toBe(Number(ok));
    for (const bad of [0, 6, -1, 2.5, 4.9999, Number.NaN, Infinity, -Infinity, 1e21, '0', '6', '2.5', '3.0', '0x3', '1e0', '+3', '--3', '٣', '', ' ', 'five', true, false, null, undefined, [], [3], {}, { valueOf: () => 3 }]) {
      expect(readAnswer(stars, bad), String(bad)).toBeNull();
    }
  });
  it('a single choice is exactly one of the written options (trimmed), never a made-up one', () => {
    const q = Q('single', { options: ['الفرع الرئيسي', 'فرع المعادي', 'أخرى'] });
    expect(readAnswer(q, 'فرع المعادي')).toBe('فرع المعادي');
    expect(readAnswer(q, '  فرع المعادي  ')).toBe('فرع المعادي');
    for (const bad of ['فرع', 'فرع  المعادي', 'FRA', '', ' ', 'الفرع الرئيسي,فرع المعادي', ['فرع المعادي'], 1, null, {}, '__proto__', 'constructor']) expect(readAnswer(q, bad), String(bad)).toBeNull();
  });
  it('many choices: only written options, in the owner\'s order, each once; junk inside the list is ignored', () => {
    const q = Q('multi', { options: ['أ', 'ب', 'ج', 'د'] });
    expect(readAnswer(q, ['د', 'أ'])).toEqual(['أ', 'د']);
    expect(readAnswer(q, ['ب', 'ب', 'ب'])).toEqual(['ب']);
    expect(readAnswer(q, ['ب', 'zzz', 5, null, {}, ['ج']])).toEqual(['ب']);
    for (const bad of [[], ['zzz'], [1, 2], 'أ', 'أ,ب', null, undefined, {}, 7]) expect(readAnswer(q, bad), JSON.stringify(bad)).toBeNull();
    // a huge list of junk is not a problem
    expect(readAnswer(q, Array.from({ length: 20000 }, (_, i) => `x${i}`))).toBeNull();
  });
});

describe('a whole submission', () => {
  const name = Q('short_text', { id: '11111111-1111-4111-8111-111111111111', sort_order: 0, label: 'اسمك', is_name: true });
  const branch = Q('single', { id: '22222222-2222-4222-8222-222222222222', sort_order: 1, label: 'الفرع', is_required: true, options: ['أ', 'ب'] });
  const hidden = Q('long_text', { id: '33333333-3333-4333-8333-333333333333', sort_order: 2, label: 'مخفي', is_active: false, is_required: true });
  const questions = [branch, name, hidden]; // given out of order on purpose

  it('stores only the questions that are on, in the owner\'s order, with the wording they had, and never the hidden one', () => {
    const r = cleanSubmission(questions, [{ q: hidden.id, value: 'x' }, { q: branch.id, value: 'ب' }, { q: name.id, value: '  منى  ' }]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.answers.map((a) => a.q)).toEqual([name.id, branch.id]);
      expect(r.answers[0]).toEqual({ q: name.id, kind: 'short_text', label: 'اسمك', value: 'منى', is_name: true });
    }
  });
  it('refuses a missing required question by its name, nothing at all, and a hidden-only answer', () => {
    expect(cleanSubmission(questions, [{ q: name.id, value: 'منى' }])).toEqual({ ok: false, error: 'السؤال «الفرع» مطلوب.' });
    expect(cleanSubmission(questions, [])).toMatchObject({ ok: false });
    expect(cleanSubmission([name], [{ q: hidden.id, value: 'x' }])).toMatchObject({ ok: false, error: 'جاوب على سؤال واحد على الأقل.' });
  });
  it('a malformed body is refused, never thrown', () => {
    for (const raw of [null, undefined, 5, 'x', true, {}, { length: 2 }, [null], [1], ['x'], [[]], [undefined], new Array(41).fill({ q: name.id, value: 'a' })]) {
      expect(() => cleanSubmission(questions, raw), JSON.stringify(raw)).not.toThrow();
      expect(cleanSubmission(questions, raw), JSON.stringify(raw)).toMatchObject({ ok: false });
    }
  });
  it('the same question sent twice: the last one counts, and a made-up key (__proto__) does nothing', () => {
    const r = cleanSubmission(questions, [{ q: branch.id, value: 'أ' }, { q: branch.id, value: 'ب' }, { q: '__proto__', value: 'x' }, { q: 'constructor', value: 'x' }]);
    expect(r.ok && r.answers.map((a) => a.value)).toEqual(['ب']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('what the window sends is what the server keeps (the two agree on every kind)', () => {
    const all = [
      Q('single', { sort_order: 0, is_required: true }), Q('multi', { sort_order: 1 }), Q('rating', { sort_order: 2, is_required: true }),
      Q('short_text', { sort_order: 3 }), Q('long_text', { sort_order: 4 }),
    ];
    const answers = { [all[0].id]: 'ب', [all[1].id]: ['ج', 'أ'], [all[2].id]: 4, [all[3].id]: ' سطر ', [all[4].id]: 'فقرة\n\nتانية' };
    expect(missingRequired(all, answers)).toEqual({});
    const payload = answersToPayload(all, answers);
    const r = cleanSubmission(all, JSON.parse(JSON.stringify(payload)));
    expect(r.ok && r.answers.map((a) => a.value)).toEqual(['ب', ['أ', 'ج'], 4, 'سطر', 'فقرة\n\nتانية']);
  });
});

describe('what the database will take', () => {
  it('a question made in the dashboard always has a real UUID, even where crypto.randomUUID does not exist', () => {
    expect(makeQuestion('rating').id).toMatch(UUID_V4);
    const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
      const ids = new Set(Array.from({ length: 200 }, () => makeQuestion('single').id));
      expect(ids.size).toBe(200);
      for (const id of ids) expect(id).toMatch(UUID_V4);
      Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues: undefined }, configurable: true });
      expect(makeQuestion('single').id).toMatch(UUID_V4);
    } finally {
      if (original) Object.defineProperty(globalThis, 'crypto', original);
    }
  });
  it('the biggest answer a customer can send still fits the table\'s limit (300 000 bytes), with 40 questions of the longest kind and emoji everywhere', () => {
    const questions = Array.from({ length: LIMITS.questions }, (_, i) => Q('long_text', { sort_order: i, label: '😀'.repeat(LIMITS.label / 2), is_required: true }));
    const payload = questions.map((q) => ({ q: q.id, value: '😀'.repeat(LIMITS.longText / 2) }));
    expect(JSON.stringify(payload).length).toBeLessThan(60_000); // the function's own limit on the request (counted in characters)
    const huge = questions.map((q) => ({ q: q.id, value: 'ع'.repeat(LIMITS.longText) }));
    const r = cleanSubmission(questions, huge);
    expect(r.ok).toBe(true);
    if (r.ok) expect(utf8(JSON.stringify(r.answers))).toBeLessThan(300_000);
  });
  it('a question row to save never carries a name on anything but a short text, nor options on anything but a choice', () => {
    for (const kind of ['single', 'multi', 'rating', 'short_text', 'long_text'] as const) {
      const row = questionToRow(Q(kind, { is_name: true, options: ['a', ' b ', ''] }), 3);
      expect(row.sort_order).toBe(3);
      expect(row.is_name).toBe(kind === 'short_text');
      expect(row.options).toEqual(kind === 'single' || kind === 'multi' ? ['a', 'b'] : []);
    }
  });
});

describe('what the dashboard reads back', () => {
  const when = (n: number) => `2027-01-${String(n).padStart(2, '0')}T10:00:00Z`;
  const a = (q: string, kind: StoredAnswer['kind'], label: string, value: StoredAnswer['value']): StoredAnswer => ({ q, kind, label, value });
  const R = (id: string, day: number, answers: StoredAnswer[]): SurveyResponse => ({ id, created_at: when(day), is_read: false, answers });

  it('stars outside 1 to 5 in stored data are ignored, not counted, and never grow the chart', () => {
    const rs = [R('a', 9, [a('q', 'rating', 'ر', 5)]), R('b', 8, [a('q', 'rating', 'ر', 0)]), R('c', 7, [a('q', 'rating', 'ر', 9)]), R('d', 6, [a('q', 'rating', 'ر', 2.5)]), R('e', 5, [a('q', 'rating', 'ر', 3)])];
    const [s] = summarizeResponses(rs);
    expect(s.rating?.counts).toEqual([0, 0, 1, 0, 1]);
    expect(s.answered).toBe(2);
    expect(s.rating?.mean).toBe(4);
    expect(s.rating?.counts.length).toBe(5);
    expect(s.rating?.counts.every((n) => Number.isInteger(n))).toBe(true);
  });
  it('a question whose type was changed later is summed per type, so a star is never counted as a choice called "5"', () => {
    const rs = [R('a', 9, [a('q', 'single', 'س', 'نعم')]), R('b', 8, [a('q', 'rating', 'س', 5)]), R('c', 7, [a('q', 'rating', 'س', 3)])];
    const out = summarizeResponses(rs, ['q']);
    expect(out.length).toBe(2);
    const stars = out.find((s) => s.kind === 'rating');
    const pick = out.find((s) => s.kind === 'single');
    expect(stars?.answered).toBe(2);
    expect(stars?.rating?.mean).toBe(4);
    expect(pick?.choices).toEqual([{ label: 'نعم', count: 1 }]);
  });
  it('the numbers add up: every counted choice came from exactly one answer', () => {
    const rs = [
      R('a', 9, [a('m', 'multi', 'م', ['أ', 'ب'])]), R('b', 8, [a('m', 'multi', 'م', ['ب'])]), R('c', 7, [a('m', 'multi', 'م', ['ج', 'ب'])]),
    ];
    const [s] = summarizeResponses(rs);
    expect(s.answered).toBe(3);
    expect(s.choices?.map((c) => [c.label, c.count])).toEqual([['ب', 3], ['أ', 1], ['ج', 1]]);
  });
  it('stored rows that are damaged are skipped one by one and never break the page', () => {
    const rows: unknown[] = [
      null, 5, 'x', [], {}, { id: 1, created_at: 'x' }, { id: 'a' }, { id: 'a', created_at: 'x', answers: 'nope' },
      { id: 'b', created_at: 'x', answers: [null, 1, 'x', {}, { q: 1 }, { q: 'a', kind: 'weird', value: 1 }, { q: 'a', kind: 'rating', value: { x: 1 } }, { q: 'a', kind: 'multi', value: [1, 2] }, { q: 'a', kind: 'rating', value: 3, label: 'ok' }] },
    ];
    const read = rows.map(resolveResponse);
    expect(read.filter((r) => r !== null).length).toBe(2);
    const last = read[read.length - 1];
    expect(last?.answers).toEqual([{ q: 'a', kind: 'rating', label: 'ok', value: 3 }]);
    expect(() => summarizeResponses(read.filter((r): r is SurveyResponse => r !== null))).not.toThrow();
  });
  it('a question row from the database that is damaged is dropped, a good one keeps its limits', () => {
    expect(resolveQuestion({ id: 'x', kind: 'nope' })).toBeNull();
    expect(resolveQuestion({ id: '', kind: 'rating' })).toBeNull();
    expect(resolveQuestion(null)).toBeNull();
    const q = resolveQuestion({ id: 'x', kind: 'single', label: 'ك'.repeat(999), options: ['a', 5, null, 'b'.repeat(500)], is_name: true });
    expect(q?.label.length).toBe(LIMITS.label);
    expect(q?.options.length).toBe(2);
    expect(q?.options[1].length).toBe(LIMITS.option);
    expect(q?.is_name).toBe(false); // only a short text can hold the name
    expect(sortQuestions([Q('rating', { sort_order: 2 }), Q('rating', { sort_order: 1 })]).map((x) => x.sort_order)).toEqual([1, 2]);
  });
});

/* ── Randomised: thousands of hostile submissions, the same invariants every time ─────────────────── */

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

describe('randomised hostile submissions (seeded, so a failure can be replayed)', () => {
  const rnd = mulberry32(20270110);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
  const NASTY = [
    '', ' ', '\u0000', 'a\u0000b', '\uD83D', '\uDE00', '😀', '😀'.repeat(300), '‮', '​', ' ', '\n\n\n\n', '\t', '__proto__', 'constructor', 'toString',
    'مرحبا بيك', 'ز‌د', 'x'.repeat(5000), 'ع'.repeat(3000), '٣', '3', '<script>alert(1)</script>', '\'; drop table x; --', '"quoted"', '\\u0000', '%00', '﻿', 'a\u0085b',
  ];
  function value(depth = 0): unknown {
    const r = rnd();
    if (r < 0.34) return pick(NASTY);
    if (r < 0.5) return pick([0, 1, 2, 3, 4, 5, 6, -1, 2.5, 1e21, 0.1]);
    if (r < 0.56) return pick([true, false, null]);
    if (r < 0.74 && depth < 3) return Array.from({ length: Math.floor(rnd() * 5) }, () => value(depth + 1));
    if (r < 0.86 && depth < 3) return { a: value(depth + 1), [pick(NASTY)]: value(depth + 1) };
    return undefined;
  }

  const questions = [
    Q('single', { sort_order: 0, is_required: true, options: ['الفرع الرئيسي', 'فرع المعادي', 'أخرى'] }),
    Q('multi', { sort_order: 1, options: ['التأخير', 'نقص الكتب', 'أخرى'] }),
    Q('rating', { sort_order: 2, is_required: true }),
    Q('short_text', { sort_order: 3, is_name: true }),
    Q('long_text', { sort_order: 4 }),
    Q('long_text', { sort_order: 5, is_active: false, is_required: true }),
  ];
  const active = questions.filter((q) => q.is_active);

  function submission(): unknown {
    const r = rnd();
    if (r < 0.05) return value();
    const items = Array.from({ length: Math.floor(rnd() * 9) }, () => {
      const kind = rnd();
      if (kind < 0.1) return value();
      const q = kind < 0.8 ? pick(questions).id : pick(['x', '__proto__', '', 'constructor']);
      const v = rnd() < 0.5 && q !== 'x' ? goodValue(questions.find((z) => z.id === q)) : value();
      return rnd() < 0.9 ? { q, value: v } : { [pick(['q', 'id', 'Q'])]: q, value: v };
    });
    return items;
  }
  function goodValue(q?: SurveyQuestion): unknown {
    if (!q) return value();
    if (q.kind === 'single') return pick(q.options);
    if (q.kind === 'multi') return q.options.filter(() => rnd() < 0.5);
    if (q.kind === 'rating') return 1 + Math.floor(rnd() * 5);
    return pick(['منى', 'تجربة ممتازة\n\nشكرًا', 'a😀b']);
  }

  it('20 000 submissions: never a crash, and every accepted one is clean, complete, ordered and safe to store', () => {
    let accepted = 0;
    for (let i = 0; i < 20000; i += 1) {
      const raw = submission();
      let result: ReturnType<typeof cleanSubmission>;
      try { result = cleanSubmission(questions, raw); } catch (error) { throw new Error(`threw on #${i}: ${JSON.stringify(raw)} → ${String(error)}`); }
      if (!result.ok) { expect((result as { ok: false; error: string }).error.length).toBeGreaterThan(0); continue; }
      accepted += 1;
      const where = `#${i} ${JSON.stringify(raw)}`;
      expect(result.answers.length, where).toBeGreaterThan(0);
      const ids = result.answers.map((a) => a.q);
      expect(new Set(ids).size, where).toBe(ids.length);
      const order = ids.map((id) => active.findIndex((q) => q.id === id));
      expect(order.every((n) => n >= 0), `only questions that are on: ${where}`).toBe(true);
      expect([...order].sort((x, y) => x - y), `owner's order: ${where}`).toEqual(order);
      for (const q of active.filter((z) => z.is_required)) expect(ids, `required ${q.kind}: ${where}`).toContain(q.id);
      for (const a of result.answers) {
        const q = active.find((z) => z.id === a.q)!;
        expect(a.kind).toBe(q.kind);
        expect(a.label).toBe(q.label);
        expect(readAnswer(q, a.value), `stored value is itself valid: ${where}`).toEqual(a.value);
        const texts = typeof a.value === 'string' ? [a.value] : Array.isArray(a.value) ? a.value : [];
        for (const t of texts) {
          expect(LONE_SURROGATE.test(t), `no lone surrogate: ${where}`).toBe(false);
          expect(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F‪-‮⁦-⁩]/.test(t), `no control/bidi: ${where}`).toBe(false);
          if (q.kind === 'short_text') expect(t.includes('\n'), where).toBe(false);
          if (q.kind === 'short_text') expect(codePoints(t), where).toBeLessThanOrEqual(LIMITS.shortText);
          if (q.kind === 'long_text') expect(codePoints(t), where).toBeLessThanOrEqual(LIMITS.longText);
          expect(t.trim(), where).toBe(t);
        }
      }
      const json = JSON.stringify(result.answers);
      // a real NUL would be written \u0000 with an even number of backslashes before it (a typed backslash-u0000 is \\u0000)
      expect(/(?:^|[^\\])(?:\\\\)*\\u0000/.test(json), where).toBe(false);
      expect(JSON.parse(json), where).toEqual(result.answers);
      expect(utf8(json), where).toBeLessThan(30_000);
    }
    expect(accepted).toBeGreaterThan(500); // the generator does produce plenty of valid ones
  });

  it('a payload the window builds is always accepted by the server, whatever the customer typed', () => {
    for (let i = 0; i < 4000; i += 1) {
      const answers: Record<string, unknown> = {};
      for (const q of questions) answers[q.id] = rnd() < 0.8 ? goodValue(q) : value();
      const missing = missingRequired(questions, answers as never);
      const payload = JSON.parse(JSON.stringify(answersToPayload(questions, answers as never)));
      const result = cleanSubmission(questions, payload);
      if (Object.keys(missing).length === 0 && payload.length > 0) expect(result.ok, `#${i} ${JSON.stringify(answers)}`).toBe(true);
      else expect(result.ok, `#${i} ${JSON.stringify(answers)}`).toBe(false);
    }
  });
});
