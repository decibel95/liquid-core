import { describe, expect, it } from 'vitest';
import { GLASS, MENU_GLASS } from '../src/glass';
import { ICONS } from '../src/icons';
import { PALETTE, tone } from '../src/palette';
import { BADGE, CARD_GRID, TILE, tileChrome, tileGridOptions } from '../src/chrome';
import { ART, DISABLED_OPACITY, EDITOR, ENTITY, FOCUS, GESTURE, KEYPAD, NUMBER, PICKER, PILL_MODES, READOUT, SLIDER, SPARKLINE, SPECTRUM } from '../src/tokens';
import { cssRules } from './helpers/css-rules';

// Values from the live gate 1 items (liquid-home-gate1-items.md); the ID is in each test name.
describe('gate 1 tokens', () => {
  it('SLIDER: TOK-1 to TOK-4, TOK-8 to TOK-10', () => {
    expect(SLIDER.width).toBe(96); // TOK-1
    expect([SLIDER.height, SLIDER.minHeight]).toEqual([280, 200]); // TOK-2
    expect(SLIDER.radius).toBe(26); // TOK-3
    expect(SLIDER.fill).toEqual({ opacity: 1, knob: false }); // TOK-4
    // Track and edge: existing glass values, as the approved gate 2 prototype `.sl`.
    expect([SLIDER.track, SLIDER.edge]).toEqual(['var(--lc-track)', { width: 1, color: 'var(--lc-btn-edge)' }]);
    expect(SLIDER.toggle).toEqual({ role: 'switch' }); // TOK-8
    // The pill row of the gate 2 prototype (lh-proto/index.html:69 to 75).
    expect(SLIDER.row).toEqual({ gap: 12, readoutGap: 8, pillInset: 24, narrowMax: 353 });
    expect(SLIDER.unavailableOpacity).toBe(0.3); // TOK-9
    expect(SLIDER.unavailableOpacity).toBe(DISABLED_OPACITY); // one value, two names
    expect(SLIDER.motion).toEqual({ properties: ['height', 'background-color'], durationMs: 800, easing: 'ease', dragging: 'none', reducedMotion: 'none' }); // TOK-10
  });

  it('FOCUS: TOK-19', () => {
    expect(FOCUS).toEqual({ width: 2, color: 'var(--lc-bright)', offset: 2, sliderOffset: 3 });
  });

  it('READOUT: TOK-20', () => {
    expect(READOUT.value).toEqual({ size: '18cqw', weight: 200, letterSpacing: '-0.04em' });
    expect(READOUT.unit).toEqual({ size: '7cqw', weight: 300, letterSpacing: '0' });
  });

  it('ENTITY: TOK-11 to TOK-13, and the TOK-14 neutral is the existing toned fan_only grey', () => {
    expect(ENTITY).toEqual({ minContrast: 3, neutralBelow: 0.2, step: 0.01 });
    expect(PALETTE.neutral).toBe(PALETTE.fan_only);
    expect([tone(PALETTE.neutral, 'dark'), tone(PALETTE.neutral, 'light')]).toEqual(['#d5dce6', '#64748b']);
  });

  it('ART: TOK-15 to TOK-18', () => {
    expect([ART.blur, ART.scale, ART.minText]).toEqual([30, 1.15, 4.5]);
    expect(ART.lightFg2).toBe('rgba(16,20,27,0.86)');
    expect(ART.lightFg2).toBe(MENU_GLASS.light.fg2);
  });

  it('ART: P3-TOK-3, P3-TOK-4, GD5', () => {
    expect([ART.fade, ART.decodeCap]).toEqual([800, 3000]);
    expect(ART.scrimLight).toBe('rgba(248,249,252,0.9)');
    // The light glass colour at alpha 0.9.
    expect(ART.scrimLight).toBe(GLASS.light.bg.replace(/,[\d.]+\)$/, ',0.9)'));
  });

  it('SLIDER: P3-TOK-5 horizontal and GD3 ticker', () => {
    expect(SLIDER.horizontal).toEqual({ height: 44, radius: 22 });
    expect(SLIDER.ticker).toEqual({ ms: 1000, easing: 'linear' });
  });

  it('SPECTRUM: TOK-21 shape (the stops are recomputed in colour.test.ts)', () => {
    expect([SPECTRUM.stops, SPECTRUM.kelvinMin, SPECTRUM.kelvinMax, SPECTRUM.hueStep, SPECTRUM.target]).toEqual([13, 2000, 6535, 30, 3.15]);
    expect((SPECTRUM.kelvinMax - SPECTRUM.kelvinMin) / (SPECTRUM.stops - 1)).toBeCloseTo(377.9, 1);
    for (const g of ['dark', 'light'] as const) {
      for (const kind of ['kelvin', 'hue'] as const) expect(SPECTRUM.toned[g][kind]).toHaveLength(13);
      // Hue wraps: the 360 degree stop is the 0 degree stop.
      expect(SPECTRUM.toned[g].hue[12]).toBe(SPECTRUM.toned[g].hue[0]);
      // From 5000 K up the kelvin stops are the neutral (saturation under 0.20).
      expect(SPECTRUM.toned[g].kelvin.slice(8)).toEqual(Array(5).fill(tone(PALETTE.neutral, g)));
    }
  });

  it('PILL_MODES: TOK-22, the dial mode button style with ICO-1 to ICO-3', () => {
    expect([PILL_MODES.height, PILL_MODES.radius]).toEqual([60, 18]);
    expect(PILL_MODES.tint).toEqual({ fill: 0.2, edge: 0.45 });
    expect(PILL_MODES.modes.map((m) => m.key)).toEqual(['brightness', 'white', 'colour']);
    for (const m of PILL_MODES.modes) expect(ICONS[m.icon]).toBeTypeOf('string');
  });
});

// Liquid Home 0.5 (liquid-core 0.7.0), plan 2.1.6 and the gate 1 items P4-TOK-1 to 5, gate 2 GD1 to GD15.
describe('gate 1 and gate 2 tokens of Liquid Home 0.5', () => {
  it('SPARKLINE: the three boxes (P4-TOK-1 to 3), stroke and inset (P4-TOK-4, 5)', () => {
    expect(SPARKLINE.card).toEqual({ height: 64 });
    expect(SPARKLINE.tile).toEqual({ width: 96, height: 44 });
    expect(SPARKLINE.row).toEqual({ width: 64, height: 24 });
    expect([SPARKLINE.stroke, SPARKLINE.inset]).toEqual([2, 2]);
  });

  it('SPARKLINE: the sizes are built from existing values (64 = TILE.target, 96 = tile height, 44 = step)', () => {
    expect(SPARKLINE.card.height).toBe(TILE.target);
    expect(SPARKLINE.row.width).toBe(TILE.target);
    expect(SPARKLINE.tile).toEqual({ width: TILE.height, height: TILE.step });
  });

  it('SPARKLINE: scrub (GD1, GD2), autoscale (GD7), buckets, off-screen (GD14), grace (GD15) and the history limits', () => {
    expect(SPARKLINE.scrub).toEqual({ dot: 8, hairline: 1, touchSlop: 8 });
    expect(SPARKLINE.minSpanSteps).toBe(10);
    expect(SPARKLINE.buckets).toEqual({ perPx: 4, min: 24, max: 120 });
    expect([SPARKLINE.offscreenMargin, SPARKLINE.graceMs, SPARKLINE.warmMs]).toEqual([120, 5000, 60_000]);
    expect([SPARKLINE.rawMaxHours, SPARKLINE.statsRefetchMs, SPARKLINE.rowCap]).toEqual([48, 3_600_000, 20_000]);
  });

  it('SPARKLINE has exactly the keys of plan 2.1.6', () => {
    expect(Object.keys(SPARKLINE)).toEqual(['card', 'tile', 'row', 'stroke', 'inset', 'minSpanSteps', 'buckets', 'scrub', 'offscreenMargin', 'graceMs', 'warmMs', 'rawMaxHours', 'statsRefetchMs', 'rowCap']);
  });

  it('TILE.target (D-6): the tile .target width, same value as before', () => {
    expect(TILE.target).toBe(64);
    expect(cssRules(tileChrome.cssText).get('.target')).toContain('width: 64px');
  });
});

// Liquid Home 0.6 (liquid-core 0.8.0), plan 2.1.4 and 2.1.6, the gate 1 items P5-TOK-1 to 12 and gate 2 GD1, GD4, GD15 to GD17.
describe('gate 1 and gate 2 tokens of Liquid Home 0.6', () => {
  it('TILE: the 0.5 values are unchanged', () => {
    expect([TILE.height, TILE.radius, TILE.blur, TILE.saturate, TILE.shadow]).toEqual([96, 26, 30, 170, '0 20px 40px -20px rgba(0, 0, 0, 0.6)']);
    expect([TILE.power, TILE.bodyRadius, TILE.name, TILE.sub]).toEqual([{ size: 50, radius: 16 }, 8, { size: 16, weight: 600, letterSpacing: '-0.01em' }, 13]);
    expect([TILE.value, TILE.step, TILE.target]).toEqual([{ size: 24, weight: 300, letterSpacing: '-0.03em' }, 44, 64]);
  });

  it('TILE.compact: P5-TOK-1', () => {
    expect(TILE.compact).toEqual({
      height: 56,
      padding: '0 12px',
      gap: 12,
      slot: 36,
      slotRadius: 16,
      glyph: { size: 18, stroke: 2 },
      touchInset: 4,
      name: { size: 13, weight: 600, tracking: '-0.01em', line: 16 },
      sub: { size: 12, line: 14, gap: 2 },
      value: { size: 16, weight: 300, tracking: '-0.03em' },
    });
  });

  it('TILE.compact is built from existing values and the grid (56 = 64 - 8, slot BADGE.size, 44 touch target)', () => {
    expect(TILE.compact.height).toBe(1 * 64 - 8);
    expect(TILE.compact.slot).toBe(BADGE.size);
    expect(TILE.compact.slotRadius).toBe(TILE.power.radius);
    expect(TILE.compact.glyph.size).toBe(BADGE.icon);
    expect(TILE.compact.slot + 2 * TILE.compact.touchInset).toBe(TILE.step);
    // A two-line name and the sub: 16 + 16 + 2 + 14 = 48 inside the 54 px content box.
    expect(2 * TILE.compact.name.line + TILE.compact.sub.gap + TILE.compact.sub.line).toBe(48);
  });

  it('TILE.default: P5-TOK-2, 120 = 10 + 50 + 6 + 44 + 10 = 2 x 64 - 8', () => {
    expect(TILE.default).toEqual({ height: 120, padding: '10px 12px', paddingWide: '10px 12px 10px 14px', headRow: 50, rowGap: 6, controlRow: 44, compactHeadBelow: 282 });
    expect(10 + TILE.default.headRow + TILE.default.rowGap + TILE.default.controlRow + 10).toBe(TILE.default.height);
    expect(TILE.default.height).toBe(2 * 64 - 8);
    expect([TILE.default.headRow, TILE.default.controlRow]).toEqual([TILE.power.size, TILE.step]);
  });

  it('TILE fold, controls and sparkline widths: P5-TOK-3, P5-CHO-9, P5-TOK-4, P5-CHO-15 A', () => {
    expect([TILE.foldBelow, TILE.controlsBelow, TILE.sparkAuto, TILE.sparkForced, TILE.sparkNameMin]).toEqual([250, 300, 250, 206, 60]);
  });

  it('TILE has the 0.5 keys in order, then the 0.6 keys', () => {
    expect(Object.keys(TILE)).toEqual(['height', 'radius', 'blur', 'saturate', 'shadow', 'power', 'bodyRadius', 'name', 'sub', 'value', 'step', 'target', 'compact', 'default', 'foldBelow', 'controlsBelow', 'sparkAuto', 'sparkForced', 'sparkNameMin']);
  });

  it('tileGridOptions: P5-TOK-5 with GD15 (compact min per domain) and GD17 (lock and alarm always compact)', () => {
    for (const d of ['switch', 'input_boolean', 'automation', 'script', 'button', 'input_button', 'scene', 'binary_sensor']) {
      expect(tileGridOptions('compact', d), d).toEqual({ columns: 6, rows: 1, min_columns: 4 });
    }
    for (const d of ['light', 'fan', 'cover', 'media_player', 'sensor', 'lock']) {
      expect(tileGridOptions('compact', d), d).toEqual({ columns: 6, rows: 1, min_columns: 6 });
    }
    expect(tileGridOptions('compact', 'alarm_control_panel')).toEqual({ columns: 8, rows: 1, min_columns: 8 });
    for (const d of ['light', 'fan', 'cover', 'media_player', 'sensor', 'binary_sensor', 'switch']) {
      expect(tileGridOptions('default', d), d).toEqual({ columns: 12, rows: 2, min_columns: 6 });
    }
    expect(tileGridOptions('default', 'lock')).toEqual({ columns: 6, rows: 1, min_columns: 6 });
    expect(tileGridOptions('default', 'alarm_control_panel')).toEqual({ columns: 8, rows: 1, min_columns: 8 });
    // An unknown or inherited name takes the plain compact minimum.
    expect(tileGridOptions('compact', 'constructor')).toEqual({ columns: 6, rows: 1, min_columns: 4 });
    // A new object every call, so a caller may merge into it.
    expect(tileGridOptions('compact', 'light')).not.toBe(tileGridOptions('compact', 'light'));
  });

  it('CARD_GRID: P5-TOK-5 and GD16', () => {
    expect(CARD_GRID).toEqual({ lock: { columns: 12, rows: 'auto', min_columns: 6 }, alarm: { columns: 12, rows: 'auto', min_columns: 8 } });
  });

  it('SLIDER.thin (P5-TOK-6) and SLIDER.dragThreshold (GD4); the 0.5 SLIDER keys come first', () => {
    expect(SLIDER.thin).toEqual({ height: 4, radius: 2, bottom: 6 });
    expect(SLIDER.dragThreshold).toBe(8);
    expect(Object.keys(SLIDER).slice(-2)).toEqual(['thin', 'dragThreshold']);
  });

  it('READOUT.wordLine: P5-TOK-11', () => {
    expect(READOUT.wordLine).toBe(1.15);
    expect(Object.keys(READOUT)).toEqual(['value', 'unit', 'wordLine']);
  });

  it('GESTURE: GD1 (hold 500, double tap 250, slop 10)', () => {
    expect(GESTURE).toEqual({ holdMs: 500, doubleTapMs: 250, slop: 10 });
  });

  it('KEYPAD: P5-TOK-8 to 10, P5-CHO-24, GD16', () => {
    expect(KEYPAD).toEqual({
      key: 56,
      gap: 12,
      keyNarrow: 44,
      gapNarrow: 8,
      narrowBelow: 192,
      digit: { size: 24, weight: 300, tracking: '-0.03em' },
      submit: { size: 13, weight: 600 },
      well: { height: 44, radius: 22 },
      dot: 10,
      dotGap: 10,
      maxDots: 12,
      idleMs: 30_000,
    });
  });

  it('KEYPAD sizes: 192 x 260 at 56 gap 12, 148 x 200 at 44 gap 8; digit as TILE.value; well as SLIDER.horizontal', () => {
    expect([3 * KEYPAD.key + 2 * KEYPAD.gap, 4 * KEYPAD.key + 3 * KEYPAD.gap]).toEqual([192, 260]);
    expect([3 * KEYPAD.keyNarrow + 2 * KEYPAD.gapNarrow, 4 * KEYPAD.keyNarrow + 3 * KEYPAD.gapNarrow]).toEqual([148, 200]);
    expect(KEYPAD.narrowBelow).toBe(3 * KEYPAD.key + 2 * KEYPAD.gap);
    expect([KEYPAD.digit.size, KEYPAD.digit.weight, KEYPAD.digit.tracking]).toEqual([TILE.value.size, TILE.value.weight, TILE.value.letterSpacing]);
    expect(KEYPAD.well).toEqual(SLIDER.horizontal);
    expect(KEYPAD.keyNarrow).toBe(TILE.step);
  });
});

// Liquid Home 0.7 (plan 2.1.6, 2.3.3): the C0 scaffold values; piece C6 owns them and extends these tests.
describe('Liquid Home 0.7 tokens', () => {
  it('PICKER is P6-TOK-15: panel 10 / 8 / 8, 7 columns of 44 with gap 4, rows 44, max height 280', () => {
    expect(PICKER).toEqual({ radius: 10, padding: 8, gap: 8, columns: 7, cell: 44, cellGap: 4, row: 44, maxHeight: 280 });
  });

  it('PICKER cells and rows are the 44 touch target (TILE.step), the grid fits 7 columns, the panel adds no shadow token', () => {
    expect(PICKER.cell).toBe(TILE.step);
    expect(PICKER.row).toBe(TILE.step);
    expect(PICKER.columns * PICKER.cell + (PICKER.columns - 1) * PICKER.cellGap + 2 * PICKER.padding).toBe(7 * 44 + 6 * 4 + 16);
    expect(Object.keys(PICKER)).not.toContain('shadow');
  });

  it('EDITOR is P6-TOK-13 (chip 34 / 9), P6-TOK-14 (textarea 104, 10px 12px, 13, 1.5) and P6-TOK-16 (alert 14 / 2)', () => {
    expect(EDITOR).toEqual({ chip: { height: 34, radius: 9 }, textarea: { minHeight: 104, padding: '10px 12px', size: 13, lineHeight: 1.5 }, alert: { size: 14, stroke: 2 } });
  });

  it('NUMBER: maxSliderSteps 10,000 (GD7-5), steps row 240 max, bleeds 12 at or below 255 (P6-TOK-7, NumberSelect board)', () => {
    expect(NUMBER).toEqual({ maxSliderSteps: 10_000, stepsMaxWidth: 240, stepsNarrowMax: 255, stepsNarrowBleed: 12 });
  });

  it('tileGridOptions for number and select: P6-CHO-16 A, input_number and input_select alike', () => {
    for (const d of ['number', 'input_number']) {
      expect(tileGridOptions('compact', d), d).toEqual({ columns: 12, rows: 1, min_columns: 6 });
      expect(tileGridOptions('default', d), d).toEqual({ columns: 12, rows: 2, min_columns: 6 });
    }
    for (const d of ['select', 'input_select']) {
      expect(tileGridOptions('compact', d), d).toEqual({ columns: 6, rows: 1, min_columns: 6 });
      expect(tileGridOptions('default', d), d).toEqual({ columns: 12, rows: 2, min_columns: 6 });
    }
  });
});
