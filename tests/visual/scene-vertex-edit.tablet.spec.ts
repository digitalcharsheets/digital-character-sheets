import { expect, test } from '@playwright/test';

import { VERTEX_CLICK, VERTEX_EXPECT } from '../support/scene-vertex-visual';
import { blockingViolations } from './axe';
import { saveSceneEditor } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  clickVertexWorld,
  dragPolygonVertexAndUndo,
  dragVertexHandle,
  expectHandleAt,
  expectHandlesInsideCanvas,
  expectVertexHandles,
  expectVertexHint,
  openVertexEditor,
  polygonPointsOf,
  readVertexScene,
  seedVertexScenes,
} from './scene-vertex-edit-helpers';

/**
 * ─── LANDMARK: VERTEX EDIT VISUAL SCENARIO (TABLET) ───────────────────────
 * Планшетный кадр правки вершин (проект `tablet`, 1024×768): ручки полигона
 * и `path` не обрезаны канвасом, подсказка о ручках живёт в InfoTip второй
 * строки тулбара (имя, открытие с клавиатуры, строка не выше ~60 px), drag
 * вершины и один undo работают, сохранение пишет сцену. Тач-радиус 24 px
 * проверяется unit-тестом (`scene-vertex-edit-canvas` / `scene-vertex-edit`):
 * проект `tablet` не эмулирует touch, как и остальные планшетные эталоны.
 */
test.describe('правка вершин сцены (планшет)', () => {
  test('tablet: ручки полигона и path, drag вершины и один undo', async ({
    page,
    context,
  }) => {
    const { partyId, sceneId } = await seedVertexScenes(page, context);
    await openVertexEditor(page, partyId);

    await clickVertexWorld(page, VERTEX_CLICK.polygonBody);
    await expectVertexHandles(page, 'polygon', [
      'poly:0:0',
      'poly:0:1',
      'poly:0:2',
      'poly:0:3',
      'poly:0:4',
    ]);
    await expectVertexHint(page, 'Vertex handles:');
    await expect(
      page.getByRole('button', { name: 'Shape handles' }),
    ).toBeVisible();
    await expectHandlesInsideCanvas(page);
    expect(
      await blockingViolations(page),
      'планшет, полигон выбран: axe serious/critical',
    ).toEqual([]);
    await expectNoRawI18nKeys(page, 'полигон (планшет)');
    await expectNoHorizontalOverflow(page);
    await screenshotPage(page, 'scene-vertex-polygon-tablet-en.png', {
      maskAvatar: false,
    });

    // Drag вершины 2: (7, 2) → (7.5, 1.5); один undo возвращает, redo —
    // повторяет; сцена сохраняется с новой точкой.
    expect(await dragPolygonVertexAndUndo(page, partyId, sceneId)).toEqual([
      { x: 2, y: 2 },
      VERTEX_EXPECT.polygonMoved,
      { x: 8.5, y: 4.5 },
      { x: 5.5, y: 6.5 },
      { x: 2, y: 5 },
    ]);

    // path: якоря и контрольные точки с направляющими; все ручки внутри
    // канваса, подсказка второй строки на месте.
    await clickVertexWorld(page, VERTEX_CLICK.pathBody);
    await expectVertexHandles(page, 'path', [
      'path:0:anchor:0',
      'path:0:anchor:1',
      'path:0:anchor:2',
      'path:0:anchor:3',
      'path:0:control:1:c1',
      'path:0:control:1:c2',
    ]);
    await expect(
      page.getByTestId('scene-vertex-guides').locator('line'),
    ).toHaveCount(2);
    await expectVertexHint(page, 'Vertex handles:');
    await expect(
      page.getByRole('button', { name: 'Shape handles' }),
    ).toBeVisible();
    await expectHandlesInsideCanvas(page);
    expect(
      await blockingViolations(page),
      'планшет, path выбран: axe serious/critical',
    ).toEqual([]);
    await expectNoRawI18nKeys(page, 'path (планшет)');
    await expectNoHorizontalOverflow(page);
    await screenshotPage(page, 'scene-vertex-path-tablet-en.png', {
      maskAvatar: false,
    });
  });
});
