import { test, expect } from '@playwright/test';
import { EGYPT_GOVERNORATES, EGYPT_REGIONS } from '../../src/data/egyptRegions';

// The governorates and the cities / markaz / districts the checkout offers under them (the data file shared with the app): a city must
// never be offered under the wrong governorate. Pure data, no browser.

// as the shipping price list (shipping_rates) and the orders spell them: the price is looked up by this exact name
const SHIPPING_GOVERNORATES = [
  'أسوان', 'أسيوط', 'الأقصر', 'الإسكندرية', 'الإسماعيلية', 'البحر الأحمر', 'البحيرة', 'الجيزة', 'الدقهلية', 'السويس', 'الشرقية', 'الغربية',
  'الفيوم', 'القاهرة', 'القليوبية', 'المنوفية', 'المنيا', 'الوادي الجديد', 'بني سويف', 'بورسعيد', 'جنوب سيناء', 'دمياط', 'سوهاج', 'شمال سيناء',
  'قنا', 'كفر الشيخ', 'مطروح',
];

// real places that share a name across two governorates
const REAL_HOMONYMS: Record<string, string[]> = {
  'الجمالية': ['القاهرة', 'الدقهلية'],
  'المطرية': ['القاهرة', 'الدقهلية'],
  'دار السلام': ['القاهرة', 'سوهاج'],
  'الإبراهيمية': ['الإسكندرية', 'الشرقية'],
};

const govsOf = (city: string) => EGYPT_GOVERNORATES.filter((g) => EGYPT_REGIONS[g].includes(city));

test('المحافظات هي الـ 27 اللي في أسعار الشحن بنفس الأسماء، بترتيب البريد المصري', () => {
  expect(EGYPT_GOVERNORATES).toHaveLength(27);
  expect([...EGYPT_GOVERNORATES].sort()).toEqual([...SHIPPING_GOVERNORATES].sort());
  expect(EGYPT_GOVERNORATES.slice(0, 3)).toEqual(['القاهرة', 'الجيزة', 'الإسكندرية']);
  expect(EGYPT_GOVERNORATES.slice(-3)).toEqual(['مطروح', 'شمال سيناء', 'جنوب سيناء']);
});

test('كل محافظة فيها مدن من غير تكرار، والاسم الواحد في محافظة واحدة إلا الأماكن الحقيقية اللي بنفس الاسم', () => {
  const where = new Map<string, string[]>();
  for (const gov of EGYPT_GOVERNORATES) {
    const list = EGYPT_REGIONS[gov];
    expect(list.length, gov).toBeGreaterThanOrEqual(5);
    expect(new Set(list).size, `${gov} فيها اسم مكرر`).toBe(list.length);
    for (const city of list) {
      expect(city, `${gov}: "${city}"`).toBe(city.trim());
      where.set(city, [...(where.get(city) ?? []), gov]);
    }
  }
  expect(Object.fromEntries([...where].filter(([, govs]) => govs.length > 1))).toEqual(REAL_HOMONYMS);
});

test('الغلطات اللي كانت في القوايم القديمة اتصلحت', () => {
  expect(govsOf('مينوف')).toEqual([]);          // كانت مكتوبة «مينوف» والمفروض «منوف»
  expect(govsOf('منوف')).toEqual(['المنوفية']);
  expect(govsOf('هيهيا')).toEqual([]);          // «ههيا»
  expect(govsOf('ههيا')).toEqual(['الشرقية']);
  expect(govsOf('بهارية')).toEqual([]);         // الواحات البحرية تبع الجيزة، مش الوادي الجديد
  expect(govsOf('الواحات البحرية')).toEqual(['الجيزة']);
  expect(govsOf('الأقصر (قنا)')).toEqual([]);   // مدينة تبع الأقصر كانت تحت قنا
  expect(govsOf('برج البرلس')).toEqual([]);
  expect(govsOf('البرلس')).toEqual(['كفر الشيخ']);
  // مدن جديدة كانت في المحافظة الغلط
  expect(govsOf('الشيخ زايد')).toEqual(['الجيزة']);
  expect(govsOf('6 أكتوبر')).toEqual(['الجيزة']);
  expect(govsOf('العبور')).toEqual(['القليوبية']);
  expect(govsOf('العاشر من رمضان')).toEqual(['الشرقية']);
  expect(govsOf('السادات')).toEqual(['المنوفية']);
  expect(govsOf('المرج')).toEqual(['القاهرة']);
  expect(govsOf('الخصوص')).toEqual(['القليوبية']);
  expect(govsOf('وادي النطرون')).toEqual(['البحيرة']);
  expect(govsOf('الشروق')).toEqual(['القاهرة']);
  expect(govsOf('التجمع الخامس')).toEqual(['القاهرة']);
  expect(govsOf('العين السخنة')).toEqual(['السويس']);
  expect(govsOf('رأس البر')).toEqual(['دمياط']);
  // والمحافظة نفسها مش مدينة في محافظة تانية
  for (const gov of EGYPT_GOVERNORATES) {
    for (const city of EGYPT_REGIONS[gov]) if (EGYPT_GOVERNORATES.includes(city)) expect(city, `${city} تحت ${gov}`).toBe(gov);
  }
});

test('اختبارات الدفع بتلاقي اللي بتختاره: القاهرة ← مدينة نصر، والجيزة', () => {
  expect(EGYPT_REGIONS['القاهرة']).toContain('مدينة نصر');
  expect(EGYPT_REGIONS['الجيزة'].length).toBeGreaterThan(0);
});
