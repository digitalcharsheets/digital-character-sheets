// @vitest-environment jsdom
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';

import {
  checkEditorBoolean,
  checkEditorCsgErrors,
  checkEditorKnifeErrors,
  checkEditorKnifeSplit,
  checkEditorKnifeWindow,
  editorBooleanScene,
  editorCsgErrorScene,
  editorKnifeErrorScene,
  editorKnifeScene,
} from '@tests/support/affine-scene';
import {
  getServer,
  mockApi,
  putScene,
  renderController,
  resetHarness,
  SCENE_A_ID,
} from '@tests/support/scene-editor-harness';

const { toastMock } = vi.hoisted(() => ({ toastMock: vi.fn() }));
// Стабильная ссылка t: новый t на каждый рендер перезапускал бы loadScene и
// сбрасывал выделение; общий const-объект моков здесь не нужен (и не даёт
// клон boilerplate с соседними контроллерными тестами).
const translate = (key: string) => key;
vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: translate }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: toastMock, dismiss: () => undefined }),
}));
vi.mock('@/hooks/use-viewport-flags', () => ({
  useViewportFlags: () => ({ isSmallScreen: false, isTabletScreen: false }),
}));

/**
 * ─── LANDMARK: AFFINE EDITOR OPS (T4) ─────────────────────────────────────
 * Сценарий редактора на матричных операндах через контроллер (тот же путь,
 * что у тулбара/канваса): `applyBoolean`/`applyKnife` → один `mutate` = один
 * шаг undo; undo возвращает исходную сцену, redo — результат; результаты —
 * мир без `matrix`, проходят strict сцены и PATCH; соседи/группа/метка целы;
 * ошибка не оставляет правок и не создаёт undo-шаг. Тела сценариев и сцен —
 * в `tests/support/affine-scene.ts` (`checkEditor*`, `editor*Scene`), здесь —
 * декларативный список кейсов, чтобы файл оставался ≤400 строк.
 */

const stored = () => getServer().scenes[SCENE_A_ID];

beforeEach(() => {
  resetHarness();
  toastMock.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('CSG в редакторе: subtract с baseId, undo и сохранение', () => {
  it('один undo на операцию, мир без matrix, сосед/группа/метка целы, PATCH строгий', async () => {
    const source = editorBooleanScene();
    putScene(source);
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    await checkEditorBoolean(result, patchCalls, source, stored);
  });
});

describe('нож в редакторе: Split/Window, undo и сохранение', () => {
  it('Split без выделения: режутся пересечённые, сосед цел, один undo, строгий PATCH', async () => {
    const source = editorKnifeScene();
    putScene(source);
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    await checkEditorKnifeSplit(result, patchCalls, source, stored);
  });

  it('Window 2 клетки: проём в стене и щель в заливке, undo возвращает исходное', async () => {
    const source = editorKnifeScene();
    putScene(source);
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    await checkEditorKnifeWindow(result, patchCalls, source, stored);
  });
});

describe('ошибки в редакторе: без правок и без undo', () => {
  it('CSG: невалидные операнды и вырождение → тосты, сцена/выделение/undo целы', async () => {
    const source = editorCsgErrorScene();
    putScene(source);
    mockApi();
    const { result } = await renderController();
    await checkEditorCsgErrors(result, toastMock, source);
  });

  it('нож: геометрический сбой и промах → тосты, без правок и без undo', async () => {
    const source = editorKnifeErrorScene();
    putScene(source);
    mockApi();
    const { result } = await renderController();
    await checkEditorKnifeErrors(result, toastMock, source);
  });
});
