import { html, nothing, type TemplateResult } from 'lit';
import { MENU_CHECK } from './chrome';
import type { EditorT } from './editor';

/**
 * A typed number in an editor text field ("19", "-2.5", "21,5" in a decimal-comma language), NaN for anything else;
 * Liquid Home's `typedNumber` rule moved to core (plan 2.1.2). `lang` is the language tag that decides whether a comma
 * or a dot is the decimal mark when the text could be a thousands group ("1.000,5" or "2,500.5").
 */
export function parseTypedNumber(raw: string, lang = 'en'): number {
  let s = raw.trim();
  let comma = false;
  try {
    comma = new Intl.NumberFormat(lang).format(1.5).includes(',');
  } catch {
    /* an unknown tag reads like English */
  }
  // A group separator is followed by exactly three digits ("1.000,5" in a decimal-comma language, "2,500.5" in a
  // dot-decimal one). A lone leading 0 is never a thousands group: "0.500" is one half.
  if (comma && /^-?(?!0\.)\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(s)) s = s.split('.').join('');
  else if (!comma && /^-?(?!0,)\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) s = s.split(',').join('');
  s = s.replace(',', '.');
  // ".5" is 0.5 and "1." is 1; a lone "-" or any other text is NaN.
  return /^-?(?:\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

/** The options of presetNumberField() (P6-CHO-23 A). */
export interface PresetNumberFieldOptions {
  label: string;
  /** The value in the config; undefined when unset (the field shows the default). */
  value: number | undefined;
  /** The preset buttons, for example blur 8, 30, 60. */
  presets: readonly number[];
  min: number;
  /** Infinity for no maximum (blur). */
  max: number;
  /** Whole numbers only (blur, write_hold). */
  integer?: boolean;
  /** The field always has a value (blur): an empty field shows the value again and writes nothing. */
  required?: boolean;
  unit?: string;
  /** What an empty field means; an empty commit writes undefined (the key is not written). Shown as the placeholder. */
  emptyMeans?: number;
  hint?: string;
  /** Language tag for the decimal mark of a typed number (the product's `hass.language`); default 'en'. */
  lang?: string;
  /** Called on Enter or change with the clamped value, or undefined for empty; never for a commit that changes nothing. */
  onCommit: (value: number | undefined) => void;
  t: EditorT;
}

/**
 * A segmented control of presets plus one text field under it (P6-CHO-23 A): decimal comma safe through
 * parseTypedNumber(), clamped on commit (Enter or change, never while typing), empty means default and is not
 * written, a commit that changes nothing writes nothing, 0 is written as 0 (GD7-15). Text that is not a number is
 * put back and writes nothing.
 */
export function presetNumberField(opts: PresetNumberFieldOptions): TemplateResult {
  const { label, value, presets, min, max, integer, required, unit, emptyMeans, hint, lang, onCommit, t } = opts;
  // The value of the last commit this render made: Enter and the change event that follows it must not write twice.
  let current = value;
  const lo = Math.max(min, Number.MIN_SAFE_INTEGER);
  const hi = Math.min(max, Number.MAX_SAFE_INTEGER);
  const shown = (v: number | undefined) => (v === undefined ? '' : String(v));

  const commit = (typed: number | undefined, input: HTMLInputElement) => {
    const n = typed === undefined ? undefined : Math.min(hi, Math.max(lo, integer ? Math.round(typed) : typed));
    input.value = shown(n);
    if (n === current) return;
    current = n;
    onCommit(n);
  };
  const fromText = (input: HTMLInputElement) => {
    const raw = input.value.trim();
    if (raw === '') {
      if (!required) return commit(undefined, input);
      input.value = shown(current);
      return;
    }
    const n = parseTypedNumber(raw, lang);
    // Text that is no number, or one too big to hold, is put back and nothing is written.
    if (!Number.isFinite(n)) {
      input.value = shown(current);
      return;
    }
    commit(n, input);
  };
  const inputOf = (e: Event) => (e.currentTarget as HTMLElement).closest('.field')!.querySelector('input') as HTMLInputElement;

  return html`<div class="field" data-preset-number>
    <span class="lbl range"><span>${label}</span><span>${value === undefined ? '' : `${value}${unit ? ` ${unit}` : ''}`}</span></span>
    <div class="seg" role="group" aria-label=${t('core.editor.presets', { label })}>
      ${presets.map(
        (p) => html`<button type="button" class=${value === p ? 'on' : ''} aria-pressed=${value === p ? 'true' : 'false'} @click=${(e: Event) => commit(p, inputOf(e))}>
          ${p}
        </button>`,
      )}
    </div>
    <input
      type="text"
      inputmode=${integer ? 'numeric' : 'decimal'}
      autocomplete="off"
      aria-label=${label}
      placeholder=${emptyMeans === undefined ? '' : String(emptyMeans)}
      .value=${shown(value)}
      @change=${(e: Event) => fromText(e.currentTarget as HTMLInputElement)}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key === 'Enter' && !e.isComposing) fromText(e.currentTarget as HTMLInputElement);
      }}
    />
    ${hint ? html`<span class="hint">${hint}</span>` : nothing}
  </div>`;
}

/**
 * A wrapping multi-select of `.seg`-look buttons with `aria-pressed` and a 14 px MENU_CHECK on each selected one
 * (P6-TOK-13); `onChange` gets the new selection in `options` order. Used for light and alarm modes. With `minOne` the
 * last selected chip is disabled (the light editor's rule, no style of its own), so the selection never goes empty.
 */
export function modeChips<V extends string>(
  label: string,
  selected: readonly V[],
  options: readonly (readonly [V, string])[],
  onChange: (selected: V[]) => void,
  opts: { minOne?: boolean } = {},
): TemplateResult {
  const count = options.filter(([o]) => selected.includes(o)).length;
  const toggle = (v: V) => onChange(options.map(([o]) => o).filter((o) => (o === v ? !selected.includes(o) : selected.includes(o))));
  return html`<div class="field">
    <span class="lbl">${label}</span>
    <div class="chips" role="group" aria-label=${label}>
      ${options.map(([v, l]) => {
        const on = selected.includes(v);
        const last = !!opts.minOne && on && count === 1;
        return html`<button type="button" class=${on ? 'chip on' : 'chip'} aria-pressed=${on ? 'true' : 'false'} ?disabled=${last} @click=${() => toggle(v)}>
          ${on ? html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d=${MENU_CHECK}></path></svg>` : nothing}${l}
        </button>`;
      })}
    </div>
  </div>`;
}
