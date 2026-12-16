// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SceneViewer } from '@/components/scene/scene-viewer';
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
    }: {
      scene: SceneRecord;
      renderModel?: SceneRenderModel;
      memberColors?: Record<string, string>;
    }) =>
      h('div', {
        'data-testid': 'canvas-mock',
        'data-scene-id': scene.id,
        'data-has-model': renderModel ? 'yes' : 'no',
        'data-model-color': renderModel?.tokens[0]?.presentation.color ?? '',
        'data-has-member-colors': memberColors ? 'yes' : 'no',
      }),
  };
});

afterEach(() => cleanup());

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
});
