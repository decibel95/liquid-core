// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as core from '../src/index';
import type { HaConnectionLike, SeriesPoint, SeriesSnapshot } from '../src/index';
import { FakeConnection } from './helpers/fake-connection';

// The liquid-core 0.7.0 API (plan D-4), defined by the C0 scaffold. Every name is exported from the package entry, and
// the parts C0 makes final (pure helpers and data) behave as the plan says.

describe('the 0.7.0 names of plan D-4 are exported', () => {
  const values = [
    ['HistoryHub', 'function'],
    ['SparklineController', 'function'],
    ['downsample', 'function'],
    ['sparklineBuckets', 'function'],
    ['renderSparkline', 'function'],
    ['sparklineStyles', 'object'],
    ['sparklineScale', 'function'],
    ['sparklineLabel', 'function'],
    ['SparklineScrub', 'function'],
    ['SPARKLINE', 'object'],
    ['THRESHOLD', 'object'],
    ['thresholdColour', 'function'],
    ['ALERT_CLASSES', 'object'],
    ['bandMotion', 'object'],
    ['CLASS_ICONS', 'object'],
    ['classIcon', 'function'],
  ] as const;
  for (const [name, type] of values) it(`${name} (${type})`, () => expect(typeof core[name]).toBe(type));

  it('TILE.target', () => expect(core.TILE.target).toBe(64));

  it('the types HaConnectionLike, SeriesPoint and SeriesSnapshot (compile-time)', () => {
    const conn: HaConnectionLike = new FakeConnection();
    const p: SeriesPoint = { t: 0, v: null };
    const s: Pick<SeriesSnapshot, 'points' | 'status'> = { points: [p], status: 'ready' };
    expect([typeof conn.subscribeMessage, s.points.length]).toEqual(['function', 1]);
  });
});

describe('parts final in the scaffold', () => {
  it('sparklineBuckets = clamp(round(width / 4), 24, 120)', () => {
    expect([0, 60, 96, 98, 160, 274, 354, 480, 1000].map(core.sparklineBuckets)).toEqual([24, 24, 24, 25, 40, 69, 89, 120, 120]);
  });

  it('seriesWindow: raw up to 48 h, statistics above it with a state_class, else raw clamped to 48 h (D-8)', () => {
    expect(core.seriesWindow(24, 'measurement')).toEqual({ hours: 24, source: 'raw' });
    expect(core.seriesWindow(48, null)).toEqual({ hours: 48, source: 'raw' });
    expect(core.seriesWindow(168, 'measurement')).toEqual({ hours: 168, source: 'statistics' });
    expect(core.seriesWindow(72, 'total_increasing')).toEqual({ hours: 72, source: 'statistics' });
    expect(core.seriesWindow(168, undefined)).toEqual({ hours: 48, source: 'raw' });
    expect(core.seriesWindow(0, null)).toEqual({ hours: 1, source: 'raw' });
    expect(core.seriesWindow(500, 'measurement')).toEqual({ hours: 168, source: 'statistics' });
    expect(core.seriesWindow(Number.NaN, null)).toEqual({ hours: 24, source: 'raw' });
    expect(core.seriesWindow(2.6, null)).toEqual({ hours: 3, source: 'raw' });
  });

  it('seriesKey joins entity, hours and source', () => {
    expect(core.seriesKey('sensor.t', 24, 'raw')).toBe('sensor.t|24|raw');
  });

  it('HISTORY_HOURS: 1 to 168, default 24, device rows 24 (D-8)', () => {
    expect(core.HISTORY_HOURS).toEqual({ min: 1, max: 168, default: 24, device: 24 });
  });

  it('HistoryHub.for gives one hub per connection', () => {
    const a = new FakeConnection();
    const b = new FakeConnection();
    expect(core.HistoryHub.for(a)).toBe(core.HistoryHub.for(a));
    expect(core.HistoryHub.for(a)).not.toBe(core.HistoryHub.for(b));
    expect(core.HistoryHub.for(a).connection).toBe(a);
  });

  it('sparklineBox: card body width x 64, tile 96 x 44, row 64 x 24 (P4-TOK-1 to 3)', () => {
    expect(core.sparklineBox('card', 354)).toEqual({ width: 354, height: 64 });
    expect(core.sparklineBox('card', 274)).toEqual({ width: 274, height: 64 });
    expect(core.sparklineBox('tile')).toEqual({ width: 96, height: 44 });
    expect(core.sparklineBox('row')).toEqual({ width: 64, height: 24 });
  });

  it('THRESHOLD: bands cool, warn, alert; battery alert at or below 10, warn at or below 30 (P4-CHO-7, P4-CHO-10)', () => {
    expect(core.THRESHOLD).toEqual({ bands: ['cool', 'warn', 'alert'], battery: { alert: 10, warn: 30 } });
  });

  it('ALERT_CLASSES: the 12 classes of P4-TOK-6', () => {
    expect(core.ALERT_CLASSES).toEqual(['battery', 'carbon_monoxide', 'gas', 'glass_break', 'heat', 'lock', 'moisture', 'problem', 'safety', 'smoke', 'sound', 'tamper']);
  });

  it('classIcon falls back to gauge (sensor) and none (binary_sensor) for an unknown, missing or inherited class', () => {
    expect(core.classIcon('sensor')).toBe('gauge');
    expect(core.classIcon('sensor', 'no_such_class')).toBe('gauge');
    expect(core.classIcon('sensor', 'constructor')).toBe('gauge');
    expect(core.classIcon('binary_sensor', null)).toBe('none');
    expect(core.classIcon('binary_sensor', 'toString')).toBe('none');
    expect(core.ICONS[core.classIcon('sensor')]).toBeTypeOf('string');
  });
});
