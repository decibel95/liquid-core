import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NumberWriter, type NumberWriterOptions } from '../src/number';
import { debounceWrites, throttleWrites } from '../src/write-queue';
import type { HassEntity, HomeAssistant } from '../src/types';
import { fakeClock } from './fixtures/writes';

// The number writer (Liquid Home 0.7 plan 2.1.4, D-13; GD7-1, GD7-3, GD5; plan input 4 as D-13 reads it). Fake timers
// count the set_value calls.

const ID = 'number.lh_fixture_number';
type Call = [string, string, Record<string, unknown>];

function setup(state = '20', attributes: Record<string, unknown> = { min: 0, max: 100, step: 1 }, opts: NumberWriterOptions = {}) {
  const calls: Call[] = [];
  const answer: { mode: 'ok' | 'reject' | 'pending'; err?: unknown } = { mode: 'ok' };
  const resolvers: (() => void)[] = [];
  const rejecters: ((err: unknown) => void)[] = [];
  const states: Record<string, HassEntity> = { [ID]: { entity_id: ID, state, attributes } };
  const hass = {
    states,
    entities: {},
    callService: vi.fn((domain: string, service: string, data: Record<string, unknown>) => {
      calls.push([domain, service, data]);
      if (answer.mode === 'reject') return Promise.reject(answer.err);
      if (answer.mode === 'pending')
        return new Promise<void>((res, rej) => {
          resolvers.push(res);
          rejecters.push(rej);
        });
      return Promise.resolve();
    }),
  } as unknown as HomeAssistant;
  const w = new NumberWriter(ID, opts);
  w.observe(hass);
  /** HA reports a new state (an echo or an external change). */
  const report = (s: string, attrs = attributes) => {
    states[ID] = { entity_id: ID, state: s, attributes: attrs };
    w.observe(hass);
  };
  const values = () => calls.map((c) => c[2].value);
  return { w, hass, calls, values, report, answer, resolvers, rejecters };
}

beforeEach(() => fakeClock());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('steps coalesce (GD7-1: debounce 500)', () => {
  it('five taps give one set_value 500 ms after the last tap; the readout moves at once', async () => {
    const { w, calls, values } = setup();
    for (let i = 0; i < 5; i++) {
      expect(w.step(1)).toBe(21 + i);
      expect(w.value).toBe(21 + i);
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(399);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual([['number', 'set_value', { entity_id: ID, value: 25 }]]);
    expect(values()).toEqual([25]);
    w.dispose();
  });

  it('a held key (repeats are steps) writes once', async () => {
    const { w, values } = setup('20', { min: 0, max: 10, step: 0.1 });
    for (let i = 0; i < 12; i++) {
      w.step(-1);
      await vi.advanceTimersByTimeAsync(33);
    }
    await vi.advanceTimersByTimeAsync(500);
    // From an out-of-range 20 the first step snaps and clamps into the range, then twelve tenths down.
    expect(values()).toEqual([8.9]);
    w.dispose();
  });

  it('input_number goes to input_number.set_value', async () => {
    const calls: Call[] = [];
    const id = 'input_number.lh_fixture_input';
    const hass = {
      states: { [id]: { entity_id: id, state: '1.5', attributes: { min: 0, max: 5, step: 0.5 } } },
      entities: {},
      callService: (d: string, s: string, data: Record<string, unknown>) => void calls.push([d, s, data]),
    } as unknown as HomeAssistant;
    const w = new NumberWriter(id);
    w.observe(hass);
    w.step(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([['input_number', 'set_value', { entity_id: id, value: 2 }]]);
    w.dispose();
  });

  it('step decimals: 0.1 steps never send 0.30000000000000004', async () => {
    const { w, values } = setup('0.1', { min: 0, max: 1, step: 0.1 });
    w.step(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([0.2]);
    w.step(1);
    expect(w.value).toBe(0.3);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([0.2, 0.3]);
    w.dispose();
  });

  it('a step at the end of the range changes nothing and sets nothing', async () => {
    const { w, calls } = setup('100');
    expect(w.step(1)).toBeNull();
    expect(w.queue.isPending).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([]);
    w.dispose();
  });

  it('nothing to step from (unknown state): null, nothing set', () => {
    const { w } = setup('unknown');
    expect(w.value).toBeUndefined();
    expect(w.step(1)).toBeNull();
    expect(w.queue.isPending).toBe(false);
    w.dispose();
  });
});

describe('hold until the echo', () => {
  it('the sent value shows until HA reports it, then HA', async () => {
    const { w, report, values } = setup();
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([30]);
    expect([w.value, w.inflight]).toEqual([30, { value: 30 }]);
    report('30.0');
    expect(w.inflight).toEqual({});
    expect(w.value).toBe(30);
    w.dispose();
  });

  it('without an echo the hold expires after `hold` seconds and the readout follows HA', async () => {
    const { w, values } = setup('20', undefined, { hold: 3 });
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([30]);
    await vi.advanceTimersByTimeAsync(2999);
    expect(w.value).toBe(30);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.value).toBe(20);
    w.dispose();
  });

  it('write_hold 0 (GD7-15): no hold, the readout follows the next state', async () => {
    const { w, report } = setup('20', undefined, { hold: 0 });
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.inflight).toEqual({});
    report('25');
    expect(w.value).toBe(25);
    w.dispose();
  });
});

describe('an external change while a change is pending (GD7-3)', () => {
  it('does not move the readout until the write and its echo, then the tile follows HA', async () => {
    const { w, report, values } = setup();
    w.step(1);
    w.step(1);
    await vi.advanceTimersByTimeAsync(200);
    report('40'); // another device moves the value mid-coalesce
    expect(w.value).toBe(22);
    await vi.advanceTimersByTimeAsync(300);
    expect(values()).toEqual([22]);
    expect(w.value).toBe(22);
    report('41'); // another external report before the echo: still the local value
    expect(w.value).toBe(22);
    report('22'); // the echo
    expect(w.value).toBe(22);
    report('35'); // from now on HA leads
    expect(w.value).toBe(35);
    w.dispose();
  });

  it('a pending value equal to the new HA value is not sent; the readout already agrees', async () => {
    const { w, report, calls } = setup();
    w.step(1);
    report('21');
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([]);
    expect(w.value).toBe(21);
    w.dispose();
  });
});

describe('equal-value skip against the effective value (plan input 4, D-13)', () => {
  it('a step burst back to the held value writes nothing', async () => {
    const { w, values } = setup();
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25]);
    // No echo yet: 25 is held. Up and back down to it.
    w.step(1);
    w.step(1);
    w.step(-1);
    w.step(-1);
    expect(w.value).toBe(25);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25]);
    w.dispose();
  });

  it('a step burst back to the HA state with nothing held writes nothing', async () => {
    const { w, calls } = setup();
    w.step(1);
    w.step(-1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([]);
    w.dispose();
  });

  it('a value equal to the HA state but not to the held value is written', async () => {
    const { w, values } = setup();
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    w.setValue(20);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25, 20]);
    w.dispose();
  });

  it('a hold shorter than the echo does not end the base: 25 unechoed, 20 is still written', async () => {
    const { w, values } = setup('20', undefined, { hold: 2 });
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(2000);
    expect(w.value).toBe(20); // the display hold is over
    w.setValue(20); // equal to HA, but 25 is still on its way: written
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25, 20]);
    w.dispose();
  });

  it('10 s after the last send without an echo, the base is the HA state again', async () => {
    const { w, values } = setup('20', undefined, { hold: 2 });
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(10_000);
    w.setValue(20); // equal to HA, nothing outstanding: skipped
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25]);
    w.dispose();
  });

  it('a hold longer than 10 s keeps the base for the hold', async () => {
    const { w, values } = setup('20', undefined, { hold: 30 });
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(20_000);
    w.setValue(25); // still unechoed and held: skipped
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25]);
    await vi.advanceTimersByTimeAsync(10_000);
    w.setValue(25); // base over, HA 20: written
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25, 25]);
    w.dispose();
  });

  it('the echo ends the base: after it the HA state is the base', async () => {
    const { w, values, report } = setup('20', undefined, { hold: 0 });
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    report('25');
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25]);
    w.dispose();
  });
});

describe('slider gesture (GD5: throttle 300, leading edge, final write on release)', () => {
  it('switches to throttle for the gesture and restores debounce 500 after it', () => {
    const { w } = setup();
    expect(w.schedule).toEqual(debounceWrites(500));
    w.gestureStart();
    expect([w.gesturing, w.schedule]).toEqual([true, throttleWrites(300)]);
    w.gestureEnd();
    expect([w.gesturing, w.schedule]).toEqual([false, debounceWrites(500)]);
    w.gestureEnd(); // an extra end changes nothing
    expect(w.schedule).toEqual(debounceWrites(500));
    w.dispose();
  });

  it('a 600 ms drag gives 2 to 4 calls: the first at once, the last the release value', async () => {
    const { w, values } = setup();
    w.gestureStart();
    let v = 20;
    for (let t = 0; t < 600; t += 50) {
      w.setValue(++v);
      if (t === 0) expect(values()).toEqual([21]);
      await vi.advanceTimersByTimeAsync(50);
    }
    w.gestureEnd();
    await vi.advanceTimersByTimeAsync(0);
    expect(values().length).toBeGreaterThanOrEqual(2);
    expect(values().length).toBeLessThanOrEqual(4);
    expect(values().at(-1)).toBe(32);
    w.dispose();
  });

  it('the final write goes out at once on gestureEnd, not 500 ms later', async () => {
    const { w, values } = setup();
    w.gestureStart();
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(100);
    w.setValue(35);
    w.gestureEnd();
    await vi.advanceTimersByTimeAsync(0);
    expect(values()).toEqual([30, 35]);
    w.dispose();
  });

  it('after the gesture, steps coalesce again (debounce 500)', async () => {
    const { w, values, report } = setup();
    w.gestureStart();
    w.setValue(30);
    w.gestureEnd();
    report('30');
    w.step(1);
    w.step(1);
    await vi.advanceTimersByTimeAsync(499);
    expect(values()).toEqual([30]);
    await vi.advanceTimersByTimeAsync(1);
    expect(values()).toEqual([30, 32]);
    w.dispose();
  });

  it('a drag that never leaves its snapped start value writes nothing', async () => {
    const { w, calls } = setup('20', { min: 0, max: 100, step: 1 });
    w.gestureStart();
    for (const v of [20.2, 19.8, 20.4, 19.6, 20]) {
      w.setValue(v);
      await vi.advanceTimersByTimeAsync(100);
    }
    w.gestureEnd();
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([]);
    w.dispose();
  });

  it('a drag that never leaves the held value (sent, not echoed) writes nothing', async () => {
    const { w, values } = setup();
    w.step(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([21]);
    w.gestureStart();
    w.setValue(21.3);
    await vi.advanceTimersByTimeAsync(100);
    w.setValue(20.7);
    w.gestureEnd();
    await vi.advanceTimersByTimeAsync(1000);
    expect(values()).toEqual([21]);
    w.dispose();
  });

  it('the race case: a drag out and back before the echo writes the start value as its final write', async () => {
    const { w, values } = setup();
    w.gestureStart();
    w.setValue(25); // the way out: sent at once and held
    await vi.advanceTimersByTimeAsync(100);
    w.setValue(22);
    w.setValue(20); // back to the start before any echo
    w.gestureEnd();
    await vi.advanceTimersByTimeAsync(0);
    expect(values()).toEqual([25, 20]);
    expect(w.value).toBe(20);
    w.dispose();
  });

  it('the race case when the window fires before the release: the start value is still the final write', async () => {
    const { w, values } = setup();
    w.gestureStart();
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(100);
    w.setValue(20);
    await vi.advanceTimersByTimeAsync(400); // the throttle window sends 20
    w.gestureEnd();
    await vi.advanceTimersByTimeAsync(1000);
    expect(values()).toEqual([25, 20]);
    w.dispose();
  });

  it('the race case with the echo of the way out in between: the start value is still written', async () => {
    const { w, values, report } = setup();
    w.gestureStart();
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(50);
    report('25');
    w.setValue(20);
    w.gestureEnd();
    await vi.advanceTimersByTimeAsync(0);
    expect(values()).toEqual([25, 20]);
    w.dispose();
  });

  it('gestureEnd while a throttled send is in flight: the final value follows when it resolves, once', async () => {
    const { w, values, answer, resolvers } = setup();
    answer.mode = 'pending';
    w.gestureStart();
    w.setValue(30);
    await vi.advanceTimersByTimeAsync(50);
    w.setValue(40);
    w.gestureEnd();
    await vi.advanceTimersByTimeAsync(0);
    expect(values()).toEqual([30]);
    answer.mode = 'ok';
    resolvers.shift()!();
    await vi.advanceTimersByTimeAsync(0);
    expect(values()).toEqual([30, 40]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(values()).toEqual([30, 40]);
    w.dispose();
  });
});

describe('write_hold shorter than the echo (RC4 1): the skip base is not the display hold', () => {
  for (const hold of [0, undefined]) {
    it(`hold ${hold ?? 'default'}: gesture out to 25, answered without an echo, back to 20 writes [25, 20]`, async () => {
      const { w, values } = setup('20', undefined, hold === undefined ? {} : { hold });
      w.gestureStart();
      w.setValue(25);
      await vi.advanceTimersByTimeAsync(50);
      w.setValue(20);
      w.gestureEnd();
      await vi.advanceTimersByTimeAsync(0);
      expect(values()).toEqual([25, 20]);
      w.dispose();
    });
  }

  it('default hold: a step burst back to the unechoed value, still shown, writes nothing', async () => {
    const { w, values } = setup('20');
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(600);
    w.setValue(26);
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25]);
    w.dispose();
  });

  it('RC4 round 3: hold 0, a batched report shows 30 (the 25 echo never seen): setValue(25) is written', async () => {
    const { w, values, report } = setup('20', undefined, { hold: 0 });
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(600);
    report('30'); // 25 then an external 30, reported as one state
    expect(w.value).toBe(30);
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25, 25]);
    w.dispose();
  });

  it('RC4 round 3: hold 0, the device ignores 25 and the tile shows 20: setValue(25) is written again', async () => {
    const { w, values } = setup('20', undefined, { hold: 0 });
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(1500);
    expect(w.value).toBe(20);
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25, 25]);
    w.dispose();
  });

  it('a failed call drops its value from the base', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { w, values, answer } = setup('20', undefined, { hold: 0 });
    answer.mode = 'reject';
    answer.err = new Error('x');
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(500);
    answer.mode = 'ok';
    w.setValue(20); // equal to HA, nothing on its way: skipped
    await vi.advanceTimersByTimeAsync(500);
    w.setValue(25); // written again
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([25, 25]);
    w.dispose();
  });
});

describe('the echo record (RC4 round 2): oldest match, failures by send id', () => {
  it('slow-echo wiggle: 25, 20, 25 sent, HA reports 25 then 20: setValue(20) is still written', async () => {
    const { w, values, report } = setup();
    w.gestureStart();
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(300);
    w.setValue(20);
    await vi.advanceTimersByTimeAsync(300);
    w.setValue(25);
    await vi.advanceTimersByTimeAsync(300);
    expect(values()).toEqual([25, 20, 25]);
    report('25'); // the first call's echo
    report('20'); // the second call's echo: the third (25) is still out
    w.setValue(20);
    w.gestureEnd();
    await vi.advanceTimersByTimeAsync(0);
    expect(values()).toEqual([25, 20, 25, 20]);
    w.dispose();
  });

  it('a failed call is dropped by its id: 21, 20, 21 out, the first 21 fails, setValue(20) is written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { w, values, answer, rejecters } = setup();
    answer.mode = 'pending';
    for (const v of [21, 20, 21]) {
      w.setValue(v);
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(values()).toEqual([21, 20, 21]);
    rejecters[0](new Error('x'));
    await vi.advanceTimersByTimeAsync(0);
    w.setValue(20); // the second 21 is still out: 20 differs from the base
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([21, 20, 21, 20]);
    w.dispose();
  });
});

describe('a failed call leaves the display on the newest send (BH-B 1)', () => {
  it('21, 20, 21 out, the FIRST 21 fails late: 21 stays shown, HA reports 21, nothing falls back to 20', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { w, values, answer, rejecters, resolvers, report } = setup();
    answer.mode = 'pending';
    for (const v of [21, 20, 21]) {
      w.setValue(v);
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(values()).toEqual([21, 20, 21]);
    rejecters[0](new Error('x'));
    await vi.advanceTimersByTimeAsync(0);
    expect(w.value).toBe(21);
    resolvers[1]();
    resolvers[2]();
    report('21');
    await vi.advanceTimersByTimeAsync(9000);
    expect(w.value).toBe(21);
    w.dispose();
  });
});

describe('batched echoes (RC4 2): an echo of the newest send ends the older holds', () => {
  it('25, 30, 25 sent, 25 reported once: nothing held, an external change shows at once', async () => {
    const { w, values, report } = setup('20', undefined, { hold: 60 });
    for (const v of [25, 30, 25]) {
      w.setValue(v);
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(values()).toEqual([25, 30, 25]);
    report('25');
    expect(w.inflight).toEqual({});
    report('40');
    expect(w.value).toBe(40);
    w.dispose();
  });
});

describe('overlapping and cancelled gestures (RC4 3)', () => {
  it('two gestures: throttle until both end, then the final write and debounce', async () => {
    const { w, values } = setup();
    w.gestureStart();
    w.gestureStart();
    w.setValue(30);
    w.gestureEnd();
    expect([w.gesturing, w.schedule]).toEqual([true, throttleWrites(300)]);
    await vi.advanceTimersByTimeAsync(100);
    w.setValue(35);
    w.gestureEnd();
    await vi.advanceTimersByTimeAsync(0);
    expect([w.gesturing, w.schedule]).toEqual([false, debounceWrites(500)]);
    expect(values()).toEqual([30, 35]);
    w.gestureEnd(); // an extra end changes nothing
    w.gestureStart();
    expect(w.schedule).toEqual(throttleWrites(300));
    w.gestureEnd();
    expect(w.schedule).toEqual(debounceWrites(500));
    w.dispose();
  });

  it('a cancelled gesture ends with gestureEnd too: the debounce is back for the next steps', async () => {
    const { w, values, report } = setup();
    w.gestureStart();
    w.setValue(30);
    w.gestureEnd(); // the slider's onEnd(null) after a pointer cancel
    report('30');
    expect(w.schedule).toEqual(debounceWrites(500));
    w.step(1);
    w.step(1);
    await vi.advanceTimersByTimeAsync(499);
    expect(values()).toEqual([30]);
    await vi.advanceTimersByTimeAsync(1);
    expect(values()).toEqual([30, 32]);
    w.dispose();
  });
});

describe('never a non-finite or out-of-range value', () => {
  it('setValue snaps and clamps; a non-finite value sets nothing', async () => {
    const { w, values } = setup('20', { min: 0, max: 50, step: 0.5 });
    expect(w.setValue(20.6)).toBe(20.5);
    expect(w.setValue(NaN)).toBeNull();
    expect(w.setValue(Infinity)).toBeNull();
    expect(w.value).toBe(20.5);
    await vi.advanceTimersByTimeAsync(500);
    expect(w.setValue(999)).toBe(50);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([20.5, 50]);
    w.dispose();
  });

  it('the range at send time wins: a max lowered while pending clamps the sent value', async () => {
    const { w, values, report } = setup('20', { min: 0, max: 100, step: 1 });
    w.setValue(80);
    report('20', { min: 0, max: 50, step: 1 });
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([50]);
    w.dispose();
  });

  it('a broken range (max below min) sends nothing', async () => {
    const { w, calls } = setup('5', { min: 10, max: 0, step: 1 });
    expect(w.setValue(5)).toBeNull();
    w.set({ value: 5 }); // even past setValue
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([]);
    w.dispose();
  });

  it('a non-finite value set directly is never sent', async () => {
    const { w, calls } = setup();
    w.set({ value: NaN });
    await vi.advanceTimersByTimeAsync(500);
    w.set({ value: Infinity });
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([]);
    w.dispose();
  });
});

describe('a failed set_value (the EntityWriter failure path)', () => {
  it('rolls back to the HA state, sets the fixed error text for 6 s and logs one string without the message', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { w, answer, values } = setup();
    answer.mode = 'reject';
    answer.err = { code: 'home_assistant_error', message: 'Value 30.0 for number.lh_fixture_number is out of range' };
    w.step(1);
    expect(w.value).toBe(21);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual([21]);
    expect(w.inflight).toEqual({});
    expect(w.value).toBe(20);
    expect(w.error).toBe('Command failed');
    expect(errors.mock.calls).toEqual([['liquid-core: service call failed (home_assistant_error)']]);
    expect(errors.mock.calls[0]).toHaveLength(1);
    expect(String(errors.mock.calls[0][0])).not.toMatch(/out of range|lh_fixture/);
    await vi.advanceTimersByTimeAsync(5999);
    expect(w.error).toBe('Command failed');
    await vi.advanceTimersByTimeAsync(1);
    expect(w.error).toBeNull();
    w.dispose();
  });

  it('the product translator gives the text of common.commandFailed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = vi.fn((_h: HomeAssistant, key: string) => `T(${key})`);
    const { w, answer } = setup('20', undefined, { t, logLabel: 'Liquid Home' });
    answer.mode = 'reject';
    answer.err = new Error('secret');
    w.step(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(w.error).toBe('T(common.commandFailed)');
    expect(vi.mocked(console.error).mock.calls).toEqual([['Liquid Home: service call failed (Error)']]);
    w.dispose();
  });
});
