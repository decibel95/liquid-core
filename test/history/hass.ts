import { vi } from 'vitest';
import type { HaConnectionLike, HassEntity, HomeAssistant } from '../../src/types';

// Shared fixtures of the history tests (not a test file: vitest only runs *.test.ts).

export const HOUR = 3_600_000;
export const MIN = 60_000;
/** 2026-12-01 12:00:00 UTC, the fake clock's start. */
export const T0 = Date.UTC(2026, 11, 1, 12);

/** The fake timers every history test uses; also fakes the animation frame (the hub notifies once per frame). */
export function useClock(): void {
  vi.useFakeTimers({
    now: T0,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'],
  });
}

/** A sensor state; `changed` (epoch ms) becomes `last_changed`. */
export function sensor(entityId: string, state: string, attributes: Record<string, unknown> = {}, changed = T0 - HOUR): HassEntity {
  const iso = new Date(changed).toISOString();
  return { entity_id: entityId, state, attributes, last_changed: iso, last_updated: iso };
}

/** A hass with `connection`, the given states and `config.components`. */
export function makeHass(connection: HaConnectionLike | undefined, states: HassEntity[] = [], components: string[] = ['history', 'recorder']): HomeAssistant {
  return {
    states: Object.fromEntries(states.map((s) => [s.entity_id, s])),
    entities: {},
    devices: {},
    config: { unit_system: { temperature: '°C' }, components },
    connection,
    callService: () => undefined,
  };
}

/** Let pending promise callbacks run (subscribe results, fetch results). */
export async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

/** Promise callbacks, then one animation frame (the hub's notify). */
export async function frame(): Promise<void> {
  await flush();
  vi.advanceTimersByTime(16);
  await flush();
}
