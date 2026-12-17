/**
 * Rendering helpers.
 *
 * Every verdict is chosen by a boolean computed from the real run. There is no
 * literal pass/fail string that is not selected by such a boolean, which is
 * what lets a source mutation turn a verdict red instead of leaving a badge
 * painted in place.
 */

export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export type Tone = 'ok' | 'fail' | 'alarm' | 'info' | 'neutral';

const ICON: Record<Tone, string> = { ok: '✓', fail: '✕', alarm: '⚠', info: 'i', neutral: '•' };

/** Icon + word + colour, never colour alone (WCAG 1.4.1). `id` becomes data-verdict. */
export function verdict(id: string, tone: Tone, label: string): string {
  return (
    `<span class="verdict verdict-${tone}" data-verdict="${esc(id)}" data-tone="${tone}">` +
    `<i class="verdict-icon" aria-hidden="true">${ICON[tone]}</i><span>${esc(label)}</span></span>`
  );
}

export function kv(rows: readonly (readonly [string, string])[]): string {
  return '<dl class="kv">' + rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('') + '</dl>';
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
}

/** A whole decimal integer within [min, max], or null. Never silently clamps. */
export function parseInt10(raw: string, min: number, max: number): number | null {
  const t = raw.trim();
  if (!/^[+-]?\d+$/.test(t)) return null;
  const n = Number(t);
  if (!Number.isSafeInteger(n) || n < min || n > max) return null;
  return n;
}

export function retiredNote(what: string, button = 'Run'): string {
  return (
    `<p class="retired" data-field="retired">${verdict('retired', 'info', 'Retired')} ` +
    `${esc(what)} changed after this result was computed, so it was withdrawn. Press <strong>${esc(button)}</strong> to recompute.</p>`
  );
}

export function errorNote(id: string, message: string): string {
  return `<p class="input-error" role="alert">${verdict(id, 'fail', 'Refused')} ${esc(message)}</p>`;
}

export function ms(t: number): string {
  return t < 10 ? `${t.toFixed(1)} ms` : `${Math.round(t)} ms`;
}
