import { expect, test } from '@playwright/test';

import { fetchRunScene } from './gm-run-helpers';
import { workspaceHall } from './gm-workspace-helpers';
import {
  expectNoHorizontalOverflow,
  getRunParty,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';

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
    'desktop: обзор локации встроен без своей двери и заголовка',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId, hall } = await workspaceHall(page, context);
      test.skip(!hall.locationId, 'у сцены зала нет локации');
      await openApp(
        page,
        `/tables/${partyId}/gm?mode=edit&location=${hall.locationId}`,
      );
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expect(page.getByTestId('location-back')).not.toBeVisible();
      await expect(page.getByTestId('location-title')).not.toBeVisible();
      await expect(page.getByTestId('location-done')).not.toBeVisible();
    },
  );

  test(
    'desktop: смена режима ждёт сохранения; 409 оставляет редактирование',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId, hall } = await workspaceHall(page, context);
      const hallUrl = `/api/parties/${partyId}/scenes/${hall.id}`;

      // Барьер: PATCH удерживается, переключатель не уходит в ведение до ответа.
      const before = await fetchRunScene(page, partyId, hall!.id);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let patchStarted = false;
      await page.route(`**${hallUrl}`, async (route) => {
        if (route.request().method() !== 'PATCH') {
          await route.continue();
          return;
        }
        patchStarted = true;
        await gate;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            scene: {
              ...before,
              name: `${before.name} draft`,
              rev: before.rev + 1,
            },
          }),
        });
      });
      await openApp(page, `/tables/${partyId}/gm?mode=edit&scene=${hall!.id}`);
      await page.locator('#scene-panel-tab-scene').click();
      await page.locator('#scene-name').fill(`${before.name} draft`);
      await page.getByTestId('gm-workspace-mode-run').click();
      await expect.poll(() => patchStarted).toBe(true);
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('mode'))
        .toBe('edit');
      release();
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('mode'))
        .toBeNull();
      await page.unroute(`**${hallUrl}`);

      // 409: конфликт открывает диалог, режим остаётся редактированием.
      await page.route(`**${hallUrl}`, async (route) => {
        if (route.request().method() !== 'PATCH') {
          await route.continue();
          return;
        }
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ reason: 'rev_mismatch' }),
        });
      });
      await openApp(page, `/tables/${partyId}/gm?mode=edit&scene=${hall!.id}`);
      await page.locator('#scene-panel-tab-scene').click();
      await page.locator('#scene-name').fill(`${before.name} conflict`);
      await page.getByTestId('gm-workspace-mode-run').click();
      await expect(
        page.getByText(
          'The scene changed in another window. Reload it to continue.',
        ),
      ).toBeVisible();
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('mode'))
        .toBe('edit');
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page.unroute(`**${hallUrl}`);
    },
  );

  test(
    'desktop: «Готово» ведёт в обзор локации или снимает выбор сцены',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId, scenes, hall } = await workspaceHall(page, context);
      const loose = scenes.scenes.find((s) => !s.locationId);
      test.skip(!loose, 'в фикстуре нет одиночной сцены');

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
    'desktop: read-only просмотр сцены и локации из дерева',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId, hall } = await workspaceHall(page, context);
      await openApp(page, `/tables/${partyId}/gm?mode=edit&scene=${hall.id}`);
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();

      await page
        .locator(
          `[data-testid="gm-run-scene-view"][data-scene-id="${hall!.id}"]`,
        )
        .click();
      await expect(page.getByTestId('scene-viewer-frame')).toBeVisible();
      await page.getByTestId('scene-viewer-close').click();
      await expect(page.getByTestId('scene-viewer-frame')).toHaveCount(0);

      await page.getByTestId('gm-run-scene-group-view').first().click();
      await expect(page.getByTestId('location-viewer-frame')).toBeVisible();
      await page.getByTestId('location-viewer-close').click();
      await expect(page.getByTestId('location-viewer-frame')).toHaveCount(0);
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
      await expect(page.getByTestId('location-back')).not.toBeVisible();
      await expect(page.getByTestId('location-title')).not.toBeVisible();
      await expect(page.getByTestId('location-done')).not.toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('location'))
        .not.toBeNull();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('chapter'))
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
      await expect
        .poll(() => new URL(page.url()).searchParams.get('chapter'))
        .not.toBeNull();
    },
  );
});

test.describe('мастерская: desktop-раскладка', () => {
  test(
    'desktop: дерево, канвас и инспектор на 1300 и 1920',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId, hall } = await workspaceHall(page, context);
      for (const width of [1300, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await openApp(page, `/tables/${partyId}/gm?mode=edit&scene=${hall.id}`);
        await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
        await expect(
          page.locator('[data-testid="gm-run-scenes"][data-variant="sidebar"]'),
        ).toBeVisible();
        await expect(
          page.locator('[data-testid="gm-run-scenes"][data-variant="strip"]'),
        ).toHaveCount(0);
        await expect(page.getByTestId('scene-canvas')).toBeVisible();
        await expect(page.getByTestId('scene-properties-panel')).toBeVisible();
        await expectNoHorizontalOverflow(page);
        const canvas = await page.getByTestId('scene-canvas').boundingBox();
        expect(canvas, 'канвас имеет геометрию').not.toBeNull();
        expect(canvas!.width).toBeGreaterThan(300);
      }
    },
  );
});

test.describe('мастерская: клавиатура дерева', () => {
  test(
    'desktop: стрелки, Home/End и Shift+F10 по дереву сцен',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId, hall } = await workspaceHall(page, context);
      await openApp(page, `/tables/${partyId}/gm?mode=edit&scene=${hall.id}`);
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      const tree = page.locator(
        '[data-testid="gm-run-scenes"][data-variant="sidebar"]',
      );
      const items = tree.locator(
        '[data-testid="gm-run-scene-chapter-toggle"]:visible, [data-testid="gm-run-scene-group-toggle"]:visible, [data-testid="gm-run-scene-item"]:visible',
      );
      await expect(items.first()).toBeVisible();
      await items.first().focus();
      await page.keyboard.press('ArrowDown');
      await expect(items.nth(1)).toBeFocused();
      await page.keyboard.press('End');
      await expect(items.last()).toBeFocused();
      await page.keyboard.press('Home');
      await expect(items.first()).toBeFocused();
      await page.keyboard.press('Shift+F10');
      await expect(page.getByTestId('gm-workspace-tree-menu')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('gm-workspace-tree-menu')).toHaveCount(0);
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

  test(
    'phone: прямой mode=edit остаётся ведением и объясняет ограничение',
    { tag: ['@fast', '@mobile'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      await prepare(context, { account: 'run', language: 'en' });
      await openApp(page, `/tables/${run!.id}/gm?mode=edit`);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('gm-workspace-edit')).toHaveCount(0);
      await expect(
        page
          .getByText(
            'Editing scenes and locations is available on desktop and tablet. On a phone you can only view them.',
          )
          .first(),
      ).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('mode'))
        .toBeNull();
    },
  );
});
