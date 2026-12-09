/* The experience survey («تقييم التجربة»): the questions the owner writes, what a customer may answer,
   and how an answer is checked and stored. Saved as experience_survey / experience_survey_questions /
   experience_survey_responses; the window is drawn by components/links/SurveyDialog, in the store
   (the links page) and in the dashboard's live preview (تقييمات العملاء ← تقييم التجربة).

   No imports on purpose: the store's submit-experience-survey edge function carries a byte-identical
   copy (supabase/functions/_shared/experienceSurvey.ts), so the browser and the server check an answer
   with the very same code. Kept identical in both repos. */

/* ── What a question can be ───────────────────────────────────────────────────────────────── */

export const QUESTION_KINDS = ['single', 'multi', 'rating', 'short_text', 'long_text'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export const QUESTION_KIND_LABEL: Record<QuestionKind, string> = {
  single: 'اختيار واحد',
  multi: 'اختيار متعدد',
  rating: 'تقييم بالنجوم',
  short_text: 'إجابة قصيرة',
  long_text: 'إجابة طويلة',
};

export const QUESTION_KIND_HINT: Record<QuestionKind, string> = {
  single: 'العميل يختار إجابة واحدة من اللي انت كاتبها (مثال: أي فرع زرته؟)',
  multi: 'العميل يختار أكتر من إجابة (مثال: إيه المشاكل اللي واجهتك؟)',
  rating: 'من نجمة لـ 5 نجوم (مثال: تقييمك للاستقبال في الفروع)',
  short_text: 'سطر واحد يكتبه العميل (مثال: الاسم)',
  long_text: 'فقرة يكتبها العميل بكلامه (مثال: اقتراحاتك)',
};

export const isChoice = (kind: QuestionKind): boolean => kind === 'single' || kind === 'multi';

/** The most a question, an option or an answer may hold. The database refuses anything longer too. */
export const LIMITS = {
  title: 120,
  intro: 500,
  submitLabel: 30,
  thanksTitle: 120,
  thanksBody: 600,
  label: 200,
  help: 300,
  option: 80,
  optionsMin: 2,
  optionsMax: 20,
  shortText: 120,
  longText: 1000,
  stars: 5,
  /** Questions a survey may hold, shown or not. */
  questions: 40,
} as const;

/* ── The saved shapes ─────────────────────────────────────────────────────────────────────── */

export interface SurveySettings {
  /** Off: the button leaves the page and no answers are taken. The questions stay saved. */
  is_enabled: boolean;
  /** The window's heading. */
  title: string;
  intro: string;
  submit_label: string;
  thanks_title: string;
  thanks_body: string;
}

export const DEFAULT_SURVEY_SETTINGS: SurveySettings = {
  is_enabled: true,
  title: 'قيّم تجربتك',
  intro: '',
  submit_label: 'إرسال',
  thanks_title: 'شكرًا لك',
  thanks_body: 'رأيك وصلنا وسيكون محل اهتمامنا.',
};

export interface SurveyQuestion {
  id: string;
  sort_order: number;
  kind: QuestionKind;
  label: string;
  help: string;
  is_required: boolean;
  is_active: boolean;
  /** The choices of a single / multi question. */
  options: string[];
  /** A short text that holds the customer's name: it heads the response in the dashboard. */
  is_name: boolean;
}

export const SURVEY_SETTINGS_COLUMNS = 'is_enabled, title, intro, submit_label, thanks_title, thanks_body';
export const SURVEY_QUESTION_COLUMNS = 'id, sort_order, kind, label, help, is_required, is_active, options, is_name';

/** What the window is drawn from: the settings and the questions that are on. */
export interface SurveyConfig {
  settings: SurveySettings;
  questions: SurveyQuestion[];
}

/* ── Reading what was saved (a bad value falls back, it never breaks the window) ───────────── */

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max) : '');

export function resolveSurveySettings(raw: unknown): SurveySettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SURVEY_SETTINGS;
  const nonEmpty = (value: unknown, max: number, fallback: string) => text(value, max).trim() || fallback;
  return {
    is_enabled: typeof r.is_enabled === 'boolean' ? r.is_enabled : d.is_enabled,
    title: nonEmpty(r.title, LIMITS.title, d.title),
    intro: text(r.intro, LIMITS.intro),
    submit_label: nonEmpty(r.submit_label, LIMITS.submitLabel, d.submit_label),
    thanks_title: nonEmpty(r.thanks_title, LIMITS.thanksTitle, d.thanks_title),
    // An empty thank-you line is the owner's choice and stays empty; only a missing one gets the default.
    thanks_body: typeof r.thanks_body === 'string' ? text(r.thanks_body, LIMITS.thanksBody) : d.thanks_body,
  };
}

export function resolveQuestion(raw: unknown): SurveyQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id) return null;
  if (typeof r.kind !== 'string' || !(QUESTION_KINDS as readonly string[]).includes(r.kind)) return null;
  const kind = r.kind as QuestionKind;
  const options = isChoice(kind) && Array.isArray(r.options)
    ? r.options.filter((o): o is string => typeof o === 'string').map((o) => o.slice(0, LIMITS.option))
    : [];
  return {
    id: r.id,
    sort_order: typeof r.sort_order === 'number' ? r.sort_order : 0,
    kind,
    label: text(r.label, LIMITS.label),
    help: text(r.help, LIMITS.help),
    is_required: r.is_required === true,
    is_active: r.is_active !== false,
    options,
    is_name: kind === 'short_text' && r.is_name === true,
  };
}

export const sortQuestions = (questions: SurveyQuestion[]): SurveyQuestion[] => [...questions].sort((a, b) => a.sort_order - b.sort_order);

/** The survey a visitor can be asked: switched on, with at least one question that is on. */
export function surveyReady(config: SurveyConfig | null | undefined): config is SurveyConfig {
  return !!config && config.settings.is_enabled && config.questions.some((q) => q.is_active && q.label.trim() !== '');
}

/* ── Making and checking questions (the dashboard) ────────────────────────────────────────── */

/** A version-4 UUID (the database column is a uuid), even where crypto.randomUUID is missing (an address that is not https). */
function newId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function makeQuestion(kind: QuestionKind, patch: Partial<SurveyQuestion> = {}): SurveyQuestion {
  return {
    id: newId(),
    sort_order: 0,
    kind,
    label: '',
    help: '',
    is_required: false,
    is_active: true,
    options: isChoice(kind) ? ['', ''] : [],
    is_name: false,
    ...patch,
  };
}

/** What is wrong with a question, in words for the owner. Only a question that shows needs to be right. */
export function validateQuestion(q: SurveyQuestion): string[] {
  if (!q.is_active) return [];
  const problems: string[] = [];
  if (!q.label.trim()) problems.push('اكتب نص السؤال');
  if (q.label.length > LIMITS.label) problems.push(`نص السؤال أطول من ${LIMITS.label} حرف`);
  if (q.help.length > LIMITS.help) problems.push(`الشرح أطول من ${LIMITS.help} حرف`);
  if (isChoice(q.kind)) {
    const options = q.options.map((o) => o.trim());
    if (options.some((o) => o === '')) problems.push('فيه اختيار فاضي. اكتبه أو شيله');
    const filled = options.filter((o) => o !== '');
    if (filled.length < LIMITS.optionsMin) problems.push('ضيف اختيارين على الأقل');
    if (new Set(filled).size !== filled.length) problems.push('فيه اختيارين مكتوبين زي بعض');
    if (options.some((o) => o.length > LIMITS.option)) problems.push(`الاختيار أطول من ${LIMITS.option} حرف`);
    if (options.length > LIMITS.optionsMax) problems.push(`الحد الأقصى ${LIMITS.optionsMax} اختيار`);
  }
  return problems;
}

/** What is wrong with the window's own texts. */
export function validateSettings(s: SurveySettings): string[] {
  const problems: string[] = [];
  if (!s.title.trim()) problems.push('عنوان النافذة مطلوب');
  if (s.title.length > LIMITS.title) problems.push(`عنوان النافذة أطول من ${LIMITS.title} حرف`);
  if (s.intro.length > LIMITS.intro) problems.push(`الجملة التعريفية أطول من ${LIMITS.intro} حرف`);
  if (!s.submit_label.trim()) problems.push('نص زرار الإرسال مطلوب');
  if (s.submit_label.length > LIMITS.submitLabel) problems.push(`نص زرار الإرسال أطول من ${LIMITS.submitLabel} حرف`);
  if (!s.thanks_title.trim()) problems.push('عنوان رسالة الشكر مطلوب');
  if (s.thanks_title.length > LIMITS.thanksTitle) problems.push(`عنوان رسالة الشكر أطول من ${LIMITS.thanksTitle} حرف`);
  if (s.thanks_body.length > LIMITS.thanksBody) problems.push(`رسالة الشكر أطول من ${LIMITS.thanksBody} حرف`);
  return problems;
}

/** The row to save for a question at a position in the list. */
export function questionToRow(q: SurveyQuestion, index: number) {
  return {
    id: q.id,
    sort_order: index,
    kind: q.kind,
    label: q.label.trim(),
    help: q.help.trim(),
    is_required: q.is_required,
    is_active: q.is_active,
    options: isChoice(q.kind) ? q.options.map((o) => o.trim()).filter((o) => o !== '') : [],
    is_name: q.kind === 'short_text' && q.is_name,
  };
}

/** The window's texts, trimmed, as they are saved. */
export function settingsToRow(s: SurveySettings) {
  return {
    is_enabled: s.is_enabled,
    title: s.title.trim(),
    intro: s.intro.trim(),
    submit_label: s.submit_label.trim(),
    thanks_title: s.thanks_title.trim(),
    thanks_body: s.thanks_body.trim(),
  };
}

/* ── Answering ────────────────────────────────────────────────────────────────────────────── */

/** What a customer has so far, by question id: a number of stars, a text, or the chosen options. */
export type AnswerValue = string | string[] | number;
export type SurveyAnswers = Record<string, AnswerValue | undefined>;

/** What reorders text on the owner's screen (right-to-left overrides, embeddings and isolates): never kept. */
const BIDI_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/g;
/** Nothing a person can see: spaces and the invisible "format" characters (zero-width space, joiners, marks, BOM, soft hyphen). */
const NOTHING_VISIBLE = /^[\s\p{Cf}]*$/u;

/**
 * A text as it is stored: only a string is a text (anything else is "not answered"); control characters, a lone half of an
 * emoji (the database refuses it in json) and right-to-left overrides are dropped; spaces tidied (a line break survives in a
 * long text); a text with nothing visible in it is empty; cut at `max` characters (whole characters, never half an emoji).
 */
export function cleanText(value: unknown, max: number, keepLines = false): string {
  if (typeof value !== 'string') return '';
  const t = Array.from(value)
    .filter((ch) => ch.length === 2 || ch < '\ud800' || ch > '\udfff')
    .join('')
    .replace(BIDI_CONTROLS, '')
    .replace(/[\u2028\u2029]/g, keepLines ? '\n' : ' ')
    .replace(keepLines ? /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g : /[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (NOTHING_VISIBLE.test(t)) return '';
  return Array.from(t).slice(0, max).join('').trimEnd();
}

/** The value of a question as it will be stored, or null when it is not answered. Throws nothing: a bad value is "not answered". */
export function readAnswer(q: Pick<SurveyQuestion, 'kind' | 'options'>, raw: unknown): AnswerValue | null {
  switch (q.kind) {
    case 'rating': {
      // a number, or a lone digit written as text; "3.0", "0x3", "1e0" and "+3" are not a rating
      const n = typeof raw === 'string' ? (/^[1-5]$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN) : raw;
      return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= LIMITS.stars ? n : null;
    }
    case 'single': {
      const v = typeof raw === 'string' ? raw.trim() : '';
      return v !== '' && q.options.includes(v) ? v : null;
    }
    case 'multi': {
      if (!Array.isArray(raw)) return null;
      const picked = q.options.filter((o) => raw.includes(o));
      return picked.length > 0 ? picked : null;
    }
    case 'short_text': {
      const v = cleanText(raw, LIMITS.shortText);
      return v === '' ? null : v;
    }
    case 'long_text': {
      const v = cleanText(raw, LIMITS.longText, true);
      return v === '' ? null : v;
    }
  }
}

export const isAnswered = (q: Pick<SurveyQuestion, 'kind' | 'options'>, raw: unknown): boolean => readAnswer(q, raw) !== null;

/** What stops the customer from sending: the questions that are required and not answered, by id. */
export function missingRequired(questions: SurveyQuestion[], answers: SurveyAnswers): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const q of questions) {
    if (q.is_active && q.is_required && !isAnswered(q, answers[q.id])) {
      errors[q.id] = q.kind === 'rating' ? 'اختار تقييم من نجمة لـ 5' : isChoice(q.kind) ? 'اختار إجابة' : 'السؤال ده مطلوب';
    }
  }
  return errors;
}

/** What goes over the wire: only the questions that were answered. */
export function answersToPayload(questions: SurveyQuestion[], answers: SurveyAnswers): { q: string; value: AnswerValue }[] {
  const out: { q: string; value: AnswerValue }[] = [];
  for (const q of questions) {
    if (!q.is_active) continue;
    const value = readAnswer(q, answers[q.id]);
    if (value !== null) out.push({ q: q.id, value });
  }
  return out;
}

/** One answer as it is kept: the question as it was worded when it was asked, so editing the survey later never rewrites it. */
export interface StoredAnswer {
  q: string;
  kind: QuestionKind;
  label: string;
  value: AnswerValue;
  is_name?: true;
}

export type Submission = { ok: true; answers: StoredAnswer[] } | { ok: false; error: string };

/**
 * Checks what a customer sent against the questions that are on, and builds what is stored. The server
 * runs this on the raw request; a question that has since been taken off is ignored, a required one that
 * is missing is refused, an option that is not one of the choices is dropped.
 */
export function cleanSubmission(questions: SurveyQuestion[], raw: unknown): Submission {
  if (!Array.isArray(raw) || raw.length > LIMITS.questions) return { ok: false, error: 'الإجابات مش صالحة.' };
  const sent = new Map<string, unknown>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') return { ok: false, error: 'الإجابات مش صالحة.' };
    const { q, value } = item as { q?: unknown; value?: unknown };
    if (typeof q === 'string') sent.set(q, value);
  }

  const answers: StoredAnswer[] = [];
  for (const q of sortQuestions(questions)) {
    if (!q.is_active) continue;
    const value = readAnswer(q, sent.get(q.id));
    if (value === null) {
      if (q.is_required) return { ok: false, error: `السؤال «${q.label}» مطلوب.` };
      continue;
    }
    answers.push({ q: q.id, kind: q.kind, label: q.label, value, ...(q.is_name ? { is_name: true as const } : {}) });
  }
  if (answers.length === 0) return { ok: false, error: 'جاوب على سؤال واحد على الأقل.' };
  return { ok: true, answers };
}

/* ── Reading the responses (the dashboard) ────────────────────────────────────────────────── */

export interface SurveyResponse {
  id: string;
  created_at: string;
  is_read: boolean;
  answers: StoredAnswer[];
}

export const RESPONSE_COLUMNS = 'id, created_at, is_read, answers';

export function resolveResponse(raw: unknown): SurveyResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.created_at !== 'string') return null;
  const answers: StoredAnswer[] = [];
  if (Array.isArray(r.answers)) {
    for (const a of r.answers) {
      if (!a || typeof a !== 'object') continue;
      const x = a as Record<string, unknown>;
      if (typeof x.q !== 'string' || typeof x.kind !== 'string' || !(QUESTION_KINDS as readonly string[]).includes(x.kind)) continue;
      const value = x.value;
      const ok = typeof value === 'number' || typeof value === 'string' || (Array.isArray(value) && value.every((v) => typeof v === 'string'));
      if (!ok) continue;
      answers.push({ q: x.q, kind: x.kind as QuestionKind, label: text(x.label, LIMITS.label), value: value as AnswerValue, ...(x.is_name === true ? { is_name: true as const } : {}) });
    }
  }
  return { id: r.id, created_at: r.created_at, is_read: r.is_read === true, answers };
}

/** The name the customer gave, when the survey asks for one and they answered. */
export function responseName(r: SurveyResponse): string | null {
  const a = r.answers.find((x) => x.is_name && typeof x.value === 'string');
  return a && typeof a.value === 'string' && a.value.trim() ? a.value.trim() : null;
}

/** An answer as one line of text ("4 من 5", "الفرع الرئيسي، فرع المعادي"). */
export function answerText(a: StoredAnswer): string {
  if (a.kind === 'rating') return `${a.value} من ${LIMITS.stars}`;
  return Array.isArray(a.value) ? a.value.join('، ') : String(a.value);
}

export interface QuestionSummary {
  q: string;
  kind: QuestionKind;
  label: string;
  /** How many responses answered it. */
  answered: number;
  /** A rating: the mean and how many gave each number of stars (index 0 = one star). */
  rating?: { mean: number; counts: number[] };
  /** A choice: how many picked each option, most picked first. */
  choices?: { label: string; count: number }[];
}

/** Counts per question, built from what was stored (so it also covers questions that were later edited or removed). `order`: question ids, current order first. */
export function summarizeResponses(responses: SurveyResponse[], order: string[] = []): QuestionSummary[] {
  const byQ = new Map<string, QuestionSummary & { sum: number }>();
  // newest first, so the wording kept is the latest one
  for (const r of [...responses].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    for (const a of r.answers) {
      if (a.kind === 'short_text' || a.kind === 'long_text') continue;
      // a value that cannot be one of this kind's answers (stars outside 1-5, a number given to a choice) is not counted
      if (a.kind === 'rating' ? !(typeof a.value === 'number' && Number.isInteger(a.value) && a.value >= 1 && a.value <= LIMITS.stars) : typeof a.value === 'number') continue;
      // one line per question AND type: if the owner changed a question's type later, stars are not mixed with choices
      const key = `${a.q}|${a.kind}`;
      let s = byQ.get(key);
      if (!s) {
        s = { q: a.q, kind: a.kind, label: a.label, answered: 0, sum: 0 };
        if (a.kind === 'rating') s.rating = { mean: 0, counts: Array.from({ length: LIMITS.stars }, () => 0) };
        else s.choices = [];
        byQ.set(key, s);
      }
      s.answered += 1;
      if (a.kind === 'rating' && typeof a.value === 'number' && s.rating) {
        s.sum += a.value;
        s.rating.counts[a.value - 1] += 1;
      } else if (s.choices) {
        for (const label of Array.isArray(a.value) ? a.value : [String(a.value)]) {
          const hit = s.choices.find((c) => c.label === label);
          if (hit) hit.count += 1;
          else s.choices.push({ label, count: 1 });
        }
      }
    }
  }
  const rank = (id: string) => { const i = order.indexOf(id); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
  return [...byQ.values()]
    .map(({ sum, ...s }) => {
      if (s.rating && s.answered > 0) s.rating.mean = Math.round((sum / s.answered) * 10) / 10;
      if (s.choices) s.choices.sort((x, y) => y.count - x.count || x.label.localeCompare(y.label, 'ar'));
      return s;
    })
    .sort((a, b) => rank(a.q) - rank(b.q));
}
