import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Device {
  stored?: string;
  pointer?: 'fine' | 'coarse';
  cores?: number;
  memory?: number;
}

/** The store reads the device level from the page's storage, and a computer from its pointer, cores and memory. */
const load = async ({ stored, pointer = 'coarse', cores = 8, memory = 8 }: Device = {}) => {
  vi.resetModules();
  const storage = new Map<string, string>(stored ? [['ff_liquid_level', stored]] : []);
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) });
  vi.stubGlobal('window', {
    matchMedia: (q: string) => ({ matches: pointer === 'fine' && q === '(pointer: fine)' }),
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  vi.stubGlobal('navigator', { hardwareConcurrency: cores, deviceMemory: memory });
  return await import('../liquid');
};

describe('liquid glass', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('is on for the Liquid Glass style only', async () => {
    const m = await load();
    m.setLiquidSettings('liquid', 'high');
    expect(m.getLiquid().on).toBe(true);
    for (const style of ['glass', 'minimal', 'neumorphic']) {
      m.setLiquidSettings(style, 'high');
      expect(m.getLiquid().on, style).toBe(false);
    }
  });

  it('keeps cards plain on a phone unless Full is chosen, because every refracting card costs frame time', async () => {
    const phone = await load({ pointer: 'coarse' });
    phone.setLiquidSettings('liquid', 'high');
    expect(phone.getLiquid()).toMatchObject({ on: true, cards: false });
    phone.setLiquidLevel('full');
    expect(phone.getLiquid()).toMatchObject({ on: true, cards: true });
  });

  it('lets Auto refract cards on a computer with enough cores and memory, and not on a weak one', async () => {
    const strong = await load({ pointer: 'fine', cores: 8, memory: 8 });
    strong.setLiquidSettings('liquid', 'high');
    expect(strong.getLiquid().cards).toBe(true);
    const fewCores = await load({ pointer: 'fine', cores: 4, memory: 8 });
    fewCores.setLiquidSettings('liquid', 'high');
    expect(fewCores.getLiquid().cards).toBe(false);
    const littleMemory = await load({ pointer: 'fine', cores: 8, memory: 4 });
    littleMemory.setLiquidSettings('liquid', 'high');
    expect(littleMemory.getLiquid().cards).toBe(false);
  });

  it('Light never refracts cards and bends less; Off turns the package off', async () => {
    const m = await load({ pointer: 'fine' });
    m.setLiquidSettings('liquid', 'high');
    m.setLiquidLevel('light');
    expect(m.getLiquid()).toMatchObject({ on: true, cards: false, intensity: 4 });
    m.setLiquidLevel('off');
    expect(m.getLiquid()).toMatchObject({ on: false, cards: false });
  });

  it('follows the glass intensity setting', async () => {
    const m = await load({ stored: 'full' });
    for (const [setting, bend] of [
      ['low', 3],
      ['medium', 5],
      ['high', 6],
    ] as const) {
      m.setLiquidSettings('liquid', setting);
      expect(m.getLiquid().intensity, setting).toBe(bend);
    }
  });

  it('remembers the level on the device, and ignores a value it does not know', async () => {
    const m = await load();
    expect(m.getLiquidLevel()).toBe('auto');
    m.setLiquidLevel('light');
    expect((await load({ stored: 'light' })).getLiquidLevel()).toBe('light');
    expect((await load({ stored: 'loud' })).getLiquidLevel()).toBe('auto');
  });

  it('works where there is no window at all (the tests that render screens as text)', async () => {
    vi.resetModules();
    vi.unstubAllGlobals();
    const m = await import('../liquid');
    expect(() => m.setLiquidSettings('liquid', 'high')).not.toThrow();
    expect(m.getLiquid().cards).toBe(false);
  });
});
