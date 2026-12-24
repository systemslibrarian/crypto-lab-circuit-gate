import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const SOLUTION = readFileSync(new URL('../python/solutions/tree.py', import.meta.url), 'utf8');
const STARTER = readFileSync(new URL('../python/starters/build.py', import.meta.url), 'utf8');
const DECISIONS = JSON.parse(readFileSync(new URL('../python/fixtures/decisions.json', import.meta.url), 'utf8')) as {
  results: Record<'won' | 'too_much_noise' | 'wrong_policy', { title: string }>;
  circuits: { bytes: number[]; accepted_odd: number; accepted_even: number }[];
};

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
    await expect(page.locator('#student-trial')).toContainText(DECISIONS.results.won.title);
    await expect(page.locator('#student-trial')).toContainText('Depth 2; worst decryption noise');
    const firstId = await page.locator('#student-state').getAttribute('data-run-id');
    await page.locator('#student-code').dispatchEvent('input');
    await expect(page.locator('#student-state')).toHaveAttribute('data-run-id', firstId!);
    expect(await runBatch(page, STARTER, 10)).toBe(0);
    await expect(page.locator('#student-trial')).toContainText(DECISIONS.results.too_much_noise.title);
    await expect(page.locator('#student-trial')).toContainText('Depth 3; worst decryption noise');
    await page.locator('#student-code').fill('def build_input() -> bytes:\n    return [3, 0, 1]\n');
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'retired');
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 240_000 });
    await expect(page.locator('#student-state')).toContainText('must return bytes');
  });

  test('a policy that accepts everyone loses, and the panel does not give the answer away', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./#challenge');
    await expect(page.locator('#student-card')).toContainText('do you expect to keep the noise under q/4');
    await expect(page.locator('#student-card')).not.toContainText('balanced tree');
    const all = DECISIONS.circuits.find((c) => c.accepted_odd === 8 && c.accepted_even === 8)!;
    expect(await runBatch(page, `def build_input() -> bytes:\n    return bytes([${all.bytes.join(', ')}])\n`, 10)).toBe(0);
    await expect(page.locator('#student-trial')).toContainText(DECISIONS.results.wrong_policy.title);
    await expect(page.locator('#student-trial')).toContainText('accepts 8 of the 8 odd-parity vectors and 8 of the 8 even-parity vectors');
  });

  test('Challenge and Further reading have zero axe violations', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./#challenge');
    await expect(page.locator('#student-code')).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
