// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import {
  buildSceneExport,
  type SceneExportEnv,
} from '@/components/scene/scene-export';
import { SCENE_EXPORT_MAX_PNG_DIMENSION } from '@/lib/scene';

import {
  blobText,
  expectCode,
  pngRequest,
  setupEnv,
} from '@tests/support/scene-export-mocks';

/**
 * PNG-экспорт (G5.2): растеризация SVG → canvas → Blob через `toBlob`,
 * размеры/фон/масштаб, ошибки и отмена. Браузерные Image/Canvas/URL
 * подменяются через `env` (моки — в `tests/support/scene-export-mocks.ts`).
 * Чистый расчёт размера/фона — в `scene-export-plan.test.ts`, скачивание —
 * в `scene-export-download.test.ts`.
 */

describe('buildSceneExport: PNG', () => {
  it('PNG flat: рисует на канвасе 2×, заливает фон сцены и кодирует в image/png', async () => {
    const { env, canvas, createImage, createObjectURL, revokeObjectURL } =
      setupEnv();
    const request = pngRequest(env);
    const result = await buildSceneExport(request);
    expect(result).toMatchObject({
      filename: 'Затопленный_зал-flat.png',
      format: 'png',
      view: 'flat',
      width: 1920,
      height: 1280,
    });
    expect(result.blob.type).toBe('image/png');
    expect(result.bytes).toBe(result.blob.size);
    expect(await blobText(result.blob)).toBe('png-bytes');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const svgBlob = createObjectURL.mock.calls[0][0] as Blob;
    expect(svgBlob.type).toBe('image/svg+xml;charset=utf-8');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:scene-svg');
    expect(createImage).toHaveBeenCalledTimes(1);

    expect(canvas.canvas.width).toBe(1920);
    expect(canvas.canvas.height).toBe(1280);
    expect(canvas.log.fill).toEqual([
      { style: '#202531', rect: [0, 0, 1920, 1280] },
    ]);
    expect(canvas.log.drawn).toHaveLength(1);
    expect(canvas.log.drawn[0].args).toEqual([0, 0, 1920, 1280]);
    expect(canvas.log.toBlobTypes).toEqual(['image/png']);
  });

  it('PNG: фон transparent/paper/кастомный и background none', async () => {
    const transparent = setupEnv();
    await buildSceneExport(
      pngRequest(transparent.env, { background: 'transparent' }),
    );
    expect(transparent.canvas.log.fill).toEqual([]);
    expect(transparent.canvas.log.drawn).toHaveLength(1);

    const custom = setupEnv();
    await buildSceneExport(pngRequest(custom.env, { background: '#ffffff' }));
    expect(custom.canvas.log.fill[0].style).toBe('#ffffff');

    const paper = setupEnv();
    await buildSceneExport(pngRequest(paper.env, {}, { background: 'paper' }));
    expect(paper.canvas.log.fill[0].style).toBe('#efe9db');

    const none = setupEnv();
    await buildSceneExport(pngRequest(none.env, {}, { background: 'none' }));
    expect(none.canvas.log.fill).toEqual([]);
  });

  it('PNG: масштаб 1×/0.5× и потолок 4096 px; невалидный фон/масштаб — до загрузки', async () => {
    const one = setupEnv();
    const atOne = await buildSceneExport(pngRequest(one.env, { scale: 1 }));
    expect([atOne.width, atOne.height]).toEqual([960, 640]);
    expect(one.canvas.canvas.width).toBe(960);

    const half = setupEnv();
    const atHalf = await buildSceneExport(pngRequest(half.env, { scale: 0.5 }));
    expect([atHalf.width, atHalf.height]).toEqual([480, 320]);

    const capped = setupEnv();
    const atMax = await buildSceneExport(
      pngRequest(capped.env, { scale: 100 }),
    );
    expect(atMax.width).toBe(SCENE_EXPORT_MAX_PNG_DIMENSION);
    expect(capped.canvas.canvas.width).toBe(SCENE_EXPORT_MAX_PNG_DIMENSION);

    const badBackground = setupEnv();
    await expectCode(
      buildSceneExport(
        pngRequest(badBackground.env, { background: 'url(http://x)' }),
      ),
      'invalid-background',
    );
    expect(badBackground.createImage).not.toHaveBeenCalled();
    expect(badBackground.revokeObjectURL).not.toHaveBeenCalled();

    const badScale = setupEnv();
    await expectCode(
      buildSceneExport(pngRequest(badScale.env, { scale: 0 })),
      'invalid-scale',
    );
    expect(badScale.createImage).not.toHaveBeenCalled();
  });
});

describe('buildSceneExport: ошибки и отмена PNG', () => {
  it('сбой загрузки SVG: rasterize-failed, Blob URL освобождён, канвас не трогали', async () => {
    for (const image of ['error', 'throw'] as const) {
      const { env, createCanvas, revokeObjectURL } = setupEnv({ image });
      await expectCode(buildSceneExport(pngRequest(env)), 'rasterize-failed');
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:scene-svg');
      expect(createCanvas).not.toHaveBeenCalled();
    }
  });

  it('нет 2D-контекста / toBlob: canvas-unavailable и encode-failed', async () => {
    const noContext = setupEnv({ canvas: { context: 'null' } });
    await expectCode(
      buildSceneExport(pngRequest(noContext.env)),
      'canvas-unavailable',
    );
    expect(noContext.revokeObjectURL).toHaveBeenCalled();
    expect(noContext.canvas.log.toBlobTypes).toEqual([]);

    for (const toBlob of ['null', 'throw', 'missing'] as const) {
      const broken = setupEnv({ canvas: { toBlob } });
      await expectCode(
        buildSceneExport(pngRequest(broken.env)),
        'encode-failed',
      );
      expect(broken.revokeObjectURL).toHaveBeenCalled();
    }
  });

  it('отмена до старта и во время загрузки/кодирования — aborted без утечек', async () => {
    const pre = setupEnv();
    const controller = new AbortController();
    controller.abort();
    await expectCode(
      buildSceneExport({ ...pngRequest(pre.env), signal: controller.signal }),
      'aborted',
    );
    expect(pre.createImage).not.toHaveBeenCalled();
    expect(pre.createObjectURL).not.toHaveBeenCalled();

    const loading = setupEnv({ image: 'pending' });
    const loadingController = new AbortController();
    const loadingPromise = buildSceneExport({
      ...pngRequest(loading.env),
      signal: loadingController.signal,
    });
    loadingController.abort();
    await expectCode(loadingPromise, 'aborted');
    expect(loading.revokeObjectURL).toHaveBeenCalledWith('blob:scene-svg');

    const encoding = setupEnv({ canvas: { toBlob: 'pending' } });
    const encodingController = new AbortController();
    const encodingPromise = buildSceneExport({
      ...pngRequest(encoding.env),
      png: { signal: encodingController.signal },
    });
    await vi.waitFor(() => {
      expect(encoding.canvas.pending()).not.toBeNull();
    });
    encodingController.abort();
    await expectCode(encodingPromise, 'aborted');
    expect(encoding.revokeObjectURL).toHaveBeenCalledWith('blob:scene-svg');
  });

  it('без Image в окружении — dom-unavailable', async () => {
    vi.stubGlobal('Image', undefined);
    try {
      const { env } = setupEnv();
      const withoutImage: SceneExportEnv = {
        ...env,
        createImage: undefined,
      };
      await expectCode(
        buildSceneExport(pngRequest(withoutImage)),
        'dom-unavailable',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
