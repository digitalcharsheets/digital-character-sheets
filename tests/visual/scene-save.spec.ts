import { expect, test, type Page } from '@playwright/test';

import { seedScratchParty } from './editor-helpers';
import { openApp } from './helpers';

/**
 * Сохранение сцены редактором после удаления токена, участвующего в
 * инициативе. Токен в `initiative.entries` и `turnTokenId` должен удаляться
 * вместе с токеном: иначе PATCH отклоняется 400 «initiative entry references
 * an unknown token» и мастер видит «Сохранение не удалось». Сценарий идёт
 * через обычный UI (галерея → редактор → Delete → Save → перезагрузка) и
 * проверяет серверное состояние; свой временный стол, чтобы не задевать
 * чужие снимки.
 */
interface SceneBody {
  rev: number;
  tokens: Array<{ id: string; label: string }>;
  initiative?: {
    enabled: boolean;
    round: number;
    turnTokenId: string | null;
    entries: Array<{ tokenId: string; value: number }>;
  };
}

const TOKEN_A = 'tk_00000000A1';
const TOKEN_B = 'tk_00000000A2';

async function readScene(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<SceneBody> {
  const response = await page.request.get(
    `/api/parties/${partyId}/scenes/${sceneId}`,
  );
  expect(response.ok(), 'чтение сцены').toBe(true);
  return ((await response.json()) as { scene: SceneBody }).scene;
}

function tokenOnCanvas(page: Page, label: string) {
  // Подпись токена живёт в верхнем слое, поэтому ищем по
  // `data-token-label` на группе токена, а не по тексту внутри `[data-token-id]`.
  return page
    .locator(
      `[data-testid="scene-canvas"] [data-token-id][data-token-label="${label}"]`,
    )
    .first();
}

async function clickToken(page: Page, label: string): Promise<void> {
  const box = await tokenOnCanvas(page, label)
    .locator('circle')
    .first()
    .boundingBox();
  expect(box, `токен «${label}» на карте`).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await expect(page.getByTestId('token-selection')).toHaveCount(1);
}

async function openEditorFromGallery(
  page: Page,
  partyId: string,
): Promise<void> {
  const response = await page.request.get(`/api/parties/${partyId}/scenes`);
  expect(response.ok(), 'список сцен для сохранения').toBe(true);
  const body = (await response.json()) as {
    scenes?: Array<{ id: string; name: string }>;
  };
  const scene = body.scenes?.find((item) => item.name === 'Save check');
  expect(scene, 'сцена «Save check» в списке').toBeTruthy();
  await openApp(page, `/tables/${partyId}/gm?mode=edit&scene=${scene!.id}`);
  const overlay = page.getByTestId('scene-editor-overlay');
  await expect(overlay).toBeVisible();
  await expect(overlay).toContainText('Save check');
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
}

async function saveEditor(page: Page): Promise<void> {
  await page
    .getByTestId('scene-editor-overlay')
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(page.getByTestId('scene-save-state')).toHaveText('Saved', {
    timeout: 10_000,
  });
}

test.describe('сохранение сцены после удаления токена', () => {
  test(
    'desktop: удаление токена из инициативы, Save, перезагрузка и повторное сохранение',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, {
        name: 'Scene save scratch',
        chapters: ['Chapter One'],
        standalone: [
          { name: 'Save check', chapter: 0, grid: { cols: 16, rows: 10 } },
        ],
      });
      const { partyId } = scratch;
      const sceneId = scratch.sceneIds['Save check'];

      // Сцена с инициативой: два врага, ход у первого. PATCH с `If-Match: *`.
      const patch = await page.request.patch(
        `/api/parties/${partyId}/scenes/${sceneId}`,
        {
          headers: { 'If-Match': '*' },
          data: {
            tokens: [
              {
                id: TOKEN_A,
                kind: 'enemy',
                label: 'Goblin A',
                x: 4,
                y: 4,
                size: 1,
                visible: true,
                showHp: true,
                manualVitals: { current: 9, max: 12 },
              },
              {
                id: TOKEN_B,
                kind: 'enemy',
                label: 'Goblin B',
                x: 8,
                y: 4,
                size: 1,
                visible: true,
                showHp: true,
                manualVitals: { current: 7, max: 12 },
              },
            ],
            initiative: {
              enabled: true,
              round: 2,
              turnTokenId: TOKEN_A,
              entries: [
                { tokenId: TOKEN_A, value: 18 },
                { tokenId: TOKEN_B, value: 12 },
              ],
            },
          },
        },
      );
      expect(patch.status(), 'подготовка сцены с инициативой').toBe(200);

      await openEditorFromGallery(page, partyId);
      await expect(page.locator('[data-token-id]')).toHaveCount(2);

      // Удаляем токен, который сейчас ходит и есть в инициативе.
      await clickToken(page, 'Goblin A');
      await page.keyboard.press('Delete');
      await expect(page.locator('[data-token-id]')).toHaveCount(1);
      await expect(page.getByTestId('token-selection')).toHaveCount(0);
      await expect(page.getByTestId('scene-save-state')).toHaveText(
        'Unsaved changes',
      );

      // Save должен пройти: инициатива очищена от удалённого токена.
      await saveEditor(page);
      await expect
        .poll(async () => {
          const scene = await readScene(page, partyId, sceneId);
          return JSON.stringify({
            tokens: scene.tokens.map((token) => token.label),
            entries: scene.initiative?.entries.map((entry) => entry.tokenId),
            turn: scene.initiative?.turnTokenId,
            enabled: scene.initiative?.enabled,
          });
        })
        .toBe(
          JSON.stringify({
            tokens: ['Goblin B'],
            entries: [TOKEN_B],
            turn: null,
            enabled: true,
          }),
        );

      // Перезагрузка: сцена открывается, удалённого токена нет, инициатива
      // показывает только оставшегося участника.
      await openEditorFromGallery(page, partyId);
      await expect(page.locator('[data-token-id]')).toHaveCount(1);
      await expect(tokenOnCanvas(page, 'Goblin A')).toHaveCount(0);
      await expect(tokenOnCanvas(page, 'Goblin B')).toHaveCount(1);
      await page
        .getByTestId('scene-editor-overlay')
        .getByRole('tab', { name: 'Turns' })
        .click();
      await expect(page.getByTestId('initiative-row')).toHaveCount(1);
      await expect(page.getByTestId('initiative-row')).toContainText(
        'Goblin B',
      );

      // Повторное сохранение после загрузки: удаляем и второго участника.
      await page
        .getByTestId('scene-editor-overlay')
        .getByRole('tab', { name: 'Properties' })
        .click();
      await clickToken(page, 'Goblin B');
      await page.keyboard.press('Delete');
      await expect(page.locator('[data-token-id]')).toHaveCount(0);
      await saveEditor(page);
      await expect
        .poll(async () => {
          const scene = await readScene(page, partyId, sceneId);
          return JSON.stringify({
            tokens: scene.tokens.length,
            entries: scene.initiative?.entries.length,
            turn: scene.initiative?.turnTokenId,
          });
        })
        .toBe(JSON.stringify({ tokens: 0, entries: 0, turn: null }));

      // Сцена с пустой инициативой снова открывается и сохраняется.
      await openEditorFromGallery(page, partyId);
      await expect(page.locator('[data-token-id]')).toHaveCount(0);
      const before = await readScene(page, partyId, sceneId);
      await saveEditor(page);
      await expect
        .poll(async () => (await readScene(page, partyId, sceneId)).rev)
        .toBeGreaterThan(before.rev);
    },
  );
});
