import { expect, test } from '@playwright/test';

import {
  gameCharacterId,
  openApp,
  prepare,
  sheetPath,
  startEditing,
} from '../../../../../tests/visual/helpers';

/**
 * «Несохранённое»: окончательно неудачная правка остаётся на устройстве
 * (индикатор + localStorage), переживает перезагрузку и досылается сама,
 * если версия листа не менялась. После успеха запись и индикатор исчезают.
 */
test.describe('несохранённые правки DH1', { tag: '@plugin:dh1' }, () => {
  test(
    'упавшее сохранение переживает перезагрузку и досылается',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      await openApp(page, sheetPath(id));

      const info = page.locator('#info-section:visible').first();
      await startEditing(page);
      const name = `Оффлайн ${Date.now().toString(36)}`;
      const nameInput = info.getByRole('textbox', { name: 'Name' });
      await nameInput.fill(name);

      // Рвём сеть только для PUT: GET списка/листа после перезагрузки нужен.
      await page.route(`**/api/characters/${id}`, (route) =>
        route.request().method() === 'PUT' ? route.abort() : route.continue(),
      );
      // blur досылает черновик; упавший PUT уходит в ретраи и оседает на
      // устройстве.
      await nameInput.blur();

      await expect(page.getByTestId('unsaved-indicator')).toBeVisible({
        timeout: 20_000,
      });
      // Индикатор виден уже во время ретраев; запись на устройстве появляется
      // после окончательной ошибки — ждём именно её.
      await expect
        .poll(
          async () =>
            page.evaluate(
              () =>
                Object.keys(localStorage).filter((key) =>
                  key.startsWith('dcs:unsaved:v1:'),
                ).length,
            ),
          { timeout: 20_000 },
        )
        .toBe(1);

      // Сеть вернулась, приложение открылось заново: патч досылается сам.
      await page.unroute(`**/api/characters/${id}`);
      await openApp(page, sheetPath(id));
      const reopened = page.locator('#info-section:visible').first();
      await expect(reopened).toContainText(name, { timeout: 20_000 });

      const serverName = await page.evaluate(
        async (id) =>
          (
            (await (
              await fetch(`/api/characters/${id}`, { cache: 'no-store' })
            ).json()) as { name?: string }
          ).name,
        id,
      );
      expect(serverName).toBe(name);

      // Запись удалена после подтверждённого сохранения.
      await expect
        .poll(async () =>
          page.evaluate(
            () =>
              Object.keys(localStorage).filter((key) =>
                key.startsWith('dcs:unsaved:v1:'),
              ).length,
          ),
        )
        .toBe(0);
      await expect(page.getByTestId('unsaved-indicator')).toHaveCount(0);
    },
  );

  test(
    'конфликт версий с прошлой сессии показывает выбор и не перетирает чужие поля',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      await openApp(page, sheetPath(id));

      const state = await page.evaluate(async (id) => {
        const current = (await (
          await fetch(`/api/characters/${id}`, { cache: 'no-store' })
        ).json()) as { rev?: number; name?: string };
        const user = JSON.parse(
          localStorage.getItem('digital_charsheets_user') ?? '{}',
        ) as { uid?: string };
        return {
          rev: current.rev ?? 0,
          name: current.name ?? '',
          uid: user.uid ?? null,
        };
      }, id);
      expect(state.uid).toBeTruthy();

      // Другое устройство ушло вперёд, пока на этом лежал неотправленный
      // патч: оно изменило то же поле `name`.
      const external = await page.evaluate(
        async ({ id, rev }) =>
          (
            await fetch(`/api/characters/${id}`, {
              method: 'PUT',
              headers: {
                'content-type': 'application/json',
                'if-match': `"${rev}"`,
              },
              body: JSON.stringify({ name: 'Внешнее имя' }),
            })
          ).status,
        { id, rev: state.rev },
      );
      expect(external).toBe(200);

      const localName = `Локальное ${Date.now().toString(36)}`;
      await page.evaluate(
        ({ uid, id, rev, name, baseName }) => {
          localStorage.setItem(
            `dcs:unsaved:v1:${uid}`,
            JSON.stringify([
              {
                id,
                page: 'page-old',
                seq: 1,
                data: { name },
                base: { name: baseName },
                baseRev: rev,
                savedAt: Date.now(),
              },
            ]),
          );
        },
        {
          uid: state.uid,
          id,
          rev: state.rev,
          name: localName,
          baseName: state.name,
        },
      );

      await openApp(page, sheetPath(id));
      const banner = page.getByTestId('unsaved-restore-banner');
      await expect(banner).toBeVisible({ timeout: 15_000 });
      await expect(banner).toContainText(
        'You have unsaved edits from last session',
      );

      await banner.getByRole('button', { name: 'Apply' }).click();
      await expect(banner).toHaveCount(0);
      // Поле менялось и локально, и на сервере: остаётся серверное значение,
      // иначе «Применить» откатило бы чужое сохранение; пользователь видит
      // предупреждение, что часть старых правок не применена.
      await expect
        .poll(
          async () =>
            page.evaluate(
              async (id) =>
                (
                  (await (
                    await fetch(`/api/characters/${id}`, {
                      cache: 'no-store',
                    })
                  ).json()) as { name?: string }
                ).name,
              id,
            ),
          { timeout: 15_000 },
        )
        .toBe('Внешнее имя');
      await expect(
        page.locator('li', { hasText: 'Some old edits were not applied' }),
      ).toBeVisible();
    },
  );

  test(
    'конфликт версий применяет независимые старые правки поверх новых',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      await openApp(page, sheetPath(id));

      const state = await page.evaluate(async (id) => {
        const current = (await (
          await fetch(`/api/characters/${id}`, { cache: 'no-store' })
        ).json()) as {
          rev?: number;
          name?: string;
          quirk?: string;
        };
        const user = JSON.parse(
          localStorage.getItem('digital_charsheets_user') ?? '{}',
        ) as { uid?: string };
        return {
          rev: current.rev ?? 0,
          name: current.name ?? '',
          quirk: current.quirk ?? '',
          uid: user.uid ?? null,
        };
      }, id);
      expect(state.uid).toBeTruthy();

      // Другое устройство меняет другое поле (`quirk`), а на этом остался
      // старый патч с именем: имя применится, чужой quirk сохранится.
      const externalQuirk = `Внешняя причуда ${Date.now().toString(36)}`;
      const external = await page.evaluate(
        async ({ id, rev, quirk }) =>
          (
            await fetch(`/api/characters/${id}`, {
              method: 'PUT',
              headers: {
                'content-type': 'application/json',
                'if-match': `"${rev}"`,
              },
              body: JSON.stringify({ quirk }),
            })
          ).status,
        { id, rev: state.rev, quirk: externalQuirk },
      );
      expect(external).toBe(200);

      const localName = `Локальное ${Date.now().toString(36)}`;
      await page.evaluate(
        ({ uid, id, rev, name, baseName }) => {
          localStorage.setItem(
            `dcs:unsaved:v1:${uid}`,
            JSON.stringify([
              {
                id,
                page: 'page-old',
                seq: 1,
                data: { name },
                base: { name: baseName },
                baseRev: rev,
                savedAt: Date.now(),
              },
            ]),
          );
        },
        {
          uid: state.uid,
          id,
          rev: state.rev,
          name: localName,
          baseName: state.name,
        },
      );

      await openApp(page, sheetPath(id));
      const banner = page.getByTestId('unsaved-restore-banner');
      await expect(banner).toBeVisible({ timeout: 15_000 });
      await banner.getByRole('button', { name: 'Apply' }).click();
      await expect(banner).toHaveCount(0);
      await expect
        .poll(
          async () =>
            page.evaluate(
              async (id) =>
                (await (
                  await fetch(`/api/characters/${id}`, { cache: 'no-store' })
                ).json()) as { name?: string; quirk?: string },
              id,
            ),
          { timeout: 15_000 },
        )
        .toMatchObject({ name: localName, quirk: externalQuirk });
      await expect(
        page.locator('li', { hasText: 'Some old edits were not applied' }),
      ).toHaveCount(0);
    },
  );
});
