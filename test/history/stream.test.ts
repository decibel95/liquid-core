// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compressedToPoint, expireSeries, historyStreamRequest, mergeStreamMessage, stateValue, type StreamSeries } from '../../src/history/stream';
import type { SeriesPoint } from '../../src/history/types';
import { SPARKLINE } from '../../src/tokens';
import { STREAM_LOADED, streamEvent } from '../helpers/fake-connection';

// The raw history/stream side (plan 2.1.2, research-history 1.1 to 1.4): request, state values, and the merge as HA's
// HistoryStream.processMessage.
const ID = 'sensor.t';
const S = 1000;

describe('historyStreamRequest', () => {
  it('is what HA trend graph sends, with an ISO start_time', () => {
    expect(historyStreamRequest(ID, Date.UTC(2026, 11, 1, 10))).toEqual({
      type: 'history/stream',
      entity_ids: [ID],
      start_time: '2026-12-01T10:00:00.000Z',
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: true,
    });
  });
});

describe('stateValue', () => {
  it('a finite number', () => {
    expect([stateValue('15.6'), stateValue('-3'), stateValue('0'), stateValue('1e3')]).toEqual([15.6, -3, 0, 1000]);
  });
  it('unavailable, unknown, empty and text are gaps (null)', () => {
    expect(['unavailable', 'unknown', '', ' ', 'on', '12 W', 'NaN', 'Infinity'].map(stateValue)).toEqual(Array(8).fill(null));
  });
});

describe('compressedToPoint', () => {
  it('t from lu in seconds, v the number, s the raw string (D-24)', () => {
    expect(compressedToPoint({ s: '21.5', lu: 1_764_590_400.25 })).toEqual({ t: 1_764_590_400_250, v: 21.5, s: '21.5' });
    expect(compressedToPoint({ s: 'unavailable', lu: 10 })).toEqual({ t: 10_000, v: null, s: 'unavailable' });
  });
});

describe('mergeStreamMessage', () => {
  const pts = (s: StreamSeries) => s.points.map((p) => [p.t, p.v]);

  it('the first historical event replaces and marks the stream loaded', () => {
    const first = mergeStreamMessage(undefined, { ...streamEvent(ID, [['15', 10 * S], ['16', 20 * S]]), start_time: 10, end_time: 30 }, ID, 0);
    expect(first.loaded).toBe(true);
    expect(pts(first)).toEqual([
      [10 * S, 15],
      [20 * S, 16],
    ]);
  });

  it('an empty first event means no history: loaded with no points; a later empty event changes nothing', () => {
    const empty = mergeStreamMessage(undefined, STREAM_LOADED, ID, 0);
    expect(empty).toEqual({ points: [], loaded: true });
    const live = mergeStreamMessage(empty, streamEvent(ID, [['3', 5 * S]]), ID, 0);
    expect(pts(live)).toEqual([[5 * S, 3]]);
    expect(mergeStreamMessage(live, STREAM_LOADED, ID, 0)).toBe(live);
  });

  it('live events append; prev is not mutated', () => {
    const a = mergeStreamMessage(undefined, streamEvent(ID, [['1', 1 * S]]), ID, 0);
    const before = [...a.points];
    const b = mergeStreamMessage(a, streamEvent(ID, [['2', 2 * S]]), ID, 0);
    expect(pts(b)).toEqual([
      [1 * S, 1],
      [2 * S, 2],
    ]);
    expect(a.points).toEqual(before);
    expect(b).not.toBe(a);
  });

  it('re-sorts out-of-order chunks by lu', () => {
    const a = mergeStreamMessage(undefined, streamEvent(ID, [['1', 10 * S], ['4', 40 * S]]), ID, 0);
    const b = mergeStreamMessage(a, streamEvent(ID, [['2', 20 * S], ['3', 30 * S]]), ID, 0);
    expect(pts(b).map(([, v]) => v)).toEqual([1, 2, 3, 4]);
  });

  it('an event for another entity only ages the window', () => {
    const a = mergeStreamMessage(undefined, streamEvent(ID, [['1', 10 * S], ['2', 20 * S]]), ID, 0);
    const b = mergeStreamMessage(a, streamEvent('sensor.other', [['9', 30 * S]]), ID, 15 * S);
    expect(pts(b)).toEqual([
      [15 * S, 1],
      [20 * S, 2],
    ]);
  });

  it('expires states older than the window, keeping the last expired one at the window start', () => {
    const a = mergeStreamMessage(undefined, streamEvent(ID, [['1', 10 * S], ['2', 20 * S], ['3', 30 * S]]), ID, 0);
    const b = mergeStreamMessage(a, streamEvent(ID, [['4', 40 * S]]), ID, 25 * S);
    expect(pts(b)).toEqual([
      [25 * S, 2],
      [30 * S, 3],
      [40 * S, 4],
    ]);
  });

  it('unavailable and unknown become gaps with the raw string kept', () => {
    const a = mergeStreamMessage(undefined, streamEvent(ID, [['15.6', 1 * S], ['unavailable', 2 * S], ['unknown', 3 * S], ['15.8', 4 * S]]), ID, 0);
    expect(a.points.map((p) => [p.v, p.s])).toEqual([
      [15.6, '15.6'],
      [null, 'unavailable'],
      [null, 'unknown'],
      [15.8, '15.8'],
    ]);
  });

  it('caps the rows at SPARKLINE.rowCap (20,000), newest kept (D-29)', () => {
    expect(SPARKLINE.rowCap).toBe(20_000);
    const rows = Array.from({ length: 20_005 }, (_, i) => [String(i), (i + 1) * S] as const);
    const a = mergeStreamMessage(undefined, streamEvent(ID, rows), ID, 0);
    expect(a.points.length).toBe(20_000);
    expect([a.points[0].v, a.points[19_999].v]).toEqual([5, 20_004]);
    const b = mergeStreamMessage(a, streamEvent(ID, [['x', 30_000 * S]]), ID, 0);
    expect([b.points.length, b.points[0].v, b.points[19_999].s]).toEqual([20_000, 6, 'x']);
  });

  it('takes an explicit cap', () => {
    const a = mergeStreamMessage(undefined, streamEvent(ID, [['1', 1 * S], ['2', 2 * S], ['3', 3 * S]]), ID, 0, 2);
    expect(pts(a)).toEqual([
      [2 * S, 2],
      [3 * S, 3],
    ]);
  });
});

describe('expireSeries', () => {
  const p = (t: number, v: number | null): SeriesPoint => ({ t, v });

  it('returns the same array when nothing expired', () => {
    const points = [p(10, 1), p(20, 2)];
    expect(expireSeries(points, 5)).toBe(points);
  });

  it('moves the last expired point to the window start, as a copy', () => {
    const points = [p(10, 1), p(20, 2), p(30, 3)];
    expect(expireSeries(points, 25)).toEqual([p(25, 2), p(30, 3)]);
    expect(points[1]).toEqual(p(20, 2));
  });

  it('keeps a point exactly at the window start as it is', () => {
    expect(expireSeries([p(10, 1), p(20, 2)], 20)).toEqual([p(20, 2)]);
  });

  it('a series wholly before the window keeps its last state at the start', () => {
    expect(expireSeries([p(10, 1), p(20, null)], 50)).toEqual([p(50, null)]);
  });
});
