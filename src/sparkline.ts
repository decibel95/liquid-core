import { css, html, nothing, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import { MENU } from './chrome';
import type { SparklineController } from './history/controller';
import { sparklineBuckets } from './history/downsample';
import type { SeriesPoint } from './history/types';
import { coreT, type I18n, type I18nHass } from './i18n';
import { clamp } from './math';
import { PALETTE, tone } from './palette';
import { SPARKLINE } from './tokens';

/**
 * The sparkline component (plan 2.1.3; P4-TOK-1 to 5, GD1 to GD7): one spec in three sizes, drawn identically by the
 * sensor card, the sensor tile and the device rows. Core registers no element: products call renderSparkline() inside
 * their own template and add sparklineStyles (and focusRing) to their styles.
 */

/** `card`: body width x SPARKLINE.card.height, with scrub. `tile`: 96 x 44. `row`: 64 x 24. Tile and row never scrub. */
export type SparklineSize = 'card' | 'tile' | 'row';

/** A box in px; the svg viewBox equals it. */
export interface SparklineBox {
  width: number;
  height: number;
}

/** The y range drawn, bottom `min` to top `max`. */
export interface SparklineDomain {
  min: number;
  max: number;
}

/**
 * The box of a size; `cardWidth` is the card body width (card size: 354 on a 400 card, 274 on a 320 card) or, for `tile`,
 * the fluid width of the default tile's row 2 (P5-TOK-2; above 0 it replaces SPARKLINE.tile.width, the height stays 44).
 * The `row` size is always 64 x 24.
 */
export function sparklineBox(size: SparklineSize, cardWidth = 0): SparklineBox {
  if (size === 'card') return { width: cardWidth, height: SPARKLINE.card.height };
  if (size === 'tile' && cardWidth > 0) return { width: cardWidth, height: SPARKLINE.tile.height };
  return { ...SPARKLINE[size] };
}

const isNum = (p: SeriesPoint): p is SeriesPoint & { v: number } => p.v !== null && Number.isFinite(p.v);

/**
 * Autoscale (GD7): the min and max of the numeric points; when that span is below `SPARKLINE.minSpanSteps * 10^-dp`, the
 * domain is that minimum span centred on the mean and shifted the least amount that keeps every point inside. Flat data
 * sits at the vertical centre. `undefined` when no point has a number. `dp` is `hass.entities[id].display_precision`,
 * else the decimals of the state string. The mean is the plain mean of the numeric points (as the gate 2 prototype).
 */
export function sparklineScale(points: readonly SeriesPoint[], dp: number): SparklineDomain | undefined {
  let lo = Infinity;
  let hi = -Infinity;
  let sum = 0;
  let n = 0;
  for (const p of points) {
    if (!isNum(p)) continue;
    lo = Math.min(lo, p.v);
    hi = Math.max(hi, p.v);
    sum += p.v;
    n++;
  }
  if (!n) return undefined;
  const steps = Number.isFinite(dp) ? Math.max(0, Math.round(dp)) : 0;
  const minSpan = SPARKLINE.minSpanSteps * 10 ** -steps;
  if (hi - lo >= minSpan) return { min: lo, max: hi };
  let min = sum / n - minSpan / 2;
  let max = min + minSpan;
  if (min > lo) {
    max -= min - lo;
    min = lo;
  }
  if (max < hi) {
    min += hi - max;
    max = hi;
  }
  return { min, max };
}

/** What sparklineLabel() needs; the product formats numbers and times (D-27: HA's time zone). */
export interface SparklineLabelOptions {
  /** The entity name as the card shows it. */
  name: string;
  /** The window the data covers (SeriesSnapshot.hours). */
  hours: number;
  /** The data shown (the label follows the drawn data, GD6). */
  points: readonly SeriesPoint[];
  /** A value with its unit: `hass.formatEntityState(stateObj, String(v))`. */
  formatValue: (v: number) => string;
  /**
   * The unit `formatValue` ends in (`unit_of_measurement`): stripped exactly from the lower value of a range (CS-F2).
   * Without it the shared tail without digits counts as the unit, which misses units with digits ("kWh/100km").
   */
  unit?: string;
  /** A time of day in HA's configured zone, for example "09:00". */
  formatTime: (t: number) => string;
  /** The window start in epoch ms (SeriesSnapshot.from): a single point at or before it is the start state, so the label reads `flat`, not `since`. */
  from?: number;
  /** Epoch ms since when the current state is unknown or unavailable, when the window has earlier numeric points. */
  unknownSince?: number;
  /** The product's i18n, so product overrides of `core.spark.*` apply. Default: core strings only. */
  i18n?: Pick<I18n, 't'>;
}

/** The window words: `hour` (1), `days` (a multiple of 24 above 48), else `hours`. */
function windowWords(t: I18n['t'], hass: I18nHass, hours: number): string {
  if (hours === 1) return t(hass, 'core.spark.hour');
  if (hours > 48 && hours % 24 === 0) return t(hass, 'core.spark.days', { n: hours / 24 });
  return t(hass, 'core.spark.hours', { n: hours });
}

/**
 * The lower value of a range without its unit when the upper one ends in the same unit: "14.0 °C" and "17.9 °C" give
 * "14.0" (P4-CHO-6 "from 14.0 to 17.9 °C"). With `unit` that exact string is stripped as a suffix (CS-F2); without it
 * the shared tail without digits is the unit. Otherwise the text is kept.
 */
function bareLow(low: string, high: string, unit?: string): string {
  if (unit !== undefined) {
    if (!unit || !low.endsWith(unit) || !high.endsWith(unit)) return low;
    const bare = low.slice(0, low.length - unit.length).trimEnd();
    return /\d/.test(bare) ? bare : low;
  }
  let n = 0;
  while (n < low.length && n < high.length) {
    const c = low[low.length - 1 - n];
    if (c !== high[high.length - 1 - n] || /\d/.test(c)) break;
    n++;
  }
  const head = low.slice(0, low.length - n).trimEnd();
  return n && /\d/.test(head) ? head : low;
}

/** A gap inside the data: a non-numeric point with a numeric one after it (a trailing unknown is `unknownSince`). */
function hasGaps(points: readonly SeriesPoint[]): boolean {
  let gap = false;
  for (const p of points) {
    if (!isNum(p)) gap = true;
    else if (gap) return true;
  }
  return false;
}

/**
 * The aria-label (P4-CHO-6), from the `core.spark.*` strings: "Temperature, last 24 hours, from 14.0 to 17.9 °C"
 * (`range`, lowest to highest of the shown data); flat `flat` ("..., constant at 15.6 °C", when lowest and highest
 * format the same); one point `since` ("..., since 09:00, constant at 15.6 °C", only when it lies after `from`, else `flat`); `gaps` appended when the data has gaps;
 * `unknownSince` appended when set; no numeric point `empty` ("..., no history in the last 24 hours"). Window words:
 * `hour` (1), `days` (a multiple of 24 above 48), else `hours`.
 */
export function sparklineLabel(hass: I18nHass, options: SparklineLabelOptions): string {
  const t = options.i18n?.t ?? coreT;
  const { name, points, formatValue, formatTime } = options;
  const range = windowWords(t, hass, options.hours);
  const nums = points.filter(isNum);
  if (!nums.length) return t(hass, 'core.spark.empty', { name, range });
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of nums) {
    lo = Math.min(lo, p.v);
    hi = Math.max(hi, p.v);
  }
  const low = formatValue(lo);
  const high = formatValue(hi);
  let text =
    nums.length === 1 && (options.from === undefined || nums[0].t > options.from)
      ? t(hass, 'core.spark.since', { name, time: formatTime(nums[0].t), value: low })
      : low === high
        ? t(hass, 'core.spark.flat', { name, range, value: low })
        : t(hass, 'core.spark.range', { name, range, min: bareLow(low, high, options.unit), max: high });
  if (hasGaps(points)) text += t(hass, 'core.spark.gaps');
  if (options.unknownSince !== undefined) text += t(hass, 'core.spark.unknownSince', { time: formatTime(options.unknownSince) });
  return text;
}

/**
 * The value on the drawn line at time `t`: linear between two numeric neighbours, the last value held up to `to` (the
 * line runs on to now), `null` on a gap, before the first point and after `to`.
 */
export function sparklineValueAt(points: readonly SeriesPoint[], t: number, to: number): number | null {
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.t < t) continue;
    if (p.t === t) return isNum(p) ? p.v : null;
    const a = points[i - 1];
    if (!a || !isNum(a) || !isNum(p)) return null;
    return a.v + ((p.v - a.v) * (t - a.t)) / (p.t - a.t);
  }
  const last = points[points.length - 1];
  return last && isNum(last) && t <= to ? last.v : null;
}

/** What the scrub reads: the card's SparklineController and the drawn width. */
export interface SparklineScrubOptions {
  spark: Pick<SparklineController, 'points' | 'value'>;
  /** The card body width in px (the sparkline box width). */
  width: () => number;
}

/** The scrub positions of the current data: `n` steps, the time of step `i`, the step of a time, and what it reads. */
interface ScrubModel {
  from: number;
  to: number;
  n: number;
  at(i: number): number;
  index(t: number): number;
  /** `t`, when set, replaces at(i) as the step's time (the readout and the dot): a step clamped to the first point. */
  read(i: number): { value: number | null; min: number; max: number; t?: number };
}

const SCRUB_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];

/**
 * Scrubbing on the card sparkline (GD1 to GD3, GD5 note). Pointer hover, or press and drag, sets `index`; touch starts
 * only after a SPARKLINE.scrub.touchSlop px horizontal move, a vertical move of that size gives up (the page scrolls).
 * Keyboard on the focused sparkline: Left and Right one step (the first press starts at the newest), Home and End,
 * Escape and blur return to live. On raw data a step is one bucket (the value on the drawn line at the bucket centre);
 * on statistics data the index snaps to the nearest hourly row (pointer and keyboard), the value is the hour mean and
 * min and max are that hour's (D-25); on raw data min and max are the window's (GD3). Time runs left to right in RTL too
 * (D-26). The host is asked to update on every change.
 *
 * The product reads `index` (null: live), `value`, `time`, `min`, `max` and `keyboard`, and passes the scrub to
 * renderSparkline(), which wires the pointer and key handlers (pointer capture on the sparkline host, `touch-action:
 * pan-y`, `pointer-events: none` on the svg). Raw buckets are the frames of downsample(): sparklineBuckets(width) per
 * window, anchored on absolute time. A scrub follows its time when the window slides (live points) and refreshes its
 * readings in hostUpdate, so the card reads current values in render.
 */
export class SparklineScrub implements ReactiveController {
  /** Bucket index (raw) or hourly row index (statistics); `null` while live. */
  index: number | null = null;
  /** The scrubbed value; `null` while live or on a gap. */
  value: number | null = null;
  /** Epoch ms of the scrubbed point; `null` while live. */
  time: number | null = null;
  /** The hour's min (statistics) or the window's min (raw); `null` while live. */
  min: number | null = null;
  /** The hour's max (statistics) or the window's max (raw); `null` while live. */
  max: number | null = null;
  /** True when the last move came from the keyboard: only then the product fills the live region (`core.spark.live`). */
  keyboard = false;

  /** The running pointer: touch waits for the slop (`started`), a vertical move ends it (`dead`). */
  private pointer: { id: number; x: number; y: number; touch: boolean; started: boolean; dead: boolean } | undefined;
  /** A mouse or pen is over the host, so a released press keeps the hover scrub. */
  private hover = false;

  constructor(
    readonly host: ReactiveControllerHost & HTMLElement,
    readonly options: SparklineScrubOptions,
  ) {
    host.addController(this);
  }

  /** Back to live (index null), as Escape and blur do. */
  reset(): void {
    const changed = this.index !== null || this.keyboard;
    this.index = this.value = this.time = this.min = this.max = null;
    this.keyboard = false;
    if (changed) this.host.requestUpdate();
  }

  hostConnected(): void {
    // Nothing to set up: the handlers are bound in the template by renderSparkline().
  }

  /** Follows new data: the scrubbed time is kept, its step and readings are read again before the host renders. */
  hostUpdate(): void {
    if (this.time === null) return;
    const m = this.model();
    if (!m) {
      this.index = this.value = this.time = this.min = this.max = null;
      this.keyboard = false;
      return;
    }
    this.apply(m, m.index(this.time));
  }

  hostDisconnected(): void {
    this.pointer = undefined;
    this.hover = false;
    this.reset();
  }

  private model(): ScrubModel | undefined {
    const snap = this.options.spark.value;
    if (!snap || !(snap.to > snap.from)) return undefined;
    const { from, to } = snap;
    const width = this.options.width();
    const drawn = this.options.spark.points(width);
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of drawn) {
      if (!isNum(p)) continue;
      lo = Math.min(lo, p.v);
      hi = Math.max(hi, p.v);
    }
    if (lo > hi) return undefined;
    if (snap.source === 'statistics') {
      const rows = snap.points;
      if (!rows.length) return undefined;
      return {
        from,
        to,
        n: rows.length,
        at: (i) => rows[i].t,
        index: (t) => {
          let best = 0;
          for (let i = 1; i < rows.length; i++) if (Math.abs(rows[i].t - t) < Math.abs(rows[best].t - t)) best = i;
          return best;
        },
        read: (i) => {
          const r = rows[i];
          const hour = r.min !== undefined && r.max !== undefined;
          return { value: isNum(r) ? r.v : null, min: hour ? (r.min as number) : lo, max: hour ? (r.max as number) : hi };
        },
      };
    }
    const size = (to - from) / sparklineBuckets(width);
    const k0 = Math.floor(from / size);
    const n = Math.max(1, Math.ceil(to / size) - k0);
    const at = (i: number): number => Math.round((Math.max(from, (k0 + i) * size) + Math.min(to, (k0 + i + 1) * size)) / 2);
    return {
      from,
      to,
      n,
      at,
      index: (t) => clamp(Math.floor(t / size) - k0, 0, n - 1),
      read: (i) => {
        // A step whose centre lies before the first point of its own bucket reads that point, at its time (a series
        // younger than half a bucket would read a gap on the first key press, or name a moment before the data).
        const first = drawn[0];
        if (first && at(i) < first.t && Math.floor(first.t / size) - k0 === i) {
          return { value: sparklineValueAt(drawn, first.t, to), min: lo, max: hi, t: first.t };
        }
        return { value: sparklineValueAt(drawn, at(i), to), min: lo, max: hi };
      },
    };
  }

  private apply(m: ScrubModel, i: number): boolean {
    const r = m.read(i);
    const time = r.t ?? m.at(i);
    const changed = i !== this.index || time !== this.time || r.value !== this.value || r.min !== this.min || r.max !== this.max;
    this.index = i;
    this.time = time;
    this.value = r.value;
    this.min = r.min;
    this.max = r.max;
    return changed;
  }

  private select(m: ScrubModel, i: number, keyboard: boolean): void {
    const changed = this.apply(m, i) || keyboard !== this.keyboard;
    this.keyboard = keyboard;
    if (changed) this.host.requestUpdate();
  }

  /** Pointer x to the step under it; the plot spans the host minus the inset, left to right in RTL too (D-26). */
  private fromX(el: HTMLElement, clientX: number): void {
    const m = this.model();
    if (!m) return;
    const r = el.getBoundingClientRect();
    const inset = SPARKLINE.inset;
    const f = clamp((clientX - r.left - inset) / Math.max(1, r.width - 2 * inset), 0, 1);
    this.select(m, m.index(m.from + f * (m.to - m.from)), false);
  }

  private capture(el: HTMLElement, id: number): void {
    try {
      el.setPointerCapture?.(id);
    } catch {
      // Capture is a nicety: without it a drag outside the host stops at its edge.
    }
  }

  /** @internal Bound to the sparkline host by renderSparkline(). */
  onPointerDown = (e: PointerEvent): void => {
    if (e.button > 0) return;
    const el = e.currentTarget as HTMLElement;
    const touch = e.pointerType === 'touch';
    this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, touch, started: !touch, dead: false };
    if (touch) return;
    this.hover = true;
    this.capture(el, e.pointerId);
    this.fromX(el, e.clientX);
  };

  /** @internal Drag, hover, and the touch slop: a horizontal move starts the scrub, a vertical one gives up. */
  onPointerMove = (e: PointerEvent): void => {
    const el = e.currentTarget as HTMLElement;
    const g = this.pointer;
    if (g && e.pointerId === g.id) {
      if (g.dead) return;
      if (!g.started) {
        const dx = Math.abs(e.clientX - g.x);
        const dy = Math.abs(e.clientY - g.y);
        const slop = SPARKLINE.scrub.touchSlop;
        if (dx >= slop && dx > dy) {
          g.started = true;
          this.capture(el, e.pointerId);
        } else {
          if (dy >= slop && dy > dx) g.dead = true;
          return;
        }
      }
      this.fromX(el, e.clientX);
    } else if (!g && e.pointerType !== 'touch') {
      this.hover = true;
      this.fromX(el, e.clientX);
    }
  };

  /** @internal Pointer up and cancel: a finger or a cancel returns to live; a mouse still over the host keeps hovering. */
  onPointerUp = (e: PointerEvent): void => {
    const g = this.pointer;
    if (!g || e.pointerId !== g.id) return;
    this.pointer = undefined;
    if (g.touch || e.type === 'pointercancel' || !this.hover) this.reset();
  };

  /** @internal */
  onPointerLeave = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    this.hover = false;
    if (!this.pointer) this.reset();
  };

  /**
   * @internal Only a capture lost by the host itself ends the gesture: a real finger scrub lost an implicit capture on
   * the svg and ended early (prototype NOTES), so events of other targets are ignored.
   */
  onLostPointerCapture = (e: PointerEvent): void => {
    if (e.target !== e.currentTarget) return;
    const g = this.pointer;
    if (!g || e.pointerId !== g.id) return;
    this.pointer = undefined;
    this.reset();
  };

  /**
   * @internal Left older, Right newer (in RTL too, D-26), the first press at the newest step; Home and End; Escape back
   * to live (handled, so a surrounding sheet does not close on the same press, only while scrubbing).
   */
  onKeyDown = (e: KeyboardEvent): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') {
      if (this.index === null) return;
      e.preventDefault();
      e.stopPropagation();
      this.reset();
      return;
    }
    if (!SCRUB_KEYS.includes(e.key)) return;
    const m = this.model();
    if (!m) return;
    e.preventDefault();
    const last = m.n - 1;
    const cur = this.time === null ? null : m.index(this.time);
    const i =
      e.key === 'Home' ? 0 : e.key === 'End' || cur === null ? last : clamp(cur + (e.key === 'ArrowRight' ? 1 : -1), 0, last);
    this.select(m, i, true);
  };

  /** @internal */
  onBlur = (): void => {
    if (!this.pointer) this.reset();
  };
}

/** One sparkline to draw. */
export interface RenderSparklineOptions {
  size: SparklineSize;
  /** Card size: the body width in px. Tile: an optional fluid width in px (default 96). Row uses its SPARKLINE box. */
  width?: number;
  /** The drawn points: SparklineController.points(box width). */
  points: readonly SeriesPoint[];
  /**
   * The window in epoch ms; x is linear in time over it, newest right. Must be the from and to of the same
   * SparklineController snapshot (SeriesSnapshot.from and to) that the scrub reads, never Date.now().
   */
  from: number;
  to: number;
  /** Display precision for sparklineScale(). */
  dp: number;
  /** The glass the line is toned for: the line is tone(PALETTE.neutral, glass) (P4-CHO-2 A). */
  glass: 'dark' | 'light';
  /** sparklineLabel() of the shown data. */
  label: string;
  /** Card size only: the scrub; draws the marker (dot SPARKLINE.scrub.dot, hairline var(--lc-track)) and makes the box focusable. */
  scrub?: SparklineScrub;
  /** Card size only: the text of the `aria-live="polite"` region (`core.spark.live`), set only on keyboard moves. */
  announce?: string;
}

/** One decimal is enough at 1 px per unit and keeps the path short. */
const r1 = (n: number): number => Math.round(n * 10) / 10;

/** The plot of a box: x from time, y from the domain, inset SPARKLINE.inset on every side. */
interface Plot {
  x(t: number): number;
  y(v: number): number;
}

function plotOf(box: SparklineBox, from: number, to: number, dom: SparklineDomain): Plot {
  const inset = SPARKLINE.inset;
  const span = to - from;
  return {
    x: (t) => r1(inset + (box.width - 2 * inset) * (span > 0 ? clamp((t - from) / span, 0, 1) : 1)),
    y: (v) => r1(dom.max === dom.min ? box.height / 2 : inset + ((dom.max - v) / (dom.max - dom.min)) * (box.height - 2 * inset)),
  };
}

/**
 * The line: one subpath per run of numeric points (a gap breaks it, no interpolation); the last run, when the data
 * ends in a number, runs on flat to `to` (so one point draws a flat line to now); a single sample between gaps is a
 * zero-length subpath, which the round cap draws as a dot of the stroke width. Exported for tests and the dev harness.
 */
export function sparklinePath(points: readonly SeriesPoint[], from: number, to: number, box: SparklineBox, dom: SparklineDomain): string {
  const plot = plotOf(box, from, to, dom);
  const parts: string[] = [];
  let run: (SeriesPoint & { v: number })[] = [];
  const flush = (end: boolean): void => {
    if (!run.length) return;
    const xy = run.map((p) => `${plot.x(p.t)} ${plot.y(p.v)}`);
    const last = run[run.length - 1];
    if (end && last.t < to) xy.push(`${plot.x(to)} ${plot.y(last.v)}`);
    if (xy.length === 1) xy.push(xy[0]);
    parts.push(`M${xy.join('L')}`);
    run = [];
  };
  for (const p of points) {
    if (isNum(p)) run.push(p);
    else flush(false);
  }
  flush(true);
  return parts.join(' ');
}

/**
 * The sparkline template (P4-TOK-5): a box of the size's px, reserved in every state; svg viewBox equal to the box, plot
 * inset SPARKLINE.inset; path stroke SPARKLINE.stroke with round caps and joins and `vector-effect: non-scaling-stroke`;
 * a gap breaks the path; one point draws a flat line to now; an isolated sample is a dot of the stroke width; no area,
 * no zero line, no animation, nothing drawn without points. `role="img"` with `aria-label`; the card size is
 * `tabindex="0"` when it has a scrub. The live region sits next to the `role="img"` host, not inside it (the children
 * of an image are presentational, so a screen reader may drop a region inside it). The svg holds fixed elements with
 * bound attributes only (no child parts), so every DOM, happy-dom too, builds the same tree.
 */
export function renderSparkline(options: RenderSparklineOptions): TemplateResult {
  const box = sparklineBox(options.size, options.width ?? 0);
  const scrub = options.size === 'card' ? options.scrub : undefined;
  const fluid = options.size === 'tile' && (options.width ?? 0) > 0;
  const dom = box.width > 0 ? sparklineScale(options.points, options.dp) : undefined;
  const d = dom ? sparklinePath(options.points, options.from, options.to, box, dom) : '';
  const viewBox = `0 0 ${box.width} ${box.height}`;
  const color = `color: ${tone(PALETTE.neutral, options.glass)}`;
  if (!scrub) {
    return html`<div class=${`lc-spark lc-spark-${options.size}${fluid ? ' lc-spark-fluid' : ''}`} role="img" aria-label=${options.label}>
      <svg width=${box.width} height=${box.height} viewBox=${viewBox} aria-hidden="true" focusable="false" style=${color}>
        <path class="lc-spark-line" d=${d}></path>
      </svg>
    </div>`;
  }
  const plot = dom && scrub.time !== null ? plotOf(box, options.from, options.to, dom) : undefined;
  const x = plot ? plot.x(scrub.time as number) : 0;
  const y = plot && scrub.value !== null ? plot.y(scrub.value) : undefined;
  return html`<div
      class="lc-spark lc-spark-card lc-spark-scrub"
      role="img"
      aria-label=${options.label}
      tabindex="0"
      @pointerdown=${scrub.onPointerDown}
      @pointermove=${scrub.onPointerMove}
      @pointerup=${scrub.onPointerUp}
      @pointercancel=${scrub.onPointerUp}
      @pointerleave=${scrub.onPointerLeave}
      @lostpointercapture=${scrub.onLostPointerCapture}
      @keydown=${scrub.onKeyDown}
      @blur=${scrub.onBlur}
    >
      <svg width=${box.width} height=${box.height} viewBox=${viewBox} aria-hidden="true" focusable="false" style=${color}>
        <path class="lc-spark-line" d=${d}></path>
        <line class="lc-spark-hair" x1=${x} x2=${x} y1="0" y2=${box.height} display=${plot ? nothing : 'none'}></line>
        <circle class="lc-spark-dot" cx=${x} cy=${y ?? 0} r=${SPARKLINE.scrub.dot / 2} display=${y === undefined ? 'none' : nothing}></circle>
      </svg>
    </div>
    <span class="lc-spark-live" aria-live="polite">${options.announce ?? ''}</span>`;
}

/**
 * Box, path, dot, marker and hairline rules. Nothing animates, so reduced motion removes nothing. The live region is
 * a copy of the chrome .sr rules.
 */
export const sparklineStyles = css`
  .lc-spark {
    position: relative;
    display: block;
    flex: none;
    box-sizing: border-box;
    border-radius: ${MENU.row.radius}px;
    user-select: none;
    -webkit-user-select: none;
  }
  .lc-spark-card {
    width: 100%;
    height: ${SPARKLINE.card.height}px;
  }
  .lc-spark-tile {
    width: ${SPARKLINE.tile.width}px;
    height: ${SPARKLINE.tile.height}px;
  }
  .lc-spark-tile.lc-spark-fluid {
    width: 100%;
  }
  .lc-spark-row {
    width: ${SPARKLINE.row.width}px;
    height: ${SPARKLINE.row.height}px;
  }
  .lc-spark-scrub {
    touch-action: pan-y;
    cursor: crosshair;
  }
  .lc-spark > svg {
    position: absolute;
    left: 0;
    top: 0;
    display: block;
    overflow: visible;
    pointer-events: none;
  }
  .lc-spark-line {
    fill: none;
    stroke: currentColor;
    stroke-width: ${SPARKLINE.stroke}px;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .lc-spark-dot {
    fill: currentColor;
  }
  .lc-spark-hair {
    stroke: var(--lc-track);
    stroke-width: ${SPARKLINE.scrub.hairline}px;
    vector-effect: non-scaling-stroke;
  }
  .lc-spark-live {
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
