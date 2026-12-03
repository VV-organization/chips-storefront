import { createHash } from 'node:crypto';
import { test, expect } from './browser.mjs';

// Hashes of paragraph tags and text from the two VV-188 attachments, revision 27.11.2026.
const documents = [
  { path: '/privacy', link: 'Политика конфиденциальности', sections: 13, lists: 6,
    digest: '611da1c3378b95137c49d72796ca73b6a3c6bf699d54c512f552ec9ad0bfe4dc' },
  { path: '/terms', link: 'Пользовательское соглашение', sections: 12, lists: 7,
    digest: '3fcb8d77c679ab7d5ee3246b21b05555e326c9821dbcd744c34c6d7b0361489b' },
];

test('footer links open the full published editions of both legal documents', async ({ page }) => {
  await page.goto('/');
  for (const doc of documents) {
    const link = page.locator('footer').getByRole('link', {name: doc.link});
    await expect(link).toHaveAttribute('href', doc.path);
    await link.click();
    const article = page.getByRole('article').filter({ has: page.locator('time[datetime="2026-11-27"]') });
    await expect(article.getByRole('heading', {level: 2})).toHaveCount(doc.sections);
    await expect(article.locator('ol')).toHaveCount(doc.lists);
    const text = await article.locator('h1,h2,time,p,li').evaluateAll(nodes =>
      nodes.map(node => node.tagName.toLowerCase() + ' ' + node.innerText).join('\n'));
    expect(createHash('sha256').update(text).digest('hex')).toBe(doc.digest);
  }
});
