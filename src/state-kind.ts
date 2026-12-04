/**
 * STATE_KIND (plan 2.1.4; P5-TOK-13, P5-COL-1 to 3): a domain and state to the kind of tint it draws. `active` and `plain`
 * draw what they draw today (`plain` no tint); `warn` and `alert` resolve through the existing thresholdColour('warn' |
 * 'alert', glass) in threshold.ts. No new colour and no new colour function. Value text and names never take a state colour.
 */

/** The kind of tint of a state. */
export type StateKind = 'active' | 'warn' | 'alert' | 'plain';

/** Domain, then state, to its kind. A state missing from the table is `plain`. */
export const STATE_KIND: Readonly<Record<string, Readonly<Record<string, StateKind>>>> = {
  switch: { on: 'active', off: 'plain' },
  input_boolean: { on: 'active', off: 'plain' },
  automation: { on: 'active', off: 'plain' },
  script: { on: 'active', running: 'active', off: 'plain', idle: 'plain' },
  button: { unknown: 'plain', unavailable: 'plain' },
  input_button: { unknown: 'plain', unavailable: 'plain' },
  scene: { unknown: 'plain', unavailable: 'plain' },
  lock: {
    locked: 'active',
    locking: 'active',
    unlocking: 'active',
    opening: 'active',
    unlocked: 'warn',
    open: 'warn',
    jammed: 'alert',
    unavailable: 'plain',
    unknown: 'plain',
  },
  alarm_control_panel: {
    disarmed: 'plain',
    armed_home: 'active',
    armed_away: 'active',
    armed_night: 'active',
    armed_vacation: 'active',
    armed_custom_bypass: 'active',
    arming: 'warn',
    pending: 'warn',
    triggered: 'alert',
    unavailable: 'plain',
    unknown: 'plain',
  },
};

/** The kind of `state` in `domain` per STATE_KIND; `plain` when the domain or state is not in the table. */
export function stateKind(domain: string, state: string): StateKind {
  const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  return own(STATE_KIND, domain) && own(STATE_KIND[domain], state) ? STATE_KIND[domain][state] : 'plain';
}
