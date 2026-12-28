import { expect, test, type Locator, type Page } from '@playwright/test';

import { openScratchLauncherTab, seedScratchParty } from './editor-helpers';
import { expectNoHorizontalOverflow } from './helpers';

/**
 * ─── LANDMARK: SCENE VIEWER PAN ───────────────────────────────────────────
 * Сценарий владельца: в полноэкранном просмотре отдельной сцены карту нельзя
 * было таскать мышкой после увеличения. Открываем сцену из галереи
 * временного стола, увеличиваем кнопкой, тянем карту мышью поверх токена и
 * проверяем, что сдвинулась именно камера (`data-pan` и bbox токена), масштаб
 * не изменился, просмотр не закрылся, «Вписать» вернуло 100%, колесо по-прежнему
 * зумит, а на 100% перетаскивание безопасно ничего не делает.
 *
 * Селекторы — контракт просмотрщика и канваса: `scene-viewer`,
 * `scene-viewer-close`, `scene-canvas` с `data-zoom`/`data-pan`, кнопки с
 * `aria-label` `zoomIn`/`zoomOut`/`zoomFit` и `data-token-id` токена.
 */

const SCENE_NAME = 'Viewer pan scene';
const TOKEN_ID = 'tk_PAN0000001';

const SCENE_PATCH = {
  tokens: [
    {
      id: TOKEN_ID,
      kind: 'enemy',
      label: 'Scout',
      x: 10,
      y: 7,
      size: 2,
      visible: true,
      showHp: false,
    },
  ],
};

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box, 'элемент карты виден').not.toBeNull();
  return box!;
}

async function readPan(page: Page) {
  const canvas = page.getByTestId('scene-canvas');
  const raw = (await canvas.getAttribute('data-pan')) ?? '';
  const [x, y] = raw.split(',').map(Number);
  return { x, y };
}

async function dragBy(
  page: Page,
  from: { x: number; y: number },
  dx: number,
  dy: number,
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
  await page.mouse.up();
}

test.describe('просмотр сцены: панорама перетаскиванием', () => {
  test(
    'desktop: drag после зума двигает карту, «Вписать» возвращает 100%',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));

      // Временный стол с одной сценой и токеном: не зависим от демо-данных.
      const scratch = await seedScratchParty(page, context, {
        name: 'Viewer Pan Night',
        chapters: ['Chapter One'],
        standalone: [
          {
            name: SCENE_NAME,
            chapter: 0,
            grid: { cols: 24, rows: 16 },
            background: 'stone-dark',
          },
        ],
      });
      const { partyId } = scratch;
      const sceneId = scratch.sceneIds[SCENE_NAME];
      expect(sceneId, 'сцена просмотра создана').toBeTruthy();
      const patch = await page.request.patch(
        `/api/parties/${partyId}/scenes/${sceneId}`,
        { headers: { 'If-Match': '*' }, data: SCENE_PATCH },
      );
      expect(patch.status(), 'PATCH токена сцены').toBe(200);

      await openScratchLauncherTab(page, partyId);
      const card = page
        .getByTestId('scene-gallery-card')
        .filter({ hasText: SCENE_NAME });
      await expect(card, 'карточка сцены в галерее').toHaveCount(1);
      await card.getByTestId('scene-gallery-open').click();

      const viewer = page.getByTestId('scene-viewer');
      await expect(viewer).toBeVisible();
      // Подсказка объясняет владельцу, что карту можно таскать.
      await expect(viewer).toContainText('drag to pan');
      const canvas = page.getByTestId('scene-canvas');
      await expect(canvas).toBeVisible();
      const token = canvas.locator(`[data-token-id="${TOKEN_ID}"]`);
      await expect(token, 'токен сцены в просмотре').toHaveCount(1);
      await expect(canvas).toHaveAttribute('data-zoom', '1');
      await expect(canvas).toHaveAttribute('data-pan', '0,0');
      const initialBox = await boxOf(token);

      // ── Зум кнопкой и drag поверх токена ──────────────────────────────
      await viewer.getByRole('button', { name: 'Zoom in' }).click();
      await expect(canvas).toHaveAttribute('data-zoom', '1.25');
      await expect(viewer.getByText('125%')).toBeVisible();
      const zoomedBox = await boxOf(token);
      const dragStart = {
        x: zoomedBox.x + zoomedBox.width / 2,
        y: zoomedBox.y + zoomedBox.height / 2,
      };
      await dragBy(page, dragStart, 70, 45);

      const pan = await readPan(page);
      expect(
        Math.abs(pan.x - 70),
        'панорама сдвинулась по X на drag',
      ).toBeLessThanOrEqual(2);
      expect(
        Math.abs(pan.y - 45),
        'панорама сдвинулась по Y на drag',
      ).toBeLessThanOrEqual(2);
      // Масштаб не изменился, просмотр не закрылся, токен тот же.
      await expect(canvas).toHaveAttribute('data-zoom', '1.25');
      await expect(viewer.getByText('125%')).toBeVisible();
      await expect(viewer).toBeVisible();
      await expect(page.getByTestId('scene-viewer')).toHaveCount(1);
      await expect(page.getByTestId('scene-viewer-close')).toBeVisible();
      await expect(token, 'токен не исчез после панорамы').toHaveCount(1);
      // Карта и токен реально сдвинулись в кадре.
      const movedBox = await boxOf(token);
      expect(
        Math.abs(movedBox.x - zoomedBox.x - pan.x),
        'bbox токена сдвинулся вместе с картой по X',
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(movedBox.y - zoomedBox.y - pan.y),
        'bbox токена сдвинулся вместе с картой по Y',
      ).toBeLessThanOrEqual(1);

      // ── «Вписать» возвращает 100% и исходный кадр ──────────────────────
      await viewer.getByRole('button', { name: 'Fit to view' }).click();
      await expect(canvas).toHaveAttribute('data-zoom', '1');
      await expect(canvas).toHaveAttribute('data-pan', '0,0');
      await expect(viewer.getByText('100%')).toBeVisible();
      const fittedBox = await boxOf(token);
      expect(
        Math.abs(fittedBox.x - initialBox.x),
        '«Вписать» вернуло токен на исходное место по X',
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(fittedBox.y - initialBox.y),
        '«Вписать» вернуло токен на исходное место по Y',
      ).toBeLessThanOrEqual(1);
      await expect(viewer).toBeVisible();

      // ── Колесо по-прежнему зумит карту ─────────────────────────────────
      const canvasBox = await boxOf(canvas);
      await page.mouse.move(
        canvasBox.x + canvasBox.width / 2,
        canvasBox.y + canvasBox.height / 2,
      );
      await page.mouse.wheel(0, -120);
      await expect(canvas).toHaveAttribute('data-zoom', '1.15');
      await expect(viewer.getByText('115%')).toBeVisible();
      await viewer.getByRole('button', { name: 'Fit to view' }).click();
      await expect(canvas).toHaveAttribute('data-zoom', '1');
      await expect(canvas).toHaveAttribute('data-pan', '0,0');

      // ── На 100% drag безопасен: камера стоит, просмотр цел ─────────────
      const atFitBox = await boxOf(token);
      await dragBy(
        page,
        {
          x: atFitBox.x + atFitBox.width / 2,
          y: atFitBox.y + atFitBox.height / 2,
        },
        50,
        -30,
      );
      await expect(canvas).toHaveAttribute('data-zoom', '1');
      await expect(canvas).toHaveAttribute('data-pan', '0,0');
      await expect(viewer).toBeVisible();
      await expect(page.getByTestId('scene-viewer-close')).toBeVisible();
      const afterFitDrag = await boxOf(token);
      expect(
        Math.abs(afterFitDrag.x - atFitBox.x),
        'на 100% карта не сдвинулась по X',
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(afterFitDrag.y - atFitBox.y),
        'на 100% карта не сдвинулась по Y',
      ).toBeLessThanOrEqual(1);

      await expectNoHorizontalOverflow(page);
      expect(pageErrors, 'ошибки страницы за сценарий').toEqual([]);
    },
  );
});
