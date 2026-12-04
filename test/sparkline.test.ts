// @vitest-environment happy-dom
/// <reference types="vite/client" />
import { LitElement, html } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MENU, tileChrome } from '../src/chrome';
import { focusRing } from '../src/focus';
import type { SeriesPoint, SeriesSnapshot } from '../src/history/types';
import { createI18n } from '../src/i18n';
import {
  renderSparkline,
  sparklineBox,
  sparklineLabel,
  sparklinePath,
  sparklineScale,
  SparklineScrub,
  sparklineStyles,
  sparklineValueAt,
  type SparklineSize,
} from '../src/sparkline';
import { SPARKLINE } from '../src/tokens';
import { cssRules } from './helpers/css-rules';

const HOUR = 3_600_000;
const TO = Date.UTC(2026, 10, 30, 12, 0, 0);
const FROM = TO - 24 * HOUR;
/** A series of values evenly spread over the window, oldest at `from`, newest at `to`. */
const spread = (values: (number | null)[], from = FROM, to = TO): SeriesPoint[] =>
  values.map((v, i) => ({ t: from + ((to - from) * i) / Math.max(1, values.length - 1), v }));

// The fixture series of the gate 1 boards (calc/sparkline-series.json).
const RAMP = [
  14.3, 14.4, 14.4, 14.5, 14.4, 14.3, 14.3, 14.3, 14.5, 14.8, 15.1, 15.5, 15.8, 16.0, 16.1, 16.2, 16.3, 16.5, 16.7, 16.9, 17.3, 17.6, 17.8, 17.9, 17.9, 17.8,
  17.7, 17.5, 17.5, 17.5, 17.6, 17.6, 17.5, 17.3, 17.0, 16.7, 16.3, 16.0, 15.8, 15.6, 15.5, 15.5, 15.3, 15.1, 14.9, 14.6, 14.3, 14.1, 14.0,
];
const NEGATIVE = [
  -350, -348, -343, -335, -323, -309, -291, -272, -250, -227, -202, -176, -150, -124, -98, -73, -50, -28, -9, 9, 23, 35, 43, 48, 50, 48, 43, 35, 23, 9, -9, -28,
  -50, -73, -98, -124, -150, -176, -202, -227, -250, -272, -291, -309, -323, -335, -343, -348, -350,
];

const CARD = sparklineBox('card', 354);
const flat = (s: string) => s.replace(/\s+/g, ' ');

describe('sizes from tokens (P4-TOK-1 to 3)', () => {
  it('card body width x 64, tile 96 x 44, row 64 x 24', () => {
    expect(sparklineBox('card', 354)).toEqual({ width: 354, height: SPARKLINE.card.height });
    expect(sparklineBox('card', 274)).toEqual({ width: 274, height: 64 });
    expect(sparklineBox('tile')).toEqual({ width: SPARKLINE.tile.width, height: SPARKLINE.tile.height });
    expect(sparklineBox('row')).toEqual({ width: SPARKLINE.row.width, height: SPARKLINE.row.height });
  });

  it('the styles reserve each box, give the host the MENU row radius 12 and take stroke, hairline from SPARKLINE', () => {
    const rules = cssRules(sparklineStyles.cssText);
    expect(rules.get('.lc-spark-card')).toEqual(['width: 100%', 'height: 64px']);
    expect(rules.get('.lc-spark-tile')).toEqual(['width: 96px', 'height: 44px']);
    expect(rules.get('.lc-spark-row')).toEqual(['width: 64px', 'height: 24px']);
    expect(rules.get('.lc-spark')).toContain(`border-radius: ${MENU.row.radius}px`);
    expect(MENU.row.radius).toBe(12);
    expect(rules.get('.lc-spark-line')).toEqual([
      'fill: none',
      'stroke: currentColor',
      `stroke-width: ${SPARKLINE.stroke}px`,
      'stroke-linecap: round',
      'stroke-linejoin: round',
      'vector-effect: non-scaling-stroke',
    ]);
    expect(rules.get('.lc-spark-hair')).toEqual(['stroke: var(--lc-track)', 'stroke-width: 1px', 'vector-effect: non-scaling-stroke']);
    expect(rules.get('.lc-spark-scrub')).toContain('touch-action: pan-y');
    expect(rules.get('.lc-spark > svg')).toContain('pointer-events: none');
  });

  it('nothing animates (P4-CHO-5 A) and there is no area (P4-CHO-1 A)', () => {
    expect(sparklineStyles.cssText).not.toMatch(/transition|animation|@keyframes/);
    expect(sparklineStyles.cssText).not.toMatch(/fill-opacity|gradient/);
  });

  it('the live region is visually hidden with the existing chrome .sr rules', () => {
    const live = cssRules(sparklineStyles.cssText).get('.lc-spark-live');
    expect(live).toEqual(cssRules(tileChrome.cssText).get('.sr'));
  });
});

describe('no raw style values (uniformity)', () => {
  const src = import.meta.glob('../src/sparkline.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it('sparkline.ts has no colour literal and its px values come from tokens, except the copied .sr rules', () => {
    const code = Object.values(src)[0]
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      .replace(/\.lc-spark-live \{[^}]*\}/, '');
    expect(code.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g)).toBeNull();
    expect(code.match(/\b\d+(\.\d+)?(px|ms|s)\b/g)).toBeNull();
  });
});

describe('autoscale (GD7), golden cases from prototype section 3', () => {
  it('noisy flat 15.60 to 15.62 at dp 1: the minimum span 1.0 centred on the mean', () => {
    const d = sparklineScale(spread([15.6, 15.62, 15.61, 15.6, 15.62, 15.61]), 1)!;
    expect(d.max - d.min).toBeCloseTo(1, 9);
    expect(d.min).toBeCloseTo(15.11, 9);
    expect(d.max).toBeCloseTo(16.11, 9);
  });

  it('humidity step 48 to 55 at dp 0: span 7 widens to 10 around the mean 51.5', () => {
    const d = sparklineScale(spread([...Array(12).fill(48), ...Array(12).fill(55)]), 0)!;
    expect(d.min).toBeCloseTo(46.5, 9);
    expect(d.max).toBeCloseTo(56.5, 9);
  });

  it('power spikes at dp 0: the span is far above 10 W, so the box is min to max', () => {
    const d = sparklineScale(spread([101, 98, 1897, 100, 99, 1203, 102, 97]), 0)!;
    expect(d).toEqual({ min: 97, max: 1897 });
  });

  it('battery slowly dropping 91 to 88 at dp 0: 10 % around the mean 89.5', () => {
    const d = sparklineScale(spread([91, 90, 89, 88]), 0)!;
    expect(d.min).toBeCloseTo(84.5, 9);
    expect(d.max).toBeCloseTo(94.5, 9);
  });

  it('shifted the least amount that keeps the data inside (up and down)', () => {
    const up = sparklineScale(spread([...Array(9).fill(20), 28]), 0)!; // mean 20.8: 15.8 to 25.8 cuts 28 off
    expect(up.min).toBeCloseTo(18, 9);
    expect(up.max).toBeCloseTo(28, 9);
    const down = sparklineScale(spread([...Array(9).fill(30), 22]), 0)!; // mean 29.2: 24.2 to 34.2 cuts 22 off
    expect(down.min).toBeCloseTo(22, 9);
    expect(down.max).toBeCloseTo(32, 9);
  });

  it('the ramp and the negative fixture span more than 10 steps: min to max', () => {
    expect(sparklineScale(spread(RAMP), 1)).toEqual({ min: 14, max: 17.9 });
    expect(sparklineScale(spread(NEGATIVE), 0)).toEqual({ min: -350, max: 50 });
  });

  it('flat data sits at the vertical centre; gaps are ignored; no number gives undefined', () => {
    const d = sparklineScale(spread([15.6, null, 15.6]), 1)!;
    expect((d.min + d.max) / 2).toBeCloseTo(15.6, 9);
    expect(sparklineScale(spread([null, null]), 1)).toBeUndefined();
    expect(sparklineScale([], 1)).toBeUndefined();
  });
});

describe('path geometry (P4-TOK-5)', () => {
  const path = (points: SeriesPoint[], dp = 1, box = CARD) => sparklinePath(points, FROM, TO, box, sparklineScale(points, dp)!);

  it('flat: one straight line at the vertical centre, inset 2 at both ends', () => {
    expect(path(spread([15.6, 15.6, 15.6]))).toBe('M2 32L177 32L352 32');
  });

  it('negative values: -350 at the bottom inset, 50 at the top inset, no zero line', () => {
    const d = path(spread(NEGATIVE), 0);
    expect(d.startsWith('M2 62L')).toBe(true);
    expect(d).toContain('L177 2L');
    expect(d.endsWith('L352 62')).toBe(true);
    expect(d.match(/M/g)).toHaveLength(1);
  });

  it('one point draws a flat line from the point to now', () => {
    expect(path([{ t: FROM, v: 15.6 }])).toBe('M2 32L352 32');
    expect(path([{ t: FROM + 12 * HOUR, v: 15.6 }])).toBe('M177 32L352 32');
  });

  it('a gap breaks the line, no interpolation; the last run holds on to now', () => {
    const values: (number | null)[] = RAMP.map((v, i) => (i >= 18 && i <= 26 ? null : v));
    const d = path(spread(values));
    expect(d.match(/M/g)).toHaveLength(2);
    // Points 0 to 46 of 49: the last one is at 23 h, then the line runs on flat to now at x 352.
    const held = path(spread(RAMP).slice(0, 47));
    const [, lastY] = held.split('L').at(-2)!.split(' ');
    expect(held.endsWith(`L352 ${lastY}`)).toBe(true);
  });

  it('an isolated sample between gaps is a zero-length subpath: the round cap draws a dot of the stroke width', () => {
    const d = path(spread([14, 15, null, 16, null, 17, 17.5]));
    const subs = d.split(' M');
    expect(subs).toHaveLength(3);
    const [a, b] = subs[1].split('L');
    expect(a).toBe(b);
    expect(a.split(' ')[0]).toBe('177');
  });

  it('a trailing unknown ends the line at the last number', () => {
    expect(path(spread([14, 15, 16, null]))).not.toContain('352');
  });

  it('tile and row boxes use their own px: viewBox equal to the box', () => {
    expect(path(spread([15.6, 15.6]), 1, sparklineBox('tile'))).toBe('M2 22L94 22');
    expect(path(spread([15.6, 15.6]), 1, sparklineBox('row'))).toBe('M2 12L62 12');
  });

  it('the value on the line: linear between numbers, held to now, null on a gap and before the first point', () => {
    const pts = [
      { t: FROM + 2 * HOUR, v: 10 },
      { t: FROM + 4 * HOUR, v: 20 },
      { t: FROM + 6 * HOUR, v: null },
      { t: FROM + 8 * HOUR, v: 30 },
    ];
    expect(sparklineValueAt(pts, FROM + HOUR, TO)).toBeNull();
    expect(sparklineValueAt(pts, FROM + 3 * HOUR, TO)).toBe(15);
    expect(sparklineValueAt(pts, FROM + 5 * HOUR, TO)).toBeNull();
    expect(sparklineValueAt(pts, FROM + 7 * HOUR, TO)).toBeNull();
    expect(sparklineValueAt(pts, FROM + 20 * HOUR, TO)).toBe(30);
  });
});

describe('aria label (P4-CHO-6)', () => {
  const temp = (v: number) => `${v.toFixed(1)} °C`;
  const clock = (t: number) => new Date(t).toISOString().slice(11, 16);
  const base = { name: 'Ramp', hours: 24, formatValue: temp, formatTime: clock };

  it('range: lowest to highest of the shown data, the unit once', () => {
    expect(sparklineLabel(undefined, { ...base, points: spread(RAMP) })).toBe('Ramp, last 24 hours, from 14.0 to 17.9 °C');
  });

  it('flat when lowest and highest format the same', () => {
    expect(sparklineLabel(undefined, { ...base, name: 'Outside Temperature', points: spread([15.61, 15.64, 15.6]) })).toBe(
      'Outside Temperature, last 24 hours, constant at 15.6 °C',
    );
  });

  it('gaps add ", with gaps"', () => {
    expect(sparklineLabel(undefined, { ...base, points: spread([14, null, 17.9]) })).toBe('Ramp, last 24 hours, from 14.0 to 17.9 °C, with gaps');
  });

  it('one point: since its time, constant', () => {
    expect(sparklineLabel(undefined, { ...base, name: 'Outside Temperature', points: [{ t: Date.UTC(2026, 10, 30, 9, 0), v: 15.6 }] })).toBe(
      'Outside Temperature, since 09:00, constant at 15.6 °C',
    );
  });

  it('one point at or before the window start is the start state: flat, not since', () => {
    const from = Date.UTC(2026, 10, 29, 9, 0);
    const label = (t: number) => sparklineLabel(undefined, { ...base, name: 'Outside Temperature', from, points: [{ t, v: 15.6 }] });
    expect(label(from)).toBe('Outside Temperature, last 24 hours, constant at 15.6 °C');
    expect(label(from - HOUR)).toBe('Outside Temperature, last 24 hours, constant at 15.6 °C');
    expect(label(from + HOUR)).toBe('Outside Temperature, since 10:00, constant at 15.6 °C');
  });

  it('unknown with past points: ", unknown since 12:00" (a trailing unknown is not a gap)', () => {
    const points = spread(RAMP.map((v, i) => (i >= 37 ? null : v)));
    expect(sparklineLabel(undefined, { ...base, points, unknownSince: Date.UTC(2026, 10, 30, 12, 0) })).toBe(
      'Ramp, last 24 hours, from 14.3 to 17.9 °C, unknown since 12:00',
    );
  });

  it('empty: no history in the window', () => {
    expect(sparklineLabel(undefined, { ...base, name: 'No history sensor', points: [] })).toBe('No history sensor, no history in the last 24 hours');
    expect(sparklineLabel(undefined, { ...base, points: spread([null]) })).toBe('Ramp, no history in the last 24 hours');
  });

  it('window words: last hour, last N hours, last N days (a multiple of 24 above 48)', () => {
    const words = [1, 6, 12, 24, 48, 50, 72, 168].map((hours) => sparklineLabel(undefined, { ...base, hours, points: [] }));
    expect(words.map((w) => w.replace('Ramp, no history in the ', ''))).toEqual([
      'last hour',
      'last 6 hours',
      'last 12 hours',
      'last 24 hours',
      'last 48 hours',
      'last 50 hours',
      'last 3 days',
      'last 7 days',
    ]);
  });

  it('units as HA formats them: "54%" and "1,876.00 kWh"', () => {
    expect(sparklineLabel(undefined, { ...base, name: 'Humidity', formatValue: (v) => `${v}%`, points: spread([48, 55]) })).toBe(
      'Humidity, last 24 hours, from 48 to 55%',
    );
    const kwh = (v: number) => `${v.toLocaleString('en-US', { minimumFractionDigits: 2 })} kWh`;
    expect(sparklineLabel(undefined, { ...base, name: 'Total energy 1', formatValue: kwh, points: spread([1732, 1876]) })).toBe(
      'Total energy 1, last 24 hours, from 1,732.00 to 1,876.00 kWh',
    );
    expect(sparklineLabel(undefined, { ...base, name: 'Grid power', formatValue: (v) => `${v} W`, points: spread(NEGATIVE) })).toBe(
      'Grid power, last 24 hours, from -350 to 50 W',
    );
  });

  it('a unit with digits is stripped as the exact unit string: "kWh/100km" (CS-F2)', () => {
    const unit = 'kWh/100km';
    expect(sparklineLabel(undefined, { ...base, name: 'Consumption', unit, formatValue: (v) => `${v} ${unit}`, points: spread([15, 22]) })).toBe(
      'Consumption, last 24 hours, from 15 to 22 kWh/100km',
    );
    expect(sparklineLabel(undefined, { ...base, name: 'Humidity', unit: '%', formatValue: (v) => `${v}%`, points: spread([48, 55]) })).toBe(
      'Humidity, last 24 hours, from 48 to 55%',
    );
    // A unit the formatted values do not end in (a currency before the number): nothing is stripped.
    expect(sparklineLabel(undefined, { ...base, name: 'Price', unit: 'EUR', formatValue: (v) => `EUR ${v}`, points: spread([2, 3]) })).toBe(
      'Price, last 24 hours, from EUR 2 to EUR 3',
    );
  });

  it('strings are core.spark keys: a product i18n override applies', () => {
    const i18n = createI18n([{ en: { 'core.spark.hours': 'past {n} h' } }]);
    expect(sparklineLabel(undefined, { ...base, i18n, points: spread(RAMP) })).toBe('Ramp, past 24 h, from 14.0 to 17.9 °C');
  });
});

// ---- The rendered component and the scrub ----

interface FakeSpark {
  value: SeriesSnapshot | undefined;
  points: (width: number) => readonly SeriesPoint[];
}
const snapshot = (points: SeriesPoint[], o: Partial<SeriesSnapshot> = {}): SeriesSnapshot => ({
  key: 'sensor.ramp|24|raw',
  entityId: 'sensor.ramp',
  source: 'raw',
  hours: 24,
  from: FROM,
  to: TO,
  points,
  status: 'ready',
  revision: 1,
  ...o,
});

// The test defines its own tag: core never does.
class TestSpark extends LitElement {
  static override styles = [focusRing, sparklineStyles];
  size: SparklineSize = 'card';
  width = 354;
  glass: 'dark' | 'light' = 'dark';
  spark: FakeSpark = { value: snapshot(spread(RAMP)), points: () => this.spark.value?.points ?? [] };
  scrub: SparklineScrub = ((self: TestSpark) =>
    new SparklineScrub(self, {
      spark: {
        get value() {
          return self.spark.value;
        },
        points: (w) => self.spark.points(w),
      },
      width: () => self.width,
    }))(this);
  protected override render() {
    const s = this.spark.value;
    const sc = this.scrub;
    // Wrapped: happy-dom misparses a child marker at the top level of a template.
    return html`<div>
      ${renderSparkline({
        size: this.size,
        width: this.width,
        points: this.spark.points(this.width),
        from: s?.from ?? FROM,
        to: s?.to ?? TO,
        dp: 1,
        glass: this.glass,
        label: 'Ramp, last 24 hours, from 14.0 to 17.9 °C',
        scrub: sc,
        announce: sc.keyboard && sc.index !== null ? `${sc.value?.toFixed(1)} °C, ${sc.time}` : '',
      })}
    </div>`;
  }
}
customElements.define('test-spark', TestSpark);

async function mount(o: Partial<Pick<TestSpark, 'size' | 'width' | 'glass' | 'spark'>> = {}) {
  const el = document.createElement('test-spark') as TestSpark;
  Object.assign(el, o);
  document.body.append(el);
  await el.updateComplete;
  const box = spk(el);
  if (box) box.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: el.width, bottom: 64, width: el.width, height: 64, toJSON: () => ({}) }) as DOMRect;
  return el;
}
const spk = (el: TestSpark) => el.shadowRoot!.querySelector('.lc-spark') as HTMLElement;
const live = (el: TestSpark) => el.shadowRoot!.querySelector('.lc-spark-live') as HTMLElement | null;
function pointer(el: TestSpark, type: string, clientX: number, clientY = 32, pointerType = 'mouse', pointerId = 1) {
  spk(el).dispatchEvent(new PointerEvent(type, { pointerId, clientX, clientY, button: 0, pointerType, bubbles: true, cancelable: true }));
}
async function key(el: TestSpark, k: string) {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true });
  spk(el).dispatchEvent(e);
  await el.updateComplete;
  return e;
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('renderSparkline', () => {
  it('card: role img with the label, focusable with a scrub, svg viewBox equal to the box, line in the neutral', async () => {
    const el = await mount();
    const box = spk(el);
    expect(box.getAttribute('role')).toBe('img');
    expect(box.getAttribute('aria-label')).toBe('Ramp, last 24 hours, from 14.0 to 17.9 °C');
    expect(box.getAttribute('tabindex')).toBe('0');
    expect(box.classList.contains('lc-spark-card')).toBe(true);
    const svgEl = box.querySelector('svg')!;
    expect(svgEl.getAttribute('viewBox')).toBe('0 0 354 64');
    expect(svgEl.getAttribute('aria-hidden')).toBe('true');
    expect(svgEl.getAttribute('style')).toBe('color: #d5dce6');
    expect(box.querySelector('path.lc-spark-line')!.getAttribute('d')).toMatch(/^M2 /);
  });

  it('light glass tones the neutral (tone(PALETTE.neutral, light))', async () => {
    const el = await mount({ glass: 'light' });
    expect(spk(el).querySelector('svg')!.getAttribute('style')).toBe('color: #64748b');
  });

  it('loading and empty draw nothing, the box stays (no spinner)', async () => {
    const el = await mount({ spark: { value: undefined, points: () => [] } });
    expect(spk(el)).not.toBeNull();
    expect(spk(el).querySelector('path')!.getAttribute('d')).toBe('');
    expect(spk(el).querySelector('line')!.getAttribute('display')).toBe('none');
    expect(spk(el).querySelector('circle')!.getAttribute('display')).toBe('none');
    expect(spk(el).querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 354 64');
  });

  it('a gap and an isolated sample stay in the one line path (no circle for a sample, no area)', async () => {
    const pts = spread([14, 15, null, 16, null, 17, 17.5]);
    const el = await mount({ spark: { value: snapshot(pts), points: () => pts } });
    expect(spk(el).querySelectorAll('path')).toHaveLength(1);
    expect(spk(el).querySelector('path')!.getAttribute('d')!.match(/M/g)).toHaveLength(3);
    expect(spk(el).querySelector('path')!.getAttribute('d')).not.toMatch(/Z/i);
  });

  it('tile and row: their own box, role img, not focusable, no scrub handlers, no live region', async () => {
    for (const size of ['tile', 'row'] as const) {
      const el = await mount({ size, width: 0 });
      const box = spk(el);
      const { width, height } = sparklineBox(size);
      expect(box.getAttribute('role')).toBe('img');
      expect(box.hasAttribute('tabindex')).toBe(false);
      expect(box.classList.contains(`lc-spark-${size}`)).toBe(true);
      expect(box.querySelector('svg')!.getAttribute('viewBox')).toBe(`0 0 ${width} ${height}`);
      expect(live(el)).toBeNull();
      expect(box.querySelectorAll('line, circle')).toHaveLength(0);
      pointer(el, 'pointermove', 40);
      await key(el, 'ArrowLeft');
      expect(el.scrub.index).toBeNull();
      el.remove();
    }
  });
});

describe('fluid tile width (P5-TOK-2)', () => {
  it('the tile box takes the given width at height 44; without it 96; the row ignores it', async () => {
    expect(sparklineBox('tile', 180)).toEqual({ width: 180, height: SPARKLINE.tile.height });
    expect(sparklineBox('tile', 0)).toEqual({ width: SPARKLINE.tile.width, height: SPARKLINE.tile.height });
    expect(sparklineBox('row', 180)).toEqual({ width: SPARKLINE.row.width, height: SPARKLINE.row.height });
    const el = await mount({ size: 'tile', width: 180 });
    const svg = spk(el).querySelector('svg')!;
    expect(spk(el).classList.contains('lc-spark-fluid')).toBe(true);
    expect(svg.getAttribute('width')).toBe('180');
    expect(svg.getAttribute('height')).toBe('44');
    expect(svg.getAttribute('viewBox')).toBe('0 0 180 44');
    expect(sparklineStyles.cssText.replace(/\s+/g, ' ')).toContain('.lc-spark-tile.lc-spark-fluid { width: 100%; }');
    const row = await mount({ size: 'row', width: 180 });
    expect(spk(row).classList.contains('lc-spark-fluid')).toBe(false);
    expect(spk(row).querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 64 24');
  });
});

describe('scrub: pointer (GD1, GD2, GD3)', () => {
  it('mouse hover sets the bucket, draws the 8 px dot and the full-height hairline; leaving returns to live', async () => {
    const el = await mount();
    pointer(el, 'pointermove', 177);
    await el.updateComplete;
    expect(el.scrub.index).not.toBeNull();
    expect(el.scrub.time).toBeGreaterThan(FROM + 11.5 * HOUR);
    expect(el.scrub.time).toBeLessThan(FROM + 12.5 * HOUR);
    expect(el.scrub.value).toBeCloseTo(sparklineValueAt(spread(RAMP), el.scrub.time!, TO)!, 9);
    expect([el.scrub.min, el.scrub.max]).toEqual([14, 17.9]);
    expect(el.scrub.keyboard).toBe(false);
    const dot = spk(el).querySelector('circle.lc-spark-dot')!;
    expect(dot.getAttribute('r')).toBe(String(SPARKLINE.scrub.dot / 2));
    expect(dot.hasAttribute('display')).toBe(false);
    const hair = spk(el).querySelector('line.lc-spark-hair')!;
    expect(hair.hasAttribute('display')).toBe(false);
    expect([hair.getAttribute('y1'), hair.getAttribute('y2')]).toEqual(['0', '64']);
    expect(hair.getAttribute('x1')).toBe(dot.getAttribute('cx'));
    pointer(el, 'pointerleave', 400);
    await el.updateComplete;
    expect(el.scrub.index).toBeNull();
    expect(spk(el).querySelector('circle.lc-spark-dot')!.getAttribute('display')).toBe('none');
    expect(spk(el).querySelector('line.lc-spark-hair')!.getAttribute('display')).toBe('none');
  });

  it('press and drag captures the pointer on the host; release over the host keeps the hover', async () => {
    const el = await mount();
    const cap = vi.fn();
    spk(el).setPointerCapture = cap;
    pointer(el, 'pointerdown', 20);
    expect(cap).toHaveBeenCalledWith(1);
    const first = el.scrub.index;
    pointer(el, 'pointermove', 300);
    expect(el.scrub.index).toBeGreaterThan(first!);
    pointer(el, 'pointerup', 300);
    expect(el.scrub.index).not.toBeNull();
  });

  it('the far left is the oldest bucket, the far right the newest (RTL too, D-26)', async () => {
    const el = await mount();
    el.parentElement!.setAttribute('dir', 'rtl');
    pointer(el, 'pointermove', 0);
    expect(el.scrub.index).toBe(0);
    pointer(el, 'pointermove', 354);
    const newest = el.scrub.index;
    await key(el, 'End');
    expect(el.scrub.index).toBe(newest);
  });

  it('touch: no scrub before an 8 px horizontal move, then it starts and captures; lifting the finger returns to live', async () => {
    const el = await mount();
    const cap = vi.fn();
    spk(el).setPointerCapture = cap;
    pointer(el, 'pointerdown', 100, 32, 'touch');
    pointer(el, 'pointermove', 105, 33, 'touch');
    expect(el.scrub.index).toBeNull();
    expect(cap).not.toHaveBeenCalled();
    pointer(el, 'pointermove', 109, 33, 'touch');
    expect(el.scrub.index).not.toBeNull();
    expect(cap).toHaveBeenCalledWith(1);
    pointer(el, 'pointermove', 250, 40, 'touch');
    expect(el.scrub.time).toBeGreaterThan(FROM + 16 * HOUR);
    pointer(el, 'pointerup', 250, 40, 'touch');
    expect(el.scrub.index).toBeNull();
  });

  it('touch: a vertical 8 px move gives up (the page scrolls), later horizontal moves do nothing', async () => {
    const el = await mount();
    pointer(el, 'pointerdown', 100, 32, 'touch');
    pointer(el, 'pointermove', 102, 40, 'touch');
    pointer(el, 'pointermove', 200, 40, 'touch');
    expect(el.scrub.index).toBeNull();
    pointer(el, 'pointercancel', 200, 80, 'touch');
    expect(el.scrub.index).toBeNull();
  });

  it('a pointer cancel ends a running touch scrub', async () => {
    const el = await mount();
    pointer(el, 'pointerdown', 100, 32, 'touch');
    pointer(el, 'pointermove', 130, 32, 'touch');
    expect(el.scrub.index).not.toBeNull();
    pointer(el, 'pointercancel', 130, 32, 'touch');
    expect(el.scrub.index).toBeNull();
  });

  it('lostpointercapture is ignored unless it targets the host', async () => {
    const el = await mount();
    pointer(el, 'pointerdown', 100, 32, 'touch');
    pointer(el, 'pointermove', 130, 32, 'touch');
    spk(el).querySelector('svg')!.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1, pointerType: 'touch', bubbles: true }));
    expect(el.scrub.index).not.toBeNull();
    pointer(el, 'lostpointercapture', 130, 32, 'touch');
    expect(el.scrub.index).toBeNull();
  });
});

describe('scrub: keyboard and live region (GD1, GD4)', () => {
  it('Left and Right one bucket, the first press at the newest; Home and End; Escape back to live', async () => {
    const el = await mount();
    const e = await key(el, 'ArrowLeft');
    expect(e.defaultPrevented).toBe(true);
    const newest = el.scrub.index!;
    expect(newest).toBeGreaterThan(80);
    await key(el, 'ArrowLeft');
    expect(el.scrub.index).toBe(newest - 1);
    await key(el, 'ArrowRight');
    await key(el, 'ArrowRight');
    expect(el.scrub.index).toBe(newest);
    await key(el, 'Home');
    expect(el.scrub.index).toBe(0);
    await key(el, 'ArrowLeft');
    expect(el.scrub.index).toBe(0);
    await key(el, 'End');
    expect(el.scrub.index).toBe(newest);
    const esc = await key(el, 'Escape');
    expect(esc.defaultPrevented).toBe(true);
    expect(el.scrub.index).toBeNull();
    const idle = await key(el, 'Escape');
    expect(idle.defaultPrevented).toBe(false);
  });

  it('a raw series younger than half a bucket: the first Left reads the first value, not a gap', async () => {
    // At 354 px a step is 24 h / 89; both points lie in the newest step, after its centre.
    const size = (24 * HOUR) / 89;
    const start = Math.floor(TO / size) * size;
    const first = TO - (TO - start) / 4;
    const points = [
      { t: first, v: 21.5 },
      { t: TO - (TO - start) / 8, v: 22 },
    ];
    const el = await mount({ spark: { value: snapshot(points), points: () => points } });
    await key(el, 'ArrowLeft');
    // The readout time and the dot are the line start, never a moment before the data.
    expect(el.scrub.time).toBe(first);
    expect(el.scrub.value).toBe(21.5);
    // An older step, before the data: still no value.
    await key(el, 'ArrowLeft');
    expect(el.scrub.value).toBeNull();
  });

  it('Escape while scrubbing does not reach a parent keydown listener; when live it does', async () => {
    const el = await mount();
    const seen: string[] = [];
    document.body.addEventListener('keydown', (ev) => seen.push(ev.key));
    await key(el, 'ArrowLeft');
    seen.length = 0;
    await key(el, 'Escape');
    expect(seen).toEqual([]);
    await key(el, 'Escape');
    expect(seen).toEqual(['Escape']);
  });

  it('the first Right press also starts at the newest; raw steps are one bucket (window / sparklineBuckets(354))', async () => {
    const el = await mount();
    await key(el, 'ArrowRight');
    const newest = el.scrub.index!;
    await key(el, 'ArrowLeft');
    const t1 = el.scrub.time!;
    await key(el, 'ArrowLeft');
    expect(Math.abs(t1 - el.scrub.time! - (24 * HOUR) / 89)).toBeLessThanOrEqual(1);
    expect(el.scrub.index).toBe(newest - 2);
  });

  it('blur returns to live', async () => {
    const el = await mount();
    await key(el, 'ArrowLeft');
    spk(el).dispatchEvent(new FocusEvent('blur'));
    await el.updateComplete;
    expect(el.scrub.index).toBeNull();
  });

  it('the polite live region sits next to the role img host and is filled on keyboard moves only', async () => {
    const el = await mount();
    const region = live(el)!;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(spk(el).contains(region)).toBe(false);
    pointer(el, 'pointermove', 200);
    await el.updateComplete;
    expect(el.scrub.keyboard).toBe(false);
    expect(region.textContent).toBe('');
    await key(el, 'ArrowLeft');
    expect(el.scrub.keyboard).toBe(true);
    expect(region.textContent).toMatch(/°C, \d+$/);
    pointer(el, 'pointermove', 100);
    await el.updateComplete;
    expect(el.scrub.keyboard).toBe(false);
    expect(region.textContent).toBe('');
  });

  it('modifier keys are left alone', async () => {
    const el = await mount();
    const e = new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true });
    spk(el).dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(el.scrub.index).toBeNull();
  });
});

describe('scrub: statistics (GD5 note, D-25)', () => {
  // 168 hourly rows (hour centres) of a measurement sensor, mean with the hour's min and max, plus the "now" point.
  const to = TO;
  const from = to - 168 * HOUR;
  const rows: SeriesPoint[] = Array.from({ length: 168 }, (_, i) => {
    const v = 15 + (i % 24) / 4;
    return { t: from + i * HOUR + HOUR / 2, v, min: v - 1, max: v + 2 };
  });
  const stats = snapshot([...rows, { t: to, v: 18 }], { source: 'statistics', hours: 168, from, to, key: 'sensor.ramp|168|statistics' });
  const drawn = rows.flatMap((r) => [
    { t: r.t - HOUR / 4, v: r.min! },
    { t: r.t + HOUR / 4, v: r.max! },
  ]);

  it('one key press moves one hour; the value is the hour mean, min and max are that hour', async () => {
    const el = await mount({ spark: { value: stats, points: () => drawn } });
    await key(el, 'ArrowLeft');
    expect(el.scrub.index).toBe(168);
    expect(el.scrub.value).toBe(18);
    await key(el, 'ArrowLeft');
    const r = rows[167];
    expect([el.scrub.time, el.scrub.value, el.scrub.min, el.scrub.max]).toEqual([r.t, r.v, r.min, r.max]);
    await key(el, 'ArrowLeft');
    expect(el.scrub.time).toBe(rows[166].t);
    expect(r.t - el.scrub.time!).toBe(HOUR);
  });

  it('the "now" point has no hour min and max: min and max of the window instead', async () => {
    const el = await mount({ spark: { value: stats, points: () => drawn } });
    await key(el, 'End');
    expect(el.scrub.value).toBe(18);
    expect([el.scrub.min, el.scrub.max]).toEqual([14, 22.75]);
  });

  it('the pointer snaps to the nearest hourly row', async () => {
    const el = await mount({ spark: { value: stats, points: () => drawn } });
    // x at 100 h into the window, a little after the hour start: nearest centre is row 100 (100.5 h) not row 99.
    const x = 2 + (350 * 100.1) / 168;
    pointer(el, 'pointermove', x);
    expect(el.scrub.index).toBe(100);
    expect(el.scrub.time).toBe(rows[100].t);
    expect([el.scrub.min, el.scrub.max]).toEqual([rows[100].min, rows[100].max]);
  });
});

describe('scrub: follows the data', () => {
  it('a sliding window keeps the scrubbed time; no data returns to live', async () => {
    const el = await mount();
    await key(el, 'ArrowLeft');
    await key(el, 'ArrowLeft');
    const t = el.scrub.time!;
    const i = el.scrub.index!;
    const shift = 2 * HOUR;
    const moved = snapshot(spread(RAMP, FROM + shift, TO + shift), { from: FROM + shift, to: TO + shift });
    el.spark = { value: moved, points: () => moved.points };
    el.requestUpdate();
    await el.updateComplete;
    expect(el.scrub.time).toBe(t);
    expect(el.scrub.index).toBeLessThan(i);
    el.spark = { value: undefined, points: () => [] };
    el.requestUpdate();
    await el.updateComplete;
    expect(el.scrub.index).toBeNull();
    expect(el.scrub.time).toBeNull();
  });

  it('disconnecting returns to live', async () => {
    const el = await mount();
    await key(el, 'ArrowLeft');
    el.remove();
    expect(el.scrub.index).toBeNull();
  });
});

describe('focus ring selector (GD4)', () => {
  it('the card sparkline matches the offset-2 group of focusRing', () => {
    expect(flat(focusRing.cssText)).toContain("[role='slider']:focus-visible, [role='img'][tabindex='0']:focus-visible { outline: 2px solid var(--lc-bright); outline-offset: 2px; }");
  });
});
