import { test, expect } from '../fixtures';

test('mobile hero swipes, rotates, and keeps image links tappable', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();

  await page.route('**/rest/v1/home_hero_slides*', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify([
      { id: 'slide-1', image_url: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"/>', image_url_mobile: null, image_url_dark: null, image_url_mobile_dark: null, title: 'First', link_url: '/books', sort_order: 0 },
      { id: 'slide-2', image_url: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"/>', image_url_mobile: null, image_url_dark: null, image_url_mobile_dark: null, title: 'Second', link_url: null, sort_order: 1 },
    ]),
  }));

  await page.clock.install();
  await page.goto('/');
  const dots = page.locator('.home-hero-panel__dot');
  await expect(dots).toHaveCount(2);
  await expect(dots.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'الصورة التالية' })).toBeVisible();

  const stage = page.locator('.home-hero-panel__stage');
  await stage.evaluate((element) => {
    const start = new Touch({ identifier: 1, target: element, clientX: 300, clientY: 100 });
    const end = new Touch({ identifier: 1, target: element, clientX: 100, clientY: 105 });
    element.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [start], changedTouches: [start] }));
    element.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [end] }));
    (element.querySelector('a') as HTMLAnchorElement).click();
  });
  await page.clock.runFor(450);
  await expect(dots.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL('/');

  await page.clock.runFor(5_500);
  await expect(dots.nth(0)).toHaveAttribute('aria-selected', 'true');
  await page.locator('.home-hero-panel__viewport').tap();
  await expect(page).toHaveURL(/\/books$/);
  await context.close();
});
