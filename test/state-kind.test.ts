import { describe, expect, it } from 'vitest';
import { STATE_KIND, stateKind } from '../src/state-kind';

describe('STATE_KIND (P5-COL-1 to 3, P5-TOK-13)', () => {
  const cases: [string, string, string][] = [
    ['switch', 'on', 'active'], ['switch', 'off', 'plain'],
    ['input_boolean', 'on', 'active'], ['input_boolean', 'off', 'plain'],
    ['automation', 'on', 'active'], ['automation', 'off', 'plain'],
    ['script', 'on', 'active'], ['script', 'running', 'active'], ['script', 'off', 'plain'], ['script', 'idle', 'plain'],
    ['button', 'unknown', 'plain'], ['button', '2026-01-01T00:00:00+00:00', 'plain'],
    ['input_button', 'unknown', 'plain'], ['scene', 'unknown', 'plain'], ['scene', 'on', 'plain'],
    ['lock', 'locked', 'active'], ['lock', 'locking', 'active'], ['lock', 'unlocking', 'active'], ['lock', 'opening', 'active'],
    ['lock', 'unlocked', 'warn'], ['lock', 'open', 'warn'], ['lock', 'jammed', 'alert'],
    ['alarm_control_panel', 'disarmed', 'plain'],
    ['alarm_control_panel', 'armed_home', 'active'], ['alarm_control_panel', 'armed_away', 'active'],
    ['alarm_control_panel', 'armed_night', 'active'], ['alarm_control_panel', 'armed_vacation', 'active'],
    ['alarm_control_panel', 'armed_custom_bypass', 'active'],
    ['alarm_control_panel', 'arming', 'warn'], ['alarm_control_panel', 'pending', 'warn'],
    ['alarm_control_panel', 'triggered', 'alert'],
  ];
  for (const [d, s, k] of cases) it(`${d} ${s} is ${k}`, () => expect(stateKind(d, s)).toBe(k));

  it('unavailable and unknown are plain in every domain', () => {
    for (const d of Object.keys(STATE_KIND)) {
      expect(stateKind(d, 'unavailable'), d).toBe('plain');
      expect(stateKind(d, 'unknown'), d).toBe('plain');
    }
  });

  it('only the four kinds, and an unknown domain or inherited key is plain', () => {
    for (const m of Object.values(STATE_KIND)) for (const k of Object.values(m)) expect(['active', 'warn', 'alert', 'plain']).toContain(k);
    expect(stateKind('light', 'on')).toBe('plain');
    expect(stateKind('lock', 'constructor')).toBe('plain');
    expect(stateKind('constructor', 'on')).toBe('plain');
  });
});
