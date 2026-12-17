import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  createCharacterViaApi,
  editModeToggle,
  expectInputValue,
  expectViewMode,
  fetchCharacters,
  gameCharacterId,
  leaveEditMode,
  openApp,
  openMobileSection,
  prepare,
  registerAccount,
  seededCharacterPayload,
  sheetPath,
  signInViaUI,
  startEditing,
} from '../../../../../tests/visual/helpers';
import { PRIVACY_VERSION } from '../../../../lib/legal/privacy';
import { TERMS_VERSION } from '../../../../lib/legal/terms';

/**
 * Режим редактирования Dark Heresy 2-й редакции: пустое creation-поле
 * заполняется и запирается, свободный опыт считается и сохраняется.
 * Эталонов у сценариев нет — проверки ассертами на временном аккаунте,
 * чтобы не раздувать матрицу PNG.
 */

/** Лист по id из API (владелец — сессия страницы). */
async function readCharacter(page: Page, id: string) {
  return (await fetchCharacters(page)).find((character) => character.id === id);
}

/**
 * Временный лист на отдельном аккаунте: копия богатой фикстуры, чтобы
 * сценарии с реальной записью не меняли общий лист воркера и его эталоны.
 */
async function openFreshDh2Sheet(
  page: Page,
  context: BrowserContext,
  prefix: string,
): Promise<string> {
  const payload = await seededCharacterPayload('dh2');
  await prepare(context, { authenticated: false, theme: 'light' });
  const account = await registerAccount(page, prefix, 'DH2 QA');
  const id = await createCharacterViaApi(page, {
    ...payload,
    name: `QA ${prefix}`,
  });
  await signInViaUI(page, account);
  await openApp(page, sheetPath(id));
  return id;
}

/**
 * ─── LANDMARK: CREATION EDIT POLICY ────────────────────────────────────────
 * Двухуровневая политика: описательные поля редактируются всегда,
 * creation-поля — только пока пустые. Заполненный мир/роль/пророчество
 * read-only с замком «выбрано при создании». Производные не пересчитываются
 *, поэтому тест проверяет только сам факт записи поля.
 */
test.describe(
  'политика редактирования после создания',
  { tag: '@plugin:dh2' },
  () => {
    test(
      'DH2: пустое creation-поле заполняется и блокируется (en)',
      { tag: '@desktop' },
      async ({ page }) => {
        // Свежий лист dh2 без creation-полей: фикстуры визуальных тестов
        // не трогаем, иначе поедут эталоны листа.
        const username = `policy-dh2-${Date.now()}`;
        const password = 'policy-password-1';
        const registered = await page.request.post('/api/auth/register', {
          data: {
            username,
            password,
            displayName: 'Policy DH2',
            recoveryPhrase: 'amber cobalt lantern silver ember frost',
            consent: true,
            privacyVersion: PRIVACY_VERSION,
            termsVersion: TERMS_VERSION,
          },
        });
        expect([200, 201], 'регистрация аккаунта').toContain(
          registered.status(),
        );

        const created = await page.request.post('/api/characters', {
          data: { systemId: 'dh2', name: 'Policy DH2' },
        });
        expect([200, 201], 'создание пустого dh2-листа').toContain(
          created.status(),
        );
        const { id } = (await created.json()) as { id: string };

        await signInViaUI(page, { username, password });
        await openApp(page, sheetPath(id));

        await expectViewMode(page);
        await startEditing(page);
        const info = page.locator('#info-section:visible').first();

        // Пустое поле открывает выбор; заполняем мир.
        const homeWorld = info.getByRole('combobox', { name: 'Home World' });
        await expect(homeWorld).toBeVisible();
        const saved = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT',
        );
        await homeWorld.click();
        await page.getByRole('option', { name: 'Feral World' }).click();
        await saved;
        await expect(
          info.getByText('Feral World', { exact: true }),
        ).toBeVisible();

        // Gender — описательное поле: input доступен в правке.
        await expect(info.getByLabel('Gender')).toBeVisible();

        await leaveEditMode(page, 'save');
        await openApp(page, sheetPath(id));

        const reloaded = page.locator('#info-section:visible').first();
        await expectViewMode(page);
        await startEditing(page);
        // Мир задан: выбор исчез, появился замок «выбрано при создании».
        await expect(
          reloaded.getByRole('combobox', { name: 'Home World' }),
        ).toHaveCount(0);
        await expect(reloaded.getByTestId('creation-lock')).toHaveCount(1);
        await expect(
          reloaded.getByText('Feral World', { exact: true }),
        ).toBeVisible();
      },
    );
  },
);

/**
 * ─── LANDMARK: EXPERIENCE BLOCK ────────────────────────────────────────────
 * «Свободный опыт» — вычисляемое число: при перерасходе оно отрицательное и
 * должно быть красным. В dh1 «Текущий» и «Потрачено» вне Edit — текст,
 * править их можно только из input в режиме правки.
 *
 * Эталоны здесь не снимаем: состояние проверяется ассертами на
 * временном аккаунте, чтобы не раздувать матрицу PNG.
 */
test.describe('блок опыта', { tag: '@plugin:dh2' }, () => {
  async function createAccountSheet(
    page: Page,
    systemId: 'dh1' | 'dh2',
    values: { experience: number; totalExpSpent: number },
  ): Promise<string> {
    const username = `xp-${systemId}-${Date.now()}`;
    const password = 'xp-password-1';
    const registered = await page.request.post('/api/auth/register', {
      data: {
        username,
        password,
        displayName: `XP ${systemId}`,
        recoveryPhrase: 'amber cobalt lantern silver ember frost',
        consent: true,
        privacyVersion: PRIVACY_VERSION,
        termsVersion: TERMS_VERSION,
      },
    });
    expect([200, 201], 'регистрация аккаунта').toContain(registered.status());

    const created = await page.request.post('/api/characters', {
      data: { systemId, name: `XP ${systemId}`, ...values },
    });
    expect([200, 201], 'создание листа').toContain(created.status());
    const { id } = (await created.json()) as { id: string };

    await signInViaUI(page, { username, password });
    return id;
  }

  test(
    'DH2: отрицательный свободный опыт красный и сохраняется после Edit (en)',
    { tag: '@desktop' },
    async ({ page }) => {
      const id = await createAccountSheet(page, 'dh2', {
        experience: 100,
        totalExpSpent: 250,
      });
      await openApp(page, sheetPath(id));

      const progression = page.locator('#progression-section:visible').first();
      const available = progression.getByTestId('available-exp');
      await expect(available).toHaveText('-150');
      await expect(available).toHaveClass(/text-destructive-soft-foreground/);

      await expectViewMode(page);
      await startEditing(page);
      const spent = progression.locator('input[type="number"]').nth(1);
      await expect(spent).toHaveValue('250');

      const saved = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT',
      );
      await spent.fill('40');
      await spent.blur();
      await saved;
      await expect(available).toHaveText('60');
      await expect(available).toHaveClass(/text-primary/);

      await leaveEditMode(page, 'save');
      await expect(progression.getByTestId('total-exp-spent-value')).toHaveText(
        '40',
      );
      await page.reload();
      await expect(
        page
          .locator('#progression-section:visible')
          .first()
          .getByTestId('total-exp-spent-value'),
      ).toHaveText('40');
    },
  );
});

/**
 * ─── LANDMARK: SIMPLE POINTS STEPPER ──────────────────────────────────────
 * DH2 повторяет поведение DH1: Порча меняется плюсом/минусом на 1, без
 * модалки, сразу сохраняется и не уходит ниже нуля.
 */
test.describe('Безумие и Порча: плюс и минус', { tag: '@plugin:dh2' }, () => {
  test(
    'DH2: Порча меняется на 1 и сохраняется',
    { tag: '@desktop' },
    async ({ page }) => {
      const username = `points2-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const password = 'points-password-2';
      const registered = await page.request.post('/api/auth/register', {
        data: {
          username,
          password,
          displayName: 'Points DH2',
          recoveryPhrase: 'amber cobalt lantern silver ember frost',
          consent: true,
          privacyVersion: PRIVACY_VERSION,
          termsVersion: TERMS_VERSION,
        },
      });
      expect([200, 201], 'регистрация аккаунта').toContain(registered.status());
      const created = await page.request.post('/api/characters', {
        data: { systemId: 'dh2', name: 'Points DH2' },
      });
      expect([200, 201], 'создание dh2-листа').toContain(created.status());
      const { id } = (await created.json()) as { id: string };

      await signInViaUI(page, { username, password });
      await openApp(page, sheetPath(id));

      const increase = page.locator(
        '[data-testid="corruption-points-increase"]:visible',
      );
      const box = increase.locator(
        'xpath=ancestor::div[contains(@class,"flex h-full flex-col")][1]',
      );
      await expect(increase).toHaveCount(1);
      await expect(box.locator('input')).toHaveCount(0);

      await increase.click();
      await expect
        .poll(() =>
          page
            .locator('[data-testid="corruption-points-increase"]:visible')
            .locator('xpath=..')
            .locator('span')
            .innerText(),
        )
        .toBe('1');

      await expect
        .poll(async () => {
          const response = await page.request.get('/api/characters');
          const list = (await response.json()) as Array<{
            id: string;
            corruptionPoints?: { total: number };
          }>;
          return list.find((character) => character.id === id)?.corruptionPoints
            ?.total;
        })
        .toBe(1);
    },
  );
});

/**
 * ─── LANDMARK: HIT LOCATIONS IN INFO ──────────────────────────────────────
 * DH2 повторяет DH1: на телефоне локации попаданий видны во вкладке
 * «Информация», а не спрятаны.
 */
test.describe('локации попаданий на мобильном', { tag: '@plugin:dh2' }, () => {
  test(
    'DH2: мобильный показывает локации во вкладке «Информация»',
    { tag: '@mobile' },
    async ({ page }) => {
      const username = `hits-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const password = 'hits-password-1';
      const registered = await page.request.post('/api/auth/register', {
        data: {
          username,
          password,
          displayName: 'Hits QA',
          recoveryPhrase: 'amber cobalt lantern silver ember frost',
          consent: true,
          privacyVersion: PRIVACY_VERSION,
          termsVersion: TERMS_VERSION,
        },
      });
      expect([200, 201], 'регистрация аккаунта').toContain(registered.status());
      const created = await page.request.post('/api/characters', {
        data: { systemId: 'dh2', name: 'Hits QA' },
      });
      expect([200, 201], 'создание dh2-листа').toContain(created.status());
      const { id } = (await created.json()) as { id: string };

      await page.setViewportSize({ width: 390, height: 844 });
      await signInViaUI(page, { username, password });
      await openApp(page, sheetPath(id));

      await openMobileSection(page, 'Info', 'info-section');
      const info = page.locator('#info-section:visible').first();
      await expect(info.getByText('(1-10)')).toBeVisible();
      await expect(info.getByText('(86-00)')).toBeVisible();
    },
  );
});

/**
 * ─── LANDMARK: CUSTOM RESOURCES IN ITEMS ──────────────────────────────────
 * DH2: те же счётчики внутри вкладки «Предметы».
 */
test.describe(
  'пользовательские ресурсы внутри «Предметов»',
  { tag: '@plugin:dh2' },
  () => {
    test(
      'DH2: ресурсы рендерятся в инвентаре',
      { tag: '@desktop' },
      async ({ page }) => {
        const username = `res-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const password = 'res-password-1';
        const registered = await page.request.post('/api/auth/register', {
          data: {
            username,
            password,
            displayName: 'Resources QA',
            recoveryPhrase: 'amber cobalt lantern silver ember frost',
            consent: true,
            privacyVersion: PRIVACY_VERSION,
            termsVersion: TERMS_VERSION,
          },
        });
        expect([200, 201], 'регистрация аккаунта').toContain(
          registered.status(),
        );
        const created = await page.request.post('/api/characters', {
          data: { systemId: 'dh2', name: 'Resources QA' },
        });
        expect([200, 201], 'создание dh2-листа').toContain(created.status());
        const { id } = (await created.json()) as { id: string };

        await signInViaUI(page, { username, password });
        await openApp(page, sheetPath(id));

        const inventory = page.locator('#inventory-section:visible').first();
        await expect(
          inventory.getByText('Custom Resources', { exact: true }),
        ).toBeVisible();
      },
    );
  },
);

/**
 * ─── LANDMARK: TALENT NOTE DRAFT ──────────────────────────────────────────
 * Заметка таланта, сохранённая из поповера в чтении, должна попасть в
 * черновик правки. Иначе «Сохранить» записывает снимок, снятый при
 * монтировании секции, и заметка пропадает.
 */
test.describe(
  'заметка таланта переживает вход в правку',
  { tag: '@plugin:dh2' },
  () => {
    test(
      'DH2: заметка из чтения видна в правке (en)',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh2')));

        const talents = page.locator('#talents-section:visible').first();
        const note = 'Regression note from reading';
        const readCard = talents
          .locator('[data-sortable-id]')
          .filter({ hasText: 'Total Recall' })
          .first();
        const talentId = await readCard.getAttribute('data-sortable-id');

        // Поповер заметки в чтении: сохраняет сразу через updateCharacter.
        const readNotes = readCard
          .locator('button:not([data-testid="reorder-handle"])')
          .first();
        await readNotes.click();
        const readArea = page.getByPlaceholder(/Add notes/i).last();
        await readArea.fill(note);
        await readArea.evaluate((el) => (el as HTMLTextAreaElement).blur());
        await expect(readNotes).toHaveClass(/text-primary/);

        await startEditing(page);
        const editCard = talents
          .locator(`[data-sortable-id="${talentId}"]`)
          .first();
        await editCard
          .locator('button:not([data-testid="reorder-handle"])')
          .first()
          .click();
        await expect(page.getByPlaceholder(/Add notes/i).last()).toHaveValue(
          note,
        );

        // Чистим заметку, чтобы не менять общую фикстуру воркера.
        const editArea = page.getByPlaceholder(/Add notes/i).last();
        await editArea.fill('');
        await editArea.evaluate((el) => (el as HTMLTextAreaElement).blur());
        await page.keyboard.press('Escape');
        await leaveEditMode(page, 'save');
        await expectViewMode(page);
      },
    );
  },
);

/**
 * ─── LANDMARK: UNIFIED EDIT MODE ───────────────────────────────────────────
 * Единый режим правки DH2: просмотр без карандашей, полей ввода, ручек
 * перетаскивания и drop-зон, один тумблер, вход открывает все секции;
 * автосохранение идёт по паузе, а выход с неотправленным черновиком
 * спрашивает «Сохранить / Не сохранять / Остаться». Эталонов у сценариев
 * нет — проверки ассертами.
 */
test.describe('единый режим правки DH2', { tag: '@plugin:dh2' }, () => {
  test(
    'просмотр по умолчанию, один тумблер и правка всех секций (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh2')));

      await expectViewMode(page);
      // В просмотре ручек перетаскивания и drop-зон нет: строки статичны.
      await expect(page.getByTestId('reorder-handle')).toHaveCount(0);
      await expect(page.getByTestId('drop-zone')).toHaveCount(0);
      const toggle = editModeToggle(page);
      await expect(toggle).toHaveCount(1);
      await expect(toggle).toHaveAttribute('aria-label', 'Edit');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');

      const info = page.locator('#info-section:visible').first();
      const progression = page.locator('#progression-section:visible').first();
      const characteristics = page
        .locator('#characteristics-card:visible')
        .first();
      const skills = page.locator('#skills-talents-panel:visible').first();
      const equipment = page.locator('#equipment-section:visible').first();
      const inventory = page.locator('#inventory-section:visible').first();
      const talents = page.locator('#talents-section:visible').first();

      // В просмотре нет полей ввода существующих данных, Add-кнопки видны.
      for (const selector of [
        '#info-section',
        '#progression-section',
        '#characteristics-card',
        '#skills-talents-panel',
        '#equipment-section',
        '#inventory-section',
      ]) {
        await expect(
          page.locator(`${selector}:visible input`),
          `${selector}: в просмотре нет полей ввода`,
        ).toHaveCount(0);
      }
      await expect(equipment.getByTestId('add-melee-weapon')).toBeVisible();
      await expect(equipment.getByTestId('add-ranged-weapon')).toBeVisible();
      await expect(
        info.getByRole('button', { name: 'Add condition' }),
      ).toBeVisible();

      await startEditing(page);
      await expect(toggle).toHaveCount(1);
      await expect(toggle).toHaveAttribute('aria-label', 'Done');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');

      await expectInputValue(info, 'Interrogator Vane');
      await expect(
        progression.locator('input[type="number"]').nth(0),
      ).toHaveValue('7901');
      await expect(
        progression.locator('input[type="number"]').nth(1),
      ).toHaveValue('7100');
      await expect(characteristics.locator('input[type="number"]')).toHaveCount(
        10,
      );
      await expectInputValue(skills, 'Awareness');
      await expectInputValue(equipment, 'Chainsword');
      await expectInputValue(inventory, 'Flak vest');
      await expectInputValue(talents, 'Iron Jaw');
      await expect(
        info.getByRole('button', { name: 'Add condition' }),
      ).toBeVisible();
      // В правке ручки и drop-зоны пустых групп оружия на месте.
      await expect(page.getByTestId('reorder-handle').first()).toBeVisible();
      await expect(page.getByTestId('drop-zone').first()).toBeVisible();

      await leaveEditMode(page, 'save');
      await expectViewMode(page);
      await expect(toggle).toHaveAttribute('aria-label', 'Edit');
    },
  );

  test(
    'автосохранение по паузе и диалог «Сохранить / Не сохранять / Остаться» (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      const id = await openFreshDh2Sheet(page, context, 'dh2-dialog');
      await expectViewMode(page);
      await startEditing(page);

      const progression = page.locator('#progression-section:visible').first();
      const spent = progression.locator('input[type="number"]').nth(1);
      await expect(spent).toHaveValue('7100');
      const toggle = editModeToggle(page);

      // Пауза автосохранения отправляет PUT без blur.
      const savedByPause = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await spent.fill('7200');
      await savedByPause;
      await expect
        .poll(async () => (await readCharacter(page, id))?.totalExpSpent)
        .toBe(7200);

      // «Остаться»: заполнить поле и сразу нажать «Готово».
      await spent.fill('7300');
      await toggle.click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('Unsaved Changes');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(spent).toHaveValue('7300');

      // «Остаться» оставляет черновик: выходим с сохранением — 7300 на диске.
      await leaveEditMode(page, 'save');
      await expect
        .poll(async () => (await readCharacter(page, id))?.totalExpSpent)
        .toBe(7300);

      // «Не сохранять»: новое значение не уходит на сервер и откатывается.
      await startEditing(page);
      const spentDiscard = page
        .locator('#progression-section:visible')
        .first()
        .locator('input[type="number"]')
        .nth(1);
      await spentDiscard.fill('7400');
      await leaveEditMode(page, 'discard');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await openApp(page, sheetPath(id));
      await expect(
        page
          .locator('#progression-section:visible')
          .first()
          .getByTestId('total-exp-spent-value'),
      ).toHaveText('7300');
      expect((await readCharacter(page, id))?.totalExpSpent).toBe(7300);

      // «Сохранить»: значение уходит PUT и переживает reload.
      await startEditing(page);
      const spentAgain = page
        .locator('#progression-section:visible')
        .first()
        .locator('input[type="number"]')
        .nth(1);
      await spentAgain.fill('7500');
      await leaveEditMode(page, 'save');
      await expect
        .poll(async () => (await readCharacter(page, id))?.totalExpSpent)
        .toBe(7500);
      await openApp(page, sheetPath(id));
      await expect(
        page
          .locator('#progression-section:visible')
          .first()
          .getByTestId('total-exp-spent-value'),
      ).toHaveText('7500');
    },
  );
});
