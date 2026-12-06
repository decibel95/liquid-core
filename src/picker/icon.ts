import { css, html, nothing, type CSSResult, type CSSResultGroup, type TemplateResult } from 'lit';
import { state } from 'lit/decorators.js';
import { ICONS, type IconKey } from '../icons';
import { MDI_ICONS, iconFor } from '../mdi';
import { PICKER } from '../tokens';
import { LiquidPickerBase } from './base';

const glyph = (key: IconKey) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d=${ICONS[key]}></path></svg>`;

/**
 * Icon picker (plan 2.1.2, P6-CHO-20 A, P6-TOK-15, D-8): a text field plus one panel under it with a search field, a
 * 7-column grid of every ICONS key and rows for the MDI_ICONS names with the glyph they map to. A free typed value is
 * kept, with the `core.picker.unknownIcon` hint when iconFor() does not know it. The panel is the TOK-15 `.ipanel` of
 * `editorStyles` (no shadow, max height 280) and sits in the editor flow under the field.
 *
 * Keyboard: Arrow keys move through the grid and the rows, Home and End go to the first and last cell, ArrowDown in the
 * field opens the panel and moves into its search field, Enter in the field commits what was typed, Tab closes. Escape
 * closing only the panel (GD7-13) is the inherited LiquidPickerBase handler, attached on the wrapper that holds the
 * field and the panel; this class does not override it. The value is the picked ICONS key or `mdi:` name, or the free
 * text; an empty field emits `undefined`.
 */
export class LiquidIconPicker extends LiquidPickerBase {
  @state() private query = '';
  /** What is typed in the field and not committed yet; undefined shows the value. */
  @state() private draft: string | undefined;

  static override styles: CSSResultGroup = [
    ...(LiquidPickerBase.styles as CSSResult[]),
    css`
      .wrap {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .pv {
        display: inline-flex;
        width: 20px;
        height: 20px;
        flex: none;
        color: var(--secondary-text-color);
      }
      .pv svg,
      .tog svg,
      .cell svg {
        fill: none;
        stroke: currentColor;
        stroke-width: 2;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      .pv svg {
        width: 20px;
        height: 20px;
      }
      .tog {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
        width: 40px;
        min-height: 40px;
        margin: -1px -12px -1px 0;
        padding: 0;
        border: none;
        background: none;
        color: var(--secondary-text-color);
        cursor: pointer;
      }
      .tog svg {
        width: 16px;
        height: 16px;
      }
      .search {
        min-height: 36px;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 4px;
        flex: none;
      }
      .rows {
        display: flex;
        flex-direction: column;
        flex: none;
      }
      .cell {
        display: flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        height: 44px;
        padding: 0;
        border-radius: 10px;
        border: 1px solid var(--divider-color);
        background: none;
        color: var(--primary-text-color);
        cursor: pointer;
      }
      .cell.on {
        background: var(--primary-color);
        border-color: var(--primary-color);
        color: var(--text-primary-color);
      }
      .cell svg {
        width: 22px;
        height: 22px;
      }
      .cell:focus-visible,
      .prow:focus-visible {
        outline-offset: -2px;
      }
      .mono {
        font-family: ui-monospace, 'SF Mono', Menlo, monospace;
        font-size: 13px;
      }
      .to {
        margin-inline-start: auto;
        font-size: 12px;
        color: var(--secondary-text-color);
      }
      .none {
        padding: 0 8px;
        font-size: 12px;
        color: var(--secondary-text-color);
      }
    `,
  ];

  private readonly panelId = `icon-panel-${Math.random().toString(36).slice(2, 8)}`;

  private readonly onPointerDown = (e: Event) => {
    if (!e.composedPath().includes(this)) this.closePanel();
  };

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener('pointerdown', this.onPointerDown, true);
  }

  override disconnectedCallback(): void {
    document.removeEventListener('pointerdown', this.onPointerDown, true);
    super.disconnectedCallback();
  }

  private get current(): string {
    return (Array.isArray(this.value) ? this.value[0] : this.value) ?? '';
  }

  /** Open the panel through the base (placement, top layer); `focusSearch` moves focus to the search field. */
  private show(focusSearch = false): void {
    if (this.disabled) return;
    if (!this.panelOpen) {
      this.query = '';
      this.openPanel();
    }
    if (focusSearch) void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLInputElement>('.search input')?.focus());
  }

  /** The base closes the panel and Escape returns focus to `[data-field]`; the search text is reset here, nothing is committed. */
  protected override closePanel(): void {
    super.closePanel();
    this.query = '';
  }

  /** The panel's height follows what the filter leaves: the query and the cell and row count. */
  protected override panelLayoutKey(): string {
    const q = this.query.trim().toLowerCase();
    const cells = (Object.keys(ICONS) as IconKey[]).filter((k) => !q || k.toLowerCase().includes(q)).length;
    const rows = Object.entries(MDI_ICONS).filter(([name, key]) => !q || name.includes(q) || key.toLowerCase().includes(q)).length;
    return `${cells}|${rows}`;
  }

  /** Commit the typed text or a pick: nothing is emitted when the value does not change. */
  private commit(text: string): void {
    const v = text.trim();
    this.draft = undefined;
    if (v === this.current) return;
    this.emitValue(v === '' ? undefined : v);
  }

  private pick(name: string): void {
    this.commit(name);
    this.closePanel();
    this.focusField();
  }

  private onFieldKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      this.commit((e.currentTarget as HTMLInputElement).value);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.show(true);
    } else if (e.key === 'Tab') this.closePanel();
  }

  /** Arrow keys, Home and End over the cells and rows (they are `[data-icon]` buttons); the search field is above them. */
  private onPanelKey(e: KeyboardEvent): void {
    const items = [...this.renderRoot.querySelectorAll<HTMLElement>('[data-icon]')];
    const active = (this.renderRoot as ShadowRoot).activeElement;
    const at = active ? items.indexOf(active as HTMLElement) : -1;
    if (e.key === 'Tab') {
      this.closePanel();
      return;
    }
    if (at < 0) {
      if (e.key === 'ArrowDown' && items.length) {
        e.preventDefault();
        items[0].focus();
      }
      return;
    }
    const cells = this.renderRoot.querySelectorAll('.cell').length;
    const cols = PICKER.columns;
    let to: number | 'search';
    switch (e.key) {
      case 'ArrowRight':
        to = at + 1;
        break;
      case 'ArrowLeft':
        to = at - 1;
        break;
      case 'ArrowDown':
        to = at < cells ? (at + cols < cells ? at + cols : cells < items.length ? cells : at) : at + 1;
        break;
      case 'ArrowUp':
        to = at < cells ? (at - cols >= 0 ? at - cols : 'search') : at === cells && cells > 0 ? cells - 1 : at - 1;
        break;
      // Home and End stay in the list the focus is in: the grid cells, or the mdi rows.
      case 'Home':
        to = at < cells ? 0 : cells;
        break;
      case 'End':
        to = at < cells ? cells - 1 : items.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    if (to === 'search') this.renderRoot.querySelector<HTMLInputElement>('.search input')?.focus();
    else items[Math.min(items.length - 1, Math.max(0, to))]?.focus();
  }

  private panel(): TemplateResult {
    const q = this.query.trim().toLowerCase();
    const keys = (Object.keys(ICONS) as IconKey[]).filter((k) => !q || k.toLowerCase().includes(q));
    const rows = Object.entries(MDI_ICONS).filter(([name, key]) => !q || name.includes(q) || key.toLowerCase().includes(q));
    const cur = this.current;
    return html`<div class="combo search">
        <input
          type="text"
          autocomplete="off"
          aria-label=${this.tr('core.picker.searchIcons')}
          placeholder=${this.tr('core.picker.searchIcons')}
          .value=${this.query}
          @input=${(e: Event) => (this.query = (e.target as HTMLInputElement).value)}
        />
      </div>
      <div class="pscroll">
        ${keys.length
          ? html`<div class="grid" role="listbox" aria-label=${this.tr('core.picker.icons')}>
              ${keys.map(
                (k) => html`<button
                  type="button"
                  role="option"
                  class=${cur === k ? 'cell on' : 'cell'}
                  aria-selected=${cur === k ? 'true' : 'false'}
                  aria-label=${k}
                  data-icon=${k}
                  tabindex="-1"
                  @click=${() => this.pick(k)}
                >
                  ${glyph(k)}
                </button>`,
              )}
            </div>`
          : nothing}
        ${rows.length
          ? html`<div class="rows" role="listbox" aria-label=${this.tr('core.picker.mdiIcons')}>
              ${rows.map(
                ([name, key]) => html`<button
                  type="button"
                  role="option"
                  class=${cur === name ? 'prow on' : 'prow'}
                  aria-selected=${cur === name ? 'true' : 'false'}
                  data-icon=${name}
                  tabindex="-1"
                  @click=${() => this.pick(name)}
                >
                  ${glyph(key)}<span class="mono">${name}</span><span class="to">${key}</span>
                </button>`,
              )}
            </div>`
          : nothing}
        ${!keys.length && !rows.length ? html`<span class="none">${this.tr('core.picker.noMatch')}</span>` : nothing}
      </div>`;
  }

  /** Focus leaving the picker for something outside it closes the panel. */
  private readonly onFocusOut = (e: FocusEvent): void => {
    const to = e.relatedTarget as Node | null;
    if (to && !this.contains(to) && !this.renderRoot.contains(to)) this.closePanel();
  };

  protected override render(): TemplateResult {
    const cur = this.current;
    const unknown = cur !== '' && iconFor(cur) === undefined;
    return html`<div class="wrap" @keydown=${this.onEscapeKeydown} @focusout=${this.onFocusOut}>
      <div class="field">
        ${this.label ? html`<span class="lbl">${this.label}</span>` : nothing}
        <div class="combo" data-anchor>
          <span class="pv">${glyph(iconFor(cur) ?? 'none')}</span>
          <input
            data-field
            type="text"
            role="combobox"
            aria-haspopup="dialog"
            aria-expanded=${this.panelOpen ? 'true' : 'false'}
            aria-controls=${this.panelOpen ? this.panelId : nothing}
            aria-label=${this.label || this.tr('core.picker.icons')}
            autocomplete="off"
            spellcheck="false"
            ?disabled=${this.disabled}
            .value=${this.draft ?? cur}
            @click=${() => this.show()}
            @input=${(e: Event) => (this.draft = (e.target as HTMLInputElement).value)}
            @change=${(e: Event) => this.commit((e.target as HTMLInputElement).value)}
            @keydown=${this.onFieldKey}
          />
          <button
            type="button"
            class="tog"
            aria-label=${this.tr('core.picker.icons')}
            aria-expanded=${this.panelOpen ? 'true' : 'false'}
            aria-controls=${this.panelOpen ? this.panelId : nothing}
            ?disabled=${this.disabled}
            @click=${() => (this.panelOpen ? this.closePanel() : this.show(true))}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d=${ICONS.chevronDown}></path></svg>
          </button>
        </div>
        ${unknown ? html`<span class="vline" role="alert"><svg viewBox="0 0 24 24" aria-hidden="true"><path d=${ICONS.alert}></path></svg>${this.tr('core.picker.unknownIcon')}</span>` : nothing}
        ${this.hint ? html`<span class="hint">${this.hint}</span>` : nothing}
      </div>
      <div
        class="ipanel ppanel"
        id=${this.panelId}
        data-panel
        role="dialog"
        popover=${this.popoverSupported ? 'manual' : nothing}
        aria-label=${this.tr('core.picker.icons')}
        ?hidden=${!this.panelOpen}
        @keydown=${this.onPanelKey}
      >
        ${this.panelOpen ? this.panel() : nothing}
      </div>
    </div>`;
  }
}
