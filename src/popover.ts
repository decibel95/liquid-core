import { css, html, svg, unsafeCSS, type CSSResult, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { DIAL, MENU, MENU_CHECK, TILE, menuStyles } from './chrome';
import type { EditorT } from './editor';
import { LIQUID_FONT_STACK } from './font';
import type { SliderMotion } from './slider';
import { THEME_VARS } from './tokens';

/** One row of the choice list: the raw option written and the label shown (P6-TOK-19). */
export interface ChoiceOption {
  value: string;
  label: string;
}

/**
 * Why the choice list closed: focus goes back to the anchor on `escape`, `pick` and `tab` (P6-TOK-20, GD7-7, D-35), and
 * on every other reason but `outside` when focus was in the list (BH-B 5). `refresh` is a refresh with no options left.
 */
export type ChoiceCloseReason = 'pick' | 'escape' | 'tab' | 'outside' | 'scroll' | 'resize' | 'edit' | 'refresh' | 'disconnect';

/** GD7-6: the type-ahead buffer lives this long after the last key. */
const TYPE_AHEAD_MS = 500;

/** A box on screen, in viewport px (a DOMRect has these). */
export interface PopoverAnchor {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

/** Where the popover goes: under or over the anchor and its box in viewport px. */
export interface PopoverPlacement {
  side: 'below' | 'above';
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

/**
 * The popover's placement (GD7-7): MENU.popover.gap under the anchor, flipped above when the list does not fit below
 * and fits above, else on the larger side with a shorter height; shifted sideways to stay in the viewport, as wide as
 * the anchor and at least MENU.popover.minWidth. The viewport margin is the gap too (no new number). `size.height` is
 * the list's natural height (capped at MENU.maxHeight here); `size.width` is not read: the width follows the anchor
 * with a minimum of MENU.popover.minWidth (P6-TOK-8). A pure function.
 */
export function placePopover(anchor: PopoverAnchor, size: { width: number; height: number }, viewport: { width: number; height: number }): PopoverPlacement {
  const gap = MENU.popover.gap;
  const width = Math.max(0, Math.min(Math.max(anchor.width, MENU.popover.minWidth), viewport.width - 2 * gap));
  const left = Math.max(gap, Math.min(anchor.left, viewport.width - width - gap));
  const want = Math.min(size.height, MENU.maxHeight);
  const below = viewport.height - anchor.bottom - 2 * gap;
  const above = anchor.top - 2 * gap;
  if (want <= below) return { side: 'below', top: anchor.bottom + gap, left, width, maxHeight: want };
  if (want <= above) return { side: 'above', top: anchor.top - gap - want, left, width, maxHeight: want };
  if (below >= above) return { side: 'below', top: anchor.bottom + gap, left, width, maxHeight: Math.max(0, below) };
  const h = Math.max(0, above);
  return { side: 'above', top: anchor.top - gap - h, left, width, maxHeight: h };
}

const supportsPopover = (): boolean => typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';

/**
 * The choice list popover of select and input_select tiles and badges (plan 2.1.5; P6-CHO-13 A, P6-TOK-8, 9, 20,
 * GD7-6 to GD7-9). The host renders `renderChoiceList(ctl, ...)` (outside any clipping or backdrop-filter element of
 * its own where it can: the native Popover API puts the list in the top layer, the fixed fallback does not escape a
 * clipping ancestor) and adds `popoverStyles`; the host sets `aria-expanded` on the anchor from `isOpen`.
 *
 * While open one listener set sits on `window` (capture `pointerdown`, capture `scroll`, `resize`); close removes it.
 * The list closes on an outside pointerdown (the anchor counts as inside, so its own click toggles), on a scroll that
 * moved the anchor, on a window resize, on disconnect and when the host's `preview` or `editMode` is true.
 */
export class ChoiceListController implements ReactiveController {
  private _open = false;
  private _anchor?: HTMLElement;
  private _options: readonly ChoiceOption[] = [];
  private _selected: string | undefined;
  private _active: string | undefined;
  private _onPick?: (value: string) => void;
  private _buffer = '';
  private _bufferTimer?: ReturnType<typeof setTimeout>;
  private _anchorAt = { top: 0, left: 0 };
  private _needFocus = false;
  private _needScroll = false;
  /** After a refresh: the focused row is scrolled into view inside the panel, nearest edge (BH-B 6). */
  private _needReveal = false;
  private _roots = new Set<ShadowRoot>();

  constructor(readonly host: ReactiveControllerHost & HTMLElement & { readonly renderRoot: HTMLElement | DocumentFragment }) {
    host.addController(this);
  }

  /** True while the list is open. */
  get isOpen(): boolean {
    return this._open;
  }

  /** The anchor the list is open under. */
  get anchor(): HTMLElement | undefined {
    return this._open ? this._anchor : undefined;
  }

  /** The rows, the checked option and the row that holds focus (read by `renderChoiceList`). */
  get options(): readonly ChoiceOption[] {
    return this._options;
  }
  get selected(): string | undefined {
    return this._selected;
  }
  get active(): string | undefined {
    return this._active;
  }

  /** Open the list under `anchor` with `selected` checked; `onPick` gets the raw option. Focus goes to the selected row. */
  open(anchor: HTMLElement, options: readonly ChoiceOption[], selected: string | undefined, onPick: (value: string) => void): void {
    if (!options.length) return;
    if (this._open) this._detach();
    this._open = true;
    this._anchor = anchor;
    this._options = options;
    this._selected = selected;
    this._active = options.some((o) => o.value === selected) ? selected : options[0].value;
    this._onPick = onPick;
    this._buffer = '';
    this._needFocus = true;
    this._needScroll = true;
    const rect = anchor.getBoundingClientRect();
    this._anchorAt = { top: rect.top, left: rect.left };
    window.addEventListener('pointerdown', this._outside, true);
    window.addEventListener('scroll', this._scroll, true);
    // A scroll event is not composed: a scroller inside a shadow root never reaches window, so every shadow root above the anchor listens too.
    for (let n: Node | null = anchor; n; ) {
      n = (n as Element).assignedSlot ?? n.parentNode;
      if (n instanceof ShadowRoot) {
        this._roots.add(n);
        n.addEventListener('scroll', this._scroll, true);
        n = n.host;
      }
    }
    window.addEventListener('resize', this._resize);
    this.host.requestUpdate();
  }

  /**
   * Close the list. Focus goes back to the anchor on `pick`, `escape` and `tab` (on Tab before the browser moves on,
   * so the move starts at the anchor, as the media card does). On the other reasons it goes back only when it was in
   * the list, so it is not lost with the panel, without scrolling the page; `outside` leaves it alone (the pointer went
   * somewhere else).
   */
  close(reason: ChoiceCloseReason): void {
    if (!this._open) return;
    const anchor = this._anchor;
    const panel = this._panel();
    const root = panel?.getRootNode() as ShadowRoot | Document | undefined;
    const focusInside = !!root?.activeElement && !!panel?.contains(root.activeElement);
    this._open = false;
    this._detach();
    try {
      if (panel?.matches(':popover-open')) panel.hidePopover();
    } catch {
      // Not showing, or already removed.
    }
    if (reason === 'pick' || reason === 'escape' || reason === 'tab') anchor?.focus();
    else if (focusInside && reason !== 'outside') anchor?.focus({ preventScroll: true });
    this.host.requestUpdate();
  }

  /**
   * The options changed while open (GD7-8): the list refreshes in place; focus stays on the same option if it still
   * exists, else it goes to the selected one (else the first row).
   */
  refresh(options: readonly ChoiceOption[], selected: string | undefined): void {
    if (!this._open) return;
    if (!options.length) return this.close('refresh');
    this._options = options;
    this._selected = selected;
    if (!options.some((o) => o.value === this._active)) {
      this._active = options.some((o) => o.value === selected) ? selected : options[0].value;
    }
    this._buffer = '';
    this._needFocus = true;
    this._needReveal = true;
    this.host.requestUpdate();
  }

  hostConnected(): void {}

  hostDisconnected(): void {
    this.close('disconnect');
  }

  hostUpdated(): void {
    if (!this._open) return;
    const host = this.host as { preview?: boolean; editMode?: boolean };
    if (host.preview === true || host.editMode === true) return this.close('edit');
    const panel = this._panel();
    if (!panel) return;
    if (supportsPopover()) {
      try {
        if (!panel.matches(':popover-open')) panel.showPopover();
      } catch {
        // Not connected yet: the next update shows it.
      }
    }
    this._place(panel);
    if (this._needScroll) {
      this._needScroll = false;
      const row = this._row(this._selected);
      if (row) panel.scrollTop = Math.max(0, row.offsetTop - (panel.clientHeight - row.offsetHeight) / 2);
    }
    if (this._needFocus) {
      this._needFocus = false;
      this._row(this._active)?.focus({ preventScroll: true });
    }
    if (this._needReveal) {
      this._needReveal = false;
      const row = this._row(this._active);
      if (row) {
        // Inside the panel only (scrollIntoView could move the page too): the nearest edge, as block nearest does.
        const top = row.offsetTop;
        const bottom = top + row.offsetHeight;
        if (top < panel.scrollTop) panel.scrollTop = top;
        else if (bottom > panel.scrollTop + panel.clientHeight) panel.scrollTop = bottom - panel.clientHeight;
      }
    }
  }

  /** Pick a row by its raw value (a click, Enter or Space): the list closes with focus back on the anchor, then `onPick` runs. */
  pick(value: string): void {
    if (!this._open) return;
    const onPick = this._onPick;
    this.close('pick');
    onPick?.(value);
  }

  /** A row received focus (a click or a script). */
  setActive(value: string): void {
    if (this._active === value) return;
    this._active = value;
    this.host.requestUpdate();
  }

  /**
   * The panel's keydown (TOK-20, GD7-6): Up and Down with wrap, Home and End, Enter and Space, Escape, Tab, type-ahead.
   * PageUp and PageDown only have their default prevented (no move): the page behind never scrolls (BH-B 5).
   */
  onKeydown(e: KeyboardEvent): void {
    if (!this._open || e.isComposing) return;
    const rows = this._options;
    const at = rows.findIndex((o) => o.value === this._active);
    const go = (to: number): void => {
      e.preventDefault();
      this._buffer = '';
      this._move(rows[(to + rows.length) % rows.length]?.value);
    };
    switch (e.key) {
      case 'ArrowDown':
        return go(at + 1);
      case 'ArrowUp':
        return go(at < 0 ? rows.length - 1 : at - 1);
      case 'Home':
        return go(0);
      case 'End':
        return go(rows.length - 1);
      case 'PageUp':
      case 'PageDown':
        e.preventDefault();
        return;
      case 'Escape':
        // The first Escape closes the list only; HA's dialog around the card closes on the second (GD7-13).
        e.preventDefault();
        e.stopPropagation();
        return this.close('escape');
      case 'Tab':
        return this.close('tab');
      case 'Enter':
        e.preventDefault();
        if (at >= 0) this.pick(rows[at].value);
        return;
      case ' ':
        e.preventDefault();
        if (this._buffer) return this._typeAhead(' ');
        if (at >= 0) this.pick(rows[at].value);
        return;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          this._typeAhead(e.key);
        }
    }
  }

  private _typeAhead(char: string): void {
    this._buffer += char.toLocaleLowerCase();
    clearTimeout(this._bufferTimer);
    this._bufferTimer = setTimeout(() => (this._buffer = ''), TYPE_AHEAD_MS);
    const hit = this._options.find((o) => o.label.toLocaleLowerCase().startsWith(this._buffer));
    if (hit) this._move(hit.value);
  }

  private _move(value: string | undefined): void {
    if (value === undefined) return;
    this._active = value;
    this._row(value)?.focus();
    this.host.requestUpdate();
  }

  private _panel(): HTMLElement | null {
    return this.host.renderRoot?.querySelector<HTMLElement>('.lc-pop') ?? null;
  }

  private _row(value: string | undefined): HTMLElement | null {
    if (value === undefined) return null;
    for (const el of this._panel()?.querySelectorAll<HTMLElement>('.mitem') ?? []) if (el.dataset.value === value) return el;
    return null;
  }

  /** Size the panel under or over the anchor; in the fixed fallback a transformed ancestor shifts it, which is measured and undone. */
  private _place(panel: HTMLElement): void {
    const anchor = this._anchor;
    if (!anchor) return;
    const a = anchor.getBoundingClientRect();
    this._anchorAt = { top: a.top, left: a.left };
    panel.style.maxHeight = `${MENU.maxHeight}px`;
    const natural = panel.scrollHeight;
    const p = placePopover(
      { top: a.top, bottom: a.bottom, left: a.left, width: a.width },
      { width: panel.offsetWidth, height: natural > 0 ? natural : MENU.maxHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    panel.style.width = `${p.width}px`;
    panel.style.maxHeight = `${p.maxHeight}px`;
    panel.style.left = `${p.left}px`;
    panel.style.top = `${p.top}px`;
    const got = panel.getBoundingClientRect();
    if (got.width > 0 && (Math.abs(got.left - p.left) > 0.5 || Math.abs(got.top - p.top) > 0.5)) {
      panel.style.left = `${p.left - (got.left - p.left)}px`;
      panel.style.top = `${p.top - (got.top - p.top)}px`;
    }
  }

  private _detach(): void {
    window.removeEventListener('pointerdown', this._outside, true);
    window.removeEventListener('scroll', this._scroll, true);
    for (const r of this._roots) r.removeEventListener('scroll', this._scroll, true);
    this._roots.clear();
    window.removeEventListener('resize', this._resize);
    clearTimeout(this._bufferTimer);
    this._buffer = '';
  }

  private readonly _outside = (e: Event): void => {
    const path = e.composedPath();
    const panel = this._panel();
    if ((panel && path.includes(panel)) || (this._anchor && path.includes(this._anchor))) return;
    this.close('outside');
  };

  /** Only a scroll that moved the anchor closes the list: a late scroll event right after open must not (prototype NOTES, Other choices). */
  private readonly _scroll = (e: Event): void => {
    const panel = this._panel();
    if (panel && e.composedPath().includes(panel)) return;
    const rect = this._anchor?.getBoundingClientRect();
    if (!rect || (Math.abs(rect.top - this._anchorAt.top) < 0.5 && Math.abs(rect.left - this._anchorAt.left) < 0.5)) return;
    this.close('scroll');
  };

  private readonly _resize = (): void => this.close('resize');
}

/**
 * The open choice list (`role="menu"` with `aria-label` "<name> options", rows `role="menuitemradio"` with
 * `aria-checked`), on the MENU.popover surface. Renders nothing while closed. Render it outside any clipping
 * (`overflow: hidden`) element of the card: the fixed fallback does not escape one, the top layer does. `motion` is the card's look.motion.
 */
export function renderChoiceList(ctl: ChoiceListController, opts: { label: string; t: EditorT; motion?: SliderMotion }): TemplateResult {
  if (!ctl.isOpen) return html``;
  const classes = `lc-pop${supportsPopover() ? '' : ' fb'}${opts.motion === 'minimal' ? ' still' : ''}`;
  return html`<div
    class=${classes}
    popover="manual"
    role="menu"
    tabindex="-1"
    aria-label=${opts.t('core.choice.list', { name: opts.label })}
    @keydown=${(e: KeyboardEvent) => ctl.onKeydown(e)}
  >
    ${repeat(
      ctl.options,
      (o) => o.value,
      (o) => html`<button
        class="mitem"
        type="button"
        role="menuitemradio"
        tabindex=${o.value === ctl.active ? '0' : '-1'}
        aria-checked=${o.value === ctl.selected ? 'true' : 'false'}
        data-value=${o.value}
        @click=${() => ctl.pick(o.value)}
        @focus=${() => ctl.setActive(o.value)}
      >
        <span class="mlabel" dir="auto">${o.label}</span
        >${svg`<svg class="mcheck" viewBox="0 0 24 24" aria-hidden="true"><path d=${MENU_CHECK}></path></svg>`}
      </button>`,
    )}
  </div>`;
}

/**
 * The choice list rules (P6-TOK-8, P6-TOK-9): the tile frame as one glass surface (--lc-bg, blur, saturate, edge, shine,
 * tile shadow), the MENU panel numbers, no inner tint, no colour. Includes `menuStyles` for the row rules. The panel is
 * shown by the Popover API (`:popover-open`) or, without it, by the `fb` class at z-index 5 (OD-3: above HA's header
 * at 4, below 2025.1 dialogs at 8). Nothing moves, so there is no transition to switch off; the reduced-motion and
 * `still` rules are a guard.
 */
export const popoverStyles: CSSResult = css`
  ${menuStyles}
  .lc-pop {
    position: fixed;
    inset: auto;
    margin: 0;
    border: 0;
    z-index: 5;
    box-sizing: border-box;
    min-width: ${MENU.popover.minWidth}px;
    max-height: ${MENU.maxHeight}px;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--lc-track) transparent;
    padding: ${MENU.panel.padding}px;
    flex-direction: column;
    gap: ${MENU.row.gap}px;
    border-radius: ${MENU.panel.radius}px;
    font-family: ${unsafeCSS(LIQUID_FONT_STACK)};
    -webkit-font-smoothing: antialiased;
    color: var(--lc-fg);
    background: var(--lc-bg);
    backdrop-filter: blur(var(${unsafeCSS(THEME_VARS.blur)}, ${TILE.blur}px)) saturate(${DIAL.saturate}%);
    -webkit-backdrop-filter: blur(var(${unsafeCSS(THEME_VARS.blur)}, ${TILE.blur}px)) saturate(${DIAL.saturate}%);
    box-shadow:
      inset 0 0 0 1px var(--lc-edge),
      inset 0 1px 0 var(--lc-shine),
      ${unsafeCSS(TILE.shadow)};
  }
  .lc-pop .mitem {
    flex: none;
  }
  /* The author display would beat the UA's display: none of a closed popover, so it is set only while open. */
  .lc-pop:popover-open {
    display: flex;
  }
  .lc-pop.fb {
    display: flex;
  }
  @media (prefers-reduced-motion: reduce) {
    .lc-pop,
    .lc-pop .mitem {
      transition: none;
      animation: none;
    }
  }
  .lc-pop.still,
  .lc-pop.still .mitem {
    transition: none;
    animation: none;
  }
`;
