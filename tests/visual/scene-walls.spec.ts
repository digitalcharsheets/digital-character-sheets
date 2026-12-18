import { expect, test } from '@playwright/test';

import {
  WALLS_PRIMITIVE_IDS as ID,
  WALLS_EXPECTED,
} from '../support/scene-walls';
import { blockingViolations } from './axe';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  dashSegments,
  openWallDisplay,
  openWallEditor,
  patchWallTexture,
  seedWallScenes,
  topFaceSpanX,
} from './scene-walls-helpers';

/**
 * ─── LANDMARK: WALL STYLES VISUAL SCENARIO ────────────────────────────────
 * R-11 на временной сцене «Wall styles»: слева сплошные стены 0.24 / 0.45 /
 * 0.8, справа пунктирные 0.24 / 0.45 / 0.7, внизу замкнутые rect-стена
 * (дефолт 0.24) и path-стена (width 0.5). ТВ 1920×1080: диорама — толщина
 * призм растёт с width, пунктир идёт по видимым кромкам (верх + вертикали),
 * шаг совпадает с flat; плоская карта — толщина обводки и пунктир; редактор —
 * те же стены на канвасе. Отдельный кадр — диорама с фактурой soft: паттерны
 * граней и пунктир сосуществуют.
 *
 * Данные PATCH-ятся в отдельном временном столе: демо-стол и общие эталоны
 * не трогаются.
 */

test.describe('стили стен: толщина и пунктир', () => {
  test(
    'desktop: ТВ — диорама и плоская карта, редактор',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedWallScenes(page, context);
      await openWallDisplay(page, context, scratch.token);
      const screen = page.getByTestId('display-screen');
      await expect(screen).toContainText(WALLS_EXPECTED.sceneName);
      const diorama = page.getByTestId('diorama-svg');
      await expect(diorama).toBeVisible();
      await expect(screen).toHaveAttribute('data-map-view', 'diorama');
      await expect(diorama).toHaveAttribute('data-texture', 'off');
      await expect(page.getByTestId('diorama-token')).toHaveCount(
        WALLS_EXPECTED.visibleTokenIds.length,
      );
      await expect(page.getByTestId('diorama-token-hp-ring')).toHaveCount(
        WALLS_EXPECTED.visibleTokenIds.length,
      );
      for (const label of [
        WALLS_EXPECTED.title,
        ...WALLS_EXPECTED.zoneLabels,
      ]) {
        await expect(diorama, `подпись «${label}»`).toContainText(label);
      }

      // Сплошные стены: пунктира нет; размах верхней грани растёт с width —
      // призма толще ровно на толщину стены (0.24 → 0.45 → 0.8).
      for (const id of WALLS_EXPECTED.solidIds) {
        await expect(
          diorama.locator(`[data-wall-id="${id}:s0"] [data-wall-dash]`),
          `${id}: без пунктира`,
        ).toHaveCount(0);
      }
      const [thinSpan, mediumSpan, thickSpan] = await Promise.all(
        WALLS_EXPECTED.thickness.map((item) => topFaceSpanX(page, item.id)),
      );
      expect(mediumSpan - thinSpan, '0.45 толще 0.24').toBeGreaterThan(4);
      expect(thickSpan - mediumSpan, '0.8 толще 0.45').toBeGreaterThan(6);

      // Пунктирные стены: `<path data-wall-dash>` в группе, шаг — как в flat;
      // кроме верхних рёбер в пунктире есть вертикали (высота клетки 40).
      for (const item of WALLS_EXPECTED.dashed) {
        const wall = diorama.locator(`[data-wall-id="${item.id}:s0"]`);
        await expect(wall.locator('[data-wall-face="top"]')).toHaveCount(1);
        const dash = wall.locator('[data-wall-dash="true"]');
        await expect(dash, `${item.id}: пунктир`).toHaveCount(1);
        await expect(dash).toHaveAttribute('stroke-dasharray', item.dashArray);
        const segments = await dashSegments(page, item.id);
        const verticals = segments.filter(
          ([x1, y1, x2, y2]) =>
            Math.abs(x2 - x1) < 0.05 && Math.abs(Math.abs(y2 - y1) - 40) < 0.05,
        );
        expect(
          verticals.length,
          `${item.id}: вертикальные кромки в пунктире`,
        ).toBeGreaterThan(0);
        expect(
          segments.length,
          `${item.id}: верх/низ тоже в пунктире`,
        ).toBeGreaterThan(verticals.length);
      }
      await expectNoRawI18nKeys(page, 'ТВ-диорама стен (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ-диорама стен: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-walls-tv-diorama-dark-en.png');

      // Плоская карта: толщина обводки и пунктир — те же числа, что в диораме.
      await page.getByTestId('display-view-flat').click();
      await expect(page.getByTestId('diorama-svg')).toHaveCount(0);
      const flat = page.getByTestId('display-scene');
      await expect(flat).toHaveAttribute('data-view', 'flat');
      expect((await flat.textContent()) ?? '', 'метка сцены на flat').toContain(
        WALLS_EXPECTED.title,
      );
      for (const item of WALLS_EXPECTED.dashed) {
        const shape = flat
          .locator(`[data-primitive-id="${item.id}"]`)
          .first()
          .locator('polyline, path, rect')
          .first();
        await expect(shape, `${item.id}: толщина flat`).toHaveAttribute(
          'stroke-width',
          item.flatStroke,
        );
        await expect(shape, `${item.id}: пунктир flat`).toHaveAttribute(
          'stroke-dasharray',
          item.dashArray,
        );
      }
      for (const item of WALLS_EXPECTED.thickness) {
        const line = flat.locator(`[data-primitive-id="${item.id}"] polyline`);
        await expect(line, `${item.id}: толщина сплошной`).toHaveAttribute(
          'stroke-width',
          String(item.width * 40),
        );
        expect(
          await line.getAttribute('stroke-dasharray'),
          `${item.id}: сплошная без пунктира`,
        ).toBeNull();
      }
      await expectNoRawI18nKeys(page, 'ТВ-flat стен (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ-flat стен: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-walls-tv-flat-dark-en.png');

      // Редактор: те же стены на канвасе (flat), замкнутая path-стена — width 0.5.
      await openWallEditor(page, context, scratch.partyId);
      const overlay = page.getByTestId('scene-editor-overlay');
      await expect(overlay).toContainText(WALLS_EXPECTED.sceneName);
      const canvas = page.getByTestId('scene-canvas');
      const canvasSvg = canvas.getByTestId('display-scene');
      await expect(canvasSvg).toBeVisible();
      expect(
        (await canvasSvg.textContent()) ?? '',
        'метка сцены в редакторе',
      ).toContain(WALLS_EXPECTED.title);
      const closedPath = canvasSvg
        .locator(`[data-primitive-id="${ID.wallClosedPath}"]`)
        .first();
      await expect(closedPath.locator('path').first()).toHaveAttribute(
        'stroke-width',
        '20',
      );
      await expect(closedPath.locator('path').first()).toHaveAttribute(
        'stroke-dasharray',
        '40 40',
      );
      const dashedMedium = canvasSvg
        .locator(`[data-primitive-id="${ID.wallDashMedium}"] polyline`)
        .first();
      await expect(dashedMedium).toHaveAttribute('stroke-width', '18');
      await expect(dashedMedium).toHaveAttribute('stroke-dasharray', '54 54');
      await expectNoRawI18nKeys(page, 'редактор стен (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'редактор стен: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-walls-editor-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });
    },
  );

  test(
    'desktop: ТВ-диорама с фактурой soft — пунктир поверх паттернов граней',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedWallScenes(page, context);
      await openWallDisplay(page, context, scratch.token);
      const offDashes = await page
        .getByTestId('diorama-svg')
        .locator('[data-wall-dash="true"]')
        .count();
      expect(offDashes, 'в off есть пунктирные стены').toBeGreaterThan(0);

      await patchWallTexture(page, scratch, 'soft');
      const diorama = page.getByTestId('diorama-svg');
      await expect(diorama).toHaveAttribute('data-texture', 'soft');
      await expect(diorama.locator('pattern')).not.toHaveCount(0);
      // Пунктир не исчезает и не множится: те же пути и тот же шаг.
      await expect(diorama.locator('[data-wall-dash="true"]')).toHaveCount(
        offDashes,
      );
      for (const item of WALLS_EXPECTED.dashed) {
        const wall = diorama.locator(`[data-wall-id="${item.id}:s0"]`);
        await expect(
          wall.locator('[data-wall-dash="true"]'),
          `${item.id}: пунктир при soft`,
        ).toHaveAttribute('stroke-dasharray', item.dashArray);
        const top = wall.locator('[data-wall-face="top"]');
        await expect(top).toHaveAttribute('fill', /^url\(#.+tex-wall-top\)$/);
      }
      // Сплошная стена остаётся без пунктира, но получает паттерн грани.
      const solid = diorama.locator(
        `[data-wall-id="${WALLS_EXPECTED.solidIds[0]}:s0"]`,
      );
      await expect(solid.locator('[data-wall-dash]')).toHaveCount(0);
      await expect(solid.locator('[data-wall-face="top"]')).toHaveAttribute(
        'fill',
        /^url\(#.+tex-wall-top\)$/,
      );
      await expect(solid.locator('[data-wall-face="side-x"]')).toHaveAttribute(
        'fill',
        /^url\(#.+tex-wall-side-x\)$/,
      );
      await expectNoRawI18nKeys(page, 'ТВ-диорама soft (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ-диорама soft: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-walls-tv-diorama-soft-en.png');
    },
  );
});
