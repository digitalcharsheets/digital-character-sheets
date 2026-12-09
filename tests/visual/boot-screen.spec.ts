import { expect, test } from '@playwright/test';

/**
 * ─── LANDMARK: BOOT SCREEN ──────────────────────────────────────────────────
 * Экран запуска — единственный интерфейс, который обязан работать, когда не
 * доехали ни стили, ни скрипты: устаревшая вкладка после деплоя, оборванная
 * загрузка чанков, прокси без статики. Поэтому проверка идёт в худших
 * условиях — JS выключен, все CSS-файлы недоступны — и смотрит, что разметка
 * остаётся осмысленной, а выход на перезагрузку действительно доступен.
 *
 * Обычная загрузка проверяется рядом: экран не должен задерживаться, когда
 * всё быстро.
 */

test.describe('экран запуска', () => {
  test('переживает отсутствие JS и CSS и даёт выход на перезагрузку', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      locale: 'en-US',
      colorScheme: 'light',
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();
    const baseURL = test.info().project.use.baseURL ?? 'http://127.0.0.1:3000';
    // Ни одного файла стилей: остаются только инлайн-стили из разметки.
    await page.route('**/*.css', (route) => route.abort());
    await page.goto(baseURL);

    const root = page.getByTestId('boot-screen');
    await expect(root).toBeVisible();

    // Фон обязан быть фоном приложения, а не белым полотном браузера.
    const background = await root.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    expect(background).not.toBe('rgb(255, 255, 255)');

    // Знак — инлайновый SVG и шаги — текст разметки: сеть для них не нужна.
    // Живой статус для скринридера дублирует текст шага, поэтому ищем
    // подпись внутри видимого списка, а не по всей странице.
    await expect(
      page.locator('[data-boot-inner]').getByText('Loading the interface'),
    ).toBeVisible();
    await expect(
      page.getByTestId('boot-screen').locator('svg').first(),
    ).toBeVisible();

    // До задержки карточка скрыта, после — появляется силами CSS.
    await expect(page.getByTestId('boot-stalled')).toBeHidden();
    const card = page.getByTestId('boot-stalled');
    // Без JS причину не знаем: текст нейтральный, а не «страница устарела».
    await expect(card.getByText('The page is taking a long time')).toBeVisible({
      timeout: 20_000,
    });
    // Сообщение не прячет чек-лист: шаги и спиннер остаются на экране,
    // иначе экран превращается из «загружается» в «сломался».
    await expect(
      page.locator('[data-boot-inner]').getByText('Loading the interface'),
    ).toBeVisible();

    const reload = page.getByTestId('boot-reload');
    await expect(reload).toHaveAttribute('href', /\//);
    // Кнопка «Подождать» без обработчика была бы мёртвой — её нет.
    await expect(card.getByRole('button')).toHaveCount(0);

    await context.close();
  });

  test('не задерживается на быстрой загрузке', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('boot-screen')).toHaveCount(0, {
      timeout: 20_000,
    });
  });
});
