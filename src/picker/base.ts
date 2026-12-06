import { LitElement, css, type CSSResultGroup, type PropertyValues } from 'lit';
import { property, state } from 'lit/decorators.js';
import { editorStyles, type EditorT } from '../editor';
import { coreT } from '../i18n';
import { PICKER } from '../tokens';
import type { HomeAssistant } from '../types';
import { loadHaSelectors } from './loader';

/** True where the Popover API exists: the panel then goes to the top layer, so HA's dialog never clips it (D-11). */
const POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

/**
 * The picker's own rules on top of editorStyles (plan 2.1.1): the `.combo` field box with the core input values
 * (editorStyles `input[type='text']`: min-height 40, radius 10, 1 px divider border, card background, padding 0 12), the
 * inner combobox input reset inside it, the existing 2 px primary focus outline on the box, the 40 x 40 Clear button,
 * the name-over-id row text, the panel's placement box and the visually hidden live region. The panel look itself
 * (`.ipanel`, `.prow`, `.prow.on`, `.chip`, `.chips`) is the shared editorStyles rule set; nothing here adds a value.
 * The z-index 5 applies only without the Popover API (OD-3, D-11: above HA's header 4, below 2025.1 dialogs 8).
 */
const pickerStyles = css`
  .pfield {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .combo {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    box-sizing: border-box;
    border-radius: 10px;
    border: 1px solid var(--divider-color);
    background: var(--card-background-color);
    color: var(--primary-text-color);
    padding: 0 12px;
  }
  .combo:focus-within {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }
  .combo input[role='combobox'] {
    flex: 1;
    min-width: 0;
    min-height: 0;
    border: none;
    border-radius: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    padding: 0;
    outline: none;
  }
  .clear {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 40px;
    height: 40px;
    margin: -1px -12px -1px 0;
    padding: 0;
    border: none;
    background: none;
    color: var(--secondary-text-color);
    cursor: pointer;
  }
  .clear svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ppanel {
    position: fixed;
    inset: auto;
    margin: 0;
    box-sizing: border-box;
    overflow-y: auto;
    z-index: 5;
  }
  .ppanel[hidden] {
    display: none;
  }
  .pname {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 1.3;
  }
  .pname > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
    border: 0;
  }
`;

/**
 * The picker family's base element (Liquid Home 0.7, plan 2.1.1; P6-TOK-17, P6-TOK-20, GD7-13, GD7-14). An exported
 * class that each product defines under its own prefix (D-5): core registers no element. Subclasses draw HA's
 * `ha-selector` when it is defined, else their own field and panel (combobox.ts, icon.ts).
 *
 * The base owns the panel's open state, its placement (placePanel(), the top layer where the Popover API exists) and
 * the Escape mechanism (GD7-13, OD-1). A subclass marks three elements in its shadow root and binds one handler:
 * - `data-field`: the element focus returns to (the combobox input, the icon picker's text field);
 * - `data-anchor`: the box the panel is placed against (the field box, chips row included);
 * - `data-panel`: the panel, with the class `ppanel`, and `popover="manual"` when popoverSupported is true;
 * - `@keydown=${this.onEscapeKeydown}` on the field (or an element around it) and on the panel.
 */
export class LiquidPickerBase extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  /** The product's translate function; it must resolve the `core.picker.*` keys of the core layer. */
  @property({ attribute: false }) t?: EditorT;
  /** The picked value: one id, or a list for a `multiple` picker. Undefined when empty. */
  @property({ attribute: false }) value?: string | string[];
  @property() label = '';
  @property() hint = '';
  @property({ type: Boolean }) disabled = false;

  /** Whether the panel is open. Change it through openPanel() and closePanel(). */
  @state() protected panelOpen = false;
  /** True once `ha-selector` is defined (the pickers with an HA path call watchHaSelectors()). */
  @state() protected haReady = false;

  /**
   * escapeKeydown(), bound once here, so the same function is added and removed as a listener. Subclasses inherit it
   * and never replace it (the icon picker uses it unchanged, plan 2.1.2).
   */
  protected readonly onEscapeKeydown: (e: KeyboardEvent) => void;
  /** dialogCancel(), bound once here: the one-shot capture listener for `cancel` and the converted `wa-hide` (OD-1). */
  protected readonly onDialogCancel: (e: Event) => void;

  /** Set by an Escape that closed the panel, until the next task: dialogCancel() acts only while it is set. */
  private escapeArmed = false;
  private escapeTimer?: ReturnType<typeof setTimeout>;
  /** The one-shot listeners of the armed Escape, removed together in the next task or on disconnect. */
  private escapeTargets: [EventTarget, string][] = [];
  /** The shadow roots in the field's flat-tree ancestor chain that carry a capture `scroll` listener while open. */
  private scrollRoots: ShadowRoot[] = [];
  /** panelLayoutKey() at the last placement: the panel is placed again only when it changes. */
  private placedKey?: string;
  private readonly onViewportChange = (e?: Event): void => {
    // A scroll in the panel (its own, or a list inside it such as the icon panel's .pscroll) moves nothing (BH-A 4).
    if (e?.type === 'scroll' && this.panelElement()?.contains(e.target as Node)) return;
    this.layoutPanel();
  };

  constructor() {
    super();
    this.onEscapeKeydown = this.escapeKeydown.bind(this);
    this.onDialogCancel = this.dialogCancel.bind(this);
  }

  /**
   * The keydown handler of the field and the panel (OD-1, GD7-13). With a panel open and no IME composition, Escape is
   * stopped (`stopPropagation`, so HA's dialog keydown handlers never see it, and `preventDefault`, so the browser
   * raises no close request), the panel closes, focus returns to the field, and until the next task onDialogCancel is
   * a one-shot capture listener for `cancel` on every `<dialog>` in the event's `composedPath()` and on the host of the
   * shadow root each sits in, and for the converted `wa-hide` on that host (HA 2026's `wa-dialog`). With no panel open,
   * or during composition, it does nothing and HA's dialog closes as usual. No window listener is added (OD-1).
   */
  protected escapeKeydown(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || e.isComposing || !this.panelOpen) return;
    e.stopPropagation();
    e.preventDefault();
    this.closePanel();
    this.focusField();
    this.disarmEscape();
    this.escapeArmed = true;
    for (const node of e.composedPath()) {
      if (typeof HTMLDialogElement === 'undefined' || !(node instanceof HTMLDialogElement)) continue;
      this.guard(node, 'cancel');
      const root = node.getRootNode();
      if (root instanceof ShadowRoot) {
        this.guard(root.host, 'cancel');
        this.guard(root.host, 'wa-hide');
      }
    }
    this.escapeTimer = setTimeout(() => this.disarmEscape(), 0);
  }

  /**
   * The one-shot `cancel` (and `wa-hide`) listener: while the flag of escapeKeydown() is set it calls
   * `stopImmediatePropagation()` and `preventDefault()`, so HA's dialog stays open (OD-1); otherwise it does nothing.
   */
  protected dialogCancel(e: Event): void {
    if (!this.escapeArmed) return;
    e.stopImmediatePropagation();
    e.preventDefault();
  }

  private guard(target: EventTarget, type: string): void {
    if (this.escapeTargets.some(([t, n]) => t === target && n === type)) return;
    target.addEventListener(type, this.onDialogCancel, { capture: true, once: true });
    this.escapeTargets.push([target, type]);
  }

  private disarmEscape(): void {
    clearTimeout(this.escapeTimer);
    this.escapeTimer = undefined;
    this.escapeArmed = false;
    for (const [target, type] of this.escapeTargets) target.removeEventListener(type, this.onDialogCancel, { capture: true });
    this.escapeTargets = [];
  }

  /** Open the panel; it is placed after the next render. A disabled picker stays closed. */
  protected openPanel(): void {
    if (!this.disabled) this.panelOpen = true;
  }

  /** Close the panel. Subclasses that keep more panel state extend it and call super. */
  protected closePanel(): void {
    this.panelOpen = false;
  }

  /** Move focus to the `data-field` element (after a pick, an Escape, a chip removal). */
  protected focusField(): void {
    this.renderRoot.querySelector<HTMLElement>('[data-field]')?.focus();
  }

  /**
   * Draw HA's selector when it is defined: haReady is true at once when it is, else once loadHaSelectors() resolves
   * true. Called from connectedCallback by the pickers that have an HA path.
   */
  protected watchHaSelectors(): void {
    if (customElements.get('ha-selector')) {
      this.haReady = true;
      return;
    }
    void loadHaSelectors().then((ok) => {
      if (ok && this.isConnected) this.haReady = true;
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.disarmEscape();
    this.watchViewport(false);
    this.hidePanelLayer();
    this.panelOpen = false;
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    // HA's selector replaces the fallback: an open panel closes first, so its listeners go with it.
    if (changed.has('haReady') && this.haReady && this.panelOpen) this.closePanel();
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (changed.has('panelOpen')) {
      this.watchViewport(this.panelOpen);
      if (this.panelOpen) this.layoutPanel();
      else this.hidePanelLayer();
    } else if (this.panelOpen && this.panelLayoutKey() !== this.placedKey) this.layoutPanel();
  }

  /**
   * What the panel's height depends on (the combobox: its row count). The open panel is placed at open, on a window
   * resize or scroll, a visual viewport resize, a scroll in a shadow root above the field, and when this key changes;
   * never on another re-render, so a `hass` update keeps the panel's scroll position.
   */
  protected panelLayoutKey(): string {
    return '';
  }

  private watchViewport(on: boolean): void {
    for (const root of this.scrollRoots) root.removeEventListener('scroll', this.onViewportChange, { capture: true });
    this.scrollRoots = [];
    if (on) {
      window.addEventListener('resize', this.onViewportChange);
      window.addEventListener('scroll', this.onViewportChange, { capture: true });
      window.visualViewport?.addEventListener('resize', this.onViewportChange);
      // A scroll inside a shadow root (HA's dialog body) is not composed, so the window never sees it: listen on every
      // shadow root from the field up to the document, through assigned slots.
      const start: Node = this.renderRoot?.querySelector('[data-anchor]') ?? this;
      for (let n: Node | null = start; n; ) {
        if (n instanceof ShadowRoot) {
          this.scrollRoots.push(n);
          n = n.host;
        } else n = (n as Element).assignedSlot ?? n.parentNode;
      }
      for (const root of this.scrollRoots) root.addEventListener('scroll', this.onViewportChange, { capture: true });
    } else {
      window.removeEventListener('resize', this.onViewportChange);
      window.removeEventListener('scroll', this.onViewportChange, { capture: true });
      window.visualViewport?.removeEventListener('resize', this.onViewportChange);
    }
  }

  private panelElement(): HTMLElement | null {
    return this.renderRoot?.querySelector<HTMLElement>('[data-panel]') ?? null;
  }

  private hidePanelLayer(): void {
    const panel = this.panelElement();
    if (POPOVER && panel?.matches(':popover-open')) panel.hidePopover();
  }

  /**
   * Place the open panel against the `data-anchor` box (GD7-14): its natural height (rows plus padding 8 top and
   * bottom and the 1 px borders, the rows at most PICKER.maxHeight) below, above, or on the larger side with a shorter
   * height, inside the visual viewport.
   */
  protected layoutPanel(): void {
    const panel = this.panelElement();
    const anchor = this.renderRoot?.querySelector<HTMLElement>('[data-anchor]');
    if (!panel || !anchor || !this.panelOpen) return;
    if (POPOVER && panel.hasAttribute('popover') && !panel.matches(':popover-open')) panel.showPopover();
    const vv = window.visualViewport;
    const viewport = { width: vv?.width ?? window.innerWidth, height: vv?.height ?? window.innerHeight, top: vv?.offsetTop ?? 0, left: vv?.offsetLeft ?? 0 };
    this.placedKey = this.panelLayoutKey();
    // scrollHeight is the content height whatever max-height is set, so the scroll position is never reset here.
    const natural = Math.min(panel.scrollHeight + 2, PICKER.maxHeight + 2 * PICKER.padding + 2);
    const at = placePanel(anchor.getBoundingClientRect(), { height: natural }, viewport);
    Object.assign(panel.style, { top: `${at.top}px`, left: `${at.left}px`, width: `${at.width}px`, maxHeight: `${at.maxHeight}px` });
    panel.dataset.side = at.side;
  }

  /** A string through the product's `t`, or the core strings in the user's language when no `t` was given. */
  protected tr(key: string, vars?: Record<string, string | number>): string {
    return this.t ? this.t(key, vars) : coreT(this.hass, key, vars);
  }

  /** Fire `value-changed` with `{ value }` (bubbles, composed), the event HA's editors listen for. */
  protected emitValue(value: string | string[] | undefined): void {
    this.dispatchEvent(new CustomEvent('value-changed', { detail: { value }, bubbles: true, composed: true }));
  }

  /** Whether the panel should carry `popover="manual"`: the Popover API exists in this browser. */
  protected get popoverSupported(): boolean {
    return POPOVER;
  }

  /** The shared editor rules (`.ipanel`, `.prow`, `.prow.on`, `.chip`, `.chips`, `.hint`) first, then the picker's own. */
  static override styles: CSSResultGroup = [editorStyles, pickerStyles];
}

/** A box on screen, in viewport px (a DOMRect has these). */
export interface PanelAnchor {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

/**
 * The viewport the panel must fit in (the visual viewport when the phone keyboard is up): its size, and its offset in
 * the layout viewport (`visualViewport.offsetTop` and `offsetLeft`; 0 when left out).
 */
export interface PanelViewport {
  width: number;
  height: number;
  top?: number;
  left?: number;
}

/** Where the panel goes: under or over the anchor, its box in viewport px and the height it may use. */
export interface PanelPlacement {
  side: 'below' | 'above';
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

/**
 * The picker panel's placement (GD7-14), a pure function: below the anchor at PICKER.gap when `size.height` fits
 * there; else above it at the same gap when it fits there; else on the larger side with the height that side has. The
 * width is the anchor's; the left edge shifts to stay inside the viewport where the anchor's width allows.
 */
export function placePanel(anchor: PanelAnchor, size: { height: number }, viewport: PanelViewport): PanelPlacement {
  const vTop = viewport.top ?? 0;
  const vLeft = viewport.left ?? 0;
  const below = Math.max(0, vTop + viewport.height - anchor.bottom - PICKER.gap);
  const above = Math.max(0, anchor.top - vTop - PICKER.gap);
  const height = Math.max(0, size.height);
  let side: PanelPlacement['side'] = 'below';
  let maxHeight = height;
  if (height > below) {
    if (height <= above) side = 'above';
    else if (above > below) {
      side = 'above';
      maxHeight = Math.floor(above);
    } else maxHeight = Math.floor(below);
  }
  const top = side === 'below' ? anchor.bottom + PICKER.gap : anchor.top - PICKER.gap - maxHeight;
  const left = Math.max(vLeft, Math.min(anchor.left, vLeft + viewport.width - anchor.width));
  return { side, top, left, width: anchor.width, maxHeight };
}
