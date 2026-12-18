// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SceneViewer } from '@/components/scene/scene-viewer';
import { OCCLUSION_STORAGE_KEY } from '@/components/scene/use-occlusion-mode';
import {
  toRenderModelFromRecord,
  type SceneRecord,
  type SceneRenderModel,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/components/scene/scene-canvas', async () => {
  const { createElement: h } = await import('react');
  return {
    SceneCanvas: ({
      scene,
      renderModel,
      memberColors,
      occlusionMode,
      readOnly,
      wheelZoom,
      panOnDrag,
      view,
      fit,
    }: {
      scene: SceneRecord;
      renderModel?: SceneRenderModel;
      memberColors?: Record<string, string>;
      occlusionMode?: string;
      readOnly?: boolean;
      wheelZoom?: boolean;
      panOnDrag?: boolean;
      view?: { zoom: number; panX: number; panY: number };
      fit?: string;
    }) =>
      h('div', {
        'data-testid': 'canvas-mock',
        'data-scene-id': scene.id,
        'data-has-model': renderModel ? 'yes' : 'no',
        'data-model-color': renderModel?.tokens[0]?.presentation.color ?? '',
        'data-has-member-colors': memberColors ? 'yes' : 'no',
        'data-occlusion-mode': occlusionMode ?? '',
        'data-read-only': readOnly ? 'yes' : 'no',
        'data-wheel-zoom': wheelZoom ? 'yes' : 'no',
        'data-pan-on-drag': panOnDrag ? 'yes' : 'no',
        'data-fit': fit ?? '',
        'data-zoom': view ? String(view.zoom) : '',
        'data-pan': view ? `${view.panX},${view.panY}` : '',
      }),
  };
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

/**
 * ─── LANDMARK: SCENE VIEWER ───────────────────────────────────────────────
 * Просмотрщик — тонкая оболочка над канвасом: он не собирает presentation
 * сам, а прокидывает готовую render-модель (у игрока — allowlist-вид с цветом
 * PC и HP) и `memberColors` (у мастера). Проверяем именно проброс.
 */
describe('SceneViewer: проброс render-модели', () => {
  const scene: SceneRecord = makeTestScene({
    tokens: [
      {
        id: 'tk_1',
        kind: 'pc',
        label: 'Mira Voss',
        x: 4,
        y: 4,
        size: 1,
        visible: true,
        showHp: true,
      },
    ],
  });
  const base = toRenderModelFromRecord(scene);
  const renderModel: SceneRenderModel = {
    ...base,
    tokens: base.tokens.map((token) => ({
      ...token,
      presentation: {
        ...token.presentation,
        color: '#C92A2A',
        hp: { ratio: 0.5, tone: 'mid' },
      },
    })),
  };

  it('передаёт готовую модель allowlist-вида в канвас', () => {
    render(
      createElement(SceneViewer, { scene, renderModel, onClose: () => {} }),
    );
    const canvas = screen.getByTestId('canvas-mock');
    expect(canvas.getAttribute('data-scene-id')).toBe('sc_AAAAAAAAAA');
    expect(canvas.getAttribute('data-has-model')).toBe('yes');
    expect(canvas.getAttribute('data-model-color')).toBe('#C92A2A');
  });

  it('без renderModel (мастер) канвас собирает карту из записи и memberColors', () => {
    render(
      createElement(SceneViewer, {
        scene,
        memberColors: { m_1: '#0B7285' },
        onClose: () => {},
      }),
    );
    const canvas = screen.getByTestId('canvas-mock');
    expect(canvas.getAttribute('data-has-model')).toBe('no');
    expect(canvas.getAttribute('data-has-member-colors')).toBe('yes');
  });

  it('Escape закрывает просмотр', () => {
    const onClose = vi.fn();
    render(createElement(SceneViewer, { scene, onClose }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('смена onClose не перезапускает эффект фокуса/overflow и не теряет focus-return', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'trigger';
    document.body.appendChild(trigger);
    trigger.focus();
    const first = vi.fn();
    const second = vi.fn();
    const { rerender, unmount } = render(
      createElement(SceneViewer, { scene, onClose: first }),
    );
    expect(screen.getByTestId('scene-viewer-close')).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');

    // Уводим фокус с крестика: перезапуск эффекта вернул бы его обратно.
    const zoomIn = screen.getByRole('button', { name: 'scenes.zoomIn' });
    zoomIn.focus();
    expect(zoomIn).toHaveFocus();

    rerender(createElement(SceneViewer, { scene, onClose: second }));
    expect(zoomIn).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    expect(screen.getByTestId('scene-viewer-close')).not.toHaveFocus();

    unmount();
    expect(trigger).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
    trigger.remove();
  });

  it('после rerender Escape и крестик зовут свежий onClose', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(
      createElement(SceneViewer, { scene, onClose: first }),
    );
    rerender(createElement(SceneViewer, { scene, onClose: second }));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('scene-viewer-close'));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('передаёт канвасу readOnly, wheelZoom и панораму перетаскиванием', () => {
    render(createElement(SceneViewer, { scene, onClose: () => {} }));
    const canvas = screen.getByTestId('canvas-mock');
    expect(canvas.getAttribute('data-read-only')).toBe('yes');
    expect(canvas.getAttribute('data-wheel-zoom')).toBe('yes');
    expect(canvas.getAttribute('data-pan-on-drag')).toBe('yes');
  });

  it('включает авто-кадр и подгоняет рамку под аспект кадра', () => {
    render(createElement(SceneViewer, { scene, onClose: () => {} }));
    expect(screen.getByTestId('scene-viewer').getAttribute('data-fit')).toBe(
      'content',
    );
    expect(screen.getByTestId('canvas-mock').getAttribute('data-fit')).toBe(
      'content',
    );
    const frame = screen.getByTestId('scene-viewer-frame');
    // Один токен 1×1: контент ~87×87 px → минимальный кадр 240×240 → 1:1,
    // а не прежний аспект сетки 24/16.
    expect(parseFloat(frame.style.aspectRatio)).toBeCloseTo(1, 5);
    expect(frame.getAttribute('data-fit')).toBe('content');
  });

  it('пустая сцена без контента: рамка падает на аспект сетки', () => {
    render(
      createElement(SceneViewer, { scene: makeTestScene(), onClose: () => {} }),
    );
    const frame = screen.getByTestId('scene-viewer-frame');
    expect(frame.style.aspectRatio).toBe('24 / 16');
    expect(screen.getByTestId('canvas-mock').getAttribute('data-fit')).toBe(
      'content',
    );
  });

  it('кнопки зума меняют вид, «Вписать» возвращает 100%', () => {
    render(createElement(SceneViewer, { scene, onClose: () => {} }));
    const canvas = screen.getByTestId('canvas-mock');
    fireEvent.click(screen.getByRole('button', { name: 'scenes.zoomIn' }));
    expect(canvas.getAttribute('data-zoom')).toBe('1.25');
    expect(screen.getByText('125%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'scenes.zoomOut' }));
    expect(canvas.getAttribute('data-zoom')).toBe('1');
    expect(canvas.getAttribute('data-pan')).toBe('0,0');
    fireEvent.click(screen.getByRole('button', { name: 'scenes.zoomFit' }));
    expect(screen.getByText('100%')).toBeTruthy();
  });

  describe('режим перекрытий', () => {
    it('по умолчанию тактический: режим на корне и в канвасе', () => {
      render(createElement(SceneViewer, { scene, onClose: () => {} }));
      expect(
        screen.getByTestId('scene-viewer').getAttribute('data-occlusion-mode'),
      ).toBe('tactical');
      expect(
        screen.getByTestId('canvas-mock').getAttribute('data-occlusion-mode'),
      ).toBe('tactical');
    });

    it('переданный cinematic доходит до корня и канваса', () => {
      render(
        createElement(SceneViewer, {
          scene,
          occlusionMode: 'cinematic',
          onClose: () => {},
        }),
      );
      expect(
        screen.getByTestId('scene-viewer').getAttribute('data-occlusion-mode'),
      ).toBe('cinematic');
      expect(
        screen.getByTestId('canvas-mock').getAttribute('data-occlusion-mode'),
      ).toBe('cinematic');
    });

    it('без пропа читает локальный режим устройства', () => {
      window.localStorage.setItem(OCCLUSION_STORAGE_KEY, 'cinematic');
      render(createElement(SceneViewer, { scene, onClose: () => {} }));
      expect(
        screen.getByTestId('scene-viewer').getAttribute('data-occlusion-mode'),
      ).toBe('cinematic');
      expect(
        screen.getByTestId('canvas-mock').getAttribute('data-occlusion-mode'),
      ).toBe('cinematic');
    });
  });
});
