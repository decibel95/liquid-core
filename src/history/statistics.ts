import type { HaConnectionLike } from '../types';
import type { SeriesPoint } from './types';

const HALF_HOUR = 1_800_000;

/**
 * Hourly long-term statistics for windows above SPARKLINE.rawMaxHours (plan 2.1.2, research-history 3). Statistics come
 * back in the entity's current state unit, so no `units` is sent (liquid-home-0.5-facts.md (f)).
 */

export type StatisticsType = 'mean' | 'min' | 'max' | 'state' | 'sum';

/** One row of `recorder/statistics_during_period`; `start` and `end` in epoch ms. */
export interface StatisticsRow {
  start: number;
  end: number;
  mean?: number | null;
  min?: number | null;
  max?: number | null;
  state?: number | null;
  sum?: number | null;
}

/** The command's result: rows per statistic id (absent or empty when the sensor has no statistics yet). */
export type StatisticsResponse = Record<string, StatisticsRow[]>;

/** The command for one entity. */
export interface StatisticsRequest {
  [key: string]: unknown;
  type: 'recorder/statistics_during_period';
  statistic_ids: [string];
  /** ISO 8601 of `now - hours`. */
  start_time: string;
  period: 'hour';
  types: StatisticsType[];
}

/**
 * `['mean', 'min', 'max']` for `measurement`; `['state']` for `total` and `total_increasing` (research-history 3.2).
 * `measurement_angle` (newer HA) is treated as `measurement`: HA keeps only its mean (research-history 3.2), so it draws as a
 * mean line.
 */
export function statisticsTypes(stateClass: string): StatisticsType[] {
  return isMeasurement(stateClass) ? ['mean', 'min', 'max'] : ['state'];
}

/** The command for `entityId` from `startTime` (epoch ms). */
export function statisticsRequest(entityId: string, startTime: number, stateClass: string): StatisticsRequest {
  return {
    type: 'recorder/statistics_during_period',
    statistic_ids: [entityId],
    start_time: new Date(startTime).toISOString(),
    period: 'hour',
    types: statisticsTypes(stateClass),
  };
}

/**
 * Rows to points: `t` the hour's centre (`start + 30 min`); `measurement`: `v` the mean with `min` and `max`;
 * `total` and `total_increasing`: `v` the state. A missing value is a gap (`v: null`). `now`, when given, is appended
 * as the last point (the current `hass.states` value, research-history 3.4).
 */
export function statisticsToPoints(rows: readonly StatisticsRow[], stateClass: string, now?: SeriesPoint): SeriesPoint[] {
  const measurement = isMeasurement(stateClass);
  const points: SeriesPoint[] = rows.map((row) => {
    const t = row.start + HALF_HOUR;
    if (!measurement) return { t, v: num(row.state) };
    const v = num(row.mean);
    const min = num(row.min);
    const max = num(row.max);
    return v !== null && min !== null && max !== null ? { t, v, min, max } : { t, v };
  });
  const last = points[points.length - 1];
  if (now && (!last || now.t > last.t)) points.push(now);
  return points;
}

/**
 * Fetch and convert one window. Resolves to `[]` when HA has no rows yet (the hub then falls back to raw, D-8);
 * rejects with HA's `{ code, message }`.
 */
export function fetchStatisticsSeries(connection: HaConnectionLike, entityId: string, startTime: number, stateClass: string, now?: SeriesPoint): Promise<SeriesPoint[]> {
  return connection
    .sendMessagePromise<StatisticsResponse>(statisticsRequest(entityId, startTime, stateClass))
    .then((res) => {
      const rows = res?.[entityId];
      return rows?.length ? statisticsToPoints(rows, stateClass, now) : [];
    });
}

const isMeasurement = (stateClass: string): boolean => stateClass === 'measurement' || stateClass === 'measurement_angle';

const num = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
