// Dev harness for the sparkline: the three sizes on the card glass, the fixture series of the gate 1 boards, the scrub,
// the autoscale cases and simulated live points. Harness only: core itself never defines a tag (the dev tag below is
// not part of the package, dev/ is not in "files"). Each element runs the real SparklineController on the real
// HistoryHub; only the connection is fake (test/helpers/fake-connection.ts), serving the fixture series of its element
// as a history/stream (or as hourly statistics for the 168 h case) and simulated live points as stream events.
import { LitElement, css, html, unsafeCSS, type PropertyDeclarations } from 'lit';
import {
  LIQUID_FONT_STACK,
  READOUT,
  SPARKLINE,
  SparklineController,
  SparklineScrub,
  coreT,
  ensureLiquidFont,
  focusRing,
  glassTokens,
  renderSparkline,
  sparklineLabel,
  sparklineScale,
  sparklineStyles,
  type SeriesPoint,
  type HomeAssistant,
  type SparklineSize,
} from '../src/index';
import { FakeConnection, STREAM_LOADED, streamEvent } from '../test/helpers/fake-connection';

ensureLiquidFont(new URL('../fonts/liquid-inter.woff2', import.meta.url).href);
document.body.style.fontFamily = LIQUID_FONT_STACK;

const params = new URLSearchParams(location.search);
const glass: 'dark' | 'light' = params.get('glass') === 'light' ? 'light' : 'dark';
document.body.classList.add(glass);
const link = document.getElementById('glass-link') as HTMLAnchorElement;
link.href = `?glass=${glass === 'dark' ? 'light' : 'dark'}`;
link.textContent = `Switch to ${glass === 'dark' ? 'light' : 'dark'} glass`;

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Math.floor(Date.now() / MIN) * MIN;

// Fixture series (liquid-home-design/lh05-canvas/calc/sparkline-series.json): 49 points, one per 30 minutes, the last is
// the current value.
const RAMP = [
  14.3, 14.4, 14.4, 14.5, 14.4, 14.3, 14.3, 14.3, 14.5, 14.8, 15.1, 15.5, 15.8, 16.0, 16.1, 16.2, 16.3, 16.5, 16.7, 16.9, 17.3, 17.6, 17.8, 17.9, 17.9, 17.8,
  17.7, 17.5, 17.5, 17.5, 17.6, 17.6, 17.5, 17.3, 17.0, 16.7, 16.3, 16.0, 15.8, 15.6, 15.5, 15.5, 15.3, 15.1, 14.9, 14.6, 14.3, 14.1, 14.0,
];
const NEGATIVE = [
  -350, -348, -343, -335, -323, -309, -291, -272, -250, -227, -202, -176, -150, -124, -98, -73, -50, -28, -9, 9, 23, 35, 43, 48, 50, 48, 43, 35, 23, 9, -9, -28,
  -50, -73, -98, -124, -150, -176, -202, -227, -250, -272, -291, -309, -323, -335, -343, -348, -350,
];
const THRESHOLD = [
  22.5, 22.5, 22.4, 22.3, 22.2, 22.0, 21.8, 21.5, 21.2, 21.0, 20.6, 20.3, 20.0, 19.7, 19.4, 19.0, 18.8, 18.5, 18.2, 18.0, 17.8, 17.7, 17.6, 17.5, 17.5, 17.5,
  17.6, 17.7, 17.8, 18.0, 18.2, 18.5, 18.8, 19.0, 19.4, 19.7, 20.0, 20.3, 20.6, 21.0, 21.2, 21.5, 21.8, 22.0, 22.2, 22.3, 22.4, 22.5, 22.5,
];

/** Values spread evenly over the window ending now, oldest first. */
const spread = (values: (number | null)[], hours = 24, now = NOW): SeriesPoint[] =>
  values.map((v, i) => ({ t: now - hours * HOUR + (hours * HOUR * i) / Math.max(1, values.length - 1), v }));
/** A deterministic 0..1 noise. */
const noise = (k: number) => {
  const x = Math.sin(k * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};
const two = (n: number) => String(n).padStart(2, '0');
const clock = (t: number) => {
  const d = new Date(t);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};

interface Spec {
  name: string;
  unit: string;
  dp: number;
  points: SeriesPoint[];
  hours?: number;
  source?: 'raw' | 'statistics';
  unknownSince?: number;
  live?: boolean;
  /** The hourly statistics rows (source 'statistics'): the history source for hours above 48. */
  stats?: SeriesPoint[];
}

/** The fake connection: answers each history/stream subscribe with the fixture series of the element that owns the entity. */
const elements = new Map<string, CoreDevSpark>();
class DevConnection extends FakeConnection {
  override subscribeMessage<T>(callback: (msg: T) => void, msg: { type: string; [key: string]: unknown }, options?: { resubscribe?: boolean }) {
    const result = super.subscribeMessage(callback, msg, options);
    const sub = this.subscriptions[this.subscriptions.length - 1];
    const id = (msg.entity_ids as string[] | undefined)?.[0] ?? '';
    setTimeout(() => {
      const points = elements.get(id)?.spec.points ?? [];
      if (points.length) sub.push(streamEvent(id, points.map((p) => [p.v === null ? 'unavailable' : String(p.v), p.t] as const)));
      sub.push(STREAM_LOADED);
    }, 0);
    return result;
  }
}
const conn = new DevConnection({
  respond: (msg) => {
    const id = (msg.statistic_ids as string[])[0];
    const rows = elements.get(id)?.spec.stats ?? [];
    return { [id]: rows.map((r) => ({ start: r.t - HOUR / 2, end: r.t + HOUR / 2, mean: r.v, min: r.min, max: r.max })) };
  },
});
const hass = { connection: conn, states: {} as Record<string, unknown>, config: { components: ['history'] } } as unknown as HomeAssistant;

class CoreDevSpark extends LitElement {
  static override properties: PropertyDeclarations = { size: {}, cardWidth: { type: Number }, spec: { attribute: false } };
  entityId = '';
  size: SparklineSize = 'card';
  /** Card size: the card width (400 or 320); the body is that minus the 1 px border and 22 px padding on each side. */
  cardWidth = 400;
  spec: Spec = { name: 'Ramp', unit: '°C', dp: 1, points: spread(RAMP) };
  readonly spark = new SparklineController(this, {
    hass: () => hass,
    entityId: () => this.entityId,
    hours: () => this.spec.hours ?? 24,
  });
  scrub = new SparklineScrub(this, { spark: this.spark, width: () => this.bodyWidth });

  private boxWidth(size: SparklineSize): number {
    return size === 'card' ? this.bodyWidth : SPARKLINE[size].width;
  }

  get bodyWidth(): number {
    return this.cardWidth - 2 - 44;
  }

  static override styles = [
    glassTokens,
    focusRing,
    sparklineStyles,
    css`
      :host { display: block; }
      /* The prototype's card, tile and row faces (canvas values). Harness only. */
      .card, .tile, .rowface {
        position: relative;
        box-sizing: border-box;
        color: var(--lc-fg);
        background: var(--lc-bg);
        -webkit-backdrop-filter: blur(30px) saturate(170%);
        backdrop-filter: blur(30px) saturate(170%);
        border: 1px solid var(--lc-edge);
        box-shadow: inset 0 1px 0 var(--lc-shine), 0 40px 80px -24px rgba(0, 0, 0, 0.45);
        font-family: ${unsafeCSS(LIQUID_FONT_STACK)};
      }
      .card { padding: 22px; border-radius: 40px; }
      .body { container-type: inline-size; width: 100%; display: flex; flex-direction: column; gap: 14px; }
      .ro-v { display: flex; align-items: flex-start; }
      .big { font-size: ${unsafeCSS(READOUT.value.size)}; font-weight: ${READOUT.value.weight}; letter-spacing: ${unsafeCSS(READOUT.value.letterSpacing)}; line-height: 1; }
      .unit { font-size: ${unsafeCSS(READOUT.unit.size)}; font-weight: ${READOUT.unit.weight}; margin-top: 1.5cqw; color: var(--lc-fg2); }
      .name { font-size: 15px; font-weight: 600; }
      .sub { font-size: 13px; color: var(--lc-fg2); }
      .tile { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 340px; height: 96px; padding: 0 22px; border-radius: 28px; }
      .tile .txt { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .rowface { display: flex; align-items: center; gap: 12px; width: 340px; height: 44px; padding: 0 14px; border-radius: 22px; font-size: 15px; }
      .rowface .label { flex: 1; min-width: 0; }
      .rowface .val { color: var(--lc-fg2); }
      .box { font-size: 11px; color: var(--lc-fg2); margin-top: 6px; }
    `,
  ];

  private fmt(v: number): string {
    const s = this.spec;
    const n = v.toLocaleString('en-US', { minimumFractionDigits: s.dp, maximumFractionDigits: s.dp });
    return s.unit === '%' ? `${n}%` : `${n} ${s.unit}`;
  }

  private label(size: SparklineSize): string {
    const s = this.spec;
    return sparklineLabel(undefined, { name: s.name, hours: this.spark.value?.hours ?? s.hours ?? 24, points: this.spark.points(this.boxWidth(size)), from: this.spark.value?.from, formatValue: (v) => this.fmt(v), formatTime: clock, unknownSince: s.unknownSince });
  }

  private spark$(size: SparklineSize) {
    const snap = this.spark.value;
    const sc = this.scrub;
    return renderSparkline({
      size,
      width: this.boxWidth(size),
      points: this.spark.points(this.boxWidth(size)),
      from: snap?.from ?? NOW - 24 * HOUR,
      to: snap?.to ?? NOW,
      dp: this.spec.dp,
      glass,
      label: this.label(size),
      scrub: size === 'card' ? sc : undefined,
      announce: sc.keyboard && sc.index !== null && sc.time !== null ? coreT(undefined, 'core.spark.live', { value: sc.value === null ? '--' : this.fmt(sc.value), time: clock(sc.time) }) : '',
    });
  }

  protected override render() {
    const s = this.spec;
    const nums = s.points.filter((p) => p.v !== null);
    const last = s.unknownSince !== undefined ? null : (nums[nums.length - 1]?.v ?? null);
    if (this.size === 'tile') {
      const d = sparklineScale(this.spark.points(SPARKLINE.tile.width), s.dp);
      return html`<div class="g-${glass}">
        <div class="tile">
          <span class="txt"><span class="name">${s.name}</span><span class="sub">${last === null ? '--' : this.fmt(last)}</span></span>
          ${this.spark$('tile')}
        </div>
        <div class="box">${d ? `box ${d.min.toFixed(s.dp + 2)} to ${d.max.toFixed(s.dp + 2)}` : 'no data'}</div>
      </div>`;
    }
    if (this.size === 'row') {
      return html`<div class="g-${glass}">
        <div class="rowface"><span class="label">${s.name}</span><span class="val">${last === null ? '--' : this.fmt(last)}</span>${this.spark$('row')}</div>
      </div>`;
    }
    const sc = this.scrub;
    const scrubbing = sc.index !== null && sc.time !== null;
    const value = scrubbing ? sc.value : last;
    const [num, unit] = value === null ? ['--', ''] : (() => {
      const f = this.fmt(value);
      return s.unit === '%' ? [f.slice(0, -1), '%'] : [f.slice(0, f.length - s.unit.length - 1), s.unit];
    })();
    const sub = scrubbing
      ? coreT(undefined, 'core.spark.scrub', { time: clock(sc.time as number), min: (sc.min as number).toFixed(s.dp), max: (sc.max as number).toFixed(s.dp) })
      : s.unknownSince !== undefined
        ? 'Unknown'
        : `Updated ${clock(nums[nums.length - 1]?.t ?? NOW)}`;
    return html`<div class="g-${glass}">
      <article class="card" style="width: ${this.cardWidth}px">
        <div class="body">
          <div class="name">${s.name}</div>
          <div>
            <div class="ro-v"><span class="big">${num}</span><span class="unit">${unit}</span></div>
            <div class="sub">${sub}</div>
          </div>
          ${this.spark$('card')}
        </div>
      </article>
    </div>`;
  }

  /** A simulated live point: a small step from the last value, stamped now; the window slides with it. */
  tick(): void {
    const s = this.spec;
    const last = [...s.points].reverse().find((p) => p.v !== null)?.v ?? 0;
    const step = (Math.random() - 0.5) * 2 * 10 ** -s.dp * 3;
    const t = Math.max(Date.now(), (s.points.at(-1)?.t ?? 0) + 1);
    const points = [...s.points, { t, v: Number((last + step).toFixed(s.dp + 1)) }].filter((p) => p.t >= t - (s.hours ?? 24) * HOUR);
    this.spec = { ...s, points };
    const sub = conn.live().find((x) => x.msg.entity_ids && (x.msg.entity_ids as string[])[0] === this.entityId);
    sub?.push(streamEvent(this.entityId, [[String(points[points.length - 1].v), t]]));
  }
}
customElements.define('core-dev-spark', CoreDevSpark);

let seq = 0;
const make = (props: Partial<CoreDevSpark> & { id?: string }): CoreDevSpark => {
  const el = Object.assign(document.createElement('core-dev-spark') as CoreDevSpark, props);
  el.entityId = `sensor.dev_${++seq}`;
  const s = el.spec;
  const last = s.points[s.points.length - 1];
  hass.states[el.entityId] = {
    entity_id: el.entityId,
    state: last?.v === null || last === undefined ? 'unavailable' : String(last.v),
    last_changed: new Date(last?.t ?? NOW).toISOString(),
    attributes: s.stats ? { state_class: 'measurement' } : {},
  };
  elements.set(el.entityId, el);
  return el;
};
const row = (id: string) => document.querySelector(`#${id} .row`)!;

const ramp: Spec = { name: 'Ramp', unit: '°C', dp: 1, points: spread(RAMP), live: true };
const grid: Spec = { name: 'Grid power', unit: 'W', dp: 0, points: spread(NEGATIVE), live: true };
const threshold: Spec = { name: 'Threshold sensor', unit: '°C', dp: 1, points: spread(THRESHOLD) };

// Card size with scrub.
row('card').append(make({ id: 'ramp-card', spec: ramp, cardWidth: 400 }), make({ id: 'grid-card', spec: grid, cardWidth: 320 }));

// Tile and row sizes.
row('sizes').append(
  make({ size: 'tile', spec: ramp, id: 'ramp-tile' }),
  make({ size: 'tile', spec: grid }),
  make({ size: 'tile', spec: threshold }),
  make({ size: 'row', spec: ramp, id: 'ramp-row' }),
  make({ size: 'row', spec: grid }),
  make({ size: 'row', spec: threshold }),
);

// States.
const gap = RAMP.map((v, i) => (i >= 18 && i <= 26 ? null : v));
const isolated = RAMP.map((v, i) => ((i >= 14 && i <= 21) || (i >= 23 && i <= 30) ? null : v));
row('states').append(
  make({ spec: { name: 'Gap', unit: '°C', dp: 1, points: spread(gap) }, cardWidth: 320 }),
  make({ spec: { name: 'Outside Temperature', unit: '°C', dp: 1, points: [{ t: NOW - 24 * HOUR, v: 15.6 }] }, cardWidth: 320 }),
  make({ spec: { name: 'Isolated sample', unit: '°C', dp: 1, points: spread(isolated) }, cardWidth: 320 }),
  make({ spec: { name: 'Ramp', unit: '°C', dp: 1, points: spread(RAMP.map((v, i) => (i >= 36 ? null : v))), unknownSince: NOW - 6 * HOUR }, cardWidth: 320 }),
  make({ spec: { name: 'No history sensor', unit: '°C', dp: 1, points: [] }, cardWidth: 320 }),
);

// Autoscale cases (prototype section 3, derived series): 5 minute rows over 24 h.
const rows5 = (f: (k: number) => number) => Array.from({ length: 289 }, (_, k) => ({ t: NOW - 24 * HOUR + k * 5 * MIN, v: f(k) }));
row('autoscale').append(
  make({ size: 'tile', spec: { name: 'Noisy flat', unit: '°C', dp: 1, points: rows5((k) => Number((15.6 + 0.02 * noise(k)).toFixed(2))) } }),
  make({ size: 'tile', spec: { name: 'Humidity step', unit: '%', dp: 0, points: rows5((k) => Number(((k > 144 ? 55 : 48) + (noise(k + 7) - 0.5) * 0.8).toFixed(1))) } }),
  make({ size: 'tile', spec: { name: 'Power spikes', unit: 'W', dp: 0, points: rows5((k) => Math.round(100 + (noise(k + 3) - 0.5) * 6 + (noise(Math.floor(k / 3) + 11) > 0.93 && k % 3 !== 2 ? 900 + 900 * noise(k + 5) : 0))) } }),
  make({ size: 'tile', spec: { name: 'Battery dropping', unit: '%', dp: 0, points: rows5((k) => Math.round(91 - (3 * k) / 288)) } }),
  make({ size: 'tile', spec: { name: 'Skewed (shift)', unit: '°C', dp: 0, points: rows5((k) => (k > 270 ? 28 : 20)) } }),
);

// 168 h hourly statistics with the hour's min and max; the controller draws them as the envelope (each pair ordered by direction).
const statRows: SeriesPoint[] = Array.from({ length: 168 }, (_, i) => {
  const h = i % 24;
  const v = Number((16 + 2.5 * Math.sin(((h - 9) / 24) * 2 * Math.PI) + (noise(i) - 0.5) * 0.4).toFixed(2));
  return { t: NOW - 168 * HOUR + i * HOUR + HOUR / 2, v, min: Number((v - 0.4 - noise(i + 1) * 0.3).toFixed(2)), max: Number((v + 0.4 + noise(i + 2) * 0.3).toFixed(2)) };
});
row('stats').append(make({ id: 'stats-card', spec: { name: 'Outside Temperature', unit: '°C', dp: 1, points: [...statRows, { t: NOW, v: 15.6 }], stats: statRows, hours: 168, source: 'statistics' }, cardWidth: 400 }));

// RTL.
row('rtl').append(make({ id: 'rtl-card', spec: ramp, cardWidth: 400 }), make({ size: 'tile', spec: ramp }), make({ size: 'row', spec: ramp }));

// Simulated live points.
let timer = 0;
const liveButton = document.getElementById('live') as HTMLButtonElement;
liveButton.addEventListener('click', () => {
  if (timer) {
    clearInterval(timer);
    timer = 0;
  } else {
    timer = window.setInterval(() => {
      for (const el of document.querySelectorAll<CoreDevSpark>('core-dev-spark')) if (el.spec.live) el.tick();
    }, 2000);
  }
  liveButton.textContent = timer ? 'Stop live points' : 'Start live points (every 2 s)';
});

// Measured values, next to the board values in the captions.
async function measure() {
  await Promise.all([...document.querySelectorAll<CoreDevSpark>('core-dev-spark')].map((e) => e.updateComplete));
  const box = (id: string) => {
    const root = document.getElementById(id)!.shadowRoot!;
    const host = root.querySelector('.lc-spark') as HTMLElement;
    const r = host.getBoundingClientRect();
    const line = getComputedStyle(root.querySelector('.lc-spark-line')!);
    const svg = root.querySelector('svg')!;
    return { size: `${Math.round(r.width)} x ${Math.round(r.height)}`, viewBox: svg.getAttribute('viewBox'), stroke: line.strokeWidth, cap: line.strokeLinecap, join: line.strokeLinejoin, colour: line.stroke, radius: getComputedStyle(host).borderTopLeftRadius };
  };
  const card = box('ramp-card');
  const narrow = box('grid-card');
  document.querySelector('#card .measured')!.textContent =
    `Measured: 400 card ${card.size} (viewBox ${card.viewBox}), 320 card ${narrow.size}; stroke ${card.stroke} ${card.cap} ${card.join}, colour ${card.colour}, host radius ${card.radius}.`;
  const tile = box('ramp-tile');
  const r = box('ramp-row');
  document.querySelector('#sizes .measured')!.textContent = `Measured: tile ${tile.size} (viewBox ${tile.viewBox}), row ${r.size} (viewBox ${r.viewBox}); stroke ${tile.stroke}.`;
}
void measure();

// For scripts (CDP touch check, screenshots): the scrub state of a card.
(window as unknown as { __spark: (id: string) => { index: number | null; value: number | null; keyboard: boolean } }).__spark = (id) => {
  const s = (document.getElementById(id) as CoreDevSpark).scrub;
  return { index: s.index, value: s.value, keyboard: s.keyboard };
};
