import { expect, test } from '@playwright/test';

import {
  VERTEX_CLICK,
  VERTEX_EXPECT,
  VERTEX_IDS,
  VERTEX_PATH_ANCHORS,
} from '../support/scene-vertex-visual';
import { blockingViolations } from './axe';
import { saveSceneEditor } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  arcOf,
  clickVertexWorld,
  doubleClickVertexWorld,
  dragPolygonVertexAndUndo,
  dragVertexHandle,
  expectHandleAt,
  expectVertexHandles,
  expectVertexHint,
  openVertexEditor,
  pathOf,
  polygonPointsOf,
  readVertexScene,
  rightClickVertexWorld,
  seedVertexScenes,
  vertexHandleLocator,
} from './scene-vertex-edit-helpers';

/**
 * ─── LANDMARK: VERTEX EDIT VISUAL SCENARIO ────────────────────────────────
 * Правка вершин (G4) на временной сцене «Vertex workshop»: полигон (ручки,
 * drag с превью и одним undo, добавление двойным кликом, удаление из меню и
 * Delete, стрелка и Ctrl+Z, a11y фокуса/меню), `path` L + C + A (якоря и
 * контрольные точки с направляющими, добавление якоря из меню, подменю
 * «Флаги дуги» с `aria-checked`, удаление контрольной точки) и дуга (центр/
 * радиусы/концы, drag центра с одним undo). На polygon/polyline/path/arc
 * рамки и resize/rotate-ручек нет — только ручки вершин; у rect/ellipse/label
 * и полной группы трансформация остаётся прежней (`scene-transform`).
 *
 * Данные фикстуры PATCH-ятся в отдельный временный стол; общие эталоны и
 * демо-стол не трогаются. PNG обновляются отдельным коммитом.
 */

test.describe('правка вершин сцены (G4)', () => {
  test(
    'desktop: полигон — ручки, drag с одним undo, add/delete, меню и клавиатура',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, sceneId } = await seedVertexScenes(page, context);
      await openVertexEditor(page, partyId);

      // Выбор полигона кликом по телу: оверлей ручек вместо рамки.
      await clickVertexWorld(page, VERTEX_CLICK.polygonBody);
      await expectVertexHandles(page, 'polygon', [
        'poly:0:0',
        'poly:0:1',
        'poly:0:2',
        'poly:0:3',
        'poly:0:4',
      ]);
      await expectVertexHint(page, 'Vertex handles:');
      await expect(page.getByTestId('scene-canvas-hint')).toContainText(
        'Click to select',
      );

      // a11y: кнопки-ручки с подписью, фокус выбирает ручку, Esc снимает
      // выбор ручки (и не снимает выделение фигуры).
      const vertex2 = page.getByRole('button', { name: 'Vertex 2' });
      await expect(vertex2).toHaveAttribute('aria-pressed', 'false');
      await vertex2.focus();
      await expect(vertex2).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('scene-canvas-hint')).toContainText(
        'Vertex 2 selected: arrows nudge, Delete removes, Esc clears',
      );
      await page.keyboard.press('Escape');
      await expect(vertex2).toHaveAttribute('aria-pressed', 'false');
      await expect(page.getByTestId('scene-canvas-hint')).toContainText(
        'Click to select',
      );

      expect(
        await blockingViolations(page),
        'полигон выбран: axe serious/critical',
      ).toEqual([]);
      await expectNoRawI18nKeys(page, 'полигон (en)');
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'scene-vertex-polygon-desktop-en.png', {
        maskAvatar: false,
      });

      // Drag вершины 2: (7, 2) → (7.5, 1.5) (снап 0.5). Один undo
      // возвращает вершину, redo — повторяет; один жест — один шаг истории.
      expect(await dragPolygonVertexAndUndo(page, partyId, sceneId)).toEqual([
        { x: 2, y: 2 },
        VERTEX_EXPECT.polygonMoved,
        { x: 8.5, y: 4.5 },
        { x: 5.5, y: 6.5 },
        { x: 2, y: 5 },
      ]);

      // Двойной клик у ребра (2,2)–(7.5,1.5): +1 вершина на (4.5, 2), ручки
      // перечитываются (6), бывшая вторая вершина становится третьей.
      await doubleClickVertexWorld(page, VERTEX_CLICK.polygonEdgeMid);
      await expect(page.getByTestId('scene-vertex-handle')).toHaveCount(6);
      await expectHandleAt(page, 'poly:0:1', { x: 4.5, y: 2 });
      await expectHandleAt(page, 'poly:0:2', VERTEX_EXPECT.polygonMoved);
      await saveSceneEditor(page);
      expect(
        polygonPointsOf(await readVertexScene(page, partyId, sceneId)),
      ).toEqual([
        { x: 2, y: 2 },
        { x: 4.5, y: 2 },
        VERTEX_EXPECT.polygonMoved,
        { x: 8.5, y: 4.5 },
        { x: 5.5, y: 6.5 },
        { x: 2, y: 5 },
      ]);

      // Выбранная ручка: стрелка двигает на 0.5, Ctrl+Z откатывает шаг.
      await clickVertexWorld(page, { x: 2, y: 2 });
      await expect(vertexHandleLocator(page, 'poly:0:0')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-canvas-hint')).toContainText(
        'Vertex 1 selected: arrows nudge, Delete removes, Esc clears',
      );
      await page.keyboard.press('ArrowRight');
      await expectHandleAt(page, 'poly:0:0', { x: 2.5, y: 2 });
      await page.keyboard.press('Control+z');
      await expectHandleAt(page, 'poly:0:0', { x: 2, y: 2 });

      // Контекстное меню: «Добавить/Удалить вершину»; с выбранной ручкой
      // удаление активно и убирает вершину (2, 2).
      await rightClickVertexWorld(page, { x: 5, y: 4.5 });
      const menu = page.getByTestId('scene-context-menu');
      await expect(menu).toBeVisible();
      const addItem = page.getByTestId('scene-context-menu-add-vertex');
      const deleteItem = page.getByTestId('scene-context-menu-delete-vertex');
      await expect(addItem).toBeEnabled();
      await expect(deleteItem).toBeEnabled();
      await expect(addItem).toContainText('Add vertex');
      await expect(deleteItem).toContainText('Delete vertex');
      expect(
        await blockingViolations(page),
        'меню вершины: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-vertex-polygon-menu-desktop-en.png', {
        maskAvatar: false,
      });
      await deleteItem.click();
      await expect(menu).toHaveCount(0);
      await expect(page.getByTestId('scene-vertex-handle')).toHaveCount(5);
      await expect(vertexHandleLocator(page, 'poly:0:0')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await saveSceneEditor(page);
      expect(
        polygonPointsOf(await readVertexScene(page, partyId, sceneId)),
      ).toEqual([
        { x: 4.5, y: 2 },
        VERTEX_EXPECT.polygonMoved,
        { x: 8.5, y: 4.5 },
        { x: 5.5, y: 6.5 },
        { x: 2, y: 5 },
      ]);

      // Delete с клавиатуры: выбранная вершина (4.5, 2) удаляется, фигура
      // остаётся; undo возвращает её.
      await clickVertexWorld(page, { x: 4.5, y: 2 });
      await expect(vertexHandleLocator(page, 'poly:0:0')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.keyboard.press('Delete');
      await expect(page.getByTestId('scene-vertex-handle')).toHaveCount(4);
      await expect(vertexHandleLocator(page, 'poly:0:0')).toHaveCount(1);
      await saveSceneEditor(page);
      expect(
        polygonPointsOf(await readVertexScene(page, partyId, sceneId)),
      ).toEqual([
        VERTEX_EXPECT.polygonMoved,
        { x: 8.5, y: 4.5 },
        { x: 5.5, y: 6.5 },
        { x: 2, y: 5 },
      ]);
      await page.getByTestId('gm-run-undo').click();
      await expect(page.getByTestId('scene-vertex-handle')).toHaveCount(5);
      await saveSceneEditor(page);
      expect(
        polygonPointsOf(await readVertexScene(page, partyId, sceneId)),
      ).toHaveLength(5);
    },
  );

  test(
    'desktop: path L + C + A — якоря, контрольные точки, флаги дуги и удаление C',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, sceneId } = await seedVertexScenes(page, context);
      await openVertexEditor(page, partyId);

      await clickVertexWorld(page, VERTEX_CLICK.pathBody);
      await expectVertexHandles(page, 'path', [
        'path:0:anchor:0',
        'path:0:anchor:1',
        'path:0:anchor:2',
        'path:0:anchor:3',
        'path:0:control:1:c1',
        'path:0:control:1:c2',
      ]);
      // Направляющие: якорь → c1 и якорь → c2 (пунктир).
      await expect(
        page.getByTestId('scene-vertex-guides').locator('line'),
      ).toHaveCount(2);
      await expectVertexHint(page, 'Vertex handles:');
      for (const anchor of VERTEX_PATH_ANCHORS) {
        await expectHandleAt(
          page,
          `path:0:anchor:${VERTEX_PATH_ANCHORS.indexOf(anchor)}`,
          anchor,
        );
      }
      expect(
        await blockingViolations(page),
        'path выбран: axe serious/critical',
      ).toEqual([]);
      await expectNoRawI18nKeys(page, 'path (en)');
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'scene-vertex-path-desktop-en.png', {
        maskAvatar: false,
      });

      // «Добавить вершину» из меню: точка ПКМ (15, 5) проецируется на
      // замыкание (y = 6) → новый якорь (15, 6) в конце цепочки.
      await rightClickVertexWorld(page, VERTEX_CLICK.pathBody);
      await expect(page.getByTestId('scene-context-menu')).toBeVisible();
      await expect(
        page.getByTestId('scene-context-menu-delete-vertex'),
      ).toBeDisabled();
      await expect(
        page.getByTestId('scene-context-menu-add-vertex'),
      ).toBeEnabled();
      await page.getByTestId('scene-context-menu-add-vertex').click();
      await expect(page.getByTestId('scene-vertex-handle')).toHaveCount(7);
      await expectHandleAt(page, 'path:0:anchor:4', { x: 15, y: 6 }, 4);
      await saveSceneEditor(page);
      expect(
        pathOf(await readVertexScene(page, partyId, sceneId)).contours[0]
          .segments,
      ).toHaveLength(4);

      // Подменю «Флаги дуги»: A-сегмент 3 (индекс 2), чекбоксы largeArc/sweep
      // обновляются по живому превью; меню остаётся открытым.
      await rightClickVertexWorld(page, VERTEX_CLICK.pathBody);
      await page.getByTestId('scene-context-menu-arc-flags').click();
      const large = page.getByTestId('scene-context-menu-arc-large-0-2');
      const sweep = page.getByTestId('scene-context-menu-arc-sweep-0-2');
      await expect(large).toContainText('Segment 3: large arc');
      await expect(sweep).toContainText('Segment 3: sweep');
      await expect(large).toHaveAttribute('aria-checked', 'false');
      await expect(sweep).toHaveAttribute('aria-checked', 'true');
      await large.click();
      await expect(large).toHaveAttribute('aria-checked', 'true');
      await sweep.click();
      await expect(sweep).toHaveAttribute('aria-checked', 'false');
      // Ручки/якоря не сдвинулись от смены флагов.
      await expect(page.getByTestId('scene-vertex-handle')).toHaveCount(7);
      expect(
        await blockingViolations(page),
        'флаги дуги: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-vertex-path-flags-desktop-en.png', {
        maskAvatar: false,
      });
      await page.keyboard.press('Escape');
      await expect(
        page.getByTestId('scene-context-menu-arc-flags'),
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('scene-context-menu')).toHaveCount(0);
      await saveSceneEditor(page);
      const flagged = pathOf(await readVertexScene(page, partyId, sceneId));
      expect(flagged.contours[0].segments[2]).toMatchObject({
        type: 'A',
        largeArc: true,
        sweep: false,
      });

      // Удаление контрольной точки C: пара c1/c2 убирается, сегмент
      // деградирует в прямую L; якоря и флаги A не меняются.
      await clickVertexWorld(page, { x: 13.5, y: 2 });
      await expect(
        vertexHandleLocator(page, 'path:0:control:1:c1'),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('scene-canvas-hint')).toContainText(
        'Control point 1 of segment 2 selected',
      );
      await page.keyboard.press('Delete');
      await expect(page.getByTestId('scene-vertex-handle')).toHaveCount(5);
      await expect(
        vertexHandleLocator(page, 'path:0:control:1:c1'),
      ).toHaveCount(0);
      await expect(
        vertexHandleLocator(page, 'path:0:control:1:c2'),
      ).toHaveCount(0);
      await saveSceneEditor(page);
      const flattened = pathOf(await readVertexScene(page, partyId, sceneId));
      expect(flattened.contours[0].segments.map((item) => item.type)).toEqual([
        'L',
        'L',
        'A',
        'L',
      ]);
      expect(flattened.contours[0].segments[2]).toMatchObject({
        type: 'A',
        largeArc: true,
        sweep: false,
      });
    },
  );

  test(
    'desktop: дуга — центр, радиусы и концы; drag центра с одним undo',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, sceneId } = await seedVertexScenes(page, context);
      await openVertexEditor(page, partyId);

      await clickVertexWorld(page, VERTEX_CLICK.arcBody);
      await expectVertexHandles(page, 'arc', [
        'arc:center',
        'arc:rx',
        'arc:ry',
        'arc:start',
        'arc:end',
      ]);
      await expect(
        page.getByTestId('scene-vertex-guides').locator('line'),
      ).toHaveCount(4);
      await expectVertexHint(page, 'Arc handles:');
      await expectHandleAt(page, 'arc:center', VERTEX_CLICK.arcCenter);
      expect(
        await blockingViolations(page),
        'дуга выбрана: axe serious/critical',
      ).toEqual([]);
      await expectNoRawI18nKeys(page, 'дуга (en)');
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'scene-vertex-arc-desktop-en.png', {
        maskAvatar: false,
      });

      // Drag центра: (5, 11) → (5.5, 10.5), off-grid без снапа; один undo
      // возвращает центр, redo — повторяет.
      await dragVertexHandle(
        page,
        VERTEX_CLICK.arcCenter,
        VERTEX_EXPECT.arcCenterMoved,
      );
      await expectHandleAt(page, 'arc:center', VERTEX_EXPECT.arcCenterMoved);
      await expect(vertexHandleLocator(page, 'arc:center')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-canvas-hint')).toContainText(
        'Arc center selected: arrows nudge, Esc clears',
      );
      await page.getByTestId('gm-run-undo').click();
      await expectHandleAt(page, 'arc:center', VERTEX_CLICK.arcCenter);
      await page.getByTestId('gm-run-redo').click();
      await expectHandleAt(page, 'arc:center', VERTEX_EXPECT.arcCenterMoved);
      await saveSceneEditor(page);

      const saved = arcOf(await readVertexScene(page, partyId, sceneId));
      expect(saved.cx).toBeCloseTo(VERTEX_EXPECT.arcCenterMoved.x, 1);
      expect(saved.cy).toBeCloseTo(VERTEX_EXPECT.arcCenterMoved.y, 1);
      // Радиусы, углы, closed и width не меняются от переноса центра.
      expect(saved).toMatchObject({
        kind: 'arc',
        rx: 3,
        ry: 2,
        start: 30,
        end: 210,
        closed: false,
        width: 0.5,
      });
      expect(saved.id).toBe(VERTEX_IDS.arc);
    },
  );
});
