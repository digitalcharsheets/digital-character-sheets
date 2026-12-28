import { expect, test, type Page } from '@playwright/test';

import {
  openLocationOverview,
  openScratchScenesTab,
  seedScratchParty,
} from './editor-helpers';
import { openApp } from './helpers';

/**
 * Навигация вкладки «Сцены» в адресе: выбранная глава, обзор локации и
 * полноэкранный просмотр переживают F5 и deep link. Сценарий на временном
 * столе, чтобы не зависеть от демо-стола и его параллельных читателей;
 * эталонов нет — проверяются состояние и параметры URL.
 */
const SEED = {
  name: 'Persist scratch',
  chapters: ['Prologue', 'Afterword'],
  locations: [
    {
      chapter: 1,
      name: 'Flooded crypt',
      scenes: [{ name: 'Hall', grid: { cols: 16, rows: 10 }, x: 0, y: 0 }],
    },
    { chapter: 0, name: 'Upper hall', scenes: [] },
  ],
  standalone: [{ name: 'Bridge', chapter: 1, grid: { cols: 16, rows: 10 } }],
};

const urlParam = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);

/** Дождаться загрузки списка после перезагрузки страницы. */
async function reloadScenes(page: Page): Promise<void> {
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('scene-editor')).toBeVisible();
}

test.describe('вкладка «Сцены»: навигация переживает F5', () => {
  test(
    'desktop: выбранная глава и обзор локации восстанавливаются из адреса',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, SEED);
      const [prologueId, afterwordId] = scratch.chapterIds;
      const floodedId = scratch.locationIds[0];
      await openScratchScenesTab(page, scratch.partyId);
      const library = page.getByTestId('scenes-library');
      await expect(library).toBeVisible();

      // Глава по умолчанию тоже попадает в адрес: после F5 состояние
      // восстанавливается из URL, а не из порядка глав.
      await expect(page.getByTestId('chapter-title')).toHaveText('Prologue');
      await expect.poll(() => urlParam(page, 'chapter')).toBe(prologueId);
      expect(urlParam(page, 'tab')).toBe('scenes');
      expect(urlParam(page, 'location')).toBeNull();

      // Смена главы сразу пишет `chapter` и не трогает `tab`.
      await page
        .getByTestId('chapter-select')
        .filter({ hasText: 'Afterword' })
        .click();
      await expect(page.getByTestId('chapter-title')).toHaveText('Afterword');
      await expect.poll(() => urlParam(page, 'chapter')).toBe(afterwordId);
      expect(urlParam(page, 'tab')).toBe('scenes');
      await expect(
        page.getByTestId('chapter-select').filter({ hasText: 'Afterword' }),
      ).toHaveAttribute('aria-current', 'true');
      await expect(
        page.getByTestId('location-card').filter({ hasText: 'Flooded crypt' }),
      ).toBeVisible();

      // F5 возвращает ту же главу и её содержимое.
      await reloadScenes(page);
      await expect(library).toBeVisible();
      await expect(page.getByTestId('chapter-title')).toHaveText('Afterword');
      await expect(
        page.getByTestId('chapter-select').filter({ hasText: 'Afterword' }),
      ).toHaveAttribute('aria-current', 'true');
      await expect(
        page.getByTestId('location-card').filter({ hasText: 'Flooded crypt' }),
      ).toBeVisible();
      await expect(
        page.getByTestId('location-card').filter({ hasText: 'Upper hall' }),
      ).toHaveCount(0);
      expect(urlParam(page, 'tab')).toBe('scenes');
      expect(urlParam(page, 'chapter')).toBe(afterwordId);

      // Обзор локации пишет `location` без `locationView` и сохраняет главу.
      await openLocationOverview(page, 'Flooded crypt');
      await expect(page.getByTestId('location-title')).toHaveText(
        'Flooded crypt',
      );
      await expect.poll(() => urlParam(page, 'location')).toBe(floodedId);
      expect(urlParam(page, 'locationView')).toBeNull();
      expect(urlParam(page, 'chapter')).toBe(afterwordId);

      // F5 возвращает обзор той же локации, а не библиотеку.
      await reloadScenes(page);
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expect(page.getByTestId('location-title')).toHaveText(
        'Flooded crypt',
      );
      await expect(page.getByTestId('scenes-library')).toHaveCount(0);
      expect(urlParam(page, 'tab')).toBe('scenes');
      expect(urlParam(page, 'chapter')).toBe(afterwordId);
      expect(urlParam(page, 'location')).toBe(floodedId);
      expect(urlParam(page, 'locationView')).toBeNull();

      // «Назад» из обзора: библиотека на той же главе, `location` уходит.
      await page.getByTestId('location-back').click();
      await expect(library).toBeVisible();
      await expect(page.getByTestId('chapter-title')).toHaveText('Afterword');
      await expect.poll(() => urlParam(page, 'location')).toBeNull();
      await expect(
        page.getByTestId('chapter-select').filter({ hasText: 'Afterword' }),
      ).toHaveAttribute('aria-current', 'true');
      expect(urlParam(page, 'chapter')).toBe(afterwordId);
      expect(urlParam(page, 'locationView')).toBeNull();

      // И после F5 библиотека остаётся на выбранной главе без локации.
      await reloadScenes(page);
      await expect(library).toBeVisible();
      await expect(page.getByTestId('chapter-title')).toHaveText('Afterword');
      expect(urlParam(page, 'location')).toBeNull();
      expect(urlParam(page, 'locationView')).toBeNull();
    },
  );

  test(
    'desktop: просмотр локации переживает F5 и закрывается в библиотеку',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, SEED);
      const [, afterwordId] = scratch.chapterIds;
      const floodedId = scratch.locationIds[0];

      // Deep link только с локацией и просмотром: глава под просмотром
      // выбирается по локации (Afterword), а не по первой главе.
      await openApp(
        page,
        `/tables/${scratch.partyId}?tab=scenes&legacy=1&location=${floodedId}&locationView=1`,
      );
      const viewer = page.getByTestId('location-viewer');
      const library = page.getByTestId('scenes-library');
      await expect(viewer).toBeVisible();
      await expect(viewer.getByTestId('location-viewer-title')).toHaveText(
        'Flooded crypt',
      );
      await expect.poll(() => urlParam(page, 'chapter')).toBe(afterwordId);
      expect(urlParam(page, 'tab')).toBe('scenes');
      expect(urlParam(page, 'location')).toBe(floodedId);
      expect(urlParam(page, 'locationView')).toBe('1');
      await expect(page.getByTestId('location-overview')).toHaveCount(0);

      // Esc закрывает просмотр: обзор не открывается, библиотека — на
      // Afterword, адрес очищает локацию и просмотр.
      await page.keyboard.press('Escape');
      await expect(viewer).toHaveCount(0);
      await expect(page.getByTestId('location-overview')).toHaveCount(0);
      await expect(library).toBeVisible();
      await expect(page.getByTestId('chapter-title')).toHaveText('Afterword');
      await expect.poll(() => urlParam(page, 'location')).toBeNull();
      await expect.poll(() => urlParam(page, 'locationView')).toBeNull();
      expect(urlParam(page, 'chapter')).toBe(afterwordId);

      // Просмотр из карточки локации: адрес получает location и locationView.
      const preview = page
        .getByTestId('location-card')
        .filter({ hasText: 'Flooded crypt' })
        .getByTestId('location-preview');
      await preview.click();
      await expect(viewer).toBeVisible();
      await expect(viewer.getByTestId('location-viewer-title')).toHaveText(
        'Flooded crypt',
      );
      await expect.poll(() => urlParam(page, 'location')).toBe(floodedId);
      await expect.poll(() => urlParam(page, 'locationView')).toBe('1');
      expect(urlParam(page, 'chapter')).toBe(afterwordId);

      // F5 возвращает просмотр, а не библиотеку и не обзор.
      await reloadScenes(page);
      await expect(viewer).toBeVisible();
      await expect(viewer.getByTestId('location-viewer-title')).toHaveText(
        'Flooded crypt',
      );
      await expect(page.getByTestId('location-overview')).toHaveCount(0);
      expect(urlParam(page, 'tab')).toBe('scenes');
      expect(urlParam(page, 'chapter')).toBe(afterwordId);
      expect(urlParam(page, 'location')).toBe(floodedId);
      expect(urlParam(page, 'locationView')).toBe('1');

      // Крестик закрывает просмотр, обзор не открывается; библиотека на месте.
      await viewer.getByTestId('location-viewer-close').click();
      await expect(viewer).toHaveCount(0);
      await expect(page.getByTestId('location-overview')).toHaveCount(0);
      await expect(library).toBeVisible();
      await expect(page.getByTestId('chapter-title')).toHaveText('Afterword');
      await expect.poll(() => urlParam(page, 'location')).toBeNull();
      await expect.poll(() => urlParam(page, 'locationView')).toBeNull();
      expect(urlParam(page, 'chapter')).toBe(afterwordId);

      // «Открыть обзор» из просмотра: обзор на месте, `locationView` уходит,
      // а `location` и глава остаются.
      await preview.click();
      await expect(viewer).toBeVisible();
      await viewer.getByTestId('location-viewer-overview').click();
      await expect(viewer).toHaveCount(0);
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expect(page.getByTestId('location-title')).toHaveText(
        'Flooded crypt',
      );
      await expect.poll(() => urlParam(page, 'location')).toBe(floodedId);
      await expect.poll(() => urlParam(page, 'locationView')).toBeNull();
      expect(urlParam(page, 'chapter')).toBe(afterwordId);

      // F5 в обзоре остаётся обзором, а не просмотром.
      await reloadScenes(page);
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expect(page.getByTestId('location-viewer')).toHaveCount(0);
      await expect(page.getByTestId('location-title')).toHaveText(
        'Flooded crypt',
      );
      expect(urlParam(page, 'location')).toBe(floodedId);
      expect(urlParam(page, 'locationView')).toBeNull();
    },
  );
});
