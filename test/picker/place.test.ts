// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { placePanel } from '../../src/picker/base';
import { PICKER } from '../../src/tokens';

// placePanel (plan 2.1.1, GD7-14): a pure function of the field box, the panel height and the (visual) viewport.
const field = (top: number, left = 20, width = 300) => ({ top, bottom: top + 40, left, width });
const phone = { width: 400, height: 760 };

describe('placePanel', () => {
  it('uses the TOK-15 gap 8', () => {
    expect(PICKER.gap).toBe(8);
  });

  it('opens below at the gap when the panel fits there, with its own height and the field width', () => {
    expect(placePanel(field(100), { height: 200 }, phone)).toEqual({ side: 'below', top: 148, left: 20, width: 300, maxHeight: 200 });
  });

  it('a panel that fills the room below exactly still opens below', () => {
    // room below: 760 - 140 - 8 = 612
    expect(placePanel(field(100), { height: 612 }, phone)).toMatchObject({ side: 'below', maxHeight: 612 });
  });

  it('opens above at the gap when it does not fit below but fits above', () => {
    // room below: 760 - 640 - 8 = 112; above: 600 - 8 = 592
    expect(placePanel(field(600), { height: 200 }, phone)).toEqual({ side: 'above', top: 392, left: 20, width: 300, maxHeight: 200 });
  });

  it('fits neither side: the larger side with the height that side has', () => {
    const short = { width: 400, height: 700 };
    // below 700 - 340 - 8 = 352, above 300 - 8 = 292: below, shorter
    expect(placePanel(field(300), { height: 500 }, short)).toEqual({ side: 'below', top: 348, left: 20, width: 300, maxHeight: 352 });
    // below 700 - 440 - 8 = 252, above 400 - 8 = 392: above, shorter, flush with the top
    expect(placePanel(field(400), { height: 500 }, short)).toEqual({ side: 'above', top: 0, left: 20, width: 300, maxHeight: 392 });
  });

  it('measures inside the visual viewport when the phone keyboard is up (its offset and height)', () => {
    const keyboard = { width: 400, height: 400, top: 300 };
    // below 300 + 400 - 540 - 8 = 152, above 500 - 300 - 8 = 192: neither fits 200, above is larger
    expect(placePanel(field(500), { height: 200 }, keyboard)).toEqual({ side: 'above', top: 300, left: 20, width: 300, maxHeight: 192 });
    expect(placePanel(field(500), { height: 150 }, keyboard)).toMatchObject({ side: 'below', top: 548, maxHeight: 150 });
  });

  it('shifts sideways to stay inside the viewport, never past its left edge', () => {
    expect(placePanel(field(100, 300, 200), { height: 100 }, phone).left).toBe(200);
    expect(placePanel(field(100, -10, 300), { height: 100 }, phone).left).toBe(0);
    expect(placePanel(field(100, -10, 500), { height: 100 }, phone).left).toBe(0);
    expect(placePanel(field(100, 50, 300), { height: 100 }, { ...phone, left: 60 }).left).toBe(60);
  });

  it('never gives a negative height', () => {
    const tiny = { width: 400, height: 40 };
    expect(placePanel(field(0), { height: 100 }, tiny)).toMatchObject({ side: 'below', maxHeight: 0 });
    expect(placePanel(field(100), { height: -5 }, phone)).toMatchObject({ side: 'below', maxHeight: 0 });
  });
});
