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

import { SceneViewer } from '@/components/scene/scene-viewer';
import { OCCLUSION_STORAGE_KEY } from '@/components/scene/use-occlusion-mode';
import type { SceneRecord } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string>) =>
      vars?.name ? `${key}:${vars.name}` : key,
  }),
}));

vi.mock('@/components/scene/scene-canvas', async () => {
  const { createElement: h } = await import('react');
  return {
    SceneCanvas: (props: {
      occlusionMode?: string;
      fit?: string;
      readOnly?: boolean;
    }) =>
      h('div', {
        'data-testid': 'canvas-mock',
        'data-occlusion-mode': props.occlusionMode ?? '',
        'data-fit': props.fit ?? '',
        'data-read-only': props.readOnly ? 'yes' : 'no',
      }),
  };
});

vi.mock('@/components/scene/scene-svg', async () => {
  const { createElement: h } = await import('react');
  return {
    SceneSvg: (props: {
      view?: string;
      fit?: string;
      occlusionMode?: string;
    }) =>
      h('div', {
        'data-testid': 'scene-svg-mock',
        'data-view': props.view ?? '',
        'data-fit': props.fit ?? '',
        'data-occlusion-mode': props.occlusionMode ?? '',
      }),
  };
});

vi.mock('@/components/scene/diorama-svg', async () => {
  const { createElement: h } = await import('react');
  return {
    DioramaSvg: (props: { fit?: string; occlusionMode?: string }) =>
      h('div', {
        'data-testid': 'diorama-svg-mock',
        'data-fit': props.fit ?? '',
        'data-occlusion-mode': props.occlusionMode ?? '',
      }),
  };
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

const SCENE: SceneRecord = makeTestScene();

/**
 * ─── LANDMARK: SCENE VIEWER VIEWS ─────────────────────────────────────────
 * Виды предпросмотра: переключатель только у мастера (flat/skew/diorama +
 * X-ray), frame следует виду, выбор живёт в отдельном ключе
 * dcs-scene-preview-view, игрок всегда видит плоскую карту.
 */
describe('SceneViewer: виды мастера', () => {
  it('flat по умолчанию; skew/diorama рендерят свой SVG и пишут ключ', async () => {
    render(
      createElement(SceneViewer, {
        scene: SCENE,
        onClose: () => {},
        onEdit: () => {},
      }),
    );
    expect(screen.getByTestId('scene-view-switch')).toBeTruthy();
    expect(screen.getByTestId('scene-view-flat')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('canvas-mock')).toBeTruthy();
    expect(screen.queryByTestId('scene-svg-mock')).toBeNull();
    expect(screen.getByTestId('scene-viewer-frame')).toHaveAttribute(
      'data-view',
      'flat',
    );
    // У плоской карты есть зум/вписать; у skew/diorama их нет.
    expect(screen.getByLabelText('scenes.zoomIn')).toBeTruthy();
    expect(screen.getByText('scenes.zoomFit')).toBeTruthy();

    fireEvent.click(screen.getByTestId('scene-view-skew'));
    await waitFor(() =>
      expect(screen.getByTestId('scene-svg-mock')).toBeTruthy(),
    );
    expect(window.localStorage.getItem('dcs-scene-preview-view')).toBe('skew');
    expect(screen.getByTestId('scene-svg-mock')).toHaveAttribute(
      'data-view',
      'skew',
    );
    expect(screen.getByTestId('scene-svg-mock')).toHaveAttribute(
      'data-fit',
      'content',
    );
    expect(screen.getByTestId('scene-view-skew')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-viewer-frame')).toHaveAttribute(
      'data-view',
      'skew',
    );
    expect(screen.queryByLabelText('scenes.zoomIn')).toBeNull();
    expect(screen.queryByTestId('canvas-mock')).toBeNull();

    fireEvent.click(screen.getByTestId('scene-view-diorama'));
    await waitFor(() =>
      expect(screen.getByTestId('diorama-svg-mock')).toBeTruthy(),
    );
    expect(window.localStorage.getItem('dcs-scene-preview-view')).toBe(
      'diorama',
    );
    expect(screen.getByTestId('diorama-svg-mock')).toHaveAttribute(
      'data-fit',
      'content',
    );
    expect(screen.getByTestId('scene-viewer-frame')).toHaveAttribute(
      'data-view',
      'diorama',
    );

    fireEvent.click(screen.getByTestId('scene-view-flat'));
    await waitFor(() => expect(screen.getByTestId('canvas-mock')).toBeTruthy());
    expect(window.localStorage.getItem('dcs-scene-preview-view')).toBe('flat');
  });

  it('запоминает вид между открытиями (dcs-scene-preview-view)', async () => {
    window.localStorage.setItem('dcs-scene-preview-view', 'skew');
    render(
      createElement(SceneViewer, {
        scene: SCENE,
        onClose: () => {},
        onEdit: () => {},
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('scene-svg-mock')).toBeTruthy(),
    );
    expect(screen.getByTestId('scene-view-skew')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-viewer-frame')).toHaveAttribute(
      'data-view',
      'skew',
    );
  });

  it('X-ray переключает режим перекрытий (тактический ↔ кинематографичный)', async () => {
    render(
      createElement(SceneViewer, {
        scene: SCENE,
        onClose: () => {},
        onEdit: () => {},
      }),
    );
    // Дефолт устройства — тактический (рентген включён).
    expect(screen.getByTestId('scene-view-xray')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('canvas-mock')).toHaveAttribute(
      'data-occlusion-mode',
      'tactical',
    );
    fireEvent.click(screen.getByTestId('scene-view-xray'));
    await waitFor(() =>
      expect(screen.getByTestId('canvas-mock')).toHaveAttribute(
        'data-occlusion-mode',
        'cinematic',
      ),
    );
    expect(window.localStorage.getItem(OCCLUSION_STORAGE_KEY)).toBe(
      'cinematic',
    );
    expect(screen.getByTestId('scene-view-xray')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    fireEvent.click(screen.getByTestId('scene-view-xray'));
    await waitFor(() =>
      expect(screen.getByTestId('canvas-mock')).toHaveAttribute(
        'data-occlusion-mode',
        'tactical',
      ),
    );
  });

  it('внешний режим из редактора: X-ray вызывает onToggleOcclusion', () => {
    const onToggleOcclusion = vi.fn();
    render(
      createElement(SceneViewer, {
        scene: SCENE,
        occlusionMode: 'tactical',
        onClose: () => {},
        onEdit: () => {},
        onToggleOcclusion,
      }),
    );
    fireEvent.click(screen.getByTestId('scene-view-xray'));
    expect(onToggleOcclusion).toHaveBeenCalledTimes(1);
    // Пока родитель не поменял проп, режим остаётся прежним.
    expect(screen.getByTestId('canvas-mock')).toHaveAttribute(
      'data-occlusion-mode',
      'tactical',
    );
  });
});

describe('SceneViewer: у игрока переключателя нет', () => {
  it('всегда плоская карта, даже если в localStorage сохранён skew', async () => {
    window.localStorage.setItem('dcs-scene-preview-view', 'skew');
    render(createElement(SceneViewer, { scene: SCENE, onClose: () => {} }));
    expect(screen.queryByTestId('scene-view-switch')).toBeNull();
    expect(screen.queryByTestId('scene-view-xray')).toBeNull();
    expect(screen.getByTestId('canvas-mock')).toBeTruthy();
    expect(screen.queryByTestId('scene-svg-mock')).toBeNull();
    expect(screen.getByTestId('scene-viewer-frame')).toHaveAttribute(
      'data-view',
      'flat',
    );
    expect(screen.queryByTestId('scene-viewer-run')).toBeNull();
    expect(screen.queryByTestId('scene-viewer-edit')).toBeNull();
  });
});

describe('SceneViewer: «Вести игру»', () => {
  it('мастеру показывает кнопку с именем сцены и вызывает onRun', () => {
    const onRun = vi.fn();
    render(
      createElement(SceneViewer, {
        scene: SCENE,
        onClose: () => {},
        onEdit: () => {},
        onRun,
      }),
    );
    const run = screen.getByTestId('scene-viewer-run');
    expect(run.getAttribute('aria-label')).toBe(
      `scenes.runSceneNamed:${SCENE.name}`,
    );
    fireEvent.click(run);
    expect(onRun).toHaveBeenCalledTimes(1);
  });

  it('без onRun кнопки нет (архив/чтение)', () => {
    render(
      createElement(SceneViewer, {
        scene: SCENE,
        onClose: () => {},
        onEdit: () => {},
      }),
    );
    expect(screen.queryByTestId('scene-viewer-run')).toBeNull();
  });
});
