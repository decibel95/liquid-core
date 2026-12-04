// Dev harness for the 0.6 tile tokens: the compact (56) and default (120) tile boxes built from TILE.compact and
// TILE.default, the thin slider bar, the fluid sparkline, the STATE_KIND tints and the three new icons, on both glasses,
// to be read next to the gate 1 boards (TilesDark, TilesLight, TileOptions, Additions). Harness only: core itself never
// defines a tag (the dev tag below is not part of the package, dev/ is not in "files").
import { LitElement, css, html, svg, unsafeCSS, type PropertyDeclarations, type TemplateResult } from 'lit';
import {
  BADGE,
  ICONS,
  LIQUID_FONT_STACK,
  SLIDER,
  SliderController,
  TILE,
  TINT,
  ensureLiquidFont,
  focusRing,
  glassTokens,
  renderSlider,
  renderSparkline,
  rgba,
  sliderStyles,
  sparklineStyles,
  stateKind,
  thresholdColour,
  type IconKey,
  type SeriesPoint,
} from '../src/index';

ensureLiquidFont(new URL('../fonts/liquid-inter.woff2', import.meta.url).href);
document.body.style.fontFamily = LIQUID_FONT_STACK;

const C = TILE.compact;
const D = TILE.default;
const NOW = 1_700_000_000_000;
const SERIES: SeriesPoint[] = [18, 18.4, 19, 19.6, 19.2, 20.1, 20.8, 21.2, 20.9, 21.6].map((v, i) => ({ t: NOW - (9 - i) * 3_600_000, v }));

interface Row {
  name: string;
  sub: string;
  value?: string;
  icon: IconKey;
  domain: string;
  state: string;
}
const ROWS: Row[] = [
  { name: 'Front door', sub: 'Locked', icon: 'lock', domain: 'lock', state: 'locked' },
  { name: 'Back door', sub: 'Unlocked', icon: 'lockOpen', domain: 'lock', state: 'unlocked' },
  { name: 'Garage door', sub: 'Jammed', icon: 'lock', domain: 'lock', state: 'jammed' },
  { name: 'Alarm', sub: 'Armed home', icon: 'shield', domain: 'alarm_control_panel', state: 'armed_home' },
  { name: 'Alarm', sub: 'Armed vacation', icon: 'plane', domain: 'alarm_control_panel', state: 'armed_vacation' },
  { name: 'Alarm', sub: 'Triggered', icon: 'shield', domain: 'alarm_control_panel', state: 'triggered' },
  { name: 'Alarm', sub: 'Disarmed', icon: 'shield', domain: 'alarm_control_panel', state: 'disarmed' },
  { name: 'Coffee plug', sub: 'On', icon: 'power', domain: 'switch', state: 'on' },
];

class TileTokens extends LitElement {
  static override properties: PropertyDeclarations = { glass: {}, level: { type: Number } };
  glass: 'dark' | 'light' = 'dark';
  level = 60;
  private preview?: number;
  slider = new SliderController(this, {
    onPreview: (v) => {
      this.preview = v;
      this.requestUpdate();
    },
    onEnd: (v) => {
      this.preview = undefined;
      if (v !== null) this.level = v;
    },
  });

  static override styles = [
    glassTokens,
    focusRing,
    sliderStyles,
    sparklineStyles,
    css`
      :host { display: block; font-family: ${unsafeCSS(LIQUID_FONT_STACK)}; }
      .cap { font-size: 12px; margin: 16px 0 6px; color: var(--lc-fg2); }
      .cap:first-child { margin-top: 0; }
      .cols { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; }
      .tile {
        position: relative;
        box-sizing: border-box;
        color: var(--lc-fg);
        background: var(--lc-bg);
        -webkit-backdrop-filter: blur(${TILE.blur}px) saturate(${TILE.saturate}%);
        backdrop-filter: blur(${TILE.blur}px) saturate(${TILE.saturate}%);
        border: 1px solid var(--lc-edge);
        border-radius: ${TILE.radius}px;
        box-shadow: inset 0 1px 0 var(--lc-shine), ${unsafeCSS(TILE.shadow)};
        overflow: hidden;
      }
      .c { width: 188px; height: ${C.height}px; padding: ${unsafeCSS(C.padding)}; display: flex; align-items: center; gap: ${C.gap}px; }
      .c.wide { width: 356px; }
      .slot {
        flex: none;
        width: ${C.slot}px;
        height: ${C.slot}px;
        border-radius: ${C.slotRadius}px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--lc-btn);
        border: 1px solid var(--lc-btn-edge);
        color: var(--lc-fg2);
      }
      .slot.d { width: ${D.headRow}px; height: ${D.headRow}px; border-radius: ${TILE.power.radius}px; }
      svg.i { width: ${C.glyph.size}px; height: ${C.glyph.size}px; stroke-width: ${C.glyph.stroke}; }
      .txt { min-width: 0; flex: 1; }
      .name { font-size: ${C.name.size}px; font-weight: ${C.name.weight}; letter-spacing: ${unsafeCSS(C.name.tracking)}; line-height: ${C.name.line}px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .sub { margin-top: ${C.sub.gap}px; font-size: ${C.sub.size}px; line-height: ${C.sub.line}px; color: var(--lc-fg2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .val { flex: none; font-size: ${C.value.size}px; font-weight: ${C.value.weight}; letter-spacing: ${unsafeCSS(C.value.tracking)}; }
      .tile.dd { width: 356px; height: ${D.height}px; padding: ${unsafeCSS(D.paddingWide)}; display: flex; flex-direction: column; gap: ${D.rowGap}px; }
      .tile.dd.nar { width: 188px; padding: ${unsafeCSS(D.padding)}; }
      .head { height: ${D.headRow}px; display: flex; align-items: center; gap: ${C.gap}px; flex: none; }
      .ctl { height: ${D.controlRow}px; flex: none; }
      .icons { display: flex; gap: 16px; align-items: center; }
      .icons svg.i { width: 24px; height: 24px; stroke-width: 2; color: var(--lc-fg); }
      .box { position: relative; }
    `,
  ];

  private glyph(key: IconKey): TemplateResult {
    return html`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${svg`<path d=${ICONS[key]}></path>`}</svg>`;
  }

  /** The slot tint for a STATE_KIND: active neutral, warn and alert through thresholdColour (P5-COL-1 to 3). */
  private slotStyle(domain: string, state: string): string {
    const kind = stateKind(domain, state);
    if (kind === 'plain') return '';
    const colour = thresholdColour(kind === 'active' ? 'normal' : kind, this.glass);
    return `color:${colour};background:${rgba(colour, TINT.tile)};border-color:${rgba(colour, TINT.tileEdge)}`;
  }

  private compact(r: Row, extra?: TemplateResult, wide = false): TemplateResult {
    return html`<div class=${`tile c${wide ? ' wide' : ''}`}>
      <div class="slot" style=${this.slotStyle(r.domain, r.state)}>${this.glyph(r.icon)}</div>
      <div class="txt"><div class="name">${r.name}</div><div class="sub">${r.sub}</div></div>
      ${r.value ? html`<div class="val">${r.value}</div>` : ''}
      ${extra ?? ''}
    </div>`;
  }

  private bar(label: string): TemplateResult {
    const value = this.preview ?? this.level;
    return renderSlider(this.slider, {
      kind: 'level',
      orientation: 'horizontal',
      variant: 'thin',
      value,
      on: value > 0,
      color: thresholdColour('normal', this.glass),
      label,
    });
  }

  private spark(width: number): TemplateResult {
    return renderSparkline({ size: 'tile', width, points: SERIES, from: NOW - 9 * 3_600_000, to: NOW, dp: 1, glass: this.glass, label: 'Temperature, last 10 hours' });
  }

  protected override render(): TemplateResult {
    const lamp: Row = { name: 'Kitchen', sub: `${Math.round(this.preview ?? this.level)}%`, icon: 'bulb', domain: 'light', state: 'on' };
    return html`<div class=${`g-${this.glass}`}>
      <p class="cap">Compact 56, half width 188 px and full width 356 px, STATE_KIND tints on the slot (${BADGE.size} slot)</p>
      <div class="cols">${ROWS.map((r) => this.compact(r))}</div>
      <p class="cap">Compact with the thin bar (${SLIDER.thin.height} px, bottom ${SLIDER.thin.bottom}, drag after ${SLIDER.dragThreshold} px), and the value at 356 px</p>
      <div class="cols">
        <div class="tile c" style="position: relative">${this.compactInner(lamp)}${this.bar('Kitchen brightness')}</div>
        <div class="tile c wide" style="position: relative">${this.compactInner({ ...lamp, value: '16%' })}${this.bar('Kitchen brightness, wide')}</div>
      </div>
      <p class="cap">Default 120 = 10 + 50 + 6 + 44 + 10: row 2 as the fluid sparkline (width x 44), at 188 and 356 px</p>
      <div class="cols">
        <div class="tile dd nar"><div class="head"><div class="slot d">${this.glyph('thermometer')}</div><div class="txt"><div class="name">Living room</div><div class="sub">Temperature</div></div></div><div class="ctl">${this.spark(188 - 24 - 2)}</div></div>
        <div class="tile dd"><div class="head"><div class="slot d">${this.glyph('thermometer')}</div><div class="txt"><div class="name">Living room</div><div class="sub">Temperature</div></div><div class="val">21.6°</div></div><div class="ctl">${this.spark(356 - 26 - 2)}</div></div>
      </div>
      <p class="cap">New icons: lockOpen, shield, plane (24 px, stroke 2)</p>
      <div class="icons">${this.glyph('lockOpen')}${this.glyph('shield')}${this.glyph('plane')}</div>
    </div>`;
  }

  private compactInner(r: Row): TemplateResult {
    return html`<div class="slot" style=${this.slotStyle(r.domain, r.state)}>${this.glyph(r.icon)}</div>
      <div class="txt"><div class="name">${r.name}</div><div class="sub">${r.sub}</div></div>
      ${r.value ? html`<div class="val">${r.value}</div>` : ''}`;
  }
}
customElements.define('tile-tokens', TileTokens);
