import { expect, test } from '@playwright/test';

import {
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

      await startEditing(info);
      await info.getByRole('textbox', { name: 'Name' }).fill('Локальное имя');
      await info.getByTestId('save-button').first().click();

      // Первый PUT получает 409, второй — уже с новой версией — 200.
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
      // правка не сохранена; отложенное применение происходит после save.
      const rev = await page.evaluate(
        async (id) =>
          (
            (await (
              await fetch(`/api/characters/${id}`, { cache: 'no-store' })
            ).json()) as { rev?: number }
          ).rev ?? 0,
        id,
      );
      await page.evaluate(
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

      await startEditing(info);
      await page.waitForTimeout(150);
      const beforeDirty = getStatuses.length;
      await page.evaluate(() =>
        window.dispatchEvent(
          new PageTransitionEvent('pageshow', { persisted: true }),
        ),
      );
      await page.waitForTimeout(500);
      // Гейт сработал: пока форма грязная, GET не уходил.
      expect(getStatuses.length).toBe(beforeDirty);

      await info
        .getByRole('textbox', { name: 'Name' })
        .fill('После сохранения');
      await info.getByTestId('save-button').first().click();
      // Отложенное обновление применилось после сохранения.
      await expect
        .poll(() => getStatuses.length, { timeout: 20_000 })
        .toBeGreaterThan(beforeDirty);
      expect(getStatuses[getStatuses.length - 1]).toBe(200);
    },
  );
});
