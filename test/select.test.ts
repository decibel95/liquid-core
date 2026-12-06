import { describe, expect, it, vi } from 'vitest';
import { optionLabel, selectService } from '../src/select';
import type { HassEntity, HomeAssistant } from '../src/types';

// P6-TOK-19: labels for the tile, the chip, the list and the badge; the write sends the raw option.
const speed: HassEntity = { entity_id: 'select.speed', state: 'light_speed', attributes: { options: ['light_speed', 'ridiculous_speed', 'ludicrous_speed'] } };
const mode: HassEntity = { entity_id: 'input_select.lh_fixture_mode', state: 'Home', attributes: { options: ['Home', 'Away'] } };
const LABELS: Record<string, string> = { light_speed: 'Light speed', ridiculous_speed: 'Ridiculous speed', ludicrous_speed: 'Ludicrous speed' };
const hassWith = (formatEntityState?: HomeAssistant['formatEntityState']) => ({ states: {}, entities: {}, callService: () => undefined, formatEntityState }) as unknown as HomeAssistant;

describe('optionLabel (P6-TOK-19)', () => {
  it('select: through hass.formatEntityState(stateObj, option)', () => {
    const fmt = vi.fn((_s: HassEntity, o?: string) => LABELS[o ?? ''] ?? o ?? '');
    const hass = hassWith(fmt);
    expect(speed.attributes.options.map((o: string) => optionLabel(hass, speed, o))).toEqual(['Light speed', 'Ridiculous speed', 'Ludicrous speed']);
    expect(fmt).toHaveBeenCalledWith(speed, 'ludicrous_speed');
  });

  it('input_select: the raw option text, formatEntityState not asked', () => {
    const fmt = vi.fn(() => 'Translated');
    expect(optionLabel(hassWith(fmt), mode, 'Away')).toBe('Away');
    expect(fmt).not.toHaveBeenCalled();
  });

  it('select without formatEntityState, an empty label or a throw: the raw option', () => {
    expect(optionLabel(undefined, speed, 'light_speed')).toBe('light_speed');
    expect(optionLabel(hassWith(), speed, 'light_speed')).toBe('light_speed');
    expect(optionLabel(hassWith(() => ''), speed, 'light_speed')).toBe('light_speed');
    expect(
      optionLabel(
        hassWith(() => {
          throw new Error('x');
        }),
        speed,
        'light_speed',
      ),
    ).toBe('light_speed');
  });
});

describe('selectService', () => {
  it('select.select_option or input_select.select_option, field option', () => {
    expect(selectService('select.speed')).toEqual({ domain: 'select', service: 'select_option', field: 'option' });
    expect(selectService('input_select.lh_fixture_mode')).toEqual({ domain: 'input_select', service: 'select_option', field: 'option' });
  });
});
