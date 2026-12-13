import { expect, test } from '@playwright/test';

import { getState, openApp, prepare, seedTempAccountSheet } from './helpers';

/**
 * Свежесть дашборда: возврат в приложение (pageshow из bfcache) перечитывает
 * список, а повторный возврат без изменений получает `304` по `ETag`.
 * Скриншотов нет — проверка сетевая и функциональная.
 */
test.describe('свежесть данных', () => {
  test(
    'дашборд перечитывает список по pageshow и валидирует его через ETag',
    { tag: '@desktop' },
    async ({ page, context }) => {
      // Сессия воркера нужна, чтобы прочитать systemId посеянного листа;
      // писать будем только на своём временном аккаунте.
      await prepare(context);
      // Свой временный аккаунт: переименование листа пишет ревизию, и на
      // общем фикстурном листе она добавляла сессию в чужой тест истории.
      const freshName = `Свежесть ${Date.now().toString(36)}`;
      // Редакцию берём у посеянного листа, а не литералом: host-сценарию
      // важна свежесть дашборда, а не конкретная игра (D24).
      const seeded = await page.request.get(
        `/api/characters/${encodeURIComponent(getState().dndId)}`,
      );
      expect(seeded.ok()).toBe(true);
      const { systemId } = (await seeded.json()) as { systemId: string };
      const firstId = await seedTempAccountSheet(page, systemId, {
        name: 'Свежесть temp',
      });
      await openApp(page, '/');

      // Имитируем другое устройство: меняем имя мимо этого клиента, с
      // честным If-Match, как это сделал бы второй экземпляр приложения.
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
        { id: firstId, name: freshName },
      );
      expect(externalStatus).toBe(200);

      const listStatuses: number[] = [];
      page.on('response', (response) => {
        const url = new URL(response.url());
        if (
          url.pathname === '/api/characters' &&
          response.request().method() === 'GET'
        ) {
          listStatuses.push(response.status());
        }
      });

      await page.evaluate(() =>
        window.dispatchEvent(
          new PageTransitionEvent('pageshow', { persisted: true }),
        ),
      );
      await expect(page.getByText(freshName).first()).toBeVisible();
      await expect.poll(() => listStatuses).toContain(200);

      // Второй возврат без изменений: ETag совпал, тело не скачивается.
      await page.waitForTimeout(400);
      await page.evaluate(() =>
        window.dispatchEvent(
          new PageTransitionEvent('pageshow', { persisted: true }),
        ),
      );
      await expect.poll(() => listStatuses).toContain(304);
    },
  );
});
