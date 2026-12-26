import { expect, test } from '@playwright/test';

import { openScratchScenesTab, seedScratchParty } from './editor-helpers';
import { expectNoRawI18nKeys, openApp, screenshotPage } from './helpers';
import { expectDisplayLive } from './layout-helpers';

/**
 * Эфир сцены как тумблер: в редакторе (вкладка «Сцена») и в библиотеке
 * отдельной кнопки «Показать в эфире» нет — бейдж «В эфире/Не в эфире» и
 * кружок на карточке работают в обе стороны: включают сцену и снимают её.
 * Пустой эфир (активная сцена снята) показывает на ТВ заглушку с сообщением.
 */
test.describe('эфир сцены: тумблер и заглушка ТВ', () => {
  test(
    'desktop: бейдж в редакторе и кружок в библиотеке включают/снимают сцену, ТВ показывает заглушку',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, {
        name: 'Air toggle scratch',
        chapters: ['Chapter One'],
        standalone: [
          { name: 'Air alpha', chapter: 0, grid: { cols: 24, rows: 16 } },
          { name: 'Air beta', chapter: 0, grid: { cols: 24, rows: 16 } },
        ],
      });
      const { partyId } = scratch;
      // Эфир пуст до начала: так проверяем и стартовую заглушку ТВ.
      const cleared = await page.request.put(
        `/api/parties/${partyId}/active-scene`,
        { data: { sceneId: null } },
      );
      expect(cleared.status(), 'очистка активной сцены').toBe(200);
      const issued = await page.request.post(
        `/api/parties/${partyId}/display`,
        { data: {} },
      );
      expect(issued.status(), 'выпуск display-ссылки').toBe(200);
      const { token } = (await issued.json()) as { token: string };

      // ТВ с пустым эфиром — заглушка с сообщением, а не пустой кадр.
      const tv = await context.newPage();
      await tv.setViewportSize({ width: 1920, height: 1080 });
      await openApp(tv, `/display/${token}`);
      await expectDisplayLive(tv);
      const empty = tv.getByTestId('display-empty');
      await expect(empty).toBeVisible();
      await expect(empty).toContainText('No scene on air');
      await expect(empty).toContainText(
        'The GM is preparing the next scene — it will appear here automatically.',
      );
      await expect(tv.getByTestId('display-scene-title')).toHaveText(
        'No scene on air',
      );
      await expectNoRawI18nKeys(tv, 'заглушка ТВ (en)');
      await screenshotPage(tv, 'display-empty-desktop-en.png');

      // Редактор: вкладка «Сцена» — бейдж-тумблер вместо отдельной кнопки.
      await openScratchScenesTab(page, partyId);
      await page
        .getByTestId('scene-gallery-card')
        .filter({ hasText: 'Air alpha' })
        .getByTestId('scene-gallery-edit')
        .click();
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
      await page.locator('#scene-panel-tab-scene').click();
      const badge = page.getByTestId('scene-panel-on-air');
      await expect(badge).toHaveText('Not live');
      await expect(badge).toHaveAttribute('aria-pressed', 'false');
      await expect(badge).toHaveAttribute('data-state', 'off-air');
      await expect(badge).toHaveAccessibleName('Show scene “Air alpha” live');
      await expect(
        page.getByRole('button', { name: 'Show live', exact: true }),
      ).toHaveCount(0);

      // Клик по «Не в эфире» включает сцену: ТВ показывает её.
      await badge.click();
      await expect(badge).toHaveText('Live');
      await expect(badge).toHaveAttribute('aria-pressed', 'true');
      await expect(badge).toHaveAttribute('data-state', 'live');
      await expect(badge).toHaveAccessibleName(
        'Take scene “Air alpha” off air',
      );
      await expect
        .poll(
          async () =>
            (
              (await (
                await page.request.get(`/api/parties/${partyId}/scenes`)
              ).json()) as { activeSceneId: string | null }
            ).activeSceneId,
          { message: 'бейдж не сделал сцену активной' },
        )
        .toBe(scratch.sceneIds['Air alpha']);
      await expect(tv.getByTestId('display-screen')).toContainText(
        'Air alpha',
        { timeout: 15_000 },
      );
      await expect(tv.getByTestId('display-empty')).toHaveCount(0);

      // Клик по «В эфире» снимает сцену: ТВ снова показывает заглушку.
      await badge.click();
      await expect(badge).toHaveText('Not live');
      await expect(badge).toHaveAttribute('aria-pressed', 'false');
      await screenshotPage(page, 'scene-air-editor-desktop-en.png', {
        maskAvatar: false,
      });
      await expect
        .poll(
          async () =>
            (
              (await (
                await page.request.get(`/api/parties/${partyId}/scenes`)
              ).json()) as { activeSceneId: string | null }
            ).activeSceneId,
          { message: 'бейдж не снял сцену с эфира' },
        )
        .toBeNull();
      await expect(tv.getByTestId('display-empty')).toBeVisible({
        timeout: 15_000,
      });
      await expect(tv.getByTestId('display-scene-title')).toHaveText(
        'No scene on air',
      );

      // Библиотека: кружок активации на карточке — тот же тумблер в обе стороны.
      await page.getByTestId('scene-editor-done').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
      const alphaCard = page
        .getByTestId('scene-gallery-card')
        .filter({ hasText: 'Air alpha' });
      const activate = alphaCard.getByTestId('scene-gallery-activate');
      await expect(page.getByTestId('library-on-tv')).toHaveText('Not live');
      await expect(activate).toHaveAttribute('aria-pressed', 'false');
      await expect(activate).toHaveAccessibleName(
        'Show scene “Air alpha” live',
      );
      await activate.click();
      await expect(activate).toHaveAttribute('aria-pressed', 'true');
      await expect(activate).toHaveAccessibleName(
        'Take scene “Air alpha” off air',
      );
      await expect(page.getByTestId('library-on-tv')).toHaveText(
        'Live: Air alpha',
      );
      await expect(tv.getByTestId('display-screen')).toContainText(
        'Air alpha',
        { timeout: 15_000 },
      );

      await activate.click();
      await expect(activate).toHaveAttribute('aria-pressed', 'false');
      await expect(page.getByTestId('library-on-tv')).toHaveText('Not live');
      await expect(tv.getByTestId('display-empty')).toBeVisible({
        timeout: 15_000,
      });
      await expectNoRawI18nKeys(page, 'библиотека после снятия с эфира (en)');
      await tv.close();
    },
  );
});
