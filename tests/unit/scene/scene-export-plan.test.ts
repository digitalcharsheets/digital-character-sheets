// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { buildSceneExport } from '@/components/scene/scene-export';
import {
  isSceneExportAbort,
  planSceneExport,
  pngRasterSize,
  resolveExportBackground,
  sanitizeSceneExportName,
  SCENE_EXPORT_MAX_PNG_DIMENSION,
  SCENE_EXPORT_MAX_PNG_PIXELS,
  SCENE_EXPORT_VIEWS,
  SceneExportError,
  sceneExportFileName,
  type SceneExportFormat,
  type SceneExportView,
} from '@/lib/scene';

import {
  EXPORT_IDS,
  exportRenderModel,
  renderExportMarkup,
} from '@tests/support/scene-export-fixtures';
import { blobText } from '@tests/support/scene-export-mocks';

/**
 * Экспорт сцены (G5.2), чистая часть: план (вид/формат/скрытые токены),
 * имена файлов и санитизация, размеры PNG и фон, признак отмены, а также
 * SVG-Blob через `buildSceneExport`. DOM-сериализация — в
 * `scene-export.test.ts`, PNG-растеризация — в `scene-export-png.test.ts`.
 */

describe('план экспорта и имена файлов', () => {
  it('строит план: вид, формат, скрытые/видимые токены, имя файла', () => {
    const model = exportRenderModel();
    const flat = planSceneExport({ scene: model, view: 'flat', format: 'svg' });
    expect(flat).toMatchObject({
      view: 'flat',
      format: 'svg',
      title: 'Затопленный зал',
      filename: 'Затопленный_зал-flat.svg',
      hiddenTokenIds: [EXPORT_IDS.hidden],
    });
    expect(flat.visibleTokenIds).toEqual([
      EXPORT_IDS.pc,
      EXPORT_IDS.npc,
      EXPORT_IDS.noHp,
    ]);
    for (const view of SCENE_EXPORT_VIEWS) {
      for (const format of ['svg', 'png'] as SceneExportFormat[]) {
        const plan = planSceneExport({
          scene: model,
          view,
          format,
          title: 'Тронный зал: "север" / 2',
        });
        expect(plan.filename).toBe(`Тронный_зал_север_2-${view}.${format}`);
        expect(plan.title).toBe('Тронный зал: "север" / 2');
      }
    }
    // Пустой/пробельный title откатывается к имени сцены; длинный режется.
    expect(
      planSceneExport({
        scene: model,
        view: 'flat',
        format: 'svg',
        title: '  ',
      }).title,
    ).toBe('Затопленный зал');
    expect(
      planSceneExport({
        scene: model,
        view: 'flat',
        format: 'svg',
        title: 'т'.repeat(200),
      }).title,
    ).toHaveLength(80);
    expect(
      planSceneExport({
        scene: exportRenderModel({ name: '   ' }),
        view: 'flat',
        format: 'svg',
      }).title,
    ).toBe('scene');
    expect(() =>
      planSceneExport({
        scene: model,
        view: 'iso' as SceneExportView,
        format: 'svg',
      }),
    ).toThrow(SceneExportError);
    expect(() =>
      planSceneExport({
        scene: model,
        view: 'flat',
        format: 'jpeg' as SceneExportFormat,
      }),
    ).toThrow(SceneExportError);
  });

  it('санитизирует имя файла: путь, управляющие символы, длина, резервные имена', () => {
    expect(sanitizeSceneExportName('  Тронный зал  ')).toBe('Тронный_зал');
    expect(sanitizeSceneExportName('a/b\\c:d*e?f"g<h>i|j')).toBe(
      'a_b_c_d_e_f_g_h_i_j',
    );
    expect(sanitizeSceneExportName('..\\..\\etc\\passwd')).toBe('etc_passwd');
    expect(sanitizeSceneExportName('..')).toBe('scene');
    expect(sanitizeSceneExportName('')).toBe('scene');
    expect(sanitizeSceneExportName('   ')).toBe('scene');
    expect(sanitizeSceneExportName('a\u0000b\u001fc')).toBe('a_b_c');
    expect(sanitizeSceneExportName('CON')).toBe('CON_');
    expect(sanitizeSceneExportName('nul')).toBe('nul_');
    expect(sanitizeSceneExportName('x'.repeat(200))).toHaveLength(64);
    expect(sanitizeSceneExportName('ёлка-2026')).toBe('ёлка-2026');
    expect(sceneExportFileName('Зал', 'skew', 'png')).toBe('Зал-skew.png');
    expect(() =>
      sceneExportFileName('Зал', 'bad' as SceneExportView, 'svg'),
    ).toThrow(SceneExportError);
    expect(() =>
      sceneExportFileName('Зал', 'flat', 'gif' as SceneExportFormat),
    ).toThrow(SceneExportError);
  });
});

describe('isSceneExportAbort', () => {
  it('отличает отмену от прочих ошибок экспорта', () => {
    expect(isSceneExportAbort(new SceneExportError('aborted', 'x'))).toBe(true);
    expect(
      isSceneExportAbort(new SceneExportError('rasterize-failed', 'x')),
    ).toBe(false);
    expect(isSceneExportAbort(new Error('aborted'))).toBe(false);
    expect(isSceneExportAbort(null)).toBe(false);
  });
});

describe('pngRasterSize', () => {
  it('по умолчанию 2× от viewBox; масштаб поджимается 0.25…8 и потолками', () => {
    const map = { x: 0, y: 0, width: 960, height: 640 };
    expect(pngRasterSize(map)).toEqual({ width: 1920, height: 1280, scale: 2 });
    expect(pngRasterSize(map, { scale: 1 })).toEqual({
      width: 960,
      height: 640,
      scale: 1,
    });
    expect(pngRasterSize(map, { scale: 0.5 })).toEqual({
      width: 480,
      height: 320,
      scale: 0.5,
    });
    expect(pngRasterSize(map, { scale: 0.01 })).toEqual({
      width: 240,
      height: 160,
      scale: 0.25,
    });
    // 100× поджимается до 8×, но 960×8 > 4096: упираемся в потолок стороны.
    const capped = pngRasterSize(map, { scale: 100 });
    expect(capped.width).toBe(SCENE_EXPORT_MAX_PNG_DIMENSION);
    expect(capped.height).toBe(2731);
    expect(capped.width * capped.height).toBeLessThanOrEqual(
      SCENE_EXPORT_MAX_PNG_PIXELS,
    );
  });

  it('огромный viewBox уменьшается до потолка стороны/площади', () => {
    const huge = pngRasterSize({ x: -100, y: 0, width: 10000, height: 10000 });
    expect(huge.width).toBe(4000);
    expect(huge.height).toBe(4000);
    expect(huge.width * huge.height).toBeLessThanOrEqual(
      SCENE_EXPORT_MAX_PNG_PIXELS,
    );
    const wide = pngRasterSize(
      { x: 0, y: 0, width: 1000, height: 1000 },
      { maxPixels: 100_000 },
    );
    expect(wide.width * wide.height).toBeLessThanOrEqual(100_000);
    expect(wide.width).toBeGreaterThanOrEqual(1);
  });

  it('невалидный масштаб/viewBox — SceneExportError', () => {
    const map = { x: 0, y: 0, width: 100, height: 100 };
    for (const scale of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => pngRasterSize(map, { scale })).toThrow(SceneExportError);
    }
    expect(() => pngRasterSize({ x: 0, y: 0, width: 0, height: 100 })).toThrow(
      SceneExportError,
    );
    expect(() => pngRasterSize(map, { maxDimension: 0 })).toThrow(
      SceneExportError,
    );
    try {
      pngRasterSize(map, { scale: -2 });
    } catch (error) {
      expect((error as SceneExportError).code).toBe('invalid-scale');
    }
  });
});

describe('resolveExportBackground', () => {
  it('scene — цвет сцены; transparent/none — без заливки; CSS-цвет проверяется', () => {
    expect(resolveExportBackground('stone-dark')).toBe('#202531');
    expect(resolveExportBackground('paper')).toBe('#efe9db');
    expect(resolveExportBackground('none')).toBeNull();
    expect(resolveExportBackground('stone-dark', 'scene')).toBe('#202531');
    expect(resolveExportBackground('paper', 'transparent')).toBeNull();
    expect(resolveExportBackground('stone-dark', 'transparent')).toBeNull();
    expect(resolveExportBackground('paper', '#ffffff')).toBe('#ffffff');
    expect(resolveExportBackground('paper', '#abc')).toBe('#abc');
    expect(resolveExportBackground('paper', 'rgb(1, 2, 3)')).toBe(
      'rgb(1, 2, 3)',
    );
    expect(resolveExportBackground('paper', 'rgba(1,2,3,0.5)')).toBe(
      'rgba(1,2,3,0.5)',
    );
    expect(resolveExportBackground('paper', 'white')).toBe('white');
    for (const bad of [
      '',
      'not a color!',
      'url(https://evil.example/x)',
      'red;',
    ]) {
      expect(() => resolveExportBackground('paper', bad)).toThrow(
        SceneExportError,
      );
      try {
        resolveExportBackground('paper', bad);
      } catch (error) {
        expect((error as SceneExportError).code).toBe('invalid-background');
      }
    }
  });
});

describe('buildSceneExport: SVG', () => {
  it('SVG: возвращает Blob с разметкой и именем {scene}-{view}.svg', async () => {
    const model = exportRenderModel();
    const result = await buildSceneExport({
      scene: model,
      view: 'flat',
      format: 'svg',
      svg: renderExportMarkup(model, 'flat'),
    });
    expect(result).toMatchObject({
      filename: 'Затопленный_зал-flat.svg',
      view: 'flat',
      format: 'svg',
      width: 960,
      height: 640,
      bytes: result.blob.size,
    });
    expect(result.blob.type).toBe('image/svg+xml;charset=utf-8');
    const text = await blobText(result.blob);
    expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(
      true,
    );
    expect(text).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(text).not.toContain('tk_0000000003');
  });
});
