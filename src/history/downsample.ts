import { clamp } from '../math';
import { SPARKLINE } from '../tokens';
import type { SeriesPoint } from './types';

/**
 * Pure downsampling for the sparkline (plan 2.1.2, research-history 7.3 and 7.4).
 */

const HALF_HOUR = 1_800_000;

/**
 * `minmax`: raw rows, min and max of each frame in time order. `envelope`: statistics of a `measurement` sensor (points
 * carry `min` and `max`), each hour's min and max ordered by direction (min first when rising, max first when falling),
 * frames joined at their edges (GD5). `mean`: statistics of a `total` sensor, one point per frame.
 */
export type DownsampleMode = 'minmax' | 'envelope' | 'mean';

export interface DownsampleOptions {
  /** The window in epoch ms. */
  from: number;
  to: number;
  /** sparklineBuckets(width). */
  buckets: number;
  mode: DownsampleMode;
}

/** The frame count for a sparkline `width` px wide: clamp(round(width / 4), 24, 120). */
export function sparklineBuckets(width: number): number {
  const { perPx, min, max } = SPARKLINE.buckets;
  return clamp(Math.round(width / perPx), min, max);
}

/**
 * Reduce `points` to at most about two points per frame. Frames are anchored on absolute time (multiples of
 * `(to - from) / buckets`), so the line does not wobble as the window slides. With fewer points than `2 * buckets` the
 * points are returned as they are (same array); in `envelope` mode each hourly row is then its own frame, drawn as its
 * min and max pair on the hour's edges, so both values show at every width (GD5). A gap (`v: null`) survives as one gap
 * point per frame. Never mutates `points`.
 *
 * - `minmax`: per frame the lowest and the highest point in time order, plus the frame's last point when the next frame
 *   is empty or it is the last frame (so a held state stays level), plus its last gap point and the first numeric
 *   point after it, also when the gap ended the previous frame (so a gap does not look longer than it is).
 * - `envelope`: per frame the lowest `min` and the highest `max` on the frame edges (clamped to the window), min first
 *   when the frame mean rises from the previous frame's, max first when it falls. Points without `min` and `max` count
 *   with `v`.
 * - `mean`: per frame the mean of `v` at the frame centre (clamped to the window).
 *
 * `envelope` and `mean` end at the last point (the "now" point of statistics) when it lies after the last frame's point.
 */
export function downsample(points: readonly SeriesPoint[], options: DownsampleOptions): readonly SeriesPoint[] {
  const { from, to, buckets, mode } = options;
  const span = to - from;
  if (!(span > 0) || !(buckets >= 1)) return points;
  if (points.length < 2 * buckets) return mode === 'envelope' ? hourlyEnvelope(points, from, to) : points;

  const size = span / buckets;
  const frames: Frame[] = [];
  for (let i = 0; i < points.length; ) {
    const k = Math.floor(points[i].t / size);
    let j = i + 1;
    while (j < points.length && Math.floor(points[j].t / size) === k) j++;
    // A gap that ended the previous frame still waits for its first numeric point.
    frames.push(frameOf(points, k, i, j, i > 0 && points[i - 1].v === null));
    i = j;
  }

  const out: SeriesPoint[] = [];
  frames.forEach((f, n) => {
    if (mode === 'minmax') {
      const next = frames[n + 1];
      const keep = [f.lo, f.hi, f.gap, f.resume];
      if (!next || next.k !== f.k + 1) keep.push(f.end - 1);
      const idx = [...new Set(keep.filter((q) => q >= 0))].sort((a, b) => a - b);
      for (const q of idx) out.push(points[q]);
      return;
    }
    const gap = f.gap >= 0 ? points[f.gap] : undefined;
    if (f.count === 0) {
      if (gap) out.push(gap);
      return;
    }
    const part: SeriesPoint[] = gap ? [gap] : [];
    if (mode === 'mean') {
      part.push({ t: clamp((f.k + 0.5) * size, from, to), v: f.sum / f.count });
    } else {
      const t0 = clamp(f.k * size, from, to);
      const t1 = clamp((f.k + 1) * size, from, to);
      const [a, b] = rising(frames, n) ? [f.min, f.max] : [f.max, f.min];
      part.push({ t: t0, v: a }, { t: t1, v: b });
    }
    out.push(...part.sort((x, y) => x.t - y.t));
  });
  // CH-B4: the line ends at the current value (statistics: the "now" point at `to`), not at the last frame's edge or
  // centre.
  const last = points[points.length - 1];
  const end = out[out.length - 1];
  if (mode !== 'minmax' && end && last.v !== null && last !== end && (last.t > end.t || (last.t === end.t && last.v !== end.v))) out.push(last);
  return out;
}

interface Frame {
  /** The absolute frame index: floor(t / size). */
  k: number;
  /** The index after the frame's last point. */
  end: number;
  /** Indices of the lowest and highest numeric point and of the last gap point; -1 when none. */
  lo: number;
  hi: number;
  gap: number;
  /** Index of the first numeric point after the last gap point (also one in the previous frame); -1 when none. */
  resume: number;
  /** Numeric points, the sum of their `v`, the lowest `min ?? v` and the highest `max ?? v`. */
  count: number;
  sum: number;
  min: number;
  max: number;
}

function frameOf(points: readonly SeriesPoint[], k: number, start: number, end: number, afterGap: boolean): Frame {
  const f: Frame = { k, end, lo: -1, hi: -1, gap: -1, resume: -1, count: 0, sum: 0, min: Infinity, max: -Infinity };
  let pending = afterGap;
  for (let q = start; q < end; q++) {
    const p = points[q];
    if (p.v === null) {
      f.gap = q;
      f.resume = -1;
      pending = true;
      continue;
    }
    if (pending) {
      f.resume = q;
      pending = false;
    }
    if (f.lo < 0 || p.v < (points[f.lo].v as number)) f.lo = q;
    if (f.hi < 0 || p.v > (points[f.hi].v as number)) f.hi = q;
    f.count++;
    f.sum += p.v;
    f.min = Math.min(f.min, p.min ?? p.v);
    f.max = Math.max(f.max, p.max ?? p.v);
  }
  return f;
}

/** Whether frame `n` rises: its mean against the previous numeric frame's; the first one against the next one's. */
function rising(frames: readonly Frame[], n: number): boolean {
  const mean = (f: Frame) => f.sum / f.count;
  for (let p = n - 1; p >= 0; p--) if (frames[p].count) return mean(frames[n]) >= mean(frames[p]);
  for (let q = n + 1; q < frames.length; q++) if (frames[q].count) return mean(frames[q]) >= mean(frames[n]);
  return true;
}

/**
 * Few statistics rows: each row with `min` and `max` becomes its ordered pair on the hour's edges, the right edge never
 * past the next such row's left edge; others stay.
 */
function hourlyEnvelope(points: readonly SeriesPoint[], from: number, to: number): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  let prev: number | undefined;
  points.forEach((p, i) => {
    if (p.v === null || p.min === undefined || p.max === undefined) {
      out.push(p);
      return;
    }
    let up: boolean;
    if (prev !== undefined) up = p.v >= prev;
    else {
      const next = points.slice(i + 1).find((q) => q.v !== null);
      up = next ? (next.v as number) >= p.v : true;
    }
    prev = p.v;
    const t0 = clamp(p.t - HALF_HOUR, from, to);
    // CH-B5: a row the tick moved to `from` (expireSeries) keeps its pair inside [from, next row's start).
    const next = points[i + 1];
    const end = next && next.min !== undefined && next.max !== undefined ? next.t - HALF_HOUR : Infinity;
    const t1 = Math.max(t0, Math.min(clamp(p.t + HALF_HOUR, from, to), end));
    out.push({ t: t0, v: up ? p.min : p.max }, { t: t1, v: up ? p.max : p.min });
  });
  return out;
}
