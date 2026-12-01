import { SPARKLINE } from '../tokens';
import type { CompressedState, HistoryStreamMessage, SeriesPoint } from './types';

/**
 * The raw `history/stream` side of the history module (plan 2.1.2, research-history 1.1 to 1.5). Pure functions; the hub
 * (hub.ts) owns the subscription, its lifecycle and the reconnect rule.
 */

/** The subscribe message of one raw key (what HA's trend graph sends). */
export interface HistoryStreamRequest {
  [key: string]: unknown;
  type: 'history/stream';
  entity_ids: [string];
  /** ISO 8601 of `now - hours`. */
  start_time: string;
  minimal_response: true;
  no_attributes: true;
  significant_changes_only: true;
}

/**
 * The merged state of one raw stream. `loaded` turns true at the first event: the historical chunk (HA sends it first,
 * with `start_time`) or, when the window holds no state at all, the first empty `{ states: {} }` event.
 */
export interface StreamSeries {
  points: readonly SeriesPoint[];
  loaded: boolean;
}

/**
 * The subscribe message for `entityId` from `startTime` (epoch ms). Subscribed with `{ resubscribe: false }` only, and
 * only after the connection's `ready` (see HaConnectionLike).
 */
export function historyStreamRequest(entityId: string, startTime: number): HistoryStreamRequest {
  return {
    type: 'history/stream',
    entity_ids: [entityId],
    start_time: new Date(startTime).toISOString(),
    minimal_response: true,
    no_attributes: true,
    significant_changes_only: true,
  };
}

/** A state string to a value: a finite number, else `null` (a gap): `unavailable`, `unknown`, `''`, any text. */
export function stateValue(state: string): number | null {
  if (state.trim() === '') return null;
  const n = Number(state);
  return Number.isFinite(n) ? n : null;
}

/** One compressed state to a point: `t = lu * 1000`, `v = stateValue(s)`, `s` kept. */
export function compressedToPoint(state: CompressedState): SeriesPoint {
  return { t: state.lu * 1000, v: stateValue(state.s), s: state.s };
}

/**
 * Merge one stream event into `prev`, as HA's `HistoryStream.processMessage` (research-history 1.4): with no `prev` (or
 * not yet `loaded` and this is the first historical event) the event's states replace; an empty `{ states: {} }` sets
 * `loaded`; out-of-order chunks are re-sorted by `lu`; then expireSeries(windowStart) and the cap (newest `cap` rows
 * kept, default SPARKLINE.rowCap, D-29). Returns a new object; `prev` is not mutated.
 */
export function mergeStreamMessage(prev: StreamSeries | undefined, msg: HistoryStreamMessage, entityId: string, windowStart: number, cap: number = SPARKLINE.rowCap): StreamSeries {
  const states = msg.states[entityId];
  const empty = Object.keys(msg.states).length === 0;
  if (!prev || !prev.loaded) {
    if (!states?.length) return { points: prev?.points ?? [], loaded: prev?.loaded || empty || msg.start_time !== undefined };
    const first = sortByTime(states.map(compressedToPoint));
    return { points: capSeries(expireSeries(first, windowStart), cap), loaded: true };
  }
  // HA ignores an empty event once loaded; an event for other entities only lets the window age.
  if (empty) return prev;
  let points: readonly SeriesPoint[] = prev.points;
  if (states?.length) {
    points = sortByTime(points.concat(states.map(compressedToPoint)));
  }
  return { points: capSeries(expireSeries(points, windowStart), cap), loaded: true };
}

/**
 * Drop points older than `windowStart`, except the last expired one, which moves to `windowStart` (the state the
 * window starts in). Returns `points` itself when nothing expired.
 */
export function expireSeries(points: readonly SeriesPoint[], windowStart: number): readonly SeriesPoint[] {
  let i = 0;
  while (i < points.length && points[i].t < windowStart) i++;
  if (i === 0) return points;
  const kept = points.slice(i);
  if (kept.length && kept[0].t === windowStart) return kept;
  kept.unshift({ ...points[i - 1], t: windowStart });
  return kept;
}

/** A stable sort by `t` (a copy when out of order, the array itself when already sorted). */
function sortByTime(points: SeriesPoint[]): SeriesPoint[] {
  for (let i = 1; i < points.length; i++) if (points[i].t < points[i - 1].t) return points.slice().sort((a, b) => a.t - b.t);
  return points;
}

/** The newest `cap` points (D-29). */
function capSeries(points: readonly SeriesPoint[], cap: number): readonly SeriesPoint[] {
  return points.length > cap ? points.slice(points.length - cap) : points;
}
