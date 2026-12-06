import type { ServiceRef } from './actions';
import type { HassEntity, HomeAssistant } from './types';
import { EntityWriter, type WriterOptions } from './writer';
import { debounceWrites, type WriteCall } from './write-queue';

/**
 * The label of `option` (P6-TOK-19): `select` through `hass.formatEntityState(stateObj, option)` (the integration's
 * translated state), `input_select` the raw text; the raw text too when HA gives no label. The write always sends the
 * raw option.
 */
export function optionLabel(hass: HomeAssistant | undefined, stateObj: HassEntity, option: string): string {
  if (stateObj.entity_id.split('.', 1)[0] !== 'select' || typeof hass?.formatEntityState !== 'function') return option;
  try {
    const label = hass.formatEntityState(stateObj, option);
    return typeof label === 'string' && label ? label : option;
  } catch {
    return option;
  }
}

/** The select service of `entityId` and its data field: `select.select_option` or `input_select.select_option`, `option`. */
export function selectService(entityId: string): ServiceRef & { field: 'option' } {
  return { domain: entityId.split('.', 1)[0] === 'input_select' ? 'input_select' : 'select', service: 'select_option', field: 'option' };
}

/** The patch a SelectWriter sends. */
export interface SelectPatch {
  option: string;
}

/** What a product passes to a SelectWriter (the rest is fixed by plan 2.1.4). */
export type SelectWriterOptions = Pick<WriterOptions<SelectPatch, never>, 'hold' | 'logLabel'>;

/**
 * The call for a pick: the raw option, only when the entity lists it, and dropped when it equals both the effective
 * option (D-14: the newest outstanding send in the writer's echo record, `unechoed`, which a short or zero hold does
 * not end, else the entity's state) and the option shown now (the display hold, `baseline`, else the entity's state).
 * The second condition: a pick that differs from what the tile shows is always sent, also while an ignored command is
 * still in the record (RC4 round 3).
 */
function buildSelectCall(change: SelectPatch, entity: HassEntity, baseline: SelectPatch, unechoed?: { value: unknown }): WriteCall<SelectPatch>[] {
  const option = change.option;
  const options: unknown = entity.attributes?.options;
  if (typeof option !== 'string' || !Array.isArray(options) || !options.includes(option)) return [];
  const base = unechoed ? unechoed.value : entity.state;
  const shown = 'option' in baseline ? baseline.option : entity.state;
  if (option === base && option === shown) return [];
  const ref = selectService(entity.entity_id);
  return [{ domain: ref.domain, service: ref.service, data: { entity_id: entity.entity_id, [ref.field]: option } }];
}

/**
 * The select writer (plan 2.1.4, D-14; GD7-9). One per entity (WriterRegistry), shared by the tile, the badge and the
 * choice list.
 *
 * - Optimistic: select() sends at once and `option` shows the pick from then on, held until HA reports it or the hold
 *   (`hold`, the card's write_hold) expires.
 * - The raw option from `attributes.options` is sent, never a label; an option the entity does not list is never sent.
 * - Effective option: the newest outstanding pick in the echo record (an echo ends the oldest outstanding pick of that
 *   option and every older one; a failed call ends its own pick; all end 10 s, or the hold when longer, after the last
 *   send; a short or zero write_hold does not end it), else the HA state. A
 *   pick equal to it sends nothing, so a pick equal to the HA state with nothing sent sends nothing, and picking B then
 *   A again before B's echo sends A. An echo of the newest pick ends the hold of older picks too.
 * - Silent revert (WriterOptions.silentFailure): when HA raises, the pick rolls back to the HA state (or an earlier
 *   held pick) with `error` left null; the console gets the one fixed line and HA's own toast is the only message.
 */
export class SelectWriter extends EntityWriter<SelectPatch> {
  constructor(entityId: string, opts: SelectWriterOptions = {}) {
    // build() reads the writer's echo base; the writer exists only after super(), so build reads it through `self`.
    const self: { w?: SelectWriter } = {};
    super(entityId, {
      ...opts,
      stateOf: (e, key) => (key === 'option' ? e.state : e.attributes[key]),
      silentFailure: true,
      build: (change, entity, baseline) => buildSelectCall(change, entity, baseline, self.w?.unechoed('option')),
      // 0 ms: a pick is sent at once (WriteQueue debounce with ms <= 0 flushes on set).
      schedule: debounceWrites(0),
    });
    self.w = this;
    this.trackEchoes = true;
    this.echoEndsOlder = true;
  }

  /** The option to show: the held pick, else the HA state; undefined without an entity. */
  get option(): string | undefined {
    const local = this.local.option;
    return typeof local === 'string' ? local : this.entity()?.state;
  }

  /** Pick `option` (a raw option from `attributes.options`). */
  select(option: string): void {
    if (typeof option !== 'string') return;
    this.set({ option });
  }
}
