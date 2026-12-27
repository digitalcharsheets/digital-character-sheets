// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { replaceGmQuery } from '@/components/parties/gm-query';

/**
 * ─── LANDMARK: GM WORKSPACE QUERY ─────────────────────────────────────────
 * Внутренние переходы мастерской меняют `scene`/`mode` через replaceState:
 * остальные параметры, hash и длина истории не меняются.
 */
describe('replaceGmQuery', () => {
  beforeEach(() => {
    window.history.replaceState(
      null,
      '',
      '/tables/p_1/gm?mode=run&scene=sc_a&chapter=ch_1#map',
    );
  });

  it('заменяет сцену, сохраняя режим, главу, hash и длину истории', () => {
    const length = window.history.length;
    replaceGmQuery({ scene: 'sc_b' });
    expect(window.location.pathname).toBe('/tables/p_1/gm');
    expect(window.location.search).toBe('?mode=run&scene=sc_b&chapter=ch_1');
    expect(window.location.hash).toBe('#map');
    expect(window.history.length).toBe(length);
  });

  it('null удаляет только указанный параметр', () => {
    replaceGmQuery({ scene: null });
    expect(window.location.search).toBe('?mode=run&chapter=ch_1');
  });
});
