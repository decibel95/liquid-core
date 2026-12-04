// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HistoryHub } from '../../src/history/hub';
import { statisticsRequest } from '../../src/history/statistics';
import { historyStreamRequest } from '../../src/history/stream';
import type { SeriesSnapshot } from '../../src/history/types';
import { SPARKLINE } from '../../src/tokens';
import type { HomeAssistant } from '../../src/types';
import { FakeConnection, STREAM_LOADED, UNKNOWN_COMMAND, streamEvent, type FakeSubscription } from '../helpers/fake-connection';
import { HOUR, MIN, T0, flush, frame, makeHass, sensor, useClock } from './hass';

// HistoryHub (plan 2.1.2, GD15): sharing, grace, notify per frame, error and retry, statistics, window slide, the
// queue overflow rebuild, and that nothing is left once every key closed. Reconnects: reconnect.test.ts.
const ID = 'sensor.t';

/** A listener that records every snapshot it is given. */
function recorder() {
  const seen: SeriesSnapshot[] = [];
  const fn = (s: SeriesSnapshot) => void seen.push(s);
  return Object.assign(fn, { seen, last: () => seen.at(-1) });
}

/** A fake `document` (node has none): visibilityState and the visibilitychange listener count. */
function fakeDocument() {
  const target = new EventTarget();
  let listeners = 0;
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (t: string, l: EventListener) => {
      listeners++;
      target.addEventListener(t, l);
    },
    removeEventListener: (t: string, l: EventListener) => {
      listeners--;
      target.removeEventListener(t, l);
    },
    listeners: () => listeners,
    set(state: DocumentVisibilityState) {
      doc.visibilityState = state;
      target.dispatchEvent(new Event('visibilitychange'));
    },
  };
  vi.stubGlobal('document', doc);
  return doc;
}

let conn: FakeConnection;
let hass: HomeAssistant;
let hub: HistoryHub;

beforeEach(() => {
  useClock();
  conn = new FakeConnection();
  hass = makeHass(conn, [sensor(ID, '15.6')]);
  hub = HistoryHub.for(conn);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const streams = () => conn.ofType('history/stream');
/** Answer the stream's historical part with `[state, ms]` rows. */
const history = (sub: FakeSubscription, rows: ReadonlyArray<readonly [string, number]>) => sub.push({ ...streamEvent(ID, rows), start_time: 0, end_time: 0 });

describe('sharing (GD15)', () => {
  it('HistoryHub.for gives one hub per connection', () => {
    expect(HistoryHub.for(conn)).toBe(hub);
    expect(HistoryHub.for(new FakeConnection())).not.toBe(hub);
  });

  it('one history/stream for N acquires of a key, with resubscribe false and a start_time of now - hours', async () => {
    for (let i = 0; i < 3; i++) hub.acquire({ hass, entityId: ID, hours: 24 }, recorder());
    await flush();
    expect(streams().length).toBe(1);
    expect(streams()[0].msg).toEqual(historyStreamRequest(ID, T0 - 24 * HOUR));
    expect(streams()[0].options).toEqual({ resubscribe: false });
  });

  it('every consumer of the key gets the data; a later acquire gets the cached snapshot synchronously', async () => {
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 24 }, a);
    expect(a.seen).toEqual([]);
    expect(hub.peek(ID, 24)?.status).toBe('loading');
    await flush();
    history(streams()[0], [['15.0', T0 - 2 * HOUR], ['15.6', T0 - HOUR]]);
    await frame();
    expect(a.last()).toMatchObject({ key: `${ID}|24|raw`, entityId: ID, source: 'raw', hours: 24, status: 'ready', from: T0 - 24 * HOUR, to: T0 });
    expect(a.last()!.points.map((p) => p.v)).toEqual([15, 15.6]);
    const b = recorder();
    hub.acquire({ hass, entityId: ID, hours: 24 }, b);
    expect(b.seen).toEqual([a.last()]);
  });

  it('a window or source is its own key; 168 h without a state class shares the 48 h raw key', async () => {
    hub.acquire({ hass, entityId: ID, hours: 24 }, recorder());
    hub.acquire({ hass, entityId: ID, hours: 1 }, recorder());
    hub.acquire({ hass, entityId: ID, hours: 48 }, recorder());
    hub.acquire({ hass, entityId: ID, hours: 168 }, recorder());
    await flush();
    expect(streams().map((s) => s.msg.start_time)).toEqual([T0 - 24 * HOUR, T0 - HOUR, T0 - 48 * HOUR].map((t) => new Date(t).toISOString()));
    expect(hub.peek(ID, 168)?.key).toBe(`${ID}|48|raw`);
  });

  it('notifies at most once per animation frame, with the latest snapshot', async () => {
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 1 }, a);
    await flush();
    const sub = streams()[0];
    history(sub, [['1', T0 - 30 * MIN]]);
    sub.push(streamEvent(ID, [['2', T0 - 20 * MIN]]));
    sub.push(streamEvent(ID, [['3', T0 - 10 * MIN]]));
    expect(a.seen.length).toBe(0);
    await frame();
    expect(a.seen.length).toBe(1);
    expect(a.last()!.points.map((p) => p.v)).toEqual([1, 2, 3]);
    expect(new Set(a.seen.map((s) => s.revision)).size).toBe(a.seen.length);
  });

  it('unavailable is a gap with the raw string kept (D-24)', async () => {
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 1 }, a);
    await flush();
    history(streams()[0], [['15.6', T0 - 30 * MIN], ['unavailable', T0 - 10 * MIN]]);
    await frame();
    expect(a.last()!.points.map((p) => [p.v, p.s])).toEqual([
      [15.6, '15.6'],
      [null, 'unavailable'],
    ]);
  });

  it('a history without any state is ready and empty', async () => {
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 1 }, a);
    await flush();
    streams()[0].push(STREAM_LOADED);
    await frame();
    expect(a.last()).toMatchObject({ status: 'ready', points: [] });
  });
});

describe('grace (GD15)', () => {
  it('a release then an acquire within 5 s reuses the key; after 5 s it unsubscribes and drops its data', async () => {
    const release = hub.acquire({ hass, entityId: ID, hours: 24 }, recorder());
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    release();
    vi.advanceTimersByTime(SPARKLINE.graceMs - 1);
    const b = recorder();
    const releaseB = hub.acquire({ hass, entityId: ID, hours: 24 }, b);
    expect(streams().length).toBe(1);
    expect(b.seen[0].points.map((p) => p.v)).toEqual([15]);
    releaseB();
    vi.advanceTimersByTime(SPARKLINE.graceMs - 1);
    expect(conn.unsubscribeCalls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(conn.unsubscribeCalls).toEqual([{ id: 1, socket: 1, calledOn: 1 }]);
    expect(hub.peek(ID, 24)).toBeUndefined();
    hub.acquire({ hass, entityId: ID, hours: 24 }, recorder());
    await flush();
    expect(streams().length).toBe(2);
  });

  it('keeps collecting live points during the grace', async () => {
    const release = hub.acquire({ hass, entityId: ID, hours: 24 }, recorder());
    await flush();
    const sub = streams()[0];
    history(sub, [['15', T0 - HOUR]]);
    await frame();
    release();
    vi.advanceTimersByTime(2000);
    sub.push(streamEvent(ID, [['16', T0 + 2000]]));
    await frame();
    const b = recorder();
    hub.acquire({ hass, entityId: ID, hours: 24 }, b);
    expect(b.seen[0].points.map((p) => p.v)).toEqual([15, 16]);
  });

  it('release is idempotent', async () => {
    const releaseA = hub.acquire({ hass, entityId: ID, hours: 24 }, recorder());
    hub.acquire({ hass, entityId: ID, hours: 24 }, recorder());
    await flush();
    releaseA();
    releaseA();
    vi.advanceTimersByTime(SPARKLINE.graceMs * 2);
    expect(hub.peek(ID, 24)).toBeDefined();
    expect(conn.unsubscribeCalls).toEqual([]);
  });

  it('a subscribe acknowledged after its key closed is unsubscribed at once (same socket)', async () => {
    conn.autoResolve = false;
    hub.acquire({ hass, entityId: ID, hours: 24 }, recorder())();
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    streams()[0].resolve();
    await flush();
    expect(conn.unsubscribeCalls).toEqual([{ id: 1, socket: 1, calledOn: 1 }]);
  });

  it('no timer and no listener remains once every key closed', async () => {
    const doc = fakeDocument();
    conn.respond = () => ({ [ID]: [{ start: T0 - 2 * HOUR, end: T0 - HOUR, mean: 15, min: 14, max: 16 }] });
    const releases = [
      hub.acquire({ hass, entityId: ID, hours: 24 }, recorder()),
      hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, recorder()),
    ];
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    streams()[0].push(streamEvent(ID, [['16', T0]]));
    expect([conn.listenerCount('ready'), conn.listenerCount('disconnected'), doc.listeners()]).toEqual([1, 1, 1]);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    releases.forEach((r) => r());
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    // Only the expiry timer of the warm snapshots (SPARKLINE.warmMs) is left, then nothing.
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(SPARKLINE.warmMs);
    expect(vi.getTimerCount()).toBe(0);
    expect([conn.listenerCount('ready'), conn.listenerCount('disconnected'), doc.listeners()]).toEqual([0, 0, 0]);
    expect(conn.live()).toEqual([]);
  });
});

describe('history not loaded (unknown_command)', () => {
  it('the key goes to error and retries when hass.config.components gains history', async () => {
    const noHistory = makeHass(conn, [sensor(ID, '15.6')], ['recorder']);
    conn.autoResolve = false;
    const a = recorder();
    hub.acquire({ hass: noHistory, entityId: ID, hours: 24 }, a);
    streams()[0].reject(UNKNOWN_COMMAND);
    await frame();
    expect(a.last()).toMatchObject({ status: 'error', error: UNKNOWN_COMMAND, points: [] });
    hub.updateHass(makeHass(conn, [sensor(ID, '15.7')], ['recorder', 'zone']));
    expect(streams().length).toBe(1);
    hub.updateHass(makeHass(conn, [sensor(ID, '15.7')], ['recorder', 'history']));
    expect(streams().length).toBe(2);
    expect(streams()[1].options).toEqual({ resubscribe: false });
    streams()[1].resolve();
    await flush();
    history(streams()[1], [['15.7', T0 - HOUR]]);
    await frame();
    expect(a.last()).toMatchObject({ status: 'ready' });
    expect(a.last()!.error).toBeUndefined();
  });

  it('a retry kept without a components change retries once per tick, never twice while pending; the line stays (GD6)', async () => {
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 24 }, a);
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    const shown = a.last()!;
    conn.autoResolve = false;
    // The queue overflow rebuild meets unknown_command; components keep `history`, so no false-to-true change comes.
    hub.updateHass(makeHass(conn, [sensor(ID, '17', {}, T0 - HOUR + 3 * MIN)]));
    vi.advanceTimersByTime(60_000);
    streams()[1].reject(UNKNOWN_COMMAND);
    await frame();
    expect(a.last()!.points).toBe(shown.points);
    // The 2 s fast retry subscribes once; while it is pending no tick subscribes again. Its failure brings the 4 s one.
    vi.advanceTimersByTime(60_000);
    expect(streams().length).toBe(3);
    vi.advanceTimersByTime(60_000);
    expect(streams().length).toBe(3);
    streams()[2].reject(UNKNOWN_COMMAND);
    await flush();
    vi.advanceTimersByTime(60_000);
    expect(streams().length).toBe(4);
    expect(streams()[3].options).toEqual({ resubscribe: false });
    await frame();
    expect(a.seen.every((s) => s.status === 'ready')).toBe(true);
    expect(a.last()!.points.map((p) => p.v)).toEqual([15]);
    streams()[3].resolve();
    await flush();
    history(streams()[3], [['15', T0 - HOUR], ['17', T0 - HOUR + 3 * MIN]]);
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([15, 17]);
    // Settled: the tick no longer resubscribes.
    vi.advanceTimersByTime(60_000);
    expect(streams().length).toBe(4);
  });

  it('no tick retry while components lack history: the retry waits for history to appear', async () => {
    const noHistory = makeHass(conn, [sensor(ID, '15.6')], ['recorder']);
    conn.autoResolve = false;
    const a = recorder();
    hub.acquire({ hass: noHistory, entityId: ID, hours: 24 }, a);
    streams()[0].reject(UNKNOWN_COMMAND);
    await frame();
    vi.advanceTimersByTime(3 * 60_000);
    expect(streams().length).toBe(1);
    hub.updateHass(makeHass(conn, [sensor(ID, '15.6')], ['recorder', 'history']));
    expect(streams().length).toBe(2);
  });

  it('another error is an error state without a retry', async () => {
    const noHistory = makeHass(conn, [], ['recorder']);
    conn.autoResolve = false;
    const a = recorder();
    hub.acquire({ hass: noHistory, entityId: ID, hours: 24 }, a);
    streams()[0].reject({ code: 'invalid_start_time', message: 'x' });
    await frame();
    expect(a.last()).toMatchObject({ status: 'error', error: { code: 'invalid_start_time' } });
    hub.updateHass(makeHass(conn, [], ['recorder', 'history']));
    expect(streams().length).toBe(1);
  });
});

describe('statistics (hours above 48 with a state class)', () => {
  const rows = (n: number, end = T0 - HOUR) =>
    Array.from({ length: n }, (_, i) => {
      const start = end - (n - i) * HOUR;
      return { start, end: start + HOUR, mean: 15 + i, min: 14 + i, max: 16 + i };
    });

  it('fetches hourly mean, min and max for measurement and appends the current state as now', async () => {
    conn.respond = () => ({ [ID]: rows(3) });
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    expect(conn.commands[0].msg).toEqual(statisticsRequest(ID, T0 - 168 * HOUR, 'measurement'));
    await frame();
    expect(a.last()).toMatchObject({ key: `${ID}|168|statistics`, source: 'statistics', hours: 168, status: 'ready' });
    expect(a.last()!.points.map((p) => [p.t, p.v, p.min, p.max])).toEqual([
      [T0 - 3.5 * HOUR, 15, 14, 16],
      [T0 - 2.5 * HOUR, 16, 15, 17],
      [T0 - 1.5 * HOUR, 17, 16, 18],
      [T0, 15.6, undefined, undefined],
    ]);
    expect(streams()).toEqual([]);
  });

  it('total_increasing asks for state; the state class comes from hass when not given', async () => {
    const h = makeHass(conn, [sensor(ID, '112', { state_class: 'total_increasing' })]);
    conn.respond = () => ({ [ID]: [{ start: T0 - 2 * HOUR, end: T0 - HOUR, state: 111 }] });
    const a = recorder();
    hub.acquire({ hass: h, entityId: ID, hours: 72 }, a);
    expect(conn.commands[0].msg.types).toEqual(['state']);
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([111, 112]);
    expect(hub.peek(ID, 72)?.key).toBe(`${ID}|72|statistics`);
  });

  it('the now point follows the state', async () => {
    conn.respond = () => ({ [ID]: rows(2) });
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await frame();
    vi.advanceTimersByTime(5000);
    const at = Date.now();
    hub.updateHass(makeHass(conn, [sensor(ID, '18.2')]));
    await frame();
    expect(a.last()!.points.at(-1)).toEqual({ t: at, v: 18.2 });
    const revision = a.last()!.revision;
    hub.updateHass({ ...hass, states: { ...hass.states } } as HomeAssistant);
    hub.updateHass(makeHass(conn, [sensor(ID, '18.2')]));
    await frame();
    expect(a.last()!.revision).toBeGreaterThan(revision);
  });

  it('a state change between ticks moves the window with the now point, so it never sits past to', async () => {
    conn.respond = () => ({ [ID]: rows(2) });
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await frame();
    vi.advanceTimersByTime(45_000);
    const at = Date.now();
    hub.updateHass(makeHass(conn, [sensor(ID, '18.2')]));
    await frame();
    expect(a.last()).toMatchObject({ from: at - 168 * HOUR, to: at });
    expect(a.last()!.points.at(-1)!.t).toBeLessThanOrEqual(a.last()!.to);
  });

  it('refetches every 60 minutes, only while acquired, on screen and the page is visible', async () => {
    const doc = fakeDocument();
    conn.respond = () => ({ [ID]: rows(3) });
    const a = recorder();
    const release = hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await frame();
    expect(conn.commands.length).toBe(1);
    vi.advanceTimersByTime(SPARKLINE.statsRefetchMs);
    await flush();
    expect(conn.commands.length).toBe(2);
    expect(conn.commands[1].msg.start_time).toBe(new Date(T0 + SPARKLINE.statsRefetchMs - 168 * HOUR).toISOString());
    // Off screen: no refetch; back on screen: the overdue one at once.
    hub.setVisible(a, false);
    vi.advanceTimersByTime(2 * SPARKLINE.statsRefetchMs);
    expect(conn.commands.length).toBe(2);
    hub.setVisible(a, true);
    expect(conn.commands.length).toBe(3);
    // Page hidden: no refetch; visible again: the overdue one at once.
    doc.set('hidden');
    vi.advanceTimersByTime(2 * SPARKLINE.statsRefetchMs);
    expect(conn.commands.length).toBe(3);
    doc.set('visible');
    expect(conn.commands.length).toBe(4);
    // Released: no refetch, the key closes after the grace.
    release();
    vi.advanceTimersByTime(2 * SPARKLINE.statsRefetchMs);
    expect(conn.commands.length).toBe(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('empty statistics fall back to raw clamped to 48 h and switch at the next refetch with rows (D-8)', async () => {
    let answer: unknown = {};
    conn.respond = () => answer;
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await flush();
    expect(streams().length).toBe(1);
    expect(streams()[0].msg).toEqual(historyStreamRequest(ID, T0 - 48 * HOUR));
    history(streams()[0], [['15', T0 - 3 * HOUR], ['15.6', T0 - HOUR]]);
    await frame();
    expect(a.last()).toMatchObject({ key: `${ID}|168|statistics`, source: 'raw', hours: 48, status: 'ready', from: T0 - 48 * HOUR });
    // The next refetch still empty: the raw stream stays.
    vi.advanceTimersByTime(SPARKLINE.statsRefetchMs);
    await frame();
    expect([streams().length, conn.unsubscribeCalls.length, a.last()!.source]).toEqual([1, 0, 'raw']);
    // Rows at last: statistics, the raw stream is unsubscribed.
    answer = { [ID]: rows(2) };
    vi.advanceTimersByTime(SPARKLINE.statsRefetchMs);
    await frame();
    expect(a.last()).toMatchObject({ source: 'statistics', hours: 168, status: 'ready' });
    expect(conn.unsubscribeCalls).toEqual([{ id: 1, socket: 1, calledOn: 1 }]);
  });

  it('a statistics key on the raw fallback whose rebuild fails with another error retries on the tick, refetching once (D-8)', async () => {
    conn.respond = () => ({});
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    expect(a.last()).toMatchObject({ source: 'raw', status: 'ready' });
    conn.autoResolve = false;
    hub.updateHass(makeHass(conn, [sensor(ID, '17', {}, T0 - HOUR + 3 * MIN)]));
    vi.advanceTimersByTime(60_000);
    expect(streams().length).toBe(2);
    streams()[1].reject({ code: 'home_assistant_error', message: 'boom' });
    await flush();
    expect(conn.commands.length).toBe(1);
    // The next tick restarts the stream and refetches the statistics, once.
    vi.advanceTimersByTime(60_000);
    await flush();
    expect([streams().length, conn.commands.length]).toEqual([3, 2]);
    vi.advanceTimersByTime(2 * 60_000);
    await flush();
    expect([streams().length, conn.commands.length]).toEqual([3, 2]);
    streams()[2].resolve();
    await flush();
    history(streams()[2], [['15', T0 - HOUR], ['17', T0 - HOUR + 3 * MIN]]);
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([15, 17]);
    expect(a.seen.every((s) => s.status === 'ready')).toBe(true);
  });

  it('an empty refetch that settles after the fallback stream failed keeps the stream retry (D-8)', async () => {
    conn.respond = () => ({});
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    conn.autoResolve = false;
    hub.updateHass(makeHass(conn, [sensor(ID, '17', {}, T0 - HOUR + 3 * MIN)]));
    vi.advanceTimersByTime(60_000);
    streams()[1].reject({ code: 'home_assistant_error', message: 'boom' });
    await flush();
    conn.respond = undefined;
    vi.advanceTimersByTime(60_000);
    expect([streams().length, conn.commands.length]).toEqual([3, 2]);
    streams()[2].reject({ code: 'home_assistant_error', message: 'boom' });
    await flush();
    conn.commands[1].resolve({});
    await flush();
    vi.advanceTimersByTime(60_000);
    expect(streams().length).toBe(4);
  });

  it('a failed refetch of a key whose fallback stream is live does not restart it on the tick (the !stream guard)', async () => {
    let fail = false;
    conn.respond = () => {
      if (fail) throw { code: 'home_assistant_error', message: 'boom' };
      return {};
    };
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    fail = true;
    vi.advanceTimersByTime(SPARKLINE.statsRefetchMs);
    await flush();
    expect([streams().length, conn.commands.length]).toEqual([1, 2]);
    vi.advanceTimersByTime(3 * 60_000);
    await frame();
    expect([streams().length, conn.commands.length, conn.unsubscribeCalls.length]).toEqual([1, 2, 0]);
    expect(a.seen.every((s) => s.status === 'ready' && s.source === 'raw')).toBe(true);
  });

  it('a failed refetch of a fallback key with a live stream never subscribes the stream again (hub.ts:349)', async () => {
    let fail = false;
    conn.respond = () => {
      if (fail) throw { code: 'home_assistant_error', message: 'boom' };
      return {};
    };
    // Components seen before `history` loaded (HA starting): the stream works, the components list is stale.
    const early = makeHass(conn, [sensor(ID, '15')], ['recorder']);
    const a = recorder();
    hub.acquire({ hass: early, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    fail = true;
    vi.advanceTimersByTime(SPARKLINE.statsRefetchMs);
    await flush();
    expect(conn.commands.length).toBe(2);
    // Every retry trigger that is not the stream's own failure: the fast retry delays, ticks, components gaining history.
    vi.advanceTimersByTime(30_000);
    hub.updateHass(makeHass(conn, [sensor(ID, '15')], ['recorder', 'history']));
    vi.advanceTimersByTime(3 * 60_000);
    await frame();
    expect(streams().length).toBe(1);
    expect(conn.unsubscribeCalls).toEqual([]);
    expect(conn.live()).toEqual([streams()[0]]);
    expect(a.seen.every((s) => s.status === 'ready' && s.source === 'raw')).toBe(true);
  });

  it('a failed refetch of a fallback key adds no subscribe to a later queue overflow rebuild (hub.ts:349)', async () => {
    let fail = false;
    conn.respond = () => {
      if (fail) throw { code: 'home_assistant_error', message: 'boom' };
      return {};
    };
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, recorder());
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    fail = true;
    vi.advanceTimersByTime(SPARKLINE.statsRefetchMs);
    await flush();
    // HA dropped the stream: the tick rebuilds it once; its first event is slow, so the next ticks see no stream.
    hub.updateHass(makeHass(conn, [sensor(ID, '17', {}, T0 + 59 * MIN)]));
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(streams().length).toBe(2);
    vi.advanceTimersByTime(3 * 60_000);
    await flush();
    expect(streams().length).toBe(2);
    expect(conn.unsubscribeCalls).toEqual([{ id: 1, socket: 1, calledOn: 1 }]);
    expect(conn.live()).toEqual([streams()[1]]);
  });

  it('a warm statistics key whose fetch fails with any error retries after 2, 4, 8 and 16 s, then on the tick (CH-B3)', async () => {
    let fail = false;
    conn.respond = () => {
      if (fail) throw { code: 'home_assistant_error', message: 'boom' };
      return { [ID]: rows(3) };
    };
    const release = hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, recorder());
    await frame();
    release();
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    // Reopened within SPARKLINE.warmMs: the warm line shows at once; its fetch fails.
    fail = true;
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    const warm = a.last()!;
    expect(warm.status).toBe('ready');
    await flush();
    expect(conn.commands.length).toBe(2);
    const counts: number[] = [];
    for (const step of [2_000, 4_000, 8_000, 16_000]) {
      vi.advanceTimersByTime(step);
      await flush();
      counts.push(conn.commands.length);
    }
    expect(counts).toEqual([3, 4, 5, 6]);
    // The delays are used up: the 60 s tick retries; this time it delivers, and the window moves on.
    fail = false;
    vi.advanceTimersByTime(60_000 - 30_000);
    const at = Date.now();
    await frame();
    expect(conn.commands.length).toBe(7);
    expect(a.last()!.from).toBeGreaterThan(warm.from);
    expect(a.last()).toMatchObject({ status: 'ready', source: 'statistics', from: at - 168 * HOUR, to: at });
    // Recovered: no retry on the next ticks.
    vi.advanceTimersByTime(3 * 60_000);
    await flush();
    expect(conn.commands.length).toBe(7);
  });

  it('statistics retries are gated on recorder, not on history (CH-B6)', async () => {
    conn.respond = () => {
      throw UNKNOWN_COMMAND;
    };
    const a = recorder();
    hub.acquire({ hass: makeHass(conn, [sensor(ID, '15')], ['recorder']), entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await frame();
    expect(a.last()).toMatchObject({ status: 'error', error: UNKNOWN_COMMAND });
    vi.advanceTimersByTime(2_000);
    await flush();
    expect(conn.commands.length).toBe(2);
  });

  it('a statistics retry waits while the components lack recorder, and runs when recorder appears (CH-B6)', async () => {
    conn.respond = () => {
      throw UNKNOWN_COMMAND;
    };
    hub.acquire({ hass: makeHass(conn, [sensor(ID, '15')], ['history']), entityId: ID, hours: 168, stateClass: 'measurement' }, recorder());
    await frame();
    vi.advanceTimersByTime(3 * 60_000);
    await flush();
    expect(conn.commands.length).toBe(1);
    hub.updateHass(makeHass(conn, [sensor(ID, '15')], ['history', 'recorder']));
    expect(conn.commands.length).toBe(2);
  });

  it('a backward clock jump does not block the refetch: due when now is before the last fetch (CH-B1)', async () => {
    conn.respond = () => ({ [ID]: rows(3) });
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, recorder());
    await frame();
    expect(conn.commands.length).toBe(1);
    vi.setSystemTime(Date.now() - HOUR);
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(conn.commands.length).toBe(2);
    // Then the normal 60 min rhythm from the new fetch time.
    vi.advanceTimersByTime(SPARKLINE.statsRefetchMs - 60_000);
    await flush();
    expect(conn.commands.length).toBe(2);
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(conn.commands.length).toBe(3);
  });

  it('a failed refetch keeps the line on screen (GD6)', async () => {
    let fail = false;
    conn.respond = () => {
      if (fail) throw { code: 'home_assistant_error', message: 'boom' };
      return { [ID]: rows(3) };
    };
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await frame();
    const shown = a.last()!.points;
    fail = true;
    vi.advanceTimersByTime(SPARKLINE.statsRefetchMs);
    await frame();
    expect(conn.commands.length).toBe(2);
    expect(a.seen.every((s) => s.status === 'ready')).toBe(true);
    expect(a.last()!.points.slice(0, 3)).toEqual(shown.slice(0, 3));
    expect(a.last()!.error).toBeUndefined();
    // No tick retry for statistics: the next try is the 60 min refetch.
    vi.advanceTimersByTime(3 * 60_000);
    expect(conn.commands.length).toBe(2);
  });

  it('a failed fetch is an error state', async () => {
    conn.respond = () => {
      throw { code: 'home_assistant_error', message: 'boom' };
    };
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 168, stateClass: 'measurement' }, a);
    await frame();
    expect(a.last()).toMatchObject({ status: 'error', error: { code: 'home_assistant_error', message: 'boom' } });
  });
});

describe('the 60 s window tick', () => {
  it('slides the window and expires old points while a consumer is visible', async () => {
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 1 }, a);
    await flush();
    history(streams()[0], [['1', T0 - 50 * MIN], ['2', T0 - 30 * MIN]]);
    await frame();
    vi.advanceTimersByTime(15 * 60_000);
    await frame();
    expect(a.last()).toMatchObject({ from: T0 + 15 * MIN - HOUR, to: T0 + 15 * MIN });
    expect(a.last()!.points.map((p) => [p.t, p.v])).toEqual([
      [T0 + 15 * MIN - HOUR, 1],
      [T0 - 30 * MIN, 2],
    ]);
  });

  it('stops while no consumer is visible, and slides at once when one is visible again', async () => {
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 1 }, a);
    await flush();
    history(streams()[0], [['1', T0 - 30 * MIN]]);
    await frame();
    hub.setVisible(a, false);
    const count = a.seen.length;
    vi.advanceTimersByTime(5 * 60_000);
    await frame();
    expect(a.seen.length).toBe(count);
    hub.setVisible(a, true);
    await frame();
    expect(a.last()!.to).toBe(T0 + 5 * MIN + 32);
  });

  it('rebuilds a raw key whose newest point lags last_changed by more than 2 minutes (queue overflow)', async () => {
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 24 }, a);
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    // The state moved on 1 minute after the last point: within the 2 minutes, no rebuild.
    hub.updateHass(makeHass(conn, [sensor(ID, '16', {}, T0 - HOUR + MIN)]));
    vi.advanceTimersByTime(60_000);
    await frame();
    expect(streams().length).toBe(1);
    // 3 minutes: HA dropped the stream; the key resubscribes with a fresh start_time, the old line stays meanwhile.
    hub.updateHass(makeHass(conn, [sensor(ID, '17', {}, T0 - HOUR + 3 * MIN)]));
    const before = a.last()!;
    vi.advanceTimersByTime(60_000);
    await frame();
    expect(streams().length).toBe(2);
    expect(streams()[1].msg).toEqual(historyStreamRequest(ID, T0 + 2 * MIN - 24 * HOUR));
    expect(conn.unsubscribeCalls).toEqual([{ id: 1, socket: 1, calledOn: 1 }]);
    expect(a.last()!.points).toBe(before.points);
    history(streams()[1], [['15', T0 - HOUR], ['16', T0 - HOUR + MIN], ['17', T0 - HOUR + 3 * MIN]]);
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([15, 16, 17]);
  });

  it('a queue overflow rebuild that fails with another error keeps the line on screen (GD6)', async () => {
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 24 }, a);
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    const shown = a.last()!;
    conn.autoResolve = false;
    hub.updateHass(makeHass(conn, [sensor(ID, '17', {}, T0 - HOUR + 3 * MIN)]));
    vi.advanceTimersByTime(60_000);
    streams()[1].reject({ code: 'home_assistant_error', message: 'boom' });
    await frame();
    expect(a.last()!.points).toBe(shown.points);
    expect(a.seen.every((s) => s.status === 'ready')).toBe(true);
  });

  it('a raw rebuild that fails with another error retries once per tick, never twice while pending, and recovers', async () => {
    const a = recorder();
    hub.acquire({ hass, entityId: ID, hours: 24 }, a);
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    conn.autoResolve = false;
    hub.updateHass(makeHass(conn, [sensor(ID, '17', {}, T0 - HOUR + 3 * MIN)]));
    vi.advanceTimersByTime(60_000);
    expect(streams().length).toBe(2);
    streams()[1].reject({ code: 'home_assistant_error', message: 'boom' });
    await flush();
    // No retry loop faster than the tick: nothing until the next tick.
    vi.advanceTimersByTime(59_000);
    expect(streams().length).toBe(2);
    vi.advanceTimersByTime(1_000);
    expect(streams().length).toBe(3);
    // While that retry is pending the following ticks do not subscribe again.
    vi.advanceTimersByTime(2 * 60_000);
    expect(streams().length).toBe(3);
    streams()[2].reject({ code: 'home_assistant_error', message: 'boom' });
    await flush();
    vi.advanceTimersByTime(60_000);
    expect(streams().length).toBe(4);
    expect(streams()[3].options).toEqual({ resubscribe: false });
    streams()[3].resolve();
    await flush();
    history(streams()[3], [['15', T0 - HOUR], ['17', T0 - HOUR + 3 * MIN]]);
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([15, 17]);
    expect(a.seen.every((s) => s.status === 'ready')).toBe(true);
    // Live points arrive on the recovered stream; the tick no longer resubscribes.
    streams()[3].push(streamEvent(ID, [['18', Date.now()]]));
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([15, 17, 18]);
    vi.advanceTimersByTime(60_000);
    expect(streams().length).toBe(4);
  });

  it('a released key in retry stops retrying once its grace ends: no subscribe after the close, no timer left', async () => {
    const OTHER = 'sensor.other';
    hub.updateHass(makeHass(conn, [sensor(ID, '15'), sensor(OTHER, '40')]));
    const own = () => streams().filter((s) => (s.msg.entity_ids as string[])[0] === ID);
    const a = recorder();
    const release = hub.acquire({ hass, entityId: ID, hours: 24 }, a);
    // Another visible key keeps the tick running through the grace.
    const releaseOther = hub.acquire({ hass, entityId: OTHER, hours: 24 }, recorder());
    await flush();
    history(own()[0], [['15', T0 - HOUR]]);
    streams()
      .find((s) => (s.msg.entity_ids as string[])[0] === OTHER)!
      .push({ ...streamEvent(OTHER, [['40', T0 - HOUR]]), start_time: 0, end_time: 0 });
    await frame();
    conn.autoResolve = false;
    hub.updateHass(makeHass(conn, [sensor(ID, '17', {}, T0 - HOUR + 3 * MIN), sensor(OTHER, '40')]));
    vi.advanceTimersByTime(60_000);
    own()[1].reject({ code: 'home_assistant_error', message: 'boom' });
    await flush();
    // Released 1 s before the tick: the tick retries inside the grace, the close then supersedes that retry.
    vi.advanceTimersByTime(59_000);
    release();
    vi.advanceTimersByTime(1_000);
    expect(own().length).toBe(3);
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    own()[2].resolve();
    await flush();
    expect(conn.unsubscribeCalls.map((c) => c.id)).toEqual([own()[0].id, own()[2].id]);
    vi.advanceTimersByTime(3 * 60_000);
    hub.updateHass(makeHass(conn, [sensor(ID, '18', {}, T0), sensor(OTHER, '40')]));
    await flush();
    expect(own().length).toBe(3);
    releaseOther();
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    await flush();
    // Only the expiry timer of the warm snapshots (SPARKLINE.warmMs) is left, then nothing.
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(SPARKLINE.warmMs);
    expect(vi.getTimerCount()).toBe(0);
    expect([conn.listenerCount('ready'), conn.listenerCount('disconnected')]).toEqual([0, 0]);
  });
});
