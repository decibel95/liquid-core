import type { ServiceRef } from './actions';
import { num } from './i18n';
import { NUMBER } from './tokens';
import type { HassEntity, HomeAssistant } from './types';
import { EntityWriter, type WriterOptions } from './writer';
import { debounceWrites, throttleWrites, type WriteCall } from './write-queue';

/** A number or input_number entity's range, from its attributes with HA's defaults when missing. */
export interface NumberRange {
  min: number;
  max: number;
  step: number;
  unit?: string;
  mode: 'auto' | 'box' | 'slider';
}

/** HA's NumberEntity defaults (DEFAULT_MIN_VALUE, DEFAULT_MAX_VALUE, DEFAULT_STEP). */
const DEFAULT_RANGE = { min: 0, max: 100, step: 1 } as const;
/** The decimals a number is ever shown or rounded with (Intl's limit). */
const MAX_DECIMALS = 20;

/** A finite number from an attribute value (a number, or a numeric string), else undefined. */
function finite(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** The number a state string holds (`'20.5'`), else undefined (`unknown`, `unavailable`, empty). */
function stateNumber(s: HassEntity): number | undefined {
  return typeof s.state === 'string' ? finite(s.state) : undefined;
}

/**
 * The range of `stateObj` (plan 2.1.4): `min`, `max`, `step`, `unit_of_measurement` and `mode` from its attributes, HA's
 * defaults (0, 100, 1, `auto`) for a missing or unusable value; a step of 0 or below is 1.
 */
export function numberRange(stateObj: HassEntity): NumberRange {
  const a = stateObj.attributes ?? {};
  const step = finite(a.step);
  const unit = a.unit_of_measurement;
  const mode = a.mode;
  return {
    min: finite(a.min) ?? DEFAULT_RANGE.min,
    max: finite(a.max) ?? DEFAULT_RANGE.max,
    step: step !== undefined && step > 0 ? step : DEFAULT_RANGE.step,
    ...(typeof unit === 'string' && unit ? { unit } : {}),
    mode: mode === 'box' || mode === 'slider' ? mode : 'auto',
  };
}

/** The decimals of `step` (0.1 gives 1, 0.25 gives 2, 1e-7 gives 7, 5 gives 0); 0 for a non-finite value. */
export function stepDecimals(step: number): number {
  if (!Number.isFinite(step)) return 0;
  const [mantissa, exp] = String(Math.abs(step)).toLowerCase().split('e');
  const frac = mantissa.split('.')[1]?.length ?? 0;
  return Math.min(MAX_DECIMALS, Math.max(0, frac - (exp ? Number(exp) : 0)));
}

/**
 * Snap and clamp before every write (P6-TOK-18): `min + round((v - min) / step) x step`, rounded to the step decimals
 * (no 0.30000000000000004), then clamped to [min, max]. The rounding also keeps the decimals of `min` (min 0.5, step 1
 * gives 1.5, not 2). NaN for a non-finite value or range, a step of 0 or below, or max below min: such a value is never
 * sent.
 */
export function snapClamp(value: number, range: Pick<NumberRange, 'min' | 'max' | 'step'>): number {
  const { min, max, step } = range;
  if (![value, min, max, step].every(Number.isFinite) || step <= 0 || max < min) return NaN;
  const snapped = min + Math.round((value - min) / step) * step;
  // + 0: a rounded -0 is 0.
  const rounded = Number(snapped.toFixed(Math.max(stepDecimals(step), stepDecimals(min)))) + 0;
  return Math.min(max, Math.max(min, rounded));
}

/**
 * The decimals the number in a state string needs, trailing zeros ignored (`'20.50'` gives 1, `'42.0'` gives 0,
 * `'19.25'` gives 2): the decimals of `Number(state)`, as the prototype's `decOf(parseFloat(state))`. 0 for anything
 * that is not a number.
 */
function stateDecimals(state: unknown): number {
  const n = finite(state);
  return typeof state === 'string' && n !== undefined ? stepDecimals(n) : 0;
}

/**
 * The decimals a number is shown with (P6-CHO-10 A): the registry `display_precision` when set (the Liquid Home sensor
 * precedent), else the step decimals, never fewer than the state number needs (trailing zeros in the state string do
 * not count: `'42.0'` at step 1 shows 42, at step 0.5 still 42.0 from the step).
 */
export function numberDecimals(hass: HomeAssistant | undefined, stateObj: HassEntity, step: number): number {
  const dp = hass?.entities?.[stateObj.entity_id]?.display_precision;
  if (typeof dp === 'number' && Number.isInteger(dp) && dp >= 0 && dp <= MAX_DECIMALS) return dp;
  return Math.max(stepDecimals(step), stateDecimals(stateObj.state));
}

/** `value` in the user's number format with numberDecimals(), the unit after a space ("21.5 °C", "40"). */
export function formatNumber(hass: HomeAssistant | undefined, stateObj: HassEntity, value: number): string {
  const range = numberRange(stateObj);
  // + 0: -0 shows as 0.
  const text = num(hass, value + 0, numberDecimals(hass, stateObj, range.step));
  return range.unit ? `${text} ${range.unit}` : text;
}

/**
 * True when the range has more than NUMBER.maxSliderSteps steps, `(max - min) / step > 10,000` (GD7-5): the editor
 * hides the slider and the thin bar, the tile keeps its steps. Also true when the count is not a finite number.
 */
export function isHugeRange(range: Pick<NumberRange, 'min' | 'max' | 'step'>): boolean {
  const steps = (range.max - range.min) / range.step;
  return !Number.isFinite(steps) || steps > NUMBER.maxSliderSteps;
}

/** The set_value service of `entityId` and its data field: `number.set_value` or `input_number.set_value`, `value`. */
export function numberService(entityId: string): ServiceRef & { field: 'value' } {
  return { domain: entityId.split('.', 1)[0] === 'input_number' ? 'input_number' : 'number', service: 'set_value', field: 'value' };
}

/** The patch a NumberWriter coalesces. */
export interface NumberPatch {
  value: number;
}

/** What a product passes to a NumberWriter (the rest is fixed by plan 2.1.4). */
export type NumberWriterOptions = Pick<WriterOptions<NumberPatch, never>, 'hold' | 't' | 'errorKey' | 'logLabel'>;

/** GD7-1: steps coalesce into one set_value this long after the last one. */
const STEP_DEBOUNCE_MS = 500;
/** GD5: a slider gesture writes at most once per this window, leading edge, plus a final write. */
const GESTURE_THROTTLE_MS = 300;

/** Equal numbers, allowing the last bit of float noise (20.1 reported as 20.100000000000001). */
function sameNumber(a: unknown, b: unknown): boolean {
  if (typeof a !== 'number' || typeof b !== 'number') return Object.is(a, b);
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
}

/**
 * The call for a coalesced change: the value snapped and clamped to the entity's range as it is now, dropped when it
 * is not a finite number inside the range, or when it equals both the effective value (plan input 4 as D-13 reads
 * it: the newest outstanding send in the writer's echo record, `unechoed`, which a short or zero hold does not end,
 * else the entity's state) and the value shown now (the display hold, `baseline`, else the entity's state). The second
 * condition: a value that differs from what the tile shows is always sent, also while an ignored command is still in
 * the record (RC4 round 3).
 */
function buildNumberCall(change: NumberPatch, entity: HassEntity, baseline: NumberPatch, unechoed?: { value: unknown }): WriteCall<NumberPatch>[] {
  const range = numberRange(entity);
  const value = snapClamp(change.value, range);
  if (!Number.isFinite(value) || value < range.min || value > range.max) return [];
  const base = unechoed ? unechoed.value : stateNumber(entity);
  const shown = 'value' in baseline ? baseline.value : stateNumber(entity);
  if (sameNumber(value, base) && sameNumber(value, shown)) return [];
  const ref = numberService(entity.entity_id);
  return [{ domain: ref.domain, service: ref.service, data: { entity_id: entity.entity_id, [ref.field]: value } }];
}

/**
 * The number writer (plan 2.1.4, D-13; GD7-1, GD7-3, GD5). One per entity (WriterRegistry), shared by the tile, the
 * badge and the sheet.
 *
 * - Steps (step(), setValue() outside a gesture) coalesce into one `set_value` 500 ms after the last one; the shown
 *   value (`value`) moves at once. A held key's repeats are steps, so a burst writes once.
 * - A slider gesture (gestureStart() to gestureEnd()) writes on throttleWrites(300): the first change at once, then at
 *   most one per window with the latest value, and the final value at once when the last gesture ends; the debounce
 *   is then back. Gestures are counted (two cards may overlap); every gestureStart() needs one gestureEnd(), also
 *   for a cancelled gesture (pointer cancel, the slider's onEnd(null), the card leaving mid-drag).
 *   The gesture needs no lease hold (throttle sends while not held); a card that holds anyway ends its hold after or
 *   before gestureEnd(), either way the final value goes out once.
 * - Every value is snapped and clamped (snapClamp) when set and again against the range at send time; a non-finite or
 *   out-of-range value is never sent.
 * - Effective value: the newest outstanding send in the echo record (an echo ends the oldest outstanding send of that
 *   value and every older one; a failed call ends its own send; all end 10 s, or the hold when longer, after the last
 *   send; a short or zero write_hold does not end it), else the HA state. A
 *   send equal to it is skipped, so a drag that never leaves its snapped start value
 *   writes nothing, a step burst back to the held value writes nothing, and a drag out and back before the echo writes
 *   the start value as its final write (the held value is then the one sent on the way out).
 * - GD7-3: while a change is pending or held, an external state change does not move `value`; after the write's echo
 *   (or the hold's expiry) it follows HA again. An echo of the newest send ends the hold of older sends too.
 * - A failed call logs one fixed line, rolls back to the HA state (or an earlier held send) and sets `error` to the
 *   fixed `errorKey` text (default `common.commandFailed`, "Command failed" without `t`) for 6 s.
 */
export class NumberWriter extends EntityWriter<NumberPatch> {
  /** Gestures running (gestureStart() calls not yet ended). */
  private gestures = 0;

  constructor(entityId: string, opts: NumberWriterOptions = {}) {
    // build() reads the writer's echo base; the writer exists only after super(), so build reads it through `self`.
    const self: { w?: NumberWriter } = {};
    super(entityId, {
      ...opts,
      stateOf: (e, key) => (key === 'value' ? stateNumber(e) : e.attributes[key]),
      matches: (_key, actual, sent) => sameNumber(actual, sent),
      build: (change, entity, baseline) => buildNumberCall(change, entity, baseline, self.w?.unechoed('value')),
      schedule: debounceWrites(STEP_DEBOUNCE_MS),
    });
    self.w = this;
    this.trackEchoes = true;
    this.echoEndsOlder = true;
  }

  /** The value to show: the pending change, else the held send, else the HA state; undefined when there is none. */
  get value(): number | undefined {
    const local = this.local.value;
    if (typeof local === 'number') return local;
    const s = this.entity();
    return s ? stateNumber(s) : undefined;
  }

  /** True while a slider gesture runs (a gestureStart() not yet ended). */
  get gesturing(): boolean {
    return this.gestures > 0;
  }

  /**
   * Set the value (a slider move, a typed value). Snapped and clamped to the entity's range; returns the value set, or
   * null when there is no entity or the value is not a finite number (nothing is set then).
   */
  setValue(value: number): number | null {
    const s = this.entity();
    if (!s || !Number.isFinite(value)) return null;
    const v = snapClamp(value, numberRange(s));
    if (!Number.isFinite(v)) return null;
    this.set({ value: v });
    return v;
  }

  /**
   * One step down (-1) or up (1) from the shown value, snapped and clamped. Returns the new value, or null when there is
   * nothing to step from or the step changes nothing (at the end of the range); nothing is set then.
   */
  step(dir: 1 | -1): number | null {
    const s = this.entity();
    const base = this.value;
    if (!s || base === undefined) return null;
    const range = numberRange(s);
    const v = snapClamp(base + dir * range.step, range);
    if (!Number.isFinite(v) || sameNumber(v, base)) return null;
    this.set({ value: v });
    return v;
  }

  /** A slider gesture starts: throttled writes (300 ms, leading edge) until every started gesture has ended. */
  gestureStart(): void {
    if (this.gestures++ === 0) this.schedule = throttleWrites(GESTURE_THROTTLE_MS);
  }

  /**
   * A slider gesture ends; call it for a cancelled gesture too. When it was the last one, the pending value goes out at
   * once (after a send still in flight) and steps are debounced again; while another gesture runs, the throttle goes on.
   * An end without a start does nothing.
   */
  gestureEnd(): void {
    if (this.gestures === 0 || --this.gestures > 0) return;
    if (this.queue.isPending) void this.queue.flush();
    this.schedule = debounceWrites(STEP_DEBOUNCE_MS);
  }
}
