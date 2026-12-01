import { describe, expect, it } from 'vitest';
import { entityColour } from '../src/colour';
import { PALETTE, STATUS_COLORS, tone } from '../src/palette';
import { SLIDER } from '../src/tokens';
import { ALERT_CLASSES, THRESHOLD, bandMotion, thresholdColour } from '../src/threshold';

describe('thresholdColour (P4-TOK-13, P4-CON-1, P4-CON-2)', () => {
  it('dark glass is the raw palette value', () => {
    expect(thresholdColour('cool', 'dark')).toBe(PALETTE.cool);
    expect(thresholdColour('warn', 'dark')).toBe(STATUS_COLORS.paused);
    expect(thresholdColour('alert', 'dark')).toBe(STATUS_COLORS.error);
    expect(thresholdColour('normal', 'dark')).toBe(PALETTE.neutral);
    expect(thresholdColour('cool', 'dark')).toBe('#5ab0ff');
  });

  it('light glass equals the P4-CON-2 values', () => {
    expect(thresholdColour('cool', 'light')).toBe('#1d7bc6');
    expect(thresholdColour('warn', 'light')).toBe('#b45309');
    expect(thresholdColour('alert', 'light')).toBe('#dc2626');
    expect(thresholdColour('normal', 'light')).toBe('#64748b');
  });

  it('light glass comes from tone() or entityColour(), never a hand-picked hex', () => {
    expect(thresholdColour('warn', 'light')).toBe(tone(STATUS_COLORS.paused, 'light'));
    expect(thresholdColour('alert', 'light')).toBe(tone(STATUS_COLORS.error, 'light'));
    expect(thresholdColour('normal', 'light')).toBe(tone(PALETTE.neutral, 'light'));
    const n = parseInt(PALETTE.cool.slice(1), 16);
    expect(thresholdColour('cool', 'light')).toBe(entityColour([(n >> 16) & 255, (n >> 8) & 255, n & 255], 'light').hex);
  });

  it('has no heat band', () => {
    expect(THRESHOLD.bands).toEqual(['cool', 'warn', 'alert']);
    expect(THRESHOLD.battery).toEqual({ alert: 10, warn: 30 });
  });
});

describe('ALERT_CLASSES (P4-TOK-6)', () => {
  it('is the 12 HA red classes', () => {
    expect([...ALERT_CLASSES]).toEqual(['battery', 'carbon_monoxide', 'gas', 'glass_break', 'heat', 'lock', 'moisture', 'problem', 'safety', 'smoke', 'sound', 'tamper']);
  });
});

describe('bandMotion (GD8)', () => {
  const css = bandMotion.cssText;
  it('transitions color, background-color and border-color with the TOK-10 duration and easing', () => {
    for (const p of ['color', 'background-color', 'border-color']) expect(css).toContain(`${p} ${SLIDER.motion.durationMs}ms ${SLIDER.motion.easing}`);
    expect(css).toContain('800ms ease');
  });
  it('is none under reduced motion and inside .m-minimal', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\{[^}]*transition: none/);
    expect(css).toMatch(/\.m-minimal [^{]*\{\s*transition: none/);
  });
});
