import { expect, test } from '@playwright/test';

import {
  BRIDGE_EXPECTED,
  BRIDGE_PRIMITIVE_IDS,
} from '../support/visual-seed-scenes';
import { blockingViolations } from './axe';
import {
  expectDisplayLibrary,
  expectPanelOpenToolbarUsable,
  openSceneEditorTab,
  openScenesTab,
  openScratchScenesTab,
  sceneCanvasTools,
  seedScratchParty,
} from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';

/**
 * Редактор сцен (вкладка `?tab=scenes&legacy=1` стола мастера): список, канвас,
 * инспектор и блок дисплейной ссылки. Аккаунт `visual-display` свой, поэтому
 * снимок не зависит от воркерских столов; на телефоне редактор только
 * читает.
 */
test.describe('редактор сцен', () => {
  test(
    'desktop: канвас, инспектор и ссылка экрана',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openScenesTab(page, context, display!.id);
      // Библиотека: глава, локация с мозаикой сцен, одиночная сцена и
      // «Без главы» для сцены без родителя. Плоской галереи и папок нет.
      await expectDisplayLibrary(page);
      await expect(page.getByTestId('display-link-box')).toContainText(
        'The link is active.',
      );
      await expectNoRawI18nKeys(page, 'библиотека сцен (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'библиотека сцен: axe serious/critical',
      ).toEqual([]);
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

      // Кружок активации у активной сцены — зелёный тумблер: клик снимает
      // сцену с эфира; удаление спрятано за подтверждением, отмена ничего не
      // удаляет.
      const activate = page.getByTestId('scene-gallery-activate').first();
      await expect(activate).toHaveAttribute('aria-pressed', 'true');
      await expect(activate).toBeEnabled();
      await expect(activate).toHaveAttribute('aria-label', /off air$/);
      await expect(page.getByTestId('scene-gallery-activate')).toHaveCount(2);
      await page.getByTestId('scene-gallery-menu').first().click();
      await page.getByTestId('scene-gallery-delete').first().click();
      await expect(page.getByRole('alertdialog')).toContainText(
        'Delete the scene',
      );
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByTestId('scene-gallery-card')).toHaveCount(2);

      // Плитка создания в стиле дашборда открывает диалог с именем и
      // контекстом выбранной главы: новая сцена станет одиночной в ней.
      await page.getByTestId('scene-create-tile').click();
      const createDialog = page.getByRole('dialog');
      await expect(createDialog).toContainText('New scene');
      await expect(createDialog).toContainText(
        'The scene joins “Chapter 1” as a standalone scene.',
      );
      await expect(createDialog.getByLabel('Scene name')).toBeVisible();
      await createDialog.getByRole('button', { name: 'Cancel' }).click();

      // Редактирование: карандаш на карточке открывает тот же полноэкранный
      // редактор без отдельного режима.
      await expect(page.getByTestId('scene-gallery-edit')).toHaveCount(2);
      await page.getByTestId('scene-gallery-edit').first().click();
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      // На десктопе статус-бар подсказывает Ctrl+S.
      await expect(page.getByTestId('scene-status-bar')).toContainText(
        'Ctrl+S',
      );
      // Возврат — единая иконка ChevronLeft, как в обзоре локации; сырой
      // стрелки в кнопке нет.
      const back = page.getByTestId('scene-editor-back');
      await expect(back).toBeVisible();
      await expect(back).toContainText('Back to scenes');
      await expect(back).not.toContainText('←');
      await expect(back.locator('svg.lucide-chevron-left')).toHaveAttribute(
        'aria-hidden',
        'true',
      );
      // Тулбар: секции инструментов и динамическая вторая строка. В «Выборе»
      // это действия выделения, а не поверхности.
      await expect(page.getByTestId('scene-toolbar-context')).toBeVisible();
      await expect(page.getByTestId('scene-tool-marquee')).toBeVisible();
      await expect(page.getByTestId('scene-select-all')).toBeVisible();
      await expect(page.getByTestId('scene-role-floor')).toHaveCount(0);
      // Зум редактора: кнопка/проценты/сброс к «Вписать». После проверки
      // возвращаем 100%, чтобы кадр снимался в исходном масштабе.
      await page.getByRole('button', { name: 'Zoom in' }).click();
      await expect(page.getByText('125%')).toBeVisible();
      await page.getByRole('button', { name: 'Fit to view' }).click();
      await expect(page.getByText('100%')).toBeVisible();
      // Настройки сцены живут на вкладке «Сцена»; «Экран стола» — на
      // странице стола под вкладками, в полноэкранный редактор не
      // попадает и здесь не дублируется.
      const overlay = page.getByTestId('scene-editor-overlay');
      await overlay.getByRole('tab', { name: 'Scene' }).click();
      await expect(overlay.locator('#scene-name')).toBeVisible();
      await expect(overlay.getByTestId('display-link-box')).toHaveCount(0);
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
      // Берём ящики у западного конца моста: на них нет токенов, поэтому
      // двойной клик попадает именно в фигуру, а не в токен поверх неё.
      const crateBox = await page
        .locator(`[data-primitive-id="${BRIDGE_PRIMITIVE_IDS.crates}"]`)
        .boundingBox();
      expect(crateBox).not.toBeNull();
      await page.mouse.dblclick(
        crateBox!.x + crateBox!.width / 2,
        crateBox!.y + crateBox!.height / 2,
      );
      await expect(page.getByTestId('scene-shape-editor')).toBeVisible();
      // Двойной клик не оставляет синее выделение текста на мини-панели.
      await expect
        .poll(
          () => page.evaluate(() => window.getSelection()?.toString() ?? ''),
          { message: 'после двойного клика текст не выделен' },
        )
        .toBe('');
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

      // Формы показывают в контексте поверхности; у руки — пресеты масштаба
      // 25/50/100/150/200, каждый реально меняет зум; «Вписать» остаётся в
      // zoom-секции и в руке не дублируется.
      await page.getByRole('button', { name: 'Rectangle' }).click();
      await expect(page.getByTestId('scene-role-floor')).toBeVisible();
      await expect(page.getByTestId('scene-select-all')).toHaveCount(0);
      await page.getByRole('button', { name: 'Hand' }).click();
      await expect(page.getByTestId('scene-context-zoom-fit')).toHaveCount(0);
      await expect(page.getByTestId('scene-context-zoom-reset')).toHaveCount(0);
      await expect(page.getByTestId('scene-zoom-fit')).toBeVisible();
      await expect(page.getByTestId('scene-hand-zoom-100')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      for (const percent of [25, 50, 100, 150, 200]) {
        await expect(
          page.getByTestId(`scene-hand-zoom-${percent}`),
        ).toBeVisible();
      }
      await page.getByTestId('scene-hand-zoom-150').click();
      await expect(page.getByTestId('scene-hand-zoom-150')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-zoom-value')).toHaveText('150%');
      await page.getByTestId('scene-hand-zoom-25').click();
      await expect(page.getByTestId('scene-hand-zoom-25')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-zoom-value')).toHaveText('25%');
      await page.getByTestId('scene-hand-zoom-100').click();
      await expect(page.getByTestId('scene-zoom-value')).toHaveText('100%');
      const canvasBox = await page.getByTestId('scene-canvas').boundingBox();
      expect(canvasBox).not.toBeNull();
      await page.mouse.move(canvasBox!.x + 120, canvasBox!.y + 120);
      await page.mouse.down();
      await page.mouse.move(canvasBox!.x + 200, canvasBox!.y + 160);
      await page.mouse.up();
      // Esc в руке возвращает «Выбор», а не закрывает сцену.
      await page.keyboard.press('Escape');
      // Точный testid: в «Выборе» рядом есть «Выбрать всё», и совпадение по
      // подстроке имени сделало бы селектор неоднозначным.
      await expect(page.getByTestId('scene-tool-select')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();

      // «Готово» сохраняет черновик и возвращает в галерею.
      await page.getByTestId('scene-editor-done').click();
      await expect(page.getByTestId('scene-editor-overlay')).toHaveCount(0);
      await expect(page.getByTestId('scenes-gallery').first()).toBeVisible();
      await expect(
        page.getByTestId('scene-gallery-open').first(),
      ).toBeFocused();

      // Без выделения и активного инструмента Esc закрывает сцену:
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
    'desktop: динамическая вторая строка и рамка поверх объектов',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openSceneEditorTab(page, context, display!.id);
      const contextRow = page.getByTestId('scene-toolbar-context');
      await expect(contextRow).toBeVisible();
      await expect(page.getByTestId('scene-select-all')).toBeVisible();
      await expect(page.getByTestId('scene-role-floor')).toHaveCount(0);

      // Формы показывают поверхности, метка — размер/прозрачность, токен —
      // вид/размер, рука — пресеты масштаба; действия выделения остаются
      // только у «Выбора» и «Рамки».
      await page.getByRole('button', { name: 'Rectangle' }).click();
      await expect(page.getByTestId('scene-role-floor')).toBeVisible();
      await expect(page.getByTestId('scene-select-all')).toHaveCount(0);

      await page.getByRole('button', { name: 'Label' }).click();
      await expect(page.getByTestId('scene-label-size-m')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-label-size-s')).toBeVisible();
      await expect(page.getByTestId('scene-label-opacity-100')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-label-opacity-50')).toBeVisible();

      await page.getByRole('button', { name: 'Token' }).click();
      await expect(page.getByTestId('scene-token-kind-enemy')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-token-kind-pc')).toBeVisible();
      await expect(page.getByTestId('scene-token-size-1')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-token-size-3')).toBeVisible();

      await page.getByRole('button', { name: 'Hand' }).click();
      await expect(page.getByTestId('scene-hand-zoom-100')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-hand-zoom-150')).toBeVisible();
      await expect(page.getByTestId('scene-hand-zoom-25')).toBeVisible();
      await expect(page.getByTestId('scene-context-zoom-fit')).toHaveCount(0);
      await expect(page.getByTestId('scene-context-zoom-reset')).toHaveCount(0);

      // «Рамка»: крестик курсора, протяжка поверх объектов и отсутствие
      // контекстного меню по ПКМ.
      const marquee = page.getByTestId('scene-tool-marquee');
      await marquee.click();
      await expect(marquee).toHaveAttribute('aria-pressed', 'true');
      const canvas = page.getByTestId('scene-canvas');
      await expect(canvas).toHaveClass(/cursor-crosshair/);
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.move(box!.x + 4, box!.y + 4);
      await page.mouse.down();
      await page.mouse.move(box!.x + box!.width - 4, box!.y + box!.height - 4, {
        steps: 8,
      });
      await page.mouse.up();
      await expect(page.getByText(/Selected: \d+/)).toBeVisible();
      await expect(page.getByTestId('scene-delete-selection')).toBeVisible();
      await page.mouse.click(box!.x + 2, box!.y + 2, { button: 'right' });
      await expect(page.getByTestId('scene-context-menu')).toHaveCount(0);

      // Возврат в «Выбор»: выделение сохраняется, «Снять выделение» работает,
      // «Выбрать всё» снова выбирает все объекты сцены.
      await page.getByTestId('scene-tool-select').click();
      await expect(page.getByTestId('scene-clear-selection')).toBeEnabled();
      await page.getByTestId('scene-clear-selection').click();
      await expect(page.getByTestId('token-selection')).toHaveCount(0);
      await page.getByTestId('scene-select-all').click();
      await expect(page.getByText(/Selected: \d+/)).toBeVisible();
      await expect(page.getByTestId('scene-invert-selection')).toBeVisible();
      expect(
        await blockingViolations(page),
        'тулбар и рамка: axe serious/critical',
      ).toEqual([]);
    },
  );

  test(
    'desktop: контекстное меню и единственная пара Undo/Redo',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openSceneEditorTab(page, context, display!.id);
      // Пара Undo/Redo — только в тулбаре.
      await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(1);
      await expect(page.getByRole('button', { name: 'Redo' })).toHaveCount(1);

      const canvas = page.getByTestId('scene-canvas');
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      const menu = page.getByTestId('scene-context-menu');

      // Пустой канвас: вписать сцену и свойства сцены, без действий объекта.
      // Карта моста занимает всю сетку, поэтому «пустое место» — поле канваса
      // за пределами карты (отступ 14 px), а не клетка внутри сцены.
      await page.mouse.click(box!.x + 2, box!.y + 2, { button: 'right' });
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
      const crateBox = await page
        .locator(`[data-primitive-id="${BRIDGE_PRIMITIVE_IDS.crates}"]`)
        .boundingBox();
      expect(crateBox).not.toBeNull();
      await page.mouse.click(
        crateBox!.x + crateBox!.width / 2,
        crateBox!.y + crateBox!.height / 2,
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
      await expect(page.getByTestId('scene-transform-frame')).toBeVisible();
      await expect(page.getByTestId('scene-resize-handle')).toHaveCount(4);
      await expect(page.getByTestId('scene-rotate-handle')).toHaveCount(1);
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
      await page.mouse.click(box!.x + 2, box!.y + 2, { button: 'right' });
      await expect(menu).toBeVisible();
      await menu.getByRole('menuitem', { name: 'Clear selection' }).click();
      await expect(page.getByTestId('token-selection')).toHaveCount(0);

      // «Свойства сцены» открывают вкладку «Сцена» и фокусируют имя.
      await page.mouse.click(box!.x + 2, box!.y + 2, { button: 'right' });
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

  test(
    'desktop: элементные меню, подменю и клавиатура',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openSceneEditorTab(page, context, display!.id);
      const menu = page.getByTestId('scene-context-menu');

      // Токен: переключатели видимости и showHp работают, меню остаётся открытым.
      const firstToken = await page
        .locator('[data-token-id]')
        .first()
        .boundingBox();
      expect(firstToken).not.toBeNull();
      await page.mouse.click(
        firstToken!.x + firstToken!.width / 2,
        firstToken!.y + firstToken!.height / 2,
        { button: 'right' },
      );
      await expect(menu).toBeVisible();
      await screenshotPage(page, 'scene-editor-menu-token-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });
      const visible = menu.getByRole('menuitemcheckbox', {
        name: 'Visible to players',
      });
      const wasVisible = await visible.getAttribute('aria-checked');
      await visible.click();
      await expect(menu).toBeVisible();
      await expect(visible).toHaveAttribute(
        'aria-checked',
        wasVisible === 'true' ? 'false' : 'true',
      );
      await visible.click();
      await expect(visible).toHaveAttribute(
        'aria-checked',
        wasVisible ?? 'true',
      );
      const showHp = menu.getByRole('menuitemcheckbox', { name: 'Show HP' });
      const wasShowHp = await showHp.getAttribute('aria-checked');
      await showHp.click();
      await expect(showHp).toHaveAttribute(
        'aria-checked',
        wasShowHp === 'true' ? 'false' : 'true',
      );
      await showHp.click();
      await expect(showHp).toHaveAttribute('aria-checked', wasShowHp ?? 'true');

      // HP-подменю у связанного токена ведёт в лист, а не в ручные виталии.
      await menu.getByTestId('scene-context-menu-token-hp').click();
      await expect(
        menu.getByRole('menuitem', { name: 'HP comes from the sheet' }),
      ).toBeDisabled();
      await menu.getByTestId('scene-context-menu-back').click();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);

      // HP-подменю у токена с ручными виталиями: быстрый урон и возврат.
      const harpyB = await page
        .locator('[data-testid="scene-canvas"] [data-token-label="Harpy B"]')
        .first()
        .boundingBox();
      expect(harpyB).not.toBeNull();
      await page.mouse.click(
        harpyB!.x + harpyB!.width / 2,
        harpyB!.y + harpyB!.height / 2,
        { button: 'right' },
      );
      await expect(menu).toBeVisible();
      await menu.getByTestId('scene-context-menu-token-hp').click();
      await expect(
        menu.getByRole('menuitem', { name: 'Damage 5' }),
      ).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Heal 1' }),
      ).toBeVisible();
      await menu.getByRole('menuitem', { name: 'Damage 5' }).click();
      await expect(menu).toBeVisible();
      await menu.getByTestId('scene-context-menu-back').click();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await page.keyboard.press('Control+z');

      // Фигура: геометрия, подменю роли и возврат через Undo.
      const crateBox = await page
        .locator(`[data-primitive-id="${BRIDGE_PRIMITIVE_IDS.crates}"]`)
        .boundingBox();
      expect(crateBox).not.toBeNull();
      const cratePoint = {
        x: crateBox!.x + crateBox!.width / 2,
        y: crateBox!.y + crateBox!.height / 2,
      };
      await page.mouse.click(cratePoint.x, cratePoint.y, { button: 'right' });
      await expect(menu).toBeVisible();
      await menu.getByRole('menuitem', { name: 'Edit geometry' }).click();
      await expect(page.getByTestId('scene-shape-editor')).toBeVisible();
      await page.getByTestId('scene-shape-editor-close').click();
      await expect(page.getByTestId('scene-shape-editor')).toHaveCount(0);

      await page.getByTestId('scene-context-menu-trigger').click();
      await expect(menu).toBeVisible();
      await menu.getByTestId('scene-context-menu-role').click();
      await menu.getByRole('menuitemradio', { name: 'Water' }).click();
      await expect(menu).toHaveCount(0);
      await page.getByTestId('scene-context-menu-trigger').click();
      await menu.getByTestId('scene-context-menu-role').click();
      await expect(
        menu.getByRole('menuitemradio', { name: 'Water' }),
      ).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await page.keyboard.press('Control+z');

      // Подпись: «Редактировать текст» открывает inline-поле; Shift+F10
      // открывает меню с клавиатуры на выделении. Меток в сцене несколько,
      // поэтому берём заголовок по id, а не первую попавшуюся.
      const labelBox = await page
        .locator(`[data-primitive-id="${BRIDGE_PRIMITIVE_IDS.titleLabel}"]`)
        .boundingBox();
      expect(labelBox).not.toBeNull();
      await page.mouse.click(
        labelBox!.x + labelBox!.width / 2,
        labelBox!.y + labelBox!.height / 2,
        { button: 'right' },
      );
      await expect(menu).toBeVisible();
      await menu.getByRole('menuitem', { name: 'Edit text' }).click();
      await expect(page.locator('[data-label-editor] input')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-label-editor]')).toHaveCount(0);

      await page.keyboard.press('Shift+F10');
      await expect(menu).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Edit text' }),
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    },
  );

  test(
    'desktop: полигон и линия — Готово, Enter и двойной клик',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openSceneEditorTab(page, context, display!.id);
      const { point, done, polygonCount, lineCount } =
        await sceneCanvasTools(page);

      // Полигон: две точки — «Готово» disabled, Enter не создаёт фигуру.
      const beforePolygon = await polygonCount();
      await page.getByRole('button', { name: 'Polygon' }).click();
      const a = point(0.28, 0.3);
      const b = point(0.42, 0.3);
      const c = point(0.42, 0.48);
      const d = point(0.28, 0.48);
      await page.mouse.click(a.x, a.y);
      await page.mouse.click(b.x, b.y);
      await expect(done).toBeVisible();
      await expect(done).toBeDisabled();
      await page.keyboard.press('Enter');
      await expect(done).toBeVisible();
      await expect(done).toBeDisabled();
      // Escape снимает незавершённый контур (и его превью).
      await page.keyboard.press('Escape');
      await expect(done).toHaveCount(0);
      await expect(page.locator('[data-primitive-kind="polygon"]')).toHaveCount(
        beforePolygon,
      );

      await page.mouse.click(a.x, a.y);
      await page.mouse.click(b.x, b.y);
      await page.mouse.click(c.x, c.y);
      await expect(done).toBeEnabled();
      await screenshotPage(page, 'scene-editor-polygon-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });
      await page.keyboard.press('Enter');
      await expect(page.locator('[data-primitive-kind="polygon"]')).toHaveCount(
        beforePolygon + 1,
      );
      await expect(done).toHaveCount(0);
      await page.keyboard.press('Control+z');

      // Замыкание на первую точку и кнопка «Готово» на планшете/десктопе.
      await page.mouse.click(a.x, a.y);
      await page.mouse.click(b.x, b.y);
      await page.mouse.click(c.x, c.y);
      await page.mouse.click(d.x, d.y);
      await page.mouse.click(a.x, a.y);
      await expect(page.locator('[data-primitive-kind="polygon"]')).toHaveCount(
        beforePolygon + 1,
      );
      await page.keyboard.press('Control+z');

      // Линия: двойной клик завершает, затем «Готово» на второй линии.
      await page.getByRole('button', { name: 'Line' }).click();
      const beforeLine = await lineCount();
      const l1 = point(0.55, 0.25);
      const l2 = point(0.68, 0.25);
      const l3 = point(0.68, 0.4);
      await page.mouse.click(l1.x, l1.y);
      await page.mouse.click(l2.x, l2.y);
      await page.mouse.dblclick(l3.x, l3.y);
      await expect(
        page.locator('[data-primitive-kind="polyline"]'),
      ).toHaveCount(beforeLine + 1);
      await page.keyboard.press('Control+z');

      await page.mouse.click(l1.x, l1.y);
      await page.mouse.click(l2.x, l2.y);
      await expect(done).toBeEnabled();
      await done.click();
      await expect(
        page.locator('[data-primitive-kind="polyline"]'),
      ).toHaveCount(beforeLine + 1);
      await page.keyboard.press('Control+z');
    },
  );

  test(
    'desktop: панель 360/340 на всех вкладках и границах',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openSceneEditorTab(page, context, display!.id);
      const toggle = page.getByTestId('scene-editor-properties-toggle');
      const panel = page.getByTestId('scene-properties-panel');

      for (const width of [1440, 1300, 1024, 768]) {
        await page.setViewportSize({ width, height: 900 });
        const expected = width >= 1300 ? 360 : 340;
        if (width >= 1300) {
          await expect(toggle).toHaveCount(0);
          await expect(panel).toBeVisible();
        } else {
          await expect(toggle).toHaveAttribute(
            'aria-controls',
            'scene-properties-panel',
          );
          if (!(await panel.isVisible())) await toggle.click();
          await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        }
        await expect
          .poll(async () => (await panel.boundingBox())?.width)
          .toBe(expected);
        // Панель в потоке на всех ширинах: тулбар с Knife/Label/Token и зумом
        // не уходит под неё (включая 1024 и 768).
        await expectPanelOpenToolbarUsable(page);

        for (const [tab, id] of [
          ['Properties', 'properties'],
          ['Layers', 'layers'],
          ['Scene', 'scene'],
          ['Turns', 'initiative'],
        ] as const) {
          await panel.getByRole('tab', { name: tab }).click();
          await expect(panel.getByRole('tab', { name: tab })).toHaveAttribute(
            'aria-selected',
            'true',
          );
          await expect(panel.getByRole('tab', { name: tab })).toHaveAttribute(
            'aria-controls',
            `scene-panel-${id}`,
          );
          await expect(page.locator(`#scene-panel-${id}`)).toHaveAttribute(
            'role',
            'tabpanel',
          );
          await expect
            .poll(async () => (await panel.boundingBox())?.width)
            .toBe(expected);
          const overflow = await panel.evaluate(
            (element) => element.scrollWidth > element.clientWidth + 1,
          );
          expect(overflow, `панель ${width}px, вкладка ${tab}`).toBe(false);
          await expectNoHorizontalOverflow(page);
        }
      }

      // Стрелки переключают вкладки и переносят фокус; DOM-фокус на панели.
      await page.setViewportSize({ width: 1440, height: 900 });
      const propertiesTab = panel.getByRole('tab', { name: 'Properties' });
      const layersTab = panel.getByRole('tab', { name: 'Layers' });
      const sceneTab = panel.getByRole('tab', { name: 'Scene' });
      await propertiesTab.click();
      await propertiesTab.focus();
      await page.keyboard.press('ArrowRight');
      await expect(layersTab).toHaveAttribute('aria-selected', 'true');
      await expect(layersTab).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(sceneTab).toHaveAttribute('aria-selected', 'true');
      await expect(sceneTab).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await expect(layersTab).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('ArrowLeft');
      await expect(propertiesTab).toHaveAttribute('aria-selected', 'true');
      await expect(propertiesTab).toBeFocused();

      // В «Ходах» скрытый токен помечен «Hidden», а не «Visible to players».
      await panel.getByRole('tab', { name: 'Turns' }).click();
      await page.getByRole('combobox', { name: 'Add a token' }).click();
      await expect(
        page.getByRole('option', {
          name: `${BRIDGE_EXPECTED.hiddenTokenLabel} · Hidden`,
        }),
      ).toBeVisible();
      await page.keyboard.press('Escape');
    },
  );

  test(
    'desktop: меню и вкладки редактора на русском',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await prepare(context, { account: 'display', language: 'ru' });
      await openApp(page, `/tables/${display!.id}?tab=scenes&legacy=1`);
      await expect(page.getByTestId('scene-editor')).toBeVisible();
      await page.getByTestId('scene-gallery-edit').first().click();
      await expect(page.getByTestId('scene-canvas')).toBeVisible();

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
      const menu = page.getByTestId('scene-context-menu');
      await expect(menu).toBeVisible();
      await expect(menu).toHaveAttribute('aria-label', 'Действия со сценой');
      await expect(
        menu.getByRole('menuitem', { name: 'Дублировать' }),
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);

      const panel = page.getByTestId('scene-properties-panel');
      await expect(panel.getByRole('tab', { name: 'Свойства' })).toBeVisible();
      await expect(panel.getByRole('tab', { name: 'Сцена' })).toBeVisible();
      await expect(panel.getByRole('tab', { name: 'Ходы' })).toBeVisible();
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
        await openApp(page, `/tables/${display!.id}?tab=scenes&legacy=1`);
        await expect(page.getByTestId('scenes-gallery').first()).toBeVisible();
        await page.getByTestId('scene-gallery-edit').first().click();
        await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
        await expect(page.getByTestId('scene-canvas')).toBeVisible();
        // Бейдж «Saved» в тёмной теме — мягкий primary-foreground, а не
        // text-primary (2.78:1 на карточке).
        await expect(page.getByTestId('scene-save-state')).toHaveClass(
          /text-primary-soft-foreground/,
        );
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
        page.getByText('Editing scenes and locations is available on desktop', {
          exact: false,
        }),
      ).toBeVisible();
      await expect(page.getByTestId('scene-gallery-edit')).toHaveCount(0);
      await expect(page.getByTestId('scene-create-tile')).toHaveCount(0);
      await expect(page.getByTestId('location-create-tile')).toHaveCount(0);
      await expect(page.getByTestId('location-menu')).toHaveCount(0);
      await expect(page.getByTestId('chapter-create')).toHaveCount(0);
      // Библиотека на телефоне остаётся читаемой: глава, локация и
      // одиночная сцена видны, но действий правки нет.
      await expect(page.getByTestId('location-card')).toHaveCount(1);
      await expect(page.getByTestId('scene-gallery-card')).toHaveCount(2);
      await page.getByTestId('location-card').scrollIntoViewIfNeeded();
      await expect(
        page
          .getByTestId('location-card')
          .locator('[data-preview-state="ready"]'),
      ).toHaveCount(3);
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'scenes-gallery-mobile-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });
    },
  );
});

/**
 * Кривая, нож и группы: новый инструмент «Кривая» создаёт замкнутый path,
 * рамка собирает кривую и прямоугольник, Ctrl+G группирует их; вторая строка
 * показывает «Сгруппировать»/«Разгруппировать», инспектор — подсказку группы,
 * а «Нож» даёт подсказку и крестик курсора. Свой временный стол, чтобы не
 * зависеть от демо-сцены и не менять чужие снимки.
 */
test.describe('кривая, нож и группы', () => {
  test(
    'desktop: замкнутая кривая, группа и инструменты',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, {
        name: 'Curve group scratch',
        chapters: ['Chapter One'],
        standalone: [
          { name: 'Curve group', chapter: 0, grid: { cols: 24, rows: 16 } },
        ],
      });
      await openScratchScenesTab(page, scratch.partyId);
      await page.getByTestId('scene-gallery-edit').first().click();
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
      const canvas = page.getByTestId('scene-canvas');
      await expect(canvas).toBeVisible();
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      const point = (fx: number, fy: number) => ({
        x: box!.x + box!.width * fx,
        y: box!.y + box!.height * fy,
      });

      // Кривая: четыре опорных точки, «Замкнуть контур» включён по умолчанию,
      // завершение кнопкой «Готово» даёт замкнутый path.
      await page.getByTestId('scene-tool-curve').click();
      await expect(page.getByTestId('scene-curve-closed')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      for (const [fx, fy] of [
        [0.2, 0.4],
        [0.3, 0.28],
        [0.41, 0.36],
        [0.34, 0.52],
      ]) {
        const anchor = point(fx, fy);
        await page.mouse.click(anchor.x, anchor.y);
      }
      await expect(page.getByTestId('scene-polygon-done')).toBeEnabled();
      await page.getByTestId('scene-polygon-done').click();
      await expect(page.locator('[data-primitive-kind="path"]')).toHaveCount(1);

      // Вторая фигура для группы — прямоугольник справа.
      await page.getByRole('button', { name: 'Rectangle' }).click();
      const rectFrom = point(0.58, 0.3);
      const rectTo = point(0.78, 0.52);
      await page.mouse.move(rectFrom.x, rectFrom.y);
      await page.mouse.down();
      await page.mouse.move(rectTo.x, rectTo.y, { steps: 6 });
      await page.mouse.up();
      await expect(page.locator('[data-primitive-kind="rect"]')).toHaveCount(1);

      // Рамка собирает обе фигуры, Ctrl+G группирует их.
      await page.getByTestId('scene-tool-marquee').click();
      const frameFrom = point(0.12, 0.16);
      const frameTo = point(0.88, 0.64);
      await page.mouse.move(frameFrom.x, frameFrom.y);
      await page.mouse.down();
      await page.mouse.move(frameTo.x, frameTo.y, { steps: 8 });
      // Рамка рисуется с учётом fit/letterbox: её bbox обязан совпадать с
      // курсором, а не уезжать на сырых клетках ×40 (баг с offsetY у края).
      const marqueeBox = await page.getByTestId('scene-marquee').boundingBox();
      expect(marqueeBox).not.toBeNull();
      expect(Math.abs(marqueeBox!.x - frameFrom.x)).toBeLessThanOrEqual(3);
      expect(Math.abs(marqueeBox!.y - frameFrom.y)).toBeLessThanOrEqual(3);
      expect(
        Math.abs(marqueeBox!.width - (frameTo.x - frameFrom.x)),
      ).toBeLessThanOrEqual(3);
      expect(
        Math.abs(marqueeBox!.height - (frameTo.y - frameFrom.y)),
      ).toBeLessThanOrEqual(3);
      await page.mouse.up();
      await expect(page.getByText('Selected: 2')).toBeVisible();
      await page.keyboard.press('Control+g');
      await expect(page.getByTestId('scene-group-selection')).toBeDisabled();
      await expect(page.getByTestId('scene-ungroup-selection')).toBeEnabled();

      // Нож: режимы «Разрезать»/«Окно», ширина проёма и подсказка во второй
      // строке, крестик курсора и отключённое ПКМ.
      await page.getByTestId('scene-tool-knife').click();
      await expect(page.getByTestId('scene-knife-mode-split')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-knife-mode-window')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await expect(page.getByTestId('scene-knife-hint')).toContainText(
        'walls split into open pieces',
      );
      await expect(page.getByTestId('scene-knife-window-1')).toHaveCount(0);
      await page.getByTestId('scene-knife-mode-window').click();
      await expect(page.getByTestId('scene-knife-mode-window')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-knife-mode-split')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await expect(page.getByTestId('scene-knife-hint')).toContainText(
        'cut an opening',
      );
      await expect(page.getByTestId('scene-knife-window-size')).toContainText(
        'Opening (cells)',
      );
      await expect(page.getByTestId('scene-knife-window-1')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.getByTestId('scene-knife-window-2').click();
      await expect(page.getByTestId('scene-knife-window-2')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-knife-window-1')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      expect(
        await blockingViolations(page),
        'нож в режиме «Окно»: axe serious/critical',
      ).toEqual([]);
      await page.getByTestId('scene-knife-mode-split').click();
      await expect(page.getByTestId('scene-knife-mode-split')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-knife-hint')).toContainText(
        'Drag the knife across shapes',
      );
      await expect(canvas).toHaveClass(/cursor-crosshair/);
      const empty = point(0.06, 0.9);
      await page.mouse.click(empty.x, empty.y, { button: 'right' });
      await expect(page.getByTestId('scene-context-menu')).toHaveCount(0);

      // «Выбор» показывает группу: обе фигуры выделены, Group выключен,
      // Ungroup активен, инспектор подсказывает поведение группы.
      await page.getByTestId('scene-tool-select').click();
      await expect(page.getByTestId('scene-tool-select')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('primitive-selection')).toHaveCount(0);
      await expect(page.getByTestId('scene-transform-frame')).toHaveCount(1);
      await expect(page.getByTestId('scene-resize-handle')).toHaveCount(4);
      await expect(page.getByTestId('scene-rotate-handle')).toHaveCount(1);
      await expect(page.getByTestId('scene-group-selection')).toBeDisabled();
      await expect(page.getByTestId('scene-ungroup-selection')).toBeEnabled();
      await expect(page.getByTestId('scene-group-hint')).toBeVisible();
      await expect(page.getByTestId('scene-tool-curve')).toBeVisible();
      await expect(page.getByTestId('scene-tool-knife')).toBeVisible();

      await expectNoRawI18nKeys(page, 'кривая и группа (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'кривая и группа: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-editor-curve-group-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });
    },
  );
});
