import { useQuery } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  SURVEY_QUESTION_COLUMNS, SURVEY_SETTINGS_COLUMNS, resolveQuestion, resolveSurveySettings, sortQuestions,
  type AnswerValue, type SurveyConfig, type SurveyQuestion,
} from '@/lib/experienceSurvey';

/**
 * The experience survey («تقييم التجربة») the links page opens in a window: the owner's settings and the questions
 * that are on (the database only hands out those). Null: it could not be read (not configured, or the tables are
 * not there yet): the survey button then simply is not drawn. Only asked for when the page has a survey button.
 */
export function useExperienceSurvey(enabled: boolean) {
  return useQuery({
    queryKey: ['experience-survey'],
    enabled,
    queryFn: async (): Promise<SurveyConfig | null> => {
      if (!isSupabaseConfigured) return null;
      const [settings, questions] = await Promise.all([
        supabase.from('experience_survey').select(SURVEY_SETTINGS_COLUMNS).eq('id', 1).maybeSingle(),
        supabase.from('experience_survey_questions').select(SURVEY_QUESTION_COLUMNS).order('sort_order', { ascending: true }),
      ]);
      if (settings.error || questions.error || !settings.data) return null;
      return {
        settings: resolveSurveySettings(settings.data),
        questions: sortQuestions((questions.data ?? []).map(resolveQuestion).filter((q): q is SurveyQuestion => q !== null)),
      };
    },
    // Short, so a question changed in the dashboard reaches people who keep the page open within a minute.
    staleTime: 30_000,
  });
}

/**
 * Sends a customer's answers through the submit-experience-survey edge function (it checks them against the
 * questions and limits how often one address may send). Rejects with the function's own Arabic message.
 */
export async function submitExperienceSurvey(answers: { q: string; value: AnswerValue }[], honeypot: string): Promise<void> {
  const { error } = await supabase.functions.invoke('submit-experience-survey', {
    body: { answers, website: honeypot || '' },
  });
  if (!error) return;
  let message = 'تعذّر إرسال رأيك. حاول مرة أخرى بعد قليل.';
  try {
    const body = await (error as { context?: Response }).context?.json();
    if (body?.error) message = String(body.error);
  } catch { /* keep the general message */ }
  throw new Error(message);
}
