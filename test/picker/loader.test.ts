// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// loadHaSelectors (plan 2.1.1, D-6, V0 (a)). The result is cached once per document (a module-level promise), so each
// test imports a fresh module. "ha-selector already defined" is stubbed through customElements.get for that one name and
// restored after the test: a real define cannot be removed and would leak into every later test (order-independent,
// green under --sequence.shuffle).
type Loader = typeof import('../../src/picker/loader');
const fresh = async (): Promise<Loader> => {
  vi.resetModules();
  return import('../../src/picker/loader');
};
const win = window as unknown as { loadCardHelpers?: unknown };

class TileStub extends HTMLElement {
  static getConfigElement = vi.fn(async () => document.createElement('div'));
}
customElements.define('c1-tile-stub', TileStub);

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  TileStub.getConfigElement.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  delete win.loadCardHelpers;
});

/** The single warning: one fixed string argument, nothing from the error, the config or the page. */
function expectOneFixedWarning(): void {
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0]).toHaveLength(1);
  expect(warn.mock.calls[0][0]).toBe('liquid-core: Home Assistant selectors are not available, the built-in pickers are used');
}

describe('loadHaSelectors', () => {
  it('without loadCardHelpers: false, one fixed warning, cached for the document (no retry)', async () => {
    const { loadHaSelectors } = await fresh();
    const first = loadHaSelectors();
    expect(await first).toBe(false);
    win.loadCardHelpers = vi.fn();
    expect(loadHaSelectors()).toBe(first);
    expect(await loadHaSelectors()).toBe(false);
    expect(win.loadCardHelpers).not.toHaveBeenCalled();
    expectOneFixedWarning();
  });

  it('the tile editor trick: a tile card, its getConfigElement, then whenDefined(ha-selector); true, no warning', async () => {
    const created: unknown[] = [];
    win.loadCardHelpers = vi.fn(async () => ({
      createCardElement: (config: unknown) => {
        created.push(config);
        return document.createElement('c1-tile-stub');
      },
    }));
    const whenDefined = vi.spyOn(customElements, 'whenDefined').mockResolvedValue(HTMLElement as unknown as CustomElementConstructor);
    const { loadHaSelectors } = await fresh();
    expect(await loadHaSelectors()).toBe(true);
    expect(created).toEqual([{ type: 'tile', entity: expect.any(String) }]);
    expect(TileStub.getConfigElement).toHaveBeenCalledTimes(1);
    expect(whenDefined).toHaveBeenCalledWith('ha-selector');
    expect(warn).not.toHaveBeenCalled();
  });

  it('times out: false after timeoutMs when ha-selector never gets defined', async () => {
    win.loadCardHelpers = async () => ({ createCardElement: () => document.createElement('c1-tile-stub') });
    vi.spyOn(customElements, 'whenDefined').mockReturnValue(new Promise(() => undefined));
    const { loadHaSelectors } = await fresh();
    const started = Date.now();
    expect(await loadHaSelectors(20)).toBe(false);
    expect(Date.now() - started).toBeGreaterThanOrEqual(15);
    expectOneFixedWarning();
  });

  it('times out also when loadCardHelpers itself never answers', async () => {
    win.loadCardHelpers = () => new Promise(() => undefined);
    const { loadHaSelectors } = await fresh();
    expect(await loadHaSelectors(10)).toBe(false);
    expectOneFixedWarning();
  });

  it('a throw anywhere resolves false and logs nothing of the error', async () => {
    for (const helpers of [
      async () => {
        throw new Error('lh_fixture_secret');
      },
      async () => ({
        createCardElement: () => {
          throw new Error('lh_fixture_secret');
        },
      }),
    ]) {
      warn.mockClear();
      win.loadCardHelpers = helpers;
      const { loadHaSelectors } = await fresh();
      expect(await loadHaSelectors()).toBe(false);
      expectOneFixedWarning();
      expect(JSON.stringify(warn.mock.calls)).not.toContain('lh_fixture_secret');
    }
  });

  it('a card element without getConfigElement resolves false', async () => {
    win.loadCardHelpers = async () => ({ createCardElement: () => document.createElement('div') });
    const { loadHaSelectors } = await fresh();
    expect(await loadHaSelectors()).toBe(false);
    expectOneFixedWarning();
  });

  it('ha-selector already defined: true at once, loadCardHelpers untouched, no warning', async () => {
    win.loadCardHelpers = vi.fn();
    const realGet = customElements.get.bind(customElements);
    const defined = class extends HTMLElement {};
    vi.spyOn(customElements, 'get').mockImplementation((name: string) => (name === 'ha-selector' ? defined : realGet(name)));
    const { loadHaSelectors } = await fresh();
    expect(await loadHaSelectors()).toBe(true);
    expect(win.loadCardHelpers).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
