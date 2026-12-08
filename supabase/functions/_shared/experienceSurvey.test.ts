// deno test --allow-read supabase/functions/_shared/experienceSurvey.test.ts
import { cleanSubmission, makeQuestion, type SurveyQuestion } from './experienceSurvey.ts';

function assertEquals(actual: unknown, expected: unknown, msg = '') {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg}\n  actual:   ${a}\n  expected: ${b}`);
}

const q = (kind: SurveyQuestion['kind'], patch: Partial<SurveyQuestion>): SurveyQuestion => makeQuestion(kind, { label: 'سؤال', ...patch });

Deno.test('the server checks answers with the very code of the browser (the two copies are identical)', async () => {
  const server = await Deno.readTextFile(new URL('./experienceSurvey.ts', import.meta.url));
  const browser = await Deno.readTextFile(new URL('../../../src/lib/experienceSurvey.ts', import.meta.url));
  assertEquals(server === browser, true, 'supabase/functions/_shared/experienceSurvey.ts must equal src/lib/experienceSurvey.ts');
});

Deno.test('a valid submission keeps the wording of each question and its order', () => {
  const questions = [
    q('rating', { id: 'r', label: 'تقييم الاستقبال', sort_order: 1 }),
    q('single', { id: 's', label: 'أي فرع؟', sort_order: 0, options: ['أ', 'ب'], is_required: true }),
  ];
  const r = cleanSubmission(questions, [{ q: 'r', value: 5 }, { q: 's', value: 'ب' }]);
  assertEquals(r, {
    ok: true,
    answers: [
      { q: 's', kind: 'single', label: 'أي فرع؟', value: 'ب' },
      { q: 'r', kind: 'rating', label: 'تقييم الاستقبال', value: 5 },
    ],
  });
});

Deno.test('a script cannot invent an option, skip a required question or send nothing', () => {
  const questions = [q('single', { id: 's', label: 'الفرع', options: ['أ', 'ب'], is_required: true }), q('rating', { id: 'r' })];
  assertEquals(cleanSubmission(questions, [{ q: 's', value: 'ج' }]).ok, false);
  assertEquals(cleanSubmission(questions, [{ q: 'r', value: 4 }]).ok, false);
  assertEquals(cleanSubmission(questions, []).ok, false);
  assertEquals(cleanSubmission(questions, 'x').ok, false);
  assertEquals(cleanSubmission(questions, [{ q: 's', value: 'أ' }, { q: 'r', value: 99 }]), {
    ok: true,
    answers: [{ q: 's', kind: 'single', label: 'الفرع', value: 'أ' }],
  });
});
