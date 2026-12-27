import { expect, test, type Locator } from '@playwright/test';

import { PRIVACY_VERSION } from '../../src/lib/legal/privacy';
import { TERMS_VERSION } from '../../src/lib/legal/terms';
import {
  collectPageErrors,
  editModeToggle,
  expectNoBrokenImages,
  expectNoHorizontalOverflow,
  expectViewMode,
  getState,
  leaveEditMode,
  openApp,
  openDialog,
  openMobileSection,
  prepare,
  seededCharacterPayload,
  sheetPath,
  signInViaUI,
  startEditing,
  waitForScrollSettled,
} from './helpers';
import { readGuestShare } from './state';

const isMobile = () => test.info().project.use.isMobile === true;

/**
 * Метрики подзаголовка шапки для UI-52: обрезка по ширине/высоте и число
 * строк (по фактическому line-height). Полный текст дополнительно лежит в
 * `title`.
 */
async function readSubtitleMetrics(subtitle: Locator) {
  return subtitle.evaluate((element) => {
    const style = getComputedStyle(element);
    const lineHeight =
      Number.parseFloat(style.lineHeight) ||
      Number.parseFloat(style.fontSize) * 1.4;
    return {
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      lines: lineHeight > 0 ? Math.round(element.clientHeight / lineHeight) : 0,
    };
  });
}

const PAGES = [
  '/',
  '/new',
  '/new/manual',
  '/stats-editor',
  '/demo',
  '/settings',
] as const;

/**
 * Функционально-вёрсткие проверки (без эталонных PNG):
 *   - страницы открываются без JS-исключений и горизонтального скролла;
 *   - на мобильном есть компактный сайдбар и меню, на десктопе — нет;
 *   - ключевые блоки листа действительно видны.
 */
test.describe('гостевая шапка (главная и /login)', () => {
  test('главная до входа: мобильный вид, тема и язык', async ({
    page,
    context,
  }) => {
    await prepare(context, { authenticated: false });
    await openApp(page, '/');

    const header = page.getByTestId('guest-header');
    await expect(header).toBeVisible();
    await expect(
      header.getByRole('link', { name: 'Login / Register' }),
    ).toBeVisible();
    // Инструменты требуют сессии: редактор уводит на логин, резервная копия
    // принадлежит владельцу. Гостю кнопка не рендерится.
    await expect(header.getByTestId('tools-menu-trigger')).toHaveCount(0);

    const compactToggle = header.getByTestId('guest-compact-toggle');
    if (isMobile()) {
      // На телефоне компактный вид включается сам — кнопки нет, как и в приложении.
      await expect(compactToggle).toHaveCount(0);
    } else {
      await expect(compactToggle).toBeVisible();
      await expect(compactToggle).toHaveAttribute(
        'aria-label',
        'Switch to Compact View',
      );
      await compactToggle.click();
      await expect(compactToggle).toHaveAttribute(
        'aria-label',
        'Switch to Default View',
      );
    }

    // Кнопка входа — самый правый элемент: её ширина не должна менять
    // положение иконок (вид, язык, тема) при смене языка.
    const themeToggle = header.getByRole('button', {
      name: /toggle theme|переключить тему/i,
    });
    const themeBoxBefore = await themeToggle.boundingBox();
    expect(themeBoxBefore, 'кнопка темы должна быть видна').not.toBeNull();

    // Язык переводит подпись кнопки входа и саму витрину.
    await header.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(
      header.getByRole('link', { name: 'Вход / Регистрация' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', {
        name: 'Digital Character Sheets',
        level: 1,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Открыть демо' }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Возможности' }),
    ).toBeVisible();

    const themeBoxAfter = await themeToggle.boundingBox();
    expect(themeBoxAfter, 'кнопка темы должна остаться видимой').not.toBeNull();
    expect(
      Math.abs(themeBoxAfter!.x - themeBoxBefore!.x),
      'иконки перед кнопкой входа не должны сдвигаться при смене языка',
    ).toBeLessThanOrEqual(1);

    // Тема переключается через то же меню, что и в приложении.
    await header.getByRole('button', { name: /переключить тему/i }).click();
    await page.getByRole('menuitem', { name: 'Темная', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    await expectNoHorizontalOverflow(page);
  });

  test(
    'гостевая витрина и /demo: контент скроллится на мобильном',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, { authenticated: false });
      for (const path of ['/', '/demo']) {
        await openApp(page, path);

        const main = page.locator('main');
        const metrics = await main.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
          const style = getComputedStyle(el);
          return {
            top: el.scrollTop,
            overflowY: style.overflowY,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
          };
        });

        expect(metrics.overflowY, `${path}: main — скролл-контейнер`).toMatch(
          /auto|scroll/,
        );
        expect(
          metrics.scrollHeight,
          `${path}: контент длиннее экрана`,
        ).toBeGreaterThan(metrics.clientHeight);
        expect(metrics.top, `${path}: main прокручивается`).toBeGreaterThan(0);
      }
    },
  );

  test('login: шапка с видом/темой/языком и перевод формы', async ({
    page,
    context,
  }) => {
    await prepare(context, { authenticated: false });
    await openApp(page, '/login');

    const header = page.getByTestId('guest-header');
    await expect(header).toBeVisible();
    // На самой /login кнопка «Вход / Регистрация» не нужна (бренд-ссылка — есть).
    await expect(
      header.getByRole('link', { name: 'Login / Register' }),
    ).toHaveCount(0);

    const compactToggle = header.getByTestId('guest-compact-toggle');
    if (isMobile()) {
      await expect(compactToggle).toHaveCount(0);
    } else {
      await expect(compactToggle).toBeVisible();
    }

    await expect(page.getByTestId('auth-card-title')).toHaveText(
      'Welcome Back',
    );

    // EN → RU: вся карточка входа переводится.
    await header.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByTestId('auth-card-title')).toHaveText(
      'С возвращением',
    );
    await expect(
      page.getByLabel('Логин или Email', { exact: true }),
    ).toBeVisible();

    // RU → EN.
    await header.getByRole('button', { name: 'RU', exact: true }).click();
    await expect(page.getByTestId('auth-card-title')).toHaveText(
      'Welcome Back',
    );

    // Тема.
    await header.getByRole('button', { name: /toggle theme/i }).click();
    await page.getByRole('menuitem', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    await expectNoHorizontalOverflow(page);
  });

  test('login: кнопка регистрации открывает отдельную форму', async ({
    page,
    context,
  }) => {
    await prepare(context, { authenticated: false });
    await openApp(page, '/login');

    await expect(page.getByTestId('register-form')).toHaveCount(0);
    await page.getByTestId('open-register').click();

    const form = page.getByTestId('register-form');
    await expect(form).toBeVisible();
    await expect(page.getByTestId('auth-card-title')).toHaveText(
      'Create Account',
    );
    await expect(
      form.getByLabel('Username or Email', { exact: true }),
    ).toBeVisible();
    await expect(
      form.getByLabel('Display Name', { exact: true }),
    ).toBeVisible();
    await expect(form.getByLabel('Password', { exact: true })).toBeVisible();
    await expect(
      form.getByLabel('Recovery Phrase', { exact: true }),
    ).toBeVisible();

    // Назад ко входу — форма регистрации закрывается.
    await form.getByRole('button', { name: 'Back to login' }).click();
    await expect(page.getByTestId('register-form')).toHaveCount(0);
    await expect(page.getByTestId('auth-card-title')).toHaveText(
      'Welcome Back',
    );
  });

  test('login: из восстановления можно вернуться ко входу', async ({
    page,
    context,
  }) => {
    await prepare(context, { authenticated: false });
    await openApp(page, '/login');

    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(page.getByTestId('auth-card-title')).toHaveText(
      'Recover Account',
    );

    // Текстовая кнопка внизу формы (плюс иконка-стрелка в заголовке).
    const back = page.getByTestId('back-to-login');
    await expect(back).toBeVisible();
    await expect(back).toHaveText('Back to login');
    await back.click();

    await expect(page.getByTestId('auth-card-title')).toHaveText(
      'Welcome Back',
    );
    await expect(
      page.getByLabel('Username or Email', { exact: true }),
    ).toBeVisible();
  });
});

test.describe('адаптивность', () => {
  test('все страницы: нет JS-ошибок и горизонтального скролла', async ({
    page,
    context,
  }) => {
    await prepare(context);
    const errors = collectPageErrors(page);

    for (const path of [
      ...PAGES,
      sheetPath(getState().dndId),
      sheetPath(getState().dhId),
    ]) {
      await openApp(page, path);
      await expectNoBrokenImages(page, path);
      await expectNoHorizontalOverflow(page);

      // Вертикальный скролл живёт на <main> (html/body в layout-е
      // зафиксированы в 100dvh с overflow: hidden), поэтому он обязан быть
      // скролл-контейнером на каждой странице.
      const overflowY = await page
        .locator('main')
        .evaluate((el) => getComputedStyle(el).overflowY);
      expect(overflowY, `${path}: main — скролл-контейнер`).toMatch(
        /auto|scroll/,
      );
    }

    expect(errors, 'uncaught JS-ошибки на страницах').toEqual([]);
  });

  test('все страницы (ru): нет JS-ошибок и горизонтального скролла', async ({
    page,
    context,
  }) => {
    await prepare(context, { language: 'ru' });
    const errors = collectPageErrors(page);

    for (const path of [
      ...PAGES,
      sheetPath(getState().dndId),
      sheetPath(getState().dhId),
    ]) {
      await openApp(page, path);
      await expectNoBrokenImages(page, `${path} (ru)`);
      await expectNoHorizontalOverflow(page);

      const overflowY = await page
        .locator('main')
        .evaluate((el) => getComputedStyle(el).overflowY);
      expect(overflowY, `${path}: main — скролл-контейнер (ru)`).toMatch(
        /auto|scroll/,
      );
    }

    expect(errors, 'uncaught JS-ошибки на страницах (ru)').toEqual([]);
  });

  test('навигация дашборда: мобильная и десктопная', async ({
    page,
    context,
  }) => {
    await prepare(context);
    await openApp(page, '/');

    // Инструменты живут в одном меню шапки на всех ширинах (UI-3): отдельных
    // кнопок на дашборде нет.
    const tools = page.getByTestId('tools-menu-trigger');
    const compactToggle = page.getByRole('button', {
      name: /switch to (compact|default) view/i,
    });

    await expect(tools).toBeVisible();
    if (isMobile()) {
      // На телефоне кнопка переключения вида не нужна.
      await expect(compactToggle).not.toBeVisible();
    } else {
      await expect(compactToggle).toBeVisible();
    }

    await tools.click();
    await expect(page.getByTestId('tools-backup')).toBeVisible();
    await expect(
      page.getByRole('menuitem', { name: 'Stats Editor' }),
    ).toBeVisible();
  });

  test('единая шапка: бренд на дашборде и чистый /settings из меню', async ({
    page,
    context,
  }) => {
    await prepare(context);
    await openApp(page, '/');

    // После входа шапка не пустая: рядом с иконкой есть название приложения.
    const header = page.getByTestId('app-header');
    await expect(header).toBeVisible();
    await expect(
      header.getByRole('link', { name: 'Back to Dashboard' }),
    ).toContainText('Digital Character Sheets');

    // «Настройки» из меню профиля: возврат ведёт на дашборд, поэтому
    // ?from=%2F не нужен — URL остаётся чистым, шапка та же.
    await header.getByRole('button', { name: /Open user menu/i }).click();
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/settings');
    expect(new URL(page.url()).search, 'без ?from для возврата на /').toBe('');

    await expect(page.getByTestId('app-header')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Profile Settings' }),
    ).toBeVisible();

    // На /settings пункт меню профиля помечен как текущая страница (UI-4),
    // а бренд-ссылка на дашборд — уже нет.
    await expect(
      header.getByRole('link', { name: 'Back to Dashboard' }),
    ).not.toHaveAttribute('aria-current', 'page');
    await header.getByRole('button', { name: /Open user menu/i }).click();
    await expect(
      page.getByRole('menuitem', { name: 'Settings', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
  });

  test(
    'шапка листа: одна строка на планшете и до 768px',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(getState().dhId));

      const header = page.locator('header.app-header');
      const sheetActions = header.locator('.header-sheet-actions');
      const viewActions = header.locator('.header-view-actions');
      const account = header.getByRole('button', { name: /Open user menu/i });

      // Инструменты листа — иконки, поэтому группа занимает ~180px и шапка
      // листа укладывается в ОДНУ строку вплоть до 768px. Ниже 768px
      // включается мобильный компактный вид, где инструменты живут в сайдбаре.
      for (const width of [768, 800, 900, 1024, 1180, 1280, 1299]) {
        await page.setViewportSize({ width, height: 900 });

        // Одна строка: высота шапки без переноса (73/77/93 — зависит от
        // вертикальных паддингов md/lg/xl, но всегда < 100).
        await expect
          .poll(async () => Math.round((await header.boundingBox())!.height))
          .toBeLessThan(100);

        // Все три группы на одной линии.
        await expect
          .poll(async () => {
            const boxes = await Promise.all([
              header.locator('.header-identity').boundingBox(),
              sheetActions.boundingBox(),
              viewActions.boundingBox(),
            ]);
            const centers = boxes.map(
              (box) => box!.y + Math.round(box!.height / 2),
            );
            return Math.max(...centers) - Math.min(...centers);
          })
          .toBeLessThanOrEqual(8);

        // Инструменты листа и иконки приложения на месте, иконки — у правого края.
        await expect(sheetActions).toBeVisible();
        await expect(viewActions).toBeVisible();
        await expect
          .poll(async () =>
            Math.round(
              (await header.boundingBox())!.x +
                (await header.boundingBox())!.width -
                ((await account.boundingBox())!.x +
                  (await account.boundingBox())!.width),
            ),
          )
          .toBeLessThanOrEqual(24);

        // Страница целиком, шапка и скролл-контейнер — без горизонтального
        // «излишка»: это ловит и «уехал вбок корень», и контент шире вьюпорта.
        await expectNoHorizontalOverflow(page);
        const inner = await page.evaluate(() => {
          const header = document.querySelector('header.app-header')!;
          const main = document.querySelector('main')!;
          return {
            header: header.scrollWidth - header.clientWidth,
            main: main.scrollWidth - main.clientWidth,
          };
        });
        expect(
          inner.header,
          `${width}px: шапка не вылезает вбок`,
        ).toBeLessThanOrEqual(1);
        expect(
          inner.main,
          `${width}px: main не вылезает вбок`,
        ).toBeLessThanOrEqual(1);
      }

      // На 768..1023px имя персонажа ужимается, но не в точку: у него есть
      // title с полным именем, а с 1024px оно помещается целиком.
      await page.setViewportSize({ width: 768, height: 900 });
      const name = header.locator('.header-identity h2');
      await expect(name).toBeVisible();
      await expect
        .poll(async () => Math.round((await name.boundingBox())!.width))
        .toBeGreaterThanOrEqual(80);
      await expect(name).toHaveAttribute('title', 'Lucius Varn');
      await page.setViewportSize({ width: 1024, height: 900 });
      await expect
        .poll(async () => Math.round((await name.boundingBox())!.width))
        .toBeGreaterThanOrEqual(150);

      // Без персонажа (дашборд) шапка тоже одной строкой: инструментов листа
      // нет, иконки в правом верхнем углу.
      await openApp(page, '/');
      await page.setViewportSize({ width: 1085, height: 900 });
      await expect(sheetActions).toHaveCount(0);
      const rowOffset = async () => {
        const [identityBox, actionsBox] = await Promise.all([
          header.locator('.header-identity').boundingBox(),
          header.locator('.header-actions').boundingBox(),
        ]);
        return Math.round(
          Math.abs(
            identityBox!.y +
              identityBox!.height / 2 -
              (actionsBox!.y + actionsBox!.height / 2),
          ),
        );
      };
      await expect.poll(rowOffset).toBeLessThanOrEqual(8);
      await expect
        .poll(async () =>
          Math.round(
            (await header.boundingBox())!.x +
              (await header.boundingBox())!.width -
              ((await account.boundingBox())!.x +
                (await account.boundingBox())!.width),
          ),
        )
        // 24 px — гуттер full-шапки на xl; ещё 8 px может добавить
        // вертикальный скролбар, который входит в ширину header.
        .toBeLessThanOrEqual(32);
    },
  );

  /*
    ─── LANDMARK: HEADER_PHONE_IDENTITY ──────────────────────────────────
    UI-45: на телефоне имя и подзаголовок D&D уезжают в «Информацию» —
    шапке остаются логотип и действия (скрываем только когда игра
    реально рисует свои действия в шапке; у DH на телефоне слот пуст, поэтому
    имя остаётся). На планшете и десктопе имя и подзаголовок на месте,
    логотип их не перекрывает.
  */
  test('шапка D&D: идентичность скрыта на телефоне, видна на планшете и десктопе', async ({
    page,
    context,
  }) => {
    interface Box {
      x: number;
      y: number;
      width: number;
      height: number;
    }

    /** Прямоугольники пересекаются больше чем на 1 px (допуск на субпиксели). */
    const boxesOverlap = (a: Box, b: Box): boolean =>
      a.x < b.x + b.width - 1 &&
      b.x < a.x + a.width - 1 &&
      a.y < b.y + b.height - 1 &&
      b.y < a.y + a.height - 1;

    const requireBox = async (
      locator: Locator,
      label: string,
    ): Promise<Box> => {
      const box = await locator.boundingBox();
      expect(box, `${label}: элемент имеет геометрию`).not.toBeNull();
      return box!;
    };

    await prepare(context);
    const state = getState();

    if (isMobile()) {
      await openApp(page, sheetPath(state.dndId));

      for (const width of [320, 360, 412]) {
        await page.setViewportSize({ width, height: 839 });
        const header = page.locator('header.app-header');
        await expect(header).toBeVisible();

        // Игра отдаёт в шапку пилюлю Inspiration — имя, подзаголовок и
        // разделитель скрыты: шапка показывает логотип и действия.
        await expect(header.locator('.header-character-info')).toBeHidden();
        await expect(
          header.locator('.header-character-separator'),
        ).toBeHidden();

        const logo = await requireBox(
          header.locator('img').first(),
          `${width}: логотип`,
        );
        expect(Math.round(logo.width), `${width}: знак 40 px`).toBe(40);
        expect(Math.round(logo.height), `${width}: знак 40 px`).toBe(40);

        const targets: [string, Locator][] = [
          ['Inspiration', header.getByRole('group', { name: 'Inspiration' })],
          ['Share', header.getByTestId('share-button')],
          ['History', header.getByTestId('history-button')],
          [
            'Theme',
            header.getByRole('button', {
              name: /toggle theme|переключить тему/i,
            }),
          ],
          ['User', header.getByRole('button', { name: /Open user menu/i })],
        ];
        const boxes = await Promise.all(
          targets.map(async ([name, target]) => {
            await expect(target, `${width}: ${name} виден`).toBeVisible();
            return [
              name,
              await requireBox(target, `${width}: ${name}`),
            ] as const;
          }),
        );

        for (const [name, box] of boxes) {
          expect(
            boxesOverlap(logo, box),
            `${width}: логотип перекрывает «${name}»`,
          ).toBe(false);
        }
        for (let i = 0; i < boxes.length; i += 1) {
          for (let j = i + 1; j < boxes.length; j += 1) {
            expect(
              boxesOverlap(boxes[i][1], boxes[j][1]),
              `${width}: «${boxes[i][0]}» перекрывает «${boxes[j][0]}»`,
            ).toBe(false);
          }
        }

        // На 412 шапка обязана уложиться в одну строку; на 320–360 действия
        // могут переноситься, но без наложения и горизонтального overflow.
        if (width === 412) {
          await expect
            .poll(async () => Math.round((await header.boundingBox())!.height))
            .toBeLessThan(100);
        }
        // На 320–360 проверяем саму шапку: контент листа в эту полосу не
        // входит, а шапка обязана уложиться без горизонтального излишка.
        const headerOverflow = await page.evaluate(() => {
          const element = document.querySelector('header.app-header');
          const inner = element?.querySelector('.header-inner');
          return {
            header: element ? element.scrollWidth - element.clientWidth : 0,
            inner: inner ? inner.scrollWidth - inner.clientWidth : 0,
          };
        });
        expect(
          headerOverflow.header,
          `${width}: шапка не вылезает вбок`,
        ).toBeLessThanOrEqual(1);
        expect(
          headerOverflow.inner,
          `${width}: строка шапки не вылезает вбок`,
        ).toBeLessThanOrEqual(1);
      }
      await expectNoHorizontalOverflow(page);

      // DH1 на телефоне: слот действий пуст, поэтому имя и подзаголовок
      // остаются, а логотип их не перекрывает.
      await page.setViewportSize({ width: 412, height: 839 });
      await openApp(page, sheetPath(state.dhId));
      const dhHeader = page.locator('header.app-header');
      await expect(dhHeader.locator('.header-character-info')).toBeVisible();
      await expect(dhHeader.locator('.header-identity h2')).toHaveText(
        'Lucius Varn',
      );
      await expect(dhHeader.locator('.header-character-info p')).toBeVisible();
      const dhLogo = await requireBox(
        dhHeader.locator('img').first(),
        'DH: логотип',
      );
      const dhName = await requireBox(
        dhHeader.locator('.header-identity h2'),
        'DH: имя',
      );
      expect(
        boxesOverlap(dhLogo, dhName),
        'DH: логотип не наезжает на имя',
      ).toBe(false);
      await expectNoHorizontalOverflow(page);
      return;
    }

    // Планшет 1024 и десктоп 1440: имя и подзаголовок на месте.
    await openApp(page, sheetPath(state.dndId));
    for (const width of [1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const header = page.locator('header.app-header');
      const info = header.locator('.header-character-info');
      await expect(info).toBeVisible();
      await expect(info.locator('h2')).toHaveText('Seraphina Vael');
      await expect(info.locator('p')).toBeVisible();
      await expect(info.locator('p')).toContainText('Lvl 7');
      const logo = await requireBox(
        header.locator('img').first(),
        `${width}: логотип`,
      );
      const name = await requireBox(info.locator('h2'), `${width}: имя`);
      expect(
        boxesOverlap(logo, name),
        `${width}: логотип не наезжает на имя`,
      ).toBe(false);
      await expectNoHorizontalOverflow(page);
    }

    // Узкий планшет 768–1023: имя остаётся, подзаголовок скрыт правилом
    // NARROW_TABLET_HEADER_LABELS (оно не про UI-45).
    await page.setViewportSize({ width: 768, height: 900 });
    const header = page.locator('header.app-header');
    await expect(header.locator('.header-character-info h2')).toBeVisible();
    await expect(header.locator('.header-character-info p')).toBeHidden();
    await expectNoHorizontalOverflow(page);
  });

  /*
    ─── LANDMARK: HEADER_INSPIRATION_SHORT ────────────────────────────────
    UI-52: на 1024 подзаголовок D&D не влезал в шапку. Владелец решил
    сократить подпись вдохновения до «Insp.»/«Вдохн.» на md–lg (полная — с
    xl), а на md–lg подзаголовку разрешён перенос до 2 строк. EN на 1024
    остаётся в одну строку, RU переносится целиком; полный текст всегда в
    `title`, полное имя группы — в `aria-label`.
  */
  test(
    'шапка D&D: «Insp.»/«Вдохн.» и полный подзаголовок на 1024 (UI-52)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const state = getState();
      const header = page.locator('header.app-header');
      const subtitle = header.locator('.header-character-info p');

      await prepare(context, { language: 'en' });
      await page.setViewportSize({ width: 1024, height: 768 });
      await openApp(page, sheetPath(state.dndId));

      const shortEn = header
        .locator('.header-field-label')
        .filter({ hasText: /^Insp\.$/ });
      const fullEn = header
        .locator('.header-field-label')
        .filter({ hasText: /^Inspiration$/ });

      // EN 1024: подзаголовок целиком в одну строку, подпись короткая.
      await expect(subtitle).toHaveText('Lvl 7 Elf Wizard | Sage');
      await expect(subtitle).toHaveAttribute(
        'title',
        'Lvl 7 Elf Wizard | Sage',
      );
      const en1024 = await readSubtitleMetrics(subtitle);
      expect(
        en1024.scrollWidth,
        '1024 EN: подзаголовок не обрезан по ширине',
      ).toBeLessThanOrEqual(en1024.clientWidth + 1);
      expect(
        en1024.scrollHeight,
        '1024 EN: подзаголовок не обрезан по высоте',
      ).toBeLessThanOrEqual(en1024.clientHeight + 1);
      expect(en1024.lines, '1024 EN: подзаголовок в одну строку').toBe(1);
      await expect(shortEn, '1024 EN: «Insp.» виден').toBeVisible();
      await expect(fullEn, '1024 EN: полная подпись скрыта').toBeHidden();
      await expect(
        header.getByRole('group', { name: 'Inspiration' }),
        'группа вдохновения сохраняет полное имя',
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // 1440 и 1920: полная подпись; подзаголовок в одну строку.
      for (const width of [1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(shortEn, `${width} EN: «Insp.» скрыт`).toBeHidden();
        await expect(fullEn, `${width} EN: «Inspiration» виден`).toBeVisible();
        await expect(subtitle).toHaveText('Lvl 7 Elf Wizard | Sage');
        const metrics = await readSubtitleMetrics(subtitle);
        expect(
          metrics.scrollWidth,
          `${width} EN: подзаголовок не обрезан`,
        ).toBeLessThanOrEqual(metrics.clientWidth + 1);
        expect(metrics.lines, `${width} EN: одна строка`).toBe(1);
      }

      // RU 1024: «Вдохн.», подзаголовок переносится целиком (≤2 строк).
      await prepare(context, { language: 'ru' });
      await page.setViewportSize({ width: 1024, height: 768 });
      await openApp(page, sheetPath(state.dndId));

      const shortRu = header
        .locator('.header-field-label')
        .filter({ hasText: /^Вдохн\.$/ });
      const fullRu = header
        .locator('.header-field-label')
        .filter({ hasText: /^Вдохновение$/ });
      const ruSubtitle = 'Ур. 7 Эльф Волшебник | Мудрец';

      await expect(subtitle).toHaveText(ruSubtitle);
      await expect(subtitle).toHaveAttribute('title', ruSubtitle);
      const ru1024 = await readSubtitleMetrics(subtitle);
      expect(
        ru1024.scrollWidth,
        '1024 RU: подзаголовок не обрезан по ширине',
      ).toBeLessThanOrEqual(ru1024.clientWidth + 1);
      expect(
        ru1024.scrollHeight,
        '1024 RU: подзаголовок не обрезан по высоте',
      ).toBeLessThanOrEqual(ru1024.clientHeight + 1);
      expect(
        ru1024.lines,
        '1024 RU: подзаголовок в 1–2 строки',
      ).toBeGreaterThanOrEqual(1);
      expect(
        ru1024.lines,
        '1024 RU: подзаголовок в 1–2 строки',
      ).toBeLessThanOrEqual(2);
      await expect(shortRu, '1024 RU: «Вдохн.» виден').toBeVisible();
      await expect(fullRu, '1024 RU: полная подпись скрыта').toBeHidden();
      await expect(
        header.getByRole('group', { name: 'Вдохновение' }),
        'группа вдохновения сохраняет полное имя (ru)',
      ).toBeVisible();
      await expect
        .poll(async () => Math.round((await header.boundingBox())!.height))
        .toBeLessThan(100);
      await expectNoHorizontalOverflow(page);

      // RU 1440: полная подпись «Вдохновение».
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(shortRu, '1440 RU: «Вдохн.» скрыт').toBeHidden();
      await expect(fullRu, '1440 RU: «Вдохновение» виден').toBeVisible();
      await expect(subtitle).toHaveText(ruSubtitle);
    },
  );

  test('переключение языка EN ↔ RU', async ({ page, context }) => {
    await prepare(context);
    await openApp(page, '/');

    await expect(page.getByRole('heading', { name: 'My Games' })).toBeVisible();

    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Мои игры' })).toBeVisible();

    await page.getByRole('button', { name: 'RU', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'My Games' })).toBeVisible();
  });

  test('компактный сайдбар есть только на мобильном листе', async ({
    page,
    context,
  }) => {
    await prepare(context);
    await openApp(page, sheetPath(getState().dndId));

    const nav = page.getByRole('navigation');
    if (isMobile()) {
      await expect(nav).toBeVisible();
      // В шапке листа на телефоне нет кнопки меню — всё в сайдбаре.
      await expect(page.getByRole('button', { name: 'Open menu' })).toHaveCount(
        0,
      );
    } else {
      await expect(nav).toHaveCount(0);
      // Компактный вид — это одна колонка, а не телефон: рейл на планшете и
      // десктопе не появляется даже после клика по тумблеру.
      await page
        .getByTestId('app-header')
        .getByRole('button', { name: 'Switch to Compact View', exact: true })
        .click();
      await expect(page.locator('.dnd-sheet.is-compact')).toHaveCount(1);
      await expect(nav).toHaveCount(0);
    }
  });

  test(
    'мобильные секции D&D: переключение и отсутствие скролла',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(getState().dndId));

      for (const [label, selector, sectionId] of [
        ['Ability Scores', '#saving-throws-card', 'stats-section'],
        ['Combat Stats', '#hit-points-card', 'combat-section'],
        ['Inventory & Attunement', '#inventory-box', 'inventory-section'],
      ] as const) {
        await openMobileSection(page, label, sectionId);
        await expect(page.locator(selector + ':visible').first()).toBeVisible();
        // Активный пункт рейла — ровно один и с aria-current (UI-4).
        await expect(
          page.locator('nav button[data-section-id][aria-current="true"]'),
        ).toHaveCount(1);
        await expect(
          page.locator(`nav button[data-section-id="${sectionId}"]`),
        ).toHaveAttribute('aria-current', 'true');
        await expectNoHorizontalOverflow(page);
      }
    },
  );

  test(
    'мобильные секции Dark Heresy: переключение',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(getState().dhId));

      for (const [label, selector, sectionId] of [
        ['Skills', '#skills-section', 'skills-section'],
        ['Talents & Traits', '#talents-section', 'talents-section'],
        ['Equipment', '#equipment-section', 'equipment-section'],
        ['Inventory', '#inventory-section', 'inventory-section'],
      ] as const) {
        await openMobileSection(page, label, sectionId);
        await expect(page.locator(selector + ':visible').first()).toBeVisible();
        await expect(
          page.locator('nav button[data-section-id][aria-current="true"]'),
        ).toHaveCount(1);
        await expect(
          page.locator(`nav button[data-section-id="${sectionId}"]`),
        ).toHaveAttribute('aria-current', 'true');
        await expectNoHorizontalOverflow(page);
      }
    },
  );

  test(
    'контракт CompactNav: каждый пункт рейла ведёт к своей секции',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      const missingSections: string[] = [];
      page.on('console', (message) => {
        if (
          message.type() === 'warning' &&
          message.text().includes('[sheet]')
        ) {
          missingSections.push(message.text());
        }
      });

      for (const characterId of [getState().dndId, getState().dhId]) {
        await openApp(page, sheetPath(characterId));

        const sectionIds = await page
          .locator('nav button[data-section-id]')
          .evaluateAll((nodes) =>
            nodes.map((node) => (node as HTMLElement).dataset.sectionId ?? ''),
          );
        expect(sectionIds.length, 'в рейле есть пункты').toBeGreaterThan(0);

        for (const sectionId of sectionIds) {
          // Прокручиваем в конец, чтобы нажатие проверяло именно переход:
          // со сброшенным в ноль скроллом секция и так оказалась бы сверху.
          await page
            .locator('main')
            .evaluate((element) =>
              element.scrollTo({ top: element.scrollHeight }),
            );
          await waitForScrollSettled(page);

          await page
            .locator(`nav button[data-section-id="${sectionId}"]`)
            .click();
          await waitForScrollSettled(page);

          const geometry = await page.evaluate((id) => {
            const scroller = document.querySelector('main');
            const section = document.getElementById(id);
            if (!scroller || !section) return null;
            const scrollerRect = scroller.getBoundingClientRect();
            const sectionRect = section.getBoundingClientRect();
            return {
              top: sectionRect.top - scrollerRect.top,
              bottom: sectionRect.bottom - scrollerRect.top,
              height: sectionRect.height,
              padding:
                Number.parseFloat(getComputedStyle(scroller).paddingTop) || 0,
              viewport: scroller.clientHeight,
              atBottom:
                scroller.scrollTop + scroller.clientHeight >=
                scroller.scrollHeight - 2,
            };
          }, sectionId);

          expect(
            geometry,
            `секция «${sectionId}» не найдена в DOM`,
          ).not.toBeNull();
          const g = geometry!;
          const description = `${sectionId}: верх в ${Math.round(g.top)} px от main, высота ${Math.round(g.height)}, у конца: ${g.atBottom}`;

          // Якорь на скрытом по высоте узле проходил бы проверку
          // существования, но ничего не показывал.
          expect(g.height, `${sectionId}: секция не схлопнута`).toBeGreaterThan(
            0,
          );

          // Обычный случай: верх секции у верха main, допуск — padding самого
          // main (выше scrollport элемент встать не может, `scrollTop` не
          // уходит в минус). Если лист кончился, а секция целиком помещается
          // во viewport, прокрутка упирается в конец: над секцией остаются
          // закреплённая полоса характеристик и карточка владений, и увести
          // её выше физически нельзя.
          const nearTop = g.top >= -8 && g.top <= g.padding + 8;
          const visibleAtEnd =
            g.atBottom && g.top >= -8 && g.bottom <= g.viewport + 8;
          expect(nearTop || visibleAtEnd, description).toBe(true);
          await expectNoHorizontalOverflow(page);
        }
      }

      expect(missingSections, 'секции из CompactNav не найдены в DOM').toEqual(
        [],
      );
    },
  );

  test(
    '/about: страница о проекте без логина',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, { authenticated: false });
      await openApp(page, '/about');

      await expect(
        page.getByRole('heading', { name: 'About this project' }),
      ).toBeVisible();
      for (const block of [
        'What it is',
        'Stack',
        'Your data',
        'Disclaimer',
        'Links',
      ]) {
        await expect(
          page.getByText(block, { exact: true }),
          `блок «${block}»`,
        ).toBeVisible();
      }
      await expect(page.getByTestId('site-footer')).toBeVisible();
      await expectNoHorizontalOverflow(page);
    },
  );

  test(
    '/privacy: политика в каркасе приложения, без логина',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, { authenticated: false });
      await openApp(page, '/privacy');

      // Документ живёт в общем каркасе: без него со страницы политики нельзя
      // ни сменить язык, ни вернуться в приложение, кроме как через браузер.
      await expect(
        page.getByRole('heading', { name: 'Privacy policy', level: 1 }),
      ).toBeVisible();
      await expect(page.getByTestId('privacy-version')).toContainText(
        /^\w+: \d{4}-\d{2}-\d{2}$/,
      );
      await expect(page.getByTestId('privacy-policy')).toContainText(
        'What data and why',
      );
      await expect(page.getByTestId('privacy-contact')).toBeVisible();
      await expect(page.getByTestId('site-footer')).toBeVisible();
      await expectNoHorizontalOverflow(page);
    },
  );

  test(
    '/terms: соглашение в каркасе приложения, без логина',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, { authenticated: false });
      await openApp(page, '/terms');

      await expect(
        page.getByRole('heading', { name: 'Terms of use', level: 1 }),
      ).toBeVisible();
      await expect(page.getByTestId('terms-version')).toContainText(
        /\d{4}-\d{2}-\d{2}/,
      );
      await expect(page.getByTestId('terms-document')).toContainText(
        'What is not allowed',
      );
      await expect(page.getByTestId('site-footer')).toBeVisible();
      await expectNoHorizontalOverflow(page);
    },
  );

  test(
    'футер: одинаковая раскладка у ядра и листа (desktop)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);

      const layout = async (path: string) => {
        await openApp(page, path);
        const footer = page.getByTestId('site-footer');
        await footer.scrollIntoViewIfNeeded();
        await expect(footer).toBeVisible();
        return page.evaluate(() => {
          const footer = document.querySelector('[data-testid="site-footer"]');
          const row = footer?.firstElementChild as HTMLElement | null;
          if (!row) return null;
          const style = getComputedStyle(row);
          return {
            direction: style.flexDirection,
            justify: style.justifyContent,
            align: style.alignItems,
            textAlign: style.textAlign,
          };
        });
      };

      const core = await layout('/');
      const sheet = await layout(sheetPath(getState().dhId));

      expect(core).not.toBeNull();
      expect(sheet).not.toBeNull();
      // Ширина контейнера у семейств разная (shell vs full), но внутренняя
      // раскладка обязана совпадать: колонка на телефоне, строка с версией
      // слева и ссылками справа на desktop.
      expect(sheet).toEqual(core);
    },
  );

  test(
    'футер ядра: версия, репозиторий, лицензия и /about',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);

      const expectFooter = async (label: string) => {
        const footer = page.getByTestId('site-footer');
        await footer.scrollIntoViewIfNeeded();
        await expect(footer, `${label}: футер есть`).toBeVisible();
        await expect(
          footer.getByTestId('site-footer-version'),
          `${label}: версия в футере`,
        ).toContainText('0.0.0-test');
        // На телефоне хеш коммита скрыт, чтобы строка ссылок осталась одной;
        // данные сборки при этом в `title`.
        await expect(footer.getByTestId('site-footer-version')).toHaveAttribute(
          'title',
          /0000000/,
        );

        // Политика — обязательная ссылка и на телефоне: она должна оставаться
        // на виду, а не уезжать во вторую строку.
        const privacy = footer.getByRole('link', { name: 'Privacy' });
        await expect(privacy).toBeVisible();
        await expect(privacy).toHaveAttribute('href', '/privacy');

        // Соглашение — тоже обязательная ссылка: политика ссылается на него
        // как на договор.
        const terms = footer.getByRole('link', { name: 'Terms' });
        await expect(terms).toBeVisible();
        await expect(terms).toHaveAttribute('href', '/terms');

        const repo = footer.getByRole('link', { name: 'Source code' });
        await expect(repo).toHaveAttribute('target', '_blank');
        await expect(repo).toHaveAttribute('rel', /noopener/);
        await expect(repo).toHaveAttribute(
          'href',
          'https://github.com/digitalcharsheets/digital-character-sheets',
        );
        await expect(
          footer.getByRole('link', { name: 'MIT license' }),
        ).toHaveAttribute('target', '_blank');
        await expect(
          footer.getByRole('link', { name: 'About' }),
        ).toHaveAttribute('href', '/about');

        // Ветка — только с `md`: на телефоне строка компактная.
        await expect(footer.getByTestId('site-footer-branch')).toBeHidden();
        await expectNoHorizontalOverflow(page);
      };

      for (const path of [
        '/',
        '/about',
        '/login',
        '/demo',
        '/settings',
        '/stats-editor',
        '/new',
      ]) {
        await openApp(page, path);
        await expectFooter(path);
        // Ссылка подвала на текущую страницу помечена aria-current, остальные — нет.
        const current = page
          .getByTestId('site-footer')
          .locator('a[aria-current="page"]');
        if (path === '/about') {
          await expect(current).toHaveText('About');
        } else {
          await expect(current).toHaveCount(0);
        }
      }

      await openApp(page, '/new');

      // Линия подвала идёт от края до края, как у шапки: подвал живёт вне
      // колонки контента, поэтому отрицательные поля не должны его обрезать.
      // Сравниваем с `main`, а не с шапкой: подвал внутри скроллящегося
      // контейнера, и на длинной странице его сужает полоса прокрутки.
      const widths = await page.evaluate(() => {
        const main = document.querySelector('main');
        const footer = document.querySelector('[data-testid="site-footer"]');
        if (!main || !footer) return null;
        return {
          main: main.clientWidth,
          footer: Math.round(footer.getBoundingClientRect().width),
          left: Math.round(footer.getBoundingClientRect().left),
        };
      });
      expect(widths, 'геометрия контейнера и подвала').not.toBeNull();
      expect(widths!.left, 'подвал начинается не от края контейнера').toBe(0);
      expect(widths!.footer, 'подвал не на всю ширину контейнера').toBe(
        widths!.main,
      );

      // Футер — строка по контенту, а не половина экрана. На короткой
      // странице он совпадает с низом main; если вьюпорт короче контента
      // (например, iPhone), проверяем то же у нижнего края прокрутки.
      // Требование «/new не скроллится» зависело от высоты устройства, а не
      // от поведения футера.
      const geometry = await page.evaluate(() => {
        const main = document.querySelector('main');
        const footer = document.querySelector(
          '[data-testid="site-footer"]',
        ) as HTMLElement | null;
        if (!main || !footer) return null;
        const mainRect = main.getBoundingClientRect();
        const footerRect = footer.getBoundingClientRect();
        return {
          scrollable: main.scrollHeight > main.clientHeight + 1,
          gapBelow: Math.round(mainRect.bottom - footerRect.bottom),
          footerHeight: Math.round(footerRect.height),
          mainHeight: Math.round(mainRect.height),
        };
      });
      expect(geometry, 'футер измерен').not.toBeNull();
      expect(geometry!.footerHeight).toBeLessThan(geometry!.mainHeight / 2);

      if (geometry!.scrollable) {
        await page.evaluate(() => {
          const main = document.querySelector('main');
          if (main) main.scrollTop = main.scrollHeight;
        });
        await page.waitForTimeout(100);
        const gapAtBottom = await page.evaluate(() => {
          const main = document.querySelector('main');
          const footer = document.querySelector(
            '[data-testid="site-footer"]',
          ) as HTMLElement | null;
          if (!main || !footer) return null;
          return Math.round(
            main.getBoundingClientRect().bottom -
              footer.getBoundingClientRect().bottom,
          );
        });
        expect(gapAtBottom, 'футер у нижнего края').not.toBeNull();
        expect(gapAtBottom, 'под футером нет пустоты').toBeLessThanOrEqual(1);
      } else {
        expect(
          geometry!.gapBelow,
          'под футером нет пустоты',
        ).toBeLessThanOrEqual(1);
      }

      await openApp(page, sheetPath(getState().dhId));
      await expectFooter('лист персонажа');

      await openApp(page, `/character/${getState().dhId}/history`);
      await expectFooter('история листа');

      // Админка — под админским аккаунтом.
      await prepare(context, { account: 'admin' });
      await openApp(page, '/admin');
      await expectFooter('/admin');

      // Гостевая ссылка — без логина.
      const share = readGuestShare();
      test.skip(!share, 'нет DCS_VISUAL_DATA_DIR: ссылка не засеяна');
      await prepare(context, { authenticated: false });
      await openApp(page, `/share/${share!.token}`);
      await expectFooter('гостевая ссылка');
    },
  );

  test(
    'иконка вкладки: страницы ядра и листы игр',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);

      // Эффективная иконка: ссылка, которой владеет компоновка листа, либо
      // иконка ядра от Next (`app/favicon.ico`).
      const iconHrefs = () =>
        page.evaluate(() => {
          const dynamic = document.getElementById(
            'dynamic-favicon',
          ) as HTMLLinkElement | null;
          const all = Array.from(
            document.querySelectorAll<HTMLLinkElement>("link[rel*='icon']"),
          ).map((link) => link.href);
          return dynamic ? [dynamic.href, ...all] : all;
        });
      const statusOf = (href: string) =>
        page.evaluate(async (url) => {
          const response = await fetch(url, { cache: 'no-store' });
          return response.status;
        }, href);

      // Страницы ядра без DynamicFavicon должны отдавать ссылку на favicon:
      // без неё браузер получает 404 на /favicon.ico.
      for (const path of ['/', '/login', '/settings', '/stats-editor']) {
        await openApp(page, path);
        const icons = await iconHrefs();
        expect(icons.length, `${path}: есть link rel=icon`).toBeGreaterThan(0);
        for (const href of icons) {
          expect(await statusOf(href), `${path}: ${href}`).toBe(200);
        }
      }

      // Админка — под админским аккаунтом: обычному пользователю страница
      // отдаёт 403 с клиентским редиректом, и проверять там иконки нечего.
      await prepare(context, { account: 'admin' });
      await openApp(page, '/admin');
      const adminIcons = await iconHrefs();
      expect(adminIcons.length, '/admin: есть link rel=icon').toBeGreaterThan(
        0,
      );
      for (const href of adminIcons) {
        expect(await statusOf(href), `/admin: ${href}`).toBe(200);
      }

      await prepare(context);

      await openApp(page, sheetPath(getState().dndId));
      const dndIcon = (await iconHrefs())[0];
      expect(dndIcon, 'лист D&D: иконка').toBeTruthy();
      expect(await statusOf(dndIcon), 'лист D&D: иконка отдаётся').toBe(200);

      await openApp(page, sheetPath(getState().dhId));
      const dhIcon = (await iconHrefs())[0];
      expect(dhIcon, 'лист DH: иконка').toBeTruthy();
      expect(await statusOf(dhIcon), 'лист DH: иконка отдаётся').toBe(200);
      expect(dhIcon, 'у редакций разные иконки').not.toBe(dndIcon);

      // Размер объявлен: без него Chromium считает иконку 16×16 и может
      // предпочесть кадр 16 из favicon.ico.
      expect(
        await page.evaluate(
          () =>
            document.getElementById('dynamic-favicon')?.getAttribute('sizes') ??
            null,
        ),
        'у иконки вкладки объявлен размер',
      ).toBe('32x32');

      // Метка на текущем узле: после SPA-перехода узла быть не должно.
      // Chromium не перечитывает иконку при смене href, поэтому компонент
      // обязан пересоздавать link, а не переписывать его.
      await page.evaluate(() => {
        document
          .getElementById('dynamic-favicon')
          ?.setAttribute('data-favicon-probe', 'dh');
      });

      // SPA-переход: со листа на дашборд иконка возвращается к ядру.
      await page
        .getByRole('link', { name: /Back to dashboard/i })
        .first()
        .click();
      await page.waitForURL((url) => url.pathname === '/');
      // Эффект `DynamicFavicon` выполняется после коммита: даём ему кадр,
      // иначе читаем ещё старую иконку.
      await expect.poll(async () => (await iconHrefs())[0]).not.toBe(dhIcon);
      expect(
        await page.evaluate(
          () =>
            document
              .getElementById('dynamic-favicon')
              ?.hasAttribute('data-favicon-probe') ?? false,
        ),
        'узел иконки пересоздан, а не переписан',
      ).toBe(false);
      const coreIcon = (await iconHrefs())[0];
      expect(coreIcon, 'на дашборде иконка ядра').toBeTruthy();
      expect(await statusOf(coreIcon), 'иконка ядра отдаётся').toBe(200);
    },
  );

  test(
    'версия показывается только в футере',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, { authenticated: false });

      // Версия показывается только в футере: в карточке логина, на лендинге и
      // в меню профиля её быть не должно.
      for (const path of ['/login', '/demo']) {
        await openApp(page, path);
        await expect(
          page.getByTestId('app-version'),
          `${path}: старой подписи нет`,
        ).toHaveCount(0);
        await page.getByTestId('site-footer').scrollIntoViewIfNeeded();
        await expect(
          page.getByTestId('site-footer-version'),
          `${path}: версия в футере`,
        ).toContainText('0.0.0-test');
      }
    },
  );

  test(
    'узкий экран 360×640: дашборд, лист и диалог без переполнения',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      // Отдельного проекта под 360×640 нет: меняем ширину на лету, чтобы
      // не плодить второй набор эталонов.
      await page.setViewportSize({ width: 360, height: 640 });

      await openApp(page, '/');
      await expectNoHorizontalOverflow(page);

      await openApp(page, sheetPath(getState().dhId));
      await expectNoHorizontalOverflow(page);

      await openMobileSection(page, 'Inventory', 'inventory-section');
      await expect(
        page.locator('#inventory-section:visible').first(),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);

      await openDialog(page, 'House Rules', true);
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // Ландшафт 640×360: рейл выше окна и обязан прокручиваться, иначе
      // нижние пункты недостижимы. Это тот же телефонный режим, но низкий.
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width: 640, height: 360 });
      await openApp(page, sheetPath(getState().dhId));

      const rail = page.getByRole('navigation');
      const railGeometry = await rail.evaluate((element) => ({
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      }));
      expect(
        railGeometry.scrollHeight,
        'в ландшафте рейл выше окна',
      ).toBeGreaterThan(railGeometry.clientHeight);

      // Клик по последнему пункту авто-прокручивает рейл — пункт достижим.
      await openMobileSection(page, 'Inventory', 'inventory-section');
      await expect(
        page.locator('#inventory-section:visible').first(),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
    },
  );

  test(
    'stats-editor: карточки персонажей вместо широкой таблицы',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/stats-editor');

      const cards = page.locator('[data-testid^="bulk-card-"]');
      await expect(cards.first()).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // Таблица с min-width 700–900 px на 412 px резала правые колонки
      // посреди слова; в карточке каждое поле обязано быть в пределах экрана.
      const offscreen = await cards.first().evaluate((card) => {
        const width = window.innerWidth;
        return Array.from(card.querySelectorAll('input, button')).filter(
          (element) => {
            const box = element.getBoundingClientRect();
            return box.width > 0 && (box.right > width + 1 || box.left < -1);
          },
        ).length;
      });
      expect(offscreen, 'в карточке нет полей за экраном').toBe(0);
    },
  );

  test(
    'минимальный размер тач-целей в шапке и рейле',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/');

      const targets = [
        page.getByTestId('tools-menu-trigger'),
        page.getByRole('button', { name: /toggle theme/i }),
        page.getByRole('button', { name: /^EN$/ }),
      ];

      for (const target of targets) {
        const box = await target.boundingBox();
        expect(box, 'кнопка должна иметь размер').not.toBeNull();
        expect(box!.width, 'ширина тач-цели').toBeGreaterThanOrEqual(32);
        expect(box!.height, 'высота тач-цели').toBeGreaterThanOrEqual(32);
      }

      // Кнопки компактного рейла — такие же цели, как шапка.
      await openApp(page, sheetPath(getState().dhId));
      const railButtons = page.locator('nav button[data-section-id]');
      const railCount = await railButtons.count();
      expect(railCount, 'в рейле есть кнопки').toBeGreaterThan(0);
      for (let index = 0; index < railCount; index += 1) {
        const box = await railButtons.nth(index).boundingBox();
        expect(box, 'кнопка рейла имеет размер').not.toBeNull();
        expect(box!.width, 'ширина кнопки рейла').toBeGreaterThanOrEqual(32);
        expect(box!.height, 'высота кнопки рейла').toBeGreaterThanOrEqual(32);
      }
    },
  );

  test(
    'инструменты листа: иконки с подсказками и состоянием',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(getState().dhId));

      const header = page.getByTestId('app-header');
      const notes = header.getByRole('button', { name: 'Notes', exact: true });
      const journal = header.getByRole('button', {
        name: 'Quest Journal',
        exact: true,
      });
      const notesToggle = header.getByRole('button', {
        name: 'Hide Notes',
        exact: true,
      });
      const editToggle = header.getByTestId('edit-mode-toggle');

      // Тумблер единого режима правки один на лист: в шапке desktop/tablet,
      // дубля в рейле нет.
      await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(1);
      await expect(page.getByRole('navigation')).toHaveCount(0);

      // Кнопки доступны по имени, хотя видимого текста нет: на имя опираются
      // и openDialog(), и скриншот-тесты диалогов.
      for (const button of [notes, journal, notesToggle, editToggle]) {
        await expect(button).toBeVisible();
      }
      await expect(notes, 'у кнопки только иконка, без подписи').toHaveText('');

      // Подсказка при наведении заменяет подпись.
      await notes.hover();
      await expect(page.getByRole('tooltip')).toHaveText('Notes');

      // Состояние переключателя заметок живёт в aria-pressed.
      await expect(notesToggle).toHaveAttribute('aria-pressed', 'true');
      await notesToggle.click();
      const showNotes = header.getByRole('button', {
        name: 'Show Notes',
        exact: true,
      });
      await expect(showNotes).toHaveAttribute('aria-pressed', 'false');
      await showNotes.click();
      await expect(
        header.getByRole('button', { name: 'Hide Notes', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');

      // Единый тумблер правки: «Edit» → «Done», состояние — в aria-pressed,
      // подпись продублирована в подсказке.
      await expect(editToggle).toHaveAttribute('aria-pressed', 'false');
      await expect(editToggle).toHaveAttribute('aria-label', 'Edit');
      await page.mouse.move(5, 5);
      await editToggle.hover();
      await expect(
        page.getByRole('tooltip').filter({ hasText: 'Edit' }),
      ).toHaveText('Edit');
      await editToggle.click();
      await expect(editToggle).toHaveAttribute('aria-pressed', 'true');
      await expect(editToggle).toHaveAttribute('aria-label', 'Done');
      await expect(
        header.getByRole('button', { name: 'Done', exact: true }),
      ).toBeVisible();
      await editToggle.click();
      await expect(editToggle).toHaveAttribute('aria-pressed', 'false');
      await expect(editToggle).toHaveAttribute('aria-label', 'Edit');

      // Иконочные кнопки не должны стать мельче тач-цели на планшете.
      for (const button of [notes, journal, notesToggle, editToggle]) {
        const box = await button.boundingBox();
        expect(box, 'кнопка должна иметь размер').not.toBeNull();
        expect(box!.width, 'ширина тач-цели').toBeGreaterThanOrEqual(32);
        expect(box!.height, 'высота тач-цели').toBeGreaterThanOrEqual(32);
      }
    },
  );

  test(
    'мобильный рейл: единый тумблер правки и hideNotes',
    { tag: ['@fast', '@mobile'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(getState().dhId));

      const nav = page.getByRole('navigation');
      const toggle = editModeToggle(page);
      await expect(toggle).toHaveCount(1);
      await expect(nav.getByTestId('edit-mode-toggle')).toBeVisible();
      // В шапке на телефоне инструментов листа нет: тумблер только в рейле.
      await expect(
        page.getByRole('banner').getByTestId('edit-mode-toggle'),
      ).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await expect(toggle).toHaveAttribute('aria-label', 'Edit');

      // Переключатель заметок остаётся рядом с тумблером правки.
      const hideNotes = nav.getByRole('button', {
        name: 'Hide Notes',
        exact: true,
      });
      await expect(hideNotes).toBeVisible();
      await hideNotes.click();
      const showNotes = nav.getByRole('button', {
        name: 'Show Notes',
        exact: true,
      });
      await expect(showNotes).toBeVisible();
      await showNotes.click();
      await expect(
        nav.getByRole('button', { name: 'Hide Notes', exact: true }),
      ).toBeVisible();

      // Тач-цель тумблера — не меньше 32 px, как у остальных кнопок рейла.
      const box = await toggle.boundingBox();
      expect(box, 'тумблер рейла имеет размер').not.toBeNull();
      expect(box!.width, 'ширина тумблера').toBeGreaterThanOrEqual(32);
      expect(box!.height, 'высота тумблера').toBeGreaterThanOrEqual(32);

      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(toggle).toHaveAttribute('aria-label', 'Done');
      await expect(
        nav.getByRole('button', { name: 'Done', exact: true }),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="edit-button"]:visible'),
      ).toHaveCount(0);
      await expect(
        page.locator('[data-testid="save-button"]:visible'),
      ).toHaveCount(0);
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await expect(toggle).toHaveAttribute('aria-label', 'Edit');
    },
  );

  test(
    'Display Settings: смена UI Scale на 80% не двигает корень',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(getState().dhId));

      // Ровно путь пользователя: профиль → Display Settings → UI Scale 80%.
      // Пока диалог открыт, Radix ставит body.style.overflow = 'hidden'
      // инлайном и перебивает наш `overflow: clip`; если оболочка приложения
      // остаётся в потоке, у body появляется прокручиваемый «излишек»
      // (125dvh при 80%) и корень можно сдвинуть — тогда «уезжают» шапка
      // и левое меню. Оболочка вне потока (position: fixed),
      // поэтому сдвигать нечего.
      await page.getByRole('button', { name: /Open user menu/i }).click();
      await page.getByRole('menuitem', { name: /Display Settings/i }).click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor();

      const decrease = dialog.getByRole('button', {
        name: 'Decrease UI scale',
      });
      for (let i = 0; i < 2; i += 1) {
        await decrease.click();
        await page.waitForTimeout(200);
      }
      await expect(dialog).toContainText('80%');

      // Пока диалог открыт: body реально переключён на overflow: hidden.
      await expect
        .poll(async () =>
          page.evaluate(() => getComputedStyle(document.body).overflow),
        )
        .toBe('hidden');

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await page.waitForTimeout(400);

      const state = async () =>
        page.evaluate(() => {
          const wrapper = document.querySelector(
            '[data-ui-scale-wrapper]',
          ) as HTMLElement;
          return {
            scale: getComputedStyle(document.documentElement)
              .getPropertyValue('--ui-scale')
              .trim(),
            rootTop: document.documentElement.scrollTop,
            rootLeft: document.documentElement.scrollLeft,
            bodyTop: document.body.scrollTop,
            bodyLeft: document.body.scrollLeft,
            wrapperTop: Math.round(wrapper.getBoundingClientRect().top),
            wrapperLeft: Math.round(wrapper.getBoundingClientRect().left),
            wrapperPosition: getComputedStyle(wrapper).position,
          };
        });

      const afterScale = await state();
      expect(afterScale.scale, 'масштаб применён').toBe('0.8');
      expect(afterScale.wrapperPosition, 'оболочка вне потока').toBe('fixed');
      expect(
        {
          rootTop: afterScale.rootTop,
          rootLeft: afterScale.rootLeft,
          bodyTop: afterScale.bodyTop,
          bodyLeft: afterScale.bodyLeft,
        },
        'после закрытия диалога корень на месте',
      ).toEqual({ rootTop: 0, rootLeft: 0, bodyTop: 0, bodyLeft: 0 });
      expect(afterScale.wrapperTop, 'оболочка не уехала вверх').toBe(0);
      expect(afterScale.wrapperLeft, 'оболочка не уехала вбок').toBe(0);

      // И переход между секциями при 80% тоже ничего не сдвигает.
      await page
        .getByRole('navigation')
        .getByRole('button', { name: 'Inventory', exact: true })
        .click();
      await page.waitForTimeout(600);
      const afterSection = await state();
      expect(afterSection.scale).toBe('0.8');
      expect(
        {
          rootTop: afterSection.rootTop,
          rootLeft: afterSection.rootLeft,
          bodyTop: afterSection.bodyTop,
          bodyLeft: afterSection.bodyLeft,
        },
        'после смены секции корень на месте',
      ).toEqual({ rootTop: 0, rootLeft: 0, bodyTop: 0, bodyLeft: 0 });
      expect(afterSection.wrapperTop).toBe(0);
    },
  );

  test(
    'масштаб интерфейса ≠ 100%: корень не прокручивается',
    { tag: '@mobile' },
    async ({ page, context }) => {
      for (const scale of ['0.5', '0.8', '1.25', '1.5']) {
        await prepare(context);
        await context.addInitScript((value) => {
          try {
            localStorage.setItem('ui-scale', value);
          } catch {
            /* storage недоступен — не критично */
          }
        }, scale);
        await openApp(page, sheetPath(getState().dhId));
        await page.waitForFunction(
          (value) =>
            getComputedStyle(document.documentElement)
              .getPropertyValue('--ui-scale')
              .trim() === value,
          scale,
        );

        const header = page.locator('header.app-header');
        const nav = page.getByRole('navigation');
        // Масштаб меняет ЭФФЕКТИВНУЮ ширину: при 50% на телефоне лист
        // перестраивается в планшетный и рейла уже нет. Переход к секции
        // проверяем тем путём, который в этом режиме доступен.
        const hasRail = (await nav.count()) > 0;
        const before = {
          header: (await header.boundingBox())!.y,
          headerX: (await header.boundingBox())!.x,
          nav: hasRail ? (await nav.boundingBox())!.y : null,
        };

        // Переход между секциями — именно он вызывал scrollIntoView по корню.
        if (hasRail) {
          await nav
            .getByRole('button', { name: 'Inventory', exact: true })
            .click();
        } else {
          await page.evaluate(() => {
            document
              .getElementById('inventory-section')
              ?.scrollIntoView({ block: 'start' });
          });
        }
        await page.waitForTimeout(600);

        // UIScaleWrapper раскладывается в 1/scale раз больше вьюпорта,
        // поэтому body получает «лишнюю» высоту/ширину. overflow: clip
        // на html/body не даёт корню сдвинуться — иначе шапка и левое
        // меню уезжали вверх/вбок (баг «меню убегает»).
        const root = await page.evaluate(() => ({
          top: document.documentElement.scrollTop,
          left: document.documentElement.scrollLeft,
          bodyTop: document.body.scrollTop,
          bodyLeft: document.body.scrollLeft,
        }));
        expect(root, `масштаб ${scale}: корень остаётся на месте`).toEqual({
          top: 0,
          left: 0,
          bodyTop: 0,
          bodyLeft: 0,
        });
        expect(
          Math.abs((await header.boundingBox())!.y - before.header),
          `масштаб ${scale}: шапка на месте`,
        ).toBeLessThanOrEqual(1);
        if (hasRail) {
          expect(
            Math.abs((await nav.boundingBox())!.y - before.nav!),
            `масштаб ${scale}: левое меню на месте`,
          ).toBeLessThanOrEqual(1);
        }

        // `expectNoHorizontalOverflow` здесь не годится: при масштабе ≠ 100%
        // scrollWidth body намеренно больше вьюпорта (обёртка раскладывается
        // в 1/scale раз крупнее и масштабируется трансформом). Проверяем то,
        // что важно: «лишним» размером нельзя уехать ни вбок, ни вниз.
        // mobile WebKit не поддерживает mouse.wheel; пробуем сдвинуть корень
        // программно, чтобы проверить тот же CSS-запрет.
        if (test.info().project.use.browserName === 'webkit' && isMobile()) {
          await page.evaluate(() => window.scrollTo({ left: 400, top: 0 }));
        } else {
          await page.mouse.move(200, 300);
          await page.mouse.wheel(400, 0);
        }
        await page.waitForTimeout(300);
        const shifted = await page.evaluate(() => ({
          root: document.documentElement.scrollLeft,
          body: document.body.scrollLeft,
        }));
        expect(shifted, 'горизонтально корень тоже не двигается').toEqual({
          root: 0,
          body: 0,
        });
        expect(
          Math.abs((await header.boundingBox())!.x - before.headerX),
          `масштаб ${scale}: шапка не сдвинулась вбок`,
        ).toBeLessThanOrEqual(1);

        // Оболочка масштабируется трансформом, поэтому её layout-размер
        // намеренно больше вьюпорта — проверяем ВИЗУАЛЬНЫЙ прямоугольник:
        // после масштаба он обязан совпадать с вьюпортом.
        const shell = await page.evaluate(() => {
          const rect = document
            .querySelector('[data-ui-scale-wrapper]')!
            .getBoundingClientRect();
          return {
            left: Math.round(rect.left),
            top: Math.round(rect.top),
            right: Math.round(rect.right),
            bottom: Math.round(rect.bottom),
            w: window.innerWidth,
            h: window.innerHeight,
          };
        });
        expect(
          shell.left,
          `масштаб ${scale}: оболочка не уехала влево`,
        ).toBeGreaterThanOrEqual(-1);
        expect(
          shell.top,
          `масштаб ${scale}: оболочка не уехала вверх`,
        ).toBeGreaterThanOrEqual(-1);
        expect(
          shell.right - shell.w,
          `масштаб ${scale}: оболочка вписана по ширине`,
        ).toBeLessThanOrEqual(1);
        expect(
          shell.bottom - shell.h,
          `масштаб ${scale}: оболочка вписана по высоте`,
        ).toBeLessThanOrEqual(1);
      }
    },
  );
});

test.describe('единый режим правки листа', { tag: '@fast' }, () => {
  test('лист открывается в просмотре: полей ввода и по-блочных кнопок нет', async ({
    page,
    context,
  }) => {
    await prepare(context);
    const mobile = isMobile();
    for (const id of [getState().dndId, getState().dhId]) {
      await openApp(page, sheetPath(id));
      await expectViewMode(page);
      await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(1);
      // Быстрые действия в просмотре видны по замыслу: чекбоксы/радио,
      // карточка хитов (поле «+/-» и заметка к хитам пишут сразу) и форма
      // «Add experience» у прогресса (UI-51: добавляет опыт без входа в
      // правку). Остальных полей ввода данных в просмотре быть не должно.
      const strayInputs = await page
        .locator(
          'main input:not([type="checkbox"]):not([type="radio"]):visible, main textarea:visible, main select:visible',
        )
        .evaluateAll(
          (nodes) =>
            nodes.filter(
              (node) =>
                !node.closest('[id$="hit-points-card"]') &&
                !node.closest('[data-testid="dnd-exp-form"]'),
            ).length,
        );
      expect(strayInputs, 'поля ввода данных вне быстрых действий').toBe(0);
      for (const testId of [
        'edit-button',
        'save-button',
        'compact-stats-edit-button',
      ]) {
        await expect(page.getByTestId(testId)).toHaveCount(0);
      }
      if (mobile) {
        await expect(
          page.getByRole('navigation').getByTestId('edit-mode-toggle'),
        ).toBeVisible();
        await expect(
          page.getByRole('banner').getByTestId('edit-mode-toggle'),
        ).toHaveCount(0);
      } else {
        await expect(
          page.getByRole('banner').getByTestId('edit-mode-toggle'),
        ).toBeVisible();
        await expect(page.getByRole('navigation')).toHaveCount(0);
      }
    }
  });

  test(
    'глобальная правка: один тумблер открывает все секции (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(getState().dhId));

      const toggle = editModeToggle(page);
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await startEditing(page);
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(toggle).toHaveAttribute('aria-label', 'Done');
      await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(1);

      // Один вход в правку открывает поля во всех секциях одновременно.
      for (const sectionId of [
        'info-section',
        'progression-section',
        'skills-section',
        'equipment-section',
        'inventory-section',
      ]) {
        const section = page.locator(`#${sectionId}:visible`).first();
        await expect(section, `${sectionId}: секция видна`).toBeVisible();
        await expect(
          section
            .locator('input:visible, textarea:visible, select:visible')
            .first(),
          `${sectionId}: поля открыты в правке`,
        ).toBeVisible();
      }
      await expect(
        page.locator('[data-testid="edit-button"]:visible'),
      ).toHaveCount(0);
      await expect(
        page.locator('[data-testid="save-button"]:visible'),
      ).toHaveCount(0);

      // «Готово» возвращает просмотр: полей и по-блочных кнопок снова нет.
      await leaveEditMode(page, 'save');
      await expectViewMode(page);
      await expect(
        page.locator(
          'main input:not([type="checkbox"]):not([type="radio"]):visible, main textarea:visible, main select:visible',
        ),
      ).toHaveCount(0);
    },
  );

  test('подписи тумблера по-русски: Редактировать и Готово', async ({
    page,
    context,
  }) => {
    await prepare(context, { language: 'ru' });
    await openApp(page, sheetPath(getState().dhId));

    const toggle = editModeToggle(page);
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(toggle).toHaveAttribute('aria-label', 'Редактировать');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).toHaveAttribute('aria-label', 'Готово');
    await leaveEditMode(page, 'save');
    await expectViewMode(page);
    await expect(toggle).toHaveAttribute('aria-label', 'Редактировать');
  });
});

test(
  'планшетные ширины: нет горизонтального скролла',
  { tag: '@desktop' },
  async ({ page, context }) => {
    await prepare(context);

    // 768..1299 — «планшетная» полоса: здесь возможны двухрядная шапка и
    // «уезжание» левого меню, поэтому нужен пиксельный контроль.
    //
    // 45 переходов по страницам — штатно дольше стандартных 90 с на загруженном
    // стенде; это не повод резать покрытие, поэтому тест помечен медленным.
    test.slow();
    for (const width of [768, 1024, 1200]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of [
        ...PAGES,
        sheetPath(getState().dndId),
        sheetPath(getState().dhId),
      ]) {
        await openApp(page, path);
        await expectNoHorizontalOverflow(page);
        const overflow = await page
          .locator('main')
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(
          overflow,
          `${path} @${width}px: контент шире скролл-контейнера`,
        ).toBeLessThanOrEqual(1);
      }
    }
  },
);

test('нет дублей id на страницах', async ({ page, context }) => {
  await prepare(context);

  const duplicates = () =>
    page.evaluate(() => {
      const seen = new Map<string, number>();
      for (const el of document.querySelectorAll('[id]')) {
        seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
      }
      return [...seen.entries()]
        .filter(([, count]) => count > 1)
        .map(([id, count]) => `${id} x${count}`);
    });

  // Дубли id ломают htmlFor/aria-* и селекторы `#...` в тестах.
  // Реальный пример: лист компаньона переиспользует секции персонажа
  // (`stats-card`, `hit-points-card`, ...) — поэтому копии получают
  // префикс `companion-`.
  for (const path of [
    '/',
    sheetPath(getState().dndId),
    sheetPath(getState().dhId),
    '/settings',
    '/stats-editor',
  ]) {
    await openApp(page, path);
    await page.waitForTimeout(300);
    expect(await duplicates(), `${path}: дубли id`).toEqual([]);
  }

  // И с открытым диалогом поверх листа (на телефоне он открывается из
  // компактного сайдбара, на десктопе — из шапки; helper умеет оба пути).
  await openApp(page, sheetPath(getState().dhId));
  await openDialog(page, 'Notes', isMobile());
  await page.waitForTimeout(300);
  expect(await duplicates(), 'лист с открытым диалогом: дубли id').toEqual([]);
});

test(
  'клавиатура: иконочные инструменты листа работают с Enter',
  { tag: '@desktop' },
  async ({ page, context }) => {
    await prepare(context);
    await openApp(page, sheetPath(getState().dhId));

    const header = page.getByTestId('app-header');
    const toggle = header.getByRole('button', {
      name: 'Hide Notes',
      exact: true,
    });
    await toggle.focus();
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Enter');

    // Состояние переключается и доступно скринридеру.
    const switched = header.getByRole('button', {
      name: 'Show Notes',
      exact: true,
    });
    await expect(switched).toHaveAttribute('aria-pressed', 'false');
    await switched.focus();
    await page.keyboard.press(' ');
    await expect(
      header.getByRole('button', { name: 'Hide Notes', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  },
);

test('фокус: Escape закрывает Display Settings и возвращает фокус', async ({
  page,
  context,
}) => {
  await prepare(context);
  await openApp(page, '/');

  await page.getByRole('button', { name: /Open user menu/i }).click();
  await page.getByRole('menuitem', { name: /Display Settings/i }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();

  // Фокус-трап: Tab не должен уводить фокус из диалога.
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => {
      const active = document.activeElement;
      const dialogEl = document.querySelector('[role="dialog"]');
      return !!(active && dialogEl && dialogEl.contains(active));
    });
    expect(inside, `Tab #${i + 1}: фокус остаётся в диалоге`).toBe(true);
  }

  // Триггер (пункт меню) исчезает вместе с меню, поэтому фокус обязан
  // вернуться на кнопку профиля, а не «упасть» на body (см.
  // returnFocusRef в DisplaySettingsModal).
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('button', { name: /Open user menu/i }),
  ).toBeFocused();
});

test(
  'длинное имя персонажа: шапка не ломается на 768/1024/1280',
  { tag: '@desktop' },
  async ({ page }) => {
    const LONG_NAME =
      'Александра-Мария фон дер Вельденштайн цу Штайнберг унд Ротенбург';

    // Отдельный аккаунт и персонаж: фикстуры визуальных тестов не трогаем,
    // иначе поехали бы эталоны дашборда. Данные — у сидированного DH-листа.
    const dhPayload = await seededCharacterPayload('dh');
    const username = `long-name-${Date.now()}`;
    const password = 'long-name-password-1';
    const registered = await page.request.post('/api/auth/register', {
      data: {
        username,
        password,
        displayName: 'Long Name',
        recoveryPhrase: 'amber cobalt lantern silver ember frost',
        consent: true,
        privacyVersion: PRIVACY_VERSION,
        termsVersion: TERMS_VERSION,
      },
    });
    expect([200, 201], 'регистрация аккаунта').toContain(registered.status());

    const created = await page.request.post('/api/characters', {
      data: { ...dhPayload, name: LONG_NAME },
    });
    expect([200, 201], 'создание персонажа').toContain(created.status());
    const { id } = (await created.json()) as { id: string };

    await page.context().clearCookies();
    await signInViaUI(page, { username, password });

    for (const width of [768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await openApp(page, sheetPath(id));

      const header = page.locator('header.app-header');
      await expect
        .poll(async () => Math.round((await header.boundingBox())!.height))
        .toBeLessThan(100);
      const name = header.locator('.header-identity h2');
      await expect(name).toHaveAttribute('title', LONG_NAME);
      await expect
        .poll(async () => Math.round((await name.boundingBox())!.width))
        .toBeGreaterThanOrEqual(90);
      await expectNoHorizontalOverflow(page);
    }
  },
);

test.describe('вид листа: компактный и обычный', () => {
  /*
    Тумблер в шапке складывает лист в ОДНУ КОЛОНКУ: панели друг под другом
    на всю ширину, все секции на месте, рейла нет, шрифт обычный. Телефонная
    подача (рейл и одна секция) включается только шириной < 768, поэтому
    `navigation` здесь нет ни в одном состоянии.
  */
  test(
    'переключатель вида: компактный ↔ обычный',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(getState().dhId));

      const toggle = page
        .getByTestId('app-header')
        .getByRole('button', { name: 'Switch to Compact View', exact: true });

      // ── обычный вид ────────────────────────────────────────────────────
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expect(page.locator('.dh-sheet.is-compact')).toHaveCount(0);

      // ── включаем компактный ───────────────────────────────────────────
      await toggle.click();
      await expect(page.locator('.dh-sheet.is-compact')).toHaveCount(1);
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expect(
        page
          .getByTestId('app-header')
          .getByRole('button', { name: 'Switch to Default View', exact: true }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      const columns = await page
        .locator('.dh-sheet .sheet-info-grid')
        .evaluate(
          (element) =>
            getComputedStyle(element)
              .gridTemplateColumns.split(' ')
              .filter(Boolean).length,
        );
      expect(columns, 'компакт на десктопе — одна колонка').toBe(1);

      // Компактный вид не прячет соседние секции: все панели остаются в DOM.
      for (const sectionId of [
        'info-section',
        'progression-section',
        'skills-talents-content',
        'equipment-section',
        'inventory-section',
      ]) {
        await expect(
          page.locator(`#${sectionId}`),
          `#${sectionId} в компактном виде`,
        ).toHaveCount(1);
      }

      // ── предпочтение переживает перезагрузку ───────────────────────────
      await page.reload();
      await expect(page.locator('.dh-sheet.is-compact')).toHaveCount(1);
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expect(
        page
          .getByTestId('app-header')
          .getByRole('button', { name: 'Switch to Default View', exact: true }),
      ).toBeVisible();

      // ── возвращаемся в обычный ────────────────────────────────────────
      await page
        .getByTestId('app-header')
        .getByRole('button', { name: 'Switch to Default View', exact: true })
        .click();
      await expect(page.locator('.dh-sheet.is-compact')).toHaveCount(0);
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await page.reload();
      await expect(page.locator('.dh-sheet.is-compact')).toHaveCount(0);
      await expect(
        page
          .getByTestId('app-header')
          .getByRole('button', { name: 'Switch to Compact View', exact: true }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
    },
  );

  test(
    'компактный вид на 1024px: одна колонка без рейла',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await page.setViewportSize({ width: 1024, height: 900 });
      await openApp(page, sheetPath(getState().dndId));

      await page
        .getByTestId('app-header')
        .getByRole('button', { name: 'Switch to Compact View', exact: true })
        .click();
      await expect(page.locator('.dnd-sheet.is-compact')).toHaveCount(1);
      // Телефонной подачи нет (рейла и закреплённой полосы), зато сетка
      // складывается в одну колонку.
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expect(page.getByTestId('compact-stats-bar')).toHaveCount(0);
      const columns = await page
        .locator('.dnd-sheet .sheet-main-grid')
        .evaluate(
          (element) =>
            getComputedStyle(element)
              .gridTemplateColumns.split(' ')
              .filter(Boolean).length,
        );
      expect(columns, 'компактный вид на планшете — одна колонка').toBe(1);
      await expectNoHorizontalOverflow(page);
      const overflow = await page.evaluate(() => {
        const main = document.querySelector('main')!;
        return main.scrollWidth - main.clientWidth;
      });
      expect(overflow, 'main не вылезает вбок').toBeLessThanOrEqual(1);
    },
  );

  /*
    «Масштаб интерфейса» — это зум: оболочка раскладывается в 100/scale vw,
    поэтому места у контента меньше, и лист обязан перестроиться в планшетную
    полосу, а не сжимать десктопную сетку. До правки при 150% на 1440 получались
    панели по 260 px и таблицы во внутреннем скролле.
  */
  test(
    'масштаб 150%: лист перестраивается в планшетную полосу',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await context.addInitScript(() =>
        localStorage.setItem('ui-scale', '1.5'),
      );
      await page.setViewportSize({ width: 1440, height: 900 });
      await openApp(page, sheetPath(getState().dhId));

      await expect
        .poll(() =>
          page.evaluate(() =>
            getComputedStyle(document.documentElement)
              .getPropertyValue('--ui-scale')
              .trim(),
          ),
        )
        .toBe('1.5');

      const columns = await page
        .locator('.dh-sheet .sheet-info-grid')
        .evaluate(
          (element) =>
            getComputedStyle(element)
              .gridTemplateColumns.split(' ')
              .filter(Boolean).length,
        );
      expect(columns, 'при 150% работает планшетная полоса').toBe(2);

      const fits = await page.evaluate(() => {
        const table = document.querySelector<HTMLElement>(
          '#skills-section table',
        )!;
        const main = document.querySelector('main')!;
        return {
          table:
            table.offsetWidth <=
            (table.parentElement as HTMLElement).offsetWidth + 1,
          main: main.scrollWidth - main.clientWidth,
        };
      });
      expect(fits.table, 'таблица умений влезает в колонку').toBe(true);
      expect(fits.main, 'main не вылезает вбок').toBeLessThanOrEqual(1);
      await expectNoHorizontalOverflow(page);
    },
  );

  /*
    80% — обратный случай: контент не должен упираться в 1760 CSS-пикселей,
    иначе справа остаётся пустая полоса. Потолок ширины задан в визуальных
    пикселях: 1760 / 0.8 = 2200 в координатах раскладки.
  */
  test(
    'масштаб 80%: контент заполняет ширину экрана',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await context.addInitScript(() =>
        localStorage.setItem('ui-scale', '0.8'),
      );
      await page.setViewportSize({ width: 1920, height: 900 });
      await openApp(page, sheetPath(getState().dhId));
      await expect
        .poll(() =>
          page.evaluate(() =>
            getComputedStyle(document.documentElement)
              .getPropertyValue('--ui-scale')
              .trim(),
          ),
        )
        .toBe('0.8');

      const shell = await page.evaluate(() => {
        const main = document.querySelector('main');
        const container = main?.firstElementChild as HTMLElement | undefined;
        return {
          layout: container?.offsetWidth ?? 0,
          visual: Math.round(container?.getBoundingClientRect().width ?? 0),
        };
      });
      // 2200 в координатах раскладки × 0.8 трансформа = 1760 визуальных:
      // потолок остаётся читаемым, но экран не остаётся с пустой полосой.
      expect(shell.layout, 'потолок в координатах раскладки').toBe(2200);
      expect(shell.visual, 'и он же в визуальных пикселях').toBe(1760);
      await expectNoHorizontalOverflow(page);
    },
  );

  test(
    'дубли id: компаньон со всеми секциями, обычный и компактный вид',
    { tag: '@desktop' },
    async ({ page }) => {
      // Отдельный аккаунт и персонаж: фикстуры и эталоны не затрагиваем.
      // У компаньона включены ВСЕ необязательные секции: именно они дают дубли
      // id (attunement-card, inventory-box, spells-section, ...).
      // Основа — сидированный D&D-лист, чтобы не импортировать фикстуру игры.
      const dndPayload = await seededCharacterPayload('dnd');
      const companions = dndPayload.companions as Array<
        Record<string, unknown>
      >;
      const username = `compact-dupes-${Date.now()}`;
      const password = 'compact-dupes-1';
      const registered = await page.request.post('/api/auth/register', {
        data: {
          username,
          password,
          displayName: 'Compact Dupes',
          recoveryPhrase: 'amber cobalt lantern silver ember frost',
          consent: true,
          privacyVersion: PRIVACY_VERSION,
          termsVersion: TERMS_VERSION,
        },
      });
      expect([200, 201], 'регистрация аккаунта').toContain(registered.status());

      const companion = {
        ...companions[0],
        showInventory: true,
        showSpells: true,
        showNarrative: true,
        showInfo: true,
        showProgression: true,
        showDivineBoons: true,
      };
      const created = await page.request.post('/api/characters', {
        data: {
          ...dndPayload,
          name: 'Companion Dupes',
          companions: [companion],
        },
      });
      expect([200, 201], 'создание персонажа').toContain(created.status());
      const { id } = (await created.json()) as { id: string };

      await page.context().clearCookies();
      await signInViaUI(page, { username, password });

      const duplicates = () =>
        page.evaluate(() => {
          const seen = new Map<string, number>();
          for (const el of document.querySelectorAll('[id]')) {
            seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
          }
          return [...seen.entries()]
            .filter(([, count]) => count > 1)
            .map(([dupId, count]) => `${dupId} x${count}`);
        });

      await openApp(page, sheetPath(id));
      await page.waitForTimeout(600);
      expect(await duplicates(), 'обычный вид: дубли id').toEqual([]);

      // Все необязательные секции компаньона действительно отрисовались.
      // Секции получают префикс `companion-<id>`: у нескольких спутников
      // одинаковые id секций давали дубли в DOM.
      const companionPrefix = `companion-${String((companion as { id?: unknown }).id)}`;
      for (const id_ of [
        'attunement-card',
        'inventory-box',
        'spells-section',
        'narrative-section',
        'progression-section',
        'character-info-card',
        'divine-boons-section',
      ]) {
        const fullId = `${companionPrefix}-${id_}`;
        await expect(
          page.locator(`#${fullId}`),
          `${fullId} отрисован`,
        ).toHaveCount(1);
      }

      await page
        .getByTestId('app-header')
        .getByRole('button', { name: 'Switch to Compact View', exact: true })
        .click();
      await page.waitForTimeout(600);
      expect(await duplicates(), 'компактный вид: дубли id').toEqual([]);
    },
  );
});

test.describe('синхронизация между вкладками', () => {
  test('дашборд: персонаж из другой вкладки появляется без перезагрузки', async ({
    browser,
  }) => {
    // Отдельный аккаунт, чтобы не менять фикстуры и не влиять на эталоны
    // дашборда (файлы спеков идут параллельно).
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      locale: 'en-US',
      timezoneId: 'UTC',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const dhPayload = await seededCharacterPayload('dh');
    const username = `cross-tab-${Date.now()}`;
    const password = 'cross-tab-password-1';

    const registered = await page.request.post('/api/auth/register', {
      data: {
        username,
        password,
        displayName: 'Cross Tab',
        recoveryPhrase: 'amber cobalt lantern silver ember frost',
        consent: true,
        privacyVersion: PRIVACY_VERSION,
        termsVersion: TERMS_VERSION,
      },
    });
    expect([200, 201], 'регистрация аккаунта').toContain(registered.status());

    // Приложение берёт профиль из localStorage (cookie — только для API),
    // поэтому кладём снимок пользователя до загрузки документа.
    const registeredBody = (await registered.json()) as {
      user?: Record<string, unknown>;
    };
    expect(registeredBody.user, 'сервер вернул пользователя').toBeTruthy();
    await context.addInitScript(
      (user) => {
        try {
          localStorage.setItem(
            'digital_charsheets_user',
            JSON.stringify({ ...user, hasRecoveryPhrase: true }),
          );
        } catch {
          /* storage может быть недоступен — не критично */
        }
      },
      registeredBody.user as Record<string, unknown>,
    );

    const first = await page.request.post('/api/characters', {
      data: { ...dhPayload, name: 'First Tab Character' },
    });
    expect([200, 201], 'первый персонаж').toContain(first.status());
    const { id: firstId } = (await first.json()) as { id: string };

    await page.goto(sheetPath(firstId), { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { name: 'First Tab Character' }),
    ).toBeVisible();

    // «Вторая вкладка» создаёт ещё одного персонажа — серверная запись.
    const second = await page.request.post('/api/characters', {
      data: { ...dhPayload, name: 'Second Tab Character' },
    });
    expect([200, 201], 'персонаж из второй вкладки').toContain(second.status());

    // Переход на дашборд через интерфейс — SPA-навигация без перезагрузки
    // документа, ровно как в жизни.
    await page
      .getByTestId('app-header')
      .getByRole('link', { name: 'Back to Dashboard' })
      .click();
    await page.waitForURL((url) => url.pathname === '/');
    await expect(
      page.getByText('Second Tab Character'),
      'список обновился при возврате на дашборд',
    ).toBeVisible({ timeout: 10_000 });

    const navigations = await page.evaluate(
      () => performance.getEntriesByType('navigation').length,
    );
    expect(navigations, 'переход был SPA, без перезагрузки').toBe(1);

    // Второй сценарий: вкладка уже на дашборде, персонажа создали в другом
    // окне — возврат фокуса тоже обновляет список. Ждём, чтобы выйти за
    // антидребезг освежения (300 мс после предыдущей загрузки).
    await page.waitForTimeout(600);
    const third = await page.request.post('/api/characters', {
      data: { ...dhPayload, name: 'Focus Refreshed Character' },
    });
    expect([200, 201], 'персонаж для проверки фокуса').toContain(
      third.status(),
    );
    await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(
      page.getByText('Focus Refreshed Character'),
      'список обновился по возврату фокуса',
    ).toBeVisible({ timeout: 10_000 });

    await context.close();
  });
});

/** Пара мелких проверок содержимого, которые не сводятся к пикселям. */
test.describe('содержимое листа', () => {
  test('D&D: ключевые значения на месте', async ({ page, context }) => {
    await prepare(context);
    await openApp(page, sheetPath(getState().dndId));

    await expectNoHorizontalOverflow(page);
    if (!isMobile()) {
      await expect(
        page.getByRole('heading', { name: 'Seraphina Vael' }),
      ).toBeVisible();
      await expect(
        page.locator('#hit-points-card:visible').first(),
      ).toContainText('38');
      await expect(page.locator('#skills-card:visible').first()).toContainText(
        'Arcana',
      );
    } else {
      await openMobileSection(page, 'Combat Stats', 'combat-section');
      await expect(
        page.locator('#hit-points-card:visible').first(),
      ).toContainText('38');
    }
  });

  test('Dark Heresy: ключевые значения на месте', async ({ page, context }) => {
    await prepare(context);
    await openApp(page, sheetPath(getState().dhId));

    await expectNoHorizontalOverflow(page);
    if (!isMobile()) {
      await expect(
        page.getByRole('heading', { name: 'Lucius Varn' }),
      ).toBeVisible();
      await expect(
        page.locator('#skills-talents-panel:visible').first(),
      ).toContainText('Scholastic Lore');
      await expect(
        page.locator('#skills-talents-panel:visible').first(),
      ).toContainText('Total Recall');
      await expect(
        page.locator('#equipment-section:visible').first(),
      ).toContainText('Cameleoline');
      await expect(
        page.locator('#inventory-section:visible').first(),
      ).toContainText('Data-slate');
      await expect(page.getByText('Mono-sword')).toBeVisible();
    } else {
      await openMobileSection(page, 'Talents & Traits', 'talents-section');
      await expect(page.getByText('Total Recall')).toBeVisible();

      await openMobileSection(page, 'Equipment', 'equipment-section');
      await expect(page.getByText('Mono-sword')).toBeVisible();

      await openMobileSection(page, 'Inventory', 'inventory-section');
      await expect(page.getByText('Data-slate')).toBeVisible();
    }
  });
});

/**
 * Знак в шапке — 40×40 на десктопе и телефоне, как соседние иконочные
 * кнопки. Проверка ловит два сбоя сразу: знак 24 px вместо 40×40 или
 * сплющивание flex-строкой по ширине (`max-w-none`).
 */
test('шапка: знак 40×40 и остаётся квадратным', async ({ page, context }) => {
  await prepare(context);

  for (const path of ['/', sheetPath(getState().dhId)]) {
    await openApp(page, path);
    const mark = page.locator('header img').first();
    await expect(mark).toBeVisible();
    const box = await mark.boundingBox();
    expect(box, `знак шапки на ${path}`).not.toBeNull();
    expect(box!.width, `ширина знака на ${path}`).toBeCloseTo(40, 0);
    expect(box!.height, `высота знака на ${path}`).toBeCloseTo(40, 0);
    expect(
      Math.abs(box!.width - box!.height),
      `знак не сплющен на ${path}`,
    ).toBeLessThanOrEqual(0.5);
  }
});
