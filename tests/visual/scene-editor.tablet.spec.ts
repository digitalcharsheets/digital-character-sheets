import { expect, test } from '@playwright/test';

import {
  expectPanelOpenToolbarUsable,
  openSceneEditorTab,
  openScenesTab,
  sceneCanvasTools,
} from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  getDisplayParty,
  screenshotPage,
} from './helpers';

/**
 * Планшетный кадр редактора (проект `tablet`, 1024×768): сетка 768…1299 px,
 * где инспектор — вторая колонка 340 px. При открытой панели тулбар с
 * Knife/Label/Token и зумом остаётся целиком доступен, а не уходит под неё;
 * скрим-подложки нет.
 */
test.describe('редактор сцен (планшет)', () => {
  test('tablet: список и канвас без инспектора сбоку', async ({
    page,
    context,
  }) => {
    const display = getDisplayParty();
    test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

    // Планшет — полный редактор: сначала библиотека с локацией и одиночной
    // сценой, затем тот же полноэкранный редактор без бокового инспектора.
    await openScenesTab(page, context, display!.id);
    await expect(page.getByTestId('location-card')).toHaveCount(1);
    // Две карточки: одиночная сцена главы и сцена «Без главы».
    await expect(page.getByTestId('scene-gallery-card')).toHaveCount(2);
    await expectNoHorizontalOverflow(page);
    await page.getByTestId('scene-gallery-edit').first().click();
    await expect(page.getByTestId('scene-canvas')).toBeVisible();
    // На планшете нет Ctrl+S: статус-бар не обещает клавиатурный шорткат.
    const statusBar = page.getByTestId('scene-status-bar');
    await expect(statusBar).toContainText('Click to select');
    await expect(statusBar).not.toContainText('Ctrl+S');
    await screenshotPage(page, 'scene-editor-tablet-en.png', {
      maskAvatar: false,
      maxDiffPixelRatio: 0.02,
    });
    // На планшете свойства скрыты до кнопки Properties, а не постоянная
    // колонка как на десктопе.
    const toggle = page.getByTestId('scene-editor-properties-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAttribute(
      'aria-controls',
      'scene-properties-panel',
    );
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = page.getByTestId('scene-properties-panel');
    await expect(panel).toBeVisible();
    await expect.poll(async () => (await panel.boundingBox())?.width).toBe(340);
    await expectPanelOpenToolbarUsable(page);
    // Скрим-подложки нет: панель в потоке, а не поверх канваса.
    await expect(
      page.getByRole('button', { name: 'Close', exact: true }),
    ).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await screenshotPage(page, 'scene-editor-tablet-panel-en.png', {
      maskAvatar: false,
      maxDiffPixelRatio: 0.02,
    });

    // Инструменты под открытой панелью действительно работают: Knife/Label/
    // Token переключают контекст, зум меняет масштаб и возвращается в 100%.
    for (const [toolId, contextControl] of [
      ['scene-tool-knife', 'scene-knife-mode-split'],
      ['scene-tool-label', 'scene-label-size-m'],
      ['scene-tool-token', 'scene-token-kind-pc'],
    ] as const) {
      await page.getByTestId(toolId).click();
      await expect(page.getByTestId(toolId)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId(contextControl)).toBeVisible();
      await expectPanelOpenToolbarUsable(page);
    }
    await expect(page.getByTestId('scene-zoom-value')).toHaveText('100%');
    await page.getByTestId('scene-zoom-in').click();
    await expect(page.getByTestId('scene-zoom-value')).toHaveText('125%');
    await page.getByTestId('scene-zoom-fit').click();
    await expect(page.getByTestId('scene-zoom-value')).toHaveText('100%');
    await page.getByTestId('scene-tool-select').click();
    await expect(page.getByTestId('scene-tool-select')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectNoHorizontalOverflow(page);

    for (const tab of ['Scene', 'Turns', 'Properties']) {
      await panel.getByRole('tab', { name: tab }).click();
      await expect
        .poll(async () => (await panel.boundingBox())?.width)
        .toBe(340);
      await expectNoHorizontalOverflow(page);
    }
  });
});

test.describe('редактор сцен (планшет, touch)', () => {
  test.use({ hasTouch: true });

  test('долгий тап открывает меню, движение и рисование его не открывают', async ({
    page,
    context,
  }) => {
    const display = getDisplayParty();
    test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

    await openSceneEditorTab(page, context, display!.id);
    const cdp = await context.newCDPSession(page);
    const touch = async (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      x?: number,
      y?: number,
    ) => {
      await cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          type === 'touchEnd' ? [] : [{ x: Math.round(x!), y: Math.round(y!) }],
      });
    };

    const menu = page.getByTestId('scene-context-menu');
    const tokenBox = await page
      .locator('[data-token-id]')
      .first()
      .boundingBox();
    expect(tokenBox).not.toBeNull();
    const tokenX = tokenBox!.x + tokenBox!.width / 2;
    const tokenY = tokenBox!.y + tokenBox!.height / 2;

    // Удержание 500+ мс на токене открывает меню и не двигает сцену.
    await touch('touchStart', tokenX, tokenY);
    await page.waitForTimeout(650);
    await expect(menu).toBeVisible();
    await expect(
      menu.getByRole('menuitemcheckbox', { name: 'Visible to players' }),
    ).toBeVisible();
    await touch('touchEnd');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    // Движение больше 8 px отменяет долгий тап и не открывает меню.
    const canvas = page.getByTestId('scene-canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const emptyX = box!.x + 22;
    const emptyY = box!.y + 22;
    await touch('touchStart', emptyX, emptyY);
    await page.waitForTimeout(100);
    await touch('touchMove', emptyX + 36, emptyY + 36);
    await page.waitForTimeout(650);
    await expect(menu).toHaveCount(0);
    await touch('touchEnd');

    // В режиме рисования удержание не открывает меню и не создаёт фигуру.
    const before = await page.locator('[data-primitive-kind]').count();
    await page.getByRole('button', { name: 'Rectangle' }).click();
    await touch(
      'touchStart',
      box!.x + box!.width / 2,
      box!.y + box!.height / 2,
    );
    await page.waitForTimeout(650);
    await expect(menu).toHaveCount(0);
    await touch('touchEnd');
    await expect(page.locator('[data-primitive-kind]')).toHaveCount(before);
  });

  test('полигон и линия завершаются кнопкой «Готово»', async ({
    page,
    context,
  }) => {
    const display = getDisplayParty();
    test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

    await openSceneEditorTab(page, context, display!.id);
    const { point, done, polygonCount, lineCount } =
      await sceneCanvasTools(page);
    const tap = async (fx: number, fy: number) => {
      const { x, y } = point(fx, fy);
      await page.touchscreen.tap(x, y);
    };

    const beforePolygon = await polygonCount();
    await page.getByRole('button', { name: 'Polygon' }).click();
    await tap(0.32, 0.34);
    await tap(0.46, 0.34);
    await expect(done).toBeVisible();
    await expect(done).toBeDisabled();
    await tap(0.46, 0.5);
    await expect(done).toBeEnabled();
    await done.tap();
    await expect(page.locator('[data-primitive-kind="polygon"]')).toHaveCount(
      beforePolygon + 1,
    );
    await expect(done).toHaveCount(0);
    await page.keyboard.press('Control+z');

    const beforeLine = await lineCount();
    await page.getByRole('button', { name: 'Line' }).click();
    await tap(0.6, 0.32);
    await tap(0.74, 0.32);
    await expect(done).toBeEnabled();
    await done.tap();
    await expect(page.locator('[data-primitive-kind="polyline"]')).toHaveCount(
      beforeLine + 1,
    );
    await page.keyboard.press('Control+z');
  });
});
