import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { openSceneEditorTab, openScenesTab } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';

/**
 * Редактор сцен (вкладка `?tab=scenes` стола мастера): список, канвас,
 * инспектор и блок дисплейной ссылки. Аккаунт `visual-display` свой, поэтому
 * снимок не зависит от воркерских столов; на телефоне редактор только
 * читает (D7).
 */
test.describe('редактор сцен', () => {
  test(
    'desktop: канвас, инспектор и ссылка экрана',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openScenesTab(page, context, display!.id);
      await expect(page.getByTestId('scene-gallery-card')).toHaveCount(1);
      await expect(page.getByTestId('display-link-box')).toContainText(
        'The link is active.',
      );
      await screenshotPage(page, 'scenes-gallery-desktop-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });

      // Просмотр: карточка открывает сцену на весь экран без инструментов.
      await page.getByTestId('scene-gallery-open').first().click();
      await expect(page.getByTestId('scene-viewer')).toBeVisible();
      await expect(
        page.getByRole('switch', { name: 'Initiative' }),
      ).toHaveCount(0);
      expect(
        await blockingViolations(page),
        'просмотр сцены: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-viewer-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });
      await page.getByTestId('scene-viewer-close').click();
      await expect(page.getByTestId('scene-viewer')).toHaveCount(0);

      // Редактирование: включаем режим и открываем сцену из галереи.
      await page.getByTestId('scenes-edit-mode').click();
      await expect(page.getByTestId('scene-list-item')).toHaveCount(1);
      await page.getByTestId('scene-gallery-open').first().click();
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      // Зум редактора: кнопка/проценты/сброс к «Вписать». После проверки
      // возвращаем 100%, чтобы кадр снимался в исходном масштабе.
      await page.getByRole('button', { name: 'Zoom in' }).click();
      await expect(page.getByText('125%')).toBeVisible();
      await page.getByRole('button', { name: 'Fit to view' }).click();
      await expect(page.getByText('100%')).toBeVisible();
      // Настройки сцены и ссылка экрана живут на вкладке «Сцена».
      const overlay = page.getByTestId('scene-editor-overlay');
      await overlay.getByRole('tab', { name: 'Scene' }).click();
      await expect(page.getByTestId('display-link-box')).toContainText(
        'The link is active.',
      );
      await overlay.getByRole('tab', { name: 'Turns' }).click();
      await expect(
        page.getByRole('switch', { name: 'Initiative' }),
      ).toHaveCount(1);
      await overlay.getByRole('tab', { name: 'Properties' }).click();
      await expectNoRawI18nKeys(page, 'редактор сцен (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'редактор сцен: axe serious/critical',
      ).toEqual([]);
      // Порт временного сервера в ссылке меняется от прогона к прогону:
      // сам адрес — не предмет снимка, поэтому маскируем строку цветом фона.
      await screenshotPage(page, 'scene-editor-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });
      // Панель токена: HP/лист/слой и видимость.
      const tokenBox = await page
        .locator('[data-token-id]')
        .first()
        .boundingBox();
      expect(tokenBox).not.toBeNull();
      await page.mouse.click(
        tokenBox!.x + tokenBox!.width / 2,
        tokenBox!.y + tokenBox!.height / 2,
      );
      await expect(page.getByText('Selected token')).toBeVisible();
      await screenshotPage(page, 'scene-editor-token-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // Esc снимает выделение, но не закрывает полноэкранный редактор.
      await page.keyboard.press('Escape');
      await expect(page.getByText('Selected token')).toHaveCount(0);
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();

      // Правка значений фигуры прямо на карте: мини-панель X/Y/W/H и роли.
      const rectBox = await page
        .locator('[data-primitive-kind="rect"]')
        .first()
        .boundingBox();
      expect(rectBox).not.toBeNull();
      await page.mouse.dblclick(
        rectBox!.x + Math.min(rectBox!.width / 2, 20),
        rectBox!.y + Math.min(rectBox!.height / 2, 20),
      );
      await expect(page.getByTestId('scene-shape-editor')).toBeVisible();
      await screenshotPage(page, 'scene-editor-shape-edit-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });
      await page.getByTestId('scene-shape-editor-close').click();

      // Рамка по всей карте выделяет фигуры и токены; панель показывает
      // групповые действия, а не свойства одного объекта.
      const canvas = page.getByTestId('scene-canvas');
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.move(box!.x + 4, box!.y + 4);
      await page.mouse.down();
      await page.mouse.move(box!.x + box!.width - 4, box!.y + box!.height - 4, {
        steps: 8,
      });
      await page.mouse.up();
      await expect(page.getByText(/Selected: \d+/)).toBeVisible();
      await expect(page.getByTestId('token-selection').first()).toBeVisible();
      await screenshotPage(page, 'scene-editor-multiselect-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // Рука перемещает карту левой кнопкой, не меняя выделение.
      await page.getByRole('button', { name: 'Hand' }).click();
      const canvasBox = await page.getByTestId('scene-canvas').boundingBox();
      expect(canvasBox).not.toBeNull();
      await page.mouse.move(canvasBox!.x + 120, canvasBox!.y + 120);
      await page.mouse.down();
      await page.mouse.move(canvasBox!.x + 200, canvasBox!.y + 160);
      await page.mouse.up();
      // Esc в руке возвращает «Выбор», а не закрывает сцену.
      await page.keyboard.press('Escape');
      await expect(
        page.getByRole('button', { name: 'Select' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();

      // «Готово» сохраняет черновик и возвращает в галерею.
      await page.getByTestId('scene-editor-done').click();
      await expect(page.getByTestId('scene-editor-overlay')).toHaveCount(0);
      await expect(page.getByTestId('scenes-gallery')).toBeVisible();
      await expect(
        page.getByTestId('scene-gallery-open').first(),
      ).toBeFocused();

      // Без выделения и активного инструмента Esc по-прежнему закрывает сцену.
      await page.getByTestId('scene-gallery-open').first().click();
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
      // После предыдущего выбора первый Esc снимает его, второй закрывает.
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('scene-editor-overlay')).toHaveCount(0);
    },
  );

  for (const [theme, snapshot] of [
    ['dark', 'scene-editor-dark-en.png'],
    ['warm', 'scene-editor-warm-en.png'],
  ] as const) {
    test(
      `desktop: редактор в теме ${theme}`,
      { tag: ['@desktop'] },
      async ({ page, context }) => {
        const display = getDisplayParty();
        test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

        await prepare(context, { account: 'display', language: 'en', theme });
        await openApp(page, `/tables/${display!.id}?tab=scenes`);
        await expect(page.getByTestId('scenes-gallery')).toBeVisible();
        await page.getByTestId('scenes-edit-mode').click();
        await page.getByTestId('scene-gallery-open').first().click();
        await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
        await expect(page.getByTestId('scene-canvas')).toBeVisible();
        await screenshotPage(page, snapshot, {
          maskAvatar: false,
          maxDiffPixelRatio: 0.02,
        });
      },
    );
  }

  test(
    'phone: редактор только читает',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openScenesTab(page, context, display!.id);
      await expect(
        page.getByText('The scene editor is available on desktop', {
          exact: false,
        }),
      ).toBeVisible();
      await expect(page.getByTestId('scenes-edit-mode')).toHaveCount(0);
      await screenshotPage(page, 'scenes-gallery-mobile-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });
    },
  );
});
