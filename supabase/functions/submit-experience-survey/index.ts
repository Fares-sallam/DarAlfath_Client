import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { cleanSubmission, resolveQuestion, type SurveyQuestion } from '../_shared/experienceSurvey.ts';

// The experience survey («تقييم التجربة»): what a customer answered in the window the links page opens.
// Anyone may send it, signed in or not, and the name is only what the owner chose to ask for. The answers are
// checked against the questions that are on right now (the very code the browser uses: _shared/experienceSurvey.ts),
// stored with the wording of each question as it was asked, and read only in the dashboard (تقييمات العملاء ←
// تقييم التجربة). No account is attached to a response. A hidden field catches scripts and each address may send
// only a few in a short while.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Per address: a few in a short while is a person (a family sharing a connection); more is a script.
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 6;
const buckets = new Map<string, { count: number; resetAt: number }>();

const clientIp = (req: Request) =>
  req.headers.get('cf-connecting-ip') ||
  req.headers.get('x-real-ip') ||
  req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
  'unknown';

function rateLimited(ip: string): boolean {
  const now = Date.now();
  if (buckets.size > 2000) for (const [key, b] of buckets) if (b.resetAt <= now) buckets.delete(key);
  const bucket = buckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX;
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const fail = (message: string, status = 400) => reply({ error: message }, status);

const TOO_MANY = 'بعتّ ردود كتير في وقت قصير. حاول تاني بعد شوية.';

// ── Durable rate limit (shared by every instance, survives restarts) ──────────
// Counts in the database (rate_limit_hits, migration 20261110_security_hardening) and fails OPEN: if that call
// breaks, the request goes on rather than the survey going down with it. Each check is [bucket, max hits, window seconds].
// deno-lint-ignore no-explicit-any
async function durableLimitExceeded(admin: any, checks: Array<[string, number, number]>): Promise<boolean> {
  try {
    const { data, error } = await admin.rpc('rate_limit_hits', {
      p_checks: checks.map(([bucket, max, windowSeconds]) => ({ bucket, max, window: windowSeconds })),
    });
    if (error) {
      console.warn('[rate-limit] rpc failed:', error.message);
      return false;
    }
    return typeof data === 'string' && data.length > 0;
  } catch (err) {
    console.warn('[rate-limit] check failed:', err);
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return fail('Method not allowed', 405);

  const ip = clientIp(req);
  if (rateLimited(ip)) return fail(TOO_MANY, 429);

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 60_000) return fail('الطلب كبير أوي.', 413);
    body = JSON.parse(raw);
  } catch {
    return fail('الطلب مش صالح.');
  }
  if (!body || typeof body !== 'object') return fail('الطلب مش صالح.');

  // A field people can't see: only a script fills it in. Answered as if it worked.
  if (typeof body.website === 'string' && body.website.trim() !== '') return reply({ ok: true });

  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    if (ip !== 'unknown' && await durableLimitExceeded(supabase, [
      [`survey:ip:${ip}:10m`, 6, 600],
      [`survey:ip:${ip}:1d`, 25, 86400],
    ])) {
      return fail(TOO_MANY, 429);
    }

    const { data: settings, error: settingsError } = await supabase.from('experience_survey').select('is_enabled').eq('id', 1).maybeSingle();
    if (settingsError) throw settingsError;
    if (!settings || settings.is_enabled !== true) return fail('الاستبيان مقفول دلوقتي.', 403);

    const { data: rows, error: questionsError } = await supabase
      .from('experience_survey_questions')
      .select('id, sort_order, kind, label, help, is_required, is_active, options, is_name')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    if (questionsError) throw questionsError;
    const questions = (rows ?? []).map(resolveQuestion).filter((q): q is SurveyQuestion => q !== null);
    if (questions.length === 0) return fail('الاستبيان مقفول دلوقتي.', 403);

    const result = cleanSubmission(questions, body.answers);
    if (!result.ok) return fail(result.error);

    const { error } = await supabase.from('experience_survey_responses').insert({ answers: result.answers });
    if (error) throw error;

    return reply({ ok: true });
  } catch (err) {
    console.error('[submit-experience-survey] failed:', err);
    return fail('تعذّر حفظ رأيك. حاول مرة أخرى بعد قليل.', 500);
  }
});
