// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { downsample, sparklineBuckets } from '../../src/history/downsample';
import { expireSeries } from '../../src/history/stream';
import type { SeriesPoint } from '../../src/history/types';

// Downsampling golden cases (plan 2.1.2, research-history 7.3 and 7.4, prototype NOTES "Other choices").
const MIN = 60_000;
const H = 60 * MIN;
// A window start on a whole day, so frame edges are easy to read.
const T = Date.UTC(2026, 11, 1);
const p = (t: number, v: number | null, extra: Partial<SeriesPoint> = {}): SeriesPoint => ({ t, v, ...extra });
const tv = (points: readonly SeriesPoint[]) => points.map((x) => [x.t, x.v]);

describe('sparklineBuckets', () => {
  it('clamp(round(width / 4), 24, 120)', () => {
    expect([sparklineBuckets(64), sparklineBuckets(96), sparklineBuckets(274), sparklineBuckets(354), sparklineBuckets(1000)]).toEqual([24, 24, 69, 89, 120]);
  });
});

describe('downsample', () => {
  const day = { from: T, to: T + 24 * H, buckets: 24 };

  it('fewer rows than 2 x buckets: returned as they are (same array), minmax and mean', () => {
    const points = Array.from({ length: 47 }, (_, i) => p(T + i * 30 * MIN, i));
    expect(downsample(points, { ...day, mode: 'minmax' })).toBe(points);
    expect(downsample(points, { ...day, mode: 'mean' })).toBe(points);
  });

  it('minmax keeps min and max of each frame in time order; the last frame also keeps its last point', () => {
    // 24 one-hour frames of three rows at :10, :20, :30.
    const values = [[5, 9, 1], [2, 3, 8], ...Array.from({ length: 22 }, () => [7, 7, 7])];
    const points = values.flatMap((vs, k) => vs.map((v, j) => p(T + k * H + (j + 1) * 10 * MIN, v)));
    const out = downsample(points, { ...day, mode: 'minmax' });
    expect(tv(out.slice(0, 5))).toEqual([
      [T + 20 * MIN, 9], // max first: it came first
      [T + 30 * MIN, 1],
      [T + H + 10 * MIN, 2],
      [T + H + 30 * MIN, 8],
      [T + 2 * H + 10 * MIN, 7], // a flat frame is one point
    ]);
    expect(tv(out.slice(-2))).toEqual([
      [T + 23 * H + 10 * MIN, 7],
      [T + 23 * H + 30 * MIN, 7],
    ]);
    expect(out.length).toBe(4 + 22 + 1);
  });

  it('minmax keeps the last point of a frame when the next frame is empty (a held state stays level)', () => {
    const busy = [p(T + 10 * MIN, 10), p(T + 20 * MIN, 20), p(T + 30 * MIN, 12)];
    const rest = Array.from({ length: 60 }, (_, i) => p(T + 10 * H + i * MIN, 12));
    const out = downsample([...busy, ...rest], { ...day, mode: 'minmax' });
    expect(tv(out.slice(0, 3))).toEqual([
      [T + 10 * MIN, 10],
      [T + 20 * MIN, 20],
      [T + 30 * MIN, 12],
    ]);
  });

  it('a gap survives as one gap point per frame, in time order', () => {
    const frame0 = [p(T + 5 * MIN, 1), p(T + 10 * MIN, null, { s: 'unavailable' }), p(T + 15 * MIN, null, { s: 'unknown' }), p(T + 20 * MIN, 3)];
    const fill = Array.from({ length: 60 }, (_, i) => p(T + H + i * 20 * MIN, 5));
    const out = downsample([...frame0, ...fill], { ...day, mode: 'minmax' });
    expect(out.slice(0, 3).map((x) => [x.t, x.v, x.s])).toEqual([
      [T + 5 * MIN, 1, undefined],
      [T + 15 * MIN, null, 'unknown'],
      [T + 20 * MIN, 3, undefined],
    ]);
    expect(out.filter((x) => x.v === null).length).toBe(1);
  });

  it('minmax keeps the first numeric point after a gap inside a frame, so the gap does not look longer', () => {
    // Frame 0: lowest at :05, gap at :10, the line resumes at :20 (neither lowest nor highest), highest at :30.
    const frame0 = [p(T + 5 * MIN, 1), p(T + 10 * MIN, null, { s: 'unavailable' }), p(T + 20 * MIN, 2), p(T + 30 * MIN, 5)];
    const fill = Array.from({ length: 60 }, (_, i) => p(T + H + i * 20 * MIN, 5));
    const out = downsample([...frame0, ...fill], { ...day, mode: 'minmax' });
    expect(tv(out.slice(0, 4))).toEqual([
      [T + 5 * MIN, 1],
      [T + 10 * MIN, null],
      [T + 20 * MIN, 2],
      [T + 30 * MIN, 5],
    ]);
  });

  it('minmax keeps the first numeric point after a gap that ended the previous frame', () => {
    // Frame 0 ends in a gap; frame 1 resumes at 1:10 (neither lowest nor highest), lowest at 1:20, highest at 1:30.
    const frame0 = [p(T + 5 * MIN, 4), p(T + 50 * MIN, null, { s: 'unavailable' })];
    const frame1 = [p(T + H + 10 * MIN, 2), p(T + H + 20 * MIN, 1), p(T + H + 30 * MIN, 5)];
    const fill = Array.from({ length: 60 }, (_, i) => p(T + 2 * H + i * 20 * MIN, 5));
    const out = downsample([...frame0, ...frame1, ...fill], { ...day, mode: 'minmax' });
    expect(tv(out.slice(0, 5))).toEqual([
      [T + 5 * MIN, 4],
      [T + 50 * MIN, null],
      [T + H + 10 * MIN, 2],
      [T + H + 20 * MIN, 1],
      [T + H + 30 * MIN, 5],
    ]);
  });

  it('absolute frames: the line does not change when the window shifts one minute', () => {
    const series = Array.from({ length: 24 * 60 + 2 }, (_, i) => p(T + i * MIN, Math.round(100 * Math.sin(i / 37) + 30 * Math.sin(i / 5))));
    const win = (from: number) => {
      const to = from + 24 * H;
      return downsample(
        series.filter((x) => x.t >= from && x.t <= to),
        { from, to, buckets: 60, mode: 'minmax' },
      );
    };
    const a = win(T);
    const b = win(T + MIN);
    const frame = (24 * H) / 60;
    const inner = (out: readonly SeriesPoint[]) => tv(out.filter((x) => x.t >= T + 2 * frame && x.t < T + 24 * H - 2 * frame));
    expect(inner(a).length).toBeGreaterThan(100);
    expect(inner(b)).toEqual(inner(a));
    expect(a.length).toBeLessThanOrEqual(2 * 60 + 2);
  });

  it('mean: one point per frame at the frame centre, then the last point (CH-B4)', () => {
    const points = Array.from({ length: 48 }, (_, i) => p(T + i * 30 * MIN + 15 * MIN, i % 2 ? 4 : 2));
    const out = downsample(points, { ...day, mode: 'mean' });
    expect(out.length).toBe(24 + 1);
    expect(tv(out.slice(0, 2))).toEqual([
      [T + 30 * MIN, 3],
      [T + 90 * MIN, 3],
    ]);
    expect(out.at(-1)).toBe(points.at(-1));
  });

  describe('envelope (statistics of a measurement sensor, GD5)', () => {
    // The 168 h window on a multiple of the 7 h frame (24 buckets), so frame k starts at W + k * 7 h.
    const W = Math.ceil(T / (7 * H)) * 7 * H;
    const week = { from: W, to: W + 168 * H };
    // 168 hourly rows: the mean rises for 84 hours, then falls; each hour spans mean -1 to mean +2.
    const rows = Array.from({ length: 168 }, (_, h) => {
      const v = h < 84 ? h : 168 - h;
      return p(W + h * H + 30 * MIN, v, { min: v - 1, max: v + 2 });
    });

    it('per frame the lowest min and highest max, min first when rising, max first when falling, joined at frame edges', () => {
      const out = downsample(rows, { ...week, buckets: 24, mode: 'envelope' });
      const F = 7 * H;
      expect(out.length).toBe(48);
      // Frame 0 holds hours 0..6 (rising): min of mins -1 first, max of maxes 8 last.
      expect(tv(out.slice(0, 2))).toEqual([
        [W, -1],
        [W + F, 8],
      ]);
      // Frame 23 holds hours 161..167 (falling, means 7..1): max 9 first, min 0 last.
      expect(tv(out.slice(-2))).toEqual([
        [W + 23 * F, 9],
        [W + 24 * F, 0],
      ]);
      for (let k = 0; k < 23; k++) expect(out[2 * k + 1].t).toBe(out[2 * k + 2].t);
    });

    it('few rows: each hour its own pair on the hour edges, ordered by direction; the now point stays', () => {
      const few = [...rows.slice(80, 90), p(W + 90 * H + 10 * MIN, 77)];
      const out = downsample(few, { ...week, buckets: 120, mode: 'envelope' });
      expect(out.length).toBe(21);
      expect(tv(out.slice(0, 2))).toEqual([
        [W + 80 * H, 79], // hour 80 rises to hour 81: min first
        [W + 81 * H, 82],
      ]);
      expect(tv(out.slice(10, 12))).toEqual([
        [W + 85 * H, 85], // hour 85 falls from hour 84: max first
        [W + 86 * H, 82],
      ]);
      expect(out.at(-1)).toBe(few.at(-1));
    });

    it('168 h at 75 buckets: the line ends at the current value, the now point (CH-B4)', () => {
      const now = p(W + 168 * H, 50);
      const out = downsample([...rows, now], { ...week, buckets: 75, mode: 'envelope' });
      expect(out.at(-1)).toEqual(now);
      // Total sensors draw the mean: that line ends at the current value too.
      const totals = rows.map((r) => p(r.t, r.v));
      expect(downsample([...totals, now], { ...week, buckets: 75, mode: 'mean' }).at(-1)).toEqual(now);
    });

    it('a row the tick moved to from keeps its pair inside [from, next row start): no overlap (CH-B5)', () => {
      // The window slid 40 minutes: the first row (hour W..W+1h) expired and moved to from (hub tick, expireSeries).
      const from = W + 40 * MIN;
      const moved = expireSeries(rows.slice(0, 10), from);
      expect(moved[0].t).toBe(from);
      const out = downsample(moved, { from, to: from + 168 * H, buckets: 120, mode: 'envelope' });
      expect(out.length).toBe(20);
      expect(out[0].t).toBe(from);
      expect(out[1].t).toBe(W + H);
      for (let k = 0; k < 9; k++) {
        expect(out[2 * k].t).toBeLessThanOrEqual(out[2 * k + 1].t);
        expect(out[2 * k + 1].t).toBeLessThanOrEqual(out[2 * k + 2].t);
      }
    });

    it('edges are clamped to the window', () => {
      const out = downsample([p(T + 30 * MIN, 5, { min: 4, max: 6 }), p(T + 90 * MIN, 6, { min: 5, max: 7 })], { from: T + 10 * MIN, to: T + 80 * MIN, buckets: 24, mode: 'envelope' });
      expect(tv(out)).toEqual([
        [T + 10 * MIN, 4],
        [T + 60 * MIN, 6],
        [T + 60 * MIN, 5],
        [T + 80 * MIN, 7],
      ]);
    });
  });

  it('never mutates the points', () => {
    const points = Object.freeze(Array.from({ length: 300 }, (_, i) => Object.freeze(p(T + i * 5 * MIN, i % 7 === 0 ? null : i % 11))));
    for (const mode of ['minmax', 'mean', 'envelope'] as const) expect(() => downsample(points, { ...day, mode })).not.toThrow();
  });
});
