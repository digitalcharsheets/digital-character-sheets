import { expect, test } from '@playwright/test';

import {
  STROKE_WIDTH_IDS as ID,
  STROKE_WIDTH_BACKGROUND,
  STROKE_WIDTH_EXPECTED,
  STROKE_WIDTH_GRID,
  STROKE_WIDTH_PATCH,
  STROKE_WIDTH_SCENE_NAME,
} from '../support/scene-stroke-width';
import { blockingViolations } from './axe';
import { saveSceneEditor } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  clickLayerRow,
  openEditorTab,
  readSceneRecord,
} from './scene-g5-helpers';
import {
  openScratchDisplay,
  openScratchEditor,
  seedScratchScene,
} from './scene-scratch-helpers';
import { topFaceSpanX } from './scene-walls-helpers';

/**
 * ─── LANDMARK: STROKE WIDTH VISUAL SCENARIO ───────────────────────────────
 * R-11 v11: `width` 0.1–2 у rect, ellipse, polygon и замкнутой arc. Сцена
 * «Stroke widths» держит по паре каждой формы: стену с `width: 1.2` и парную
 * стену с дефолтом 0.24. ТВ 1920×1080: диорама — размах верхней грани толстой
 * призмы заметно больше дефолтной; плоская карта — `stroke-width` 48 против
 * 9.6; редактор — у выбранной фигуры поле «Line thickness (cells)» показывает
 * 1.2 (и 0.24 у дефолтной), правка поля уходит в PATCH и меняет обводку.
 *
 * Данные PATCH-ятся в отдельный временный стол: демо-стол и общие эталоны не
 * трогаются.
 */

test.describe('ширина стен всех форм (v11)', () => {
  test(
    'desktop: ТВ — диорама и плоская карта, редактор и поле толщины',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchScene(page, context, {
        sceneName: STROKE_WIDTH_SCENE_NAME,
        grid: STROKE_WIDTH_GRID,
        background: STROKE_WIDTH_BACKGROUND,
        patch: STROKE_WIDTH_PATCH,
        scratchName: 'Stroke widths scratch',
      });

      // ── ТВ: диорама ────────────────────────────────────────────────────
      await openScratchDisplay(page, context, scratch.token);
      const screen = page.getByTestId('display-screen');
      await expect(screen).toContainText(STROKE_WIDTH_SCENE_NAME);
      const diorama = page.getByTestId('diorama-svg');
      await expect(diorama).toBeVisible();
      await expect(screen).toHaveAttribute('data-map-view', 'diorama');
      await expect(diorama).toContainText(STROKE_WIDTH_EXPECTED.title);
      await expect(page.getByTestId('diorama-token')).toHaveCount(
        STROKE_WIDTH_EXPECTED.visibleTokenIds.length,
      );

      // Толщина призмы: у каждой формы размах верхней грани толстой стены
      // (width 1.2) больше дефолтной (0.24) — толщина реально влияет на
      // экструзию rect/ellipse/polygon/замкнутой arc.
      for (const pair of STROKE_WIDTH_EXPECTED.pairs) {
        const [thick, thin] = await Promise.all([
          topFaceSpanX(page, pair.thickId),
          topFaceSpanX(page, pair.thinId),
        ]);
        expect(
          thick - thin,
          `${pair.kind}: призма 1.2 толще дефолтной 0.24`,
        ).toBeGreaterThan(STROKE_WIDTH_EXPECTED.minDioramaDelta);
      }

      // UI-11: гладкость толстых кривых. Верхние грани стен в полосе эллипса
      // 1.2 не выходят за внешний офсет (q ≤ 1.02; осевые кубы давали до
      // 1.11 и «пилу»). Гладкие вершины кривых — miter-стыки `join:`, резкие
      // углы закрытой арки (стык дуги с хордой) — прежние `cube:`; эллипс
      // 0.24 тоже гладкий (40 стыков, без кубов).
      const smooth = STROKE_WIDTH_EXPECTED.curveSmooth;
      const curveGeometry = await diorama.evaluate((svg, spec) => {
        type Shape = {
          cx: number;
          cy: number;
          rx: number;
          ry: number;
          halfWidth: number;
        };
        const cos30 = Math.cos(Math.PI / 6);
        const cell = 40;
        const toWorld = (x: number, y: number) => {
          const u = x / (cos30 * cell);
          const v = (y + cell) / (cell * 0.5);
          return { x: (u + v) / 2, y: (v - u) / 2 };
        };
        const walls = Array.from(
          svg.querySelectorAll('[data-testid="diorama-wall"]'),
        ).map((group) => {
          const id = group.getAttribute('data-wall-id') ?? '';
          const top = group.querySelector('[data-wall-face="top"]');
          const points = (top?.getAttribute('points') ?? '')
            .split(' ')
            .filter(Boolean)
            .map((pair) => pair.split(',').map(Number));
          return {
            id,
            world: points.map(([x, y]) => toWorld(x, y)),
          };
        });
        const qOf = (point: { x: number; y: number }, shape: Shape) =>
          Math.hypot(
            (point.x - shape.cx) / (shape.rx + shape.halfWidth),
            (point.y - shape.cy) / (shape.ry + shape.halfWidth),
          );
        const inBand = (shape: Shape) =>
          walls.filter(
            (wall) =>
              wall.world.length > 0 &&
              wall.world.every((point) => qOf(point, shape) <= spec.bandQ),
          );
        const stats = (shape: Shape) => {
          const other =
            shape === spec.ellipse
              ? spec.ellipseThin
              : shape === spec.ellipseThin
                ? spec.ellipse
                : null;
          const ringDistance = (
            wall: { world: { x: number; y: number }[] },
            target: Shape,
          ) =>
            Math.min(
              ...wall.world.map((point) => Math.abs(qOf(point, target) - 1)),
            );
          // Полоса толстого эллипса задевает соседний тонкий, а стыки вершин
          // (`join:`/`cube:`) не несут id формы: относим их к тому эллипсу,
          // к чьему кольцу (q = 1) они ближе.
          const own = inBand(shape).filter(
            (wall) =>
              other === null ||
              ringDistance(wall, shape) < ringDistance(wall, other),
          );
          const qs = own.flatMap((wall) =>
            wall.world.map((point) => qOf(point, shape)),
          );
          const count = (prefix: string) =>
            own.filter((wall) => wall.id.startsWith(prefix)).length;
          return {
            qMax: Math.max(...qs),
            qMin: Math.min(...qs),
            joins: count('join:'),
            cubes: count('cube:'),
          };
        };
        const arcWalls = walls.filter(
          (wall) =>
            wall.world.length > 0 &&
            wall.world.every(
              (point) =>
                point.x >= 15.2 &&
                point.x <= 21.8 &&
                point.y >= 7.7 &&
                point.y <= 11.3,
            ),
        );
        return {
          thickEllipse: stats(spec.ellipse),
          thinEllipse: stats(spec.ellipseThin),
          arcJoins: arcWalls.filter((wall) => wall.id.startsWith('join:'))
            .length,
          arcCubes: arcWalls.filter((wall) => wall.id.startsWith('cube:'))
            .length,
        };
      }, smooth);
      expect(
        curveGeometry.thickEllipse.joins,
        'эллипс 1.2: miter-стыки на всех гладких вершинах',
      ).toBe(smooth.ellipseJoins.thick);
      expect(
        curveGeometry.thickEllipse.cubes,
        'эллипс 1.2: осевых кубов нет',
      ).toBe(0);
      expect(
        curveGeometry.thickEllipse.qMax,
        'эллипс 1.2: внешняя кромка на офсете, без «пилы»',
      ).toBeLessThanOrEqual(smooth.maxOffsetQ);
      expect(curveGeometry.thickEllipse.qMax).toBeGreaterThanOrEqual(
        smooth.minOffsetQ,
      );
      expect(
        curveGeometry.thinEllipse.joins,
        'эллипс 0.24: гладкие стыки',
      ).toBe(smooth.ellipseJoins.thin);
      expect(curveGeometry.thinEllipse.cubes, 'эллипс 0.24: кубов нет').toBe(0);
      expect(
        curveGeometry.thinEllipse.qMax,
        'эллипс 0.24: кромка на прежнем офсете',
      ).toBeLessThanOrEqual(smooth.maxOffsetQ);
      expect(curveGeometry.arcJoins, 'дуга 1.2: miter-стыки').toBe(
        smooth.arcJoins.thick,
      );
      expect(
        curveGeometry.arcCubes,
        'дуга 1.2: кубы только на стыке дуги с хордой',
      ).toBe(smooth.arcSharpCubes);

      await expectNoRawI18nKeys(page, 'ТВ-диорама ширины (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ-диорама ширины: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-stroke-width-tv-diorama-dark-en.png');

      // ── ТВ: плоская карта ──────────────────────────────────────────────
      await page.getByTestId('display-view-flat').click();
      await expect(page.getByTestId('diorama-svg')).toHaveCount(0);
      const flat = page.getByTestId('display-scene');
      await expect(flat).toHaveAttribute('data-view', 'flat');
      for (const pair of STROKE_WIDTH_EXPECTED.pairs) {
        const thickPath = flat
          .locator(`[data-primitive-id="${pair.thickId}"]`)
          .locator('rect, ellipse, polygon, path, polyline')
          .first();
        const thinPath = flat
          .locator(`[data-primitive-id="${pair.thinId}"]`)
          .locator('rect, ellipse, polygon, path, polyline')
          .first();
        await expect(thickPath, `${pair.kind}: обводка 1.2`).toHaveAttribute(
          'stroke-width',
          STROKE_WIDTH_EXPECTED.flatThickStroke,
        );
        await expect(thinPath, `${pair.kind}: обводка 0.24`).toHaveAttribute(
          'stroke-width',
          STROKE_WIDTH_EXPECTED.flatThinStroke,
        );
        for (const path of [thickPath, thinPath]) {
          expect(
            await path.getAttribute('stroke-dasharray'),
            `${pair.kind}: сплошная без пунктира`,
          ).toBeNull();
        }
      }
      await expectNoRawI18nKeys(page, 'ТВ-flat ширины (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ-flat ширины: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-stroke-width-tv-flat-dark-en.png');

      // ── Редактор: поле толщины у всех четырёх новых форм ────────────────
      await openScratchEditor(
        page,
        context,
        scratch.partyId,
        STROKE_WIDTH_SCENE_NAME,
      );
      await expect(page.getByTestId('scene-editor-overlay')).toContainText(
        STROKE_WIDTH_SCENE_NAME,
      );
      const canvas = page.getByTestId('scene-canvas');
      const canvasSvg = canvas.getByTestId('display-scene');
      await expect(canvasSvg).toBeVisible();
      const field = page.getByLabel('Line thickness (cells)');

      await openEditorTab(page, 'Layers');
      for (const pair of STROKE_WIDTH_EXPECTED.pairs) {
        await clickLayerRow(page, `sp:${pair.thickId}`);
        await openEditorTab(page, 'Properties');
        await expect(
          field,
          `${pair.kind}: ширина 1.2 в инспекторе`,
        ).toHaveValue('1.2');
        await expect(field).toHaveAttribute('min', '0.1');
        await expect(field).toHaveAttribute('max', '2');
        await expect(field).toHaveAttribute('step', '0.05');
        await openEditorTab(page, 'Layers');
      }
      // Дефолтная rect-стена показывает 0.24 — поле при этом видимо.
      await clickLayerRow(page, `sp:${ID.rectThin}`);
      await openEditorTab(page, 'Properties');
      await expect(field).toHaveValue('0.24');

      // Кадр редактора: выбран polygon-стена с width 1.2 и полем толщины.
      await openEditorTab(page, 'Layers');
      await clickLayerRow(page, `sp:${ID.polygonThick}`);
      await openEditorTab(page, 'Properties');
      await expect(field).toHaveValue('1.2');
      await expectNoRawI18nKeys(page, 'редактор ширины (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'редактор ширины: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-stroke-width-editor-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // Правка поля: 1.2 → 0.6 меняет обводку на канвасе и уходит в PATCH.
      await openEditorTab(page, 'Layers');
      await clickLayerRow(page, `sp:${ID.rectThick}`);
      await openEditorTab(page, 'Properties');
      await field.fill('0.6');
      await expect(field).toHaveValue('0.6');
      await expect(
        canvasSvg
          .locator(`[data-primitive-id="${ID.rectThick}"]`)
          .locator('rect, ellipse, polygon, path, polyline')
          .first(),
      ).toHaveAttribute('stroke-width', '24');
      await saveSceneEditor(page);
      const saved = await readSceneRecord(
        page,
        scratch.partyId,
        scratch.sceneId,
      );
      const widths = new Map(
        saved.primitives.map((primitive) => [
          primitive.id,
          'width' in primitive ? primitive.width : undefined,
        ]),
      );
      expect(widths.get(ID.rectThick), 'сохранённая толщина rect').toBe(0.6);
      expect(widths.get(ID.ellipseThick)).toBe(1.2);
      expect(widths.get(ID.polygonThick)).toBe(1.2);
      expect(widths.get(ID.arcThick)).toBe(1.2);
    },
  );
});
