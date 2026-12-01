import { css, unsafeCSS } from 'lit';
import { entityColour } from './colour';
import { PALETTE, STATUS_COLORS, tone } from './palette';
import { SLIDER } from './tokens';

/**
 * Threshold bands for sensors (plan 2.1.4; P4-TOK-6, P4-TOK-13, P4-CHO-7 option 1, P4-CHO-10, GD8).
 */

/** A sensor's band: `normal` draws the neutral. */
export type ThresholdBand = 'normal' | 'cool' | 'warn' | 'alert';

/** The colour bands a threshold rule can pick (P4-CHO-7 option 1) and the default battery bands (P4-CHO-10: at or below). */
export const THRESHOLD = {
  bands: ['cool', 'warn', 'alert'],
  battery: { alert: 10, warn: 30 },
} as const;

function parseHex(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * The colour of a band on a glass. Dark: the raw palette value (cool PALETTE.cool, warn STATUS_COLORS.paused, alert
 * STATUS_COLORS.error, normal the neutral). Light: tone() for warn (#b45309), alert (#dc2626) and the neutral (#64748b);
 * entityColour(PALETTE.cool, 'light').hex for cool (#1d7bc6). Never a hand-picked hex (P4-CON-1, P4-CON-2).
 */
export function thresholdColour(band: ThresholdBand, glass: 'light' | 'dark'): string {
  if (glass === 'dark') {
    if (band === 'cool') return PALETTE.cool;
    if (band === 'warn') return STATUS_COLORS.paused;
    if (band === 'alert') return STATUS_COLORS.error;
    return PALETTE.neutral;
  }
  if (band === 'cool') return entityColour(parseHex(PALETTE.cool), 'light').hex;
  if (band === 'warn') return tone(STATUS_COLORS.paused, 'light');
  if (band === 'alert') return tone(STATUS_COLORS.error, 'light');
  return tone(PALETTE.neutral, 'light');
}

/** binary_sensor device classes that take the alert colour while on (P4-TOK-6, HA `color.globals.ts:192-203`). */
export const ALERT_CLASSES: readonly string[] = ['battery', 'carbon_monoxide', 'gas', 'glass_break', 'heat', 'lock', 'moisture', 'problem', 'safety', 'smoke', 'sound', 'tamper'];

/**
 * GD8: `color`, `background-color` and `border-color` transition SLIDER.motion.durationMs with SLIDER.motion.easing;
 * `none` under `prefers-reduced-motion: reduce` and inside `.m-minimal`. Products apply it to the sensor surfaces only.
 */
export const bandMotion = css`
  .band-motion {
    transition:
      color ${unsafeCSS(SLIDER.motion.durationMs)}ms ${unsafeCSS(SLIDER.motion.easing)},
      background-color ${unsafeCSS(SLIDER.motion.durationMs)}ms ${unsafeCSS(SLIDER.motion.easing)},
      border-color ${unsafeCSS(SLIDER.motion.durationMs)}ms ${unsafeCSS(SLIDER.motion.easing)};
  }
  @media (prefers-reduced-motion: reduce) {
    .band-motion {
      transition: none;
    }
  }
  .m-minimal .band-motion {
    transition: none;
  }
`;
