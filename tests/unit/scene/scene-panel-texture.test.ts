// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SceneSettingsPanel } from '@/components/scene/properties/scene-panel';
import type { SceneRecord } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

afterEach(cleanup);

/**
 * ─── LANDMARK: SCENE TEXTURE SETTING ──────────────────────────────────────
 * Select «Фактуры» в настройках сцены: Off/Soft/Strong, подсказка, read-only
 * блокирует, а `locationLocked` (сцена в локации) — нет: фактура принадлежит
 * сцене, а не локации. Сохранение/PATCH и сквозной показ проверяют
 * `parties-scenes-texture` и `scene-texture.spec.ts`.
 */
function renderPanel(
  scene: SceneRecord,
  options: {
    readOnly?: boolean;
    locationName?: string;
    active?: boolean;
  } = {},
) {
  const onToggleActive = vi.fn();
  const view = render(
    createElement(SceneSettingsPanel, {
      scene,
      readOnly: options.readOnly ?? false,
      locationName: options.locationName,
      active: options.active ?? false,
      onSceneChange: vi.fn(),
      onToggleActive,
      onDeleteScene: vi.fn(),
    }),
  );
  return { ...view, onToggleActive };
}

describe('настройка фактуры сцены', () => {
  it('показывает Off/Soft/Strong и подсказку для текущего режима', () => {
    for (const [texture, label] of [
      ['off', 'scenes.textureOff'],
      ['soft', 'scenes.textureSoft'],
      ['strong', 'scenes.textureStrong'],
    ] as const) {
      const view = renderPanel(makeTestScene({ texture }));
      const trigger = screen.getByRole('combobox', {
        name: 'scenes.texture',
      });
      expect(trigger).toBe(screen.getByTestId('scene-texture-select'));
      expect(trigger).toHaveTextContent(label);
      expect(screen.getByTestId('scene-texture-hint')).toHaveTextContent(
        'scenes.textureHint',
      );
      view.unmount();
    }
  });

  it('read-only блокирует выбор фактуры', () => {
    renderPanel(makeTestScene({ texture: 'soft' }), { readOnly: true });
    expect(
      screen.getByRole('combobox', { name: 'scenes.texture' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'scenes.background' }),
    ).toBeDisabled();
  });

  it('статус эфира: бейдж-тумблер «В эфире»/«Не в эфире», отдельной кнопки нет', () => {
    const activeView = renderPanel(makeTestScene(), { active: true });
    const activeBadge = screen.getByTestId('scene-panel-on-air');
    expect(activeBadge.tagName).toBe('BUTTON');
    expect(activeBadge.textContent).toBe('scenes.onAir');
    expect(activeBadge).toHaveAttribute('aria-pressed', 'true');
    expect(activeBadge).toHaveAttribute('data-state', 'live');
    expect(activeBadge).toHaveAttribute(
      'aria-label',
      'scenes.hideFromAirNamed',
    );
    expect(activeBadge).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'scenes.showOnAir' }),
    ).toBeNull();
    activeView.unmount();

    const { onToggleActive } = renderPanel(makeTestScene(), { active: false });
    const inactiveBadge = screen.getByTestId('scene-panel-on-air');
    expect(inactiveBadge.textContent).toBe('scenes.notOnAir');
    expect(inactiveBadge).toHaveAttribute('aria-pressed', 'false');
    expect(inactiveBadge).toHaveAttribute('data-state', 'off-air');
    expect(inactiveBadge).toHaveAttribute(
      'aria-label',
      'scenes.showOnAirNamed',
    );
    expect(
      screen.queryByRole('button', { name: 'scenes.showOnAir' }),
    ).toBeNull();
    inactiveBadge.click();
    expect(onToggleActive).toHaveBeenCalledTimes(1);
  });

  it('read-only: бейдж эфира виден, но выключен', () => {
    renderPanel(makeTestScene(), { readOnly: true, active: true });
    expect(screen.getByTestId('scene-panel-on-air')).toBeDisabled();
  });

  it('сцена в локации: фон заблокирован, фактура доступна', () => {
    renderPanel(makeTestScene({ texture: 'off' }), {
      locationName: 'Crypt',
    });
    expect(
      screen.getByRole('combobox', { name: 'scenes.background' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'scenes.texture' }),
    ).toBeEnabled();
    expect(screen.getByTestId('scene-location-grid-hint')).toHaveTextContent(
      'scenes.locationOwnsGrid',
    );
  });
});
