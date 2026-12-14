import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WriteQueue, debounceWrites, throttleWrites, type WriteCall, type WriteSchedule } from '../src/write-queue';
import type { HassEntity } from '../src/types';
import { fakeClock } from './fixtures/writes';

// What a write queue promises its caller, written from the doc comments and the callers' needs. The queue is generic,
// so these tests use a plain patch of two numbers and a build that makes one call per key.

interface Patch {
  a?: number;
  b?: number;
}

const ENTITY: HassEntity = { entity_id: 'light.test', state: 'on', attributes: {} };

/** A send the test settles by hand, so "in flight" can be held open. */
function controlledSend() {
  const sent: string[][] = [];
  const open: (() => void)[] = [];
  const send = (calls: Omit<WriteCall, 'sets'>[]) => {
    sent.push(calls.map((c) => c.service));
    return new Promise<void>((resolve) => open.push(resolve));
  };
  return { sent, send, settle: () => open.shift()?.() };
}

function makeQueue(
  schedule: WriteSchedule | (() => WriteSchedule),
  extra: Partial<ConstructorParameters<typeof WriteQueue<Patch>>[0]> = {},
) {
  const link = controlledSend();
  const q = new WriteQueue<Patch>({
    send: link.send,
    build: (change, entity) =>
      Object.entries(change).map(([key, value]) => ({ service: `set_${key}`, data: { entity_id: entity.entity_id, [key]: value } })),
    schedule,
    getEntity: () => ENTITY,
    ...extra,
  });
  return { q, ...link };
}

afterEach(() => vi.restoreAllMocks());

describe('write schedules', () => {
  it('debounceWrites names the debounce policy and keeps its delay', () => {
    expect(debounceWrites(250)).toEqual({ policy: 'debounce', ms: 250 });
  });

  it('throttleWrites names the throttle policy and keeps its window', () => {
    expect(throttleWrites(250)).toEqual({ policy: 'throttle', ms: 250 });
  });
});

describe('WriteQueue defaults', () => {
  beforeEach(() => fakeClock());
  afterEach(() => vi.useRealTimers());

  it('builds against an empty baseline when the caller keeps no in-flight values', async () => {
    const baselines: unknown[] = [];
    const { q } = makeQueue(debounceWrites(100), {
      build: (_c, _e, baseline) => {
        baselines.push(baseline);
        return [];
      },
    });
    q.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(100);
    expect(baselines).toEqual([{}]);
  });

  it('lets a stuck throttled send go after a numeric sendTimeoutMs, with one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { q, sent } = makeQueue(throttleWrites(50), { sendTimeoutMs: 2000 });
    q.set({ a: 1 });
    expect(sent).toHaveLength(1);
    q.set({ a: 2 });
    await vi.advanceTimersByTimeAsync(1999);
    expect(sent).toHaveLength(1);
    expect(q.isBusy).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('did not resolve in time');
  });

  it('waits ten seconds for a throttled send when no timeout is given', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { q, sent } = makeQueue(throttleWrites(50));
    q.set({ a: 1 });
    q.set({ a: 2 });
    await vi.advanceTimersByTimeAsync(9999);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toHaveLength(2);
  });
});

describe('WriteQueue discrete actions (sendNow)', () => {
  beforeEach(() => fakeClock());
  afterEach(() => vi.useRealTimers());

  it('sends at once under debounce, without waiting for the delay', () => {
    const { q, sent } = makeQueue(debounceWrites(5000));
    q.sendNow({ a: 1 });
    expect(sent).toEqual([['set_a']]);
  });

  it('counts as one more interaction for the UI progress line', () => {
    const { q } = makeQueue(debounceWrites(5000));
    const before = q.generation;
    q.sendNow({ a: 1 });
    expect(q.generation).toBe(before + 1);
  });

  it('tells the UI about the change before the send has answered', () => {
    const onChange = vi.fn();
    const { q } = makeQueue(debounceWrites(5000), { onChange });
    q.sendNow({ a: 1 });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('sends at once after a switch to debounce, although a throttled send is still unanswered', () => {
    let schedule: WriteSchedule = throttleWrites(10_000);
    const { q, sent } = makeQueue(() => schedule);
    q.set({ a: 1 });
    schedule = debounceWrites(5000);
    q.sendNow({ b: 2 });
    expect(sent).toEqual([['set_a'], ['set_b']]);
  });

  it('waits for the send in flight under throttle, then goes out the moment it resolves', async () => {
    const { q, sent, settle } = makeQueue(throttleWrites(10_000));
    q.set({ a: 1 });
    q.sendNow({ b: 2 });
    expect(sent).toEqual([['set_a']]);
    settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([['set_a'], ['set_b']]);
  });
});

describe('WriteQueue holds (a drag)', () => {
  beforeEach(() => fakeClock());
  afterEach(() => vi.useRealTimers());

  it('sends nothing under debounce while held, even after the delay', async () => {
    const { q, sent } = makeQueue(debounceWrites(100));
    q.set({ a: 1 });
    q.hold();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([]);
    expect(q.isHeld).toBe(true);
  });

  it('keeps sending per window under throttle while held', async () => {
    const { q, sent, settle } = makeQueue(throttleWrites(100));
    q.hold();
    q.set({ a: 1 });
    settle();
    await vi.advanceTimersByTimeAsync(0);
    q.set({ a: 2 });
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toEqual([['set_a'], ['set_a']]);
  });

  it('still sends a window-timed change after a hold starts under throttle', async () => {
    const { q, sent, settle } = makeQueue(throttleWrites(100));
    q.set({ a: 1 });
    settle();
    await vi.advanceTimersByTimeAsync(0);
    q.set({ a: 2 });
    q.hold();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toEqual([['set_a'], ['set_a']]);
  });

  it('does not send a change that waits for release, not even after the window, and sends it on release', async () => {
    const { q, sent, settle } = makeQueue(throttleWrites(300), { sendOnRelease: (c) => c.a === 0 });
    q.hold();
    q.set({ b: 1 });
    settle();
    await vi.advanceTimersByTimeAsync(0);
    q.set({ a: 0 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([['set_b']]);
    q.release();
    expect(sent).toEqual([['set_b'], ['set_a']]);
  });

  it('sends the first change at once under throttle while held, when no release rule is given', () => {
    const { q, sent } = makeQueue(throttleWrites(100));
    q.hold();
    q.set({ a: 1 });
    expect(sent).toEqual([['set_a']]);
  });

  it('release with nothing pending changes nothing and tells nobody', async () => {
    const onChange = vi.fn();
    const { q, sent } = makeQueue(throttleWrites(100), { onChange });
    q.hold();
    q.release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
    expect(q.isHeld).toBe(false);
  });

  it('releasing a debounced queue with nothing pending tells nobody, even after the delay', async () => {
    const onChange = vi.fn();
    const { q } = makeQueue(debounceWrites(100), { onChange });
    q.hold();
    q.release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('WriteQueue sendPending', () => {
  beforeEach(() => fakeClock());
  afterEach(() => vi.useRealTimers());

  it('with nothing pending does nothing and tells nobody', async () => {
    const onChange = vi.fn();
    const { q, sent } = makeQueue(throttleWrites(100), { onChange });
    q.sendPending();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('sends a pending change at once under debounce, ahead of its delay', () => {
    const { q, sent } = makeQueue(debounceWrites(5000));
    q.set({ a: 1 });
    q.sendPending();
    expect(sent).toEqual([['set_a']]);
  });

  it('after a switch from debounce to throttle sends the pending change as the window allows', () => {
    let schedule: WriteSchedule = debounceWrites(5000);
    const { q, sent } = makeQueue(() => schedule);
    q.set({ a: 1 });
    schedule = throttleWrites(100);
    q.sendPending();
    expect(sent).toEqual([['set_a']]);
  });
});

describe('WriteQueue under throttle', () => {
  beforeEach(() => fakeClock());
  afterEach(() => vi.useRealTimers());

  it('lets a throttled change out at once after a switch from debounce, although a debounced send is still unanswered', async () => {
    let schedule: WriteSchedule = debounceWrites(100);
    const { q, sent } = makeQueue(() => schedule);
    q.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(100);
    schedule = throttleWrites(50);
    await vi.advanceTimersByTimeAsync(200);
    q.set({ b: 2 });
    expect(sent).toEqual([['set_a'], ['set_b']]);
  });

  it('sends a change made while a throttled send is unanswered only once, after a switch to debounce', async () => {
    let schedule: WriteSchedule = throttleWrites(100);
    const { q, sent } = makeQueue(() => schedule);
    q.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(10);
    q.set({ a: 2 });
    schedule = debounceWrites(1000);
    await vi.advanceTimersByTimeAsync(200);
    expect(sent).toEqual([['set_a']]);
  });

  it('keeps a window timer that is already armed when the window changes at run time', async () => {
    let schedule: WriteSchedule = throttleWrites(1000);
    const { q, sent, settle } = makeQueue(() => schedule);
    q.set({ a: 1 });
    settle();
    await vi.advanceTimersByTimeAsync(10);
    q.set({ a: 2 });
    schedule = throttleWrites(100);
    await vi.advanceTimersByTimeAsync(10);
    q.set({ b: 1 });
    await vi.advanceTimersByTimeAsync(200);
    expect(sent).toEqual([['set_a']]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([['set_a'], ['set_a', 'set_b']]);
  });

  it('does not send a change that waits for release after a switch to debounce, while held', async () => {
    let schedule: WriteSchedule = throttleWrites(300);
    const { q, sent, settle } = makeQueue(() => schedule, { sendOnRelease: (c) => c.a === 0 });
    q.hold();
    q.set({ b: 1 });
    q.set({ a: 0 });
    settle();
    await vi.advanceTimersByTimeAsync(0);
    schedule = debounceWrites(100);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([['set_b']]);
    q.release();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toEqual([['set_b'], ['set_a']]);
  });

  it('does not send a change that came to wait for release, from a window timer armed before it', async () => {
    let schedule: WriteSchedule = throttleWrites(300);
    const { q, sent, settle } = makeQueue(() => schedule, { sendOnRelease: (c) => c.a === 0 });
    q.set({ b: 1 });
    settle();
    await vi.advanceTimersByTimeAsync(10);
    q.hold();
    q.set({ b: 2 });
    q.set({ a: 0 });
    schedule = debounceWrites(100);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([['set_b']]);
    q.release();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toEqual([['set_b'], ['set_b', 'set_a']]);
  });

  it('calls onIdle once the last send has resolved, not between two chained sends', async () => {
    const onIdle = vi.fn();
    const { q, sent, settle } = makeQueue(throttleWrites(10));
    q.onIdle = onIdle;
    q.set({ a: 1 });
    q.sendNow({ b: 2 });
    settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
    expect(onIdle).not.toHaveBeenCalled();
    settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('a throttled send resolves cleanly when nobody listens for idle', async () => {
    let schedule: WriteSchedule = debounceWrites(10_000);
    const { q, sent, settle } = makeQueue(() => schedule);
    q.set({ a: 1 });
    schedule = throttleWrites(10);
    const done = q.flush();
    expect(sent).toEqual([['set_a']]);
    settle();
    await expect(done).resolves.toEqual({ a: 1 });
    expect(q.isBusy).toBe(false);
  });

  it('sends nothing and forgets the change when the entity is not there', async () => {
    const link = controlledSend();
    const build = vi.fn((_c: Patch, entity: HassEntity) => [{ service: 'x', data: { id: entity.entity_id } }]);
    const q = new WriteQueue<Patch>({ send: link.send, build, schedule: debounceWrites(10), getEntity: () => undefined });
    q.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(10);
    expect(link.sent).toEqual([]);
    expect(build).not.toHaveBeenCalled();
    expect(q.isPending).toBe(false);
  });
});

describe('WriteQueue with a re-entrant onFlushed', () => {
  beforeEach(() => fakeClock());
  afterEach(() => vi.useRealTimers());

  it('does not let the timeout of an older send end the one that is still in flight', async () => {
    const timeouts = [500, 2000];
    const { q, sent } = makeQueue(throttleWrites(100), { sendTimeoutMs: () => timeouts.shift() ?? 2000 });
    let again = true;
    q.onFlushed = () => {
      if (!again) return;
      again = false;
      q.sendNow({ a: 1 });
    };
    q.set({ b: 1 });
    q.set({ a: 2 });
    await vi.advanceTimersByTimeAsync(600);
    expect(sent).toEqual([['set_a'], ['set_b']]);
  });
});

describe('WriteQueue timers', () => {
  beforeEach(() => fakeClock());
  afterEach(() => vi.useRealTimers());

  it('hands its timers only handles that it got from them, and measures the window with Date where there is no performance', async () => {
    const got = new Set<unknown>();
    const stray: unknown[] = [];
    const timers = {
      set: (fn: () => void, ms: number) => {
        const h = setTimeout(fn, ms);
        got.add(h);
        return h;
      },
      clear: (h: unknown) => {
        if (!got.has(h)) stray.push(h);
        clearTimeout(h as ReturnType<typeof setTimeout>);
      },
    };
    vi.stubGlobal('performance', undefined);
    try {
      for (const [schedule, expected] of [
        [debounceWrites(50), [['set_a'], ['set_b']]],
        [throttleWrites(50), [['set_a'], ['set_a'], ['set_b']]],
      ] as const) {
        const { q, sent, settle } = makeQueue(schedule, { timers });
        q.set({ a: 1 });
        await vi.advanceTimersByTimeAsync(100);
        settle();
        await vi.advanceTimersByTimeAsync(0);
        q.set({ a: 2 });
        q.cancel();
        q.set({ b: 1 });
        await vi.advanceTimersByTimeAsync(100);
        settle();
        await vi.advanceTimersByTimeAsync(0);
        expect(sent).toEqual(expected);
      }
    } finally {
      vi.unstubAllGlobals();
    }
    expect(stray).toEqual([]);
  });
});

describe('WriteQueue cancel', () => {
  beforeEach(() => fakeClock());
  afterEach(() => vi.useRealTimers());

  it('sends nothing and tells nobody afterwards, however long it waits', async () => {
    const onChange = vi.fn();
    const { q, sent } = makeQueue(debounceWrites(100), { onChange });
    q.set({ a: 1 });
    q.cancel();
    onChange.mockClear();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
    expect(q.isPending).toBe(false);
  });
});
