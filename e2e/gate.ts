import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { auditContrast, formatContrastFailures } from './contrast';
import { auditControlNames, formatControlNameFailures } from './control-names';
import { auditNonText } from './nontext';
import { NONTEXT_BASELINE } from './nontext-baseline';
import { assertThisLab } from './identity';

export const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** A phone-width viewport, for the WCAG 1.4.10 reflow half of the gate. */
export const NARROW = { width: 380, height: 800 };

/** This lab's centrally assigned identity colour. */
export const ACCENT = '#f472b6';

/**
 * Shared machinery for the WCAG gate. The oracles (settle, the blank check,
 * the arithmetic contrast walk, control names, non-text contrast, scroller
 * reachability, invisible focus targets and reflow) are the fleet's, carried
 * over from crypto-lab-function-key unchanged in behaviour. What is this
 * lab's own is `boot` and `driveAllStates` at the bottom.
 *
 * Rules that govern the whole file:
 *  - Nothing is injected into the page. Reduced motion is emulated and then
 *    asserted from inside the page, so the stylesheet's own reduced-motion
 *    block is the thing exercised.
 *  - Nothing is revealed from script. Disclosures are opened by clicking their
 *    summaries; results appear because their buttons were pressed.
 *  - No fixed timeouts. Every wait is on a DOM completion signal.
 *  - `violations` is not the whole oracle: axe's `incomplete` bucket, measured
 *    contrast, aria-hidden contrast, control names, non-text contrast,
 *    scrollers, focus targets and horizontal overflow are each asserted.
 */

/** Wait until no finite animation is running (or the budget runs out). */
export async function settle(page: Page, budgetMs = 4000): Promise<void> {
  await page.waitForFunction(
    (budget: number) => {
      const w = window as unknown as { __quietFrames?: number; __settleStart?: number };
      if (w.__settleStart === undefined) w.__settleStart = performance.now();
      const done = (): boolean => {
        w.__quietFrames = 0;
        w.__settleStart = undefined;
        return true;
      };
      const running = document.getAnimations().filter((a) => {
        if (a.playState !== 'running') return false;
        const timing = a.effect?.getComputedTiming?.();
        // An infinite decorative animation never drains; waiting on it hangs.
        return timing?.iterations !== Infinity;
      });
      w.__quietFrames = running.length === 0 ? (w.__quietFrames ?? 0) + 1 : 0;
      if (w.__quietFrames >= 6) return done();
      if (performance.now() - (w.__settleStart ?? 0) > budget) return done();
      return false;
    },
    budgetMs,
    { timeout: 20_000, polling: 'raf' }
  );
}

/** No visible text may render at effective opacity 0 under reduced motion. */
async function expectNotBlank(page: Page, label: string): Promise<void> {
  const invisible = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const own = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? '')
        .join('')
        .trim();
      if (!own) continue;
      // Deliberately hidden subtrees are not "blank", they are closed.
      if (!(el as HTMLElement).checkVisibility?.({ checkVisibilityCSS: true })) continue;
      if (el.closest('[aria-hidden="true"]')) continue;
      let effective = 1;
      let node: Element | null = el;
      while (node) {
        effective *= parseFloat(getComputedStyle(node).opacity);
        node = node.parentElement;
      }
      if (effective === 0) {
        out.push(`${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').trim()}`);
      }
    }
    return Array.from(new Set(out));
  });
  expect(invisible, `no visible text may render at opacity 0 in state: ${label}`).toEqual([]);
}

/**
 * Collect uncaught page errors and console errors from page creation. An
 * exhibit whose handler throws leaves an empty result region, and an empty
 * region is exactly what a scan reports as accessible.
 */
export function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}

/** Exactly one banner landmark: the shared top bar. The hero is a region. */
export async function assertSingleBanner(page: Page): Promise<void> {
  const banners = await page.evaluate(() => {
    const scoped = new Set(['MAIN', 'ARTICLE', 'ASIDE', 'NAV', 'SECTION']);
    const isBanner = (el: Element): boolean => {
      if (el.getAttribute('role') === 'banner') return true;
      if (el.tagName !== 'HEADER') return false;
      if (el.getAttribute('role')) return false; // explicit non-banner role wins
      for (let p = el.parentElement; p; p = p.parentElement) if (scoped.has(p.tagName)) return false;
      return true;
    };
    return [...document.querySelectorAll('header,[role="banner"]')].filter(isBanner).length;
  });
  expect(banners, 'exactly one banner landmark').toBe(1);
}

/** Any explicit role on a ul/ol must be `list`, and never on an empty list. */
export async function assertListSemantics(page: Page): Promise<void> {
  const broken = await page.$$eval('ul[role], ol[role]', (els) =>
    els
      .filter((e) => e.getAttribute('role') !== 'list' || e.children.length === 0)
      .map(
        (e) =>
          `${e.tagName.toLowerCase()}[role=${e.getAttribute('role')}] with ${e.children.length} children`
      )
  );
  expect(
    broken,
    'an explicit non-list role on a list deletes its semantics; an empty role="list" fails aria-required-children'
  ).toEqual([]);
}

/** Open every closed disclosure under `scope` by clicking its summary, scanning each. */
export async function openDisclosures(
  page: Page,
  panelId: string,
  scanAt: (s: string) => Promise<void>,
  label: string
): Promise<void> {
  const summaries = page.locator(`${panelId} details.disclose:not([open]) > summary`);
  const n = await summaries.count();
  for (let i = 0; i < n; i++) {
    const s = page.locator(`${panelId} details.disclose:not([open]) > summary`).first();
    if ((await s.count()) === 0) break;
    const text = (await s.innerText()).trim().slice(0, 40);
    await s.click();
    await scanAt(`${label}: disclosure open — ${text}`);
  }
  await expect(page.locator(`${panelId} details.disclose:not([open])`)).toHaveCount(0);
}

/**
 * WCAG 1.4.10 reflow, which axe has no rule for. This page's long values are
 * scalars mod q and hex prefixes; they rely on `overflow-wrap: anywhere`, and
 * its tables sit in keyboard-reachable `.table-scroll` regions.
 */
export async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    if (doc.scrollWidth <= doc.clientWidth) return null;

    // Only elements that actually push the DOCUMENT sideways are culprits. A
    // wide box inside an `overflow: auto` wrapper has a huge bounding rect but
    // is clipped by its scroller and contributes nothing to the document's
    // scroll width — naming it sends you off fixing the wrong element.
    const clipped = (el: Element): boolean => {
      // An absolutely positioned box is clipped by its CONTAINING BLOCK, not by
      // the nearest scroller, so skip ancestors that do not establish one.
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed') return false;
      let needPositioned = pos === 'absolute';
      let n = el.parentElement;
      while (n && n !== doc) {
        const style = getComputedStyle(n);
        if (needPositioned) {
          if (
            style.position === 'static' &&
            style.transform === 'none' &&
            style.filter === 'none' &&
            style.perspective === 'none' &&
            !style.contain.includes('paint') &&
            !style.contain.includes('layout')
          ) {
            n = n.parentElement;
            continue;
          }
          needPositioned = false;
        }
        const ox = style.overflowX;
        if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return true;
        n = n.parentElement;
      }
      return false;
    };

    const over = Array.from(document.querySelectorAll('body *'))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter((x) => x.r.width > 0 && x.r.right > doc.clientWidth + 1)
      .sort((a, b) => b.r.right - a.r.right);
    const widest = over.filter((x) => !clipped(x.el))[0] ?? over[0];
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      widest: widest
        ? `${clipped(widest.el) ? '[clipped] ' : ''}${widest.el.tagName.toLowerCase()}${widest.el.id ? '#' + widest.el.id : ''}` +
          `${widest.el.getAttribute('class') ? '.' + widest.el.getAttribute('class')!.trim().split(/\s+/).join('.') : ''}` +
          ` @${Math.round(widest.r.width)}px right=${Math.round(widest.r.right)}`
        : '(none identified)',
    };
  });
  expect(overflow, `page must not scroll horizontally in state: ${label}`).toBeNull();
}

/** WCAG 2.1.1: a scrolling region with nothing focusable inside needs tabindex="0". */
export async function expectScrollersReachable(page: Page, label: string): Promise<void> {
  const unreachable = await page.evaluate(() => {
    const FOCUSABLE = 'a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])';
    return Array.from(document.querySelectorAll<HTMLElement>('body *'))
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      .filter((el) => {
        const cs = getComputedStyle(el);
        return ['auto', 'scroll'].includes(cs.overflowX) || ['auto', 'scroll'].includes(cs.overflowY);
      })
      .filter((el) => el.tabIndex < 0 && !el.querySelector(FOCUSABLE))
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').trim()}` +
          ` (${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight})`
      );
  });
  expect(
    Array.from(new Set(unreachable)),
    `scrolling regions with no keyboard route in state: ${label}`
  ).toEqual([]);
}

/** WCAG 2.4.3/2.4.7: nothing may take focus while painting nothing. */
export async function expectNoInvisibleFocusTargets(page: Page, label: string): Promise<void> {
  const bad = await page.evaluate(() => {
    const FOCUSABLE = 'a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])';
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE))) {
      if (el.tabIndex < 0) continue;
      // display:none / visibility:hidden already remove it from the tab order.
      if (!el.checkVisibility?.({ checkVisibilityCSS: true })) continue;
      let effective = 1;
      for (let n: Element | null = el; n; n = n.parentElement) {
        effective *= parseFloat(getComputedStyle(n).opacity);
      }
      const r = el.getBoundingClientRect();
      if (effective !== 0 && r.width > 0 && r.height > 0) continue;
      // Confirm it really is reachable rather than inferring it.
      const before = document.activeElement;
      el.focus();
      const took = document.activeElement === el;
      (before as HTMLElement | null)?.focus?.();
      if (took) {
        out.push(
          `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${(el.getAttribute('class') ?? '').trim()}` +
            ` (opacity ${effective}, ${Math.round(r.width)}x${Math.round(r.height)})`
        );
      }
    }
    return Array.from(new Set(out));
  });
  expect(bad, `focusable elements that paint nothing in state: ${label}`).toEqual([]);
}

/** A11Y_COLLECT turns hard failures into a printed list, then fails at the end. */
const COLLECTING = !!process.env.A11Y_COLLECT;
const collected: string[] = [];

function record(entry: string): void {
  collected.push(entry);
  // Printed as it happens, not only at the end: a hard assertion later in the
  // drive would otherwise abort the test before anything collected so far was
  // ever shown.
  console.log(`\n[A11Y_COLLECT #${collected.length}] ${entry}`);
}

export function softExpect(actual: unknown, message: string, expected: unknown): void {
  if (!COLLECTING) {
    expect(actual, message).toEqual(expected);
    return;
  }
  try {
    expect(actual, message).toEqual(expected);
  } catch {
    record(`${message}\n  ${JSON.stringify(actual, null, 2)}`);
  }
}

export function reportCollected(): void {
  if (!COLLECTING) return;
  expect(collected, `A11Y_COLLECT recorded ${collected.length} failure(s)`).toEqual([]);
}

async function soft(fn: () => Promise<void>): Promise<void> {
  if (!COLLECTING) return fn();
  try {
    await fn();
  } catch (e) {
    // Generous, not 900: a truncated oracle dump is how a second and third
    // finding in the same state get missed on a collection pass.
    record(String(e).slice(0, 6000));
  }
}

/**
 * WCAG 1.4.11 and generated content, ratcheted against e2e/nontext-baseline.ts:
 * a finding not in the baseline fails, a worse one fails, and a baselined one
 * that never appears fails (see expectBaselineNotStale). Called from scan(),
 * so it runs in every strict run.
 */
const nonTextSeen = new Set<string>();

export async function expectNoNewNonTextFailures(page: Page, label: string): Promise<void> {
  const found = await auditNonText(page);
  // Capture mode: emit every finding and assert nothing, so a baseline can be
  // generated by the SAME path that checks it.
  if (process.env.NT_BASELINE_CAPTURE) {
    for (const f of found) {
      console.log(`NTCAP|${f.kind}|${f.selector}|${f.ratio}|${f.required}|${/POSITIONED/.test(f.detail)}`);
    }
    return;
  }
  const problems: string[] = [];
  for (const f of found) {
    const key = `${f.kind}|${f.selector}`;
    nonTextSeen.add(key);
    const base = NONTEXT_BASELINE[key];
    if (!base) {
      problems.push(`NEW ${f.ratio}:1 (needs ${f.required}:1) [${f.kind}] ${f.selector} — ${f.detail}`);
    } else if (f.ratio < base.ratio - 0.01) {
      problems.push(`WORSE ${f.selector}: ${f.ratio}:1, baseline recorded ${base.ratio}:1`);
    }
  }
  expect(problems, `new or worsened non-text contrast in state: ${label}`).toEqual([]);
}

export function expectBaselineNotStale(): void {
  const unseen = Object.keys(NONTEXT_BASELINE).filter((k) => !nonTextSeen.has(k));
  expect(
    unseen,
    'baselined non-text findings that no longer appear — delete them from nontext-baseline.ts (or restore the drive state that showed them)'
  ).toEqual([]);
}

/** Scan the page as it currently stands, with every oracle above. */
export async function scan(page: Page, label: string): Promise<void> {
  await settle(page);
  await expectNotBlank(page, label);
  // TWO axe runs: withTags() and withRules() write the same runOnly field, so
  // chaining them silently runs only the four landmark rules. The landmark
  // rules are best-practice, not WCAG-tagged, so withTags alone misses them.
  const wcag = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const landmarks = await new AxeBuilder({ page })
    .withRules([
      'landmark-no-duplicate-banner',
      'landmark-unique',
      'landmark-one-main',
      'landmark-complementary-is-top-level',
    ])
    .analyze();
  const results = {
    violations: [...wcag.violations, ...landmarks.violations],
    incomplete: [...wcag.incomplete, ...landmarks.incomplete],
  };

  const violations = results.violations.map((v) => ({
    state: label,
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 8),
  }));
  softExpect(violations, `axe violations in state: ${label}`, []);

  // `incomplete` is asserted: aria-prohibited-attr and aria-required-children
  // appear only there. color-contrast alone may remain, because the
  // arithmetic walk below measures every text node itself.
  const unexplainedIncomplete = results.incomplete
    .filter((v) => v.id !== 'color-contrast')
    .map((v) => ({
      state: label,
      id: v.id,
      nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 8),
    }));
  softExpect(unexplainedIncomplete, `axe incomplete results in state: ${label}`, []);

  const contrast = Array.from(new Set(formatContrastFailures(await auditContrast(page))));
  softExpect(contrast, `measured contrast failures in state: ${label}`, []);

  const hiddenContrast = Array.from(
    new Set(
      formatContrastFailures(
        await auditContrast(page, '[aria-hidden="true"], [aria-hidden="true"] *', true)
      )
    )
  );
  softExpect(hiddenContrast, `measured aria-hidden contrast failures in state: ${label}`, []);

  const unnamed = formatControlNameFailures(await auditControlNames(page));
  softExpect(unnamed, `form controls named only by placeholder/title in state: ${label}`, []);

  await soft(() => expectNoNewNonTextFailures(page, label));
  await soft(() => expectScrollersReachable(page, label));
  await soft(() => expectNoInvisibleFocusTargets(page, label));
  await soft(() => expectNoHorizontalOverflow(page, label));
}

// ── This lab: boot ──────────────────────────────────────────────────────────

/**
 * Navigate, assert this lab answered, and assert the arrival state: nothing
 * computes at mount, so every result region starts empty and every later
 * verdict is attributable to a click the drive made.
 */
export async function boot(page: Page): Promise<void> {
  page.setDefaultTimeout(30_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await assertThisLab(page, '.');
  expect(
    await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
    'reduced-motion emulation must actually be in effect',
  ).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await assertSingleBanner(page);
  await assertListSemantics(page);

  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveText('Circuit Gate');
  await expect(page.locator('a.cl-skip-link')).toHaveAttribute('href', '#app');
  await expect(
    page.locator('#theme-toggle, #themeToggle, .theme-toggle, .theme-toggle-btn, [data-theme-toggle]'),
  ).toHaveCount(0);

  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()),
    '--accent must carry the centrally assigned value',
  ).toBe(ACCENT);
  expect(
    await page.evaluate(() => {
      const root = document.documentElement;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(':root{--accent:initial !important}');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      const painted = getComputedStyle(root).getPropertyValue('--accent-live').trim();
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
      return painted;
    }),
    'the consumer fallback must still paint when --accent is absent',
  ).toBe('#35d6bb');

  for (const id of ['attributes', 'gate', 'policy', 'decrypt', 'binding', 'depth', 'context', 'honesty']) {
    await expect(page.locator(`#ex-${id}`)).toBeVisible();
  }
  for (const id of ['attributes', 'gate', 'policy', 'decrypt', 'binding', 'collusion', 'depth']) {
    await expect(page.locator(`#${id}-result`)).toBeEmpty();
  }
  await expect(page.locator('#pol-preset')).toHaveValue('either-pair');
  await expect(page.locator('#dp-variant')).toHaveValue('second');
  await expect(page.locator('#policy-second')).toBeDisabled();
  await expect(page.locator('#decrypt-force')).toBeDisabled();
  await expect(page.locator('#student-code')).toBeVisible();
  await expect(page.locator('#further-reading li')).toHaveCount(8);
  await expect(page.locator('details.disclose[open]')).toHaveCount(0);

  await settle(page);
}

// ── This lab: the drive ─────────────────────────────────────────────────────

async function press(page: Page, id: string, settled: string): Promise<void> {
  await page.locator(id).click();
  await expect(page.locator(settled).first()).toBeVisible();
}

const SOLUTION_PATH = new URL('../python/solutions/tree.py', import.meta.url);

/**
 * Drive every state the page teaches, scanning each one: arrival; the skip
 * link; Exhibit 1's witness table and its retirement; Exhibit 2 for an
 * addition and a product; Exhibit 3 with a key, a second key, a policy beyond
 * the budget and a compile error; Exhibit 4 authorised, refused and forced;
 * Exhibit 5's binding attempt, its input refusal and both collusion attempts;
 * Exhibit 6 within budget and in the budget-exceeded state; the Challenge with
 * a solved run; hover and focus states.
 */
export async function driveAllStates(page: Page, label: string): Promise<void> {
  const scanAt = (s: string): Promise<void> => scan(page, `${label} / ${s}`);

  await scanAt('arrival: every exhibit idle');

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Tab');
  await expect(page.locator('a.cl-skip-link')).toBeFocused();
  await scanAt('the shared skip link focused');

  // Exhibit 1
  await press(page, '#attributes-run', '[data-verdict="pieces-commit"]');
  await scanAt('1: ciphertext pieces and the witness table');
  await page.locator('#at-x2').check();
  await expect(page.locator('#attributes-result .retired')).toBeVisible();
  await scanAt('1: retired by an edit');

  // Exhibit 2
  await press(page, '#gate-run', '[data-verdict="pk-ct-agree"]');
  await scanAt('2: a product, both sides');
  await page.locator('#gt-op').selectOption('add');
  await press(page, '#gate-run', '#gate-result [data-verdict="homomorphism"]');
  await scanAt('2: an addition');
  await page.locator('#gt-b').selectOption('0');
  await press(page, '#gate-run', '#gate-result .input-error');
  await scanAt('2: the same attribute twice, refused');
  await page.locator('#gt-op').focus();
  await scanAt('2: a select focused');

  // Exhibit 3
  await press(page, '#policy-run', '[data-verdict="key-equation"]');
  await scanAt('3: a key issued');
  await press(page, '#policy-second', '[data-verdict="keys-differ"]');
  await scanAt('3: a second key');
  await page.locator('#pol-gates').fill('XOR x1 x2\nXOR x3 g1\nXOR x4 g2');
  await press(page, '#policy-run', '[data-verdict="beyond-budget"]');
  await scanAt('3: a policy beyond the budget');
  await page.locator('#pol-gates').fill('AND x1 x9');
  await press(page, '#policy-run', '#policy-result .input-error');
  await scanAt('3: a compile error');
  await page.locator('#pol-preset').selectOption('two-of-two');
  await press(page, '#policy-run', '[data-verdict="key-equation"]');
  await page.locator('#pol-gates').focus();
  await scanAt('3: the gate editor focused');

  // Exhibit 4
  await press(page, '#decrypt-run', '[data-verdict="decrypted"]');
  await scanAt('4: authorised, decrypted');
  await page.locator('#dc-x1').uncheck();
  await press(page, '#decrypt-run', '[data-verdict="refused"]');
  await scanAt('4: refused');
  await press(page, '#decrypt-force', '[data-verdict="forced-garbage"]');
  await scanAt('4: the forced arithmetic');

  // Exhibit 5
  await press(page, '#binding-run', '[data-verdict="binding-blocked"]');
  await scanAt('5: binding attempt blocked');
  await page.locator('#bd-x3').uncheck();
  await press(page, '#binding-run', '#binding-result .input-error');
  await scanAt('5: an attack that does not apply, refused');
  await press(page, '#collusion-run', '[data-verdict="collusion-sum"]');
  await scanAt('5: both collusion attempts');

  // Exhibit 6
  await page.locator('#dp-depth').selectOption('2');
  await press(page, '#depth-run', '[data-verdict="within-budget"]');
  await scanAt('6: within budget');
  await page.locator('#dp-depth').selectOption('4');
  await press(page, '#depth-run', '[data-verdict="budget-exceeded"]');
  await scanAt('6: budget exceeded');

  // Challenge
  const { readFileSync } = await import('node:fs');
  await page.locator('#student-code').fill(readFileSync(SOLUTION_PATH, 'utf8'));
  await page.locator('#student-trials').fill('10');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 240_000 });
  await scanAt('challenge: a solved run');

  // Hover and focus
  await page.locator('#depth-run').hover();
  await scanAt('hover on a primary button');
  await page.locator('#dp-variant').focus();
  await scanAt('a select focused');
}
