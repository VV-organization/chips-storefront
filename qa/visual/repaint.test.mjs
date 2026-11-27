import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { compare } from './compare.mjs';
import { repaint } from './repaint.mjs';

test('one permanent changed pixel remains in both native viewport captures after paint invalidation', async () => {
  const browser = await chromium.launch();
  try {
    async function capture(color) {
      const page = await browser.newPage({ viewport: { width: 48, height: 48 }, deviceScaleFactor: 1 });
      await page.setContent('<style>body{margin:0;background:white}i{position:absolute;top:20px;left:14px;width:1px;height:1px;background:' + color + '}</style><i></i>');
      const original = await page.screenshot();
      await repaint(page);
      const fresh = await page.screenshot();
      await page.close();
      return [original, fresh];
    }
    const [old, changed] = await Promise.all([capture('black'), capture('red')]);
    const empty = { nodes: {}, styles: [], order: {}, animations: [], base: {}, pseudoBounds: {} };
    for (const i of [0, 1]) assert.equal(compare(empty, empty, old[i], changed[i], [], true).report.pixels, 1);
  } finally {
    await browser.close();
  }
});
