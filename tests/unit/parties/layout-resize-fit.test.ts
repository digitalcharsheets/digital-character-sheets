import { describe, expect, it } from 'vitest';

import type { LayoutScene, LocationScenePlacement } from '@/lib/parties/layout';
import {
  autoFitSceneResize,
  type SceneResizeFit,
  type SceneResizeFitInput,
} from '@/lib/parties/layout-resize-fit';

import { layoutScene, location } from '@tests/support/layout-fixtures';

/**
 * Авто-фит при смене размера сцены в локации: холст растёт до предела
 * `canvasSideLimit`, соседи сдвигаются к ближайшему свободному месту, а
 * сцены вне локации, без смены размера и при уменьшении остаются как были.
 * Локация здесь — только холст; расстановка приходит отдельным массивом.
 */

const A = 'sc_AAAAAAAAAA';
const B = 'sc_BBBBBBBBBB';
const C = 'sc_CCCCCCCCCC';
const D = 'sc_DDDDDDDDDD';

const GRID = { unit: 'ft', size: 5 } as const;

function g(cols: number, rows: number): LayoutScene['grid'] {
  return { cols, rows, ...GRID };
}

function scene(id: string, cols: number, rows: number): LayoutScene {
  return layoutScene({ id, grid: g(cols, rows) });
}

function place(sceneId: string, x: number, y: number): LocationScenePlacement {
  return { sceneId, x, y };
}

function runFit(input: SceneResizeFitInput): SceneResizeFit {
  const result = autoFitSceneResize(input);
  if (!result || result.fit === null) {
    throw new Error(`expected a fit, got ${JSON.stringify(result)}`);
  }
  return result.fit;
}

describe('autoFitSceneResize: no-op', () => {
  it('возвращает null, если сцена не размещена в локации', () => {
    const loc = location();
    expect(
      autoFitSceneResize({
        location: loc,
        placements: [],
        scenes: [scene(A, 8, 8)],
        resizedSceneId: A,
        nextGrid: g(16, 16),
      }),
    ).toBeNull();
    // В локации стоит другая сцена: менять нечего.
    expect(
      autoFitSceneResize({
        location: loc,
        placements: [place(B, 0, 0)],
        scenes: [scene(A, 8, 8), scene(B, 8, 8)],
        resizedSceneId: A,
        nextGrid: g(16, 16),
      }),
    ).toBeNull();
  });

  it('возвращает null, если сцены нет в списке или размер не изменился', () => {
    const loc = location();
    expect(
      autoFitSceneResize({
        location: loc,
        placements: [place(A, 0, 0)],
        scenes: [scene(B, 8, 8)],
        resizedSceneId: A,
        nextGrid: g(16, 16),
      }),
    ).toBeNull();
    expect(
      autoFitSceneResize({
        location: loc,
        placements: [place(A, 0, 0)],
        scenes: [scene(A, 8, 8)],
        resizedSceneId: A,
        nextGrid: g(8, 8),
      }),
    ).toBeNull();
  });

  it('не применяется при противоречивом входе: дубли, висячая ссылка, дробная позиция', () => {
    const loc = location();
    // Позиции в раскладке — целые клетки; 0.5 из токенов сюда не переносится.
    expect(
      autoFitSceneResize({
        location: loc,
        placements: [place(A, 0.5, 0)],
        scenes: [scene(A, 8, 8)],
        resizedSceneId: A,
        nextGrid: g(16, 16),
      }),
    ).toBeNull();
    expect(
      autoFitSceneResize({
        location: loc,
        placements: [place(A, 0, 0), place(A, 8, 0)],
        scenes: [scene(A, 8, 8)],
        resizedSceneId: A,
        nextGrid: g(16, 16),
      }),
    ).toBeNull();
    expect(
      autoFitSceneResize({
        location: loc,
        placements: [place(A, 0, 0), place('sc_UNKNOWN000', 8, 0)],
        scenes: [scene(A, 8, 8)],
        resizedSceneId: A,
        nextGrid: g(16, 16),
      }),
    ).toBeNull();
  });
});

describe('autoFitSceneResize: холст', () => {
  it('расширяет 48×32 под сцену 16×12 на (40,20) до 56×32', () => {
    const fit = runFit({
      location: location({ cols: 48, rows: 32 }),
      placements: [place(A, 40, 20)],
      scenes: [scene(A, 8, 8)],
      resizedSceneId: A,
      nextGrid: g(16, 12),
    });
    expect(fit).toEqual({
      location: {
        cols: 56,
        rows: 32,
        placements: [{ sceneId: A, x: 40, y: 20 }],
      },
      changed: true,
      movedSceneIds: [],
    });
  });

  it('расширяет 48×32 под сцену 24×24 на (40,20) до 64×44', () => {
    const fit = runFit({
      location: location({ cols: 48, rows: 32 }),
      placements: [place(A, 40, 20)],
      scenes: [scene(A, 8, 8)],
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(fit.location).toEqual({
      cols: 64,
      rows: 44,
      placements: [{ sceneId: A, x: 40, y: 20 }],
    });
    expect(fit.changed).toBe(true);
    expect(fit.movedSceneIds).toEqual([]);
  });

  it('рост в пределах холста не меняет локацию (changed=false)', () => {
    const fit = runFit({
      location: location({ cols: 72, rows: 48 }),
      placements: [place(A, 10, 10)],
      scenes: [scene(A, 16, 12)],
      resizedSceneId: A,
      nextGrid: g(24, 16),
    });
    expect(fit).toEqual({
      location: {
        cols: 72,
        rows: 48,
        placements: [{ sceneId: A, x: 10, y: 10 }],
      },
      changed: false,
      movedSceneIds: [],
    });
  });

  it('уменьшение сцены не двигает соседей и не меняет холст', () => {
    const placements = [place(A, 0, 0), place(B, 24, 0)];
    const fit = runFit({
      location: location({ cols: 48, rows: 32 }),
      placements,
      scenes: [scene(A, 24, 24), scene(B, 16, 16)],
      resizedSceneId: A,
      nextGrid: g(16, 12),
    });
    expect(fit.location).toEqual({ cols: 48, rows: 32, placements });
    expect(fit.changed).toBe(false);
    expect(fit.movedSceneIds).toEqual([]);
  });
});

describe('autoFitSceneResize: нахлёст и сдвиг соседей', () => {
  it('сдвигает перекрытого соседа на ближайшее свободное место, дальних не трогает', () => {
    const fit = runFit({
      location: location({ cols: 48, rows: 32 }),
      placements: [place(A, 0, 0), place(B, 16, 0), place(C, 32, 16)],
      scenes: [scene(A, 16, 16), scene(B, 16, 16), scene(C, 16, 16)],
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(fit).toEqual({
      location: {
        cols: 48,
        rows: 32,
        placements: [
          { sceneId: A, x: 0, y: 0 },
          { sceneId: B, x: 24, y: 0 },
          { sceneId: C, x: 32, y: 16 },
        ],
      },
      changed: true,
      movedSceneIds: [B],
    });
  });

  it('при равном смещении выбирает меньшие x, затем y', () => {
    // B на (8,8) внутри новой сцены A (16×16): (8,16) и (16,8) равно близки,
    // побеждает меньший x.
    const fit = runFit({
      location: location({ cols: 48, rows: 32 }),
      placements: [place(A, 0, 0), place(B, 8, 8)],
      scenes: [scene(A, 8, 8), scene(B, 8, 8)],
      resizedSceneId: A,
      nextGrid: g(16, 16),
    });
    expect(fit.location.placements).toEqual([
      { sceneId: A, x: 0, y: 0 },
      { sceneId: B, x: 8, y: 16 },
    ]);
    expect(fit.movedSceneIds).toEqual([B]);
  });

  it('расталкивает несколько соседей в порядке location.scenes', () => {
    const fit = runFit({
      location: location({ cols: 48, rows: 32 }),
      placements: [place(A, 0, 0), place(B, 16, 0), place(C, 16, 16)],
      scenes: [scene(A, 16, 16), scene(B, 16, 16), scene(C, 16, 16)],
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(fit.location.placements).toEqual([
      { sceneId: A, x: 0, y: 0 },
      { sceneId: B, x: 24, y: 0 },
      { sceneId: C, x: 24, y: 16 },
    ]);
    expect(fit.movedSceneIds).toEqual([B, C]);
    expect(fit.changed).toBe(true);
  });

  it('не мутирует входные массивы и объекты', () => {
    const loc = location({ cols: 48, rows: 32 });
    const placements = [place(A, 0, 0), place(B, 16, 0)];
    const scenes = [scene(A, 16, 16), scene(B, 16, 16)];
    const snapshot = JSON.parse(JSON.stringify({ loc, placements, scenes }));
    const fit = runFit({
      location: loc,
      placements,
      scenes,
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(fit.changed).toBe(true);
    expect({ loc, placements, scenes }).toEqual(snapshot);
  });
});

describe('autoFitSceneResize: пределы холста', () => {
  it('150×150: сцену на (140,140) с новым размером 24×24 переселяет в (126,126)', () => {
    const fit = runFit({
      location: location({ cols: 150, rows: 150 }),
      placements: [place(A, 140, 140)],
      scenes: [scene(A, 4, 4)],
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(fit.location).toEqual({
      cols: 150,
      rows: 150,
      placements: [{ sceneId: A, x: 126, y: 126 }],
    });
    expect(fit.changed).toBe(true);
    expect(fit.movedSceneIds).toEqual([A]);
  });

  it('150×150: сосед рядом с ближайшим местом заставляет выбрать следующее', () => {
    const fit = runFit({
      location: location({ cols: 150, rows: 150 }),
      placements: [place(A, 140, 0), place(B, 126, 0)],
      scenes: [scene(A, 4, 4), scene(B, 4, 4)],
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(fit.location.placements).toEqual([
      { sceneId: A, x: 126, y: 4 },
      { sceneId: B, x: 126, y: 0 },
    ]);
    expect(fit.movedSceneIds).toEqual([A]);
  });

  it('легаси 200×100: ширина не растёт выше 200, сцена переселяется в пределах холста', () => {
    const fit = runFit({
      location: location({ cols: 200, rows: 100 }),
      placements: [place(A, 190, 0)],
      scenes: [scene(A, 8, 8)],
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(fit.location).toEqual({
      cols: 200,
      rows: 100,
      placements: [{ sceneId: A, x: 176, y: 0 }],
    });
    expect(fit.movedSceneIds).toEqual([A]);
  });

  it('легаси 200×100: сторона ≤150 может вырасти, здесь высота до 114', () => {
    const fit = runFit({
      location: location({ cols: 200, rows: 100 }),
      placements: [place(A, 190, 90)],
      scenes: [scene(A, 8, 8)],
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(fit.location).toEqual({
      cols: 200,
      rows: 114,
      placements: [{ sceneId: A, x: 176, y: 90 }],
    });
  });

  it('возвращает resize_no_space, если 36 сцен 24×24 закрывают все окна 150×150', () => {
    const blockers: LayoutScene[] = [];
    const placements: LocationScenePlacement[] = [];
    let index = 0;
    for (let x = 0; x + 24 <= 150; x += 24) {
      for (let y = 0; y + 24 <= 150; y += 24) {
        const id = `sc_B${String(index).padStart(9, '0')}`;
        index += 1;
        blockers.push(scene(id, 24, 24));
        placements.push(place(id, x, y));
      }
    }
    // A стоит в щели у правого края и не пересекает сетку блокеров.
    placements.push(place(A, 146, 0));
    const scenes = [...blockers, scene(A, 4, 4)];

    const result = autoFitSceneResize({
      location: location({ cols: 150, rows: 150 }),
      placements,
      scenes,
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(result).toEqual({ fit: null, reason: 'resize_no_space' });
  });

  it('повторный вызов на уже подогнанной раскладке — no-op', () => {
    const fit = runFit({
      location: location({ cols: 48, rows: 32 }),
      placements: [place(A, 40, 20)],
      scenes: [scene(A, 8, 8)],
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(
      autoFitSceneResize({
        location: { cols: fit.location.cols, rows: fit.location.rows },
        placements: fit.location.placements,
        scenes: [scene(A, 24, 24)],
        resizedSceneId: A,
        nextGrid: g(24, 24),
      }),
    ).toBeNull();
  });

  it('оставляет запасного соседа за пределами зоны сдвига (D не перекрыт)', () => {
    // D стоит вплотную к B, но не к новой сцене; сдвиг B не должен его задеть.
    const fit = runFit({
      location: location({ cols: 72, rows: 32 }),
      placements: [place(A, 0, 0), place(B, 16, 0), place(D, 40, 0)],
      scenes: [scene(A, 16, 16), scene(B, 16, 16), scene(D, 16, 16)],
      resizedSceneId: A,
      nextGrid: g(24, 24),
    });
    expect(fit.location.placements).toEqual([
      { sceneId: A, x: 0, y: 0 },
      { sceneId: B, x: 24, y: 0 },
      { sceneId: D, x: 40, y: 0 },
    ]);
    expect(fit.movedSceneIds).toEqual([B]);
  });
});
