// @vitest-environment jsdom
import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  SceneExportEnv,
  SceneExportRequest,
  SceneExportResult,
} from '@/components/scene/scene-export';
import { SceneExportDialog } from '@/components/scene/scene-export-dialog';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import { SceneExportError, type SceneRecord } from '@/lib/scene';

import { blobText, setupEnv } from '@tests/support/scene-export-mocks';
import { G5_IDS, g5LayersScene } from '@tests/support/scene-g5-fixtures';
import { renderInEnglish, toastMock } from '@tests/support/scene-ui-test';

vi.mock(
  '@/hooks/use-toast',
  async () => (await import('@tests/support/scene-ui-test')).toastModuleMock,
);

/**
 * Диалог экспорта (G5.2) в jsdom: дефолты (flat/SVG), скрытый рендер выбранного
 * вида (`SceneSvg`/`DioramaSvg`), PNG-опции, реальное скачивание SVG/PNG через
 * `exportScene` с подменёнными браузерными API, HP из ростера, скрытые
 * GM-токены и тосты ошибок/отмены по коду `SceneExportError`.
 */

afterEach(() => {
  cleanup();
  toastMock.mockReset();
  vi.restoreAllMocks();
});

const ROSTER: SceneRosterEntry[] = [
  {
    memberId: 'm_AAAA000001',
    memberColor: '#3366ff',
    characterId: 'char_a',
    characterName: 'Mira',
    kind: 'pc',
    available: true,
    summary: {
      healthVitalId: 'hp',
      vitals: [{ id: 'hp', value: '3/10' }],
    },
  },
];

/** Сцена, где PC-токен связан с листом из ростера (живой HP 3/10). */
function linkedScene(): SceneRecord {
  const scene = g5LayersScene();
  return {
    ...scene,
    tokens: scene.tokens.map((token) =>
      token.id === G5_IDS.pcToken
        ? {
            ...token,
            memberId: 'm_AAAA000001',
            characterId: 'char_a',
          }
        : token,
    ),
  };
}

function renderDialog(
  options: {
    scene?: SceneRecord;
    roster?: SceneRosterEntry[];
    exporter?: (request: SceneExportRequest) => Promise<SceneExportResult>;
    env?: SceneExportEnv;
    onOpenChange?: (open: boolean) => void;
  } = {},
) {
  const onOpenChange = options.onOpenChange ?? vi.fn();
  render(
    renderInEnglish(
      createElement(SceneExportDialog, {
        open: true,
        onOpenChange,
        scene: options.scene ?? g5LayersScene(),
        roster: options.roster ?? [],
        ...(options.exporter === undefined
          ? {}
          : { exporter: options.exporter }),
        ...(options.env === undefined ? {} : { env: options.env }),
      }),
    ),
  );
  return { onOpenChange };
}

const runButton = () => screen.getByTestId('scene-export-run');

function resultFor(
  request: SceneExportRequest,
  overrides: Partial<SceneExportResult> = {},
): SceneExportResult {
  return {
    filename: `${request.view}.${request.format}`,
    view: request.view,
    format: request.format,
    width: 640,
    height: 480,
    bytes: 10,
    blob: new Blob([]),
    ...overrides,
  };
}

describe('диалог экспорта: вид, формат и скрытый рендер', () => {
  it('по умолчанию — плоский вид и SVG; скрытый SceneSvg содержит токены', () => {
    renderDialog();
    expect(screen.getByTestId('scene-export-view-flat')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-export-format-svg')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByTestId('scene-export-scales')).toBeNull();
    const hidden = screen.getByTestId('scene-export-render');
    expect(hidden).toHaveAttribute('aria-hidden', 'true');
    const svg = hidden.querySelector('svg')!;
    expect(svg).toBeTruthy();
    expect(svg.getAttribute('data-testid')).toBe('display-scene');
    expect(svg.getAttribute('data-view')).toBe('flat');
    expect(
      svg.querySelector(`[data-token-id="${G5_IDS.pcToken}"]`),
    ).not.toBeNull();
    expect(
      svg.querySelector(`[data-token-id="${G5_IDS.enemyToken}"]`),
    ).not.toBeNull();
    expect(svg.textContent).toContain('Mira');
  });

  it('skew и диорама рендерят другой вид; PNG показывает масштаб и фон', () => {
    renderDialog();
    fireEvent.click(screen.getByTestId('scene-export-view-skew'));
    expect(
      screen
        .getByTestId('scene-export-render')
        .querySelector('svg')!
        .getAttribute('data-view'),
    ).toBe('skew');
    fireEvent.click(screen.getByTestId('scene-export-view-diorama'));
    const diorama = screen
      .getByTestId('scene-export-render')
      .querySelector('svg')!;
    expect(diorama.getAttribute('data-testid')).toBe('diorama-svg');
    expect(diorama.getAttribute('data-view')).toBe('diorama');

    fireEvent.click(screen.getByTestId('scene-export-format-png'));
    expect(screen.getByTestId('scene-export-scales')).toBeTruthy();
    expect(screen.getByTestId('scene-export-backgrounds')).toBeTruthy();
    expect(screen.getByTestId('scene-export-scale-2')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-export-bg-scene')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByTestId('scene-export-scale-1'));
    fireEvent.click(screen.getByTestId('scene-export-bg-transparent'));
    expect(screen.getByTestId('scene-export-scale-1')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-export-bg-transparent')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('модель для экспорта: живой HP из ростера, скрытый токен с visible:false', async () => {
    const captured: SceneExportRequest[] = [];
    const exporter = vi.fn(async (request: SceneExportRequest) => {
      captured.push(request);
      return resultFor(request);
    });
    renderDialog({ scene: linkedScene(), roster: ROSTER, exporter });
    fireEvent.click(screen.getByTestId('scene-export-format-png'));
    fireEvent.click(screen.getByTestId('scene-export-scale-1'));
    fireEvent.click(screen.getByTestId('scene-export-bg-transparent'));
    fireEvent.click(screen.getByTestId('scene-export-view-diorama'));
    fireEvent.click(runButton());
    await waitFor(() => expect(exporter).toHaveBeenCalledTimes(1));
    const request = captured[0];
    expect(request.view).toBe('diorama');
    expect(request.format).toBe('png');
    expect(request.png).toEqual({ scale: 1, background: 'transparent' });
    expect(request.svg).toBeInstanceOf(SVGElement);
    const exportedSvg = request.svg as SVGSVGElement;
    expect(exportedSvg.getAttribute('data-testid')).toBe('diorama-svg');
    const pc = request.scene.tokens.find(
      (token) => token.id === G5_IDS.pcToken,
    )!;
    // HP листа из ростера (3/10), а не ручные 7/10 из записи.
    expect(pc.presentation.hp).toEqual({ ratio: 0.3, tone: 'low' });
    const hidden = request.scene.tokens.find(
      (token) => token.id === G5_IDS.hiddenToken,
    )!;
    expect(hidden.visible).toBe(false);
    expect(hidden.label).toBe('Hidden scout');
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: 'Exported: diorama.png',
      }),
    );
  });
});

describe('диалог экспорта: реальное скачивание', () => {
  it('SVG: файл скачивается, скрытый токен вырезан, подписи и HP на месте', async () => {
    const anchors: Array<{ download: string; href: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      anchors.push({ download: this.download, href: this.href });
    });
    const blobs: Blob[] = [];
    const env = {
      createObjectURL: vi.fn((blob: Blob) => {
        blobs.push(blob);
        return 'blob:scene-export';
      }),
      revokeObjectURL: vi.fn(),
    };
    const { onOpenChange } = renderDialog({
      scene: linkedScene(),
      roster: ROSTER,
      env,
    });
    fireEvent.click(runButton());
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: 'Exported: Layers_workshop-flat.svg',
      }),
    );
    expect(anchors).toHaveLength(1);
    expect(anchors[0].download).toBe('Layers_workshop-flat.svg');
    expect(anchors[0].href).toContain('blob:scene-export');
    expect(env.revokeObjectURL).toHaveBeenCalledWith('blob:scene-export');
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(blobs).toHaveLength(1);
    const markup = await blobText(blobs[0]);
    expect(markup.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(
      true,
    );
    expect(markup).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(markup).toContain('data-view="flat"');
    expect(markup).toContain('Mira');
    expect(markup).toContain('Raider');
    expect(markup).not.toContain('Hidden scout');
    expect(markup).not.toContain(`data-token-id="${G5_IDS.hiddenToken}"`);
    expect(markup).not.toContain('<script');
    // HP-кольцо PC есть (showHp: true), у скрытого врага элементов нет.
    expect(markup).toContain('token-hp-ring');
  });

  it('PNG: 1× прозрачный — размеры viewBox и без заливки; 2× фон сцены — заливка', async () => {
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });
    const first = setupEnv();
    renderDialog({ env: first.env });
    fireEvent.click(screen.getByTestId('scene-export-format-png'));
    fireEvent.click(screen.getByTestId('scene-export-scale-1'));
    fireEvent.click(screen.getByTestId('scene-export-bg-transparent'));
    fireEvent.click(runButton());
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: 'Exported: Layers_workshop-flat.png',
      }),
    );
    // 16×12 клеток × 40 px = 640×480; 1× и прозрачный фон — без fillRect.
    expect(first.canvas.canvas.width).toBe(640);
    expect(first.canvas.canvas.height).toBe(480);
    expect(first.canvas.log.fill).toEqual([]);
    expect(first.canvas.log.drawn).toHaveLength(1);
    expect(first.canvas.log.toBlobTypes).toEqual(['image/png']);
    expect(clicked).toEqual(['Layers_workshop-flat.png']);
    toastMock.mockReset();
    cleanup();

    const second = setupEnv();
    const view2 = renderDialog({ env: second.env });
    fireEvent.click(screen.getByTestId('scene-export-format-png'));
    fireEvent.click(runButton());
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: 'Exported: Layers_workshop-flat.png',
      }),
    );
    // 2× и фон сцены: 1280×960 и заливка цветом камня.
    expect(second.canvas.canvas.width).toBe(1280);
    expect(second.canvas.canvas.height).toBe(960);
    expect(second.canvas.log.fill).toEqual([
      { style: '#202531', rect: [0, 0, 1280, 960] },
    ]);
    expect(view2.onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('диалог экспорта: ошибки и отмена', () => {
  it('коды SceneExportError дают свои тосты, диалог остаётся открытым', async () => {
    const cases: Array<[SceneExportError, string, 'destructive' | undefined]> =
      [
        [
          new SceneExportError('rasterize-failed', 'x'),
          'Could not rasterize the PNG. Try SVG or another view.',
          'destructive',
        ],
        [
          new SceneExportError('download-failed', 'x'),
          'Could not save the file: the browser blocked the download.',
          'destructive',
        ],
        [
          new SceneExportError('unsafe-svg', 'x'),
          'Could not export the scene. Try again.',
          'destructive',
        ],
        [new SceneExportError('aborted', 'x'), 'Export cancelled', undefined],
      ];
    for (const [error, title, variant] of cases) {
      toastMock.mockReset();
      cleanup();
      const { onOpenChange } = renderDialog({
        exporter: vi.fn(async () => {
          throw error;
        }),
      });
      fireEvent.click(runButton());
      await waitFor(() =>
        expect(toastMock).toHaveBeenCalledWith({
          ...(variant === undefined ? {} : { variant }),
          title,
        }),
      );
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
      expect(runButton()).toBeEnabled();
    }
  });

  it('отмена во время экспорта: abort сигнала, тост и закрытие диалога', async () => {
    let capturedSignal: AbortSignal | undefined;
    const exporter = vi.fn((request: SceneExportRequest) => {
      capturedSignal = request.signal;
      return new Promise<SceneExportResult>((_resolve, reject) => {
        request.signal?.addEventListener('abort', () => {
          reject(new SceneExportError('aborted', 'cancelled'));
        });
      });
    });
    const { onOpenChange } = renderDialog({ exporter });
    fireEvent.click(runButton());
    await waitFor(() => expect(exporter).toHaveBeenCalledTimes(1));
    expect(runButton()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({ title: 'Export cancelled' }),
    );
    expect(capturedSignal?.aborted).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(runButton()).toBeEnabled();
  });
});
