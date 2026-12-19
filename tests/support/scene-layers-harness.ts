import { createElement, useState } from 'react';

import { render } from '@testing-library/react';
import { vi } from 'vitest';

import { SceneLayersPanel } from '@/components/scene/scene-layers-panel';
import type { SceneRecord, SceneSelection } from '@/lib/scene';

import { g5LayersScene } from './scene-g5-fixtures';
import { renderInEnglish } from './scene-ui-test';

/**
 * ─── LANDMARK: SCENE LAYERS TEST HARNESS ──────────────────────────────────
 * Обвязка jsdom-тестов панели слоёв (G5.1): управляемая сцена/выделение,
 * английский словарь, прокрутка (`scrollIntoView` в jsdom нет) и поиск строк
 * по `data-layer-key`. Тесты разнесены на выбор/группу и перемещение/
 * клавиатуру/лимиты, чтобы каждый файл держался в пределах 400 строк.
 */
export const scrollSpy = vi.fn();

export function installScrollSpy(): void {
  (
    Element.prototype as unknown as {
      scrollIntoView: (options: unknown) => void;
    }
  ).scrollIntoView = scrollSpy;
}

export interface LayersHarnessProps {
  initialScene?: SceneRecord;
  initialSelection?: SceneSelection;
  readOnly?: boolean;
  onSceneChange?: (next: SceneRecord) => void;
  onSelect?: (next: SceneSelection) => void;
  onCopy?: () => void;
  onPaste?: () => void;
}

function Harness({
  initialScene,
  initialSelection = null,
  readOnly = false,
  onSceneChange,
  onSelect,
  onCopy,
  onPaste,
}: LayersHarnessProps) {
  const [scene, setScene] = useState<SceneRecord>(
    initialScene ?? g5LayersScene(),
  );
  const [selection, setSelection] = useState<SceneSelection>(initialSelection);
  return createElement(SceneLayersPanel, {
    scene,
    selection,
    readOnly,
    onSceneChange: (next: SceneRecord) => {
      onSceneChange?.(next);
      setScene(next);
    },
    onSelect: (next: SceneSelection) => {
      onSelect?.(next);
      setSelection(next);
    },
    ...(onCopy === undefined ? {} : { onCopySelection: onCopy }),
    ...(onPaste === undefined ? {} : { onPasteSelection: onPaste }),
  });
}

export function renderPanel(props: LayersHarnessProps = {}) {
  return render(renderInEnglish(createElement(Harness, props)));
}

export const row = (key: string) =>
  document.querySelector<HTMLElement>(`[data-layer-key="${key}"]`)!;

export const keys = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-layer-key]')).map(
    (element) => element.dataset.layerKey,
  );
