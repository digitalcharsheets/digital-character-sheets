import { expect, test, type Page } from '@playwright/test';

import {
  clearMotionRecords,
  expectedTokenBaseCenter,
  expectSceneTokenMotion,
  expectTokenMoves,
  MOTION_BUNDLE,
  MOTION_MOVER,
  moveTokens,
  openMotionTv,
  patchSceneTokens,
  readMotionRecords,
  readTokenBaseCenter,
  runFlatDisplayMotionScenario,
  seedMotionScratch,
  tokenMotionRecords,
} from './display-motion-helpers';
import {
  canvasToken,
  dragCanvasTokenByCells,
  expectSceneState,
  fetchRunScene,
  type RunSceneToken,
} from './gm-run-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  openApp,
} from './helpers';

/**
 * ─── LANDMARK: TV MOTION VISUAL SCENARIO ─────────────────────────────────
 * Движение проверяется явным `no-preference`: визуальные эталоны снимаются
 * с `reduce`, а здесь нужен сам переезд. Основной сценарий ведёт реальный
 * GM-RUN, остальные виды/ширины — через PATCH сцены. PNG-эталоны не
 * меняются: ловушка WAAPI фиксирует факт и параметры переезда.
 */

test.use({ reducedMotion: 'no-preference' });

function tokenById(
  tokens: readonly RunSceneToken[],
  tokenId: string,
): RunSceneToken {
  const token = tokens.find((item) => item.id === tokenId);
  if (!token) throw new Error(`нет токена ${tokenId}`);
  return token;
}

async function expectNoTokenMotion(
  page: Page,
  tokenIds: readonly string[],
): Promise<void> {
  const records = await readMotionRecords(page);
  for (const tokenId of tokenIds) {
    expect(
      tokenMotionRecords(records, tokenId),
      `первый кадр/смена вида без переезда: ${tokenId}`,
    ).toEqual({ bodies: [], labels: [] });
  }
}

test(
  'ТВ 1920: GM-RUN двигает токен, группа и виды плавно доводят',
  { tag: ['@desktop'] },
  async ({ browser, page, context }) => {
    const scratch = await seedMotionScratch(page, context);
    const tv = await openMotionTv(browser, scratch.token, {
      viewport: { width: 1920, height: 1080 },
      reducedMotion: 'no-preference',
      theme: 'dark',
    });

    try {
      await expect(tv.page.getByTestId('diorama-svg')).toBeVisible();
      await expectNoTokenMotion(tv.page, [MOTION_MOVER.id, MOTION_BUNDLE.id]);

      // Реальный жест мастера: автозапуск дебаунса и следующий опрос ТВ.
      await openApp(page, `/tables/${scratch.partyId}/run`);
      await expect(page.getByTestId('gm-run-title')).toBeVisible();
      await expect(canvasToken(page, MOTION_MOVER.label)).toBeVisible();

      const beforeScene = await fetchRunScene(
        page,
        scratch.partyId,
        scratch.sceneId,
      );
      const beforeMover = tokenById(beforeScene.tokens, MOTION_MOVER.id);
      await clearMotionRecords(tv.page);
      await dragCanvasTokenByCells(page, MOTION_MOVER.label, 2, 0);
      await expectSceneState(
        page,
        scratch.partyId,
        scratch.sceneId,
        (scene) => {
          const token = scene.tokens.find(
            (item) => item.id === MOTION_MOVER.id,
          );
          return Boolean(
            token && (token.x !== beforeMover.x || token.y !== beforeMover.y),
          );
        },
        'GM-RUN не сохранил сдвиг Mover',
      );
      const afterScene = await fetchRunScene(
        page,
        scratch.partyId,
        scratch.sceneId,
      );
      const afterMover = tokenById(afterScene.tokens, MOTION_MOVER.id);
      await expectSceneTokenMotion(
        tv.page,
        MOTION_MOVER.id,
        beforeMover,
        afterMover,
        'diorama',
      );

      // Смена вида — сброс, а не перенос уже стоящего токена.
      await clearMotionRecords(tv.page);
      await tv.page.getByTestId('display-view-flat').click();
      await expect(tv.page.getByTestId('display-scene')).toHaveAttribute(
        'data-view',
        'flat',
      );
      await tv.page.waitForTimeout(300);
      await expectNoTokenMotion(tv.page, [MOTION_MOVER.id, MOTION_BUNDLE.id]);

      // Группа: два токена одним PATCH должны получить одинаковый тайминг.
      const flatTokens = await expectTokenMoves(
        page,
        tv.page,
        scratch.partyId,
        scratch.sceneId,
        {
          [MOTION_MOVER.id]: { dx: 2, dy: 0 },
          [MOTION_BUNDLE.id]: { dx: 2, dy: 0 },
        },
        'flat',
      );
      expect(flatTokens).toHaveLength(2);

      // Скрытый мастером/удалённый из payload токен исчезает без fade-out.
      await clearMotionRecords(tv.page);
      const hidden = await patchSceneTokens(
        page,
        scratch.partyId,
        scratch.sceneId,
        (tokens) =>
          tokens.map((token) =>
            token.id === MOTION_BUNDLE.id
              ? { ...token, visible: false }
              : token,
          ),
      );
      expect(
        hidden.find((token) => token.id === MOTION_BUNDLE.id)?.visible,
      ).toBe(false);
      await expect
        .poll(
          async () =>
            tv.page.locator(`[data-token-id="${MOTION_BUNDLE.id}"]`).count(),
          { timeout: 12_000 },
        )
        .toBe(0);
      await expect
        .poll(
          async () =>
            tv.page
              .locator(`[data-token-label-for="${MOTION_BUNDLE.id}"]`)
              .count(),
          { timeout: 12_000 },
        )
        .toBe(0);
      await expectNoTokenMotion(tv.page, [MOTION_BUNDLE.id]);

      // Скос: смена вида не анимирует, следующий сдвиг — анимирует.
      await clearMotionRecords(tv.page);
      await tv.page.getByTestId('display-view-skew').click();
      await expect(tv.page.getByTestId('display-scene')).toHaveAttribute(
        'data-view',
        'skew',
      );
      await tv.page.waitForTimeout(300);
      await expectNoTokenMotion(tv.page, [MOTION_MOVER.id]);

      await expectTokenMoves(
        page,
        tv.page,
        scratch.partyId,
        scratch.sceneId,
        { [MOTION_MOVER.id]: { dx: 2, dy: 0 } },
        'skew',
      );

      await expectNoHorizontalOverflow(tv.page);
      await expectNoRawI18nKeys(tv.page, 'движение токенов на ТВ (en)');
    } finally {
      await tv.context.close();
    }
  },
);

test(
  'ТВ 1920: prefers-reduced-motion не запускает переезд',
  { tag: ['@desktop'] },
  async ({ browser, page, context }) => {
    const scratch = await seedMotionScratch(page, context);
    const tv = await openMotionTv(browser, scratch.token, {
      viewport: { width: 1920, height: 1080 },
      reducedMotion: 'reduce',
      theme: 'dark',
    });

    try {
      await expect(tv.page.getByTestId('diorama-svg')).toBeVisible();
      await expectNoTokenMotion(tv.page, [MOTION_MOVER.id, MOTION_BUNDLE.id]);
      await clearMotionRecords(tv.page);
      const afterTokens = await patchSceneTokens(
        page,
        scratch.partyId,
        scratch.sceneId,
        (tokens) => moveTokens(tokens, { [MOTION_MOVER.id]: { dx: 2, dy: 0 } }),
      );
      const afterMover = tokenById(afterTokens, MOTION_MOVER.id);
      const expected = expectedTokenBaseCenter('diorama', afterMover);
      await expect
        .poll(
          async () => {
            const center = await readTokenBaseCenter(
              tv.page,
              MOTION_MOVER.id,
              'diorama',
            );
            return (
              center !== null &&
              Math.abs(center.x - expected.x) < 0.05 &&
              Math.abs(center.y - expected.y) < 0.05
            );
          },
          { timeout: 12_000, message: 'ТВ сразу показывает конечную точку' },
        )
        .toBe(true);
      await expectNoTokenMotion(tv.page, [MOTION_MOVER.id, MOTION_BUNDLE.id]);
    } finally {
      await tv.context.close();
    }
  },
);

test(
  'телефон 412: токен и подпись плавно доводятся',
  { tag: ['@mobile'] },
  async ({ page, context }) => {
    await runFlatDisplayMotionScenario(page, context);
    await expectNoHorizontalOverflow(page);
    await expectNoRawI18nKeys(page, 'движение токенов на телефоне (en)');
  },
);
