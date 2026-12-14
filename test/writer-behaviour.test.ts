import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NumberWriter } from '../src/number';
import { EntityWriter, WriterLease, WriterRegistry, type WriterOptions } from '../src/writer';
import { debounceWrites, throttleWrites, type WriteCall } from '../src/write-queue';
import type { HassEntity, HomeAssistant } from '../src/types';
import { fakeClock, makeHass } from './fixtures/writes';

// What an entity writer promises the cards that share it: what it shows while a write is on its way, when it stops
// showing it, what it tells its listeners, what it leaves behind when the last card goes, and what the registry and
// lease do with references and holds. One plain patch type; a build that makes one call per key.

const ID = 'light.test';

interface P {
  a?: number;
  b?: number;
  hs?: number[];
}

/** A writer with the documented protected hooks reachable. */
class Probe extends EntityWriter<P> {
  /** What a subclass handler that replaces `queue.onFlushed` does: note the flush, then hold the values. */
  noteAndHold(sent: P): void {
    this.noteFlush(sent);
    this._inflight = { ...this._inflight, ...sent };
  }
  fail(failed: Record<string, unknown>[]): void {
    this.rollback(failed);
  }
}

/** A subclass that replaces `queue.onFlushed` and keeps no send record at all (an in-flight value from outside). */
class NoRecordWriter extends Probe {
  constructor(id: string, opts: WriterOptions<P, WriteCall<P>>) {
    super(id, opts);
    this.queue.onFlushed = (sent) => {
      this._inflight = { ...this._inflight, ...sent };
    };
  }
}

/** A subclass that replaces `queue.onFlushed` and records its values without send ids. */
class NoIdWriter extends Probe {
  constructor(id: string, opts: WriterOptions<P, WriteCall<P>>) {
    super(id, opts);
    this.queue.onFlushed = (sent) => {
      for (const [key, value] of Object.entries(sent)) {
        const rec = this.sent.get(key);
        this.sent.set(key, { values: [...(rec?.values ?? []), value] });
      }
      this._inflight = { ...this._inflight, ...sent };
    };
  }
}

/**
 * A writer whose build skips a key whose newest outstanding send already holds the value, as NumberWriter does. No
 * shipped writer sends calls with more than one key per flush, so this helper exists to reach the multi-call echo path.
 */
class SkipWriter extends EntityWriter<P> {
  constructor(id: string) {
    const self: { w?: SkipWriter } = {};
    super(id, {
      schedule: debounceWrites(100),
      build: (change, entity) =>
        (['a', 'b'] as const)
          .filter((k) => change[k] !== undefined && change[k] !== (self.w?.unechoed(k)?.value ?? entity.attributes[k]))
          .map((k) => ({ service: `set_${k}`, data: { entity_id: id, [k]: change[k] } })),
    });
    self.w = this;
    this.trackEchoes = true;
  }
}

const build = (change: P): WriteCall<P>[] =>
  Object.entries(change).map(([key, value]) => ({ service: `set_${key}`, data: { entity_id: ID, [key]: value } }));

function options(extra: Partial<WriterOptions<P, WriteCall<P>>> = {}): WriterOptions<P, WriteCall<P>> {
  return { build, schedule: debounceWrites(100), ...extra };
}

/** A hass whose service calls the test settles by hand (or fails). */
function rig(attributes: Record<string, unknown> = { a: 0, b: 0 }) {
  const states: Record<string, HassEntity> = { [ID]: { entity_id: ID, state: 'on', attributes } };
  const open: { ok: () => void; no: (e: unknown) => void }[] = [];
  const log: [string, Record<string, unknown>][] = [];
  let mode: 'pending' | 'ok' | 'fail' = 'ok';
  const onCall = (_d: string, service: string, data: Record<string, unknown>) => {
    log.push([service, data]);
    if (mode === 'ok') return undefined;
    if (mode === 'fail') return Promise.reject(new Error('refused'));
    return new Promise<void>((ok, no) => open.push({ ok, no }));
  };
  const hass: HomeAssistant = makeHass(states, onCall);
  return {
    hass,
    states,
    log,
    mode: (m: 'pending' | 'ok' | 'fail') => (mode = m),
    settle: (i = 0) => open.splice(i, 1)[0]?.ok(),
    reject: (i = 0) => open.splice(i, 1)[0]?.no(new Error('refused')),
    report: (attrs: Record<string, unknown>) => {
      states[ID] = { ...states[ID], attributes: { ...states[ID].attributes, ...attrs } };
    },
  };
}

beforeEach(() => {
  fakeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a written value stays shown until the entity reports it', () => {
  it('counts a list value as reported only when every item matches', async () => {
    const t = rig({ hs: [0, 0] });
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ hs: [10, 20] });
    await vi.advanceTimersByTimeAsync(100);
    for (const wrong of [[10, 99], [10], [10, 20, 30]]) {
      t.report({ hs: wrong });
      w.observe(t.hass);
      expect(w.local).toEqual({ hs: [10, 20] });
    }
    t.report({ hs: [10, 20] });
    w.observe(t.hass);
    expect(w.local).toEqual({});
    w.dispose();
  });

  it('keeps showing the value when the entity stops reporting the key at all', async () => {
    const t = rig({ hs: [0, 0] });
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ hs: [10, 20] });
    await vi.advanceTimersByTimeAsync(100);
    t.states[ID] = { entity_id: ID, state: 'on', attributes: {} };
    expect(() => w.observe(t.hass)).not.toThrow();
    expect(w.local).toEqual({ hs: [10, 20] });
    w.dispose();
  });

  it('stays shown after a throttled send resolves, until the entity reports it', async () => {
    const t = rig();
    t.mode('pending');
    const w = new Probe(ID, options({ schedule: throttleWrites(100), hold: 10 }));
    w.observe(t.hass);
    w.set({ a: 5 });
    t.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 5 });
    w.dispose();
  });

  it('drops the value when the hold runs out while a throttled send is still unanswered, and tells its cards', async () => {
    const t = rig();
    t.mode('pending');
    const w = new Probe(ID, options({ schedule: throttleWrites(100), hold: 1 }));
    w.observe(t.hass);
    const seen = vi.fn();
    w.subscribe(seen);
    w.set({ a: 5 });
    seen.mockClear();
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.local).toEqual({});
    expect(seen).toHaveBeenCalled();
    // The first send is still unanswered. A later write is a fresh send; its answer leaves its value shown.
    w.set({ a: 6 });
    t.settle(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 6 });
    w.dispose();
  });

  it('tells its cards when the hold runs out on an idle writer', async () => {
    const t = rig();
    const w = new Probe(ID, options({ hold: 2 }));
    w.observe(t.hass);
    w.set({ a: 5 });
    const seen = vi.fn();
    w.subscribe(seen);
    await vi.advanceTimersByTimeAsync(100);
    seen.mockClear();
    await vi.advanceTimersByTimeAsync(2000);
    expect(w.local).toEqual({});
    expect(seen).toHaveBeenCalled();
    w.dispose();
  });

  it('after the entity reported a value, a later failed write does not bring that old value back', async () => {
    const t = rig();
    const w = new NoRecordWriter(ID, options());
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    t.report({ a: 1 });
    w.observe(t.hass);
    expect(w.local).toEqual({ a: 5 });
    t.report({ a: 5 });
    w.observe(t.hass);
    expect(w.local).toEqual({});
    t.mode('fail');
    w.set({ a: 6 });
    await vi.advanceTimersByTimeAsync(100);
    expect(w.local).toEqual({});
    w.dispose();
  });

  it('keeps a value set from outside shown when the entity reports something else', () => {
    const t = rig();
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.inflight = { a: 5 };
    t.report({ a: 1 });
    w.observe(t.hass);
    expect(w.local).toEqual({ a: 5 });
    w.dispose();
  });

  it('a subclass that replaces onFlushed keeps its shown value through the first idle', async () => {
    const t = rig();
    t.mode('pending');
    const w = new NoRecordWriter(ID, options({ schedule: throttleWrites(100), hold: 10 }));
    w.observe(t.hass);
    w.set({ a: 5 });
    t.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 5 });
    w.dispose();
  });

  it('a number that becomes unavailable right after a change keeps showing the value that was set', async () => {
    const states: Record<string, HassEntity> = { 'number.n': { entity_id: 'number.n', state: '20', attributes: { min: 0, max: 100, step: 1 } } };
    const hass = makeHass(states, () => undefined);
    const w = new NumberWriter('number.n');
    w.observe(hass);
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(500);
    states['number.n'] = { entity_id: 'number.n', state: 'unavailable', attributes: states['number.n'].attributes };
    w.observe(hass);
    expect(w.value).toBe(30);
    w.dispose();
  });

  it('does not ask the answered rule about a value it has no send record for', () => {
    const t = rig();
    const answered = vi.fn(() => false);
    const w = new Probe(ID, options({ answered }));
    w.observe(t.hass);
    w.inflight = { a: 5 };
    t.report({ a: 1 });
    w.observe(t.hass);
    expect(answered).not.toHaveBeenCalled();
    w.dispose();
  });

  it('drops an answered value although the entity still shows what it showed before', async () => {
    const t = rig();
    const w = new Probe(ID, options({ answered: () => true }));
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    w.observe(t.hass);
    expect(w.local).toEqual({});
    w.dispose();
  });
});

describe('a failed call gives back only its own value', () => {
  it('keeps an equal value sent later held when an earlier call fails', async () => {
    const t = rig();
    t.mode('pending');
    const w = new Probe(ID, options());
    w.observe(t.hass);
    for (const a of [1, 2, 1]) {
      w.set({ a });
      await vi.advanceTimersByTimeAsync(100);
    }
    t.reject(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 1 });
    w.dispose();
  });

  it('without send ids, drops the newest equal value of the failed call', async () => {
    const t = rig();
    t.mode('pending');
    const w = new NoIdWriter(ID, options());
    w.observe(t.hass);
    for (const a of [1, 2, 1]) {
      w.set({ a });
      await vi.advanceTimersByTimeAsync(100);
    }
    t.reject(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 2 });
    w.dispose();
  });

  it('a value the entity answered is not brought back by a failing older call', async () => {
    const t = rig();
    t.mode('pending');
    const w = new Probe(ID, options({ answered: () => true }));
    w.observe(t.hass);
    for (const a of [5, 6]) {
      w.set({ a });
      await vi.advanceTimersByTimeAsync(100);
    }
    w.observe(t.hass);
    expect(w.local).toEqual({});
    t.reject(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({});
    w.dispose();
  });

  it('without send ids, a call that fails after the entity reported its value leaves the newer value held', async () => {
    const t = rig();
    t.mode('pending');
    const w = new NoIdWriter(ID, options());
    w.observe(t.hass);
    for (const a of [1, 2]) {
      w.set({ a });
      await vi.advanceTimersByTimeAsync(100);
    }
    t.report({ a: 1 });
    w.observe(t.hass);
    t.reject(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 2 });
    w.dispose();
  });

  it('a value set from outside stays held when the call that was on its way before it fails', async () => {
    const t = rig();
    t.mode('pending');
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    w.inflight = { a: 7 };
    w.observe(t.hass);
    t.reject(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 7 });
    w.dispose();
  });

  it('a failed call leaves no trace for the next write, when the subclass keeps no send record', async () => {
    const t = rig();
    t.mode('pending');
    const w = new NoRecordWriter(ID, options());
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    w.observe(t.hass);
    t.reject(0);
    await vi.advanceTimersByTimeAsync(0);
    w.set({ a: 6 });
    await vi.advanceTimersByTimeAsync(100);
    t.report({ a: 3 });
    w.observe(t.hass);
    expect(w.local).toEqual({ a: 6 });
    w.dispose();
  });

  it('a value the entity reported leaves no trace for the next write, when the subclass keeps no send record', async () => {
    const t = rig();
    t.mode('pending');
    const w = new NoRecordWriter(ID, options());
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    w.observe(t.hass);
    t.report({ a: 5 });
    w.observe(t.hass);
    w.set({ a: 7 });
    await vi.advanceTimersByTimeAsync(100);
    t.report({ a: 3 });
    w.observe(t.hass);
    expect(w.local).toEqual({ a: 7 });
    w.dispose();
  });

  it('without send ids, a failed call that set a key to undefined gives back the earlier value', async () => {
    const t = rig();
    t.mode('pending');
    const w = new NoIdWriter(ID, options());
    w.observe(t.hass);
    w.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(100);
    w.set({ a: undefined });
    await vi.advanceTimersByTimeAsync(100);
    t.reject(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 1 });
    w.dispose();
  });

  it('without send ids, an older call that fails gives back its own value, not the newest', async () => {
    const t = rig();
    t.mode('pending');
    const w = new NoIdWriter(ID, options());
    w.observe(t.hass);
    for (const a of [1, 2]) {
      w.set({ a });
      await vi.advanceTimersByTimeAsync(100);
    }
    t.reject(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 2 });
    w.dispose();
  });

  it('a rollback called outside any failed send still drops the newest equal value, after an earlier send failed', async () => {
    const t = rig();
    t.mode('fail');
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(100);
    t.mode('pending');
    for (const a of [2, 3]) {
      w.set({ a });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(w.local).toEqual({ a: 3 });
    w.fail([{ a: 3 }]);
    expect(w.local).toEqual({ a: 2 });
    w.dispose();
  });

  it('shows nothing when the only write on its way failed', async () => {
    const t = rig();
    t.mode('fail');
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    expect(w.local).toEqual({});
    w.dispose();
  });

  it('records a send for an entity HA does not have yet without failing', () => {
    const w = new Probe(ID, options());
    w.noteAndHold({ a: 1 });
    expect(() => w.noteAndHold({ a: 2 })).not.toThrow();
    expect(w.inflight).toEqual({ a: 2 });
  });

  it('shows the fixed error and clears it after six seconds, telling its cards both times', async () => {
    const t = rig();
    t.mode('fail');
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    expect(w.error).toBe('Command failed');
    const seen = vi.fn();
    w.subscribe(seen);
    await vi.advanceTimersByTimeAsync(6000);
    expect(w.error).toBeNull();
    expect(seen).toHaveBeenCalled();
    w.dispose();
  });

  it('counts the six seconds from the latest failure, not the first', async () => {
    const t = rig();
    t.mode('fail');
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(3000);
    w.set({ a: 6 });
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(4000);
    expect(w.error).toBe('Command failed');
    await vi.advanceTimersByTimeAsync(2100);
    expect(w.error).toBeNull();
    w.dispose();
  });

  it('is no longer sending once the call has settled, and tells its cards', async () => {
    const t = rig();
    t.mode('pending');
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    expect(w.sending).toBe(true);
    const seen = vi.fn();
    w.subscribe(seen);
    t.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.sending).toBe(false);
    expect(seen).toHaveBeenCalled();
    w.dispose();
  });
});

describe('a writer with no hass or no listeners', () => {
  it('has no entity until it has seen hass', () => {
    const w = new Probe(ID, options());
    expect(w.entity()).toBeUndefined();
  });

  it('stops telling a card that unsubscribed', () => {
    const t = rig();
    const w = new Probe(ID, options());
    w.observe(t.hass);
    const seen = vi.fn();
    const off = w.subscribe(seen);
    w.set({ a: 1 });
    expect(seen).toHaveBeenCalled();
    seen.mockClear();
    off();
    w.set({ a: 2 });
    expect(seen).not.toHaveBeenCalled();
    w.dispose();
  });
});

describe('dispose leaves nothing running', () => {
  it('does not notify cards when nothing was pending', () => {
    const t = rig();
    const w = new Probe(ID, options());
    w.observe(t.hass);
    const seen = vi.fn();
    w.subscribe(seen);
    w.dispose();
    expect(seen).not.toHaveBeenCalled();
  });

  it('stops notifying its cards after dispose', async () => {
    const t = rig();
    t.mode('pending');
    const w = new Probe(ID, options({ schedule: throttleWrites(100) }));
    w.observe(t.hass);
    const seen = vi.fn();
    w.subscribe(seen);
    w.set({ a: 1 });
    w.dispose();
    seen.mockClear();
    t.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).not.toHaveBeenCalled();
  });

  it('drops the shown values when idle, and a disposed writer does not clear its error later', async () => {
    const t = rig();
    t.mode('fail');
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    expect(w.error).not.toBeNull();
    w.dispose();
    expect(w.local).toEqual({});
    await vi.advanceTimersByTimeAsync(6000);
    expect(w.error).not.toBeNull();
  });

  it('a card that lets go after dispose does not make a later write jump its window', async () => {
    const t = rig();
    const w = new Probe(ID, options({ schedule: throttleWrites(1000) }));
    w.observe(t.hass);
    const owner = {};
    w.holdFor(owner);
    w.set({ a: 1 });
    w.set({ a: 2 });
    w.dispose();
    await vi.advanceTimersByTimeAsync(10);
    const sentSoFar = t.log.length;
    w.set({ a: 3 });
    w.endHoldFor(owner);
    expect(t.log).toHaveLength(sentSoFar);
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.log).toHaveLength(sentSoFar + 1);
  });

  it('shows nothing that was sent once disposed', async () => {
    const t = rig();
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ a: 5 });
    await vi.advanceTimersByTimeAsync(100);
    expect(w.local).toEqual({ a: 5 });
    w.dispose();
    expect(w.local).toEqual({});
  });

  it('a number writer forgets what it sent once disposed, so a write of the entity value is skipped', async () => {
    const states: Record<string, HassEntity> = { 'number.n': { entity_id: 'number.n', state: '20', attributes: { min: 0, max: 100, step: 1 } } };
    const calls: unknown[] = [];
    const w = new NumberWriter('number.n');
    w.observe(makeHass(states, (_d, _s, data) => void calls.push(data.value)));
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(500);
    w.dispose();
    w.setValue(20);
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([30]);
  });

  it('a disposed number writer sends nothing and tells nobody when its old sends expire', async () => {
    const w = new NumberWriter('number.n');
    const states: Record<string, HassEntity> = { 'number.n': { entity_id: 'number.n', state: '20', attributes: { min: 0, max: 100, step: 1 } } };
    const calls: unknown[] = [];
    w.observe(makeHass(states, (_d, _s, data) => void calls.push(data.value)));
    const seen = vi.fn();
    w.subscribe(seen);
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(500);
    w.dispose();
    seen.mockClear();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toEqual([30]);
    expect(seen).not.toHaveBeenCalled();
  });
});

describe('a hold that ran out while a send was busy', () => {
  it('clears that value once, and not one a subclass handled itself after it', async () => {
    class Mixed extends Probe {
      constructor(id: string, o: WriterOptions<P, WriteCall<P>>) {
        super(id, o);
        const base = this.queue.onFlushed!;
        this.queue.onFlushed = (sent) => {
          if ('a' in sent) base(sent);
          else this.noteAndHold(sent);
        };
      }
    }
    const t = rig();
    t.mode('pending');
    const w = new Mixed(ID, options({ schedule: throttleWrites(100), hold: 0.5 }));
    w.observe(t.hass);
    w.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(500);
    t.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({});
    w.set({ b: 2 });
    t.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ b: 2 });
    w.dispose();
  });
});

describe('discard', () => {
  it('leaves a value sent after it shown until the entity reports it, for a subclass that replaces onFlushed', async () => {
    const t = rig();
    t.mode('pending');
    const w = new NoRecordWriter(ID, options({ schedule: throttleWrites(100) }));
    w.observe(t.hass);
    w.set({ a: 1 });
    w.discard();
    w.sendNow({ a: 2 });
    t.settle();
    await vi.advanceTimersByTimeAsync(0);
    t.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 2 });
    w.dispose();
  });

  it('leaves a value set from outside shown after a hold that ran out while the send was busy', async () => {
    const t = rig();
    t.mode('pending');
    const w = new Probe(ID, options({ schedule: throttleWrites(100), hold: 0.5 }));
    w.observe(t.hass);
    w.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(500);
    w.discard();
    w.inflight = { a: 7 };
    t.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 7 });
    w.dispose();
  });

  it('leaves a value set from outside after it shown when the send in flight resolves', async () => {
    const t = rig();
    t.mode('pending');
    const w = new NoRecordWriter(ID, options({ schedule: throttleWrites(100) }));
    w.observe(t.hass);
    w.set({ a: 1 });
    w.discard();
    w.inflight = { a: 7 };
    t.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.local).toEqual({ a: 7 });
    w.dispose();
  });

  it('leaves the queue free when no card holds it', () => {
    const t = rig();
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.set({ a: 1 });
    w.discard();
    expect(w.queue.isHeld).toBe(false);
    w.dispose();
  });

  it('keeps a drag that is still holding the queue', () => {
    const t = rig();
    const w = new Probe(ID, options());
    w.observe(t.hass);
    w.holdFor({});
    w.discard();
    expect(w.queue.isHeld).toBe(true);
    w.dispose();
  });
});

describe('what a number writer remembers about its sends', () => {
  function numberRig(hold?: number) {
    const states: Record<string, HassEntity> = { 'number.n': { entity_id: 'number.n', state: '20', attributes: { min: 0, max: 100, step: 1 } } };
    const calls: unknown[] = [];
    const hass = makeHass(states, (_d, _s, data) => void calls.push(data.value));
    const w = new NumberWriter('number.n', hold === undefined ? {} : { hold });
    w.observe(hass);
    const report = (v: string) => {
      states['number.n'] = { ...states['number.n'], state: v };
      w.observe(hass);
    };
    return { w, calls, report };
  }

  it('a write back to the entity value is still sent while an older send is outstanding', async () => {
    const { w, calls } = numberRig(0);
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(5000);
    w.setValue(40);
    await vi.advanceTimersByTimeAsync(6000);
    w.setValue(20);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([30, 40, 20]);
    w.dispose();
  });

  it('a send that was not reported is forgotten ten seconds after it, even when an older one was reported', async () => {
    const { w, calls, report } = numberRig(0);
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(500);
    w.setValue(40);
    await vi.advanceTimersByTimeAsync(500);
    report('30');
    await vi.advanceTimersByTimeAsync(10_500);
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([30, 40]);
    w.dispose();
  });

  it('skips a write of the value the entity now shows, once the entity reported what was sent', async () => {
    const { w, calls, report } = numberRig();
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(500);
    report('30');
    report('25');
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([30]);
    w.dispose();
  });

  it('still sends the entity value again while a different send is outstanding', async () => {
    const { w, calls } = numberRig();
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(500);
    w.setValue(20);
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([30, 20]);
    w.dispose();
  });

  it('counts a report of an older send as done, and keeps the newer one outstanding', async () => {
    const { w, calls, report } = numberRig();
    for (const v of [30, 40, 50]) {
      w.setValue(v);
      await vi.advanceTimersByTimeAsync(500);
    }
    report('30');
    w.setValue(40);
    await vi.advanceTimersByTimeAsync(500);
    // 50 is still the newest send on its way, so 40 is a real change.
    expect(calls).toEqual([30, 40, 50, 40]);
    w.dispose();
  });
});

describe('a writer that lost its hass during a flush', () => {
  it('sends nothing and reports no failure', async () => {
    const t = rig();
    const w = new NoRecordWriter(ID, options());
    w.observe(t.hass);
    w.queue.onFlushed = () => {
      w.hass = undefined;
    };
    w.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(100);
    expect(t.log).toHaveLength(0);
    expect(w.error).toBeNull();
    w.dispose();
  });
});

describe('a number writer whose entity changed without observe', () => {
  function numberRig() {
    const states: Record<string, HassEntity> = { 'number.n': { entity_id: 'number.n', state: '20', attributes: { min: 0, max: 100, step: 1 } } };
    const calls: unknown[] = [];
    let fail = false;
    const hass = makeHass(states, (_d, _s, data) => {
      calls.push(data.value);
      return fail ? Promise.reject(new Error('refused')) : undefined;
    });
    const w = new NumberWriter('number.n', { hold: 0 });
    w.observe(hass);
    const show = (v: string) => {
      states['number.n'] = { ...states['number.n'], state: v };
    };
    return { w, hass, calls, show, failing: (f: boolean) => (fail = f) };
  }

  it('counts the report of a value sent again as its echo, after the first echo was reported', async () => {
    const { w, hass, calls, show } = numberRig();
    w.setValue(50);
    await vi.advanceTimersByTimeAsync(500);
    show('50');
    w.observe(hass);
    show('40');
    w.setValue(50);
    await vi.advanceTimersByTimeAsync(500);
    show('50');
    w.observe(hass);
    show('60');
    w.observe(hass);
    w.setValue(60);
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([50, 50]);
    w.dispose();
  });

  it('counts the report of a value sent again as its echo, after the first send failed', async () => {
    const { w, hass, calls, show, failing } = numberRig();
    failing(true);
    w.setValue(50);
    await vi.advanceTimersByTimeAsync(500);
    failing(false);
    show('50');
    w.setValue(20);
    await vi.advanceTimersByTimeAsync(500);
    show('20');
    w.observe(hass);
    show('60');
    w.observe(hass);
    w.setValue(60);
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([50, 20]);
    w.dispose();
  });
});

describe('echoes of a call that fails part way', () => {
  function partlyFailing() {
    const t = rig();
    const w = new SkipWriter(ID);
    w.observe(t.hass);
    let n = 0;
    const real = t.hass.callService;
    t.hass.callService = (d: string, s: string, data: Record<string, unknown>) => {
      n++;
      if (n === 2) return Promise.reject(new Error('refused'));
      return real(d, s, data);
    };
    return { t, w, services: () => t.log.map(([service]) => service) };
  }

  it('keeps the call that went through outstanding for ten seconds, and then sends it again', async () => {
    const { t, w, services } = partlyFailing();
    w.set({ a: 1, b: 2 });
    await vi.advanceTimersByTimeAsync(100);
    t.log.length = 0;
    w.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(100);
    expect(services()).toEqual([]);
    await vi.advanceTimersByTimeAsync(10_001);
    w.set({ a: 1 });
    await vi.advanceTimersByTimeAsync(100);
    expect(services()).toEqual(['set_a']);
    w.dispose();
  });

  it('forgets the call that failed, so it can be sent again at once', async () => {
    const { t, w, services } = partlyFailing();
    w.set({ a: 1, b: 2 });
    await vi.advanceTimersByTimeAsync(100);
    t.log.length = 0;
    w.set({ b: 2 });
    await vi.advanceTimersByTimeAsync(100);
    expect(services()).toEqual(['set_b']);
    w.dispose();
  });
});

describe('WriterRegistry', () => {
  const make = () => new WriterRegistry((id) => new Probe(id, options()));

  it('disposes a writer it did not hand out, without failing', () => {
    const registry = make();
    const stranger = new Probe(ID, options());
    const dispose = vi.spyOn(stranger, 'dispose');
    expect(() => registry.release(stranger)).not.toThrow();
    expect(dispose).toHaveBeenCalled();
  });

  it('disposes a stale writer even when the entity has a newer one', () => {
    const registry = make();
    const current = registry.acquire(ID);
    const stale = new Probe(ID, options());
    const dispose = vi.spyOn(stale, 'dispose');
    registry.release(stale);
    expect(dispose).toHaveBeenCalled();
    expect(registry.refs(ID)).toBe(1);
    registry.release(current);
  });

  it('keeps the writer while a card still uses it, and disposes it when the last card goes', () => {
    const registry = make();
    const w = registry.acquire(ID);
    registry.acquire(ID);
    const dispose = vi.spyOn(w, 'dispose');
    registry.release(w);
    expect(dispose).not.toHaveBeenCalled();
    expect(registry.refs(ID)).toBe(1);
    registry.release(w);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(registry.refs(ID)).toBe(0);
  });

  it('hands out a fresh writer after the last card went', () => {
    const registry = make();
    const first = registry.acquire(ID);
    registry.release(first);
    const second = registry.acquire(ID);
    expect(second).not.toBe(first);
    registry.release(second);
  });

  it("a card that leaves with its own lease ends its hold, one that names no lease ends none", () => {
    const registry = make();
    const w = registry.acquire(ID);
    registry.acquire(ID);
    registry.acquire(ID);
    const end = vi.spyOn(w, 'endHoldFor');
    registry.release(w);
    expect(end).not.toHaveBeenCalled();
    registry.release(w, {});
    expect(end).toHaveBeenCalledTimes(1);
  });
});

describe('WriterLease', () => {
  it('has no current writer until it has been asked for one, then the one it got', () => {
    const registry = new WriterRegistry((id) => new Probe(id, options()));
    const lease = new WriterLease(registry, () => {});
    expect(lease.current).toBeUndefined();
    const w = lease.get(ID);
    expect(lease.current).toBe(w);
    lease.release();
    expect(lease.current).toBeUndefined();
  });

  it('can release after its writer refused the listener, without failing', () => {
    class Refuses extends Probe {
      override subscribe(): () => void {
        throw new Error('refused');
      }
    }
    const lease = new WriterLease(new WriterRegistry((id) => new Refuses(id, options())), () => {});
    expect(() => lease.get(ID)).toThrow('refused');
    expect(() => lease.release()).not.toThrow();
  });

  it('can hold, end a hold and release before it has a writer, without failing', () => {
    const lease = new WriterLease(new WriterRegistry((id) => new Probe(id, options())), () => {});
    expect(() => {
      lease.hold();
      lease.endHold();
      lease.release();
    }).not.toThrow();
  });

  it('holds and lets go of the queue of its writer', () => {
    const registry = new WriterRegistry((id) => new Probe(id, options()));
    const lease = new WriterLease(registry, () => {});
    const w = lease.get(ID);
    lease.hold();
    expect(w.queue.isHeld).toBe(true);
    lease.endHold();
    expect(w.queue.isHeld).toBe(false);
    lease.release();
  });
});
