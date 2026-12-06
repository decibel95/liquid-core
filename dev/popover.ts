// Dev harness for the choice list popover: a select tile with its row 2 chip and the open list on both glasses, so
// the build can be put next to the NumberSelect board. Harness only: core never defines a tag.
import { LitElement, css, html, svg, unsafeCSS, type PropertyDeclarations } from 'lit';
import {
  CHOICE,
  ChoiceListController,
  ICONS,
  LIQUID_FONT_STACK,
  TILE,
  ensureLiquidFont,
  glassTokens,
  popoverStyles,
  renderChoiceList,
} from '../src/index';

ensureLiquidFont(new URL('../fonts/liquid-inter.woff2', import.meta.url).href);
document.body.style.fontFamily = LIQUID_FONT_STACK;

const params = new URLSearchParams(location.search);
const only = params.get('glass');
const glasses: ('dark' | 'light')[] = only === 'light' ? ['light'] : only === 'dark' ? ['dark'] : ['dark', 'light'];
document.body.classList.add(only === 'light' ? 'light' : 'dark');

const OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'ridiculous', label: 'Ridiculous speed' },
  { value: 'plaid', label: 'Plaid' },
  { value: 'ludicrous', label: 'Ludicrous speed' },
  { value: 'warp', label: 'Warp' },
];
const t = (_k: string, v?: Record<string, string | number>) => `${v?.name} options`;

class CoreDevPopover extends LitElement {
  static override properties: PropertyDeclarations = { glass: {}, value: {} };
  static override styles = [
    glassTokens,
    popoverStyles,
    css`
      :host {
        display: block;
        box-sizing: border-box;
        min-width: 0;
        width: min(400px, 100%);
        min-height: 420px;
      }
      .tile {
        box-sizing: border-box;
        padding: 14px;
        border-radius: ${TILE.radius}px;
        color: var(--lc-fg);
        background: var(--lc-bg);
        backdrop-filter: blur(${TILE.blur}px) saturate(${TILE.saturate}%);
        border: 1px solid var(--lc-edge);
        box-shadow:
          inset 0 1px 0 var(--lc-shine),
          ${unsafeCSS(TILE.shadow)};
      }
      .name { font-size: ${TILE.name.size}px; font-weight: ${TILE.name.weight}; margin-bottom: 10px; }
      .chip {
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: ${CHOICE.chip.gap}px;
        width: 100%;
        height: ${CHOICE.chip.height}px;
        padding: ${unsafeCSS(CHOICE.chip.padding)};
        border: 1px solid var(--lc-btn-edge);
        border-radius: ${CHOICE.chip.radius}px;
        background: var(--lc-btn);
        color: var(--lc-fg);
        font: inherit;
        font-size: ${CHOICE.chip.size}px;
        font-weight: ${CHOICE.chip.weight};
        text-align: start;
        cursor: pointer;
      }
      .chip .cv { flex: 1 1 auto; min-width: 0; }
      .chip svg {
        width: ${CHOICE.chip.chevron.size}px;
        height: ${CHOICE.chip.chevron.size}px;
        fill: none;
        stroke: currentColor;
        stroke-width: ${CHOICE.chip.chevron.stroke};
        stroke-linecap: round;
        stroke-linejoin: round;
        opacity: ${CHOICE.chip.chevron.opacity};
      }
      .chip:focus-visible { outline: 2px solid var(--lc-bright); outline-offset: 2px; }
    `,
  ];
  glass: 'dark' | 'light' = 'dark';
  value = 'medium';
  ctl = new ChoiceListController(this);

  protected override firstUpdated(): void {
    if (params.get('open') !== '0') this._toggle();
  }

  private _toggle(): void {
    const chip = this.renderRoot.querySelector<HTMLElement>('.chip')!;
    if (this.ctl.isOpen) this.ctl.close('outside');
    else this.ctl.open(chip, OPTIONS, this.value, (v) => (this.value = v));
  }

  protected override render() {
    const label = OPTIONS.find((o) => o.value === this.value)?.label ?? this.value;
    return html`<div class="g-${this.glass}">
      <div class="tile">
        <div class="name">Fan speed</div>
        <button class="chip" aria-haspopup="menu" aria-expanded=${this.ctl.isOpen ? 'true' : 'false'} @click=${() => this._toggle()}>
          <span class="cv">${label}</span>${svg`<svg viewBox="0 0 24 24" aria-hidden="true"><path d=${ICONS.chevronDown}></path></svg>`}
        </button>
      </div>
      ${renderChoiceList(this.ctl, { label: 'Fan speed', t })}
    </div>`;
  }
}
customElements.define('core-dev-popover', CoreDevPopover);

const row = document.getElementById('row')!;
for (const g of glasses) {
  const wrap = document.createElement('div');
  wrap.style.cssText = `box-sizing:border-box;min-width:0;width:min(432px,100%);padding:min(16px,2vw);border-radius:24px;background:${g === 'dark' ? '#0b0e14' : '#e7e9ee'}`;
  const el = document.createElement('core-dev-popover') as CoreDevPopover;
  el.glass = g;
  wrap.append(el);
  row.append(wrap);
}
