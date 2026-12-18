import { expect, vi } from 'vitest';

import type { SceneExportEnv } from '@/components/scene/scene-export';

import { exportRenderModel, renderExportMarkup } from './scene-export-fixtures';

/**
 * Моки браузерных Image/Canvas/URL для jsdom-тестов экспорта (G5.2):
 * позволяют проверить размеры канваса, фон, drawImage, toBlob, отмену и
 * освобождение Blob URL без реальной растеризации.
 */

export interface CanvasLog {
  fill: Array<{ style: string; rect: number[] }>;
  drawn: Array<{ image: unknown; args: number[] }>;
  toBlobTypes: unknown[];
}

type ToBlobMode = 'ok' | 'null' | 'throw' | 'missing' | 'pending';

function makeCanvas(
  options: { context?: 'ok' | 'null'; toBlob?: ToBlobMode } = {},
) {
  const log: CanvasLog = { fill: [], drawn: [], toBlobTypes: [] };
  let fillStyle = '';
  let pending: ((blob: Blob | null) => void) | null = null;
  const context = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value: string) {
      fillStyle = value;
    },
    fillRect: (x: number, y: number, width: number, height: number) => {
      log.fill.push({ style: fillStyle, rect: [x, y, width, height] });
    },
    drawImage: (image: unknown, ...args: number[]) => {
      log.drawn.push({ image, args });
    },
  };
  const canvas: Record<string, unknown> = {
    width: 0,
    height: 0,
    getContext: (kind: string) =>
      kind === '2d' && options.context !== 'null' ? context : null,
  };
  if (options.toBlob !== 'missing') {
    canvas.toBlob = (callback: (blob: Blob | null) => void, type?: string) => {
      log.toBlobTypes.push(type);
      if (options.toBlob === 'throw') throw new Error('encode failed');
      if (options.toBlob === 'pending') {
        pending = callback;
        return;
      }
      if (options.toBlob === 'null') {
        callback(null);
        return;
      }
      callback(new Blob(['png-bytes'], { type: 'image/png' }));
    };
  }
  return {
    canvas: canvas as unknown as HTMLCanvasElement,
    log,
    pending: () => pending,
  };
}

type ImageMode = 'load' | 'error' | 'throw' | 'pending';

function makeImage(mode: ImageMode = 'load') {
  let src = '';
  const image: Record<string, unknown> = { onload: null, onerror: null };
  Object.defineProperty(image, 'src', {
    get: () => src,
    set: (value: string) => {
      src = value;
      if (mode === 'throw') throw new Error('bad src');
      if (mode === 'load') {
        queueMicrotask(() => {
          (image.onload as (() => void) | null)?.();
        });
      }
      if (mode === 'error') {
        queueMicrotask(() => {
          (image.onerror as (() => void) | null)?.();
        });
      }
    },
  });
  return image as unknown as HTMLImageElement;
}

export function setupEnv(
  options: {
    image?: ImageMode;
    canvas?: { context?: 'ok' | 'null'; toBlob?: ToBlobMode };
  } = {},
) {
  const canvas = makeCanvas(options.canvas);
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:scene-svg');
  const revokeObjectURL = vi.fn();
  const createImage = vi.fn(() => makeImage(options.image ?? 'load'));
  const createCanvas = vi.fn(() => canvas.canvas);
  const env: SceneExportEnv = {
    createImage,
    createCanvas,
    createObjectURL,
    revokeObjectURL,
  };
  return {
    env,
    canvas,
    createImage,
    createCanvas,
    createObjectURL,
    revokeObjectURL,
  };
}

export function pngRequest(
  env: SceneExportEnv,
  png: { scale?: number; background?: string } = {},
  overrides: { background?: 'stone-dark' | 'paper' | 'none' } = {},
) {
  const model = exportRenderModel(
    overrides.background === undefined
      ? {}
      : { background: overrides.background },
  );
  return {
    scene: model,
    view: 'flat' as const,
    format: 'png' as const,
    svg: renderExportMarkup(model, 'flat'),
    env,
    png,
  };
}

export async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({
    name: 'SceneExportError',
    code,
  });
}

/** jsdom-Blob не умеет `.text()`: читаем через FileReader (есть в setup). */
export async function blobText(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('не удалось прочитать Blob'));
    reader.readAsText(blob);
  });
}
