import { test, expect } from '@playwright/test';
import { policySections } from '../../src/data/policies';

// Huawei AppGallery (rule 7.1) rejected the app because the privacy policy
// did not name the developer. The policy must keep naming the app and the
// developer that publishes it.
test('privacy policy names the app, the developer and a contact', () => {
  const privacy = policySections.find((section) => section.id === 'privacy');
  expect(privacy).toBeTruthy();
  const text = JSON.stringify(privacy);
  expect(text).toContain('دار الفتح للنشر والتوزيع');
  expect(text).toContain('Dar Al-Fath');
  expect(text).toContain('info@daralfath.com');
});
