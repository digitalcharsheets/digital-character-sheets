import { expect, test, type Page } from '@playwright/test';

import { blockingViolations } from './axe';
import { seedScratchParty } from './editor-helpers';
import {
  clickCanvasToken,
  dragCanvasTokenByCells,
  expectRunSaved,
  expectSceneState,
  fetchRunScene,
  openRunPanel,
  openRunTab,
  type RunSceneRecord,
} from './gm-run-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  openApp,
  openDarkTv,
  screenshotPage,
} from './helpers';
import { sceneObjectOrder } from './scene-object-order';

/**
 * ─── LANDMARK: WALLS BLOCK TOKENS ─────────────────────────────────────────
 * Стена — препятствие для токенов и преграда на ТВ при выключенном рентгене.
 * Сцена 16×12: вертикальная стена x=6 (y 0…10), «Scout» справа от неё,
 * «Behind» вплотную слева (0.25-сетка: зазор 0.13 от полосы стены) и
 * legacy-«Squatter» у передней грани (API его принимает; центр впереди, поэтому
 * он остаётся видимым; под стеной — только центр на линии/за ней).
 *
 * GM-RUN: ввод X=6 (на стену) примагничивает к 6.25; drag на полклетки в
 * стену не пускает; drag на 2 клетки влево переносит на свободную 4.25.
 * ТВ: в cinematic диорама рисует «Behind» до стены (порядок «перед/за
 * стеной»), flat — отдельным слоем wall-overlay поверх токенов; в tactical
 * слой исчезает и призраки/срезы работают как раньше.
 */

const SCENE_NAME = 'Wall tokens';
const WALL_ID = 'sp_AAAAAAAAAA';
const SCOUT_ID = 'tk_AAAAAAAAAA';
const BEHIND_ID = 'tk_BBBBBBBBBB';
/** Legacy-токен у передней грани: API его принимает, центр впереди. */
const SQUATTER_ID = 'tk_CCCCCCCCCC';
const WALL_X = 6;

const SIDE_WALL = {
  id: WALL_ID,
  kind: 'polyline' as const,
  role: 'wall' as const,
  opacity: 1,
  points: [
    { x: WALL_X, y: 0 },
    { x: WALL_X, y: 10 },
  ],
};

const PATCH = {
  name: SCENE_NAME,
  grid: { cols: 16, rows: 12, unit: 'm' as const, size: 1 },
  background: 'stone-dark',
  texture: 'soft',
  primitives: [SIDE_WALL],
  tokens: [
    {
      id: SCOUT_ID,
      kind: 'pc',
      label: 'Scout',
      x: 8.5,
      y: 8.5,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 7, max: 10 },
    },
    {
      id: BEHIND_ID,
      kind: 'enemy',
      label: 'Behind',
      x: 4.75,
      y: 8.5,
      size: 1,
      visible: true,
      showHp: false,
    },
    {
      id: SQUATTER_ID,
      kind: 'enemy',
      label: 'Squatter',
      x: WALL_X,
      y: 4,
      size: 1,
      visible: true,
      showHp: false,
    },
  ],
  visibleToPlayers: true,
};

async function seedWallTokens(
  page: Page,
  context: Parameters<typeof seedScratchParty>[1],
) {
  const scratch = await seedScratchParty(page, context, {
    name: 'Wall tokens table',
    chapters: ['Chapter One'],
    standalone: [
      {
        name: SCENE_NAME,
        chapter: 0,
        grid: { cols: 16, rows: 12 },
        background: 'stone-dark',
      },
    ],
  });
  const sceneId = scratch.sceneIds[SCENE_NAME];
  expect(sceneId, 'сцена создана').toBeTruthy();
  const patch = await page.request.patch(
    `/api/parties/${scratch.partyId}/scenes/${sceneId}`,
    { headers: { 'If-Match': '*' }, data: PATCH },
  );
  expect(patch.status(), 'PATCH сцены со стеной').toBe(200);
  const active = await page.request.put(
    `/api/parties/${scratch.partyId}/active-scene`,
    { data: { sceneId } },
  );
  expect(active.status(), 'активная сцена').toBe(200);
  return { partyId: scratch.partyId, sceneId };
}

function scoutOf(scene: Pick<RunSceneRecord, 'tokens'>): {
  x: number;
  y: number;
} {
  const scout = scene.tokens.find((token) => token.id === SCOUT_ID);
  if (!scout) throw new Error('Scout не найден');
  return { x: scout.x, y: scout.y };
}

/** Дождаться сохранения и проверить серверную позицию Scout. */
async function expectScoutAt(
  page: Page,
  partyId: string,
  sceneId: string,
  x: number,
  message: string,
): Promise<void> {
  await expectRunSaved(page);
  await expectSceneState(
    page,
    partyId,
    sceneId,
    (scene) => {
      const scout = scoutOf(scene);
      return scout.x === x && scout.y === 8.5;
    },
    message,
  );
}

test.describe('стена и токены: расстановка и перекрытие', () => {
  test(
    'desktop: GM-RUN — ввод и drag не ставят токен на стену',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId, sceneId } = await seedWallTokens(page, context);
      await openApp(page, `/tables/${partyId}/run`);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await openRunPanel(page);
      await openRunTab(page, 'tokens');

      await clickCanvasToken(page, 'Scout');
      const posX = page.getByTestId('gm-run-pos-x');
      const posY = page.getByTestId('gm-run-pos-y');
      await expect(posX).toHaveValue('8.5');
      await expect(posY).toHaveValue('8.5');

      // Ввод X=6 — это полоса стены (5.88…6.12). Токен примагничивается к
      // ближайшей свободной четверть-клетке справа: 6.25 (зазор 0.13).
      await posX.fill('6');
      await expect(posX).toHaveValue('6.25');
      await expect(posY).toHaveValue('8.5');
      await expectScoutAt(
        page,
        partyId,
        sceneId,
        6.25,
        'Scout примагничен к 6.25',
      );

      await expectNoHorizontalOverflow(page);
      await expectNoRawI18nKeys(page, 'GM-RUN (en)');
      expect(
        await blockingViolations(page),
        'GM-RUN: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-token-walls-gm-run-desktop-en.png', {
        maskAvatar: false,
      });

      // Drag на полклетки в стену: цель 5.75 накрывает стену, токен остаётся
      // на 6.25 (ближайшая свободная справа), а не встаёт поверх стены.
      await dragCanvasTokenByCells(page, 'Scout', -0.5, 0);
      await expect(posX).toHaveValue('6.25');
      await expect(posY).toHaveValue('8.5');
      await expectScoutAt(
        page,
        partyId,
        sceneId,
        6.25,
        'Scout держится на 6.25',
      );

      // Drag на 2 клетки влево: цель 4.25 — свободная четверть-клетка слева
      // от стены (4.25…5.25, зазор 0.63 от полосы). Токен переходит туда.
      await dragCanvasTokenByCells(page, 'Scout', -2, 0);
      await expect(posX).toHaveValue('4.25');
      await expect(posY).toHaveValue('8.5');
      await expectScoutAt(
        page,
        partyId,
        sceneId,
        4.25,
        'Scout перенесён на 4.25',
      );
      const saved = await fetchRunScene(page, partyId, sceneId);
      expect(scoutOf(saved)).toEqual({ x: 4.25, y: 8.5 });
      // В любом случае токен не стоит на стене: x+1 ≤ 5.75 или x ≥ 6.25.
      const scout = scoutOf(saved);
      expect(scout.x + 1 <= 5.75 || scout.x >= 6.25).toBe(true);
    },
  );

  test(
    'desktop: ТВ — cinematic: стена накрывает токен за ней, передние видны',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await seedWallTokens(page, context);
      const issued = await page.request.post(
        `/api/parties/${partyId}/display`,
        { data: {} },
      );
      expect(issued.status(), 'выпуск display-ссылки').toBe(200);
      const { token } = (await issued.json()) as { token: string };

      await openDarkTv(page, context, token);
      const screen = page.getByTestId('display-screen');
      await expect(screen).toBeVisible();
      await expect(screen).toContainText(SCENE_NAME);
      await expect(screen).toHaveAttribute('data-map-view', 'diorama');
      const diorama = page.getByTestId('diorama-svg');
      await expect(diorama).toBeVisible();

      // Tactical (рентген включён): прежнее поведение, стены-срезы/призраки.
      await expect(screen).toHaveAttribute('data-occlusion-mode', 'tactical');
      await expect(page.getByTestId('diorama-token')).toHaveCount(3);

      // Cinematic: стена — преграда. «Behind» стоит за стеной и рисуется в
      // objects ДО неё; «Scout» перед стеной — после (его не перекрывает).
      await page.getByTestId('display-occlusion-toggle').click();
      await expect(screen).toHaveAttribute('data-occlusion-mode', 'cinematic');
      await expect(diorama).toHaveAttribute('data-occlusion-mode', 'cinematic');
      await expect(page.getByTestId('diorama-token-ghost')).toHaveCount(0);
      await expect(diorama.locator('[data-cutaway="true"]')).toHaveCount(0);
      const objectOrder = await sceneObjectOrder(diorama);
      const behindIndex = objectOrder.indexOf(BEHIND_ID);
      const squatterIndex = objectOrder.indexOf(SQUATTER_ID);
      const wallIndex = objectOrder.indexOf(`wall:${WALL_ID}:s0`);
      const scoutIndex = objectOrder.indexOf(SCOUT_ID);
      expect(behindIndex, 'Behind в objects').toBeGreaterThanOrEqual(0);
      expect(squatterIndex, 'Squatter в objects').toBeGreaterThanOrEqual(0);
      expect(wallIndex, 'стена в objects').toBeGreaterThanOrEqual(0);
      expect(scoutIndex, 'Scout в objects').toBeGreaterThanOrEqual(0);
      expect(behindIndex, 'Behind рисуется до стены').toBeLessThan(wallIndex);
      expect(
        squatterIndex,
        'legacy-токен у передней грани рисуется после стены',
      ).toBeGreaterThan(wallIndex);
      expect(scoutIndex, 'Scout рисуется после стены').toBeGreaterThan(
        wallIndex,
      );
      await expectNoHorizontalOverflow(page);
      await screenshotPage(
        page,
        'scene-token-walls-tv-diorama-cinematic-en.png',
      );

      // Flat: стена идёт слоем wall-overlay после обычных токенов.
      await page.getByTestId('display-view-flat').click();
      const flat = page.getByTestId('display-scene');
      await expect(flat).toBeVisible();
      await expect(flat).toHaveAttribute('data-view', 'flat');
      await expect(flat).toHaveAttribute('data-occlusion-mode', 'cinematic');
      const overlay = flat.locator('[data-layer="wall-overlay"]');
      await expect(overlay).toHaveCount(1);
      await expect(
        overlay.locator(`[data-primitive-id="${WALL_ID}"]`),
      ).toHaveCount(1);
      const flatLayers = await flat
        .locator('[data-layer]')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-layer') ?? ''),
        );
      expect(flatLayers.indexOf('wall-overlay')).toBeGreaterThan(
        flatLayers.indexOf('tokens'),
      );
      expect(flatLayers.indexOf('wall-overlay')).toBeLessThan(
        flatLayers.indexOf('labels'),
      );
      await expect(flat.locator('[data-token-id]')).toHaveCount(3);
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'scene-token-walls-tv-flat-cinematic-en.png');

      // Tactical: слой исчезает, порядок прежний.
      await page.getByTestId('display-occlusion-toggle').click();
      await expect(flat).toHaveAttribute('data-occlusion-mode', 'tactical');
      await expect(flat.locator('[data-layer="wall-overlay"]')).toHaveCount(0);
    },
  );
});
