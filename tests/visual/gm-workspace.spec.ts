import { expect, test } from '@playwright/test';

import { runSceneList } from './gm-run-helpers';
import { getRunParty, openApp, prepare, screenshotPage } from './helpers';

/**
 * ─── LANDMARK: GM WORKSPACE MODES ─────────────────────────────────────────
 * Один маршрут `/gm`, один сеанс: переключатель ведёт в редактирование и
 * обратно без перезагрузки, сцена и камера сохраняются, `mode` живёт в URL.
 * Телефонный экран остаётся ведением без переключателя.
 */
test.describe('мастерская: режимы', () => {
  test(
    'desktop: ведение ↔ редактирование без перезагрузки, F5 сохраняет режим',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const partyId = run!.id;
      await prepare(context, { account: 'run', language: 'en' });
      await openApp(page, `/tables/${partyId}/gm`);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-workspace-mode-run')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      const sceneName = await page.getByTestId('gm-run-scene-name').innerText();

      await page.evaluate(() => {
        (
          window as unknown as { __workspaceNoReload?: boolean }
        ).__workspaceNoReload = true;
      });
      await page.getByTestId('gm-workspace-mode-edit').click();
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      await expect(page.getByTestId('scene-properties-panel')).toBeVisible();
      await expect(page.getByTestId('gm-workspace-live-warning')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('mode'))
        .toBe('edit');
      await expect
        .poll(() => new URL(page.url()).searchParams.get('scene'))
        .not.toBeNull();
      expect(await page.getByTestId('gm-run-scene-name').innerText()).toBe(
        sceneName,
      );
      await screenshotPage(page, 'gm-workspace-edit-desktop-en.png', {
        maskAvatar: false,
      });
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { __workspaceNoReload?: boolean })
              .__workspaceNoReload,
        ),
      ).toBe(true);

      await page.reload();
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(sceneName);
      await expect
        .poll(() => new URL(page.url()).searchParams.get('mode'))
        .toBe('edit');

      await page.evaluate(() => {
        (
          window as unknown as { __workspaceNoReload2?: boolean }
        ).__workspaceNoReload2 = true;
      });
      await page.getByTestId('gm-workspace-mode-run').click();
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-workspace-live-warning')).toHaveCount(
        0,
      );
      await expect
        .poll(() => new URL(page.url()).searchParams.get('mode'))
        .toBeNull();
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { __workspaceNoReload2?: boolean })
              .__workspaceNoReload2,
        ),
      ).toBe(true);
    },
  );

  test(
    'desktop: «Готово» ведёт в обзор локации или снимает выбор сцены',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const partyId = run!.id;
      await prepare(context, { account: 'run', language: 'en' });
      const scenes = await runSceneList(page, partyId);
      const hall = scenes.scenes.find((s) => s.name === 'Hall of the drowned');
      const loose = scenes.scenes.find((s) => !s.locationId);
      test.skip(!hall || !loose, 'в фикстуре нет локационной/одиночной сцены');

      await openApp(page, `/tables/${partyId}/gm?mode=edit&scene=${hall!.id}`);
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      await expect(page.getByTestId('gm-workspace-live-warning')).toBeVisible();
      await page.getByTestId('gm-workspace-done').click();
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expect(page.getByTestId('gm-workspace-live-warning')).toHaveCount(
        0,
      );
      await expect
        .poll(() => new URL(page.url()).searchParams.get('location'))
        .not.toBeNull();

      await openApp(page, `/tables/${partyId}/gm?mode=edit&scene=${loose!.id}`);
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      await page.getByTestId('gm-workspace-done').click();
      await expect(page.getByTestId('gm-workspace-no-scene')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('scene'))
        .toBeNull();
    },
  );

  test(
    'desktop: локация в дереве открывает обзор, сцена возвращает редактор',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const partyId = run!.id;
      await prepare(context, { account: 'run', language: 'en' });
      await openApp(page, `/tables/${partyId}/gm?mode=edit`);
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Hall of the drowned',
      );
      await page
        .getByTestId('gm-run-scene-group-toggle')
        .filter({ hasText: 'Flooded crypt' })
        .first()
        .click();
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('location'))
        .not.toBeNull();
      await screenshotPage(page, 'gm-workspace-location-desktop-en.png', {
        maskAvatar: false,
      });
      await page.reload();
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await page
        .getByTestId('gm-run-scene-item')
        .filter({ hasText: 'Hall of the drowned' })
        .first()
        .click();
      await expect(page.getByTestId('location-overview')).toHaveCount(0);
      await expect(page.getByTestId('scene-properties-panel')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('location'))
        .toBeNull();
    },
  );
});

test.describe('мастерская: телефон', () => {
  test(
    'phone: нет переключателя редактирования',
    { tag: ['@fast', '@mobile'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      await prepare(context, { account: 'run', language: 'en' });
      await openApp(page, `/tables/${run!.id}/gm`);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-workspace-mode-edit')).toHaveCount(0);
      await expect(page.getByTestId('gm-workspace-mode-run')).toHaveCount(0);
    },
  );
});
