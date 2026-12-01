import { describe, expect, it } from 'vitest';
import { CLASS_ICONS, classIcon } from '../src/class-icons';
import { ICONS } from '../src/icons';

describe('CLASS_ICONS (P4-ICO-7)', () => {
  it('maps every class to a key of ICONS', () => {
    for (const map of Object.values(CLASS_ICONS)) for (const key of Object.values(map)) expect(ICONS).toHaveProperty(key);
  });

  it('covers the 62 board classes plus text (63) and 29 binary classes', () => {
    expect(Object.keys(CLASS_ICONS.sensor)).toHaveLength(63);
    expect(Object.keys(CLASS_ICONS.binary_sensor)).toHaveLength(29);
  });

  it('follows the approved map', () => {
    expect(classIcon('sensor', 'temperature')).toBe('thermometer');
    expect(classIcon('sensor', 'battery')).toBe('battery');
    expect(classIcon('sensor', 'pm25')).toBe('wind');
    expect(classIcon('sensor', 'signal_strength')).toBe('wifi');
    expect(classIcon('sensor', 'power')).toBe('zap');
    expect(classIcon('sensor', 'humidity')).toBe('drop');
    expect(classIcon('sensor', 'enum')).toBe('gauge');
    expect(classIcon('sensor', 'text')).toBe('gauge');
    expect(classIcon('binary_sensor', 'battery_charging')).toBe('battery');
    expect(classIcon('binary_sensor', 'motion')).toBe('personStanding');
    expect(classIcon('binary_sensor', 'lock')).toBe('lock');
    expect(classIcon('binary_sensor', 'connectivity')).toBe('wifi');
    expect(classIcon('binary_sensor', 'window')).toBe(classIcon('binary_sensor', 'door'));
    expect(classIcon('binary_sensor', 'door')).toBe('door');
  });

  it('falls back to gauge for sensors and none for binary sensors', () => {
    expect(classIcon('sensor')).toBe('gauge');
    expect(classIcon('sensor', null)).toBe('gauge');
    expect(classIcon('sensor', 'custom_thing')).toBe('gauge');
    expect(classIcon('sensor', 'toString')).toBe('gauge');
    expect(classIcon('binary_sensor')).toBe('none');
    expect(classIcon('binary_sensor', 'custom_thing')).toBe('none');
  });
});
