import { describe, expect, it } from 'vitest';
import { formatNumber, isHugeRange, numberDecimals, numberRange, numberService, snapClamp, stepDecimals } from '../src/number';
import { NUMBER } from '../src/tokens';
import type { HassEntity, HomeAssistant } from '../src/types';

const ent = (state: string, attributes: Record<string, unknown> = {}, entity_id = 'number.lh_fixture_number'): HassEntity => ({ entity_id, state, attributes });
const hassWith = (over: Partial<HomeAssistant> = {}) =>
  ({ states: {}, entities: {}, language: 'en', locale: { language: 'en', number_format: 'language' }, callService: () => undefined, ...over }) as unknown as HomeAssistant;

describe('numberRange', () => {
  it('reads min, max, step, unit and mode from the attributes', () => {
    expect(numberRange(ent('21', { min: 5, max: 35, step: 0.5, unit_of_measurement: '°C', mode: 'slider' }))).toEqual({ min: 5, max: 35, step: 0.5, unit: '°C', mode: 'slider' });
    expect(numberRange(ent('2', { min: 0, max: 10, step: 1, mode: 'box' }))).toEqual({ min: 0, max: 10, step: 1, mode: 'box' });
  });

  it("HA's defaults for missing or unusable values: 0, 100, 1, auto, no unit", () => {
    expect(numberRange(ent('1'))).toEqual({ min: 0, max: 100, step: 1, mode: 'auto' });
    expect(numberRange(ent('1', { min: 'x', max: null, step: 0, unit_of_measurement: '', mode: 'dial' }))).toEqual({ min: 0, max: 100, step: 1, mode: 'auto' });
    expect(numberRange(ent('1', { step: -2 })).step).toBe(1);
    expect(numberRange(ent('1', { min: Infinity, max: NaN })).min).toBe(0);
  });

  it('numeric strings count', () => {
    expect(numberRange(ent('1', { min: '1', max: '9', step: '0.25' }))).toMatchObject({ min: 1, max: 9, step: 0.25 });
  });
});

describe('stepDecimals', () => {
  it('counts the decimals of the step, also in exponent notation', () => {
    expect([1, 5, 10, 0.1, 0.25, 0.001, 1e-7, 1.5e-7, 2.5, 1e21].map(stepDecimals)).toEqual([0, 0, 0, 1, 2, 3, 7, 8, 1, 0]);
    expect([NaN, Infinity].map(stepDecimals)).toEqual([0, 0]);
  });
});

describe('snapClamp (P6-TOK-18)', () => {
  const r = { min: 0, max: 1, step: 0.1 };

  it('snaps to the step from min, rounded to the step decimals: no 0.30000000000000004', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(snapClamp(0.1 + 0.2, r)).toBe(0.3);
    expect(snapClamp(0.34, r)).toBe(0.3);
    expect(snapClamp(0.36, r)).toBe(0.4);
    expect(snapClamp(0.7000000000000001, r)).toBe(0.7);
    for (let i = 0; i <= 10; i++) expect(String(snapClamp(i * 0.1, r))).toMatch(/^(0|1|0\.\d)$/);
  });

  it('snaps from min, not from 0: min 1, step 10 gives 1, 11, 21', () => {
    const range = { min: 1, max: 100, step: 10 };
    expect([0, 5, 6, 14, 16, 22].map((v) => snapClamp(v, range))).toEqual([1, 1, 11, 11, 21, 21]);
  });

  it('keeps the decimals of min: min 0.5, step 1 gives 1.5, not 2', () => {
    expect(snapClamp(1.4, { min: 0.5, max: 10, step: 1 })).toBe(1.5);
  });

  it('clamps after snapping to [min, max]', () => {
    expect(snapClamp(-3, r)).toBe(0);
    expect(snapClamp(7, r)).toBe(1);
    // A max off the grid is still the top: 0..10 step 3 clamps 12 to 10.
    expect(snapClamp(11, { min: 0, max: 10, step: 3 })).toBe(10);
  });

  it('negative ranges and -0', () => {
    expect(snapClamp(-0.04, { min: -1, max: 1, step: 0.1 })).toBe(0);
    expect(Object.is(snapClamp(-0.04, { min: -1, max: 1, step: 0.1 }), -0)).toBe(false);
    expect(snapClamp(-12.26, { min: -20, max: 0, step: 0.25 })).toBe(-12.25);
  });

  it('NaN (never sent) for a non-finite value, a bad step or max below min', () => {
    for (const v of [NaN, Infinity, -Infinity]) expect(snapClamp(v, r)).toBeNaN();
    expect(snapClamp(1, { min: 0, max: 10, step: 0 })).toBeNaN();
    expect(snapClamp(1, { min: 0, max: 10, step: -1 })).toBeNaN();
    expect(snapClamp(1, { min: 0, max: 10, step: NaN })).toBeNaN();
    expect(snapClamp(1, { min: 10, max: 0, step: 1 })).toBeNaN();
    expect(snapClamp(1, { min: NaN, max: 10, step: 1 })).toBeNaN();
  });
});

describe('numberDecimals (P6-CHO-10 A)', () => {
  const s = ent('21.5', { step: 0.5 });

  it('the registry display_precision wins when set', () => {
    const hass = hassWith({ entities: { [s.entity_id]: { entity_id: s.entity_id, platform: 'x', display_precision: 3 } } });
    expect(numberDecimals(hass, s, 0.5)).toBe(3);
    const zero = hassWith({ entities: { [s.entity_id]: { entity_id: s.entity_id, platform: 'x', display_precision: 0 } } });
    expect(numberDecimals(zero, ent('21.55'), 0.01)).toBe(0);
  });

  it('else the step decimals', () => {
    expect(numberDecimals(hassWith(), ent('21'), 0.25)).toBe(2);
    expect(numberDecimals(undefined, ent('21'), 1)).toBe(0);
    const unset = hassWith({ entities: { [s.entity_id]: { entity_id: s.entity_id, platform: 'x', display_precision: null } } });
    expect(numberDecimals(unset, ent('21'), 0.1)).toBe(1);
  });

  it('never fewer than the state number needs', () => {
    expect(numberDecimals(hassWith(), ent('21.55'), 0.5)).toBe(2);
    expect(numberDecimals(hassWith(), ent('20.50'), 1)).toBe(1);
    expect(numberDecimals(hassWith(), ent('unknown'), 1)).toBe(0);
    expect(numberDecimals(hassWith(), ent('1e-7'), 1)).toBe(7);
  });

  it('trailing zeros in the state string do not count', () => {
    const h = hassWith();
    expect(numberDecimals(h, ent('42.0'), 1)).toBe(0);
    expect(formatNumber(h, ent('42.0', { step: 1 }), 42)).toBe('42');
    expect(numberDecimals(h, ent('42.0'), 0.5)).toBe(1);
    expect(formatNumber(h, ent('42.0', { step: 0.5 }), 42)).toBe('42.0');
    expect(numberDecimals(h, ent('42.10'), 0.1)).toBe(1);
    expect(formatNumber(h, ent('42.10', { step: 0.1 }), 42.1)).toBe('42.1');
    expect(numberDecimals(h, ent('19.25'), 1)).toBe(2);
    expect(formatNumber(h, ent('19.25', { step: 1 }), 19.25)).toBe('19.25');
  });

  it('a negative or integer-string state', () => {
    const h = hassWith();
    expect(numberDecimals(h, ent('-3.50'), 1)).toBe(1);
    expect(formatNumber(h, ent('-3.50', { min: -10, step: 1 }), -3.5)).toBe('-3.5');
    expect(numberDecimals(h, ent('-7.00'), 1)).toBe(0);
    expect(numberDecimals(h, ent('42'), 1)).toBe(0);
    expect(numberDecimals(h, ent('42'), 0.1)).toBe(1);
    expect(formatNumber(h, ent('42', { step: 1 }), 42)).toBe('42');
  });

  it('display_precision still wins over the state number', () => {
    const id = 'number.lh_fixture_number';
    const dp = (d: number) => hassWith({ entities: { [id]: { entity_id: id, platform: 'x', display_precision: d } } });
    expect(numberDecimals(dp(2), ent('42.0'), 1)).toBe(2);
    expect(formatNumber(dp(2), ent('42.0', { step: 1 }), 42)).toBe('42.00');
    expect(numberDecimals(dp(0), ent('19.25'), 0.01)).toBe(0);
  });

  it('an unusable display_precision is ignored', () => {
    for (const dp of [-1, 1.5, 21]) {
      const hass = hassWith({ entities: { [s.entity_id]: { entity_id: s.entity_id, platform: 'x', display_precision: dp } } });
      expect(numberDecimals(hass, s, 0.5)).toBe(1);
    }
  });
});

describe('formatNumber', () => {
  it('the unit after a space, decimals from numberDecimals', () => {
    const s = ent('21.5', { step: 0.5, unit_of_measurement: '°C' });
    expect(formatNumber(hassWith(), s, 21.5)).toBe('21.5 °C');
    expect(formatNumber(hassWith(), s, 22)).toBe('22.0 °C');
    expect(formatNumber(hassWith(), ent('40', { unit_of_measurement: '%' }), 40)).toBe('40 %');
  });

  it('no unit: the number alone', () => {
    expect(formatNumber(hassWith(), ent('3', { step: 1 }), 3)).toBe('3');
  });

  it("the user's number format; never grouped; -0 is 0", () => {
    const nl = hassWith({ language: 'nl', locale: { language: 'nl', number_format: 'language' } } as Partial<HomeAssistant>);
    expect(formatNumber(nl, ent('21.5', { step: 0.5, unit_of_measurement: '°C' }), 21.5)).toBe('21,5 °C');
    expect(formatNumber(hassWith(), ent('1000', { max: 5000 }), 1000)).toBe('1000');
    expect(formatNumber(hassWith(), ent('0', { step: 1 }), -0)).toBe('0');
  });
});

describe('isHugeRange (GD7-5)', () => {
  it('true over NUMBER.maxSliderSteps (10,000) steps', () => {
    expect(NUMBER.maxSliderSteps).toBe(10_000);
    expect(isHugeRange({ min: 0, max: 10_000, step: 1 })).toBe(false);
    expect(isHugeRange({ min: 0, max: 10_001, step: 1 })).toBe(true);
    expect(isHugeRange({ min: 0, max: 100, step: 0.01 })).toBe(false);
    expect(isHugeRange({ min: 0, max: 100, step: 0.001 })).toBe(true);
    expect(isHugeRange({ min: -1e6, max: 1e6, step: 1 })).toBe(true);
  });

  it('true when the count is not finite', () => {
    expect(isHugeRange({ min: 0, max: 10, step: 0 })).toBe(true);
    expect(isHugeRange({ min: 0, max: NaN, step: 1 })).toBe(true);
  });
});

describe('numberService', () => {
  it('number.set_value or input_number.set_value, field value', () => {
    expect(numberService('number.lh_fixture_number')).toEqual({ domain: 'number', service: 'set_value', field: 'value' });
    expect(numberService('input_number.lh_fixture_input')).toEqual({ domain: 'input_number', service: 'set_value', field: 'value' });
  });
});
