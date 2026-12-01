// @vitest-environment happy-dom
import { LitElement, html } from 'lit';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SparklineController } from '../../src/history/controller';
import { HistoryHub } from '../../src/history/hub';
import { SPARKLINE } from '../../src/tokens';
import type { HomeAssistant } from '../../src/types';
import { FakeConnection, UNKNOWN_COMMAND, streamEvent, type FakeSubscription } from '../helpers/fake-connection';
import { HOUR, MIN, T0, flush, frame, makeHass, sensor, useClock } from './hass';

// SparklineController (plan 2.1.2, GD6, GD14): acquire and release with the host, the old line kept across a key switch,
// memoised points, and the off-screen skip with one shared IntersectionObserver per document.
const ID = 'sensor.t';

// The contract has no injection hook for the observer: the global is stubbed. The shared observer is created once per
// document, so this one instance serves the whole file.
let io: FakeIO | undefined;
let observers = 0;
class FakeIO {
  targets = new Set<Element>();
  constructor(
    readonly cb: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit,
  ) {
    observers++;
    io = this;
  }
  observe(el: Element) {
    this.targets.add(el);
  }
  unobserve(el: Element) {
    this.targets.delete(el);
  }
  disconnect() {}
}
const intersect = (el: Element, on: boolean) => io!.cb([{ target: el, isIntersecting: on } as unknown as IntersectionObserverEntry], io as unknown as IntersectionObserver);

beforeAll(() => {
  vi.stubGlobal('IntersectionObserver', FakeIO);
});

// The test defines its own tag: core never does.
class TestSpark extends LitElement {
  hass: HomeAssistant | undefined;
  entity: string | undefined = ID;
  hours = 24;
  stateClass: string | null | undefined;
  renders = 0;
  spark = new SparklineController(this, { hass: () => this.hass, entityId: () => this.entity, hours: () => this.hours, stateClass: () => this.stateClass });
  protected override render() {
    this.renders++;
    return html`${this.spark.value?.status ?? 'none'}`;
  }
}
customElements.define('test-spark', TestSpark);

let conn: FakeConnection;
const hosts: TestSpark[] = [];

async function mount(props: Partial<TestSpark> = {}): Promise<TestSpark> {
  const el = Object.assign(document.createElement('test-spark') as TestSpark, { hass: makeHass(conn, [sensor(ID, '15.6')]) }, props);
  document.body.append(el);
  hosts.push(el);
  await el.updateComplete;
  return el;
}
/** Change host fields and run one update. */
async function change(el: TestSpark, props: Partial<TestSpark>) {
  Object.assign(el, props);
  el.requestUpdate();
  await el.updateComplete;
}
const streams = () => conn.ofType('history/stream');
const history = (sub: FakeSubscription, rows: ReadonlyArray<readonly [string, number]>) => sub.push({ ...streamEvent(ID, rows), start_time: 0, end_time: 0 });

beforeEach(() => {
  useClock();
  conn = new FakeConnection();
});

afterEach(() => {
  hosts.splice(0).forEach((h) => h.remove());
  vi.useRealTimers();
});

describe('SparklineController', () => {
  it('acquires on connect; data updates the host; value is undefined before data', async () => {
    const el = await mount();
    expect(streams().length).toBe(1);
    expect(el.spark.value).toBeUndefined();
    expect(el.spark.points(300)).toEqual([]);
    await flush();
    const renders = el.renders;
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    await el.updateComplete;
    expect(el.spark.value).toMatchObject({ key: `${ID}|24|raw`, status: 'ready' });
    expect(el.renders).toBe(renders + 1);
  });

  it('releases on disconnect: the key closes after the grace; no timer and no listener remain', async () => {
    const el = await mount();
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    el.remove();
    expect(el.spark.value).toBeUndefined();
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    expect(conn.unsubscribeCalls).toEqual([{ id: 1, socket: 1, calledOn: 1 }]);
    // Only the expiry timer of the warm snapshots (SPARKLINE.warmMs) is left, then nothing.
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(SPARKLINE.warmMs);
    expect(vi.getTimerCount()).toBe(0);
    expect([conn.listenerCount('ready'), conn.listenerCount('disconnected')]).toEqual([0, 0]);
  });

  it('a reconnected host gets the key from the grace at once', async () => {
    const el = await mount();
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    el.remove();
    document.body.append(el);
    await el.updateComplete;
    expect(el.spark.value?.status).toBe('ready');
    expect(streams().length).toBe(1);
  });

  it('a host connected again after the grace draws the warm line at once; the new stream replaces it (GD6)', async () => {
    const el = await mount();
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    const points = el.spark.value!.points;
    el.remove();
    vi.advanceTimersByTime(SPARKLINE.graceMs + 3000);
    document.body.append(el);
    expect(el.spark.value?.status).toBe('ready');
    expect(el.spark.value!.points).toBe(points);
    await el.updateComplete;
    expect(streams().length).toBe(2);
    await flush();
    history(streams()[1], [['16', T0]]);
    await frame();
    expect(el.spark.value!.points.map((p) => p.v)).toEqual([16]);
  });

  it('a hass without connection, or no entity, yields no data and does not throw', async () => {
    const el = await mount({ hass: makeHass(undefined, [sensor(ID, '1')]) });
    expect([el.spark.value, el.spark.points(300)]).toEqual([undefined, []]);
    await change(el, { hass: makeHass(conn), entity: undefined });
    expect(el.spark.value).toBeUndefined();
    expect(conn.subscriptions).toEqual([]);
  });

  it('a window switch keeps the old points until the new key delivers, then lets the old key go', async () => {
    const el = await mount();
    await flush();
    history(streams()[0], [['15', T0 - 2 * HOUR], ['16', T0 - HOUR]]);
    await frame();
    const old = el.spark.value!;
    await change(el, { hours: 1 });
    expect(streams().length).toBe(2);
    expect(el.spark.value).toBe(old);
    vi.advanceTimersByTime(SPARKLINE.graceMs * 2);
    expect(conn.unsubscribeCalls).toEqual([]);
    history(streams()[1], [['16', T0 - HOUR]]);
    await frame();
    expect(el.spark.value).toMatchObject({ key: `${ID}|1|raw`, status: 'ready' });
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    expect(conn.unsubscribeCalls.map((c) => c.id)).toEqual([1]);
  });

  it('a raw-to-statistics switch (24 h to 168 h) keeps the old line until the statistics deliver (GD6)', async () => {
    const el = await mount({ stateClass: 'measurement' });
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    const old = el.spark.value!;
    await change(el, { hours: 168 });
    expect(conn.commands.length).toBe(1);
    await frame();
    expect(el.spark.value).toBe(old);
    conn.commands[0].resolve({ [ID]: [{ start: T0 - 3 * HOUR, end: T0 - 2 * HOUR, mean: 15, min: 14, max: 16 }] });
    await frame();
    expect(el.spark.value).toMatchObject({ key: `${ID}|168|statistics`, source: 'statistics' });
  });

  it('a switch while the new key is still loading lets that key go and keeps the line on screen', async () => {
    const el = await mount();
    await flush();
    history(streams()[0], [['15', T0 - HOUR]]);
    await frame();
    const old = el.spark.value!;
    await change(el, { hours: 6 });
    await change(el, { hours: 12 });
    expect(el.spark.value).toBe(old);
    vi.advanceTimersByTime(SPARKLINE.graceMs);
    await flush();
    // The 6 h key never drew and was released; the 24 h line is still held.
    expect(conn.unsubscribeCalls.map((c) => c.id)).toEqual([2]);
    expect(HistoryHub.for(conn).peek(ID, 24)).toBeDefined();
  });

  it('points(width) is memoised on revision, buckets and mode', async () => {
    const el = await mount({ hours: 1 });
    await flush();
    const rows = Array.from({ length: 200 }, (_, i) => [String(15 + (i % 9) / 10), T0 - HOUR + i * 15_000] as const);
    history(streams()[0], rows);
    await frame();
    const a = el.spark.points(300);
    expect(a.length).toBeLessThan(200);
    expect(el.spark.points(300)).toBe(a);
    expect(el.spark.points(301)).toBe(a); // round(301 / 4) = 75 buckets, as 300
    const b = el.spark.points(400);
    expect(b).not.toBe(a);
    streams()[0].push(streamEvent(ID, [['20', T0]]));
    await frame();
    expect(el.spark.points(400)).not.toBe(b);
  });

  it('the mode follows the data: statistics with min and max draw the envelope, total statistics the mean', async () => {
    const rows = [0, 1, 2].map((i) => ({ start: T0 - (4 - i) * HOUR, end: T0 - (3 - i) * HOUR, mean: 15 + i, min: 14 + i, max: 16 + i, state: 100 + i }));
    conn.respond = (m) => ({ [(m.statistic_ids as string[])[0]]: rows });
    const el = await mount({ hours: 168, stateClass: 'measurement' });
    await frame();
    // Three hourly pairs ordered by direction (rising: min first), plus the now point.
    expect(el.spark.points(300).map((p) => p.v)).toEqual([14, 16, 15, 17, 16, 18, 15.6]);
    const meter = 'sensor.meter';
    const total = await mount({ entity: meter, hours: 168, hass: makeHass(conn, [sensor(meter, '103', { state_class: 'total_increasing' })]) });
    await frame();
    expect(total.spark.points(300).map((p) => p.v)).toEqual([100, 101, 102, 103]);
  });

  it('hostUpdate passes hass to the hub: the history retry runs when components gain history', async () => {
    conn.autoResolve = false;
    const el = await mount({ hass: makeHass(conn, [sensor(ID, '15')], ['recorder']) });
    streams()[0].reject(UNKNOWN_COMMAND);
    await frame();
    expect(el.spark.value?.status).toBe('error');
    await change(el, { hass: makeHass(conn, [sensor(ID, '15')], ['recorder', 'history']) });
    expect(streams().length).toBe(2);
  });

  describe('off-screen skip (GD14)', () => {
    it('one shared observer per document with a 120 px root margin', async () => {
      const a = await mount();
      const b = await mount();
      expect(observers).toBe(1);
      expect(io!.options).toEqual({ rootMargin: `${SPARKLINE.offscreenMargin}px` });
      expect(SPARKLINE.offscreenMargin).toBe(120);
      expect([io!.targets.has(a), io!.targets.has(b)]).toEqual([true, true]);
      a.remove();
      expect(io!.targets.has(a)).toBe(false);
    });

    it('off screen: data keeps arriving without host updates; entering the viewport updates once', async () => {
      const el = await mount();
      await flush();
      history(streams()[0], [['15', T0 - HOUR]]);
      await frame();
      await el.updateComplete;
      intersect(el, false);
      expect(el.spark.onScreen).toBe(false);
      const renders = el.renders;
      streams()[0].push(streamEvent(ID, [['16', T0 + MIN]]));
      await frame();
      streams()[0].push(streamEvent(ID, [['17', T0 + 2 * MIN]]));
      await frame();
      await el.updateComplete;
      expect(el.renders).toBe(renders);
      expect(el.spark.value!.points.map((p) => p.v)).toEqual([15, 16, 17]);
      intersect(el, true);
      await el.updateComplete;
      expect(el.renders).toBe(renders + 1);
    });

    it('off screen the hub tick stops; a statistics key does not refetch until the host is back on screen', async () => {
      conn.respond = () => ({ [ID]: [{ start: T0 - 3 * HOUR, end: T0 - 2 * HOUR, mean: 15, min: 14, max: 16 }] });
      const el = await mount({ hours: 168, stateClass: 'measurement' });
      await frame();
      intersect(el, false);
      vi.advanceTimersByTime(2 * SPARKLINE.statsRefetchMs);
      await flush();
      expect(conn.commands.length).toBe(1);
      intersect(el, true);
      expect(conn.commands.length).toBe(2);
    });

    it('an off-screen host switching to an open statistics key neither refetches it nor starts the tick', async () => {
      conn.respond = () => ({ [ID]: [{ start: T0 - 3 * HOUR, end: T0 - 2 * HOUR, mean: 15, min: 14, max: 16 }] });
      const first = await mount({ hours: 168, stateClass: 'measurement' });
      await frame();
      intersect(first, false);
      const second = await mount({ hours: 24, stateClass: 'measurement' });
      await frame();
      intersect(second, false);
      vi.advanceTimersByTime(2 * SPARKLINE.statsRefetchMs);
      await flush();
      expect(conn.commands.length).toBe(1);
      await change(second, { hours: 168 });
      expect(conn.commands.length).toBe(1);
      // No tick runs: a frame-free minute later still nothing was fetched or slid.
      const renders = second.renders;
      vi.advanceTimersByTime(60_000);
      await flush();
      expect(conn.commands.length).toBe(1);
      expect(second.renders).toBe(renders);
      intersect(second, true);
      expect(conn.commands.length).toBe(2);
    });

    it('without IntersectionObserver the host counts as on screen', async () => {
      vi.stubGlobal('IntersectionObserver', undefined);
      try {
        const el = await mount();
        await flush();
        const renders = el.renders;
        history(streams()[0], [['15', T0 - HOUR]]);
        await frame();
        await el.updateComplete;
        expect([el.spark.onScreen, el.renders]).toEqual([true, renders + 1]);
      } finally {
        vi.stubGlobal('IntersectionObserver', FakeIO);
      }
    });
  });
});
