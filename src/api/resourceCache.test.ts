import { afterEach, describe, expect, it, vi } from 'vitest';
import { cachedRead, clearResourceCache, setCachePatient } from './resourceCache';

describe('resource cache', () => {
  afterEach(() => {
    clearResourceCache();
    vi.useRealTimers();
  });

  it('deduplicates in-flight reads and reuses a fresh value', async () => {
    setCachePatient('11');
    let calls = 0;
    const load = vi.fn(async () => {
      calls += 1;
      return { n: calls };
    });
    const [a, b] = await Promise.all([
      cachedRead('profile', '', 60_000, load),
      cachedRead('profile', '', 60_000, load),
    ]);
    expect(a).toEqual({ n: 1 });
    expect(b).toEqual({ n: 1 });
    expect(load).toHaveBeenCalledTimes(1);
    const again = await cachedRead('profile', '', 60_000, load);
    expect(again).toEqual({ n: 1 });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does not share entries across patients and drops them on clear', async () => {
    setCachePatient('11');
    await cachedRead('history', 'year=all', 30_000, async () => 'one');
    setCachePatient('22');
    const other = await cachedRead('history', 'year=all', 30_000, async () => 'two');
    expect(other).toBe('two');
    clearResourceCache();
    const fresh = await cachedRead('history', 'year=all', 30_000, async () => 'three');
    expect(fresh).toBe('three');
  });
});
