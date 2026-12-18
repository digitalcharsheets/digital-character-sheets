import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { SceneTextureDefs } from '@/components/scene/scene-texture-defs';
import {
  SCENE_PALETTE,
  shadeHex,
  textureBaseFillUrl,
  textureFillUrl,
  texturePatternId,
  texturePatterns,
  textureRoleSurface,
  wallFaceBaseColor,
  wallFacePatternSurface,
  type SceneBackground,
  type SceneTexture,
  type TexturePatternSpec,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SURFACE TEXTURE ENGINE ─────────────────────────────────────
 * Контракт данных фактур: какие поверхности получает плоская карта и диорама,
 * размеры тайлов, привязка к палитре, `patternTransform` граней стен,
 * уникальные id и детерминизм. Рендер-разметку проверяет
 * `scene-svg-texture.test.ts`, здесь — только чистые данные и defs-компонент.
 */

const FLAT_SURFACES = [
  'base',
  'floor',
  'water',
  'hazard',
  'decor',
  'wall',
] as const;
const DIORAMA_SURFACES = [
  'base',
  'floor',
  'water',
  'hazard',
  'decor',
  'wall-top',
  'wall-side-x',
  'wall-side-y',
] as const;

const TILES: Record<string, readonly [number, number]> = {
  base: [40, 40],
  floor: [80, 80],
  water: [140, 72],
  hazard: [32, 32],
  decor: [40, 44],
  wall: [32, 32],
  'wall-top': [40, 40],
  'wall-side-x': [32, 16],
  'wall-side-y': [32, 16],
};

const ISO_TRANSFORMS: Record<string, string> = {
  'wall-top': 'matrix(0.866 0.5 -0.866 0.5 0 0)',
  'wall-side-x': 'matrix(1 0.577 0 1 0 0)',
  'wall-side-y': 'matrix(1 -0.577 0 1 0 0)',
};

interface SpecOptions {
  background?: SceneBackground;
  renderer?: 'flat' | 'diorama';
}

function specsOf(texture: SceneTexture, options: SpecOptions = {}) {
  return texturePatterns(texture, 'p', {
    background: options.background ?? 'stone-dark',
    renderer: options.renderer ?? 'flat',
  });
}

function surfacesOf(texture: SceneTexture, options: SpecOptions = {}) {
  return specsOf(texture, options).map((spec) => spec.surface);
}

const DIORAMA_ONLY = new Set(['wall-top', 'wall-side-x', 'wall-side-y']);

function specFor(
  surface: string,
  texture: SceneTexture = 'soft',
  options: SpecOptions = {},
): TexturePatternSpec {
  const renderer =
    options.renderer ?? (DIORAMA_ONLY.has(surface) ? 'diorama' : 'flat');
  const found = specsOf(texture, { ...options, renderer }).find(
    (spec) => spec.surface === surface,
  );
  if (!found) throw new Error(`нет паттерна ${surface}`);
  return found;
}

function backgroundFill(spec: TexturePatternSpec): string | undefined {
  const first = spec.shapes[0];
  return first?.kind === 'rect' ? first.fill : undefined;
}

function peakOpacity(spec: TexturePatternSpec): number {
  return Math.max(
    0,
    ...spec.shapes.map((shape) => {
      if (shape.kind !== 'path') return shape.opacity ?? 0;
      return Math.max(shape.strokeOpacity ?? 0, shape.fillOpacity ?? 0);
    }),
  );
}

function renderDefs(
  texture: SceneTexture,
  background: SceneBackground = 'stone-dark',
  renderer: 'flat' | 'diorama' = 'flat',
): string {
  return renderToStaticMarkup(
    createElement(SceneTextureDefs, {
      texture,
      prefix: 'p',
      background,
      renderer,
    }),
  );
}

describe('surface-texture: состав паттернов', () => {
  it('off не создаёт паттернов ни для одной карты и фона', () => {
    for (const renderer of ['flat', 'diorama'] as const) {
      for (const background of ['stone-dark', 'paper', 'none'] as const) {
        expect(specsOf('off', { renderer, background })).toEqual([]);
      }
    }
  });

  it('soft и strong дают полный набор поверхностей плоской карты', () => {
    for (const texture of ['soft', 'strong'] as const) {
      expect(surfacesOf(texture)).toEqual([...FLAT_SURFACES]);
    }
  });

  it('диорама получает ещё и три грани стены вместо штриха', () => {
    for (const texture of ['soft', 'strong'] as const) {
      expect(surfacesOf(texture, { renderer: 'diorama' })).toEqual([
        ...DIORAMA_SURFACES,
      ]);
    }
    expect(surfacesOf('soft')).not.toContain('wall-top');
    expect(surfacesOf('soft', { renderer: 'diorama' })).not.toContain('wall');
  });

  it('без фона база не создаётся, остальные поверхности остаются', () => {
    for (const renderer of ['flat', 'diorama'] as const) {
      const surfaces = surfacesOf('soft', { renderer, background: 'none' });
      expect(surfaces).not.toContain('base');
      expect(surfaces).toContain('floor');
      expect(surfaces).toContain('water');
    }
  });

  it('тайлы привязаны к клетке 40 px (плита 2×2, вода 3.5×1.8 и т.д.)', () => {
    for (const texture of ['soft', 'strong'] as const) {
      for (const spec of specsOf(texture, { renderer: 'diorama' })) {
        expect([spec.width, spec.height], spec.surface).toEqual(
          TILES[spec.surface],
        );
      }
    }
  });
});

describe('surface-texture: patternTransform граней диорамы', () => {
  it('верх — изометрия, бока — скосы ±30°, остальные без трансформа', () => {
    const specs = specsOf('soft', { renderer: 'diorama' });
    for (const spec of specs) {
      expect(spec.patternTransform, spec.surface).toBe(
        ISO_TRANSFORMS[spec.surface],
      );
    }
    for (const spec of specsOf('strong')) {
      expect(spec.patternTransform, spec.surface).toBeUndefined();
    }
  });

  it('имена граней и их поверхности согласованы', () => {
    expect(wallFacePatternSurface('top')).toBe('wall-top');
    expect(wallFacePatternSurface('side-x')).toBe('wall-side-x');
    expect(wallFacePatternSurface('side-y')).toBe('wall-side-y');
    expect(wallFaceBaseColor('top')).toBe(SCENE_PALETTE.wallEdge);
    expect(wallFaceBaseColor('side-x')).toBe(
      shadeHex(SCENE_PALETTE.wallEdge, 0.56),
    );
    expect(wallFaceBaseColor('side-y')).toBe(
      shadeHex(SCENE_PALETTE.wallEdge, 0.7),
    );
  });
});

describe('surface-texture: палитра и уровни', () => {
  it('фон паттерна — цвет роли/грани/базы из SCENE_PALETTE', () => {
    expect(backgroundFill(specFor('base'))).toBe(SCENE_PALETTE.mapBase);
    expect(
      backgroundFill(specFor('base', 'soft', { background: 'paper' })),
    ).toBe(SCENE_PALETTE.paperBase);
    expect(backgroundFill(specFor('floor'))).toBe(SCENE_PALETTE.floor);
    expect(backgroundFill(specFor('water'))).toBe(SCENE_PALETTE.water);
    expect(backgroundFill(specFor('hazard'))).toBe(SCENE_PALETTE.hazard);
    expect(backgroundFill(specFor('decor'))).toBe(SCENE_PALETTE.decor);
    expect(backgroundFill(specFor('wall'))).toBe(SCENE_PALETTE.wall);
    expect(backgroundFill(specFor('wall-top'))).toBe(SCENE_PALETTE.wallEdge);
    expect(backgroundFill(specFor('wall-side-x'))).toBe(
      wallFaceBaseColor('side-x'),
    );
    expect(backgroundFill(specFor('wall-side-y'))).toBe(
      wallFaceBaseColor('side-y'),
    );
  });

  it('strong выразительнее soft: больше фигур и выше непрозрачность', () => {
    for (const surface of [...DIORAMA_SURFACES]) {
      const soft = specFor(surface, 'soft', {
        renderer: surface.startsWith('wall-') ? 'diorama' : 'flat',
      });
      const strong = specFor(surface, 'strong', {
        renderer: surface.startsWith('wall-') ? 'diorama' : 'flat',
      });
      expect(strong.shapes.length, surface).toBeGreaterThan(soft.shapes.length);
      expect(peakOpacity(strong), surface).toBeGreaterThan(peakOpacity(soft));
    }
  });

  it('все цвета — производные палитры: без литеральных hex и растров', () => {
    for (const texture of ['soft', 'strong'] as const) {
      for (const renderer of ['flat', 'diorama'] as const) {
        const markup = renderDefs(texture, 'stone-dark', renderer);
        expect(markup).not.toMatch(/#000000|#ffffff/iu);
        expect(markup).not.toContain('<filter');
        expect(markup).not.toContain('<image');
        expect(markup).not.toContain('data:');
        expect(markup).not.toContain('feTurbulence');
      }
    }
  });
});

describe('surface-texture: роли и id', () => {
  it('textureRoleSurface покрывает роли и пропускает дверь', () => {
    expect(textureRoleSurface('floor')).toBe('floor');
    expect(textureRoleSurface('water')).toBe('water');
    expect(textureRoleSurface('hazard')).toBe('hazard');
    expect(textureRoleSurface('decor')).toBe('decor');
    expect(textureRoleSurface('wall')).toBe('wall');
    expect(textureRoleSurface('door')).toBeNull();
  });

  it('id и url паттерна строятся из префикса и поверхности', () => {
    expect(texturePatternId('scene-tex-sc_AAAA-_R_0_', 'floor')).toBe(
      'scene-tex-sc_AAAA-_R_0_-tex-floor',
    );
    expect(textureFillUrl('p', 'wall')).toBe('url(#p-tex-wall)');
    for (const spec of specsOf('soft', { renderer: 'diorama' })) {
      const id = texturePatternId('p', spec.surface);
      expect(id).toMatch(/^[A-Za-z_][A-Za-z0-9_.-]*$/u);
      expect(textureFillUrl('p', spec.surface)).toBe(`url(#${id})`);
    }
  });

  it('textureBaseFillUrl включается только с фактурой и видимым фоном', () => {
    expect(textureBaseFillUrl('off', 'p', 'stone-dark', 'flat')).toBeNull();
    expect(textureBaseFillUrl('soft', 'p', 'none', 'flat')).toBeNull();
    expect(textureBaseFillUrl('strong', 'p', 'none', 'diorama')).toBeNull();
    expect(textureBaseFillUrl('soft', 'p', 'stone-dark', 'flat')).toBe(
      'url(#p-tex-base)',
    );
    expect(textureBaseFillUrl('strong', 'p', 'paper', 'diorama')).toBe(
      'url(#p-tex-base)',
    );
  });

  it('shadeHex нормализует короткий hex и не ломается на не-hex', () => {
    expect(shadeHex('#4d566c', 0.56)).toBe('#2b303c');
    expect(shadeHex('#fff', 0.5)).toBe('#808080');
    expect(shadeHex('not-a-colour', 0.5)).toBe('not-a-colour');
    expect(shadeHex('#4d566c', 1)).toBe('#4d566c');
  });
});

describe('surface-texture: SceneTextureDefs', () => {
  it('off не рендерит ничего и не добавляет <defs>', () => {
    expect(renderDefs('off')).toBe('');
    expect(renderDefs('off', 'paper', 'diorama')).toBe('');
  });

  it('рендерит <pattern> без <defs>-обёртки и с нужными id', () => {
    const flat = renderDefs('soft');
    expect(flat).not.toContain('<defs');
    expect(
      [...flat.matchAll(/<pattern id="([^"]+)"/gu)].map((m) => m[1]),
    ).toEqual(FLAT_SURFACES.map((surface) => texturePatternId('p', surface)));
    for (const surface of FLAT_SURFACES) {
      expect(flat).toContain(`<pattern id="p-tex-${surface}"`);
    }
    expect(flat).toContain('patternUnits="userSpaceOnUse"');
  });

  it('диорама рендерит грани стен с изометрическим patternTransform', () => {
    const markup = renderDefs('strong', 'paper', 'diorama');
    const ids = [...markup.matchAll(/<pattern id="([^"]+)"/gu)].map(
      (m) => m[1],
    );
    expect(ids).toHaveLength(DIORAMA_SURFACES.length);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [surface, transform] of Object.entries(ISO_TRANSFORMS)) {
      expect(markup).toContain(
        `<pattern id="p-tex-${surface}" width="${TILES[surface][0]}" height="${TILES[surface][1]}" patternUnits="userSpaceOnUse" patternTransform="${transform}"`,
      );
    }
    expect(markup).toContain(SCENE_PALETTE.paperBase);
    expect(markup).not.toContain('id="p-tex-wall"');
  });

  it('детерминирован: повторный вызов даёт тот же набор и разметку', () => {
    const options = {
      background: 'stone-dark',
      renderer: 'flat',
    } as const;
    expect(texturePatterns('soft', 'p', options)).toEqual(
      texturePatterns('soft', 'p', options),
    );
    expect(JSON.stringify(texturePatterns('strong', 'p', options))).toBe(
      JSON.stringify(texturePatterns('strong', 'p', options)),
    );
    expect(renderDefs('soft')).toBe(renderDefs('soft'));
    expect(renderDefs('strong', 'paper', 'diorama')).toBe(
      renderDefs('strong', 'paper', 'diorama'),
    );
  });
});
