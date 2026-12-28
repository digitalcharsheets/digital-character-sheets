import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { openSceneEditorById, seedScratchParty } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  openApp,
  screenshotPage,
} from './helpers';
import { openScratchViewer } from './scene-scratch-helpers';

/**
 * ─── LANDMARK: SCENE VIEWER VIEWS / RUN ───────────────────────────────────
 * RC-10: мастер в предпросмотре сцены переключает вид flat/skew/diorama и
 * X-ray; выбор живёт в отдельном ключе устройства и переживает перезаход;
 * у игрока переключателя нет (см. player-scenes.spec).
 * RC-7: «Вести игру» из просмотра и редактора открывает ведение на нужной
 * сцене (`?scene=` — постоянная часть адреса) и не меняет эфир; из редактора
 * несохранённая правка сначала сохраняется; неизвестный `?scene=` не ломает
 * вход, а заменяется текущей сценой.
 */
test.describe('просмотр сцены и вход в ведение', () => {
  test(
    'desktop: виды flat/skew/diorama, X-ray и «Вести игру» из просмотра',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, {
        name: 'Viewer views scratch',
        chapters: ['Chapter One'],
        standalone: [
          {
            name: 'Viewer views scene',
            chapter: 0,
            grid: { cols: 24, rows: 16 },
          },
        ],
      });
      const partyId = scratch.partyId;
      const sceneId = scratch.sceneIds['Viewer views scene'];
      // Наполняем сцену геометрией и токенами: на пустой карте скос и
      // диорама не показывают кадр по контенту.
      const current = (await (
        await page.request.get(`/api/parties/${partyId}/scenes/${sceneId}`)
      ).json()) as { scene: { rev: number } };
      const patch = await page.request.patch(
        `/api/parties/${partyId}/scenes/${sceneId}`,
        {
          headers: { 'If-Match': `"${current.scene.rev}"` },
          data: {
            primitives: [
              {
                id: 'sp_AAAA000001',
                kind: 'rect',
                role: 'floor',
                opacity: 1,
                x: 3,
                y: 3,
                w: 18,
                h: 10,
              },
              {
                id: 'sp_BBBB000001',
                kind: 'rect',
                role: 'water',
                opacity: 0.9,
                x: 3,
                y: 11,
                w: 18,
                h: 2,
              },
              {
                id: 'sp_CCCC000001',
                kind: 'rect',
                role: 'wall',
                opacity: 1,
                wallMode: 'line',
                x: 3,
                y: 3,
                w: 18,
                h: 0.5,
              },
              {
                id: 'sp_DDDD000001',
                kind: 'label',
                x: 12,
                y: 5.5,
                text: 'THE SUNKEN SHRINE',
                opacity: 0.95,
                size: 1,
              },
            ],
            tokens: [
              {
                id: 'tk_AAAA000001',
                kind: 'pc',
                label: 'Mira Voss',
                x: 8,
                y: 7,
                size: 1,
                visible: true,
                showHp: true,
                manualVitals: { current: 18, max: 30 },
              },
              {
                id: 'tk_BBBB000001',
                kind: 'enemy',
                label: 'Drowned guard',
                x: 14,
                y: 8,
                size: 1,
                visible: true,
                showHp: true,
                manualVitals: { current: 9, max: 18 },
              },
              {
                id: 'tk_CCCC000001',
                kind: 'enemy',
                label: 'Shaman',
                x: 18,
                y: 6,
                size: 1,
                visible: false,
                showHp: true,
              },
            ],
          },
        },
      );
      expect(patch.ok(), 'наполнение сцены просмотра').toBe(true);

      await openScratchViewer(page, context, partyId, 'Viewer views scene');
      const viewer = page.getByTestId('scene-viewer');
      await expect(viewer).toBeVisible();
      const frame = page.getByTestId('scene-viewer-frame');
      // Дефолт — плоская карта, как и до переключателя; зум на месте.
      await expect(frame).toHaveAttribute('data-view', 'flat');
      await expect(page.getByTestId('scene-view-flat')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      await expect(page.getByLabel('Zoom in')).toBeVisible();
      await expect(page.getByTestId('scene-viewer-run')).toBeVisible();
      await expect(page.getByTestId('scene-view-xray')).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Скос: свой SVG, кадр по контенту, зум-кнопки плоской карты скрыты.
      await page.getByTestId('scene-view-skew').click();
      const skew = viewer.getByTestId('display-scene');
      await expect(skew).toBeVisible();
      await expect(skew).toHaveAttribute('data-view', 'skew');
      await expect(skew).toHaveAttribute('data-fit', 'content');
      await expect(frame).toHaveAttribute('data-view', 'skew');
      await expect(page.getByLabel('Zoom in')).toHaveCount(0);
      await expect(page.getByTestId('scene-viewer-run')).toBeVisible();
      await expectNoRawI18nKeys(page, 'просмотр: скос (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'просмотр: скос, axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-viewer-skew-desktop-en.png', {
        maskAvatar: false,
      });

      // Диорама: X-ray (tactical) включён по умолчанию устройства.
      await page.getByTestId('scene-view-diorama').click();
      const diorama = viewer.getByTestId('diorama-svg');
      await expect(diorama).toBeVisible();
      await expect(diorama).toHaveAttribute('data-view', 'diorama');
      await expect(diorama).toHaveAttribute('data-occlusion-mode', 'tactical');
      await expect(frame).toHaveAttribute('data-view', 'diorama');
      await screenshotPage(page, 'scene-viewer-diorama-desktop-en.png', {
        maskAvatar: false,
      });
      // X-ray выключен — кинематографичный режим, стены сплошные.
      await page.getByTestId('scene-view-xray').click();
      await expect(diorama).toHaveAttribute('data-occlusion-mode', 'cinematic');
      await expect(page.getByTestId('scene-view-xray')).toHaveAttribute(
        'aria-pressed',
        'false',
      );

      // Выбор вида и рентгена — в localStorage устройства; после F5
      // просмотр снова открывается тем же видом (диорама, X-ray выключен).
      await page.reload();
      await expect(page.getByTestId('gm-scenes-launcher')).toBeVisible();
      await page
        .getByTestId('scene-gallery-card')
        .filter({ hasText: 'Viewer views scene' })
        .getByTestId('scene-gallery-open')
        .click();
      await expect(page.getByTestId('scene-viewer')).toBeVisible();
      await expect(page.getByTestId('diorama-svg')).toHaveAttribute(
        'data-occlusion-mode',
        'cinematic',
      );
      await expect(page.getByTestId('scene-viewer-frame')).toHaveAttribute(
        'data-view',
        'diorama',
      );
      await expect(page.getByTestId('scene-view-diorama')).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Возвращаем плоскую карту и X-ray, затем «Вести игру» из просмотра:
      // открывается ведение на этой сцене, ?scene= остаётся в адресе, эфир не
      // меняется.
      const viewerActiveBefore = (
        (await (
          await page.request.get(`/api/parties/${partyId}/scenes`)
        ).json()) as { activeSceneId: string | null }
      ).activeSceneId;
      await page.getByTestId('scene-view-flat').click();
      await page.getByTestId('scene-view-xray').click();
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      await page.getByTestId('scene-viewer-run').click();
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Viewer views scene',
      );
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/tables/${partyId}/gm` &&
          url.searchParams.get('scene') === sceneId,
      );
      const list = (await (
        await page.request.get(`/api/parties/${partyId}/scenes`)
      ).json()) as { activeSceneId: string | null };
      expect(list.activeSceneId).toBe(viewerActiveBefore);
    },
  );

  test(
    'desktop: «Вести игру» из редактора сохраняет правку; deep link и неизвестный ?scene=',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, {
        name: 'Run entry scratch',
        chapters: ['Chapter One'],
        standalone: [
          { name: 'Deep link alpha', chapter: 0, grid: { cols: 24, rows: 16 } },
          { name: 'Deep link beta', chapter: 0, grid: { cols: 24, rows: 16 } },
        ],
      });
      const partyId = scratch.partyId;
      const alphaId = scratch.sceneIds['Deep link alpha'];
      const betaId = scratch.sceneIds['Deep link beta'];
      const activeBefore = (
        (await (
          await page.request.get(`/api/parties/${partyId}/scenes`)
        ).json()) as { activeSceneId: string | null }
      ).activeSceneId;

      // Deep link на бету: ведение открывает её и оставляет `?scene=` в
      // адресе, но не включает эфир. F5 открывает ту же сцену.
      await openApp(page, `/tables/${partyId}/gm?scene=${betaId}`);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Deep link beta',
      );
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/tables/${partyId}/gm` &&
          url.searchParams.get('scene') === betaId,
      );
      let list = (await (
        await page.request.get(`/api/parties/${partyId}/scenes`)
      ).json()) as { activeSceneId: string | null };
      expect(list.activeSceneId).toBe(activeBefore);

      await page.reload();
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Deep link beta',
      );
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/tables/${partyId}/gm` &&
          url.searchParams.get('scene') === betaId,
      );

      // Неизвестный ?scene= не ломает вход: открывается активная сцена
      // (а без неё — последняя открытая), адрес заменяется её id.
      const fallbackId = activeBefore ?? betaId;
      const fallbackName =
        fallbackId === alphaId ? 'Deep link alpha' : 'Deep link beta';
      await page.goto(`/tables/${partyId}/gm?scene=sc_missing`);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        fallbackName,
      );
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/tables/${partyId}/gm` &&
          url.searchParams.get('scene') === fallbackId,
      );

      // «Вести игру» из редактора с несохранённой правкой: имя меняется и
      // сразу нажимается Run — правка обязана сохраниться до перехода.
      await openSceneEditorById(page, partyId, alphaId);
      const overlay = page.getByTestId('scene-editor-overlay');
      await expect(overlay).toBeVisible();
      await expect(page.getByTestId('gm-workspace-mode-run')).toBeVisible();
      await overlay.getByRole('tab', { name: 'Scene' }).click();
      await page.locator('#scene-name').fill('Deep link alpha edited');
      await page.getByTestId('gm-workspace-mode-run').click();
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Deep link alpha edited',
      );
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/tables/${partyId}/gm` &&
          url.searchParams.get('scene') === alphaId,
      );
      // Правка реально в сцене, а не только в шапке ведения.
      const saved = (await (
        await page.request.get(`/api/parties/${partyId}/scenes/${alphaId}`)
      ).json()) as { scene: { name: string } };
      expect(saved.scene.name).toBe('Deep link alpha edited');
      list = (await (
        await page.request.get(`/api/parties/${partyId}/scenes`)
      ).json()) as { activeSceneId: string | null };
      expect(list.activeSceneId).toBe(activeBefore);
    },
  );
});
