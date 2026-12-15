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
      await expect(page.getByTestId('scene-gallery-card')).toHaveCount(2);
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
      // Колесо мыши в просмотре зумит карту, не прокручивая страницу.
      const viewerCanvas = await page.getByTestId('scene-canvas').boundingBox();
      expect(viewerCanvas).not.toBeNull();
      await page.mouse.move(
        viewerCanvas!.x + viewerCanvas!.width / 2,
        viewerCanvas!.y + viewerCanvas!.height / 2,
      );
      await page.mouse.wheel(0, -120);
      await expect(page.getByText('115%')).toBeVisible();
      await page.getByRole('button', { name: 'Fit to view' }).click();
      await expect(page.getByText('100%')).toBeVisible();
      await page.getByTestId('scene-viewer-close').click();
      await expect(page.getByTestId('scene-viewer')).toHaveCount(0);

      // Кружок активации у активной сцены: зелёный индикатор и disabled;
      // удаление спрятано за подтверждением, отмена ничего не удаляет.
      const activate = page.getByTestId('scene-gallery-activate').first();
      await expect(activate).toHaveAttribute('aria-pressed', 'true');
      await expect(activate).toBeDisabled();
      await expect(page.getByTestId('scene-gallery-activate')).toHaveCount(2);
      await page.getByTestId('scene-gallery-delete').first().click();
      await expect(page.getByRole('alertdialog')).toContainText(
        'Delete the scene',
      );
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByTestId('scene-gallery-card')).toHaveCount(2);

      // Плитка создания в стиле дашборда открывает диалог с именем и папкой.
      await page.getByTestId('scene-create-tile').click();
      const createDialog = page.getByRole('dialog');
      await expect(createDialog).toContainText('New scene');
      await expect(createDialog.getByLabel('Folder')).toBeVisible();
      // Плитка живёт в последней папке — её название уже подставлено.
      await expect(createDialog.getByLabel('Folder')).toHaveValue('Chapter 1');
      await createDialog.getByRole('button', { name: 'Cancel' }).click();

      // Редактирование: карандаш на карточке открывает тот же полноэкранный
      // редактор без отдельного режима.
      await expect(page.getByTestId('scene-gallery-edit')).toHaveCount(2);
      await page.getByTestId('scene-gallery-edit').first().click();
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

      // Без выделения и активного инструмента Esc по-прежнему закрывает сцену:
      // открываем редактор карандашом, а не просмотр карточки.
      await page.getByTestId('scene-gallery-edit').first().click();
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
      // После предыдущего выбора первый Esc снимает его, второй закрывает.
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('scene-editor-overlay')).toHaveCount(0);
    },
  );

  test(
    'desktop: контекстное меню и единственная пара Undo/Redo',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openSceneEditorTab(page, context, display!.id);
      // D12: пара Undo/Redo осталась только в тулбаре.
      await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(1);
      await expect(page.getByRole('button', { name: 'Redo' })).toHaveCount(1);

      const canvas = page.getByTestId('scene-canvas');
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      const menu = page.getByTestId('scene-context-menu');

      // Пустой канвас: вписать сцену и свойства сцены, без действий объекта.
      await page.mouse.click(box!.x + 20, box!.y + 20, { button: 'right' });
      await expect(menu).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Fit to view' }),
      ).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Scene properties' }),
      ).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Duplicate' }),
      ).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);

      // ПКМ по фигуре выбирает её и даёт общие действия; дубликат обратим.
      const beforeCount = await page.locator('[data-primitive-kind]').count();
      const rectBox = await page
        .locator('[data-primitive-kind="rect"]')
        .nth(1)
        .boundingBox();
      expect(rectBox).not.toBeNull();
      await page.mouse.click(
        rectBox!.x + rectBox!.width * 0.2,
        rectBox!.y + rectBox!.height * 0.3,
        { button: 'right' },
      );
      await expect(menu).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Duplicate' }),
      ).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Delete' }),
      ).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Forward' }),
      ).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Backward' }),
      ).toBeVisible();
      await expect(page.getByTestId('primitive-selection')).toBeVisible();
      expect(
        await blockingViolations(page),
        'контекстное меню: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-editor-menu-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });
      await menu.getByRole('menuitem', { name: 'Duplicate' }).click();
      await expect(menu).toHaveCount(0);
      await expect(page.locator('[data-primitive-kind]')).toHaveCount(
        beforeCount + 1,
      );
      await page.keyboard.press('Control+z');
      await expect(page.locator('[data-primitive-kind]')).toHaveCount(
        beforeCount,
      );

      // ПКМ по токену: «Все свойства…» переводит фокус в инспектор.
      const tokenBox = await page
        .locator('[data-token-id]')
        .first()
        .boundingBox();
      expect(tokenBox).not.toBeNull();
      await page.mouse.click(
        tokenBox!.x + tokenBox!.width / 2,
        tokenBox!.y + tokenBox!.height / 2,
        { button: 'right' },
      );
      await expect(menu).toBeVisible();
      await menu.getByRole('menuitem', { name: 'All properties…' }).click();
      await expect(menu).toHaveCount(0);
      await expect(
        page
          .getByTestId('scene-properties-panel')
          .getByRole('tab', { name: 'Properties' }),
      ).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('#token-label')).toBeFocused();

      // Кнопка «⋯» у выделения открывает то же меню; Escape возвращает фокус.
      const trigger = page.getByTestId('scene-context-menu-trigger');
      await expect(trigger).toBeVisible();
      await trigger.click();
      await expect(menu).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Duplicate' }),
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();

      // ПКМ по пустому месту при выделении даёт «Снять выделение».
      await page.mouse.click(box!.x + 20, box!.y + 20, { button: 'right' });
      await expect(menu).toBeVisible();
      await menu.getByRole('menuitem', { name: 'Clear selection' }).click();
      await expect(page.getByTestId('token-selection')).toHaveCount(0);

      // «Свойства сцены» открывают вкладку «Сцена» и фокусируют имя.
      await page.mouse.click(box!.x + 20, box!.y + 20, { button: 'right' });
      await expect(menu).toBeVisible();
      await menu.getByRole('menuitem', { name: 'Scene properties' }).click();
      await expect(
        page
          .getByTestId('scene-properties-panel')
          .getByRole('tab', { name: 'Scene' }),
      ).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('#scene-name')).toBeFocused();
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
        await page.getByTestId('scene-gallery-edit').first().click();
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
      await expect(page.getByTestId('scene-gallery-edit')).toHaveCount(0);
      await expect(page.getByTestId('scene-create-tile')).toHaveCount(0);
      await screenshotPage(page, 'scenes-gallery-mobile-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });
    },
  );
});
