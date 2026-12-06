import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NumberWriter } from '../src/number';
import { SelectWriter } from '../src/select';
import type { HomeAssistant } from '../src/types';
import { fakeClock } from './fixtures/writes';

// Property-style replay of the equal-value skip (Liquid Home 0.7 plan 2.1.4, D-13, D-14; RC4 rounds 2 and 3). The
// model: every call gets a send id; the outstanding sends of a key are kept oldest first; HA runs calls one at a time
// in order; a report counts as the oldest outstanding send of that value (it and every older send are done); a failed
// call is dropped by its id; everything ends max(hold, 10 s) after the last send. A value is skipped only when it
// equals both the newest outstanding send (else the HA state) and the value shown (the display hold, else the HA
// state). Since HA runs calls in order, the newest outstanding send is where the entity ends up, so:
// (a) after the user's last value only that value goes out, at most once;
// (b) with no external change and no ignored command, and every failed call rejected before the user's last value,
//     HA ends on that value;
// (c) select: a pick that differs from the shown option issues a call at once;
// (d) at each failed call, with no external change and no ignored command so far and the display hold still running,
//     the value shown (the held send, else the last reported state) is the newest outstanding send when one newer
//     than the failed call is outstanding, else the last reported state (checked only when every resolved call has
//     been reported). One approved exception (RC4 2, echoEndsOlder): a report of that send's value delivered after it
//     went out already ended its hold, so the reported state shows. Every send record keeps one id per value (RFX L4).
// The fake HA delivers state snapshots, as HA's frontend does: a state change is reported at once or later (batched:
// the intermediate states are never seen), and the writer never reads HA's true state between reports. Events: user
// values (picks, steps, typed values, gestures), slow and fast HA, failures, ignored commands (the call succeeds, the
// state does not change), external changes, batched and unchanged reports, holds of 0, 2 and 10 s.

/** A small seeded PRNG (mulberry32), so a failing seed replays exactly. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Mix {
  name: string;
  pFail: number;
  pIgnore: number;
  pBatch: number;
  external: boolean;
}

const MIXES: readonly Mix[] = [
  { name: 'clean', pFail: 0, pIgnore: 0, pBatch: 0, external: false },
  { name: 'batched reports', pFail: 0, pIgnore: 0, pBatch: 0.6, external: false },
  { name: 'failures', pFail: 0.4, pIgnore: 0, pBatch: 0, external: false },
  { name: 'failures, ignored commands, external changes, batched reports', pFail: 0.2, pIgnore: 0.3, pBatch: 0.5, external: true },
];

interface Observer {
  observe(h: HomeAssistant): void;
}

interface Sim {
  /** Every call issued, with the fake clock time. */
  calls: { t: number; value: unknown }[];
  /** The calls not yet run, oldest first (HA runs them in order), with their index in `calls`. */
  outstanding: () => { value: string; index: number }[];
  /** Every snapshot delivered: its state and how many calls had been issued by then. */
  deliveries: { state: string; calls: number }[];
  /** The state of the last snapshot delivered to the writer. */
  reported: () => string;
  /** A call resolved after the last snapshot was delivered (its result may not be reported yet). */
  unreported: () => boolean;
  rejectedAt: number[];
  ignored: number;
  external: number;
  /** HA's true state. */
  truth: () => string;
  start: (w: Observer, horizon: number) => void;
}

/** A fake HA: a FIFO of calls, each run after a random delay; snapshots go to the writer at once or batched. */
function fakeHa(rnd: () => number, id: string, initial: string, attributes: Record<string, unknown>, mix: Mix, values: readonly string[]): Sim {
  let truth = initial;
  let writer: Observer | undefined;
  let last: HomeAssistant | undefined;
  const queue: { value: string; index: number; fail: boolean; ignore: boolean; resolve: () => void; reject: (e: unknown) => void }[] = [];
  let reported = initial;
  let unreported = false;
  const sim: Sim = {
    calls: [],
    outstanding: () => queue.map((c) => ({ value: c.value, index: c.index })),
    deliveries: [],
    reported: () => reported,
    unreported: () => unreported,
    rejectedAt: [],
    ignored: 0,
    external: 0,
    truth: () => truth,
    start,
  };
  let busy = false;
  const callService = (_d: string, _s: string, data: Record<string, unknown>) =>
    new Promise<void>((resolve, reject) => {
      const value = data.value ?? data.option;
      sim.calls.push({ t: Date.now(), value });
      queue.push({ value: String(value), index: sim.calls.length - 1, fail: rnd() < mix.pFail, ignore: rnd() < mix.pIgnore, resolve, reject });
      pump();
    });
  const deliver = () => {
    reported = truth;
    unreported = false;
    sim.deliveries.push({ state: truth, calls: sim.calls.length });
    last = { states: { [id]: { entity_id: id, state: truth, attributes } }, entities: {}, callService } as unknown as HomeAssistant;
    writer?.observe(last);
  };
  /** A state change: reported at once, or later as one snapshot of whatever the state is then. */
  const changed = () => {
    if (rnd() < mix.pBatch) setTimeout(deliver, Math.floor(rnd() * 1500));
    else deliver();
  };
  function pump(): void {
    if (busy || !queue.length) return;
    busy = true;
    setTimeout(
      () => {
        const c = queue.shift()!;
        busy = false;
        if (c.fail) {
          sim.rejectedAt.push(Date.now());
          c.reject(Object.assign(new Error('sim'), { code: 'sim' }));
        } else {
          unreported = true;
          if (c.ignore) sim.ignored++;
          else if (truth !== c.value) {
            truth = c.value;
            changed();
          }
          c.resolve();
        }
        pump();
      },
      Math.floor(rnd() * 1200),
    );
  }
  function start(w: Observer, horizon: number): void {
    writer = w;
    deliver();
    // Unchanged reports (another entity changed): the last snapshot again, never an echo.
    for (let t = 0; t < horizon; t += 50 + Math.floor(rnd() * 400)) setTimeout(() => last && w.observe(last), t);
    if (mix.external) {
      const n = 1 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        setTimeout(
          () => {
            sim.external++;
            const v = values[Math.floor(rnd() * values.length)];
            if (v !== truth) {
              truth = v;
              changed();
            }
          },
          Math.floor(rnd() * horizon),
        );
      }
    }
  }
  return sim;
}

const HOLDS = [0, 2, 10] as const;
const RUNS = 300;

beforeEach(() => {
  fakeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // A throttled send HA has not answered within the send timeout: the queue's one fixed warning.
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The user's last value: when it was set, the value, and how many calls had been issued just before. */
interface Last {
  t: number;
  value: unknown;
  n: number;
}

/** Checks (a) and (b) for one run; returns whether (b) applied. */
function check(seed: number, sim: Sim, last: Last, expected: (v: unknown) => string): boolean {
  const after = sim.calls.slice(last.n);
  for (const c of after) expect(c.value, `seed ${seed}: call after the last value`).toEqual(last.value);
  expect(after.length, `seed ${seed}: calls after the last value`).toBeLessThanOrEqual(1);
  const applies = !sim.ignored && !sim.external && sim.rejectedAt.every((t) => t < last.t);
  if (applies) expect(sim.truth(), `seed ${seed}: HA's final state`).toBe(expected(last.value));
  return applies;
}

/** A writer whose rollback hook reports each failed call to the test, after the base rollback ran. */
class CheckedSelect extends SelectWriter {
  onRollback?: () => void;
  protected override rollback(failed: Record<string, unknown>[]): void {
    super.rollback(failed);
    this.onRollback?.();
  }
}
class CheckedNumber extends NumberWriter {
  onRollback?: () => void;
  protected override rollback(failed: Record<string, unknown>[]): void {
    super.rollback(failed);
    this.onRollback?.();
  }
}

/**
 * Checks (d) at one failed call; returns whether the shown value was compared. It runs inside the writer's catch, where
 * a throw would be lost, so a broken rule is pushed to `broken` and the test asserts that list.
 */
function checkRollback(seed: number, sim: Sim, w: CheckedSelect | CheckedNumber, hold: number, key: 'option' | 'value', broken: string[]): boolean {
  const records = (w as unknown as { sent: Map<string, { values: unknown[]; ids?: number[] }> }).sent;
  for (const [k, r] of records) if (r.ids?.length !== r.values.length) broken.push(`seed ${seed}: ${k} has ${r.ids?.length} ids for ${r.values.length} values`);
  if (sim.ignored || sim.external) return false;
  const lastSend = sim.calls[sim.calls.length - 1]?.t ?? -Infinity;
  // The display hold restarts with each send; once it ran out the newest send is no longer shown.
  if (!(Date.now() - lastSend < hold * 1000)) return false;
  const newest = sim.outstanding().at(-1);
  if (!newest && sim.unreported()) return false;
  const echoed = !!newest && sim.deliveries.some((d) => d.calls > newest.index && d.state === newest.value);
  const expected = newest && !echoed ? newest.value : sim.reported();
  const held = (w.inflight as unknown as Record<string, unknown>)[key];
  const shown = held === undefined ? sim.reported() : String(held);
  if (shown !== expected) broken.push(`seed ${seed} at ${Date.now()} ms: shows ${shown}, expected ${expected}`);
  return true;
}

/** (b) must apply to every run of a mix without failures, ignored commands or external changes. */
function expectApplied(mix: Mix, applied: number): void {
  if (!mix.pFail && !mix.pIgnore && !mix.external) expect(applied).toBe(RUNS);
  else if (!mix.pIgnore && !mix.external) expect(applied).toBeGreaterThan(RUNS / 10);
}

/** (d) must compare the shown value at many failed calls of a mix with failures and nothing else in the way. */
function expectCompared(mix: Mix, compared: number): void {
  if (mix.pFail && !mix.pIgnore && !mix.external) expect(compared).toBeGreaterThan(RUNS / 10);
}

describe('skip model: SelectWriter', () => {
  const ID = 'select.lh_fixture_model';
  const OPTIONS = ['a', 'b', 'c'];

  MIXES.forEach((mix, m) => {
    it(`${RUNS} random runs: ${mix.name}`, async () => {
      let applied = 0;
      let compared = 0;
      const broken: string[] = [];
      for (let seed = 1; seed <= RUNS; seed++) {
        const rnd = prng(seed * 7919 + m);
        const sim = fakeHa(rnd, ID, 'a', { options: OPTIONS }, mix, OPTIONS);
        const hold = HOLDS[seed % HOLDS.length];
        const w = new CheckedSelect(ID, { hold });
        w.onRollback = () => void (checkRollback(seed, sim, w, hold, 'option', broken) && compared++);
        sim.start(w, 6000);
        let last: Last = { t: 0, value: 'a', n: 0 };
        const picks = 2 + Math.floor(rnd() * 10);
        for (let i = 0; i < picks; i++) {
          await vi.advanceTimersByTimeAsync(Math.floor(rnd() * 400));
          const option = OPTIONS[Math.floor(rnd() * OPTIONS.length)];
          const shown = w.option;
          last = { t: Date.now(), value: option, n: sim.calls.length };
          w.select(option);
          // (c): a pick that differs from what the tile shows is sent at once.
          if (option !== shown) expect(sim.calls.length, `seed ${seed}: pick ${option} over shown ${shown}`).toBe(last.n + 1);
        }
        await vi.advanceTimersByTimeAsync(20_000);
        if (check(seed, sim, last, String)) applied++;
        w.dispose();
      }
      expectApplied(mix, applied);
      expect(broken).toEqual([]);
      expectCompared(mix, compared);
    });
  });
});

describe('skip model: NumberWriter', () => {
  const ID = 'number.lh_fixture_model';
  const ATTRS = { min: 0, max: 6, step: 1 };
  const VALUES = ['0', '1', '2', '3', '4', '5', '6'];

  MIXES.forEach((mix, m) => {
    it(`${RUNS} random runs of steps, values and gestures: ${mix.name}`, async () => {
      let applied = 0;
      let compared = 0;
      const broken: string[] = [];
      for (let seed = 1; seed <= RUNS; seed++) {
        const rnd = prng(seed * 104729 + m);
        const sim = fakeHa(rnd, ID, '3', ATTRS, mix, VALUES);
        const hold = HOLDS[seed % HOLDS.length];
        const w = new CheckedNumber(ID, { hold });
        w.onRollback = () => void (checkRollback(seed, sim, w, hold, 'value', broken) && compared++);
        sim.start(w, 8000);
        let last: Last | undefined;
        /** Runs one user action; a value it sets becomes the last value. */
        const act = (fn: () => number | null) => {
          const n = sim.calls.length;
          const v = fn();
          if (v !== null) last = { t: Date.now(), value: v, n };
        };
        const actions = 2 + Math.floor(rnd() * 8);
        for (let i = 0; i < actions; i++) {
          await vi.advanceTimersByTimeAsync(Math.floor(rnd() * 400));
          const r = rnd();
          if (r < 0.4) {
            const dir = rnd() < 0.5 ? -1 : 1;
            act(() => w.step(dir));
          } else if (r < 0.7) {
            const v = Math.floor(rnd() * 7);
            act(() => w.setValue(v));
          } else {
            // A gesture: a few moves 50 ms apart, then the release.
            w.gestureStart();
            const moves = 1 + Math.floor(rnd() * 5);
            for (let k = 0; k < moves; k++) {
              const v = rnd() * 6;
              act(() => w.setValue(v));
              await vi.advanceTimersByTimeAsync(50);
            }
            w.gestureEnd();
          }
        }
        await vi.advanceTimersByTimeAsync(20_000);
        if (!last || check(seed, sim, last, (v) => String(v))) applied++;
        w.dispose();
      }
      expectApplied(mix, applied);
      expect(broken).toEqual([]);
      expectCompared(mix, compared);
    });
  });
});
