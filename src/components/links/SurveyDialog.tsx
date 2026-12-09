import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, CircleCheck, LoaderCircle, Star, X } from 'lucide-react';
import {
  LIMITS, answersToPayload, isChoice, missingRequired, sortQuestions,
  type AnswerValue, type SurveyAnswers, type SurveyConfig, type SurveyQuestion,
} from '@/lib/experienceSurvey';
import type { LinksTheme } from './LinksPageView';
import './linksPage.css';

/* The experience survey's floating window («تقييم التجربة»): the owner's questions, one scrolling form,
   then a thank-you message. Opened from the survey button on the links page (the store) and drawn inline in
   the dashboard's live preview. It carries the links page's palette (linksPage.css, every class starts
   with lp-) so both draw it the same.
   Kept identical in both repos. */

/** The word under the stars while one is chosen. */
const STAR_WORDS = ['سيئ', 'مقبول', 'جيد', 'جيد جدًا', 'ممتاز'];

export interface SurveyDialogProps {
  config: SurveyConfig;
  theme: LinksTheme;
  /** The links page's button shape (rounded, pill, square), so the window matches the page behind it. */
  shape?: string;
  /** Closes the window. */
  onClose: () => void;
  /**
   * Sends the answers. Reject with an Error: its message is shown to the customer and the answers stay.
   * The dashboard's preview passes one that does nothing, so a trial never reaches the owner's inbox.
   */
  onSubmit: (answers: { q: string; value: AnswerValue }[], honeypot: string) => Promise<void>;
  /** Drawn inside its parent (a frame in the dashboard) instead of over the whole page. */
  inline?: boolean;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function Stars({ id, value, onChange, label, invalid, describedBy }: { id: string; value: number | null; onChange: (n: number) => void; label: string; invalid: boolean; describedBy?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  return (
    <div className="lp-stars" role="radiogroup" aria-label={label} aria-invalid={invalid || undefined} aria-describedby={describedBy} onMouseLeave={() => setHover(null)}>
      <div className="lp-stars__row">
        {Array.from({ length: LIMITS.stars }, (_, i) => {
          const n = i + 1;
          return (
            <label key={n} className={`lp-star${n <= shown ? ' is-on' : ''}`} onMouseEnter={() => setHover(n)}>
              <input type="radio" name={id} value={n} checked={value === n} onChange={() => onChange(n)} aria-label={`${n} من ${LIMITS.stars}: ${STAR_WORDS[i]}`} />
              <Star size={34} strokeWidth={1.7} aria-hidden="true" />
            </label>
          );
        })}
      </div>
      <p className="lp-stars__word" aria-hidden="true">{shown > 0 ? STAR_WORDS[shown - 1] : ' '}</p>
    </div>
  );
}

function Question({
  q, value, error, onChange, disabled,
}: { q: SurveyQuestion; value: AnswerValue | undefined; error?: string; onChange: (v: AnswerValue | undefined) => void; disabled: boolean }) {
  const uid = useId();
  const errorId = `${uid}-err`;
  const helpId = `${uid}-help`;
  const describedBy = [q.help ? helpId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  let control: React.ReactNode;
  if (q.kind === 'rating') {
    control = <Stars id={uid} value={typeof value === 'number' ? value : null} onChange={onChange} label={q.label} invalid={!!error} describedBy={describedBy} />;
  } else if (isChoice(q.kind)) {
    const multi = q.kind === 'multi';
    const picked = multi ? (Array.isArray(value) ? value : []) : typeof value === 'string' ? [value] : [];
    control = (
      <div className="lp-opts" role={multi ? 'group' : 'radiogroup'} aria-label={q.label} aria-describedby={describedBy}>
        {q.options.filter((o) => o.trim() !== '').map((option) => {
          const on = picked.includes(option);
          return (
            <label key={option} className={`lp-opt${on ? ' is-on' : ''}`}>
              <input
                type={multi ? 'checkbox' : 'radio'}
                name={uid}
                checked={on}
                disabled={disabled}
                onChange={() => {
                  if (!multi) onChange(option);
                  else onChange(on ? picked.filter((p) => p !== option) : [...picked, option]);
                }}
              />
              <span className={`lp-opt__mark${multi ? ' lp-opt__mark--box' : ''}`} aria-hidden="true">{on && <Check size={14} strokeWidth={3} />}</span>
              <span className="lp-opt__text">{option}</span>
            </label>
          );
        })}
      </div>
    );
  } else if (q.kind === 'long_text') {
    const text = typeof value === 'string' ? value : '';
    control = (
      <div>
        <textarea
          className="lp-field"
          rows={4}
          maxLength={LIMITS.longText}
          value={text}
          disabled={disabled}
          aria-label={q.label}
          aria-invalid={!!error || undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
        />
        <span className="lp-count" aria-hidden="true">{text.length} / {LIMITS.longText}</span>
      </div>
    );
  } else {
    control = (
      <input
        className="lp-field"
        type="text"
        maxLength={LIMITS.shortText}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        aria-label={q.label}
        aria-invalid={!!error || undefined}
        aria-describedby={describedBy}
        autoComplete={q.is_name ? 'name' : 'off'}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  return (
    <fieldset className="lp-q" id={`lp-q-${q.id}`} data-invalid={error ? 'true' : undefined} disabled={disabled}>
      <legend className="lp-q__legend">
        <span className="lp-q__label">{q.label}</span>
        <span className={`lp-q__tag${q.is_required ? ' lp-q__tag--req' : ''}`}>{q.is_required ? 'مطلوب' : 'اختياري'}</span>
      </legend>
      {q.help && <p className="lp-q__help" id={helpId}>{q.help}</p>}
      {control}
      {error && <p className="lp-q__error" id={errorId} role="alert">{error}</p>}
    </fieldset>
  );
}

export default function SurveyDialog({ config, theme, shape = 'lp-shape-rounded', onClose, onSubmit, inline = false }: SurveyDialogProps) {
  const { settings } = config;
  const questions = sortQuestions(config.questions).filter((q) => q.is_active && q.label.trim() !== '');
  const [answers, setAnswers] = useState<SurveyAnswers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [phase, setPhase] = useState<'form' | 'sending' | 'done'>('form');
  const [honeypot, setHoneypot] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  // a second send while one is on its way (a double click, Enter twice) is ignored even before the screen redraws
  const inFlight = useRef(false);
  const titleId = useId();
  const introId = useId();
  const sending = phase === 'sending';
  const touched = Object.keys(answers).length > 0;

  // Over the page: the page behind does not scroll, and focus starts in the window (on the window itself, so the screen reader reads its title first).
  useEffect(() => {
    if (inline) return undefined;
    const html = document.documentElement;
    const previous = html.style.overflow;
    html.style.overflow = 'hidden';
    panel.current?.focus({ preventScroll: true });
    return () => {
      html.style.overflow = previous;
    };
  }, [inline]);

  // After the thank-you message appears, focus moves onto it (the form it replaced is gone, so focus would otherwise fall to the page).
  useEffect(() => {
    if (phase === 'done') panel.current?.querySelector<HTMLElement>('.lp-thanks')?.focus({ preventScroll: true });
  }, [phase]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !sending) {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || inline) return;
    // keep Tab inside the window
    const nodes = [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((n) => n.offsetParent !== null || n === document.activeElement);
    if (nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const set = (id: string, value: AnswerValue | undefined) => {
    setAnswers((a) => ({ ...a, [id]: value }));
    if (errors[id]) setErrors((e) => { const { [id]: _gone, ...rest } = e; return rest; });
    if (failure) setFailure(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending || inFlight.current) return;
    const missing = missingRequired(questions, answers);
    if (Object.keys(missing).length > 0) {
      setErrors(missing);
      const firstId = questions.find((q) => missing[q.id])?.id;
      const target = firstId ? document.getElementById(`lp-q-${firstId}`) : null;
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
      return;
    }
    const payload = answersToPayload(questions, answers);
    if (payload.length === 0) {
      setFailure('جاوب على سؤال واحد على الأقل.');
      return;
    }
    inFlight.current = true;
    setPhase('sending');
    setFailure(null);
    try {
      await onSubmit(payload, honeypot);
      setPhase('done');
    } catch (err) {
      setFailure(err instanceof Error && err.message ? err.message : 'تعذّر الإرسال. حاول مرة أخرى بعد قليل.');
      setPhase('form');
    } finally {
      inFlight.current = false;
    }
  };

  const tree = (
    <div
      className={`lp-modal ${shape}${inline ? ' lp-modal--inline' : ''}`}
      data-lp-theme={theme}
      dir="rtl"
      lang="ar"
      data-testid="survey-dialog"
    >
      <div
        className="lp-modal__scrim"
        onClick={() => { if (!touched && !sending) onClose(); }}
        aria-hidden="true"
      />
      <div
        ref={panel}
        className="lp-modal__panel"
        role="dialog"
        aria-modal={inline ? undefined : true}
        aria-labelledby={titleId}
        aria-describedby={settings.intro && phase !== 'done' ? introId : undefined}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {phase === 'done' ? (
          <div className="lp-thanks" tabIndex={-1} role="status" data-testid="survey-thanks">
            <span className="lp-thanks__icon" aria-hidden="true"><CircleCheck size={34} strokeWidth={2} /></span>
            <h2 className="lp-thanks__title" id={titleId}>{settings.thanks_title}</h2>
            {settings.thanks_body && <p className="lp-thanks__body">{settings.thanks_body}</p>}
            <button type="button" className="lp-btn lp-btn--plain lp-c-primary lp-modal__done" onClick={onClose}>
              <span className="lp-btn__text"><span className="lp-btn__title">إغلاق</span></span>
            </button>
          </div>
        ) : (
          <form className="lp-modal__form" onSubmit={submit} noValidate>
            <header className="lp-modal__head">
              <div className="lp-modal__titles">
                <h2 className="lp-modal__title" id={titleId}>{settings.title}</h2>
                {settings.intro && <p className="lp-modal__intro" id={introId}>{settings.intro}</p>}
              </div>
              <button type="button" className="lp-modal__close" onClick={onClose} disabled={sending} aria-label="إغلاق النافذة">
                <X size={20} aria-hidden="true" />
              </button>
            </header>

            <div className="lp-modal__body">
              {questions.map((q) => (
                <Question key={q.id} q={q} value={answers[q.id]} error={errors[q.id]} onChange={(v) => set(q.id, v)} disabled={sending} />
              ))}
              {/* A field people cannot see: only a script fills it in. Its name and label are deliberately dull, because a browser
                  or a password manager that fills "website", "url" or "name"-like fields would silently drop a real person's answer. */}
              <div className="lp-hp" aria-hidden="true">
                <label>
                  اتركه فارغًا
                  <input
                    type="text"
                    name="lp_extra_note"
                    tabIndex={-1}
                    autoComplete="off"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                  />
                </label>
              </div>
            </div>

            <footer className="lp-modal__foot">
              {failure && <p className="lp-modal__failure" role="alert">{failure}</p>}
              <button type="submit" className="lp-btn lp-btn--plain lp-c-primary lp-modal__submit" disabled={sending} aria-busy={sending || undefined}>
                <span className="lp-btn__text">
                  <span className="lp-btn__title lp-modal__submit-label">
                    {sending && <LoaderCircle size={18} className="lp-spin" aria-hidden="true" />}
                    {sending ? 'بنبعت رأيك…' : settings.submit_label}
                  </span>
                </span>
              </button>
            </footer>
          </form>
        )}
      </div>
    </div>
  );

  return inline ? tree : createPortal(tree, document.body);
}
