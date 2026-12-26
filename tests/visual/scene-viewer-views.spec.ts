import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { openScratchScenesTab, seedScratchParty } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  openApp,
  screenshotPage,
} from './helpers';

/**
 * ─── LANDMARK: SCENE VIEWER VIEWS / RUN ───────────────────────────────────
 * RC-10: мастер в предпросмотре сцены переключает вид flat/skew/diorama и
 * X-ray; выбор живёт в отдельном ключе устройства и переживает перезаход;
 * у игрока переключателя нет (см. player-scenes.spec).
 * RC-7: «Вести игру» из просмотра и редактора открывает ведение на нужной
 * сцене (`?scene=`), чистит адрес и делает сцену активной; из редактора
 * несохранённая правка сначала сохраняется; неизвестный `?scene=` не ломает
 * вход.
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

      await openScratchScenesTab(page, partyId);
      await page
        .getByTestId('scene-gallery-card')
        .filter({ hasText: 'Viewer views scene' })
        .getByTestId('scene-gallery-open')
        .click();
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
      // просмотр открывается тем же видом (диорама, X-ray выключен).
      // Адрес просмотра переживает перезагрузку, поэтому он открыт сразу.
      await page.reload();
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
      // открывается ведение на этой сцене, ?scene= вычищается, сцена активна.
      await page.getByTestId('scene-view-flat').click();
      await page.getByTestId('scene-view-xray').click();
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      await page.getByTestId('scene-viewer-run').click();
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Viewer views scene',
      );
      await expect(page).toHaveURL(new RegExp(`/tables/${partyId}/run$`));
      const list = (await (
        await page.request.get(`/api/parties/${partyId}/scenes`)
      ).json()) as { activeSceneId: string | null };
      expect(list.activeSceneId).toBe(sceneId);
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

      // Deep link на бету: ведение открывает её, делает активной и чистит
      // адрес, чтобы F5 не повторял активацию.
      await openApp(page, `/tables/${partyId}/run?scene=${betaId}`);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Deep link beta',
      );
      await expect(page).toHaveURL(new RegExp(`/tables/${partyId}/run$`));
      await expect(
        page
          .getByTestId('gm-run-scene-item')
          .filter({ hasText: 'Deep link beta' }),
      ).toHaveAttribute('data-active', 'true');
      let list = (await (
        await page.request.get(`/api/parties/${partyId}/scenes`)
      ).json()) as { activeSceneId: string | null };
      expect(list.activeSceneId).toBe(betaId);

      // Неизвестный ?scene= не ломает вход: открывается текущая/активная
      // сцена, адрес чистится, ошибки нет.
      await page.goto(`/tables/${partyId}/run?scene=sc_missing`);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Deep link beta',
      );
      await expect(page).toHaveURL(new RegExp(`/tables/${partyId}/run$`));

      // «Вести игру» из редактора с несохранённой правкой: имя меняется и
      // сразу нажимается Run — правка обязана сохраниться до перехода.
      await openScratchScenesTab(page, partyId);
      const card = page
        .getByTestId('scene-gallery-card')
        .filter({ hasText: 'Deep link alpha' });
      await card.getByTestId('scene-gallery-edit').click();
      const overlay = page.getByTestId('scene-editor-overlay');
      await expect(overlay).toBeVisible();
      await expect(overlay.getByTestId('scene-editor-run')).toBeVisible();
      await overlay.getByRole('tab', { name: 'Scene' }).click();
      await page.locator('#scene-name').fill('Deep link alpha edited');
      await overlay.getByTestId('scene-editor-run').click();
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Deep link alpha edited',
      );
      await expect(page).toHaveURL(new RegExp(`/tables/${partyId}/run$`));
      await expect(
        page
          .getByTestId('gm-run-scene-item')
          .filter({ hasText: 'Deep link alpha edited' }),
      ).toHaveAttribute('data-active', 'true');
      // Правка реально в сцене, а не только в шапке ведения.
      const saved = (await (
        await page.request.get(`/api/parties/${partyId}/scenes/${alphaId}`)
      ).json()) as { scene: { name: string } };
      expect(saved.scene.name).toBe('Deep link alpha edited');
      list = (await (
        await page.request.get(`/api/parties/${partyId}/scenes`)
      ).json()) as { activeSceneId: string | null };
      expect(list.activeSceneId).toBe(alphaId);
    },
  );
});
