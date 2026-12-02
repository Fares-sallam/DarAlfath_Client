// Renders the abandoned-cart email's four pictures (PNG: mail programs such as Gmail and Outlook do not show SVG) from the brand's own
// SVG files (see supabase/functions/_shared/cartReminderEmail.ts for how they are used):
//   LIGHT look, TRANSPARENT:  public/branding/email-logo.png (1080×334, the lockup with a thin white outline) and
//                             public/patterns/email-frieze.png (1200×60, one row of crescents)
//   DARK look, OPAQUE navy:   public/branding/email-header.png (1200×340, the night lockup over the frieze) and
//                             public/patterns/email-band.png (1200×60)
// usage, from the repo root:  PW_CHROMIUM="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node scripts/render-email-assets.mjs [navy]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const NAVY = process.argv[2] || '#054180';
const OUTLINE_UNITS = 22;   // thickness of the lockup's white outline, in the SVG's own units (about 1.8 px when the picture is shown)
const file = (p) => pathToFileURL(path.join(root, p)).href;
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage({ deviceScaleFactor: 1 });
const tmp = path.join(root, '_email-asset.html');
const show = async (html, w, h, out) => {
  fs.writeFileSync(tmp, html);
  await page.setViewportSize({ width: w, height: h });
  await page.goto(pathToFileURL(tmp).href);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(root, out), clip: { x: 0, y: 0, width: w, height: h }, omitBackground: true });
};
const clear = 'html,body{margin:0;background:transparent}';
const frieze = (pattern, h) => `background:url('${file(pattern)}') repeat-x center top / auto ${h * 3}px`;

// LIGHT: the day lockup, outlined in white (invisible on white, readable when a mail program turns the card dark)
const outlined = path.join(root, '_email-logo-outlined.svg');
fs.writeFileSync(outlined, fs.readFileSync(path.join(root, 'public/branding/logo-horizontal.svg'), 'utf8')
  .replace('</style>', `[class^="cls-"]{stroke:#fff;stroke-width:${OUTLINE_UNITS}px;stroke-linejoin:round;paint-order:stroke fill}</style>`));
await show(`<html><body><style>${clear}</style><div style="width:1080px;height:334px;display:flex;align-items:center;justify-content:center"><img src="${pathToFileURL(outlined).href}" width="960" style="display:block"></div></body></html>`, 1080, 334, 'public/branding/email-logo.png');
await show(`<html><body><style>${clear}</style><div style="width:1200px;height:60px;${frieze('public/patterns/brand-pattern.svg', 60)}"></div></body></html>`, 1200, 60, 'public/patterns/email-frieze.png');

// DARK: opaque navy, the night lockup (mint, teal, green) and the night frieze
await show(`<html><body style="margin:0;background:${NAVY}"><div style="position:relative;width:1200px;height:340px;background:${NAVY}">
  <div style="position:absolute;left:0;right:0;top:0;height:268px;display:flex;align-items:center;justify-content:center"><img src="${file('public/branding/logo-horizontal-dark.svg')}" width="800" style="display:block"></div>
  <div style="position:absolute;left:0;right:0;bottom:0;height:60px;${frieze('public/patterns/brand-pattern-night.svg', 60)}"></div>
</div></body></html>`, 1200, 340, 'public/branding/email-header.png');
await show(`<html><body style="margin:0;background:${NAVY}"><div style="width:1200px;height:60px;background-color:${NAVY};${frieze('public/patterns/brand-pattern-night.svg', 60)}"></div></body></html>`, 1200, 60, 'public/patterns/email-band.png');

fs.rmSync(tmp, { force: true });
fs.rmSync(outlined, { force: true });
await browser.close();
console.log('done');
