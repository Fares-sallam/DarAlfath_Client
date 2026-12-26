// The order emails' HTML (customer copy and admin copy), kept apart from the function so it can be rendered and tested on its own.
//
// Mail apps on phones (Gmail's app above all) ignore flexbox, so every «label on one side, value on the other» row is a TABLE row:
// that is what keeps «الإجمالي الفرعي … ١٬٨٥٠ ج.م» and «رقم الطلب … [الدفع عند الاستلام]» side by side on a phone.

export function formatMoney(n: number, currency = 'ج.م'): string {
  const value = Number(n || 0);
  return `${value.toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency}`;
}

export function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export type OrderItem = {
  product_title: string;
  variant_name:  string;
  quantity:      number;
  price_per_item: number;
};

export type OrderData = {
  id:             string;
  total_price:    number;
  shipping_cost:  number;
  discount_amount: number;
  /** «رسوم تحصيل» (cash on delivery), already inside total_price */
  cod_fee?:       number;
  payment_status: string;
  payment_method_name: string;
  customer_name:  string;
  customer_email: string;
  customer_phone: string;
  shipping_address_full: string;
  items:          OrderItem[];
  currency:       string;
  is_paid:        boolean;
};

export type EmailUrls = { siteUrl: string; dashboardUrl: string };

/** One row of the totals box: the label on the right (Arabic reading side), the amount on the left. */
function totalRow(label: string, value: string, opts: { color?: string; first?: boolean; last?: boolean; strong?: boolean } = {}): string {
  const color = opts.color ?? '#475569';
  const top = opts.first ? 16 : opts.strong ? 12 : 6;
  const bottom = opts.last ? 16 : 6;
  const strong = opts.strong ? 'font-weight:700;font-size:17px;border-top:2px dashed #cbd5e1;' : '';
  return `
      <tr>
        <td align="right" style="padding:${top}px 16px ${bottom}px;color:${color};text-align:right;${strong}">${label}</td>
        <td align="left" style="padding:${top}px 16px ${bottom}px;color:${color};text-align:left;white-space:nowrap;${strong}">${value}</td>
      </tr>`;
}

export function buildEmailHtml(order: OrderData, audience: 'customer' | 'admin', urls: EmailUrls): string {
  const subtotal = order.items.reduce((s, i) => s + i.price_per_item * i.quantity, 0);
  const paidBadge = order.is_paid
    ? '<span style="background:#dcfce7;color:#166534;padding:4px 10px;border-radius:12px;font-size:13px;white-space:nowrap">✓ تم الدفع</span>'
    : '<span style="background:#fef3c7;color:#92400e;padding:4px 10px;border-radius:12px;font-size:13px;white-space:nowrap">الدفع عند الاستلام</span>';

  const headerText = audience === 'customer'
    ? (order.is_paid ? 'شكراً لطلبك! تم تأكيد دفعتك' : 'شكراً لطلبك! تم استلامه')
    : 'طلب جديد من العميل';

  const introText = audience === 'customer'
    ? (order.is_paid
        ? `أهلاً ${escapeHtml(order.customer_name)},<br>تم استلام دفعتك بنجاح وسنبدأ تجهيز طلبك قريباً.`
        : `أهلاً ${escapeHtml(order.customer_name)},<br>استلمنا طلبك وسنتواصل معك قبل التوصيل.`)
    : `وصل طلب جديد من <strong>${escapeHtml(order.customer_name)}</strong> (${escapeHtml(order.customer_email)})`;

  const itemsRows = order.items.map((it) => `
    <tr>
      <td style="padding:12px 6px;border-bottom:1px solid #f1f5f9;text-align:right">
        <strong>${escapeHtml(it.product_title)}</strong>
        <div style="color:#64748b;font-size:13px;margin-top:2px">${escapeHtml(it.variant_name)}</div>
      </td>
      <td style="padding:12px 6px;border-bottom:1px solid #f1f5f9;text-align:center;width:44px">${it.quantity}</td>
      <td style="padding:12px 6px;border-bottom:1px solid #f1f5f9;text-align:left;width:90px;white-space:nowrap">
        ${formatMoney(it.price_per_item * it.quantity, order.currency)}
      </td>
    </tr>
  `).join('');

  const hasDiscount = order.discount_amount > 0;
  const totals = [
    totalRow('الإجمالي الفرعي', formatMoney(subtotal, order.currency), { first: true }),
    hasDiscount ? totalRow('الخصم', `- ${formatMoney(order.discount_amount, order.currency)}`, { color: '#16a34a' }) : '',
    totalRow('الشحن', order.shipping_cost > 0 ? formatMoney(order.shipping_cost, order.currency) : 'مجاني'),
    Number(order.cod_fee) > 0 ? totalRow('رسوم تحصيل', formatMoney(Number(order.cod_fee), order.currency)) : '',
    totalRow('الإجمالي النهائي', formatMoney(order.total_price, order.currency), { strong: true, last: true, color: '#0f172a' }),
  ].join('');

  return `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(headerText)}</title>
</head>
<body dir="rtl" style="margin:0;padding:0;background:#f8fafc;font-family:'Cairo','Segoe UI',Tahoma,sans-serif;color:#0f172a;direction:rtl;text-align:right">
<div dir="rtl" style="max-width:600px;margin:0 auto;padding:24px 12px;direction:rtl;text-align:right">

  <!-- Header -->
  <div style="background:#1e40af;background-image:linear-gradient(135deg,#1e3a8a 0%,#1e40af 100%);color:white;padding:28px 24px;border-radius:16px 16px 0 0;text-align:center">
    <h1 style="margin:0 0 8px;font-size:22px">دار الفتح للنشر والتوزيع</h1>
    <p style="margin:0;opacity:.9;font-size:14px">${escapeHtml(headerText)}</p>
  </div>

  <!-- Body -->
  <div style="background:white;padding:24px 16px;border:1px solid #e2e8f0">
    <p style="margin:0 0 16px;line-height:1.7;color:#334155">${introText}</p>

    <!-- Order number (right) and payment badge (left), side by side -->
    <table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#f8fafc;border-radius:12px;margin:20px 0">
      <tr>
        <td align="right" style="padding:14px 12px;text-align:right;vertical-align:middle">
          <div style="font-size:12px;color:#64748b">رقم الطلب</div>
          <div style="font-weight:700;font-family:monospace;font-size:13px;margin-top:2px;white-space:nowrap">${escapeHtml(order.id)}</div>
        </td>
        <td align="left" style="padding:14px 12px;text-align:left;vertical-align:middle;white-space:nowrap">${paidBadge}</td>
      </tr>
    </table>

    <!-- Items -->
    <table dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin:20px 0">
      <thead>
        <tr style="background:#f8fafc">
          <th style="padding:10px 6px;text-align:right;font-size:13px;color:#475569">المنتج</th>
          <th style="padding:10px 6px;text-align:center;font-size:13px;color:#475569;width:44px">الكمية</th>
          <th style="padding:10px 6px;text-align:left;font-size:13px;color:#475569;width:90px">السعر</th>
        </tr>
      </thead>
      <tbody>
        ${itemsRows}
      </tbody>
    </table>

    <!-- Totals: label on the right, amount on the left -->
    <table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#f8fafc;border-radius:12px;margin-top:20px">
      ${totals}
    </table>

    <!-- Customer info (admin only) -->
    ${audience === 'admin' ? `
    <div style="background:#fef3c7;border-radius:12px;padding:16px;margin-top:20px;border:1px solid #fde68a">
      <h3 style="margin:0 0 12px;font-size:14px;color:#92400e">بيانات العميل</h3>
      <div style="font-size:13px;line-height:1.8;color:#451a03">
        <div><strong>الاسم:</strong> ${escapeHtml(order.customer_name)}</div>
        <div><strong>الإيميل:</strong> ${escapeHtml(order.customer_email)}</div>
        <div><strong>الهاتف:</strong> ${escapeHtml(order.customer_phone)}</div>
        <div><strong>العنوان:</strong> ${escapeHtml(order.shipping_address_full)}</div>
        <div style="margin-top:8px;padding-top:8px;border-top:1px solid #fde68a">
          <strong>طريقة الدفع:</strong> ${escapeHtml(order.payment_method_name)}
        </div>
      </div>
    </div>` : ''}

    <!-- CTA -->
    ${audience === 'customer' ? `
    <div style="text-align:center;margin-top:24px">
      <a href="${urls.siteUrl}/store/account/orders" style="display:inline-block;background:#1e40af;color:white;padding:12px 28px;border-radius:12px;text-decoration:none;font-weight:600">
        عرض طلباتي
      </a>
    </div>` : `
    <div style="text-align:center;margin-top:24px">
      <a href="${urls.dashboardUrl}/orders" style="display:inline-block;background:#1e40af;color:white;padding:12px 28px;border-radius:12px;text-decoration:none;font-weight:600">
        فتح الطلب في لوحة التحكم
      </a>
    </div>`}
  </div>

  <!-- Footer -->
  <div style="text-align:center;padding:20px;color:#64748b;font-size:12px;background:white;border-radius:0 0 16px 16px;border:1px solid #e2e8f0;border-top:none">
    <p style="margin:0">دار الفتح للنشر والتوزيع — ${new Date().getFullYear()}</p>
  </div>

</div>
</body>
</html>`;
}
