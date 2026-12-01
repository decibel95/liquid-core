// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fetchStatisticsSeries, statisticsRequest, statisticsToPoints, statisticsTypes, type StatisticsRow } from '../../src/history/statistics';
import { FakeConnection, UNKNOWN_COMMAND } from '../helpers/fake-connection';

// Hourly long-term statistics (plan 2.1.2, research-history 3). Statistics come back in the state unit, so no `units`
// is sent (liquid-home-0.5-facts.md (f)).
const H = 3_600_000;
const START = Date.UTC(2026, 11, 1, 0);

describe('statisticsTypes', () => {
  it('mean, min and max for measurement; state for total and total_increasing', () => {
    expect(statisticsTypes('measurement')).toEqual(['mean', 'min', 'max']);
    expect(statisticsTypes('total')).toEqual(['state']);
    expect(statisticsTypes('total_increasing')).toEqual(['state']);
  });
});

describe('statisticsRequest', () => {
  it('hourly rows of one statistic from an ISO start, without units', () => {
    const req = statisticsRequest('sensor.t', START, 'measurement');
    expect(req).toEqual({
      type: 'recorder/statistics_during_period',
      statistic_ids: ['sensor.t'],
      start_time: '2026-12-01T00:00:00.000Z',
      period: 'hour',
      types: ['mean', 'min', 'max'],
    });
    expect('units' in req).toBe(false);
  });
});

describe('statisticsToPoints', () => {
  const row = (h: number, extra: Partial<StatisticsRow>): StatisticsRow => ({ start: START + h * H, end: START + (h + 1) * H, ...extra });

  it('measurement: the hour centre, the mean, and the hour min and max (GD5, D-25)', () => {
    expect(statisticsToPoints([row(0, { mean: 15, min: 14, max: 16.5 }), row(1, { mean: 16, min: 15.5, max: 17 })], 'measurement')).toEqual([
      { t: START + H / 2, v: 15, min: 14, max: 16.5 },
      { t: START + 1.5 * H, v: 16, min: 15.5, max: 17 },
    ]);
  });

  it('total and total_increasing: the state', () => {
    expect(statisticsToPoints([row(0, { state: 111.5 }), row(1, { state: 112 })], 'total_increasing')).toEqual([
      { t: START + H / 2, v: 111.5 },
      { t: START + 1.5 * H, v: 112 },
    ]);
  });

  it('a missing value is a gap', () => {
    expect(statisticsToPoints([row(0, { mean: null, min: null, max: null }), row(1, {})], 'measurement')).toEqual([
      { t: START + H / 2, v: null },
      { t: START + 1.5 * H, v: null },
    ]);
    expect(statisticsToPoints([row(0, { state: null })], 'total')).toEqual([{ t: START + H / 2, v: null }]);
  });

  it('appends the now point last', () => {
    const now = { t: START + 3 * H, v: 17 };
    const points = statisticsToPoints([row(0, { mean: 15, min: 14, max: 16 })], 'measurement', now);
    expect(points.at(-1)).toBe(now);
    expect(points.length).toBe(2);
    expect(statisticsToPoints([], 'total', now)).toEqual([now]);
  });
});

describe('fetchStatisticsSeries', () => {
  it('sends the request and converts the rows of the entity', async () => {
    const c = new FakeConnection({ respond: () => ({ 'sensor.t': [{ start: START, end: START + H, mean: 15, min: 14, max: 16 }] }) });
    const now = { t: START + 2 * H, v: 15.5 };
    await expect(fetchStatisticsSeries(c, 'sensor.t', START, 'measurement', now)).resolves.toEqual([{ t: START + H / 2, v: 15, min: 14, max: 16 }, now]);
    expect(c.commands[0].msg).toEqual(statisticsRequest('sensor.t', START, 'measurement'));
  });

  it('resolves [] when HA has no rows yet, even with a now point (D-8 fallback)', async () => {
    const c = new FakeConnection({ respond: () => ({}) });
    await expect(fetchStatisticsSeries(c, 'sensor.t', START, 'total', { t: START, v: 1 })).resolves.toEqual([]);
    c.respond = () => ({ 'sensor.t': [] });
    await expect(fetchStatisticsSeries(c, 'sensor.t', START, 'total')).resolves.toEqual([]);
  });

  it('rejects with HA error', async () => {
    const c = new FakeConnection({
      respond: () => {
        throw UNKNOWN_COMMAND;
      },
    });
    await expect(fetchStatisticsSeries(c, 'sensor.t', START, 'total')).rejects.toEqual(UNKNOWN_COMMAND);
  });
});
