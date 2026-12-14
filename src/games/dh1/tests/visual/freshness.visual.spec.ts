import { expect, test, type Page } from '@playwright/test';

import {
  editModeToggle,
  expectViewMode,
  gameCharacterId,
  openApp,
  prepare,
  sheetPath,
  startEditing,
} from '../../../../../tests/visual/helpers';

/**
 * Свежесть листа DH1: `pageshow` перечитывает один лист (ETag/304), а `409`
 * при сохранении не теряет патч — клиент берёт текущую версию и повторяет
 * запись поверх неё. Скриншотов нет: проверка сетевая и функциональная.
 */

/** Имя листа до внешней правки: тесты опроса возвращают его в конце. */
async function readCharacterName(page: Page, id: string): Promise<string> {
  return page.evaluate(async (characterId) => {
    const response = await fetch(`/api/characters/${characterId}`, {
      cache: 'no-store',
    });
    const body = (await response.json()) as { name?: string };
    return body.name ?? '';
  }, id);
}

/** Вернуть имя листа, изменённое «внешней правкой» в тестах опроса. */
async function restoreCharacterName(
  page: Page,
  id: string,
  name: string,
): Promise<void> {
  await page.evaluate(
    async ({ characterId, nextName }) => {
      const current = (await (
        await fetch(`/api/characters/${characterId}`, { cache: 'no-store' })
      ).json()) as { rev?: number };
      await fetch(`/api/characters/${characterId}`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'if-match': `"${current.rev ?? 0}"`,
        },
        body: JSON.stringify({ name: nextName }),
      });
    },
    { characterId: id, nextName: name },
  );
}
test.describe('свежесть листа Dark Heresy', { tag: '@plugin:dh1' }, () => {
  test(
    'pageshow перечитывает лист, 409 уходит в авто-повтор',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      await openApp(page, sheetPath(id));

      const info = page.locator('#info-section:visible').first();
      await expect(info).toContainText('Lucius Varn');

      // Другое устройство переименовало лист.
      const freshName = `Свежесть ${Date.now().toString(36)}`;
      const externalStatus = await page.evaluate(
        async ({ id, name }) => {
          const current = (await (
            await fetch(`/api/characters/${id}`, { cache: 'no-store' })
          ).json()) as { rev?: number };
          return (
            await fetch(`/api/characters/${id}`, {
              method: 'PUT',
              headers: {
                'content-type': 'application/json',
                'if-match': `"${current.rev ?? 0}"`,
              },
              body: JSON.stringify({ name }),
            })
          ).status;
        },
        { id, name: freshName },
      );
      expect(externalStatus).toBe(200);

      const getStatuses: number[] = [];
      page.on('response', (response) => {
        const url = new URL(response.url());
        if (
          url.pathname === `/api/characters/${id}` &&
          response.request().method() === 'GET'
        ) {
          getStatuses.push(response.status());
        }
      });

      await page.evaluate(() =>
        window.dispatchEvent(
          new PageTransitionEvent('pageshow', { persisted: true }),
        ),
      );
      await expect.poll(() => getStatuses).toContain(200);
      await expect(info).toContainText(freshName);

      // Повторный возврат без изменений — 304, тело не скачивается.
      await page.waitForTimeout(400);
      await page.evaluate(() =>
        window.dispatchEvent(
          new PageTransitionEvent('pageshow', { persisted: true }),
        ),
      );
      await expect.poll(() => getStatuses).toContain(304);

      // Конфликт: внешняя правка, затем правка в открытой форме.
      const staleRev = await page.evaluate(
        async (id) =>
          (
            (await (
              await fetch(`/api/characters/${id}`, { cache: 'no-store' })
            ).json()) as { rev?: number }
          ).rev ?? 0,
        id,
      );
      const conflictStatus = await page.evaluate(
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
        { id, rev: staleRev },
      );
      expect(conflictStatus).toBe(200);

      const putStatuses: number[] = [];
      page.on('response', (response) => {
        const url = new URL(response.url());
        if (
          url.pathname === `/api/characters/${id}` &&
          response.request().method() === 'PUT'
        ) {
          putStatuses.push(response.status());
        }
      });

      await expectViewMode(page);
      await startEditing(page);
      const nameInput = info.getByRole('textbox', { name: 'Name' });
      await nameInput.fill('Локальное имя');
      // blur досылает черновик; первый PUT получает 409, второй — уже с новой
      // версией — 200.
      await nameInput.blur();
      await expect.poll(() => putStatuses, { timeout: 20_000 }).toContain(409);
      await expect.poll(() => putStatuses, { timeout: 20_000 }).toContain(200);

      const serverName = await page.evaluate(
        async (id) =>
          (
            (await (
              await fetch(`/api/characters/${id}`, { cache: 'no-store' })
            ).json()) as { name?: string }
          ).name,
        id,
      );
      expect(serverName).toBe('Локальное имя');

      // Грязная форма: возврат в приложение не перечитывает лист, пока
      // черновик не отправлен; отложенное применение происходит после
      // автосохранения.
      const rev = await page.evaluate(
        async (id) =>
          (
            (await (
              await fetch(`/api/characters/${id}`, { cache: 'no-store' })
            ).json()) as { rev?: number }
          ).rev ?? 0,
        id,
      );
      const externalEditStatus = await page.evaluate(
        async ({ id, rev }) =>
          (
            await fetch(`/api/characters/${id}`, {
              method: 'PUT',
              headers: {
                'content-type': 'application/json',
                'if-match': `"${rev}"`,
              },
              body: JSON.stringify({ name: 'Внешнее имя 2' }),
            })
          ).status,
        { id, rev },
      );
      expect(externalEditStatus, 'внешняя правка листа').toBe(200);

      // Управляемое поле делает черновик грязным; фокус не снимаем — до
      // паузы автосохранения PUT ещё не ушёл.
      const spent = page
        .locator('#progression-section:visible')
        .first()
        .locator('#total-exp-edit');
      await spent.fill('2300');
      await page.waitForTimeout(150);
      const beforeDirty = getStatuses.length;
      await page.evaluate(() =>
        window.dispatchEvent(
          new PageTransitionEvent('pageshow', { persisted: true }),
        ),
      );
      await page.waitForTimeout(300);
      // Гейт сработал: пока черновик dirty, GET не уходил.
      expect(
        getStatuses.length,
        'пока черновик не отправлен, GET листа не идёт',
      ).toBe(beforeDirty);

      // Пауза автосохранения отправляет PUT, после чего отложенное
      // обновление применяется само.
      await expect
        .poll(() => getStatuses.length, { timeout: 20_000 })
        .toBeGreaterThan(beforeDirty);
      expect(getStatuses[getStatuses.length - 1]).toBe(200);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    },
  );

  test(
    'два окна: сохранение видно без фокуса',
    { tag: '@desktop' },
    async ({ context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      const dashboard = await context.newPage();
      await openApp(dashboard, '/');
      const sheet = await context.newPage();
      await openApp(sheet, sheetPath(id));

      const watcher = await context.newPage();
      await openApp(watcher, sheetPath(id));
      const watchedInfo = watcher.locator('#info-section:visible').first();

      const info = sheet.locator('#info-section:visible').first();
      await startEditing(sheet);
      const freshName = `Окна ${Date.now().toString(36)}`;
      const nameInput = info.getByRole('textbox', { name: 'Name' });
      await nameInput.fill(freshName);

      // blur досылает черновик и запускает запись, как прежняя кнопка Save.
      const started = Date.now();
      await nameInput.blur();

      // Остальные окна получают сообщение канала и перечитывают данные без
      // возврата фокуса и без перезагрузки.
      await expect(
        dashboard.getByText(freshName).first(),
        'карточка на дашборде обновилась по BroadcastChannel',
      ).toBeVisible({ timeout: 3_000 });
      await expect(watchedInfo).toContainText(freshName, { timeout: 3_000 });
      expect(
        Date.now() - started,
        'оба окна сходятся по каналу быстрее 2 с',
      ).toBeLessThan(2_000);
    },
  );

  test(
    'видимая вкладка сходится опросом без событий',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      await openApp(page, sheetPath(id));

      const originalName = await readCharacterName(page, id);
      const freshName = `Опрос-тик ${Date.now().toString(36)}`;
      const status = await page.evaluate(
        async ({ id, name }) => {
          const current = (await (
            await fetch(`/api/characters/${id}`, { cache: 'no-store' })
          ).json()) as { rev?: number };
          return (
            await fetch(`/api/characters/${id}`, {
              method: 'PUT',
              headers: {
                'content-type': 'application/json',
                'if-match': `"${current.rev ?? 0}"`,
              },
              body: JSON.stringify({ name }),
            })
          ).status;
        },
        { id, name: freshName },
      );
      expect(status).toBe(200);

      // Никаких фокусов и visibilitychange: только тик опроса (≤ 25 с).
      const started = Date.now();
      const info = page.locator('#info-section:visible').first();
      await expect(info).toContainText(freshName, { timeout: 30_000 });
      expect(
        Date.now() - started,
        'один опрос укладывается в 25 с',
      ).toBeLessThan(25_000);
      await restoreCharacterName(page, id, originalName);
    },
  );

  test(
    'скрытая вкладка не опрашивает, видимая сходится по внешней правке',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      await openApp(page, sheetPath(id));

      const getStatuses: number[] = [];
      page.on('response', (response) => {
        const url = new URL(response.url());
        if (
          url.pathname === `/api/characters/${id}` &&
          response.request().method() === 'GET'
        ) {
          getStatuses.push(response.status());
        }
      });

      // Скрываем вкладку так, как это видит код (visibilityState).
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'hidden',
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const beforeHidden = getStatuses.length;
      await page.waitForTimeout(21_000);
      expect(
        getStatuses.length,
        'скрытая вкладка не должна опрашивать лист',
      ).toBe(beforeHidden);

      // Внешняя правка «с другого устройства»: без канала и без фокуса.
      const originalName = await readCharacterName(page, id);
      const freshName = `Опрос ${Date.now().toString(36)}`;
      const status = await page.evaluate(
        async ({ id, name }) => {
          const current = (await (
            await fetch(`/api/characters/${id}`, { cache: 'no-store' })
          ).json()) as { rev?: number };
          return (
            await fetch(`/api/characters/${id}`, {
              method: 'PUT',
              headers: {
                'content-type': 'application/json',
                'if-match': `"${current.rev ?? 0}"`,
              },
              body: JSON.stringify({ name }),
            })
          ).status;
        },
        { id, name: freshName },
      );
      expect(status).toBe(200);

      // Возврат видимости: немедленная проверка и обычный интервал опроса.
      await page.evaluate(() => {
        delete (document as unknown as { visibilityState?: string })
          .visibilityState;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const info = page.locator('#info-section:visible').first();
      await expect(info, 'лист сходится опросом ≤ 25 с').toContainText(
        freshName,
        { timeout: 30_000 },
      );
      expect(getStatuses.length).toBeGreaterThan(beforeHidden);
      await restoreCharacterName(page, id, originalName);
    },
  );
});
