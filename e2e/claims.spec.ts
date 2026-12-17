import { expect, test, type Page } from '@playwright/test';
import { assertThisLab } from './identity';

/**
 * The claims suite: does the page tell the truth? Expected values are
 * computed here from the page's own inputs and the papers' definitions, never
 * imported from the lab.
 */
const M = 112;
const Q = 2 ** 26;
const QUARTER = Q / 4;

async function open(page: Page): Promise<void> {
  page.setDefaultTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await assertThisLab(page, '.');
}

const num = async (page: Page, sel: string): Promise<number> =>
  Number((await page.locator(sel).first().textContent())!.replace(/[^0-9-]/g, ''));

function entries(text: string): number[] {
  return text
    .replace('…', '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .map(Number);
}

test.describe('Exhibit 1: attributes become matrices', () => {
  test('shapes follow BGG+14 §4.4, and each piece sits on its own bit', async ({ page }) => {
    await open(page);
    await page.locator('#attributes-run').click();
    const r = page.locator('#attributes-result');
    await expect(r.locator('[data-field="h-shape"]')).toHaveText(`4 × ${5 * M}`); // (A | x1G+B1 | ... | x4G+B4)
    await expect(r.locator('[data-field="ct-entries"]')).toHaveText(String(6 * M)); // (ell + 2) m
    await expect(r.locator('[data-verdict="pieces-commit"]')).toHaveAttribute('data-tone', 'ok');
    for (const i of [1, 2, 3, 4]) expect(await num(page, `[data-field="right-${i}"]`)).toBeLessThan(QUARTER / 64);
    await expect(r).toContainText('security proof needs the noise in exactly this shape');
  });
  test('retirement and the no-op guard', async ({ page }) => {
    await open(page);
    await page.locator('#attributes-run').click();
    const r = page.locator('#attributes-result');
    await expect(r.locator('[data-verdict="pieces-commit"]')).toBeVisible();
    await page.locator('#at-x1').check(); // already checked: no change
    await expect(r.locator('[data-verdict="pieces-commit"]')).toBeVisible();
    await page.locator('#at-x2').check();
    await expect(r.locator('.retired')).toContainText('Press Encrypt under these attributes');
  });
});

test.describe('Exhibit 2: one gate, both sides', () => {
  for (const op of ['mul', 'add'] as const) {
    test(`${op}: Eval_pk and Eval_ct agree, and the value is the gate of the chosen bits`, async ({ page }) => {
      await open(page);
      await page.locator('#gt-op').selectOption(op);
      for (const [a, b, xs] of [
        ['0', '1', [1, 1, 0, 0]],
        ['2', '3', [0, 0, 1, 0]],
        ['1', '3', [1, 0, 1, 1]],
      ] as const) {
        await page.locator('#gt-a').selectOption(a);
        await page.locator('#gt-b').selectOption(b);
        for (const [i, v] of xs.entries()) await page.locator(`#gt-x${i + 1}`).setChecked(v === 1);
        await page.locator('#gate-run').click();
        const r = page.locator('#gate-result');
        await expect(r.locator('[data-verdict="pk-ct-agree"]')).toHaveAttribute('data-tone', 'ok');
        await expect(r.locator('[data-verdict="homomorphism"]')).toHaveAttribute('data-tone', 'ok');
        const va = xs[Number(a)]!;
        const vb = xs[Number(b)]!;
        await expect(r.locator('[data-field="gate-value"]')).toHaveText(String(op === 'mul' ? va * vb : va + vb));
        if (op === 'add') {
          // Addition adds the noise: the output is at most the sum of the inputs'.
          const n = await num(page, '[data-field="noise-g"]');
          expect(n).toBeLessThanOrEqual((await num(page, '[data-field="noise-a"]')) + (await num(page, '[data-field="noise-b"]')));
        }
      }
    });
  }
  test('refuses the same attribute twice', async ({ page }) => {
    await open(page);
    await page.locator('#gt-b').selectOption('0');
    await page.locator('#gate-run').click();
    await expect(page.locator('#gate-result .input-error')).toContainText('two different attributes');
  });
});

/** Truth sets written by hand from each preset's meaning, as x1x2x3x4 strings. */
const ALL = Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].map((b) => (i >> b) & 1));
const set = (p: (x: number[]) => boolean): string => ALL.filter(p).map((x) => x.join('')).join(' ') || 'none';
const PRESET_TRUTH: [string, string, number][] = [
  ['two-of-two', set((x) => x[0] === 1 && x[1] === 1), 1],
  ['either-pair', set((x) => (x[0]! & x[1]!) === 1 || (x[2]! & x[3]!) === 1), 2],
  ['not-x4', set((x) => x[0] === 1 && x[3] === 0), 1],
  ['parity', set((x) => x.reduce((s, v) => s + v, 0) % 2 === 1), 2],
  ['everyone', set(() => true), 0],
  ['no-one', 'none', 1],
];

test.describe('Exhibit 3: a policy, a key, the key equation', () => {
  test('every preset: truth set, depth, (A | B_f) R_f = D, key shape 2m x m', async ({ page }) => {
    test.setTimeout(300_000);
    await open(page);
    for (const [preset, truth, depth] of PRESET_TRUTH) {
      await page.locator('#pol-preset').selectOption(preset);
      await page.locator('#policy-run').click();
      const r = page.locator('#policy-result');
      await expect(r.locator('[data-verdict="key-equation"]'), preset).toHaveAttribute('data-tone', 'ok');
      await expect(r.locator('[data-field="truth"]'), preset).toHaveText(truth);
      await expect(r.locator('[data-field="depth"]'), preset).toHaveText(String(depth));
      await expect(r.locator('[data-field="key-shape"]')).toHaveText(`${2 * M} × ${M}`);
      // Spot check: the image's first entries are D's first entries.
      const image = entries((await r.locator('[data-field="image"]').textContent())!);
      const d = entries((await r.locator('[data-field="d"]').textContent())!);
      expect(image).toEqual(d);
      expect(image.every((v) => v >= 0 && v < Q)).toBe(true);
    }
  });
  test('a second key differs and also solves the equation', async ({ page }) => {
    await open(page);
    await page.locator('#policy-run').click();
    await page.locator('#policy-second').click();
    await expect(page.locator('[data-verdict="keys-differ"]')).toHaveAttribute('data-tone', 'ok');
  });
  test('beyond the budget is allowed and labelled; compile errors fail closed', async ({ page }) => {
    await open(page);
    await page.locator('#pol-gates').fill('XOR x1 x2\nXOR x3 g1\nXOR x4 g2');
    await page.locator('#policy-run').click();
    await expect(page.locator('[data-verdict="beyond-budget"]')).toContainText('Depth 3: beyond this lab’s budget of 2');
    for (const [src, msg] of [
      ['AND x1 x5', 'only 4 attributes'],
      ['AND x1 g1', 'cycle'],
      ['AND x1 x2\nAND x3 x4', 'dangling'],
      ['NAND x1 x2', 'not AND, OR, XOR or NOT'],
    ]) {
      await page.locator('#pol-gates').fill(src);
      await page.locator('#policy-run').click();
      await expect(page.locator('#policy-result .input-error'), src).toContainText(msg);
    }
  });
  test('editing the policy withdraws the key and what used it', async ({ page }) => {
    await open(page);
    await page.locator('#policy-run').click();
    await page.locator('#decrypt-run').click();
    await expect(page.locator('[data-verdict="decrypted"], [data-verdict="refused"]').first()).toBeVisible();
    await page.locator('#pol-gates').fill('AND x1 x3');
    await expect(page.locator('#policy-result .retired')).toContainText('Press Compile and issue a key');
    await expect(page.locator('#decrypt-result .retired')).toContainText('The key it used changed');
    await page.locator('#decrypt-run').click();
    await expect(page.locator('#decrypt-result .input-error')).toContainText('Issue a key in Exhibit 3 first');
  });
});

test.describe('Exhibit 4: decrypt exactly when f(x) = 0', () => {
  test('two-of-two: every x is decrypted or refused as the policy says', async ({ page }) => {
    test.setTimeout(300_000);
    await open(page);
    await page.locator('#pol-preset').selectOption('two-of-two');
    await page.locator('#policy-run').click();
    for (const x of [
      [1, 1, 0, 0],
      [1, 1, 1, 1],
      [1, 0, 1, 1],
      [0, 1, 0, 0],
    ]) {
      for (const [i, v] of x.entries()) await page.locator(`#dc-x${i + 1}`).setChecked(v === 1);
      await page.locator('#decrypt-run').click();
      const r = page.locator('#decrypt-result');
      if (x[0] === 1 && x[1] === 1) {
        await expect(r.locator('[data-verdict="decrypted"]')).toHaveAttribute('data-tone', 'ok');
        await expect(r.locator('[data-field="wrong-bits"]')).toHaveText('0');
        expect(await num(page, '[data-field="dec-noise"]')).toBeLessThan(QUARTER);
        await expect(r.locator('[data-field="record"]')).toHaveText('Ward 4 night roster');
      } else {
        await expect(r.locator('[data-verdict="refused"]')).toContainText(`f(${x.join('')}) = 1`);
        await page.locator('#decrypt-force').click();
        expect(await num(page, '[data-field="forced-wrong"]')).toBeGreaterThan(M / 5);
        await expect(r.locator('[data-field="forced-record"]')).toContainText('refused');
      }
    }
  });
});

test.describe('Exhibit 5: binding and collusion', () => {
  test('a key for AND x1 x2 on an attacker-chosen c_g is blocked; B_g differs from B_f', async ({ page }) => {
    await open(page);
    await page.locator('#binding-run').click();
    const r = page.locator('#binding-result');
    await expect(r.locator('[data-verdict="binding-blocked"]')).toHaveAttribute('data-tone', 'ok');
    await expect(r.locator('[data-field="bg-equals-bf"]')).toHaveText('no');
    expect(await num(page, '[data-field="binding-wrong"]')).toBeGreaterThan(M / 5);
    await expect(page.locator('#ex-binding')).toContainText('does not build that insecure strawman');
  });
  test('the attack inputs are checked: g must hold on x, f must not', async ({ page }) => {
    await open(page);
    await page.locator('#bd-x3').uncheck();
    await page.locator('#binding-run').click();
    await expect(page.locator('#binding-result .input-error')).toContainText('Your g does not hold');
    await page.locator('#bd-x1').check();
    await page.locator('#bd-x2').check();
    await page.locator('#binding-run').click();
    await expect(page.locator('#binding-result .input-error')).toContainText('already satisfies AND x1 x2');
  });
  test('both collusion attempts are blocked, and the page says they are attempts, not a proof', async ({ page }) => {
    await open(page);
    await page.locator('#collusion-run').click();
    await expect(page.locator('[data-verdict="collusion-swap"]')).toHaveAttribute('data-tone', 'ok');
    await expect(page.locator('[data-verdict="collusion-sum"]')).toHaveAttribute('data-tone', 'ok');
    for (const f of ['swap-a', 'swap-b', 'sum']) expect(await num(page, `[data-field="${f}"]`)).toBeGreaterThan(M / 5);
    await expect(page.locator('#ex-binding')).toContainText('two attempts, not a proof');
  });
});

test.describe('Exhibit 6: the depth budget', () => {
  test('worst-case ladder: layers 1-2 under q/4 with no wrong bits; the noise passes q/4 by layer 4', async ({ page }) => {
    test.setTimeout(300_000);
    await open(page);
    await page.locator('#dp-depth').selectOption('4');
    await page.locator('#depth-run').click();
    const r = page.locator('#depth-result');
    await expect(r.locator('[data-verdict="budget-exceeded"]')).toBeVisible();
    for (const layer of [1, 2]) {
      expect(await num(page, `[data-field="dec-${layer}"]`)).toBeLessThan(QUARTER);
      expect(await num(page, `[data-field="wrong-${layer}"]`)).toBe(0);
    }
    // The first layer at or over q/4 is the one the verdict names, and it errs.
    const decs = [];
    for (const layer of [1, 2, 3, 4]) decs.push(await num(page, `[data-field="dec-${layer}"]`));
    const first = decs.findIndex((d) => d >= QUARTER) + 1;
    expect(first).toBeGreaterThanOrEqual(3);
    await expect(r.locator('[data-verdict="budget-exceeded"]')).toContainText(`layer ${first}:`);
    expect(await num(page, `[data-field="wrong-${first}"]`)).toBeGreaterThan(0);
    expect(decs[3]).toBeGreaterThanOrEqual(QUARTER);
    // The ledger grows layer by layer.
    expect(await num(page, '[data-field="wire-2"]')).toBeGreaterThan(await num(page, '[data-field="wire-1"]'));
    await expect(r).toContainText('this page does not compute it');
  });
  test('the same depth with the deep wire first stays within budget', async ({ page }) => {
    await open(page);
    await page.locator('#dp-variant').selectOption('first');
    await page.locator('#dp-depth').selectOption('4');
    await page.locator('#depth-run').click();
    await expect(page.locator('[data-verdict="within-budget"]')).toBeVisible();
    for (const layer of [1, 2, 3, 4]) expect(await num(page, `[data-field="wrong-${layer}"]`)).toBe(0);
  });
});

test.describe('Negative claims (§4.1d)', () => {
  test('the honesty panel and context say what is not claimed', async ({ page }) => {
    await open(page);
    const h = page.locator('#ex-honesty');
    await expect(h).toContainText('No security level.');
    await expect(h).toContainText('There is no security estimate.');
    await expect(h).toContainText('No attribute hiding.');
    await expect(h).toContainText('Toy sampler.');
    await expect(h).toContainText('No adaptive security.');
    await expect(page.locator('#ex-context')).toContainText('not measurements');
  });
  test('no number is shown before its exhibit runs', async ({ page }) => {
    await open(page);
    for (const id of ['attributes', 'gate', 'policy', 'decrypt', 'binding', 'collusion', 'depth']) {
      await expect(page.locator(`#${id}-result`)).toBeEmpty();
    }
  });
});
