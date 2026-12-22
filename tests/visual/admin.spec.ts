import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import type { Language } from '@/lib/language';

import { expectDialogTitleAlignment } from './dialog-helpers';
import {
  expectNoHorizontalOverflow,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';
import { readAdminState } from './state';

/**
 * ─── LANDMARK: ADMIN VISUAL SPEC ───────────────────────────────────────────
 * Снимки страницы /admin: список пользователей, диалоги редактирования,
 * листов, блокировки и удаления.
 *
 * Детерминизм:
 *   • global-setup сеет четыре демо-аккаунта `visual-admin-*` с фиксированными
 *     датами, ролями, блокировками, листами и состояниями почты (см.
 *     tests/visual/global-setup.ts);
 *   • поиск `visual-admin-` в таблице скрывает canonical/воркерские аккаунты,
 *     поэтому число воркеров на снимок не влияет;
 *   • числа в карточках статистики глобальные (зависят от числа аккаунтов),
 *     поэтому они маскируются во всех снимках.
 *
 * Запуск: только через `npm run test:visual` (scripts/visual.sh). В режиме
 * `--base-url` и при прямом `playwright test` global-setup не имеет доступа
 * к data-dir, поэтому тесты честно пропускаются.
 */

const admin = readAdminState();

const isMobile = () => test.info().project.name === 'mobile';

/** Открыть /admin под служебным админом и отфильтровать демо-аккаунты. */
async function openAdminUsers(
  page: Page,
  context: BrowserContext,
  language: Language = 'en',
): Promise<void> {
  await prepare(context, { account: 'admin', theme: 'light', language });
  await openApp(page, '/admin/users');

  await expect(page.getByTestId('admin-search')).toBeVisible();
  await page.getByTestId('admin-search').fill('visual-admin-');
  await expect(page.getByTestId('admin-user-row')).toHaveCount(4);
}

function rowByUsername(page: Page, username: string) {
  return page.locator(`tr[data-username="${username}"]`);
}

test.describe('admin', () => {
  test.skip(
    !admin,
    'нет админского аккаунта в .visual-state.json — запустите npm run test:visual',
  );

  test(
    'mobile: игры — карточки и доступные переключатели',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, {
        account: 'admin',
        theme: 'light',
        language: 'en',
      });
      await openApp(page, '/admin/manage');

      const cards = page.locator('[data-testid^="admin-game-card-"]');
      await expect(cards.first()).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // Таблица в 820 px на телефоне уезжала за экран вместе с селектом
      // статуса и галочкой видимости; в карточке всё должно быть в пределах
      // вьюпорта.
      const offscreen = await cards.first().evaluate((card) => {
        const width = window.innerWidth;
        return Array.from(
          card.querySelectorAll('button, input, [role="combobox"], label'),
        )
          .filter((element) => {
            const box = element.getBoundingClientRect();
            return box.width > 0 && (box.right > width + 1 || box.left < -1);
          })
          .map((element) => element.outerHTML.slice(0, 80));
      });
      expect(offscreen, 'в карточке нет элементов за экраном').toEqual([]);

      await expect(cards.first().getByRole('switch')).toBeVisible();
      await expect(
        cards.first().getByText('Published', { exact: true }),
      ).toBeVisible();
    },
  );

  test('admin — режимы сайта: три тумблера без кнопки сохранения', async ({
    page,
    context,
  }) => {
    await prepare(context, { account: 'admin', language: 'en' });
    await page.route('**/api/admin/settings', async (route) => {
      if (route.request().method() !== 'PUT') {
        await route.continue();
        return;
      }
      const body = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({ json: { success: true, settings: body } });
    });
    await openApp(page, '/admin/manage');

    const card = page.getByTestId('admin-site-settings');
    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeVisible();
    await expect(card.getByRole('switch')).toHaveCount(3);
    // Тумблеры обязаны быть в состоянии «сайт открыт»: тестовый инстанс
    // стартует с умолчаний, а не с чужого site-settings.json.
    await expect(page.getByTestId('settings-registration')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByTestId('settings-login-restricted')).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(page.getByTestId('settings-maintenance')).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(page.getByTestId('settings-save')).toHaveCount(0);

    // Изменение применяется сразу, без отдельного «Сохранить».
    await page.getByTestId('settings-maintenance').click();
    await expect(page.getByTestId('settings-maintenance')).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('admin — список пользователей (en)', async ({ page, context }) => {
    await openAdminUsers(page, context, 'en');

    await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();

    // На вкладке одна таблица — строки пользователей.
    const table = page
      .locator('table')
      .filter({ has: page.getByTestId('admin-user-row') });
    await expect(table.getByText('Alice Ashford')).toBeVisible();
    await expect(table.getByText('Bob Brannigan')).toBeVisible();
    await expect(table.getByText('Carol Voss')).toBeVisible();
    // Бейджи есть и в колонках (desktop), и в мобильной сводке под именем;
    // проверяем именно видимую копию.
    await expect(
      table.getByText('Blocked', { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await expect(
      table
        .getByText('Administrator', { exact: true })
        .filter({ visible: true }),
    ).toBeVisible();
    // Статусы и роли используют семантические токены палитры, а не серый
    // outline и не сплошную заливку: активен — success-soft, заблокирован —
    // destructive-soft, админ — primary-soft.
    await expect(
      table
        .getByText('Active', { exact: true })
        .filter({ visible: true })
        .first(),
    ).toHaveClass(/bg-success-soft/);
    await expect(
      table
        .getByText('Blocked', { exact: true })
        .filter({ visible: true })
        .first(),
    ).toHaveClass(/bg-destructive-soft/);
    await expect(
      table
        .getByText('Administrator', { exact: true })
        .filter({ visible: true })
        .first(),
    ).toHaveClass(/bg-primary-soft/);

    // Действия строки обязаны быть видны на всех ширинах — это и проверка
    // того, что таблица не выталкивает правую колонку за кадр.
    await expect(
      page.getByRole('columnheader', { name: 'Actions' }),
    ).toBeVisible();
    for (const username of [
      'visual-admin-alice',
      'visual-admin-bob',
      'visual-admin-carol',
      'visual-admin-dave',
    ]) {
      const row = rowByUsername(page, username);
      await expect(
        row.getByRole('button', { name: /^Edit user:/ }),
      ).toBeVisible();
      await expect(
        row.getByRole('button', { name: /^(Block|Unblock):/ }),
      ).toBeVisible();
      await expect(row.getByRole('button', { name: /^Delete:/ })).toBeVisible();
    }

    // Значок почты в колонке User: четыре состояния, у каждого своя форма
    // иконки и доступное описание с адресом — состояние не передаётся одним
    // цветом. Bounced дополнительно помечен мягким danger-токеном.
    const emailCases = [
      [
        'visual-admin-alice',
        'verified',
        /lucide-mail-check/,
        /^Email verified: alice@example\.test$/,
      ],
      [
        'visual-admin-bob',
        'bounced',
        /lucide-mail-warning/,
        /^Email delivery failed: bob@example\.test$/,
      ],
      ['visual-admin-carol', 'none', /lucide-mail-x/, /^No email address$/],
      [
        'visual-admin-dave',
        'unverified',
        /lucide-mail-question/,
        /^New email awaiting confirmation: dave@example\.test$/,
      ],
    ] as const;
    for (const [username, state, icon, label] of emailCases) {
      const status = rowByUsername(page, username).getByTestId(
        'admin-user-email-status',
      );
      await expect(status).toBeVisible();
      await expect(status).toHaveAttribute('data-email-state', state);
      await expect(status).toHaveAccessibleName(label);
      await expect(status).toHaveAttribute('title', label);
      await expect(status.locator('svg')).toHaveClass(icon);
    }
    await expect(
      rowByUsername(page, 'visual-admin-bob').getByTestId(
        'admin-user-email-status',
      ),
    ).toHaveClass(/text-destructive-soft-foreground/);

    // Даты — второстепенные колонки: только на широком десктопе (xl).
    if (isMobile()) {
      await expect(
        page.getByRole('columnheader', { name: 'Created' }),
      ).toHaveCount(0);
      await expect(
        page.getByRole('columnheader', { name: 'Last login' }),
      ).toHaveCount(0);
    } else {
      await expect(
        page.getByRole('columnheader', { name: 'Created' }),
      ).toBeVisible();
      await expect(
        page.getByRole('columnheader', { name: 'Last login' }),
      ).toBeVisible();
    }

    // Таблица со скроллом не должна растягивать страницу по горизонтали.
    await expectNoHorizontalOverflow(page);

    // Карточка «Пользователи» начинается ниже первого экрана, поэтому
    // снимок сверху её обрезал: бейджи ролей и статусов в эталон не попадали.
    // Прокручиваем таблицу в кадр, иначе регрессия цвета снова пройдёт мимо.
    await table.scrollIntoViewIfNeeded();
    await screenshotPage(page, 'admin-users-en.png');
  });

  test('admin — список пользователей (ru)', async ({ page, context }) => {
    await openAdminUsers(page, context, 'ru');

    await expect(
      page.getByRole('heading', { name: 'Пользователи' }),
    ).toBeVisible();
    await expect(
      page.getByRole('columnheader', { name: 'Пользователь' }),
    ).toBeVisible();
    await expect(page.getByTestId('admin-user-row')).toHaveCount(4);

    // Подписи статуса почты локализованы и называют адрес.
    const ruEmailCases = [
      ['visual-admin-alice', 'Почта подтверждена — alice@example.test'],
      ['visual-admin-bob', 'Письма не доставляются — bob@example.test'],
      ['visual-admin-carol', 'Почты нет'],
      [
        'visual-admin-dave',
        'Новая почта ждёт подтверждения: dave@example.test',
      ],
    ] as const;
    for (const [username, label] of ruEmailCases) {
      await expect(
        rowByUsername(page, username).getByTestId('admin-user-email-status'),
      ).toHaveAccessibleName(label);
    }

    await page
      .locator('table')
      .filter({ has: page.getByTestId('admin-user-row') })
      .scrollIntoViewIfNeeded();
    await screenshotPage(page, 'admin-users-ru.png');
  });

  test(
    'admin — действия строки на телефоне: тач-цели ≥40 px и три кнопки помещаются',
    { tag: '@mobile @fast' },
    async ({ page, context }) => {
      await openAdminUsers(page, context, 'en');

      const table = page
        .locator('table')
        .filter({ has: page.getByTestId('admin-user-row') });
      const overflow = await table.evaluate((element) => {
        const scroller = element.parentElement as HTMLElement;
        return scroller.scrollWidth - scroller.clientWidth;
      });
      // Три увеличенные кнопки должны помещаться в строку без скролла:
      // иначе действия снова уедут за кадр и понадобится меню «⋯».
      expect(
        overflow,
        'таблица пользователей: горизонтальный скролл',
      ).toBeLessThanOrEqual(1);

      const rows = page.getByTestId('admin-user-row');
      await expect(rows.first()).toBeVisible();
      // Таблица ниже первого экрана: без прокрутки toBeInViewport врёт.
      await table.scrollIntoViewIfNeeded();
      for (const row of await rows.all()) {
        // Увеличенные кнопки не должны сжимать логин до многоточия.
        const login = row.locator('td').first().locator('p').first();
        await expect(login).toContainText('@visual-admin-');
        const clippedLogin = await login.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        );
        expect(
          clippedLogin,
          'логин не обрезан увеличенными кнопками',
        ).toBeLessThanOrEqual(1);

        const actions = row.locator('td').last().getByRole('button');
        await expect(actions).toHaveCount(3);
        let previousRight = 0;
        for (const action of await actions.all()) {
          await expect(action).toBeVisible();
          await expect(action).toHaveAccessibleName(/.+/);
          await expect(action).toBeInViewport();
          const box = await action.boundingBox();
          expect(box, 'действие строки: геометрия').not.toBeNull();
          expect(box!.width, 'ширина тач-цели').toBeGreaterThanOrEqual(40);
          expect(box!.height, 'высота тач-цели').toBeGreaterThanOrEqual(40);
          expect(
            box!.x,
            'соседние кнопки не накладываются',
          ).toBeGreaterThanOrEqual(previousRight);
          previousRight = box!.x + box!.width;
        }
        // Последняя кнопка — удаление: destructive-токен и доступное имя.
        const deleteButton = actions.last();
        await expect(deleteButton).toHaveAccessibleName(/^Delete:/);
        await expect(deleteButton).toHaveClass(
          /text-destructive-soft-foreground/,
        );
      }
    },
  );

  test('admin — создание пользователя: генераторы и предупреждение (en)', async ({
    page,
    context,
  }) => {
    await openAdminUsers(page, context);

    await page.getByTestId('admin-create-user').click();
    const dialog = page.getByTestId('admin-create-dialog');
    await expect(dialog).toBeVisible();
    // UI-19: заголовок с иконкой на телефоне центрируется, как и остальные.
    await expectDialogTitleAlignment(dialog, {
      icon: true,
      mobile: isMobile(),
    });
    await expect(dialog.getByLabel('Display Name')).toBeVisible();
    await expect(dialog.getByLabel('Login')).toBeVisible();
    // Пароль и фраза сгенерированы заранее и не пустые.
    await expect(dialog.getByLabel(/new password/i)).not.toHaveValue('');
    await expect(dialog.getByLabel(/recovery phrase/i)).not.toHaveValue('');
    // UI-28: фраза восстановления — переносимое поле и кнопка копирования:
    // целиком видна и на 412, и в десктопном диалоге, а не обрезана по слову.
    const phraseField = dialog.getByLabel(/recovery phrase/i);
    await expect(phraseField).toHaveJSProperty('tagName', 'TEXTAREA');
    await expect(phraseField).toHaveValue(/\S+ \S+ \S+ \S+/);
    const phraseOverflow = await phraseField.evaluate(
      (element) => element.scrollHeight - element.clientHeight,
    );
    expect(phraseOverflow, 'фраза видна целиком').toBeLessThanOrEqual(2);
    await expect(dialog.getByRole('button', { name: 'Copy' })).toBeVisible();
    await expect(
      dialog.getByRole('checkbox', {
        name: /Require a password change/i,
      }),
    ).toBeChecked();

    // Пароль и фраза восстановления генерируются Web Crypto заново на каждый
    // запуск: в кадре они маскируются (как аватар), иначе эталон флакает от
    // прогона к прогону. Полнота фразы и её перенос проверены выше.
    await screenshotPage(page, 'admin-create-en.png', {
      mask: [
        dialog.getByLabel(/new password/i),
        dialog.getByLabel(/recovery phrase/i),
      ],
    });
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });

  test('admin — панель подтверждения открывает общий диалог (en)', async ({
    page,
    context,
  }) => {
    await openAdminUsers(page, context);

    await page
      .getByTestId('access-panel')
      .getByRole('button', { name: 'Confirm identity' })
      .click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Confirm your identity')).toBeVisible();
    await expectDialogTitleAlignment(dialog, {
      icon: true,
      mobile: isMobile(),
    });
    await screenshotPage(page, 'admin-reauth-en.png');
    await page.keyboard.press('Escape');
  });

  test('admin — диалог редактирования (en)', async ({ page, context }) => {
    await openAdminUsers(page, context);

    await rowByUsername(page, 'visual-admin-alice')
      .getByRole('button', { name: /Edit user/i })
      .click();

    const dialog = page.getByTestId('admin-edit-dialog');
    await expect(dialog).toBeVisible();
    // Диалог без иконки — эталон выравнивания для остальных: на телефоне
    // текст по центру, на десктопе слева.
    await expectDialogTitleAlignment(dialog, {
      icon: false,
      mobile: isMobile(),
    });
    await expect(dialog.getByLabel('Display Name')).toHaveValue(
      'Alice Ashford',
    );
    await expect(dialog.getByLabel('Login')).toHaveValue('visual-admin-alice');

    await screenshotPage(page, 'admin-edit-en.png');
  });

  test('admin — диалог листов персонажа (en)', async ({ page, context }) => {
    await openAdminUsers(page, context);

    await rowByUsername(page, 'visual-admin-alice')
      .getByRole('button', { name: /View character sheets/i })
      .click();

    const dialog = page.getByTestId('admin-sheets-dialog');
    await expect(dialog).toBeVisible();

    // UI-17: заголовок и подзаголовок не заходят в зону крестика (зазор ≥8 px),
    // а счётчики переносятся по разделителям и не рвут пару «Trash 0».
    const headerGeometry = () =>
      dialog.evaluate((root) => {
        const close = root.querySelector('[data-testid="dialog-close"]');
        const title = root.querySelector('h2');
        const description = root.querySelector('p');
        if (!close || !title || !description) return null;
        const textRight = (element: Element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getBoundingClientRect().right;
        };
        const closeLeft = close.getBoundingClientRect().left;
        return {
          closeLeft,
          titleGap: closeLeft - textRight(title),
          descriptionGap: closeLeft - textRight(description),
        };
      });
    expect(
      await headerGeometry(),
      'заголовок, подзаголовок и крестик найдены',
    ).not.toBeNull();
    // Окно открывается с анимацией zoom-in: зазор меряем после её окончания.
    await expect
      .poll(async () => (await headerGeometry())?.titleGap ?? -1, {
        message: 'зазор между заголовком и крестиком',
      })
      .toBeGreaterThanOrEqual(8);
    await expect
      .poll(async () => (await headerGeometry())?.descriptionGap ?? -1, {
        message: 'зазор между подзаголовком и крестиком',
      })
      .toBeGreaterThanOrEqual(8);
    const trashedCount = dialog.getByTestId('admin-sheets-count-trashed');
    await expect(trashedCount).toHaveText('Trash 0');
    await expect(trashedCount).toBeVisible();
    const trashedLines = await trashedCount.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getClientRects().length;
    });
    expect(trashedLines, '«Trash 0» не разрывается переносом').toBe(1);

    await expect(dialog.getByText('Seraphina Vael')).toBeVisible();
    await expect(dialog.getByText('Lucius Varn')).toBeVisible();
    // Короткий код игры из реестра: nameKey даёт только редакцию, код
    // не переводится и не зависит от локали.
    await expect(dialog.getByText('dnd5e', { exact: true })).toBeVisible();
    await expect(dialog.getByText('dh1e', { exact: true })).toBeVisible();

    // Подпись листа собирает плагин слотом `CardSummary`: ядро не знает ни
    // уровня, ни ранга, поэтому ждём загрузки слота, а не появления текста
    // конкретной игры.
    const details = dialog.getByTestId('admin-sheet-details');
    await expect(details.nth(0)).not.toHaveText('—');
    await expect(details.nth(1)).not.toHaveText('—');

    // Tooltip — полное имя игры и редакция из i18n.
    await dialog.getByText('dh1e', { exact: true }).hover();
    await expect(page.getByRole('tooltip')).toContainText(
      'Dark Heresy · 1st Edition',
    );
    await page.mouse.move(0, 0);

    if (isMobile()) {
      // На телефоне — карточки: имя, игра, детали, статус и дата помещаются
      // в диалог 412 без горизонтального скролла.
      await expect(dialog.locator('table')).toHaveCount(0);
      const cards = dialog.getByTestId('admin-sheet-card');
      await expect(cards).toHaveCount(2);
      await expect(
        dialog.getByTestId('admin-sheet-details').first(),
      ).not.toHaveText('—');
      await expect(
        dialog.getByTestId('admin-sheet-status').first(),
      ).toContainText('Active');
      for (const card of await cards.all()) {
        await expect(card.getByTestId('admin-sheet-updated')).toHaveText(
          /^Updated: \d{2} \w{3} \d{4}$/,
        );
        const clipping = await card.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        );
        expect(
          clipping,
          'карточка листа: горизонтальное обрезание',
        ).toBeLessThanOrEqual(1);
      }
      await expect(cards.first()).toBeInViewport();
      await expect(
        cards.first().getByTestId('admin-sheet-status'),
      ).toBeInViewport();
      await expect(
        cards.first().getByTestId('admin-sheet-updated'),
      ).toBeInViewport();
      const dialogOverflow = await dialog.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      );
      expect(
        dialogOverflow,
        'диалог листов: горизонтальный скролл',
      ).toBeLessThanOrEqual(1);
    } else {
      // Desktop не меняется: та же таблица, без карточек.
      await expect(dialog.locator('table')).toHaveCount(1);
      await expect(dialog.getByTestId('admin-sheet-card')).toHaveCount(0);
    }

    await screenshotPage(page, 'admin-sheets-en.png');
  });

  test('admin — диалог блокировки (en)', async ({ page, context }) => {
    await openAdminUsers(page, context);

    await rowByUsername(page, 'visual-admin-alice')
      .getByRole('button', { name: /^Block:/ })
      .click();

    const dialog = page.getByTestId('admin-block-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Block user?')).toBeVisible();

    await screenshotPage(page, 'admin-block-en.png');
  });

  test('admin — диалог удаления (en)', async ({ page, context }) => {
    await openAdminUsers(page, context);

    await rowByUsername(page, 'visual-admin-bob')
      .getByRole('button', { name: /^Delete:/ })
      .click();

    const dialog = page.getByTestId('admin-delete-dialog');
    await expect(dialog).toBeVisible();
    await dialog
      .getByLabel(/Type visual-admin-bob to confirm/)
      .fill('visual-admin-bob');
    await expect(dialog.getByRole('button', { name: 'Delete' })).toBeEnabled();

    await screenshotPage(page, 'admin-delete-en.png');
  });
});

/**
 * Настройки редакции: первая колонка показывает семейство, вторая — редакцию,
 * а шестерёнка открывает окно тонких настроек (пока одно — стили ядра).
 * Переключатель здесь не дёргаем: каталог общий на весь прогон.
 */
test.describe('admin — игры и редакции', () => {
  test.skip(
    !admin,
    'нет админского аккаунта в .visual-state.json — запустите npm run test:visual',
  );

  test('семейство в «Игра», шестерёнка открывает настройки (en)', async ({
    page,
    context,
  }) => {
    await prepare(context, { account: 'admin', theme: 'light' });
    await openApp(page, '/admin/manage');

    const heading = page.getByText('Games & editions').first();
    await heading.scrollIntoViewIfNeeded();
    const settingsButton = page
      .getByRole('button', { name: /Game settings:/ })
      .first();

    if (isMobile()) {
      // На телефоне таблица заменена карточками: проверяем содержимое
      // карточки, а не колонки.
      const card = settingsButton.locator(
        'xpath=ancestor::*[@data-testid][starts-with(@data-testid,"admin-game-card-")]',
      );
      await expect(card).toHaveCount(1);
      await expect(card.getByRole('switch')).toBeVisible();
      await expect(card.getByText('Published', { exact: true })).toBeVisible();
    } else {
      await expect(
        page.getByRole('columnheader', { name: 'Game' }),
      ).toBeVisible();
      await expect(
        page.getByRole('columnheader', { name: 'Edition' }),
      ).toBeVisible();
      const gameRow = settingsButton.locator('xpath=ancestor::tr');
      await expect(gameRow.locator('td').nth(0)).not.toBeEmpty();
      await expect(gameRow.locator('td').nth(1)).not.toBeEmpty();
    }

    await settingsButton.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('combobox')).toBeVisible();
    await expect(
      dialog.getByRole('switch', { name: "Use the game's theme" }),
    ).toBeChecked();
    await expect(dialog.getByText('Manifest default: Published')).toBeVisible();
    await expect(dialog.getByRole('link', { name: /Open demo/ })).toHaveCount(
      0,
    );

    await screenshotPage(page, 'admin-game-settings-en.png');
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });

  test('меню выбора закрывается по Escape и клику мимо', async ({
    page,
    context,
  }) => {
    await prepare(context, { account: 'admin', theme: 'light' });
    await openApp(page, '/admin/manage');

    await page
      .getByRole('button', { name: /Game settings:/ })
      .first()
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const combo = dialog.getByRole('combobox');
    const listbox = page.getByRole('listbox');

    await combo.click();
    await expect(listbox).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(listbox).toBeHidden();

    await combo.click();
    await expect(listbox).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(listbox).toBeHidden();

    // Повторное открытие после закрытия: триггер не «залип».
    await combo.click();
    await expect(listbox).toBeVisible();
    await page.keyboard.press('Escape');
  });
});
