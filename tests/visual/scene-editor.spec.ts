import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { openSceneEditorTab } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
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

      await openSceneEditorTab(page, context, display!.id);
      await expect(page.getByTestId('scene-list-item')).toHaveCount(1);
      await expect(page.getByTestId('display-link-box')).toContainText(
        'The link is active.',
      );
      // Зум редактора: кнопка/проценты/сброс к «Вписать». После проверки
      // возвращаем 100%, чтобы кадр снимался в исходном масштабе.
      await page.getByRole('button', { name: 'Zoom in' }).click();
      await expect(page.getByText('125%')).toBeVisible();
      await page.getByRole('button', { name: 'Fit to view' }).click();
      await expect(page.getByText('100%')).toBeVisible();
      await expect(
        page.getByRole('switch', { name: 'Initiative' }),
      ).toHaveCount(1);
      await expectNoRawI18nKeys(page, 'редактор сцен (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'редактор сцен: axe serious/critical',
      ).toEqual([]);
      // Порт временного сервера в ссылке меняется от прогона к прогону:
      // сам адрес — не предмет снимка, поэтому маскируем строку цветом фона.
      await screenshotPage(page, 'scene-editor-desktop-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });
    },
  );

  test(
    'phone: редактор только читает',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openSceneEditorTab(page, context, display!.id);
      await expect(
        page.getByText('The scene editor is available on desktop', {
          exact: false,
        }),
      ).toBeVisible();
      await screenshotPage(page, 'scene-editor-mobile-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });
    },
  );
});
