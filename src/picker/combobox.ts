import { html, nothing, svg, type PropertyValues, type TemplateResult } from 'lit';
import { property, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { ICONS } from '../icons';
import { LiquidPickerBase } from './base';

/** One row of the fallback combobox: the value written, the name shown and the id under it. */
export interface ComboOption {
  value: string;
  label: string;
  secondary?: string;
}

/** What the fallback panel shows for a filter: at most 100 rows (D-29), and whether more matched. */
export interface ComboRows {
  rows: ComboOption[];
  more: boolean;
}

/** The fallback list cap (D-29): more matches show the "Type to narrow the list" row instead. */
const MAX_ROWS = 100;

/** `text` lower-cased with its accents dropped, per code point, plus where each folded character came from. */
function foldMap(text: string): { folded: string; from: number[] } {
  let folded = '';
  const from: number[] = [];
  let at = 0;
  for (const ch of text) {
    const f = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (let k = 0; k < f.length; k++) from.push(at);
    folded += f;
    at += ch.length;
  }
  return { folded, from };
}

const fold = (text: string): string => foldMap(text).folded;

/**
 * Where `query` first matches in `text`, case and accent insensitive (plan 2.1.1, D-29), as `[start, end)` in `text`;
 * null for an empty query or no match. The rows draw that range bold.
 */
export function matchRange(text: string, query: string): [number, number] | null {
  const q = fold(query.trim());
  if (!q) return null;
  const { folded, from } = foldMap(text);
  const at = folded.indexOf(q);
  if (at < 0) return null;
  const last = from[at + q.length - 1];
  return [from[at], last + ((text.codePointAt(last) ?? 0) > 0xffff ? 2 : 1)];
}

/**
 * The fallback combobox filter (plan 2.1.1, D-29): over the label and the secondary text, case and accent
 * insensitive, the query trimmed; every option for an empty query. At most 100 rows, `more` when more matched (the
 * "Type to narrow the list" row).
 */
export function filterOptions(options: readonly ComboOption[], query: string): ComboRows {
  const q = fold(query.trim());
  const hits = q ? options.filter((o) => fold(o.label).includes(q) || (o.secondary !== undefined && fold(o.secondary).includes(q))) : options;
  return { rows: hits.slice(0, MAX_ROWS), more: hits.length > MAX_ROWS };
}

function bold(text: string, query: string): TemplateResult | string {
  const r = matchRange(text, query);
  return r ? html`${text.slice(0, r[0])}<b>${text.slice(r[0], r[1])}</b>${text.slice(r[1])}` : text;
}

/** An empty string, an empty list or a non-string is no value; a list keeps its strings. */
export function pickerValue(raw: unknown): string | string[] | undefined {
  if (Array.isArray(raw)) {
    const list = raw.filter((v): v is string => typeof v === 'string' && v !== '');
    return list.length ? list : undefined;
  }
  return typeof raw === 'string' && raw !== '' ? raw : undefined;
}

const keepFocus = (e: Event): void => e.preventDefault();

/**
 * The shared fallback combobox of the entity, area, device and label pickers (plan 2.1.1, P6-TOK-17, D-29, D-30), and
 * their HA path: HA's `ha-selector` with haSelector() once it is defined (watchHaSelectors()), HA's `value-changed`
 * stopped and re-emitted as ours.
 *
 * The fallback is one `<input role="combobox">` in the `.combo` box that never moves or is re-created, a rows-only
 * `role="listbox"` panel placed under (or over) the field box, rows `role="option"` with `aria-selected`, the active
 * row only through `aria-activedescendant` and the shared `.prow.on` class. Keys: Up and Down with wrap (they open a
 * closed panel), Home and End on the rows while no filter is typed, Enter picks, Escape closes only the panel (the
 * base), Tab closes. With `multiple`, the values are `.chip.on` buttons above the input ("Remove {label}"), Backspace
 * in the empty input removes the last one, and each removal is announced in a polite live region.
 */
export class LiquidComboPicker extends LiquidPickerBase {
  /** Pick a list of values (the perform-action target rows) instead of one. */
  @property({ type: Boolean }) multiple = false;

  /** The typed filter; empty until the user types. */
  @state() protected query = '';
  /** True once the user typed since the panel opened: the input then shows the query instead of the value. */
  @state() protected typed = false;
  /**
   * The active row index, -1 for none. An update keeps it on the same option by value (a hass update can reorder the
   * rows), or -1 when that option is gone (BH-A 2).
   */
  @state() protected active = -1;
  /** The live region text: the last removal. */
  @state() protected announcement = '';

  /** The rows of the open panel (filterOptions() of options() and the query), kept for the keys. */
  protected view: ComboRows = { rows: [], more: false };
  private quiet = false;
  /** The last haSelector() result and its JSON: HA gets the same object until the selector really changes. */
  private selector?: { key: string; value: Record<string, unknown> | null };
  /** The list a single string value is wrapped in under `multiple`, kept while the value stays the same. */
  private wrapped?: { from: string; list: string[] };

  /** Every option of this picker. Subclasses override. */
  protected options(): ComboOption[] {
    return [];
  }

  /** The `ha-selector` selector of this picker, or null when it has no HA path. Subclasses override. */
  protected haSelector(): Record<string, unknown> | null {
    return null;
  }

  /** The name shown for a value: the option's label, else the value itself. */
  protected labelFor(value: string): string {
    return this.options().find((o) => o.value === value)?.label ?? value;
  }

  /** The picked values as a list. */
  protected values(): string[] {
    const v = this.value;
    return Array.isArray(v) ? v : v ? [v] : [];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.haSelector()) this.watchHaSelectors();
  }

  /** Whether HA's selector is drawn instead of the fallback. */
  protected get haPath(): boolean {
    return this.haReady && !!this.hass && !!this.haSelector();
  }

  /** haSelector(), memoized on its content, so a re-render never hands HA a new selector object. */
  protected selectorConfig(): Record<string, unknown> | null {
    const value = this.haSelector();
    const key = JSON.stringify(value);
    if (this.selector?.key !== key) this.selector = { key, value };
    return this.selector.value;
  }

  /**
   * The value as HA's selector expects it: a list under `multiple` (a single string is wrapped, the same list each
   * render), else the value. A string under `multiple` would make HA fire value-changed on open, and so write config.
   */
  protected haValue(): string | string[] | undefined {
    const v = this.value;
    if (!this.multiple || Array.isArray(v) || v === undefined) return v;
    if (this.wrapped?.from !== v) this.wrapped = { from: v, list: [v] };
    return this.wrapped.list;
  }

  protected override panelLayoutKey(): string {
    // The chip count changes the anchor's height (chips row plus hint above the input): placing again follows it.
    return `${this.view.rows.length}|${this.view.more}|${this.multiple ? this.values().length : 0}`;
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    const activeValue = this.view.rows[this.active]?.value;
    this.view = this.panelOpen ? filterOptions(this.options(), this.query) : { rows: [], more: false };
    this.active = activeValue === undefined ? -1 : this.view.rows.findIndex((o) => o.value === activeValue);
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (this.panelOpen && this.active >= 0) this.renderRoot.querySelector<HTMLElement>(`#opt-${this.active}`)?.scrollIntoView?.({ block: 'nearest' });
  }

  protected override closePanel(): void {
    super.closePanel();
    this.query = '';
    this.typed = false;
    this.active = -1;
  }

  private open(): void {
    this.query = '';
    this.typed = false;
    this.active = -1;
    this.openPanel();
  }

  private input(): HTMLInputElement | null {
    return this.renderRoot.querySelector<HTMLInputElement>('input[role="combobox"]');
  }

  /** Focus the input without opening the panel (after a pick, a removal, Clear, and the base's Escape). */
  protected override focusField(): void {
    this.quiet = true;
    try {
      super.focusField();
    } finally {
      this.quiet = false;
    }
  }

  private onFocus(): void {
    if (this.quiet) return;
    if (!this.panelOpen) this.open();
    if (!this.multiple) this.input()?.select();
  }

  private onClick(): void {
    if (!this.panelOpen) this.open();
  }

  private onInput(e: Event): void {
    this.query = (e.target as HTMLInputElement).value;
    this.typed = true;
    this.active = -1;
    this.openPanel();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    const n = this.view.rows.length;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        e.preventDefault();
        if (!this.panelOpen) this.open();
        else if (n) this.active = e.key === 'ArrowDown' ? (this.active + 1) % n : this.active <= 0 ? n - 1 : this.active - 1;
        break;
      case 'Home':
      case 'End':
        // D-30 (a): rows while nothing is typed; the caret once a filter is typed.
        if (this.panelOpen && this.query === '' && n) {
          e.preventDefault();
          this.active = e.key === 'Home' ? 0 : n - 1;
        }
        break;
      case 'Enter':
        if (this.panelOpen && this.view.rows[this.active]) {
          e.preventDefault();
          this.pick(this.view.rows[this.active].value);
        } else if (this.emptied()) {
          e.preventDefault();
          this.commitEmpty();
        }
        break;
      case 'Tab':
        if (this.panelOpen) this.commitEmpty();
        break;
      case 'Backspace': {
        const input = e.target as HTMLInputElement;
        if (!this.multiple || input.value !== '' || input.selectionStart !== input.selectionEnd) break;
        const count = this.values().length;
        if (count) {
          e.preventDefault();
          void this.removeAt(count - 1);
        }
        break;
      }
    }
  }

  private onFocusOut(e: FocusEvent): void {
    const next = e.relatedTarget as Node | null;
    if (next && this.renderRoot.contains(next)) return;
    if (!this.panelOpen) return;
    // Focus left the window (another app, a browser tab): the panel closes but an emptied input writes nothing.
    if (!document.hasFocus()) this.closePanel();
    else this.commitEmpty();
  }

  /** A single picker whose input the user emptied (typing or Clear); a plain focus never counts. */
  private emptied(): boolean {
    return !this.multiple && this.panelOpen && this.typed && this.query.trim() === '';
  }

  /**
   * Leave the open panel (Enter, Tab, blur): an emptied single input writes no value (HA's combo box does the same,
   * BH-A 1), then the panel closes. Escape and a window blur close without this: they keep the value.
   */
  private commitEmpty(): void {
    if (this.emptied() && this.value !== undefined) {
      this.value = undefined;
      this.emitValue(undefined);
    }
    this.closePanel();
  }

  /** Pick a row: a single value replaces the value, a list adds it (a value already in the list changes nothing). */
  protected pick(v: string): void {
    if (this.multiple) {
      const list = this.values();
      if (!list.includes(v)) {
        this.value = [...list, v];
        this.emitValue(this.value);
      }
    } else if (v !== this.value) {
      this.value = v;
      this.emitValue(v);
    }
    this.closePanel();
    this.focusField();
  }

  private clear(): void {
    this.query = '';
    this.typed = true;
    this.active = -1;
    const input = this.input();
    if (input) input.value = '';
    this.focusField();
  }

  /** Remove the value at `index` (a chip, or Backspace), announce it, and focus the next chip, else the input. */
  protected async removeAt(index: number): Promise<void> {
    const list = this.values();
    const gone = list[index];
    if (gone === undefined) return;
    this.value = pickerValue(list.filter((_, k) => k !== index));
    this.emitValue(this.value);
    this.announce(this.tr('core.picker.removed', { label: this.labelFor(gone) }));
    await this.updateComplete;
    const next = this.renderRoot.querySelectorAll<HTMLElement>('.chips button')[index];
    if (next) next.focus();
    else this.focusField();
  }

  /** Empty the live region, then set the text in the next frame, so the same text twice is announced twice. */
  private announce(text: string): void {
    this.announcement = '';
    void this.updateComplete.then(() => requestAnimationFrame(() => (this.announcement = text)));
  }

  private onHaValue(e: CustomEvent<{ value?: unknown }>): void {
    e.stopPropagation();
    this.value = pickerValue(e.detail?.value);
    this.emitValue(this.value);
  }

  protected renderHa(): TemplateResult {
    return html`<ha-selector
      .hass=${this.hass}
      .selector=${this.selectorConfig()}
      .value=${this.haValue()}
      .label=${this.label}
      .helper=${this.hint || undefined}
      .required=${false}
      .disabled=${this.disabled}
      @value-changed=${this.onHaValue}
    ></ha-selector>`;
  }

  protected override render(): TemplateResult {
    return this.haPath ? this.renderHa() : this.renderCombo();
  }

  /** The fallback field and panel (canvas `Editors.dc.html:163-166`, plan 2.1.1). */
  protected renderCombo(): TemplateResult {
    const open = this.panelOpen;
    const list = this.values();
    const q = this.typed ? this.query : '';
    const shown = this.multiple || this.typed ? this.query : this.value ? this.labelFor(this.values()[0]) : '';
    const activeId = open && this.view.rows[this.active] ? `opt-${this.active}` : undefined;
    return html`<div class="field" @focusout=${this.onFocusOut}>
      ${this.label ? html`<label class="lbl" for="input">${this.label}</label>` : nothing}
      <div class="pfield" data-anchor @keydown=${this.onEscapeKeydown}>
        ${this.multiple && list.length
          ? html`<div class="chips">
                ${list.map((v, i) => {
                  const name = this.labelFor(v);
                  return html`<button type="button" class="chip on" aria-label=${this.tr('core.picker.remove', { label: name })} ?disabled=${this.disabled} @click=${() => void this.removeAt(i)}>${name}</button>`;
                })}
              </div>
              <span class="hint">${this.tr('core.picker.removeHint')}</span>`
          : nothing}
        <div class="combo">
          <input
            id="input"
            data-field
            type="text"
            role="combobox"
            autocomplete="off"
            aria-autocomplete="list"
            aria-controls="list"
            aria-expanded=${open ? 'true' : 'false'}
            aria-activedescendant=${activeId ?? nothing}
            ?disabled=${this.disabled}
            .value=${live(shown)}
            @focus=${this.onFocus}
            @click=${this.onClick}
            @input=${this.onInput}
            @keydown=${this.onKey}
          />
          ${open
            ? html`<button type="button" class="clear" tabindex="-1" aria-label=${this.tr('core.picker.clear')} @mousedown=${keepFocus} @click=${this.clear}>
                ${svg`<svg viewBox="0 0 24 24" aria-hidden="true"><path d=${ICONS.close}></path></svg>`}
              </button>`
            : nothing}
        </div>
      </div>
      <div
        id="list"
        class="ipanel ppanel"
        data-panel
        role="listbox"
        popover=${this.popoverSupported ? 'manual' : nothing}
        aria-label=${this.label || nothing}
        aria-multiselectable=${this.multiple ? 'true' : nothing}
        ?hidden=${!open}
        @mousedown=${keepFocus}
        @keydown=${this.onEscapeKeydown}
      >
        ${open ? this.renderRows(q, list) : nothing}
      </div>
      ${this.hint ? html`<span class="hint">${this.hint}</span>` : nothing}
      <span class="sr" role="status" aria-live="polite">${this.announcement}</span>
    </div>`;
  }

  private renderRows(q: string, list: string[]): TemplateResult {
    const { rows, more } = this.view;
    return html`${rows.map((o, i) => {
      const selected = this.multiple ? list.includes(o.value) : i === this.active;
      return html`<div
        id="opt-${i}"
        class=${i === this.active ? 'prow on' : 'prow'}
        role="option"
        aria-selected=${selected ? 'true' : 'false'}
        @click=${() => this.pick(o.value)}
      >
        <div class="pname">
          <span>${bold(o.label, q)}</span>
          ${o.secondary !== undefined ? html`<span class="hint">${bold(o.secondary, q)}</span>` : nothing}
        </div>
      </div>`;
    })}
    ${rows.length ? nothing : html`<div class="prow note"><span class="hint">${this.tr('core.picker.noMatch')}</span></div>`}
    ${more ? html`<div class="prow note"><span class="hint">${this.tr('core.picker.narrow')}</span></div>` : nothing}`;
  }
}
