import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const SOLUTION = readFileSync(new URL('../python/solutions/tree.py', import.meta.url), 'utf8');
const STARTER = readFileSync(new URL('../python/starters/build.py', import.meta.url), 'utf8');

async function runBatch(page: Page, source: string, trials: number): Promise<number> {
  await page.locator('#student-code').fill(source);
  await page.locator('#student-trials').fill(String(trials));
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 240_000 });
  await expect(page.locator('#student-completed')).toHaveText(String(trials));
  return Number(await page.locator('#student-wins').textContent());
}

test.describe('Python Circuit Gate parity-build Challenge', () => {
  test.setTimeout(400_000);

  test('uses the shared panel with the exact entry callout and loads Python lazily', async ({ page }) => {
    const pyodide: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/pyodide/')) pyodide.push(r.url());
    });
    await page.goto('.');
    await expect(page.locator('.cl-hero + .challenge-callout a')).toHaveText(
      '🎯 Challenge — write your own attack in Python and measure it →',
    );
    await page.locator('.challenge-callout a').click();
    await expect(page).toHaveURL(/#challenge$/);
    await expect(page.locator('#challenge h2').first()).toHaveText('Challenge');
    await expect(page.locator('.challenge-kind')).toHaveText('Build');
    await expect(page.locator('.challenge-level')).toHaveText('Advanced');
    await expect(page.locator('#student-code')).toHaveValue(/^def build_input\(\) -> bytes:/);
    await expect(page.locator('#student-python-kit a')).toHaveAttribute('href', 'circuit-gate-python-kit.zip');
    expect(pyodide).toEqual([]);
  });

  test('the balanced tree wins every trial; the starter computes parity and loses every trial', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./#challenge');
    expect(await runBatch(page, SOLUTION, 10)).toBe(10);
    const firstId = await page.locator('#student-state').getAttribute('data-run-id');
    await page.locator('#student-code').dispatchEvent('input');
    await expect(page.locator('#student-state')).toHaveAttribute('data-run-id', firstId!);
    expect(await runBatch(page, STARTER, 10)).toBe(0);
    await page.locator('#student-code').fill('def build_input() -> bytes:\n    return [3, 0, 1]\n');
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'retired');
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 240_000 });
    await expect(page.locator('#student-state')).toContainText('must return bytes');
  });

  test('Challenge and Further reading have zero axe violations', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./#challenge');
    await expect(page.locator('#student-code')).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
