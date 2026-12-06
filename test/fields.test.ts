// @vitest-environment happy-dom
import { render } from 'lit';
import { describe, expect, it, vi } from 'vitest';
import { lookFields } from '../src/editor';
import { modeChips, parseTypedNumber, presetNumberField, type PresetNumberFieldOptions } from '../src/fields';
import { createI18n } from '../src/i18n';

const { t: rawT } = createI18n([]);
const t = (key: string, vars?: Record<string, string | number>) => rawT({ language: 'en' }, key, vars);

function draw(tpl: unknown) {
  const host = document.createElement('div');
  render(tpl as never, host);
  return host;
}

describe('parseTypedNumber (Liquid Home typedNumber, moved)', () => {
  it.each<[string, [string, number][]]>([
    ['en', [['1,000', 1000], ['2,500.5', 2500.5], ['1.000', 1], ['0.500', 0.5], ['21,5', 21.5], ['.5', 0.5], [',5', 0.5], ['1.', 1], ['1,', 1], ['-.5', -0.5], ['19', 19], ['-2.5', -2.5]]],
    ['nl', [['1.000,5', 1000.5], ['1.000', 1000], ['0.500', 0.5], ['21,5', 21.5], ['-2,5', -2.5], ['.5', 0.5], [',5', 0.5], ['1,', 1], ['1.', 1]]],
    ['de', [['1.000,5', 1000.5], ['10.500', 10500], ['0,5', 0.5]]],
  ])('reads %s typed numbers', (lang, rows) => {
    for (const [typed, want] of rows) expect(parseTypedNumber(typed, lang), `${lang} ${typed}`).toBe(want);
  });

  it('is NaN for anything else, and reads an unknown language tag like English', () => {
    for (const bad of ['', '-', 'abc', '1e3', '1 000', '--1', '1.2.3', 'NaN', 'Infinity']) expect(parseTypedNumber(bad), bad).toBeNaN();
    expect(parseTypedNumber('1,000', 'not a tag!')).toBe(1000);
  });
});

function field(over: Partial<PresetNumberFieldOptions> = {}) {
  const onCommit = vi.fn();
  const base: PresetNumberFieldOptions = { label: 'Write hold', value: undefined, presets: [10, 30, 60], min: 0, max: 3600, integer: true, unit: 's', emptyMeans: 30, onCommit, t, ...over };
  const host = draw(presetNumberField(base));
  const input = host.querySelector('input')!;
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('.seg button')];
  const type = (text: string, how: 'change' | 'enter' = 'change') => {
    input.value = text;
    if (how === 'enter') input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    else input.dispatchEvent(new Event('change'));
  };
  return { host, input, buttons, type, onCommit };
}

describe('presetNumberField', () => {
  it('draws the presets as a group with the pressed one marked, the text field, the value and unit, and the hint', () => {
    const { host, input, buttons } = field({ value: 30, hint: 'Whole seconds' });
    expect(host.querySelector('.seg')!.getAttribute('aria-label')).toBe('Write hold presets');
    expect(buttons.map((b) => [b.textContent!.trim(), b.getAttribute('aria-pressed'), b.className])).toEqual([
      ['10', 'false', ''],
      ['30', 'true', 'on'],
      ['60', 'false', ''],
    ]);
    expect(input.value).toBe('30');
    expect(input.getAttribute('aria-label')).toBe('Write hold');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(host.querySelector('.lbl')!.textContent).toContain('30 s');
    expect(host.querySelector('.hint')!.textContent).toBe('Whole seconds');
  });

  it('shows an unset value as an empty field with the default as the placeholder', () => {
    const { input, host } = field({ value: undefined });
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('30');
    expect(host.querySelector('.lbl')!.textContent).toBe('Write hold');
  });

  it('commits on change and on Enter, not while typing', () => {
    const { input, type, onCommit } = field();
    input.value = '45';
    input.dispatchEvent(new Event('input'));
    expect(onCommit).not.toHaveBeenCalled();
    type('45');
    expect(onCommit).toHaveBeenCalledWith(45);
    onCommit.mockClear();
    const b = field();
    b.type('20', 'enter');
    expect(b.onCommit).toHaveBeenCalledWith(20);
  });

  it('Enter followed by the change event it triggers writes once', () => {
    const { input, onCommit, type } = field();
    type('20', 'enter');
    input.dispatchEvent(new Event('change'));
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('ignores Enter during IME composition', () => {
    const { input, onCommit } = field();
    input.value = '20';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('a preset click commits the preset and fills the text field', () => {
    const { buttons, input, onCommit } = field();
    buttons[2].click();
    expect(onCommit).toHaveBeenCalledWith(60);
    expect(input.value).toBe('60');
  });

  it('clamps on commit and shows the clamped value', () => {
    const { type, input, onCommit } = field({ min: 0, max: 3600 });
    type('99999');
    expect(onCommit).toHaveBeenLastCalledWith(3600);
    expect(input.value).toBe('3600');
    type('-5');
    expect(onCommit).toHaveBeenLastCalledWith(0);
    expect(input.value).toBe('0');
  });

  it('rounds a whole-number field, and keeps decimals when integer is off', () => {
    const a = field();
    a.type('19.6');
    expect(a.onCommit).toHaveBeenCalledWith(20);
    const b = field({ integer: false, min: 0, max: 10 });
    b.type('2,5');
    expect(b.onCommit).toHaveBeenCalledWith(2.5);
    expect(b.input.getAttribute('inputmode')).toBe('decimal');
  });

  it('has no maximum when max is Infinity, but never writes a number that is not finite', () => {
    const { type, onCommit, input } = field({ min: 0, max: Infinity, value: 24 });
    type('1000000');
    expect(onCommit).toHaveBeenLastCalledWith(1_000_000);
    onCommit.mockClear();
    type('9'.repeat(400));
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('1000000');
  });

  it('writes 0 as 0 (write_hold, GD7-15)', () => {
    const { type, onCommit } = field({ value: 30 });
    type('0');
    expect(onCommit).toHaveBeenCalledWith(0);
    expect(onCommit).not.toHaveBeenCalledWith(undefined);
  });

  it('an empty field means the default: undefined is committed once, and nothing when it was unset already', () => {
    const set = field({ value: 30 });
    set.type('   ');
    expect(set.onCommit).toHaveBeenCalledWith(undefined);
    expect(set.input.value).toBe('');
    const unset = field({ value: undefined });
    unset.type('');
    expect(unset.onCommit).not.toHaveBeenCalled();
  });

  it('a commit that changes nothing writes nothing, also after clamping to the same value', () => {
    const { type, buttons, onCommit, input } = field({ value: 30, max: 3600 });
    type('30');
    buttons[1].click();
    type('030');
    expect(onCommit).not.toHaveBeenCalled();
    const top = field({ value: 3600, max: 3600 });
    top.type('7000');
    expect(top.onCommit).not.toHaveBeenCalled();
    expect(top.input.value).toBe('3600');
    expect(input.value).toBe('30');
  });

  it('text that is not a number is put back and writes nothing', () => {
    const { type, input, onCommit } = field({ value: 30 });
    type('abc');
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('30');
  });

  it('reads a decimal comma by the language option', () => {
    const nl = field({ integer: false, min: 0, max: 5000, lang: 'nl' });
    nl.type('1.000,5');
    expect(nl.onCommit).toHaveBeenCalledWith(1000.5);
    const en = field({ integer: false, min: 0, max: 5000 });
    en.type('1,000.5');
    expect(en.onCommit).toHaveBeenCalledWith(1000.5);
  });
});

describe('lookFields blur (plan 2.1.2, D-39)', () => {
  const look = { glass: 'theme', blur: 24, motion: 'rich' } as const;

  it('shows the presets 8, 30, 60 and one free field, and no range slider', () => {
    const host = draw(lookFields(look, t, () => {}));
    expect(host.querySelector('input[type=range]')).toBeNull();
    expect([...host.querySelectorAll('[data-preset-number] .seg button')].map((b) => b.textContent!.trim())).toEqual(['8', '30', '60']);
    expect(host.querySelector<HTMLInputElement>('[data-preset-number] input')!.value).toBe('24');
    expect(host.querySelector('[data-preset-number] .hint')!.textContent).toBe('Whole number, 0 or more.');
  });

  it('writes { blur } with a preset, a free number 0 or more with no maximum, and clamps a negative to 0', () => {
    const onChange = vi.fn();
    const host = draw(lookFields(look, t, onChange));
    const input = host.querySelector<HTMLInputElement>('[data-preset-number] input')!;
    host.querySelectorAll<HTMLButtonElement>('[data-preset-number] .seg button')[0].click();
    for (const typed of ['0', '500', '-20']) {
      input.value = typed;
      input.dispatchEvent(new Event('change'));
    }
    expect(onChange.mock.calls).toEqual([[{ blur: 8 }], [{ blur: 0 }], [{ blur: 500 }], [{ blur: 0 }]]);
  });

  it('an empty field leaves the blur as it is, and the unchanged value writes nothing', () => {
    const onChange = vi.fn();
    const host = draw(lookFields(look, t, onChange));
    const input = host.querySelector<HTMLInputElement>('[data-preset-number] input')!;
    input.value = '';
    input.dispatchEvent(new Event('change'));
    input.value = '24';
    input.dispatchEvent(new Event('change'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reads the blur by the language option: "1.000" is a thousand in nl, "1,5" rounds to 2', () => {
    const onChange = vi.fn();
    const host = draw(lookFields(look, t, onChange, { lang: 'nl' }));
    const input = host.querySelector<HTMLInputElement>('[data-preset-number] input')!;
    for (const typed of ['1.000', '1,5']) {
      input.value = typed;
      input.dispatchEvent(new Event('change'));
    }
    expect(onChange.mock.calls).toEqual([[{ blur: 1000 }], [{ blur: 2 }]]);
  });

  it('keeps the LookValues contract: tint stays a slider, the other fields report one key', () => {
    const onChange = vi.fn();
    const host = draw(lookFields({ ...look, tint: 0.1 }, t, onChange, { tint: true }));
    expect(host.querySelectorAll('input[type=range]').length).toBe(1);
  });
});

describe('modeChips', () => {
  const options = [['brightness', 'Brightness'], ['white', 'White'], ['colour', 'Colour']] as const;

  it('draws a group of toggle buttons with aria-pressed and a 14 px check on the selected ones only', () => {
    const host = draw(modeChips('Modes', ['brightness', 'colour'], options, () => {}));
    expect(host.querySelector('[role=group]')!.getAttribute('aria-label')).toBe('Modes');
    const chips = [...host.querySelectorAll<HTMLButtonElement>('button.chip')];
    expect(chips.map((c) => [c.textContent!.trim(), c.getAttribute('aria-pressed'), c.classList.contains('on'), !!c.querySelector('svg path')])).toEqual([
      ['Brightness', 'true', true, true],
      ['White', 'false', false, false],
      ['Colour', 'true', true, true],
    ]);
    expect(chips[0].querySelector('path')!.getAttribute('d')).toBe('M5 12.5l4.5 4.5L19 7.5');
  });

  it('reports the new selection in option order, toggling one chip at a time', () => {
    const onChange = vi.fn();
    const host = draw(modeChips('Modes', ['colour'], options, onChange));
    const chips = host.querySelectorAll<HTMLButtonElement>('button.chip');
    chips[0].click();
    chips[2].click();
    expect(onChange.mock.calls).toEqual([[['brightness', 'colour']], [[]]]);
  });

  it('with minOne the last selected chip is disabled, so the selection never goes empty; the others stay enabled (BH-E 4)', () => {
    const onChange = vi.fn();
    const host = draw(modeChips('Modes', ['white'], options, onChange, { minOne: true }));
    const chips = [...host.querySelectorAll<HTMLButtonElement>('button.chip')];
    expect(chips.map((c) => c.disabled)).toEqual([false, true, false]);
    chips[1].click();
    expect(onChange).not.toHaveBeenCalled();
    chips[0].click();
    expect(onChange.mock.calls).toEqual([[['brightness', 'white']]]);
    const two = draw(modeChips('Modes', ['white', 'colour'], options, () => {}, { minOne: true }));
    expect([...two.querySelectorAll<HTMLButtonElement>('button.chip')].map((c) => c.disabled)).toEqual([false, false, false]);
    const plain = draw(modeChips('Modes', ['white'], options, () => {}));
    expect([...plain.querySelectorAll<HTMLButtonElement>('button.chip')].map((c) => c.disabled)).toEqual([false, false, false]);
  });
});
