import { expect, test } from '@playwright/test';

// Order of first citation down the page.
const EXPECTED = [
  'https://doi.org/10.1007/978-3-642-55220-5_30',
  'https://doi.org/10.1007/978-3-642-13190-5_28',
  'https://doi.org/10.1007/978-3-642-29011-4_41',
  'https://doi.org/10.1145/1374376.1374407',
  'https://doi.org/10.1007/11761679_17',
  'https://doi.org/10.1145/2554797.2554799',
  'https://eprint.iacr.org/2013/337',
  'https://doi.org/10.1515/jmc-2015-0016',
] as const;

test('Further reading is visible outside main with pinned sources and matching link text', async ({ page }) => {
  await page.goto('.');
  const section = page.locator('#further-reading');
  await expect(section).toBeVisible();
  await expect(page.locator('main #further-reading')).toHaveCount(0);
  await expect(section.getByRole('heading', { name: 'Further reading' })).toBeVisible();
  await expect(section.locator('li')).toHaveCount(8);
  expect(
    await section.locator('li > a').evaluateAll((links) => links.map((l) => (l as HTMLAnchorElement).href)),
  ).toEqual(EXPECTED);
  for (const link of await section.locator('a[href^="https://doi.org/"]').all()) {
    const href = await link.getAttribute('href');
    await expect(link).toHaveText(`doi:${href!.replace('https://doi.org/', '')}`);
  }
  // GVW13 is cited in the version that was read, with the published DOIs named.
  await expect(section).toContainText('doi:10.1145/2488608.2488677');
  await expect(section).toContainText('doi:10.1145/2824233');
});
