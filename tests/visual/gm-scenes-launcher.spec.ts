import { expect, test } from '@playwright/test';

import { runSceneList } from './gm-run-helpers';
import { getDisplayParty, openApp, prepare } from './helpers';

test.describe('вкладка «Сцены» ГМ', () => {
  test(
    'desktop: лаунчер показывает превью, статус и переходы без редактора',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянного стола (нужен data-dir)');
      await prepare(context, { account: 'display', language: 'en' });
      await openApp(page, `/tables/${display!.id}?tab=scenes`);
      await expect(page.getByTestId('gm-scenes-launcher')).toBeVisible();
      await expect(page.getByTestId('scenes-gallery').first()).toBeVisible();
      await expect(
        page.getByTestId('scene-gallery-open').first(),
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'Open workspace' }),
      ).toHaveAttribute('href', `/tables/${display!.id}/gm`);
      await expect(page.getByTestId('scene-gallery-edit')).toHaveCount(0);
      await expect(page.getByTestId('scene-gallery-activate')).toHaveCount(0);
      await expect(page.getByTestId('scene-gallery-menu')).toHaveCount(0);
      await expect(page.getByTestId('scene-create-tile')).toHaveCount(0);
      await expect(page.getByTestId('location-edit')).toHaveCount(0);
      await expect(page.getByTestId('location-menu')).toHaveCount(0);

      await page.getByTestId('scene-gallery-open').first().click();
      await expect(page.getByTestId('scene-viewer-frame')).toBeVisible();
      await page.getByTestId('scene-viewer-close').click();
      await expect(page.getByTestId('scene-viewer-frame')).toHaveCount(0);

      await page.getByTestId('location-preview').first().click();
      await expect(page.getByTestId('location-viewer-frame')).toBeVisible();
      await page.getByTestId('location-viewer-close').click();
      await expect(page.getByTestId('location-viewer-frame')).toHaveCount(0);
    },
  );

  test(
    'desktop: старые scene/sceneView/locationView ведут в мастерскую',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянного стола (нужен data-dir)');
      await prepare(context, { account: 'display', language: 'en' });
      const scenes = await runSceneList(page, display!.id);
      const scene = scenes.scenes[0];
      const withLocation = scenes.scenes.find((item) => item.locationId);
      test.skip(
        !scene || !withLocation?.locationId,
        'в столе нет сцен/локации',
      );

      await openApp(
        page,
        `/tables/${display!.id}?tab=scenes&scene=${scene!.id}`,
      );
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(`/tables/${display!.id}/gm`);
      await expect
        .poll(() => new URL(page.url()).searchParams.get('mode'))
        .toBe('edit');
      await expect
        .poll(() => new URL(page.url()).searchParams.get('scene'))
        .toBe(scene!.id);

      await openApp(
        page,
        `/tables/${display!.id}?tab=scenes&sceneView=${scene!.id}`,
      );
      await expect(page.getByTestId('scene-viewer-frame')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('sceneView'))
        .toBe(scene!.id);

      await openApp(
        page,
        `/tables/${display!.id}?tab=scenes&location=${withLocation!.locationId}&locationView=1`,
      );
      await expect(page.getByTestId('location-viewer-frame')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('locationView'))
        .toBe(withLocation!.locationId);
    },
  );
});
