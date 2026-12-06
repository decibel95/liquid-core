import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SelectWriter } from '../src/select';
import { EntityWriter } from '../src/writer';
import type { HassEntity, HomeAssistant } from '../src/types';
import { climateOptions, climateStates, fakeClock, makeHass, type Optimistic } from './fixtures/writes';

// The select writer (Liquid Home 0.7 plan 2.1.4, D-14; GD7-9): optimistic, raw option, silent revert, equal-option
// skip against the effective option.

const ID = 'select.speed';
const OPTIONS = ['light_speed', 'ridiculous_speed', 'ludicrous_speed'];
type Call = [string, string, Record<string, unknown>];

function setup(state = 'light_speed', id = ID) {
  const calls: Call[] = [];
  const answer: { mode: 'ok' | 'reject'; err?: unknown } = { mode: 'ok' };
  const states: Record<string, HassEntity> = { [id]: { entity_id: id, state, attributes: { options: OPTIONS } } };
  const hass = {
    states,
    entities: {},
    callService: vi.fn((domain: string, service: string, data: Record<string, unknown>) => {
      calls.push([domain, service, data]);
      return answer.mode === 'reject' ? Promise.reject(answer.err) : Promise.resolve();
    }),
  } as unknown as HomeAssistant;
  const w = new SelectWriter(id);
  w.observe(hass);
  const report = (s: string) => {
    states[id] = { entity_id: id, state: s, attributes: { options: OPTIONS } };
    w.observe(hass);
  };
  const sent = () => calls.map((c) => c[2].option);
  return { w, calls, sent, report, answer };
}

beforeEach(() => fakeClock());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('optimistic pick, raw option', () => {
  it('sends the raw option at once and shows the pick until the echo', async () => {
    const { w, calls, report } = setup();
    w.select('ludicrous_speed');
    expect(calls).toEqual([['select', 'select_option', { entity_id: ID, option: 'ludicrous_speed' }]]);
    expect(w.option).toBe('ludicrous_speed');
    await vi.advanceTimersByTimeAsync(0);
    expect(w.option).toBe('ludicrous_speed');
    report('ludicrous_speed');
    expect(w.inflight).toEqual({});
    expect(w.option).toBe('ludicrous_speed');
    w.dispose();
  });

  it('input_select goes to input_select.select_option', () => {
    const { w, calls } = setup('Home', 'input_select.lh_fixture_mode');
    w.select('ridiculous_speed');
    expect(calls).toEqual([['input_select', 'select_option', { entity_id: 'input_select.lh_fixture_mode', option: 'ridiculous_speed' }]]);
    w.dispose();
  });

  it('an option the entity does not list is never sent', async () => {
    const { w, calls } = setup();
    w.select('Light speed'); // a label, not an option
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([]);
    expect(w.option).toBe('light_speed');
    w.dispose();
  });

  it('without an echo the hold expires and HA leads again', async () => {
    const { w } = setup();
    w.hold = 2;
    w.select('ludicrous_speed');
    await vi.advanceTimersByTimeAsync(1999);
    expect(w.option).toBe('ludicrous_speed');
    await vi.advanceTimersByTimeAsync(1);
    expect(w.option).toBe('light_speed');
    w.dispose();
  });
});

describe('equal-option skip against the effective option (D-14)', () => {
  it('a pick equal to the HA state with nothing held sends nothing', async () => {
    const { w, calls } = setup();
    w.select('light_speed');
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([]);
    w.dispose();
  });

  it('the race case: pick B then back to A before the echo sends A', async () => {
    const { w, sent, report } = setup('light_speed');
    w.select('ridiculous_speed');
    w.select('light_speed');
    await vi.advanceTimersByTimeAsync(0);
    expect(sent()).toEqual(['ridiculous_speed', 'light_speed']);
    expect(w.option).toBe('light_speed');
    report('ridiculous_speed'); // B's echo: A is still held
    expect(w.option).toBe('light_speed');
    report('light_speed');
    expect([w.option, w.inflight]).toEqual(['light_speed', {}]);
    w.dispose();
  });

  it('a pick equal to the held option sends nothing', async () => {
    const { w, sent } = setup();
    w.select('ridiculous_speed');
    w.select('ridiculous_speed');
    await vi.advanceTimersByTimeAsync(0);
    expect(sent()).toEqual(['ridiculous_speed']);
    w.dispose();
  });
});

describe('write_hold shorter than the echo (RC4 1)', () => {
  for (const hold of [0, undefined]) {
    it(`hold ${hold ?? 'default'}: pick B, answered without an echo, then A sends ['B', 'A']`, async () => {
      const { w, sent } = setup('light_speed');
      if (hold !== undefined) w.hold = hold;
      w.select('ridiculous_speed');
      await vi.advanceTimersByTimeAsync(5);
      w.select('light_speed');
      await vi.advanceTimersByTimeAsync(0);
      expect(sent()).toEqual(['ridiculous_speed', 'light_speed']);
      w.dispose();
    });
  }

  it('default hold: picking the unechoed option again, still shown, sends nothing; after its echo the HA state is the base', async () => {
    const { w, sent, report } = setup('light_speed');
    w.select('ridiculous_speed');
    await vi.advanceTimersByTimeAsync(5);
    w.select('ridiculous_speed');
    expect(sent()).toEqual(['ridiculous_speed']);
    report('ridiculous_speed');
    w.select('ridiculous_speed');
    w.select('light_speed');
    expect(sent()).toEqual(['ridiculous_speed', 'light_speed']);
    w.dispose();
  });

  for (const [hold, at] of [
    [0, 1000],
    [2, 3000],
  ] as const) {
    it(`RC4 round 3: hold ${hold}, the device ignores B, the tile shows A at ${at / 1000} s: picking B again sends B`, async () => {
      const { w, sent } = setup('light_speed');
      w.hold = hold;
      w.select('ridiculous_speed');
      await vi.advanceTimersByTimeAsync(at);
      expect(w.option).toBe('light_speed');
      w.select('ridiculous_speed');
      expect(sent()).toEqual(['ridiculous_speed', 'ridiculous_speed']);
      w.dispose();
    });
  }
});

describe('the echo record (RC4 round 2): an echo is the oldest outstanding pick of that option', () => {
  it("B, A, B picked, HA reports B (the first call) then A: picking A sends A, HA ends on A", async () => {
    const { w, sent, report } = setup('light_speed');
    w.select('ridiculous_speed');
    w.select('light_speed');
    w.select('ridiculous_speed');
    report('ridiculous_speed');
    report('light_speed');
    w.select('light_speed');
    expect(sent()).toEqual(['ridiculous_speed', 'light_speed', 'ridiculous_speed', 'light_speed']);
    w.dispose();
  });
});

describe('a failed call leaves the display on the newest pick (BH-B 1)', () => {
  it('B, A, B picked, the FIRST B fails late: B stays shown, HA reports B, nothing falls back to A', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const states: Record<string, HassEntity> = { [ID]: { entity_id: ID, state: 'light_speed', attributes: { options: OPTIONS } } };
    const rejecters: ((err: unknown) => void)[] = [];
    const resolvers: (() => void)[] = [];
    const hass = {
      states,
      entities: {},
      callService: () =>
        new Promise<void>((res, rej) => {
          resolvers.push(res);
          rejecters.push(rej);
        }),
    } as unknown as HomeAssistant;
    const w = new SelectWriter(ID);
    w.observe(hass);
    for (const o of ['ridiculous_speed', 'light_speed', 'ridiculous_speed']) {
      w.select(o);
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(rejecters).toHaveLength(3);
    rejecters[0]({ code: 'home_assistant_error' });
    await vi.advanceTimersByTimeAsync(0);
    expect(w.option).toBe('ridiculous_speed');
    resolvers[1]();
    resolvers[2]();
    states[ID] = { entity_id: ID, state: 'ridiculous_speed', attributes: { options: OPTIONS } };
    w.observe(hass);
    await vi.advanceTimersByTimeAsync(9000);
    expect(w.option).toBe('ridiculous_speed');
    w.dispose();
  });
});

describe('batched echoes (RC4 2)', () => {
  it('B, A, B picked, B reported once: nothing stays held, an external change shows at once', async () => {
    const { w, sent, report } = setup('light_speed');
    w.select('ridiculous_speed');
    w.select('light_speed');
    w.select('ridiculous_speed');
    expect(sent()).toEqual(['ridiculous_speed', 'light_speed', 'ridiculous_speed']);
    report('ridiculous_speed');
    expect(w.inflight).toEqual({});
    report('ludicrous_speed');
    expect(w.option).toBe('ludicrous_speed');
    w.dispose();
  });
});

describe('silent revert (GD7-9)', () => {
  it('a rejected pick rolls back with error still null and one console string', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { w, answer, sent } = setup();
    answer.mode = 'reject';
    answer.err = Object.assign(new Error('Option ludicrous_speed is not valid'), { code: 'service_validation_error' });
    w.select('ludicrous_speed');
    expect(w.option).toBe('ludicrous_speed');
    await vi.advanceTimersByTimeAsync(0);
    expect(sent()).toEqual(['ludicrous_speed']);
    expect(w.option).toBe('light_speed');
    expect(w.inflight).toEqual({});
    expect(w.error).toBeNull();
    expect(errors.mock.calls).toEqual([['liquid-core: service call failed (service_validation_error)']]);
    expect(errors.mock.calls[0]).toHaveLength(1);
    expect(String(errors.mock.calls[0][0])).not.toContain('not valid');
    await vi.advanceTimersByTimeAsync(7000);
    expect(w.error).toBeNull();
    w.dispose();
  });

  it('a rejected second pick returns to the first, still held', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { w, answer } = setup();
    w.select('ridiculous_speed');
    await vi.advanceTimersByTimeAsync(0);
    answer.mode = 'reject';
    answer.err = new Error('x');
    w.select('ludicrous_speed');
    await vi.advanceTimersByTimeAsync(0);
    expect([w.option, w.error]).toEqual(['ridiculous_speed', null]);
    w.dispose();
  });

  it('the default is unchanged for every other writer: a failure still sets the fixed error text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const w = new EntityWriter<Optimistic>('climate.keuken_airco', climateOptions);
    w.hass = makeHass(climateStates(), () => Promise.reject(new Error('x')));
    w.set({ temperature: 22 });
    await vi.advanceTimersByTimeAsync(1500);
    expect(w.error).toBe('Command failed');
    w.dispose();
  });
});
