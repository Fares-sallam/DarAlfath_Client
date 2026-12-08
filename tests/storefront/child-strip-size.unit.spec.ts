import { test, expect } from '@playwright/test';
import { parseNodePageDraft } from '../../src/lib/displayPreview';
import { childStripSettings } from '../../src/lib/nodePage';

// The two places that decide what size the strip is drawn at, tried on their own against hostile and odd values (no browser):
//  - childStripSettings: what the database holds (a column an old copy of the database does not have, or a value that is not a number)
//  - parseNodePageDraft: what the dashboard's preview may send (anything can arrive in a message)
// Both must hold the size to 60–160 and fall back to the usual 100 / to "not mentioned" for anything that is not a real number.

const ID = '00000000-0000-4000-8000-000000000001';
const sizeOf = (value: unknown) => childStripSettings({ child_strip_show: true, child_strip_auto: true, child_strip_secs: 1, child_strip_size: value as number }).size;
const draftSize = (value: unknown) => parseNodePageDraft({ id: ID, fields: { child_strip_size: value } })?.fields.child_strip_size;

const SAVED: [unknown, number][] = [
  [undefined, 100], [null, 100], ['', 100], [' ', 100], ['abc', 100], [NaN, 100], [Infinity, 100], [-Infinity, 100], [true, 100], [false, 100], [[], 100], [{}, 100],
  [60, 60], [61, 61], [100, 100], [159, 159], [160, 160],
  [59, 60], [0, 60], [-1, 60], [-100000, 60], [161, 160], [200, 160], [1e9, 160],
  [99.4, 99], [99.5, 100], [120.6, 121],
  ['130', 130], [' 130 ', 130], ['1e2', 100], ['500', 160], ['5', 60],
];
const label = (value: unknown) => (typeof value === 'number' ? String(value) : (JSON.stringify(value) ?? 'undefined'));
for (const [i, [saved, shown]] of SAVED.entries()) {
  test(`محفوظ #${i} ${label(saved)} (${typeof saved}) بيتعرض ${shown}`, () => {
    expect(sizeOf(saved)).toBe(shown);
  });
}

test('لما العمود مش موجود خالص: كل إعدادات الشريط الباقية زي ما كانت والحجم 100', () => {
  expect(childStripSettings({ child_strip_show: true, child_strip_auto: false, child_strip_secs: 4 })).toEqual({ show: true, auto: false, secs: 4, size: 100 });
  expect(childStripSettings({})).toEqual({ show: false, auto: true, secs: 1, size: 100 });
});

test('الحجم مبيأثرش على باقي الإعدادات', () => {
  for (const size of [60, 100, 160, 1e9, NaN]) {
    const { size: _s, ...rest } = childStripSettings({ child_strip_show: true, child_strip_auto: false, child_strip_secs: 7, child_strip_size: size });
    expect(rest).toEqual({ show: true, auto: false, secs: 7 });
  }
});

const DRAFT: [unknown, number | undefined][] = [
  [60, 60], [100, 100], [160, 160], [85, 85], [80.6, 81], [80.4, 80],
  [59, 60], [0, 60], [-50, 60], [-1e9, 60], [161, 160], [1e9, 160], [Number.MAX_VALUE, 160],
  // not a real number: the draft says nothing about the size (undefined), it must never turn into 60 or 1
  [null, undefined], [undefined, undefined], ['', undefined], [' ', undefined], ['abc', undefined], ['120', undefined], ['1e2', undefined],
  [true, undefined], [false, undefined], [[], undefined], [[100], undefined], [{}, undefined], [{ valueOf: () => 100 }, undefined],
  [NaN, undefined], [Infinity, undefined], [-Infinity, undefined],
];
for (const [i, [sent, kept]] of DRAFT.entries()) {
  test(`معاينة #${i}: ${label(sent)} (${typeof sent}) بتتحوّل ${kept === undefined ? 'لـ«مش مذكور»' : kept}`, () => {
    expect(draftSize(sent)).toBe(kept);
  });
}

test('معاينة: باقي حقول الشريط بتتقرا زي ما كانت وحجم عدائي مبيبوّظهاش', () => {
  const parsed = parseNodePageDraft({ id: ID, fields: { child_strip_show: true, child_strip_auto: false, child_strip_secs: 99, child_strip_size: 'x'.repeat(10) } });
  expect(parsed?.fields).toEqual({ child_strip_show: true, child_strip_auto: false, child_strip_secs: 10 });
  expect(parseNodePageDraft({ id: 'not-a-uuid', fields: { child_strip_size: 100 } })).toBeNull();
  expect(parseNodePageDraft({ id: ID, fields: null })).toBeNull();
});
