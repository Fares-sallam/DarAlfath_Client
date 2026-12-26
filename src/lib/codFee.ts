/**
 * «رسوم تحصيل»: نسبة تُضاف على الدفع عند الاستلام من إجمالي الطلب (بعد الخصم وشامل الشحن).
 * النسبة إعداد على وسيلة الدفع نفسها (payment_methods.config.fee_percent): من غيرها مفيش رسوم.
 * الرقم المعتمد بتحسبه قاعدة البيانات (نفس التقريب لأقرب قرش)، وده للعرض قبل تأكيد الطلب.
 */
export const COLLECTION_FEE_NAME = 'رسوم تحصيل';

export function feePercentOf(method: { config?: Record<string, unknown> | null } | null | undefined): number {
  const percent = Number(method?.config?.fee_percent);
  return Number.isFinite(percent) && percent > 0 ? percent : 0;
}

export function collectionFee(total: number, percent: number): number {
  return percent > 0 && total > 0 ? Math.round(total * percent + 1e-9) / 100 : 0;
}

export const feePercentLabel = (percent: number) => `${percent.toLocaleString('ar-EG')}٪`;
