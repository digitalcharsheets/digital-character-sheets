import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  createCharacterViaApi,
  editModeToggle,
  expectNoRawI18nKeys,
  expectThemeFont,
  expectViewMode,
  fetchCharacters,
  leaveEditMode,
  openApp,
  openMobileSection,
  prepare,
  sandboxGameCharacterId,
  screenshotElement,
  screenshotPage,
  servedUrl,
  sheetPath,
  startEditing,
} from '../../../../../tests/visual/helpers';
import { expectAddButtonStandard } from '../../../../../tests/visual/sheet-ui-standard';
import sandboxFixture from '../fixtures/visual';

/**
 * Лист песочницы: эталон раскладки, единого режима правки и мобильного рейла.
 *
 * Desktop снимает лист целиком и каждую секцию отдельно; mobile — ту же
 * секцию коллекции в чтении и правке, потому что она единственная имеет
 * drag-строки. Имена PNG задают матрицу `tests/visual.json`, поэтому они
 * записаны литералами: статический тест имён ищет именно строки `*.png`, а не
 * собранные шаблоном.
 *
 * В песочницу входят служебным админом: плагин в статусе `test` обычной роли
 * не виден, и его фикстура сеется только этому аккаунту.
 */
const READ_SECTIONS = [
  { id: 'info-section', png: 'sheet-sandbox-info-en.png' },
  { id: 'derived-section', png: 'sheet-sandbox-derived-en.png' },
  { id: 'collection-section', png: 'sheet-sandbox-collection-en.png' },
  { id: 'progression-section', png: 'sheet-sandbox-progression-en.png' },
  { id: 'conditions-section', png: 'sheet-sandbox-conditions-en.png' },
  { id: 'companion-section', png: 'sheet-sandbox-companion-en.png' },
  { id: 'notes-section', png: 'sheet-sandbox-notes-en.png' },
] as const;

const EDIT_SECTIONS = [
  { id: 'info-section', png: 'sheet-sandbox-edit-info-en.png' },
  { id: 'derived-section', png: 'sheet-sandbox-edit-derived-en.png' },
  { id: 'collection-section', png: 'sheet-sandbox-edit-collection-en.png' },
  { id: 'progression-section', png: 'sheet-sandbox-edit-progression-en.png' },
  { id: 'conditions-section', png: 'sheet-sandbox-edit-conditions-en.png' },
] as const;

/** Лист по id из API (владелец — сессия страницы). */
async function readSheet(page: Page, id: string) {
  return (await fetchCharacters(page)).find((character) => character.id === id);
}

/**
 * Временный лист песочницы на служебном админе: копия фикстуры с уникальным
 * именем, чтобы сценарии с реальной записью не меняли посеянный лист.
 */
async function openFreshSheet(
  page: Page,
  context: BrowserContext,
  name: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  await prepare(context, { account: 'sandboxAdmin' });
  const id = await createCharacterViaApi(page, {
    ...sandboxFixture,
    name,
    ...overrides,
  });
  await openApp(page, sheetPath(id));
  return id;
}

/**
 * UI-55: заголовки `SectionCard` обязаны использовать Forum (`font-headline`),
 * как обещает README; проверяем computed font-family у карточек всех секций.
 */
async function expectSectionTitleFont(page: Page) {
  for (const id of [
    'sandbox-info',
    'sandbox-derived',
    'sandbox-collection',
    'sandbox-progression',
    'sandbox-conditions',
    'sandbox-companion',
    'sandbox-narrative',
  ]) {
    const title = page
      .locator(`[data-testid="${id}"]`)
      .locator('.font-headline')
      .first();
    await expect(
      title,
      `${id}: заголовок секции с font-headline`,
    ).toBeVisible();
    const family = await title.evaluate(async (element) => {
      await document.fonts.ready;
      return getComputedStyle(element).fontFamily;
    });
    expect(
      family.toLowerCase(),
      `${id}: заголовок секции набран Forum`,
    ).toContain('dhforum');
  }
}

test.describe('лист песочницы', { tag: '@plugin:sandbox' }, () => {
  test(
    'desktop: чтение (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));

      await expectViewMode(page);
      await expect(
        page.getByRole('heading', { name: 'Mira Vale' }),
      ).toBeVisible();
      await expectNoRawI18nKeys(page, 'лист песочницы (en)');
      await expectThemeFont(page, 'DHForum');
      await expectSectionTitleFont(page);
      await screenshotPage(page, 'sheet-sandbox-top-en.png');

      for (const section of READ_SECTIONS) {
        await screenshotElement(
          page.locator(`#${section.id}:visible`).first(),
          section.png,
        );
      }

      // Просмотр: карандашей и полей ввода нет, Add-кнопки видны, а у
      // компаньона (он задан фикстурой) Add скрыт — он заменяет пустую карточку.
      for (const section of READ_SECTIONS) {
        await expect(
          page.locator(`#${section.id}:visible input`),
          `${section.id}: полей ввода нет`,
        ).toHaveCount(0);
        await expect(
          page.locator(`#${section.id}:visible textarea`),
          `${section.id}: текстовых полей нет`,
        ).toHaveCount(0);
      }
      await expectAddButtonStandard(
        page.getByTestId('sandbox-add-item'),
        'view',
        'Add предмета в просмотре',
      );
      await expectAddButtonStandard(
        page.getByTestId('sandbox-add-note-tab'),
        'view',
        'Add вкладки заметки в просмотре',
      );
      await expect(
        page.getByRole('button', { name: 'Add condition' }),
      ).toBeVisible();
      await expect(page.getByTestId('sandbox-add-companion')).toHaveCount(0);
      await expect(page.getByText('Servo-skull').first()).toBeVisible();
    },
  );

  test(
    'desktop: чтение (ru)',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin', language: 'ru' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));

      await expectViewMode(page);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-label',
        'Редактировать',
      );
      await expectNoRawI18nKeys(page, 'лист песочницы (ru)');
      await expectSectionTitleFont(page);
      await screenshotPage(page, 'sheet-sandbox-top-ru.png');
    },
  );

  test(
    'desktop: правка секций (en)',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));

      await expectViewMode(page);
      // Один тумблер в шапке переводит в правку все секции сразу.
      await startEditing(page);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(editModeToggle(page)).toHaveAttribute('aria-label', 'Done');
      await expect(
        page.locator('#info-section:visible input').first(),
      ).toBeVisible();
      // В правке те же Add-кнопки получают акцент игры, а не остаются outline.
      await expectAddButtonStandard(
        page.getByTestId('sandbox-add-item'),
        'edit',
        'Add предмета в правке',
      );
      await expectAddButtonStandard(
        page.getByTestId('sandbox-add-note-tab'),
        'edit',
        'Add вкладки заметки в правке',
      );

      for (const section of EDIT_SECTIONS) {
        await screenshotElement(
          page.locator(`#${section.id}:visible`).first(),
          section.png,
        );
      }
    },
  );

  test(
    'desktop: правка коллекции (ru)',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin', language: 'ru' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));

      await expectViewMode(page);
      const toggle = editModeToggle(page);
      await expect(toggle).toHaveAttribute('aria-label', 'Редактировать');
      await startEditing(page);
      await expect(toggle).toHaveAttribute('aria-label', 'Готово');
      await screenshotElement(
        page.locator('#collection-section:visible').first(),
        'sheet-sandbox-edit-collection-ru.png',
      );
    },
  );

  test(
    'desktop: перестановка предметов сохраняется',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      // Свой лист: аккаунт песочницы общий для всех проектов, и перестановка
      // на посеянном листе меняла порядок в мобильном скриншоте.
      const reorderId = await openFreshSheet(
        page,
        context,
        `Reorder ${Date.now().toString(36)}`,
      );
      await expectViewMode(page);

      const firstBefore = await page
        .locator('[data-testid="sandbox-item-list"] li')
        .first()
        .innerText();

      // Правка: перестановка копится в черновике и уходит автосохранением.
      await startEditing(page);
      const rows = page.locator('#collection-section [data-sortable-id]');
      await expect(rows).toHaveCount(4);
      // Клавиатурный drag (dnd-kit): он не зависит от геометрии и не
      // флакует при скролле, в отличие от mouse.move по центрам строк.
      const handle = page.getByTestId('reorder-handle').first();
      await handle.focus();
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(150);
      // После drop черновик уходит PUT по паузе автосохранения.
      const saved = page.waitForResponse(
        (response) =>
          response.url().includes('/api/characters/') &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
        { timeout: 15000 },
      );
      await page.keyboard.press('Space');
      expect((await saved).ok()).toBe(true);
      await page.reload();

      const firstAfter = await page
        .locator('[data-testid="sandbox-item-list"] li')
        .first()
        .innerText();
      expect(firstAfter).not.toBe(firstBefore);
      expect(firstAfter).toContain('Rations');
      expect(
        (await readSheet(page, reorderId))?.items?.[0]?.name,
        'порядок сохранён в листе',
      ).toBe('Rations');
    },
  );

  test(
    'desktop: Add в просмотре — пустой отбрасывается, заполненный сохраняется',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const id = await openFreshSheet(
        page,
        context,
        `Add ${Date.now().toString(36)}`,
      );
      await expectViewMode(page);

      const puts: string[] = [];
      page.on('request', (request) => {
        if (
          request.method() === 'PUT' &&
          request.url().includes(`/api/characters/${id}`)
        ) {
          puts.push(request.postData() ?? '');
        }
      });

      const addItem = page.getByTestId('sandbox-add-item');
      await expect(addItem, 'Add предмета виден в просмотре').toBeVisible();
      const rows = page.locator('#collection-section [data-sortable-id]');
      const nameInputs = page.locator(
        '#collection-section input[aria-label="Name"]',
      );

      // Пустой Add: клик включает правку и добавляет пустую строку.
      await addItem.click();
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(rows).toHaveCount(5);
      await expect(nameInputs).toHaveCount(5);
      await expect(nameInputs.last()).toHaveValue('');
      await page.waitForTimeout(300);
      expect(puts, 'пустой Add не отправляет PUT').toHaveLength(0);
      expect((await readSheet(page, id))?.items ?? []).toHaveLength(4);

      // «Готово» без правки: диалога нет, пустая строка исчезает.
      await leaveEditMode(page, 'save');
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      const viewRows = page.locator('[data-testid="sandbox-item-list"] li');
      await expect(viewRows).toHaveCount(4);
      expect((await readSheet(page, id))?.items ?? []).toHaveLength(4);

      // Заполненный Add сохраняется автосохранением по паузе.
      await addItem.click();
      const filled = nameInputs.last();
      await expect(filled).toHaveValue('');
      const savedItem = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await filled.fill('Trail rations');
      await savedItem;
      await expect
        .poll(async () =>
          ((await readSheet(page, id))?.items ?? []).map(
            (item: { name: string }) => item.name,
          ),
        )
        .toContain('Trail rations');
      await expect
        .poll(async () =>
          ((await readSheet(page, id))?.items ?? []).map(
            (item: { name: string }) => item.name,
          ),
        )
        .not.toContain('');

      // Add вкладки заметки из просмотра: включает правку и сохраняется
      // через «Готово» → «Сохранить».
      await leaveEditMode(page, 'save');
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await expect(page.getByText('Trail rations').first()).toBeVisible();

      const addTab = page.getByTestId('sandbox-add-note-tab');
      await expect(addTab, 'Add вкладки заметки виден').toBeVisible();
      await addTab.click();
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('sandbox-note-tab-note-3')).toBeVisible();
      await leaveEditMode(page, 'save');
      await expect
        .poll(async () =>
          ((await readSheet(page, id))?.noteTabs ?? []).map(
            (tab: { id: string }) => tab.id,
          ),
        )
        .toContain('note-3');
      await expect(page.getByTestId('sandbox-note-tab-note-3')).toBeVisible();
    },
  );

  test(
    'desktop: компаньон — пустой Add отбрасывается, заполненный сохраняется',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const id = await openFreshSheet(
        page,
        context,
        `Companion ${Date.now().toString(36)}`,
        { companion: undefined },
      );
      await expectViewMode(page);

      const puts: string[] = [];
      page.on('request', (request) => {
        if (
          request.method() === 'PUT' &&
          request.url().includes(`/api/characters/${id}`)
        ) {
          puts.push(request.postData() ?? '');
        }
      });

      const addCompanion = page.getByTestId('sandbox-add-companion');
      await expectAddButtonStandard(
        addCompanion,
        'view',
        'Add компаньона в просмотре',
      );
      const nameField = page.locator('#sandbox-companion-name');
      const kindField = page.locator('#sandbox-companion-kind');

      // Пустой Add: поля появляются, но в лист ничего не уходит.
      await addCompanion.click();
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(nameField).toBeVisible();
      await expect(nameField).toHaveValue('');
      await expect(kindField).toHaveValue('');
      await page.waitForTimeout(300);
      expect(puts, 'пустой компаньон не отправляет PUT').toHaveLength(0);
      expect((await readSheet(page, id))?.companion).toBeUndefined();

      // «Готово» без правки: пустой компаньон исчезает, Add возвращается.
      await leaveEditMode(page, 'save');
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await expect(nameField).toHaveCount(0);
      await expect(addCompanion).toBeVisible();
      expect((await readSheet(page, id))?.companion).toBeUndefined();

      // Заполненный компаньон сохраняется автосохранением и виден в просмотре.
      await addCompanion.click();
      const savedCompanion = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await page.locator('#sandbox-companion-name').fill('Servo-owl');
      await savedCompanion;
      await expect
        .poll(async () => (await readSheet(page, id))?.companion?.name)
        .toBe('Servo-owl');
      await leaveEditMode(page, 'save');
      await expect(
        page.locator('#companion-section:visible').first(),
      ).toContainText('Servo-owl');
    },
  );

  test(
    'desktop: автосохранение и диалог «Сохранить / Не сохранять / Остаться»',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const id = await openFreshSheet(
        page,
        context,
        `Dialog ${Date.now().toString(36)}`,
      );
      await expectViewMode(page);
      await startEditing(page);

      const collection = page.locator('#collection-section:visible').first();
      const firstName = collection.locator('input[aria-label="Name"]').first();
      const qty = collection.locator('input[aria-label="Quantity"]').first();
      await expect(firstName).toHaveValue('Rope (10 m)');
      const toggle = editModeToggle(page);

      // Автосохранение по паузе: без blur.
      const savedByPause = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await firstName.fill('Rope (15 m)');
      await savedByPause;
      await expect
        .poll(async () => (await readSheet(page, id))?.items?.[0]?.name)
        .toBe('Rope (15 m)');

      // Автосохранение по blur (focusout).
      const savedByBlur = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await qty.fill('2');
      await qty.blur();
      await savedByBlur;
      await expect
        .poll(async () => (await readSheet(page, id))?.items?.[0]?.qty)
        .toBe(2);

      // «Остаться»: заполнить поле и сразу нажать «Готово».
      await firstName.fill('Rope (20 m)');
      await toggle.click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('Unsaved Changes');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(firstName).toHaveValue('Rope (20 m)');

      // «Остаться» оставляет черновик: выходим с сохранением — 20 m на диске.
      await leaveEditMode(page, 'save');
      await expect
        .poll(async () => (await readSheet(page, id))?.items?.[0]?.name)
        .toBe('Rope (20 m)');

      // «Не сохранять»: новое значение не уходит на сервер и откатывается.
      await startEditing(page);
      await page
        .locator('#collection-section:visible')
        .first()
        .locator('input[aria-label="Name"]')
        .first()
        .fill('Rope (25 m)');
      await leaveEditMode(page, 'discard');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await page.reload();
      await expect(
        page.locator('[data-testid="sandbox-item-list"] li').first(),
      ).toContainText('Rope (20 m)');
      expect((await readSheet(page, id))?.items?.[0]?.name).toBe('Rope (20 m)');

      // «Сохранить»: значение уходит PUT и переживает reload.
      await startEditing(page);
      const again = page
        .locator('#collection-section:visible')
        .first()
        .locator('input[aria-label="Name"]')
        .first();
      await again.fill('Rope (30 m)');
      await leaveEditMode(page, 'save');
      await expect
        .poll(async () => (await readSheet(page, id))?.items?.[0]?.name)
        .toBe('Rope (30 m)');
      await page.reload();
      await expect(
        page.locator('[data-testid="sandbox-item-list"] li').first(),
      ).toContainText('Rope (30 m)');
    },
  );

  test(
    'desktop: гость по ссылке — тумблера и Add нет',
    { tag: ['@desktop'] },
    async ({ page, context, browser }) => {
      await prepare(context, { account: 'sandboxAdmin' });
      const id = sandboxGameCharacterId('sandbox');
      const issued = await page.request.post(`/api/characters/${id}/share`, {
        data: { expiresInDays: 7 },
      });
      expect([200, 201], 'выдача гостевой ссылки').toContain(issued.status());
      const { token } = (await issued.json()) as { token: string };
      expect(token, 'токен гостевой ссылки').toBeTruthy();

      const guestContext = await browser.newContext({
        baseURL: new URL(servedUrl('/')).origin,
      });
      const guestPage = await guestContext.newPage();
      try {
        await guestPage.goto(`/share/${token}`);
        await expect(
          guestPage.getByTestId('shared-read-only-banner'),
        ).toBeVisible();
        const sheet = guestPage.getByTestId('shared-sheet');
        await expect(sheet).toBeVisible();
        await expect(guestPage.getByText('Mira Vale').first()).toBeVisible();

        // Гость: тумблера, карандашей, Add и полей ввода нет.
        await expect(guestPage.getByTestId('edit-mode-toggle')).toHaveCount(0);
        await expect(
          guestPage.locator('[data-testid="edit-button"]'),
        ).toHaveCount(0);
        await expect(
          guestPage.locator('[data-testid="save-button"]'),
        ).toHaveCount(0);
        await expect(guestPage.getByTestId('sandbox-add-item')).toHaveCount(0);
        await expect(guestPage.getByTestId('sandbox-add-note-tab')).toHaveCount(
          0,
        );
        await expect(
          guestPage.getByTestId('sandbox-add-companion'),
        ).toHaveCount(0);
        await expect(
          guestPage.getByRole('button', { name: 'Add condition' }),
        ).toHaveCount(0);
        await expect(sheet.locator('input:visible')).toHaveCount(0);
      } finally {
        await guestContext.close();
      }
    },
  );

  test(
    'tablet: полоса 768–1299',
    { tag: ['@tablet'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));
      await expectViewMode(page);
      await screenshotPage(page, 'sheet-sandbox-tablet-en.png');
    },
  );

  test(
    'mobile: коллекция в чтении и правке',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));

      await expectViewMode(page);
      await openMobileSection(page, 'Items', 'collection-section');
      await expect(page.getByTestId('sandbox-add-item')).toBeVisible();
      await screenshotElement(
        page.locator('#collection-section:visible').first(),
        'sheet-sandbox-mobile-collection-en.png',
      );

      // Тумблер в рейле переводит коллекцию в правку.
      await startEditing(page);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(
        page.locator('#collection-section:visible input').first(),
      ).toBeVisible();
      await screenshotElement(
        page.locator('#collection-section:visible').first(),
        'sheet-sandbox-mobile-edit-collection-en.png',
      );
    },
  );
});
