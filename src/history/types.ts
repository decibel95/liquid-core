import type { HomeAssistant } from '../types';
import { SPARKLINE } from '../tokens';

/**
 * Structural types of the history module (plan 2.1.2, research-history 7.2). Times are epoch milliseconds everywhere.
 * `HaConnectionLike` lives in `../types` (it types `HomeAssistant.connection`) and is re-exported from there.
 */

/**
 * One sample of a series. `v` is the number, or `null` for a gap: `unavailable`, `unknown` and every non-numeric state
 * (P4-TOK-5). Points of one series are sorted by `t` and shared between consumers: never mutate them.
 */
export interface SeriesPoint {
  /** Epoch ms. Raw rows: the state's `last_updated`. Statistics rows: the hour's centre (row start + 30 min). */
  t: number;
  v: number | null;
  /** Statistics rows of a `measurement` sensor only: the hour's minimum (GD5 envelope, D-25 scrub). */
  min?: number;
  /** Statistics rows of a `measurement` sensor only: the hour's maximum (GD5 envelope, D-25 scrub). */
  max?: number;
  /** Raw rows only: the state string as HA sent it (D-24: a later timeline needs no data change). */
  s?: string;
}

/** Where the points of a key come from: the raw `history/stream`, or hourly `recorder/statistics_during_period`. */
export type SeriesSource = 'raw' | 'statistics';

/**
 * `loading`: nothing received yet (the box is reserved, nothing drawn, P4-CHO-4 A). `ready`: `points` is the window
 * (possibly empty). `error`: history is not available (for example `unknown_command` before the `history`
 * integration has loaded); drawn as the empty block (GD6) and retried by the hub.
 */
export type SeriesStatus = 'loading' | 'ready' | 'error';

/** The window bounds of `hours_to_show` (D-8): an integer from 1 to 168, default 24. Device rows always use `device`. */
export const HISTORY_HOURS = { min: 1, max: 168, default: 24, device: 24 } as const;

/** The source a request resolves to and the hours its window really covers. */
export interface SeriesWindow {
  hours: number;
  source: SeriesSource;
}

/** What a consumer asks the hub for. */
export interface SeriesRequest {
  /** The current hass: `connection`, `states` (the "now" point, staleness check), `config.components` (retry). */
  hass: HomeAssistant;
  entityId: string;
  /** `hours_to_show`; rounded and clamped to HISTORY_HOURS by seriesWindow(). */
  hours: number;
  /** The sensor's `state_class`; when omitted the hub reads `hass.states[entityId].attributes.state_class`. */
  stateClass?: string | null;
}

/** The current state of one key, handed to every listener of that key. Immutable: a change makes a new snapshot. */
export interface SeriesSnapshot {
  /** seriesKey() of the request: entity, requested window hours and requested source. */
  key: string;
  entityId: string;
  /**
   * The source of `points`. Differs from the key's source only while a `state_class` sensor's statistics are still
   * empty: then the points are raw, clamped to SPARKLINE.rawMaxHours (D-8), until a refetch returns rows.
   */
  source: SeriesSource;
  /** The hours `from`..`to` covers (after the clamp above). */
  hours: number;
  /** The window in epoch ms; `to` is now at the last update, `from = to - hours`. */
  from: number;
  to: number;
  /** Sorted by `t`; raw rows capped at SPARKLINE.rowCap (newest kept, D-29). Statistics points end with the "now" point. */
  points: readonly SeriesPoint[];
  status: SeriesStatus;
  /** Set when `status` is `error`: the websocket error (`code` for example `unknown_command`). */
  error?: { code: string; message: string };
  /** Grows on every change of this key; memoise on it. */
  revision: number;
}

/**
 * The window a request resolves to (D-8, GD5): `hours` rounded and clamped to 1..168; up to SPARKLINE.rawMaxHours the raw
 * stream; above it hourly statistics when the sensor has a `state_class`, else raw with the hours clamped to 48.
 */
export function seriesWindow(hours: number, stateClass?: string | null): SeriesWindow {
  const h = Math.min(HISTORY_HOURS.max, Math.max(HISTORY_HOURS.min, Math.round(Number.isFinite(hours) ? hours : HISTORY_HOURS.default)));
  if (h <= SPARKLINE.rawMaxHours) return { hours: h, source: 'raw' };
  return stateClass ? { hours: h, source: 'statistics' } : { hours: SPARKLINE.rawMaxHours, source: 'raw' };
}

/** The hub key of one entity, window and source: `entityId|hours|source`. */
export const seriesKey = (entityId: string, hours: number, source: SeriesSource): string => `${entityId}|${hours}|${source}`;

/**
 * One state in a `history/stream` message with `minimal_response` and `no_attributes` (research-history 1.2): `s` the
 * state, `lu` last_updated and `lc` last_changed in epoch **seconds** (fractional); `lc` is omitted when equal to `lu`.
 */
export interface CompressedState {
  s: string;
  lu: number;
  lc?: number;
  a?: Record<string, unknown>;
}

/**
 * One `history/stream` event. The first historical event carries the window; an event with `states: {}` ends the
 * historical part (loading done); later events carry live states. `start_time` and `end_time` in epoch seconds.
 */
export interface HistoryStreamMessage {
  states: Record<string, CompressedState[]>;
  start_time?: number;
  end_time?: number;
}
