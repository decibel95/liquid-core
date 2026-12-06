import { describe, expect, it } from 'vitest';
import { ICONS } from '../src/icons';
import { iconFor, MDI_ICONS } from '../src/mdi';

// P5-TOK-7 and P6-TOK-4: key, then the mdi names that map to it (35 keys, 75 names).
const ROWS: Record<string, string[]> = {
  thermometer: ['thermometer', 'thermometer-low', 'thermometer-high', 'home-thermometer', 'thermometer-lines'],
  wind: ['molecule-co2', 'molecule-co', 'air-filter', 'weather-windy'],
  bulb: ['lightbulb', 'lightbulb-outline', 'ceiling-light', 'floor-lamp'],
  drop: ['water', 'water-percent', 'water-outline'],
  zap: ['flash', 'lightning-bolt', 'power-plug'],
  power: ['power', 'power-socket-eu'],
  fan: ['fan'],
  flame: ['fire', 'gas-burner', 'radiator'],
  snow: ['snowflake', 'air-conditioner'],
  sun: ['white-balance-sunny', 'weather-sunny'],
  moon: ['weather-night', 'sleep', 'power-sleep'],
  house: ['home', 'home-outline'],
  sofa: ['sofa'],
  lock: ['lock', 'lock-outline'],
  lockOpen: ['lock-open', 'lock-open-variant'],
  shield: ['shield', 'shield-outline'],
  plane: ['airplane'],
  door: ['door', 'door-open', 'door-closed'],
  blinds: ['blinds', 'window-shutter', 'roller-shade'],
  speaker: ['speaker', 'speaker-wireless'],
  play: ['play'],
  pause: ['pause'],
  battery: ['battery', 'battery-50'],
  wifi: ['wifi', 'wifi-strength-4'],
  gauge: ['gauge', 'speedometer'],
  personStanding: ['walk', 'motion-sensor'],
  history: ['history', 'clock-outline'],
  leaf: ['leaf', 'sprout'],
  alert: ['alert', 'alert-outline'],
  volumeX: ['volume-off', 'volume-mute'],
  user: ['account', 'account-outline'],
  vacuum: ['robot-vacuum', 'robot-vacuum-variant'],
  fuel: ['gas-station'],
  cat: ['cat'],
  swingV: ['swap-vertical'],
};

describe('MDI_ICONS (P5-TOK-7, P6-TOK-4)', () => {
  it('every mapped key exists in ICONS', () => {
    for (const key of Object.values(MDI_ICONS)) expect(Object.prototype.hasOwnProperty.call(ICONS, key), key).toBe(true);
  });

  it('holds the 75 names of the table, each on its key', () => {
    const expected: Record<string, string> = {};
    for (const [key, names] of Object.entries(ROWS)) for (const n of names) expected['mdi:' + n] = key;
    expect(Object.keys(expected)).toHaveLength(75);
    expect(MDI_ICONS).toEqual(expected);
    expect(new Set(Object.values(MDI_ICONS)).size).toBe(35);
  });

  it('iconFor resolves an ICONS key, an mdi name and falls back to undefined', () => {
    expect(iconFor('thermometer')).toBe('thermometer');
    expect(iconFor('mdi:molecule-co2')).toBe('wind');
    expect(iconFor('mdi:lock-open-variant')).toBe('lockOpen');
    expect(iconFor('mdi:no-such-icon')).toBeUndefined();
    expect(iconFor('mdi:constructor')).toBeUndefined();
    expect(iconFor('')).toBeUndefined();
    expect(iconFor(undefined)).toBeUndefined();
  });
});
