/**
 * A customer's changes to his own order («تعديل الطلب»), the pure part: what the server reports for an order, the Arabic words for
 * every state and refusal, the checks the edit form makes before it asks the server, and the WhatsApp link behind «للإلغاء تواصل معنا».
 * The server decides everything (the SQL functions behind `customer_order_actions` and `customer_edit_order`); this file only
 * draws what it says and never decides on its own. Kept byte for byte the same in the website and the app.
 *
 * The rules, by the order's status:
 *   جديد                      the customer edits by himself
 *   قيد المراجعة / تم التأكيد  editing needs a request the staff approve first (the approval opens 24 hours for ONE edit)
 *   جاري الشحن                locked: no edit, and «للإلغاء تواصل معنا» goes away
 *   تم التوصيل / ملغي / مرتجع  closed
 * An order paid online (anything but cash on delivery) cannot be edited by the customer at all.
 * Cancelling is never done by the customer himself: the card shows a button that opens WhatsApp with the order number.
 */

export type ChangeStage = 'open' | 'approval' | 'locked' | 'closed';
export type ChangeRequestStatus = 'pending' | 'approved' | 'rejected' | 'used' | 'cancelled' | 'expired';

export interface ChangeRequestView {
  id: string;
  status: ChangeRequestStatus;
  message: string;
  decision_note: string | null;
  requested_at: string;
  decided_at: string | null;
  expires_at: string | null;
}

/** What the customer may do with one order right now (`customer_order_actions`). */
export interface OrderCaps {
  stage: ChangeStage;
  online_locked: boolean;
  /** show «للإلغاء تواصل معنا» (from جديد until shipping starts, for every kind of payment) */
  cancel_by_contact: boolean;
  /** the edit form may be opened and saved (جديد, or an approval that is still running) */
  can_edit_now: boolean;
  /** «طلب تعديل» may be sent */
  can_request: boolean;
  requests_left: number;
  request: ChangeRequestView | null;
}

const STAGES: readonly ChangeStage[] = ['open', 'approval', 'locked', 'closed'];
const STATUSES: readonly ChangeRequestStatus[] = ['pending', 'approved', 'rejected', 'used', 'cancelled', 'expired'];

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** One order's rights as the server sent them, read safely (anything odd closes the order for the customer). */
export function readCaps(raw: unknown): OrderCaps {
  const c = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const r = (typeof c.request === 'object' && c.request !== null ? c.request : null) as Record<string, unknown> | null;
  const status = r && STATUSES.includes(r.status as ChangeRequestStatus) ? (r.status as ChangeRequestStatus) : null;
  return {
    stage: STAGES.includes(c.stage as ChangeStage) ? (c.stage as ChangeStage) : 'closed',
    online_locked: c.online_locked === true,
    cancel_by_contact: c.cancel_by_contact === true,
    can_edit_now: c.can_edit_now === true,
    can_request: c.can_request === true,
    requests_left: Number.isFinite(Number(c.requests_left)) ? Math.max(0, Math.floor(Number(c.requests_left))) : 0,
    request: r && status && text(r.id)
      ? {
          id: String(r.id),
          status,
          message: text(r.message) ?? '',
          decision_note: text(r.decision_note),
          requested_at: text(r.requested_at) ?? '',
          decided_at: text(r.decided_at),
          expires_at: text(r.expires_at),
        }
      : null,
  };
}

/** Every order's rights by order id, from `customer_order_actions`. */
export function readCapsMap(raw: unknown): Record<string, OrderCaps> {
  const out: Record<string, OrderCaps> = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) out[id] = readCaps(value);
  return out;
}

/* ── the refusals the server gives, as a sentence ─────────────────────────── */

export const CHANGE_ERROR_TEXT: Record<string, string> = {
  ONLINE_LOCKED: 'الطلب مدفوع أونلاين، تواصل معنا لأي تعديل.',
  SHIPPING_STARTED: 'الطلب خرج للشحن ومينفعش يتعدّل.',
  ORDER_CLOSED: 'الطلب منتهي ومينفعش يتعدّل.',
  NEEDS_APPROVAL: 'التعديل محتاج موافقتنا الأول. ابعت طلب تعديل.',
  EDIT_DIRECTLY: 'الطلب لسه جديد، تقدر تعدّله مباشرة.',
  REQUEST_OPEN: 'عندك طلب تعديل مفتوح بالفعل لهذا الطلب.',
  REQUEST_LIMIT: 'وصلت للحد الأقصى من طلبات التعديل لهذا الطلب. تواصل معنا.',
  REQUEST_NOT_FOUND: 'مش لاقيين طلب التعديل ده.',
  ORDER_NOT_FOUND: 'مش لاقيين الطلب ده في حسابك.',
  NOT_SIGNED_IN: 'سجّل الدخول الأول.',
  BAD_NAME: 'الاسم لازم يكون من حرفين لـ٨٠ حرف.',
  BAD_PHONE: 'رقم الموبايل مش صحيح.',
  BAD_GOVERNORATE: 'اختار المحافظة.',
  BAD_CITY: 'اختار المدينة.',
  BAD_STREET: 'اكتب العنوان بالتفصيل (٣ أحرف على الأقل).',
  BAD_NOTES: 'الملاحظات طويلة (الحد ٥٠٠ حرف).',
  BAD_MESSAGE: 'اكتب إيه اللي عايز تغيّره (٣ أحرف على الأقل).',
};

/** The short code in a server error (Supabase puts it in the message), or null when it is not one of ours. */
export function changeErrorCode(message: unknown): string | null {
  const raw = typeof message === 'string' ? message : message instanceof Error ? message.message : '';
  const code = Object.keys(CHANGE_ERROR_TEXT).find((known) => raw.includes(known));
  return code ?? null;
}

/** What to tell the customer about a failed call. */
export function changeErrorText(message: unknown): string {
  const code = changeErrorCode(message);
  return code ? CHANGE_ERROR_TEXT[code] : 'حصلت مشكلة. جرّب تاني بعد شوية.';
}

/* ── the delivery form ────────────────────────────────────────────────────── */

export const DELIVERY_FIELDS = ['name', 'phone', 'governorate', 'city', 'street', 'notes'] as const;
export type DeliveryField = (typeof DELIVERY_FIELDS)[number];
export type DeliveryForm = Record<DeliveryField, string>;

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** A phone as the server keeps it: Latin digits, no spaces or dashes. */
export function normalizePhone(value: string): string {
  return value
    .trim()
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[\s-]/g, '');
}

/** The form's start: what the order has now (a missing field is empty). */
export function deliveryFromAddress(address: Record<string, unknown> | null | undefined, notes?: string | null): DeliveryForm {
  const get = (key: string) => (typeof address?.[key] === 'string' ? String(address[key]) : '');
  return {
    name: get('name'),
    phone: get('phone'),
    governorate: get('governorate'),
    city: get('city'),
    street: get('street'),
    notes: (typeof notes === 'string' && notes) || get('notes'),
  };
}

/** The same checks the server makes, so the customer hears about a mistake before sending (the server still decides). */
export function validateDelivery(form: DeliveryForm): Partial<Record<DeliveryField, string>> {
  const errors: Partial<Record<DeliveryField, string>> = {};
  const name = form.name.trim();
  if (name.length < 2 || name.length > 80) errors.name = CHANGE_ERROR_TEXT.BAD_NAME;
  if (!/^\+?[0-9]{8,15}$/.test(normalizePhone(form.phone))) errors.phone = CHANGE_ERROR_TEXT.BAD_PHONE;
  const governorate = form.governorate.trim();
  if (governorate.length < 2 || governorate.length > 40) errors.governorate = CHANGE_ERROR_TEXT.BAD_GOVERNORATE;
  const city = form.city.trim();
  if (city.length < 2 || city.length > 80) errors.city = CHANGE_ERROR_TEXT.BAD_CITY;
  const street = form.street.trim();
  if (street.length < 3 || street.length > 250) errors.street = CHANGE_ERROR_TEXT.BAD_STREET;
  if (form.notes.trim().length > 500) errors.notes = CHANGE_ERROR_TEXT.BAD_NOTES;
  return errors;
}

/** Only what changed, ready to send (empty when nothing did). The phone goes normalised. */
export function deliveryPatch(before: DeliveryForm, after: DeliveryForm): Partial<DeliveryForm> {
  const patch: Partial<DeliveryForm> = {};
  for (const key of DELIVERY_FIELDS) {
    const next = key === 'phone' ? normalizePhone(after[key]) : after[key].trim();
    const prev = key === 'phone' ? normalizePhone(before[key]) : before[key].trim();
    if (next !== prev) patch[key] = next;
  }
  return patch;
}

/** The fields in the words the customer knows them by. */
export const DELIVERY_LABELS: Record<DeliveryField, string> = {
  name: 'الاسم',
  phone: 'الموبايل',
  governorate: 'المحافظة',
  city: 'المدينة',
  street: 'العنوان',
  notes: 'الملاحظات',
};

/* ── the request card ─────────────────────────────────────────────────────── */

const unit = (n: number, one: string, two: string, few: string, many: string) =>
  n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`;

/** «متبقي كذا»: how long an approval has left, in Arabic hours or minutes (null once it has run out). */
export function remainingText(expiresAt: string | null | undefined, now: number = Date.now()): string | null {
  const end = expiresAt ? new Date(expiresAt).getTime() : NaN;
  if (!Number.isFinite(end) || end <= now) return null;
  const minutes = Math.max(1, Math.ceil((end - now) / 60_000));
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return unit(hours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
  }
  return unit(minutes, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
}

export type RequestTone = 'wait' | 'ok' | 'no' | 'done';

export interface RequestNotice {
  tone: RequestTone;
  title: string;
  detail: string;
}

/** The note under an order about its change request (null: nothing to say). */
export function requestNotice(req: ChangeRequestView | null, now: number = Date.now()): RequestNotice | null {
  if (!req) return null;
  switch (req.status) {
    case 'pending':
      return { tone: 'wait', title: 'طلب التعديل قيد المراجعة', detail: 'هنرد عليك قريبًا، وهتوصلك رسالة أول ما نرد.' };
    case 'approved': {
      const left = remainingText(req.expires_at, now);
      return left
        ? { tone: 'ok', title: 'تمت الموافقة على التعديل', detail: `تقدر تعدّل الطلب خلال ${left}. بعدها هتحتاج طلب جديد.` }
        : { tone: 'no', title: 'انتهت مهلة التعديل', detail: 'تقدر تبعت طلب تعديل جديد.' };
    }
    case 'expired':
      return { tone: 'no', title: 'انتهت مهلة التعديل', detail: 'تقدر تبعت طلب تعديل جديد.' };
    case 'rejected':
      return { tone: 'no', title: 'تعذّرت الموافقة على التعديل', detail: req.decision_note || 'لو حابب تلغي الطلب، تواصل معنا.' };
    case 'used':
      return { tone: 'done', title: 'تم تعديل طلبك', detail: 'التعديل اتسجّل على نفس الطلب.' };
    default:
      return null;
  }
}

/* ── «للإلغاء تواصل معنا» ──────────────────────────────────────────────────── */

/**
 * The button's words (the sentence the owner chose). The customer-service symbol, a person wearing a headset, is drawn before it by each
 * client: the website draws its own SVG (components/SupportIcon), the app uses MaterialCommunityIcons `face-agent`.
 */
export const CANCEL_CONTACT_LABEL = 'للإلغاء تواصل معنا';

/** The message WhatsApp opens with. */
export const cancelMessage = (orderId: string): string => `السلام عليكم، عايز ألغي الطلب رقم ${orderId}`;

/** A WhatsApp number written for wa.me: Latin digits, the country code first (Egypt's 01… becomes 201…). */
function whatsappDigits(phone: string): string | null {
  const digits = normalizePhone(phone).replace(/\D/g, '');
  if (digits.length < 8) return null;
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 11) return `20${digits.slice(1)}`;
  return digits;
}

/**
 * The link behind the cancel button: the shop's WhatsApp link with the message added (a wa.me link, or any other that takes `text`),
 * else its phone number turned into a wa.me link, else null (the button then goes to the contact page).
 */
export function whatsappLink(base: string | null | undefined, phone: string | null | undefined, message: string): string | null {
  const text = encodeURIComponent(message);
  const link = (base ?? '').trim();
  if (/^https:\/\/(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|web\.whatsapp\.com)\b/i.test(link)) {
    const url = link.replace(/[?&]text=[^&]*/i, '');
    return `${url}${url.includes('?') ? '&' : '?'}text=${text}`;
  }
  const digits = phone ? whatsappDigits(phone) : null;
  return digits ? `https://wa.me/${digits}?text=${text}` : null;
}
