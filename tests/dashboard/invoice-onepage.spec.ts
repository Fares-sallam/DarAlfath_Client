import { test, expect, type Page } from '../fixtures';

// The printed invoice is ONE page however big the order, and carries the QR card and the three app badges at the foot. Hermetic: the real
// invoice builder of the dashboard is imported into the dev server's page and fed made-up orders; the HTML it makes is opened in a
// real Chromium and printed to PDF, so the page count is the printer's own, not a guess. Nothing real is read or written.

test.use({ storageState: { cookies: [], origins: [] } });

const TITLES = [
  'كتاب تجريبي الأول للمرحلة الابتدائية', 'مجموعة تجريبية للحروف', 'موسوعة تجريبية', 'سلسلة تجريبية طويلة العنوان للصف الثالث الابتدائي — الجزء الأول والثاني معًا',
  'كتاب قصير', 'دليل المعلم التجريبي لتعليم الخط في المرحلة الإعدادية والثانوية', 'قصص تجريبية للأطفال', 'خط تجريبي',
];

type Spec = { lines: number; rich?: boolean; hostile?: boolean };

function orderOf({ lines, rich = false, hostile = false }: Spec) {
  const item = (i: number) => ({
    id: `i${i}`, product_id: `p${i}`, variant_id: rich ? `v${i}` : null, quantity: 1 + (i % 4), price_per_item: 40 + (i % 7) * 15, discount_per_item: i % 5 === 0 ? 5 : 0, is_digital: i % 6 === 0,
    products: { id: `p${i}`, title: hostile ? `</style><script>window.__pwned=1</script>${TITLES[i % TITLES.length]}` : TITLES[i % TITLES.length], author: 'م', type: 'ورقي' },
    product_variants: rich ? { id: `v${i}`, variant_name: 'غلاف فاخر' } : null,
    order_item_components: rich && i % 9 === 0 ? [{ title: 'ملحق تجريبي', variant_name: 'ملوّن', quantity: 2 }, { title: 'بطاقات تجريبية', variant_name: null, quantity: 1 }] : [],
  });
  return {
    id: 'ORD-20261211-synthetic', status: 'جديد', total_price: 12345, shipping_cost: 45, discount_amount: 30, payment_status: 'معلق',
    created_at: '2026-12-11T10:00:00+00:00', updated_at: '2026-12-11T10:00:00+00:00', notes: rich ? 'ملاحظة تجريبية' : null,
    shipping_address: { name: hostile ? '</style><script>window.__pwned=2</script>' : 'عميل تجريبي', phone: '01000000000', email: 'synthetic@example.com', governorate: 'القاهرة', city: 'مدينة نصر', street: 'شارع تجريبي طويل نسبيًا لاختبار التفاف العنوان', building: '12', floor: '3', apartment: '8', country: 'مصر' },
    order_items: Array.from({ length: lines }, (_, i) => item(i)),
    coupons: { code: 'SYNTH' }, countries: { name: 'مصر', currency_symbol: 'ج.م' },
    payment_methods: { method_name: 'بطاقة ائتمان' }, shipping_companies: { company_name: 'شركة تجريبية' }, tracking_number: 'SYN123456789',
  };
}

/** Builds the invoice HTML with the dashboard's own builder and opens it as a page of the dashboard's origin (so /fonts and /branding load). */
async function openInvoice(page: Page, spec: Spec, shopPhone: string | undefined = '0100 000 0000') {
  // a blank page of the dashboard's origin (not the app itself, which may reload while the dev server is still warming up)
  await page.route('**/__blank', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>x</title>' }));
  await page.goto('/__blank');
  let html = '';
  for (let attempt = 0; ; attempt++) {
    try {
      html = await page.evaluate(async ({ order, phone }) => {
        const mod = await import(/* @vite-ignore */ '/src/lib/invoice.ts');
        return mod.buildInvoiceHtml(order as never, { shopPhone: phone });
      }, { order: orderOf(spec), phone: shopPhone });
      break;
    } catch (e) {
      if (attempt >= 3) throw e; // a cold dev server can answer the first import while it is still optimising its dependencies
      await page.waitForTimeout(1500);
    }
  }
  await page.route('**/__invoice', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto('/__invoice');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300); // the script measures again once the fonts are in
}

const pagesOf = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
const dataset = (page: Page) => page.evaluate(() => ({ ...document.documentElement.dataset }));

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1, height: 1 }); // the print frame the app uses is invisible and has no width: measuring must not depend on the window
});

test('طلب قصير: التصميم زي ما هو (من غير تصغير) وصفحة واحدة بالظبط', async ({ page }) => {
  await openInvoice(page, { lines: 2 });
  expect(await dataset(page)).toMatchObject({ density: '0', scale: '1', fit: 'one-page' });
  await expect(page.locator('.frieze')).toHaveCount(2);
  await expect(page.locator('.frieze.foot')).toBeVisible();
  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  expect(pagesOf(pdf)).toBe(1);
});

for (const lines of [1, 3, 5, 8, 12, 16, 20, 24, 28, 32, 34]) {
  test(`${lines} أصناف (بتفاصيل وأطقم وملاحظات): صفحة واحدة في الـPDF الحقيقي`, async ({ page }) => {
    await openInvoice(page, { lines, rich: true });
    const d = await dataset(page);
    expect(d.fit).toBe('one-page');
    expect(Number(d.scale)).toBeGreaterThanOrEqual(0.72);
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
    expect(pagesOf(pdf)).toBe(1);
    // nothing sticks out of the printable width, on either side
    const box = await page.evaluate(() => {
      const p = document.querySelector('.page')!.getBoundingClientRect();
      const worst = [...document.querySelectorAll('.sheet *')].reduce((m, el) => {
        const r = el.getBoundingClientRect();
        return r.width === 0 ? m : { left: Math.min(m.left, r.left), right: Math.max(m.right, r.right) };
      }, { left: Infinity, right: -Infinity });
      return { pageLeft: p.left, pageRight: p.right, ...worst };
    });
    expect(box.left).toBeGreaterThanOrEqual(box.pageLeft - 1);
    expect(box.right).toBeLessThanOrEqual(box.pageRight + 1);
  });
}

test('الأصناف الأكتر بتدخل تخطيط أضيق خطوة خطوة (التخطيط ما بيرجعش أوسع كل ما الطلب يكبر)', async ({ page }) => {
  let last = -1;
  for (const lines of [1, 4, 7, 10, 14, 20, 30]) {
    await openInvoice(page, { lines, rich: true });
    const d = await dataset(page);
    const strength = Number(d.density) + (1 - Number(d.scale));
    expect(strength).toBeGreaterThanOrEqual(last - 1e-9);
    last = strength;
  }
  expect(last).toBeGreaterThan(1); // the biggest of these needed the densest layout and a shrink
});

test('طلب ضخم جدًا (90 صنف): بيتصغر لأقصى حد مقروء وبعدها بيكمل على صفحة تانية بدل ما يبقى مش مقروء', async ({ page }) => {
  await openInvoice(page, { lines: 90, rich: true });
  const d = await dataset(page);
  expect(d).toMatchObject({ density: '2', scale: '0.72', fit: 'overflow' });
  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  const n = pagesOf(pdf);
  expect(n).toBeGreaterThanOrEqual(2);
  expect(n).toBeLessThanOrEqual(3);
});

test('الصندوق: العنوان، الهاتف، لينك المتجر، كارت الـQR (بتاعنا بالهوية) والبادجات، على اليمين جنب الإجماليات', async ({ page }) => {
  await openInvoice(page, { lines: 2 });
  const box = page.getByTestId('invoice-contact');
  await expect(box).toBeVisible();
  await expect(box.locator('h2')).toHaveText('للاستفسار وخدمة العملاء');
  await expect(page.getByTestId('invoice-contact-phone')).toHaveText('0100 000 0000');
  await expect(page.getByTestId('invoice-contact-site')).toHaveText('darolfath.com/store');
  await expect(box.locator('.ico2')).toHaveCount(2);
  await expect(box.locator('.badge svg.logo')).toHaveCount(3);
  await expect(page.getByTestId('invoice-qrcard')).toContainText('امسح الكود واكتشف إصداراتنا');
  await expect(page.getByTestId('invoice-qrcard')).toContainText('وحمّل التطبيق الخاص بنا');
  await expect(page.getByTestId('invoice-qr')).toHaveAttribute('data-url', 'https://darolfath.com/ar');
  await expect(box.locator('.badge')).toHaveCount(3);
  expect(await box.locator('.badge').evaluateAll((els) => els.map((e) => e.getAttribute('data-store')))).toEqual(['apple', 'google', 'huawei']);
  await expect(box.locator('.badge small')).toHaveText(['Download on the', 'GET IT ON', 'EXPLORE IT ON']);
  await expect(box.locator('.badge b')).toHaveText(['App Store', 'Google Play', 'AppGallery']);
  // the phone comes first (on the right of a right-to-left page), then the store link, then the QR card, then the badges, top to bottom
  const y = async (sel: string) => (await box.locator(sel).first().boundingBox())!.y;
  expect(await y('[data-testid="invoice-contact-phone"]')).toBeLessThan(await y('.qrcard'));
  expect(await y('[data-testid="invoice-contact-site"]')).toBeLessThan(await y('.qrcard'));
  expect(await y('.qrcard')).toBeLessThan(await y('.getapp'));
  expect(await y('.getapp')).toBeLessThan(await y('.badges'));
  const [p, l] = await Promise.all([page.getByTestId('invoice-contact-phone').boundingBox(), page.getByTestId('invoice-contact-site').boundingBox()]);
  if (Math.abs(p!.y - l!.y) < 5) expect(p!.x).toBeGreaterThan(l!.x); // on one line: the phone is on the right
  // on the right of a right-to-left page, beside the totals (which are on the left), and the code is on the left of its card
  const [c, t, qr, txt] = await Promise.all([
    box.boundingBox(), page.locator('.totals').boundingBox(), page.getByTestId('invoice-qr').boundingBox(), page.locator('.qrtext').boundingBox(),
  ]);
  expect(c!.x).toBeGreaterThan(t!.x + t!.width - 1);
  expect(qr!.x + qr!.width).toBeLessThanOrEqual(txt!.x + 1);
  // the card is navy with white words, the code sits on white (a scanner needs dark on light)
  const colours = await page.evaluate(() => {
    const cs = (sel: string) => getComputedStyle(document.querySelector(sel)!);
    return { card: cs('.qrcard').backgroundColor, text: cs('.qrtext b').color, box: cs('.qrbox').backgroundColor };
  });
  expect(colours).toEqual({ card: 'rgb(5, 65, 128)', text: 'rgb(255, 255, 255)', box: 'rgb(255, 255, 255)' });
});

test('كل بادج فيه لوجو شركته جنب اسمه: التفاحة، مثلث جوجل بـ4 ألوان، وزهرة هواوي', async ({ page }) => {
  for (const spec of [{ lines: 2 }, { lines: 30, rich: true }]) {
    await openInvoice(page, spec);
    const info = await page.locator('.badge').evaluateAll((els) => els.map((b) => {
      const logo = b.querySelector('svg.logo')!.getBoundingClientRect();
      const name = b.querySelector('.bt b')!.getBoundingClientRect();
      const box = b.getBoundingClientRect();
      const fills = [...b.querySelectorAll('svg.logo path')].map((p) => getComputedStyle(p).fill);
      return { store: b.getAttribute('data-store'), logoW: logo.width, logoH: logo.height, logoRight: logo.right, nameLeft: name.left, insideBox: logo.left >= box.left && logo.right <= box.right && logo.top >= box.top && logo.bottom <= box.bottom, fills };
    }));
    expect(info.map((i) => i.store)).toEqual(['apple', 'google', 'huawei']);
    for (const i of info) {
      expect(i.logoW, `${i.store} logo width`).toBeGreaterThanOrEqual(9);
      expect(Math.abs(i.logoW - i.logoH)).toBeLessThan(0.5);
      expect(i.logoRight, `${i.store}: the logo is on the left of its name`).toBeLessThanOrEqual(i.nameLeft + 0.5);
      expect(i.insideBox, `${i.store}: the logo is inside its own box`).toBe(true);
    }
    expect(info[0].fills).toEqual(['rgb(17, 17, 17)']);
    expect(new Set(info[1].fills).size).toBe(4);
    expect(info[1].fills).toEqual(['rgb(0, 160, 255)', 'rgb(0, 225, 118)', 'rgb(255, 212, 0)', 'rgb(255, 58, 68)']);
    expect(info[2].fills).toEqual(['rgb(199, 0, 11)']);
  }
});

test('من غير رقم هاتف في إعدادات المتجر: صف الهاتف بيختفي (مفيش رقم متألف) ولينك المتجر والباقي زي ما هم', async ({ page }) => {
  await openInvoice(page, { lines: 2 }, '');
  await expect(page.getByTestId('invoice-contact-phone')).toHaveCount(0);
  await expect(page.getByTestId('invoice-contact-site')).toHaveText('darolfath.com/store');
  await expect(page.locator('.reach .ico2')).toHaveCount(1);
  await expect(page.getByTestId('invoice-qr')).toBeVisible();
  expect((await dataset(page)).fit).toBe('one-page');
});

test('الـQR بتاعنا بالهوية: الصورة بتتحمل فعلًا، وبتفضل بحجمها المطبوع (مش بتصغر مع الصفحة)، ولو المتصفح بيقرا الباركود بيطلع العنوان الصح', async ({ page }) => {
  for (const spec of [{ lines: 2 }, { lines: 12, rich: true }, { lines: 30, rich: true }, { lines: 35, rich: true }]) {
    await openInvoice(page, spec);
    const img = page.locator('[data-testid="invoice-qr"] img.qr');
    await expect(img).toHaveAttribute('src', '/branding/qr-darolfath.svg');
    // really loaded (a missing file would leave a broken picture of zero size)
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    // its real printed size: 24 mm on the normal layout, 22 mm on the tighter one, 20 mm on the tightest, whatever the page zoom is
    const d = await dataset(page);
    const mm = await page.getByTestId('invoice-qr').evaluate((el) => el.getBoundingClientRect().width / 3.7795);
    const want = d.density === '0' ? 24 : d.density === '1' ? 22 : 20;
    expect(Math.abs(mm - want), `${spec.lines} lines: density ${d.density}, scale ${d.scale}: ${mm.toFixed(2)} mm`).toBeLessThan(0.3);
    // and it is square and inside the page
    const sq = await page.getByTestId('invoice-qr').boundingBox();
    expect(Math.abs(sq!.width - sq!.height)).toBeLessThan(0.6);
    // a real decoder, where the browser has one (Chromium on macOS, Android, ChromeOS): drawn at its printed size at 300 dpi it reads the address
    const read = await img.evaluate(async (el: HTMLImageElement, mmSize: number) => {
      const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect(i: ImageBitmapSource): Promise<{ rawValue: string }[]> } }).BarcodeDetector;
      if (!BD) return 'no-detector';
      const px = Math.round((mmSize / 25.4) * 300);
      const c = document.createElement('canvas'); c.width = px; c.height = px;
      c.getContext('2d')!.drawImage(el, 0, 0, px, px);
      const found = await new BD({ formats: ['qr_code'] }).detect(c);
      return found[0]?.rawValue ?? 'nothing-found';
    }, want);
    if (read !== 'no-detector') expect(read).toBe('https://darolfath.com/ar');
  }
});

test('محتوى عدائي (وسوم وسكربت في الاسم والعناوين) ما بيشتغلش وما بيبوظش الصفحة', async ({ page }) => {
  await openInvoice(page, { lines: 6, hostile: true });
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(await page.locator('.sheet script').count()).toBe(0);
  expect((await dataset(page)).fit).toBe('one-page');
  await expect(page.getByTestId('invoice-qr')).toBeVisible();
});

test('قبل الطباعة بيقيس تاني: لو المحتوى كبر بعد التحميل بيدخل تخطيط أضيق، ولو صغر بيرجع للتصميم الأصلي', async ({ page }) => {
  await openInvoice(page, { lines: 2 });
  expect(await dataset(page)).toMatchObject({ density: '0', scale: '1' });
  await page.evaluate(() => {
    const body = document.querySelector('table tbody')!;
    const row = body.querySelector('tr')!;
    for (let i = 0; i < 22; i++) body.appendChild(row.cloneNode(true));
    window.dispatchEvent(new Event('beforeprint'));
  });
  const grown = await dataset(page);
  expect(Number(grown.density)).toBeGreaterThanOrEqual(1);
  expect(grown.fit).toBe('one-page');
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('table tbody tr')];
    rows.slice(2).forEach((r) => r.remove());
    window.dispatchEvent(new Event('beforeprint'));
  });
  expect(await dataset(page)).toMatchObject({ density: '0', scale: '1', fit: 'one-page' });
});

test('نفس النتيجة بشاشة عادية (مش بإطار طباعة مخفي بعرض صفر)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openInvoice(page, { lines: 20, rich: true });
  const wide = await dataset(page);
  await page.setViewportSize({ width: 1, height: 1 });
  await openInvoice(page, { lines: 20, rich: true });
  const tiny = await dataset(page);
  expect(wide).toEqual(tiny);
  expect(wide.fit).toBe('one-page');
});
