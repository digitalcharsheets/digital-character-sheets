'use client';

import {
  buildStandaloneSvg,
  planSceneExport,
  pngRasterSize,
  resolveExportBackground,
  SceneExportError,
  type SceneExportFormat,
  type SceneExportPlan,
  type SceneExportView,
  type SceneRenderModel,
  type StandaloneSvgResult,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE EXPORT ───────────────────────────────────────────────
 * Клиентский экспорт сцены (G5.2): PNG через canvas и скачивание файла.
 * Standalone-SVG (чистка, `xmlns`, скрытые токены, безопасность) живёт в
 * `@/lib/scene` (`buildStandaloneSvg`), чтобы его можно было проверить без
 * canvas; здесь — браузерная часть:
 *
 *  - PNG: standalone SVG → Blob URL → `Image` → `<canvas>` → `toBlob('image/png')`.
 *    Размер — `viewBox × scale` (по умолчанию 2×), потолки 4096 px по стороне
 *    и 16 Мп (`pngRasterSize`). Фон по умолчанию — цвет сцены (`#202531`
 *    камень / `#efe9db` бумага; `background: 'none'` — прозрачный); можно
 *    передать `'transparent'` или CSS-цвет. Внешние шрифты в `<img>` не
 *    загружаются — используется системный стек `font-family`; фолбэк одинаков
 *    для SVG и PNG. Без новых зависимостей и без сервера: файл остаётся у
 *    мастера.
 *  - Скачивание: `<a download>` + Blob URL; URL освобождается в `finally`,
 *    ссылка удаляется из DOM. `buildSceneExport` собирает Blob без скачивания
 *    (удобно для превью/тестов), `exportScene` — собирает и скачивает.
 *  - Отмена: `AbortSignal` проверяется до/после загрузки изображения, между
 *    шагами и после `toBlob`; отмена/ошибка отклоняют `SceneExportError` с
 *    кодом (`aborted`, `rasterize-failed`, `canvas-unavailable`, …) и не
 *    оставляют скачанный файл; Blob URL освобождается в `finally`.
 *  - `env` подменяет Image/Canvas/URL — этим пользуются jsdom-тесты; UI
 *    передаёт только `scene`, `view`, `format` и отрендеренный SVG.
 */

/** Подменяемые браузерные API: нужны тестам и окружениям без canvas. */
export interface SceneExportEnv {
  document?: Document;
  createImage?: () => HTMLImageElement;
  createCanvas?: () => HTMLCanvasElement;
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (url: string) => void;
}

export interface ScenePngOptions {
  /** Масштаб от viewBox; по умолчанию 2×, потолки — см. `pngRasterSize`. */
  scale?: number;
  /**
   * Фон: `'scene'` (по умолчанию, цвет сцены), `'transparent'` или CSS-цвет.
   * См. `resolveExportBackground`.
   */
  background?: string;
  /** Отмена растеризации (альтернатива верхнеуровневому `signal`). */
  signal?: AbortSignal;
}

export interface SceneExportRequest {
  scene: SceneRenderModel;
  view: SceneExportView;
  format: SceneExportFormat;
  /** Отрендеренный SVG того же вида/сцены (элемент или разметка). */
  svg: SVGSVGElement | string;
  title?: string;
  png?: ScenePngOptions;
  env?: SceneExportEnv;
  signal?: AbortSignal;
}

export interface SceneExportResult {
  filename: string;
  view: SceneExportView;
  format: SceneExportFormat;
  /** Пиксели viewBox для SVG; фактические пиксели канваса для PNG. */
  width: number;
  height: number;
  bytes: number;
  blob: Blob;
}

interface ResolvedEnv {
  htmlDocument: Document | undefined;
  createImage: (() => HTMLImageElement) | null;
  createCanvas: (() => HTMLCanvasElement) | null;
  createObjectURL: ((blob: Blob) => string) | null;
  revokeObjectURL: ((url: string) => void) | null;
}

function resolveEnv(env: SceneExportEnv = {}): ResolvedEnv {
  const globalDocument =
    typeof document !== 'undefined' ? (document as Document) : undefined;
  const htmlDocument = env.document ?? globalDocument;
  const globalCreateObjectURL =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? (blob: Blob) => URL.createObjectURL(blob)
      : null;
  const globalRevokeObjectURL =
    typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function'
      ? (url: string) => URL.revokeObjectURL(url)
      : null;
  return {
    htmlDocument,
    createImage:
      env.createImage ??
      (typeof Image !== 'undefined' ? () => new Image() : null),
    createCanvas:
      env.createCanvas ??
      (htmlDocument ? () => htmlDocument.createElement('canvas') : null),
    createObjectURL: env.createObjectURL ?? globalCreateObjectURL,
    revokeObjectURL: env.revokeObjectURL ?? globalRevokeObjectURL,
  };
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new SceneExportError('aborted', 'экспорт отменён');
  }
}

/** Загрузить SVG как `Image` (Blob URL), с отменой и очисткой обработчиков. */
function loadSvgImage(
  createImage: () => HTMLImageElement,
  url: string,
  signal: AbortSignal | undefined,
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = createImage();
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      image.onload = null;
      image.onerror = null;
      action();
    };
    const onAbort = () =>
      finish(() => reject(new SceneExportError('aborted', 'экспорт отменён')));
    image.onload = () => finish(() => resolve(image));
    image.onerror = () =>
      finish(() =>
        reject(
          new SceneExportError(
            'rasterize-failed',
            'не удалось растеризовать SVG в изображение',
          ),
        ),
      );
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      image.src = url;
    } catch {
      finish(() =>
        reject(
          new SceneExportError('rasterize-failed', 'не удалось загрузить SVG'),
        ),
      );
    }
  });
}

function canvasToPngBlob(
  canvas: HTMLCanvasElement,
  signal: AbortSignal | undefined,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new SceneExportError('encode-failed', 'canvas.toBlob недоступен'));
      return;
    }
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(new SceneExportError('aborted', 'экспорт отменён'));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const settle = (action: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      action();
    };
    try {
      canvas.toBlob((blob) => {
        settle(() => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new SceneExportError('encode-failed', 'PNG не закодирован'));
          }
        });
      }, 'image/png');
    } catch {
      settle(() =>
        reject(new SceneExportError('encode-failed', 'PNG не закодирован')),
      );
    }
  });
}

interface PngRasterResult {
  blob: Blob;
  width: number;
  height: number;
  scale: number;
  background: string | null;
}

/**
 * SVG → canvas → PNG Blob. Фон заливается до `drawImage`; при `null`
 * (прозрачный) канвас остаётся прозрачным. Blob URL освобождается всегда.
 */
async function rasterizeToPng(
  standalone: StandaloneSvgResult,
  scene: SceneRenderModel,
  options: ScenePngOptions,
  env: SceneExportEnv | undefined,
  signal: AbortSignal | undefined,
): Promise<PngRasterResult> {
  throwIfAborted(signal);
  const background = resolveExportBackground(
    scene.background,
    options.background,
  );
  const size = pngRasterSize(standalone.viewBox, { scale: options.scale });
  const resolved = resolveEnv(env);
  if (
    !resolved.createImage ||
    !resolved.createCanvas ||
    !resolved.createObjectURL ||
    !resolved.revokeObjectURL
  ) {
    throw new SceneExportError(
      'dom-unavailable',
      'Image/Canvas/URL недоступны: PNG-экспорт возможен только в браузере',
    );
  }
  const svgBlob = new Blob([standalone.markup], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const url = resolved.createObjectURL(svgBlob);
  try {
    const image = await loadSvgImage(resolved.createImage, url, signal);
    throwIfAborted(signal);
    const canvas = resolved.createCanvas();
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new SceneExportError(
        'canvas-unavailable',
        '2D-контекст канваса недоступен',
      );
    }
    if (background !== null) {
      context.fillStyle = background;
      context.fillRect(0, 0, size.width, size.height);
    }
    context.drawImage(image, 0, 0, size.width, size.height);
    throwIfAborted(signal);
    const blob = await canvasToPngBlob(canvas, signal);
    throwIfAborted(signal);
    return {
      blob,
      width: size.width,
      height: size.height,
      scale: size.scale,
      background,
    };
  } finally {
    resolved.revokeObjectURL(url);
  }
}

function triggerDownload(
  blob: Blob,
  filename: string,
  env: SceneExportEnv | undefined,
): void {
  const resolved = resolveEnv(env);
  if (!resolved.htmlDocument) {
    throw new SceneExportError(
      'dom-unavailable',
      'document недоступен: скачивание возможно только в браузере',
    );
  }
  if (!resolved.createObjectURL || !resolved.revokeObjectURL) {
    throw new SceneExportError(
      'download-failed',
      'URL.createObjectURL недоступен: скачивание невозможно',
    );
  }
  let url: string;
  try {
    url = resolved.createObjectURL(blob);
  } catch {
    throw new SceneExportError(
      'download-failed',
      'не удалось создать ссылку для скачивания',
    );
  }
  try {
    const anchor = resolved.htmlDocument.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    const body = resolved.htmlDocument.body;
    if (!body) {
      throw new SceneExportError('download-failed', 'document.body недоступен');
    }
    body.appendChild(anchor);
    try {
      anchor.click();
    } finally {
      anchor.remove();
    }
  } finally {
    resolved.revokeObjectURL(url);
  }
}

/**
 * Собрать файл экспорта без скачивания: SVG → Blob с разметкой; PNG →
 * растеризация. Бросает `SceneExportError`; отмена — код `aborted`.
 */
export async function buildSceneExport(
  request: SceneExportRequest,
): Promise<SceneExportResult> {
  const signal = request.signal ?? request.png?.signal;
  throwIfAborted(signal);
  const plan: SceneExportPlan = planSceneExport({
    scene: request.scene,
    view: request.view,
    format: request.format,
    title: request.title,
  });
  const standalone = buildStandaloneSvg({
    scene: request.scene,
    view: plan.view,
    svg: request.svg,
    title: plan.title,
  });
  throwIfAborted(signal);
  if (plan.format === 'svg') {
    const blob = new Blob([standalone.markup], {
      type: 'image/svg+xml;charset=utf-8',
    });
    return {
      filename: plan.filename,
      view: plan.view,
      format: plan.format,
      width: standalone.width,
      height: standalone.height,
      bytes: blob.size,
      blob,
    };
  }
  const png = await rasterizeToPng(
    standalone,
    request.scene,
    request.png ?? {},
    request.env,
    signal,
  );
  return {
    filename: plan.filename,
    view: plan.view,
    format: plan.format,
    width: png.width,
    height: png.height,
    bytes: png.blob.size,
    blob: png.blob,
  };
}

/**
 * Экспортировать сцену и скачать файл в браузере. Возвращает имя файла и
 * размеры; при ошибке/отмене отклоняет `SceneExportError` (см.
 * `isSceneExportAbort`) и ничего не скачивает.
 */
export async function exportScene(
  request: SceneExportRequest,
): Promise<SceneExportResult> {
  const result = await buildSceneExport(request);
  triggerDownload(result.blob, result.filename, request.env);
  return result;
}
