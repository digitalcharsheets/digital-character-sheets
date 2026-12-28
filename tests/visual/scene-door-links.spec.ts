import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectMapPreviewsReady,
  expectNoToasts,
  expectToast,
  openLocationOverview,
  reloadApp,
  trackRuntimeErrors,
} from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';
import { openLocationPanel } from './location-label-helpers';
import {
  expectDoorLinksOverview,
  expectSavedDoorLinks,
  expectSeedDoorLinksPlan,
  openDoorLinksOverview,
  readDoorLinksScene,
  seedDoorLinksParty,
} from './scene-door-links-helpers';

/**
 * Авто-связь соседних дверей (SCENE_WORKFLOW §5.3): в обзоре локации
 * «Door links» три сцены в ряд. West↔Middle — соседняя пара с дверями на
 * общей стороне, Middle→East уже связан ручным переходом, West↔East —
 * несоседние. «Связать двери» → подтверждение (пара + пропуск) → взаимные
 * порталы и стрелки; ручной не тронут, несоседняя пара не связана; повтор
 * даёт «нечего связывать», F5 сохраняет результат.
 */
test.describe('авто-связь соседних дверей', () => {
  test(
    'desktop: подтверждение, взаимные порталы, ручной не тронут, повтор и F5',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const errors = trackRuntimeErrors(page);
      const scratch = await seedDoorLinksParty(page, context);
      await openDoorLinksOverview(page, scratch);
      await expectNoToasts(page);
      await expect(page.getByTestId('location-title')).toHaveText('Door links');
      await expect(page.getByTestId('location-scene-row')).toHaveCount(3);
      // До авто-связи: только ручной переход Middle→East (во вкладке «Переходы»).
      await openLocationPanel(page, 'portals');
      await expect(page.getByTestId('location-portal-row')).toHaveCount(1);
      await expect(page.getByTestId('location-portal-link')).toHaveCount(1);
      await expect(page.getByTestId('location-portal-caption')).toHaveText(
        'Old passage',
      );
      await expect(page.getByTestId('location-link-doors')).toBeEnabled();
      await expectNoHorizontalOverflow(page);
      await expectNoRawI18nKeys(page, 'обзор до авто-связи');
      expect(
        await blockingViolations(page),
        'обзор до авто-связи: axe serious/critical',
      ).toEqual([]);

      // Подтверждение: одна пара в работу, соседняя пара с ручным — пропуск.
      await page.getByTestId('location-link-doors').click();
      await expectSeedDoorLinksPlan(page, scratch);
      const dialog = page.getByTestId('door-links-dialog');
      await expect(dialog.getByTestId('door-link-pair')).toContainText(
        'West room → Middle hall',
      );
      await expect(dialog.getByTestId('door-link-skip')).toContainText(
        'already has transitions',
      );
      await expect(page.getByTestId('door-link-confirm')).toHaveText(
        'Create transitions (1)',
      );
      expect(
        await blockingViolations(page),
        'диалог авто-связи: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(
        page,
        'locations-overview-door-links-dialog-desktop-en.png',
      );

      await page.getByTestId('door-link-confirm').click();
      await expect(dialog).toHaveCount(0);
      await expectToast(page, 'Transitions created: 1');

      // Сервер: взаимные порталы в точках дверей; ручной, East и несоседняя
      // пара West↔East не тронуты; дублей нет.
      const ids = await expectSavedDoorLinks(page, scratch);
      await expectDoorLinksOverview(page, scratch, ids);

      // Повторный запуск идемпотентен: обе соседние пары уже связаны.
      const before = await Promise.all(
        [scratch.westId, scratch.middleId, scratch.eastId].map((sceneId) =>
          readDoorLinksScene(page, scratch.partyId, sceneId),
        ),
      );
      await page.getByTestId('location-link-doors').click();
      await expectToast(page, 'Nothing to link');
      await expect(page.getByTestId('door-links-dialog')).toHaveCount(0);
      await expect(page.getByTestId('location-portal-row')).toHaveCount(3);
      await expect(page.getByTestId('location-portal-link')).toHaveCount(3);
      const after = await Promise.all(
        [scratch.westId, scratch.middleId, scratch.eastId].map((sceneId) =>
          readDoorLinksScene(page, scratch.partyId, sceneId),
        ),
      );
      after.forEach((record, index) => {
        expect(record.portals ?? [], 'повтор не меняет порталы').toEqual(
          before[index].portals ?? [],
        );
        expect(record.rev, 'повтор не шлёт PATCH').toBe(before[index].rev);
      });

      // F5: обзор и результат авто-связи сохраняются.
      await reloadApp(page);
      await expect(page.getByTestId('location-overview')).toBeVisible();
      expect(
        new URL(page.url()).searchParams.get('location'),
        'F5 вернул обзор той же локации',
      ).toBe(scratch.locationId);
      await expectMapPreviewsReady(page, 3);
      await expectDoorLinksOverview(page, scratch, ids);
      await expectNoToasts(page);
      await expectNoHorizontalOverflow(page);
      await expectNoRawI18nKeys(page, 'обзор после авто-связи');
      expect(
        await blockingViolations(page),
        'обзор после авто-связи: axe serious/critical',
      ).toEqual([]);

      expect(errors.pageErrors, 'ошибки страницы за сценарий').toEqual([]);
      expect(errors.consoleErrors, 'console.error за сценарий').toEqual([]);
      expect(errors.apiErrors, 'ответы API ≥ 400 за сценарий').toEqual([]);
    },
  );

  test(
    'mobile: в read-only обзоре кнопки авто-связи нет',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет демо-стола (нужен data-dir)');
      await prepare(context, { account: 'display', language: 'en' });
      await openApp(page, `/tables/${display!.id}?tab=scenes&legacy=1`);
      await openLocationOverview(page, 'Flooded crypt');
      await expectMapPreviewsReady(page, 3);
      await expect(page.getByTestId('location-link-doors')).toHaveCount(0);
      await expect(page.getByTestId('location-edit-layout')).toHaveCount(0);
      await openLocationPanel(page, 'portals');
      await expect(page.getByTestId('location-portal-add')).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'обзор (телефон): axe serious/critical',
      ).toEqual([]);
    },
  );
});
