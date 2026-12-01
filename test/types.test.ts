import { describe, expect, it } from 'vitest';
import type { HaConnectionLike, HassDevice, HassValuePart, HomeAssistant } from '../src/types';
import { FakeConnection } from './helpers/fake-connection';

// liquid-core 0.7.0 type additions (plan 2.1.1). All optional: a hass object of 0.6.0 still type-checks. These are
// compile-time checks (npm run typecheck covers test/); the runtime asserts only keep vitest honest.

const OLD: HomeAssistant = {
  states: {},
  entities: {},
  devices: {},
  config: { unit_system: { temperature: '°C' } },
  locale: { language: 'nl' },
  callService: () => undefined,
};

const conn: HaConnectionLike = new FakeConnection();

const NEW: HomeAssistant = {
  ...OLD,
  connection: conn,
  config: { unit_system: { temperature: '°C' }, version: '2026.11.2', components: ['history', 'recorder'], time_zone: 'Europe/Amsterdam' },
  locale: { language: 'nl', number_format: 'language', time_zone: 'server' },
  formatEntityStateToParts: () => [
    { type: 'value', value: '15.6' },
    { type: 'literal', value: ' ' },
    { type: 'unit', value: '°C' },
  ],
};

const child: HassDevice = { id: 'socket', parent_device_id: 'bridge' };
const top: HassDevice = { id: 'bridge', parent_device_id: null };
const disabled: HassDevice = { id: 'old', disabled_by: 'user' };

// @ts-expect-error hass.locale.time_zone is the mode ('local' | 'server'), not a zone name; the zone is config.time_zone.
const wrongZone: HomeAssistant['locale'] = { time_zone: 'Europe/Amsterdam' };

describe('types of liquid-core 0.7.0', () => {
  it('a 0.6.0 hass and a 0.7.0 hass are both HomeAssistant', () => {
    expect(OLD.connection).toBeUndefined();
    expect(NEW.connection).toBe(conn);
    expect(NEW.config.components).toContain('history');
  });

  it('formatEntityStateToParts returns value, literal and unit parts', () => {
    const parts: HassValuePart[] = NEW.formatEntityStateToParts!({ entity_id: 'sensor.t', state: '15.6', attributes: {} });
    expect(parts.map((p) => p.type)).toEqual(['value', 'literal', 'unit']);
  });

  it('a device may name its parent', () => {
    expect([child.parent_device_id, top.parent_device_id]).toEqual(['bridge', null]);
    expect(wrongZone).toBeDefined();
  });

  it('a device may be disabled in the registry', () => {
    expect([disabled.disabled_by, top.disabled_by]).toEqual(['user', undefined]);
  });
});
