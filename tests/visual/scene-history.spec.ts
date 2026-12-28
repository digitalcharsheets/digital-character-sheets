import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectMapPreviewsReady,
  reloadApp,
  trackRuntimeErrors,
} from './editor-helpers';
import { expectNoHorizontalOverflow, expectNoRawI18nKeys } from './helpers';
import {
  AFTERWORD,
  BRIDGE,
  closeSceneViewerToLocation,
  CRYPT,
  expectLibraryUrl,
  expectMainScrollTop,
  expectMarker,
  expectNextStatePreserved,
  expectOverview,
  expectParam,
  expectSceneUrl,
  HALL,
  historyLength,
  locationCard,
  mainScrollMax,
  openDeepLink,
  openHistoryTab,
  PROLOGUE,
  sceneCard,
  scrollMainTo,
  scrollMainToElement,
  seedHistoryParty,
  VAULT,
} from './scene-history-helpers';

/**
 * История и скролл вкладки «Сцены»: пользовательские переходы (глава, обзор,
 * просмотр локации, просмотр сцены) кладут записи истории, Back/Forward
 * проходят слои в естественном порядке, скролл `main#main-content`
 * возвращается на прежнюю запись, а новая начинается с верха. F5, deep link,
 * `scene=` редактора, `tab`/чужие параметры/hash и `history.state` Next.js не
 * ломаются. Эталонов нет — проверяются адрес, состояние, скролл и axe.
 */

/** Клик по области Hall в композитной карте локации (Hall в (0,0)). */
async function openHallFromComposite(
  page: import('@playwright/test').Page,
  viewer: import('@playwright/test').Locator,
): Promise<void> {
  const frame = viewer.getByTestId('location-viewer-frame');
  await expect(frame).toBeVisible();
  await expect(viewer.getByTestId('display-scene')).toBeVisible();
  const box = await frame.boundingBox();
  expect(box, 'рамка композитной карты видна').not.toBeNull();
  await page.mouse.click(
    box!.x + box!.width * 0.15,
    box!.y + box!.height * 0.15,
  );
}

test.describe('вкладка «Сцены»: история, скролл и back/forward', () => {
  test(
    'desktop: глава → обзор → просмотр локации → просмотр сцены, скролл и Back/Forward',
    { tag: '@desktop' },
    async ({ page, context }) => {
      const scratch = await seedHistoryParty(page, context);
      const errors = trackRuntimeErrors(page);
      const { partyId, chapterIds, locationIds, sceneIds } = scratch;
      const [prologueId, afterwordId] = chapterIds;
      const cryptId = locationIds[0];
      const vaultId = locationIds[6];
      const hallId = sceneIds[HALL];
      const bridgeId = sceneIds[BRIDGE];
      const library = page.getByTestId('scenes-library');
      const overview = page.getByTestId('location-overview');
      const viewer = page.getByTestId('location-viewer');
      const sceneViewer = page.getByTestId('scene-viewer');

      await openHistoryTab(page, partyId);
      await expect(page.getByTestId('chapter-title')).toHaveText(PROLOGUE);
      await expectLibraryUrl(page, prologueId);
      await expectNextStatePreserved(page);
      await expectNoRawI18nKeys(page, 'библиотека сцен (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'библиотека сцен: axe serious/critical',
      ).toEqual([]);

      // Смена главы — пользовательский переход: запись истории, не replace.
      await page
        .getByTestId('chapter-select')
        .filter({ hasText: AFTERWORD })
        .click();
      await expect(page.getByTestId('chapter-title')).toHaveText(AFTERWORD);
      await expectSceneUrl(page, {
        chapter: afterwordId,
        location: null,
        locationView: null,
        sceneView: null,
      });
      await expectMarker(page, { role: 'library', depth: 1, base: 1 });
      await page.goBack();
      await expect(page.getByTestId('chapter-title')).toHaveText(PROLOGUE);
      await expectSceneUrl(page, { chapter: prologueId, location: null });
      await expectMarker(page, { role: 'library', depth: 0, base: 0 });
      await page.goForward();
      await expect(page.getByTestId('chapter-title')).toHaveText(AFTERWORD);
      await expectSceneUrl(page, { chapter: afterwordId, location: null });
      await expectMarker(page, { role: 'library', depth: 1, base: 1 });
      await page.goBack();
      await expect(page.getByTestId('chapter-title')).toHaveText(PROLOGUE);
      await expectSceneUrl(page, { chapter: prologueId, location: null });

      // Скролл библиотеки: уходим в просмотр «Vault» с прокрученной карточки.
      const vaultCard = locationCard(page, VAULT);
      const libraryScroll = await scrollMainToElement(page, vaultCard);
      expect(libraryScroll, 'библиотека прокручена к Vault').toBeGreaterThan(
        100,
      );
      await vaultCard.getByTestId('location-preview').click();
      await expect(viewer).toBeVisible();
      await expect(viewer.getByTestId('location-viewer-title')).toHaveText(
        VAULT,
      );
      await expectSceneUrl(page, {
        chapter: prologueId,
        location: vaultId,
        locationView: '1',
        sceneView: null,
      });
      await expectMarker(page, { role: 'locationView', depth: 1, base: 0 });
      // Оверлей не сбрасывает скролл страницы под собой.
      await expectMainScrollTop(page, libraryScroll);
      await page.goBack();
      await expect(viewer).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      await expectMainScrollTop(page, libraryScroll);

      // Обзор с прокрученной библиотеки: новый переход — с верха, Back
      // возвращает сохранённый скролл библиотеки.
      await vaultCard.getByTestId('location-open-button').click();
      await expectOverview(page, {
        chapter: prologueId,
        location: vaultId,
        name: VAULT,
        depth: 1,
      });
      await expectMainScrollTop(page, 0);
      await page.goBack();
      await expect(overview).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      await expectMainScrollTop(page, libraryScroll);

      // Длинный обзор «Flooded crypt»: скролл обзора переживает Back/Forward.
      await scrollMainTo(page, 0);
      await locationCard(page, CRYPT)
        .getByTestId('location-open-button')
        .click();
      await expectOverview(page, {
        chapter: prologueId,
        location: cryptId,
        name: CRYPT,
        depth: 1,
      });
      await expectMapPreviewsReady(page, 6);
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'обзор локации: axe serious/critical',
      ).toEqual([]);
      const overviewMax = await mainScrollMax(page);
      expect(overviewMax, 'обзор прокручивается').toBeGreaterThan(150);
      const overviewScroll = Math.min(300, overviewMax - 30);
      await scrollMainTo(page, overviewScroll);
      await expectNextStatePreserved(page);
      await page.goBack();
      await expect(overview).toHaveCount(0);
      await expect(library).toBeVisible();
      await expectMainScrollTop(page, 0);
      await page.goForward();
      await expect(overview).toBeVisible();
      await expectSceneUrl(page, { location: cryptId });
      await expectMainScrollTop(page, overviewScroll);
      await page.goBack();
      await expect(overview).toHaveCount(0);
      await expectMainScrollTop(page, 0);
      // Новый переход в тот же обзор — снова с верха, а не позиция из Forward.
      await locationCard(page, CRYPT)
        .getByTestId('location-open-button')
        .click();
      await expect(overview).toBeVisible();
      await expectMainScrollTop(page, 0);
      await page.goBack();
      await expect(overview).toHaveCount(0);
      await expectMainScrollTop(page, 0);

      // Просмотр локации → просмотр сцены поверх: Back/Forward ходят по слоям.
      await scrollMainTo(page, 0);
      await locationCard(page, CRYPT).getByTestId('location-preview').click();
      await expect(viewer).toBeVisible();
      await expectSceneUrl(page, {
        chapter: prologueId,
        location: cryptId,
        locationView: '1',
        sceneView: null,
      });
      await expectMarker(page, { role: 'locationView', depth: 1, base: 0 });
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'просмотр локации: axe serious/critical',
      ).toEqual([]);
      await openHallFromComposite(page, viewer);
      await expect(sceneViewer).toBeVisible();
      await expect(viewer).toBeVisible();
      await expectSceneUrl(page, {
        chapter: prologueId,
        location: cryptId,
        locationView: '1',
        sceneView: hallId,
      });
      await expectMarker(page, { role: 'sceneView', depth: 2, base: 0 });

      await page.goBack();
      await expect(sceneViewer).toHaveCount(0);
      await expect(viewer).toBeVisible();
      await expectSceneUrl(page, { locationView: '1', sceneView: null });
      await expectMarker(page, { role: 'locationView', depth: 1, base: 0 });
      await page.goForward();
      await expect(sceneViewer).toBeVisible();
      await expectSceneUrl(page, { sceneView: hallId });
      await expectMarker(page, { role: 'sceneView', depth: 2, base: 0 });

      // Крестики закрывают верхний слой через back: Forward снова открывает его.
      await closeSceneViewerToLocation(page, { depth: 1, base: 0 });
      await viewer.getByTestId('location-viewer-close').click();
      await expect(viewer).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      await page.goForward();
      await expect(viewer).toBeVisible();
      await expectSceneUrl(page, { location: cryptId, locationView: '1' });
      await page.goForward();
      await expect(sceneViewer).toBeVisible();
      await expectSceneUrl(page, { sceneView: hallId });
      await closeSceneViewerToLocation(page, { depth: 1, base: 0 });
      await viewer.getByTestId('location-viewer-close').click();
      await expect(viewer).toHaveCount(0);
      await expect(library).toBeVisible();

      // «Открыть обзор» из просмотра заменяет слой без новой записи: Back
      // из обзора ведёт в библиотеку, а не обратно в просмотр.
      await locationCard(page, CRYPT).getByTestId('location-preview').click();
      await expect(viewer).toBeVisible();
      await viewer.getByTestId('location-viewer-overview').click();
      await expect(viewer).toHaveCount(0);
      await expectOverview(page, {
        chapter: prologueId,
        location: cryptId,
        name: CRYPT,
        depth: 1,
      });
      await page.goBack();
      await expect(overview).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);

      // Просмотр сцены из галереи (без локации): в адресе только глава и сцена.
      const bridgeCard = sceneCard(page, BRIDGE);
      const galleryScroll = await scrollMainToElement(page, bridgeCard);
      expect(galleryScroll, 'галерея прокручена к «Bridge»').toBeGreaterThan(
        100,
      );
      await bridgeCard.getByTestId('scene-gallery-open').click();
      await expect(sceneViewer).toBeVisible();
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'просмотр сцены: axe serious/critical',
      ).toEqual([]);
      await expectSceneUrl(page, {
        chapter: prologueId,
        location: null,
        locationView: null,
        sceneView: bridgeId,
      });
      await expectMarker(page, { role: 'sceneView', depth: 1, base: 0 });
      await page.goBack();
      await expect(sceneViewer).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      await expectMainScrollTop(page, galleryScroll);

      expect(errors.pageErrors, 'pageerror').toEqual([]);
      expect(errors.consoleErrors, 'console.error').toEqual([]);
      expect(errors.apiErrors, 'API ≥ 400').toEqual([]);
    },
  );

  test(
    'desktop: deep link, F5, `scene=` редактора и нормализация адреса',
    { tag: '@desktop' },
    async ({ page, context }) => {
      const scratch = await seedHistoryParty(page, context);
      const errors = trackRuntimeErrors(page);
      const { partyId, chapterIds, locationIds, sceneIds } = scratch;
      const [prologueId] = chapterIds;
      const cryptId = locationIds[0];
      const hallId = sceneIds[HALL];
      const bridgeId = sceneIds[BRIDGE];
      const library = page.getByTestId('scenes-library');
      const overview = page.getByTestId('location-overview');
      const viewer = page.getByTestId('location-viewer');
      const sceneViewer = page.getByTestId('scene-viewer');

      // Битый deep link нормализуется replace'ом: одна запись на вход, без
      // лишних шагов; невалидные id сняты, чужие параметры и hash целы.
      const normalizedEntry = await openDeepLink(
        page,
        `/tables/${partyId}?tab=scenes&legacy=1&chapter=bad&location=bad&locationView=1&sceneView=sc_bad&foo=bar#map`,
      );
      await expect(page.getByTestId('chapter-title')).toHaveText(PROLOGUE);
      await expectLibraryUrl(page, prologueId);
      await expectNextStatePreserved(page);
      expect(await historyLength(page)).toBe(normalizedEntry);

      // Deep link в просмотр локации: глава добавляется по локации, закрытие
      // крестиком переписывает запись (replace), а не добавляет шаг.
      const viewerEntry = await openDeepLink(
        page,
        `/tables/${partyId}?tab=scenes&legacy=1&location=${cryptId}&locationView=1&foo=bar#map`,
      );
      await expect(viewer).toBeVisible();
      await expect(viewer.getByTestId('location-viewer-title')).toHaveText(
        CRYPT,
      );
      await expectSceneUrl(page, {
        chapter: prologueId,
        location: cryptId,
        locationView: '1',
        sceneView: null,
      });
      await expectMarker(page, { role: 'locationView', depth: 0, base: null });
      await expectNextStatePreserved(page);
      await viewer.getByTestId('location-viewer-close').click();
      await expect(viewer).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      expect(await historyLength(page), 'закрытие deep link без шага').toBe(
        viewerEntry,
      );

      // Deep link в обзор: F5 сохраняет обзор, «Назад» переписывает в библиотеку.
      const overviewEntry = await openDeepLink(
        page,
        `/tables/${partyId}?tab=scenes&legacy=1&location=${cryptId}&foo=bar#map`,
      );
      await expectOverview(page, {
        chapter: prologueId,
        location: cryptId,
        name: CRYPT,
        depth: 0,
      });
      await reloadApp(page);
      await expectOverview(page, {
        chapter: prologueId,
        location: cryptId,
        name: CRYPT,
        depth: 0,
      });
      await page.getByTestId('location-back').click();
      await expect(overview).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      await expect(
        locationCard(page, CRYPT).getByTestId('location-open-button'),
      ).toBeFocused();
      expect(await historyLength(page), 'закрытие deep link без шага').toBe(
        overviewEntry,
      );

      // Deep link в просмотр сцены без локации: достаточно главы и sceneView.
      const sceneEntry = await openDeepLink(
        page,
        `/tables/${partyId}?tab=scenes&legacy=1&sceneView=${bridgeId}&foo=bar#map`,
      );
      await expect(sceneViewer).toBeVisible();
      await expectSceneUrl(page, {
        chapter: prologueId,
        location: null,
        locationView: null,
        sceneView: bridgeId,
      });
      await expectMarker(page, { role: 'sceneView', depth: 0, base: null });
      await sceneViewer.getByTestId('scene-viewer-close').click();
      await expect(sceneViewer).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      expect(await historyLength(page), 'закрытие deep link без шага').toBe(
        sceneEntry,
      );

      // Deep link со слоями: сцена поверх просмотра локации. Крестик сцены
      // снимает только верхний слой, крестик локации — остаток.
      const layeredEntry = await openDeepLink(
        page,
        `/tables/${partyId}?tab=scenes&legacy=1&location=${cryptId}&locationView=1&sceneView=${hallId}&foo=bar#map`,
      );
      await expect(viewer).toBeVisible();
      await expect(sceneViewer).toBeVisible();
      await expectSceneUrl(page, {
        chapter: prologueId,
        location: cryptId,
        locationView: '1',
        sceneView: hallId,
      });
      await expectMarker(page, { role: 'sceneView', depth: 0, base: null });
      await closeSceneViewerToLocation(page, { depth: 0, base: null });
      await viewer.getByTestId('location-viewer-close').click();
      await expect(viewer).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      expect(await historyLength(page), 'закрытие deep link без шага').toBe(
        layeredEntry,
      );

      // F5 на просмотре, открытом из библиотеки: глубина из history.state
      // сохраняется, поэтому крестик возвращает в библиотеку через back.
      await openHistoryTab(page, partyId);
      await expectLibraryUrl(page, prologueId);
      const beforePush = await historyLength(page);
      await locationCard(page, CRYPT).getByTestId('location-preview').click();
      await expect(viewer).toBeVisible();
      await expectMarker(page, { role: 'locationView', depth: 1, base: 0 });
      expect(await historyLength(page)).toBe(beforePush + 1);
      await reloadApp(page);
      await expect(viewer).toBeVisible();
      await expectSceneUrl(page, {
        chapter: prologueId,
        location: cryptId,
        locationView: '1',
        sceneView: null,
      });
      await expectMarker(page, { role: 'locationView', depth: 1, base: 0 });
      await viewer.getByTestId('location-viewer-close').click();
      await expect(viewer).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      expect(await historyLength(page), 'F5 не ломает возврат').toBe(
        beforePush + 1,
      );

      // F5 на сцене поверх просмотра локации восстанавливает оба слоя.
      await scrollMainTo(page, 0);
      await locationCard(page, CRYPT).getByTestId('location-preview').click();
      await expect(viewer).toBeVisible();
      await openHallFromComposite(page, viewer);
      await expect(sceneViewer).toBeVisible();
      await expectSceneUrl(page, { locationView: '1', sceneView: hallId });
      await expectMarker(page, { role: 'sceneView', depth: 2, base: 0 });
      await reloadApp(page);
      await expect(viewer).toBeVisible();
      await expect(sceneViewer).toBeVisible();
      await expectSceneUrl(page, {
        chapter: prologueId,
        location: cryptId,
        locationView: '1',
        sceneView: hallId,
      });
      await expectMarker(page, { role: 'sceneView', depth: 2, base: 0 });
      await closeSceneViewerToLocation(page, { depth: 1, base: 0 });
      await viewer.getByTestId('location-viewer-close').click();
      await expect(viewer).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);

      // `?scene=` — одноразовый deep link редактора: открывает сцену, чистит
      // параметр replace'ом и не добавляет записей; «Готово» возвращает в
      // библиотеку без шага истории.
      const editorEntry = await openDeepLink(
        page,
        `/tables/${partyId}?tab=scenes&legacy=1&scene=${hallId}&foo=bar#map`,
      );
      const overlay = page.getByTestId('scene-editor-overlay');
      await expect(overlay).toBeVisible();
      await expect(overlay).toContainText(HALL);
      await expectParam(page, 'scene', null);
      await expectSceneUrl(page, {
        chapter: prologueId,
        location: null,
        locationView: null,
        sceneView: null,
      });
      await expectMarker(page, { role: 'library', depth: 0, base: 0 });
      expect(
        await historyLength(page),
        'deep link редактора — одна запись',
      ).toBe(editorEntry);
      await page.getByTestId('scene-editor-done').click();
      await expect(overlay).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      expect(await historyLength(page), 'редактор не добавил запись').toBe(
        editorEntry,
      );
      await expectNextStatePreserved(page);

      // Редактор из галереи: адрес и история не меняются ни при открытии, ни
      // при закрытии; скролл под ним не теряется.
      const bridgeCard = sceneCard(page, BRIDGE);
      const bridgeScroll = await scrollMainToElement(page, bridgeCard);
      expect(bridgeScroll, 'галерея прокручена к «Bridge»').toBeGreaterThan(
        100,
      );
      const urlBeforeEditor = page.url();
      await bridgeCard.getByTestId('scene-gallery-edit').click();
      await expect(overlay).toBeVisible();
      await expect(overlay).toContainText(BRIDGE);
      expect(page.url(), 'адрес при открытии редактора').toBe(urlBeforeEditor);
      expect(await historyLength(page)).toBe(editorEntry);
      await page.getByTestId('scene-editor-done').click();
      await expect(overlay).toHaveCount(0);
      await expect(library).toBeVisible();
      expect(page.url(), 'адрес после закрытия редактора').toBe(
        urlBeforeEditor,
      );
      expect(await historyLength(page)).toBe(editorEntry);
      await expectMarker(page, { role: 'library', depth: 0, base: 0 });
      await expectMainScrollTop(page, bridgeScroll);

      expect(errors.pageErrors, 'pageerror').toEqual([]);
      expect(errors.consoleErrors, 'console.error').toEqual([]);
      expect(errors.apiErrors, 'API ≥ 400').toEqual([]);
    },
  );

  test(
    'phone: Back/Forward и скролл библиотеки в read-only',
    { tag: '@mobile' },
    async ({ page, context }) => {
      const scratch = await seedHistoryParty(page, context);
      const errors = trackRuntimeErrors(page);
      const { partyId, chapterIds, locationIds } = scratch;
      const [prologueId] = chapterIds;
      const vaultId = locationIds[6];
      const viewer = page.getByTestId('location-viewer');

      await openHistoryTab(page, partyId);
      await expectLibraryUrl(page, prologueId);
      const vaultCard = locationCard(page, VAULT);
      const libraryScroll = await scrollMainToElement(page, vaultCard);
      expect(libraryScroll, 'библиотека прокручена к Vault').toBeGreaterThan(
        100,
      );
      await vaultCard.getByTestId('location-preview').click();
      await expect(viewer).toBeVisible();
      await expectSceneUrl(page, {
        location: vaultId,
        locationView: '1',
        sceneView: null,
      });
      await expectMarker(page, { role: 'locationView', depth: 1, base: 0 });
      await page.goBack();
      await expect(viewer).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      await expectMainScrollTop(page, libraryScroll);

      await vaultCard.getByTestId('location-open-button').click();
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expectMainScrollTop(page, 0);
      await page.goBack();
      await expect(page.getByTestId('location-overview')).toHaveCount(0);
      await expectLibraryUrl(page, prologueId);
      await expectMainScrollTop(page, libraryScroll);
      await expectNoHorizontalOverflow(page);

      expect(errors.pageErrors, 'pageerror').toEqual([]);
      expect(errors.consoleErrors, 'console.error').toEqual([]);
      expect(errors.apiErrors, 'API ≥ 400').toEqual([]);
    },
  );
});
