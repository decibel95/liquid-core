// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HistoryHub } from '../../src/history/hub';
import { historyStreamRequest } from '../../src/history/stream';
import type { SeriesSnapshot } from '../../src/history/types';
import { SPARKLINE } from '../../src/tokens';
import type { HaConnectionLike, HomeAssistant } from '../../src/types';
import { FakeConnection, UNKNOWN_COMMAND, streamEvent, type FakeConnectionMode, type FakeSubscription } from '../helpers/fake-connection';
import { HOUR, MIN, T0, flush, frame, makeHass, sensor, useClock } from './hass';

// Reconnects (plan 2.1.2, liquid-home-0.5-facts.md 4(c)), against js-websocket 9.4.0 (HA 2025.1) and 9.8.0 (HA 2026.11):
// on `disconnected` every stored unsubscribe and pending subscribe is dropped, never called or used; nothing subscribes
// while disconnected; on `ready` every live key is rebuilt once with a fresh start_time; the last snapshot stays until
// the rebuilt stream's first historical event (GD6).
const A = 'sensor.a';
const B = 'sensor.b';

function recorder() {
  const seen: SeriesSnapshot[] = [];
  const fn = (s: SeriesSnapshot) => void seen.push(s);
  return Object.assign(fn, { seen, last: () => seen.at(-1) });
}

const history = (sub: FakeSubscription, id: string, rows: ReadonlyArray<readonly [string, number]>) => sub.push({ ...streamEvent(id, rows), start_time: 0, end_time: 0 });

describe.each(['9.4', '9.8'] as FakeConnectionMode[])('reconnect, js-websocket %s', (mode) => {
  let conn: FakeConnection;
  let hass: HomeAssistant;
  let hub: HistoryHub;
  const streams = (id?: string) => conn.ofType('history/stream').filter((s) => !id || (s.msg.entity_ids as string[])[0] === id);
  /** No unsubscribe was ever called on a socket other than its own. */
  const noStaleUnsubscribe = () => expect(conn.unsubscribeCalls.filter((c) => c.socket !== c.calledOn)).toEqual([]);

  beforeEach(() => {
    useClock();
    conn = new FakeConnection({ mode });
    hass = makeHass(conn, [sensor(A, '15', {}, T0 - HOUR), sensor(B, '40', {}, T0 - HOUR)]);
    hub = HistoryHub.for(conn);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Two raw keys with data and a statistics key. */
  async function threeKeys() {
    conn.respond = (m) => (m.type === 'recorder/statistics_during_period' ? { [A]: [{ start: T0 - 2 * HOUR, end: T0 - HOUR, mean: 15, min: 14, max: 16 }] } : undefined);
    const a = recorder();
    const b = recorder();
    const s = recorder();
    const releases = [
      hub.acquire({ hass, entityId: A, hours: 24 }, a),
      hub.acquire({ hass, entityId: B, hours: 1 }, b),
      hub.acquire({ hass, entityId: A, hours: 168, stateClass: 'measurement' }, s),
    ];
    await flush();
    history(streams(A)[0], A, [['15', T0 - HOUR]]);
    history(streams(B)[0], B, [['40', T0 - HOUR]]);
    await frame();
    return { a, b, s, releases };
  }

  it('disconnected then ready rebuilds every live key once, with a fresh start_time and resubscribe false', async () => {
    await threeKeys();
    vi.advanceTimersByTime(10 * MIN);
    const now = Date.now();
    conn.disconnect();
    conn.reconnect();
    await flush();
    expect(streams(A).length).toBe(2);
    expect(streams(B).length).toBe(2);
    expect(streams(A)[1]).toMatchObject({ socket: 2, whileDisconnected: false, options: { resubscribe: false } });
    expect(streams(A)[1].msg).toEqual(historyStreamRequest(A, now - 24 * HOUR));
    expect(streams(B)[1].msg).toEqual(historyStreamRequest(B, now - HOUR));
    const stats = conn.commands.filter((c) => c.msg.type === 'recorder/statistics_during_period');
    expect(stats.map((c) => [c.socket, c.msg.start_time])).toEqual([
      [1, new Date(T0 - 168 * HOUR).toISOString()],
      [2, new Date(now - 168 * HOUR).toISOString()],
    ]);
    expect(conn.unsubscribeCalls).toEqual([]);
    expect(conn.live().length).toBe(2);
  });

  it('the rebuilt stream drops the old data: its first historical event replaces the points', async () => {
    const { a } = await threeKeys();
    streams(A)[0].push(streamEvent(A, [['16', T0 - 30 * MIN]]));
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([15, 16]);
    conn.disconnect();
    conn.reconnect();
    await flush();
    history(streams(A)[1], A, [['20', T0 - 5 * MIN]]);
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([20]);
  });

  it('the last snapshot stays until the rebuilt stream first historical event (no empty frame, GD6)', async () => {
    const { a } = await threeKeys();
    const shown = a.last()!;
    const from = a.seen.length;
    conn.disconnect();
    vi.advanceTimersByTime(3 * 60_000);
    await frame();
    conn.reconnect();
    await frame();
    vi.advanceTimersByTime(60_000);
    await frame();
    for (const s of a.seen.slice(from)) {
      expect(s.status).toBe('ready');
      expect(s.points).toBe(shown.points);
    }
    expect(hub.peek(A, 24)!.points).toBe(shown.points);
    history(streams(A)[1], A, [['21', T0]]);
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([21]);
  });

  it('never subscribes while disconnected; the key subscribes on ready', async () => {
    await threeKeys();
    conn.disconnect();
    const c = recorder();
    hub.acquire({ hass, entityId: 'sensor.c', hours: 6 }, c);
    await flush();
    expect(streams('sensor.c')).toEqual([]);
    expect(conn.subscriptions.filter((s) => s.whileDisconnected)).toEqual([]);
    conn.reconnect();
    await flush();
    expect(streams('sensor.c').map((s) => [s.socket, s.whileDisconnected])).toEqual([[2, false]]);
  });

  it('a release after the reconnect calls only the new unsubscribe', async () => {
    const { releases } = await threeKeys();
    conn.disconnect();
    conn.reconnect();
    await flush();
    releases.forEach((r) => r());
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    await flush();
    const newIds = [streams(A)[1].id, streams(B)[1].id].sort();
    expect(conn.unsubscribeCalls.map((c) => c.id).sort()).toEqual(newIds);
    expect(conn.unsubscribeCalls.every((c) => c.socket === 2 && c.calledOn === 2)).toBe(true);
    noStaleUnsubscribe();
    // Only the expiry timer of the warm snapshots (SPARKLINE.warmMs) is left, then nothing.
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(SPARKLINE.warmMs);
    expect(vi.getTimerCount()).toBe(0);
    expect([conn.listenerCount('ready'), conn.listenerCount('disconnected')]).toEqual([0, 0]);
  });

  it('a subscribe pending at the disconnect neither blocks the rebuild nor is used when it resolves late', async () => {
    conn.autoResolve = false;
    const a = recorder();
    const release = hub.acquire({ hass, entityId: A, hours: 24 }, a);
    const old = streams(A)[0];
    conn.disconnect();
    conn.reconnect();
    expect(streams(A).length).toBe(2);
    const fresh = streams(A)[1];
    fresh.resolve();
    await flush();
    history(fresh, A, [['15', T0 - HOUR]]);
    await frame();
    expect(a.last()).toMatchObject({ status: 'ready' });
    // 9.4 never settles it, 9.8 rejected it at the close; model a late success anyway where it is still pending.
    old.resolve();
    old.push(streamEvent(A, [['99', T0]]));
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([15]);
    expect(a.seen.every((s) => s.status !== 'error')).toBe(true);
    release();
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    await flush();
    expect(conn.unsubscribeCalls).toEqual([{ id: fresh.id, socket: 2, calledOn: 2 }]);
    noStaleUnsubscribe();
  });

  it('events of the old subscription after the disconnect are ignored', async () => {
    const { a } = await threeKeys();
    const old = streams(A)[0];
    conn.disconnect();
    old.push(streamEvent(A, [['77', T0]]));
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([15]);
  });

  it('a statistics fetch pending at the disconnect is dropped and refetched on ready, without an error frame', async () => {
    conn.respond = undefined;
    const s = recorder();
    hub.acquire({ hass, entityId: A, hours: 168, stateClass: 'measurement' }, s);
    expect(conn.commands.length).toBe(1);
    conn.disconnect();
    await frame();
    expect(s.seen).toEqual([]);
    conn.reconnect();
    expect(conn.commands.length).toBe(2);
    conn.commands[1].resolve({ [A]: [{ start: T0 - 2 * HOUR, end: T0 - HOUR, mean: 15, min: 14, max: 16 }] });
    await frame();
    expect(s.last()).toMatchObject({ status: 'ready', source: 'statistics' });
  });

  it('unknown_command after an HA restart keeps the line, and the retry replaces it when history loads', async () => {
    const { a } = await threeKeys();
    const shown = a.last()!;
    conn.autoResolve = false;
    conn.disconnect();
    hub.updateHass(makeHass(conn, hass.states ? Object.values(hass.states) : [], ['recorder']));
    conn.reconnect();
    streams(A)[1].reject(UNKNOWN_COMMAND);
    await frame();
    expect(a.last()!.points).toBe(shown.points);
    expect(a.seen.every((s) => s.status === 'ready')).toBe(true);
    hub.updateHass(makeHass(conn, Object.values(hass.states), ['recorder', 'history']));
    const retry = streams(A)[2];
    expect(retry).toMatchObject({ socket: 2, options: { resubscribe: false } });
    retry.resolve();
    await flush();
    history(retry, A, [['18', T0]]);
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([18]);
  });

  /**
   * Records every stream subscribe of A (ms after `since`) and settles it on a microtask: resolved when `ok(t)`, else
   * rejected with unknown_command (HA restarting, `history` not loaded yet). Other subscribes stay pending.
   */
  function scriptA(since: number, ok: (t: number) => boolean): number[] {
    conn.autoResolve = false;
    const times: number[] = [];
    const subscribe = conn.subscribeMessage.bind(conn);
    vi.spyOn(conn, 'subscribeMessage').mockImplementation(((cb, msg, options) => {
      const result = subscribe(cb, msg, options);
      const sub = conn.subscriptions.at(-1)!;
      if ((msg.entity_ids as string[] | undefined)?.[0] === A) {
        const t = Date.now() - since;
        times.push(t);
        queueMicrotask(() => (ok(t) ? sub.resolve() : sub.reject(UNKNOWN_COMMAND)));
      }
      return result;
    }) as FakeConnection['subscribeMessage']);
    return times;
  }

  it('unknown_command after a restart, history loaded 3 s later: a fast retry delivers long before the 60 s tick, the line stays', async () => {
    const { a } = await threeKeys();
    const shown = a.last()!;
    const from = a.seen.length;
    conn.disconnect();
    const r = Date.now();
    // No updateHass: the components never showed `history` missing, so no "gained" change comes (the live finding).
    const times = scriptA(r, (t) => t >= 3000);
    conn.reconnect();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(times).toEqual([0, 2000, 6000]);
    const live = streams(A)[3];
    expect(live).toMatchObject({ socket: 2, state: 'subscribed', options: { resubscribe: false } });
    for (const s of a.seen.slice(from)) {
      expect(s.status).toBe('ready');
      expect(s.points).toBe(shown.points);
    }
    history(live, A, [['18', T0]]);
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([18]);
    noStaleUnsubscribe();
  });

  it('unknown_command that lasts: fast retries at 2, 4, 8 and 16 s, then one per 60 s tick, never two pending', async () => {
    await threeKeys();
    conn.disconnect();
    const r = Date.now();
    const d = r - T0; // the tick runs on T0 + k minutes
    const times = scriptA(r, () => false);
    conn.reconnect();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(times).toEqual([0, 2000, 6000, 14000, 30000, ...[1, 2, 3, 4, 5].map((k) => k * 60_000 - d)]);
    expect(streams(A).filter((s) => s.state === 'pending')).toEqual([]);
  });

  it('a ready drops the pending fast retry and starts the delays again at 2 s', async () => {
    await threeKeys();
    conn.disconnect();
    const r = Date.now();
    const times = scriptA(r, () => false);
    conn.reconnect();
    await vi.advanceTimersByTimeAsync(1_000);
    // A ready without a disconnected seen (an unseen outage): its rebuild is the retry.
    conn.reconnect();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(times).toEqual([0, 1000, 3000]);
  });

  it('a disconnect drops the pending fast retry: nothing subscribes while disconnected', async () => {
    await threeKeys();
    conn.disconnect();
    const r = Date.now();
    const times = scriptA(r, () => false);
    conn.reconnect();
    await vi.advanceTimersByTimeAsync(1_000);
    conn.disconnect();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(times).toEqual([0]);
    expect(conn.subscriptions.filter((s) => s.whileDisconnected)).toEqual([]);
  });

  it('a key in its grace still retries; after the grace no timer is left and nothing subscribes', async () => {
    const { releases } = await threeKeys();
    conn.disconnect();
    const r = Date.now();
    const times = scriptA(r, () => false);
    conn.reconnect();
    await flush();
    releases.forEach((release) => release());
    await vi.advanceTimersByTimeAsync(SPARKLINE.graceMs);
    expect(times).toEqual([0, 2000]);
    // Only the expiry timer of the warm snapshots (SPARKLINE.warmMs) is left, then nothing.
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(SPARKLINE.warmMs);
    expect(vi.getTimerCount()).toBe(0);
    expect([conn.listenerCount('ready'), conn.listenerCount('disconnected')]).toEqual([0, 0]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(times).toEqual([0, 2000]);
    noStaleUnsubscribe();
  });

  it('a key in its grace at the disconnect is rebuilt, and still closes after the grace with the new unsubscribe', async () => {
    const release = hub.acquire({ hass, entityId: A, hours: 24 }, recorder());
    await flush();
    release();
    vi.advanceTimersByTime(1000);
    conn.disconnect();
    conn.reconnect();
    await flush();
    expect(streams(A).length).toBe(2);
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    await flush();
    expect(conn.unsubscribeCalls).toEqual([{ id: streams(A)[1].id, socket: 2, calledOn: 2 }]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a hub first used during an outage does not subscribe until ready (the connected getter)', async () => {
    conn.disconnect();
    const a = recorder();
    hub.acquire({ hass, entityId: A, hours: 24 }, a);
    expect(streams(A)).toEqual([]);
    conn.reconnect();
    await flush();
    expect(streams(A).map((s) => [s.socket, s.state])).toEqual([[2, 'subscribed']]);
  });

  it('without a connected getter, a subscribe made during an unseen outage is superseded on ready: one live subscription', async () => {
    const bare: HaConnectionLike = {
      subscribeMessage: (cb, msg, options) => conn.subscribeMessage(cb, msg, options),
      sendMessagePromise: (msg) => conn.sendMessagePromise(msg),
      addEventListener: (e, l) => conn.addEventListener(e, l),
      removeEventListener: (e, l) => conn.removeEventListener(e, l),
    };
    const bareHub = HistoryHub.for(bare);
    conn.disconnect();
    const a = recorder();
    bareHub.acquire({ hass: makeHass(bare, Object.values(hass.states)), entityId: A, hours: 24 }, a);
    expect(streams(A)[0].whileDisconnected).toBe(true);
    conn.reconnect();
    await flush();
    const live = conn.live().filter((s) => (s.msg.entity_ids as string[])[0] === A);
    expect(live.length).toBe(1);
    expect(live[0].id).toBe(2);
    history(live[0], A, [['15', T0 - HOUR]]);
    await frame();
    expect(a.last()).toMatchObject({ status: 'ready' });
    noStaleUnsubscribe();
  });

  it('a hub whose keys closed during an outage subscribes again once the connection is back', async () => {
    hub.acquire({ hass, entityId: A, hours: 24 }, recorder())();
    await flush();
    conn.disconnect();
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    expect(conn.listenerCount('ready')).toBe(0);
    conn.reconnect();
    hub.acquire({ hass, entityId: A, hours: 24 }, recorder());
    await flush();
    expect(streams(A).map((s) => [s.socket, s.state])).toEqual([
      [1, 'subscribed'],
      [2, 'subscribed'],
    ]);
    noStaleUnsubscribe();
  });

  it('the queue overflow rebuild after a reconnect unsubscribes only on the new socket', async () => {
    const { a } = await threeKeys();
    conn.disconnect();
    conn.reconnect();
    await flush();
    history(streams(A)[1], A, [['15', T0 - HOUR]]);
    await frame();
    hub.updateHass(makeHass(conn, [sensor(A, '19', {}, T0 - 30 * MIN), sensor(B, '40', {}, T0 - HOUR)]));
    vi.advanceTimersByTime(60_000);
    await frame();
    expect(streams(A).length).toBe(3);
    expect(conn.unsubscribeCalls).toEqual([{ id: streams(A)[1].id, socket: 2, calledOn: 2 }]);
    expect(a.last()!.points.map((p) => p.v)).toEqual([15]);
    noStaleUnsubscribe();
  });

  it('a key in retry whose reconnect rebuild is still pending is not subscribed again by the tick', async () => {
    const { a } = await threeKeys();
    conn.autoResolve = false;
    hub.updateHass(makeHass(conn, [sensor(A, '19', {}, T0 - 30 * MIN), sensor(B, '40', {}, T0 - HOUR)]));
    vi.advanceTimersByTime(60_000);
    expect(streams(A).length).toBe(2);
    streams(A)[1].reject({ code: 'home_assistant_error', message: 'boom' });
    await flush();
    conn.disconnect();
    conn.reconnect();
    expect(streams(A).length).toBe(3);
    vi.advanceTimersByTime(3 * 60_000);
    expect(streams(A).length).toBe(3);
    streams(A)[2].resolve();
    await flush();
    history(streams(A)[2], A, [['19', T0 - 30 * MIN]]);
    await frame();
    expect(a.last()!.points.map((p) => p.v)).toEqual([19]);
    expect(a.seen.every((s) => s.status === 'ready')).toBe(true);
  });

  describe('warm snapshot after the grace (GD6, GD15)', () => {
    /** Every snapshot a recorder was given is a line: ready with points. */
    const neverEmpty = (...rs: ReturnType<typeof recorder>[]) => {
      for (const r of rs) for (const s of r.seen) expect([s.status, s.points.length > 0]).toEqual(['ready', true]);
    };

    it('an acquire within SPARKLINE.warmMs gets the old line synchronously; the new stream and fetch replace it', async () => {
      const { a, s, releases } = await threeKeys();
      const line = a.last()!;
      const stats = s.last()!;
      releases.forEach((r) => r());
      vi.advanceTimersByTime(SPARKLINE.graceMs + 10_000);
      expect(hub.peek(A, 24)).toBeUndefined();
      expect(conn.live()).toEqual([]);
      const a2 = recorder();
      const s2 = recorder();
      hub.acquire({ hass, entityId: A, hours: 24 }, a2);
      hub.acquire({ hass, entityId: A, hours: 168, stateClass: 'measurement' }, s2);
      expect(a2.seen.length).toBe(1);
      expect(a2.seen[0]).toMatchObject({ key: line.key, status: 'ready', from: line.from, to: line.to });
      expect(a2.seen[0].points).toBe(line.points);
      expect(a2.seen[0].revision).toBeGreaterThan(line.revision);
      expect(hub.peek(A, 24)).toBe(a2.seen[0]);
      expect(s2.seen.length).toBe(1);
      expect(s2.seen[0]).toMatchObject({ source: 'statistics', status: 'ready', from: stats.from, to: stats.to });
      expect(s2.seen[0].points).toBe(stats.points);
      await frame();
      // The source opened as usual: a new stream with a fresh start_time and a new statistics fetch.
      expect(streams(A).length).toBe(2);
      expect(streams(A)[1].msg).toEqual(historyStreamRequest(A, Date.now() - 24 * HOUR - 16));
      expect(conn.commands.filter((c) => c.msg.type === 'recorder/statistics_during_period').length).toBe(2);
      expect(s2.seen.length).toBe(2);
      expect(s2.last()!.to).toBeGreaterThan(stats.to);
      expect(a2.seen.length).toBe(1);
      history(streams(A)[1], A, [['22', T0]]);
      await frame();
      expect(a2.last()!.points.map((p) => p.v)).toEqual([22]);
      neverEmpty(a2, s2);
      noStaleUnsubscribe();
    });

    it('after SPARKLINE.warmMs the snapshot is gone: no timer or listener is left and an acquire is a first load', async () => {
      const { releases } = await threeKeys();
      releases.forEach((r) => r());
      vi.advanceTimersByTime(SPARKLINE.graceMs);
      expect(vi.getTimerCount()).toBe(1);
      expect([conn.listenerCount('ready'), conn.listenerCount('disconnected')]).toEqual([0, 0]);
      vi.advanceTimersByTime(SPARKLINE.warmMs - 1);
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(1);
      expect(vi.getTimerCount()).toBe(0);
      const a2 = recorder();
      hub.acquire({ hass, entityId: A, hours: 24 }, a2);
      expect(a2.seen).toEqual([]);
      expect(hub.peek(A, 24)).toMatchObject({ status: 'loading', points: [] });
    });

    it('a warm snapshot is used once; a key that closed without a line leaves none', async () => {
      const { releases } = await threeKeys();
      releases.forEach((r) => r());
      vi.advanceTimersByTime(SPARKLINE.graceMs);
      const a2 = recorder();
      hub.acquire({ hass, entityId: A, hours: 24 }, a2)();
      expect(a2.seen.length).toBe(1);
      // Closed again before its stream delivered: its snapshot is still the warm line, kept again for a later acquire.
      vi.advanceTimersByTime(SPARKLINE.graceMs);
      const a3 = recorder();
      hub.acquire({ hass, entityId: A, hours: 24 }, a3);
      expect(a3.seen.map((s) => s.points)).toEqual([a2.seen[0].points]);
      // A key that never had data.
      hub.acquire({ hass, entityId: 'sensor.c', hours: 6 }, recorder())();
      vi.advanceTimersByTime(SPARKLINE.graceMs);
      const c = recorder();
      hub.acquire({ hass, entityId: 'sensor.c', hours: 6 }, c);
      expect(c.seen).toEqual([]);
    });

    it('the HA restart sequence (disconnect, ready, release all, re-acquire 8 s later) never delivers an empty snapshot', async () => {
      const { a, b, s, releases } = await threeKeys();
      conn.disconnect();
      conn.reconnect();
      await frame();
      // The last line each key showed (the statistics refetch on ready already delivered).
      const had = [a, b, s].map((r) => r.last()!.points);
      releases.forEach((r) => r());
      await vi.advanceTimersByTimeAsync(8_000);
      const again = [recorder(), recorder(), recorder()];
      hub.acquire({ hass, entityId: A, hours: 24 }, again[0]);
      hub.acquire({ hass, entityId: B, hours: 1 }, again[1]);
      hub.acquire({ hass, entityId: A, hours: 168, stateClass: 'measurement' }, again[2]);
      again.forEach((r, i) => expect(r.seen.map((x) => x.points)).toEqual([had[i]]));
      await frame();
      vi.advanceTimersByTime(60_000);
      await frame();
      history(streams(A).at(-1)!, A, [['21', T0]]);
      history(streams(B).at(-1)!, B, [['41', T0]]);
      await frame();
      expect(again[0].last()!.points.map((p) => p.v)).toEqual([21]);
      expect(again[1].last()!.points.map((p) => p.v)).toEqual([41]);
      neverEmpty(a, b, s, ...again);
      noStaleUnsubscribe();
    });
  });
});
