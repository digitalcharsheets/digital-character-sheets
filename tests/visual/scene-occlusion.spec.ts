import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  OCCLUSION_EXPECTED as EXP,
  OCCLUSION_PATCH,
  OCCLUSION_SCENE_NAME,
} from '../support/scene-occlusion';
import { blockingViolations } from './axe';
import { seedScratchParty } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  openApp,
  openDarkTv,
  screenshotPage,
} from './helpers';
import { sceneObjectOrder } from './scene-object-order';
import { expectTurnRingSeparated } from './token-rings-helpers';

/**
 * ─── LANDMARK: OCCLUSION VISUAL SCENARIO ──────────────────────────────────
 * Постоянная сцена «Twilight wharf» (16×12): стена-экран перед «Ash scout»,
 * перекрывающаяся стопка «Ash raider»/«Ash captain», скрытый наблюдатель,
 * HP и инициатива. Сценарий проходит путь владельца: временный стол → PATCH
 * фикстуры → активная сцена → display-ссылка → ТВ 1920×1080 (tactical,
 * cinematic, flat) → GM-RUN (hover, перебор стопки, переключатель режима).
 *
 * На ТВ нет hover/выделения, поэтому в tactical фокус — текущий ход
 * («Ash scout» за стеной): стена-экран не срезается, а получает ауру-маску
 * (`data-aura`, `mask`, `diorama-aura-mask`), focused-токен поднят наверх,
 * ghost остаётся только у стопки. В cinematic фокус не передаётся: стены
 * цельные, призраков, срезов и ауры нет; стена — преграда во всех видах:
 * в диораме токен за стеной рисуется до неё (порядок «перед/за стеной»),
 * а в flat стены идут отдельным слоем `wall-overlay` поверх обычных токенов.
 *
 * Селекторы — контракт рендера/UI: `data-occlusion-mode`,
 * `data-focused-token-ids`/`data-aura-focus-ids`, `data-aura`/`data-aura-for`/
 * `mask`, `diorama-aura-mask`/`diorama-aura-gradient`, `diorama-token-ghost`
 * с `data-ghost-reason`, `data-cutaway`, `data-focused`/`data-dimmed`/
 * `data-overlap`, `token-ghost`, `label-moved` и выноски.
 */

const OCCLUSION_KEY = 'dcs-diorama-occlusion';
const collidingLabelIds = new Set<string>(EXP.collidingLabelTokenIds);

/** Временный стол с фикстурой, PATCH и активной сценой. */
async function seedWharf(
  page: Page,
  context: Parameters<typeof seedScratchParty>[1],
) {
  const scratch = await seedScratchParty(page, context, {
    name: 'Wharf Night',
    chapters: ['Chapter One'],
    standalone: [
      {
        name: OCCLUSION_SCENE_NAME,
        chapter: 0,
        grid: { cols: 16, rows: 12 },
        background: 'stone-dark',
      },
    ],
  });
  const sceneId = scratch.sceneIds[OCCLUSION_SCENE_NAME];
  expect(sceneId, 'сцена фикстуры создана').toBeTruthy();
  const patch = await page.request.patch(
    `/api/parties/${scratch.partyId}/scenes/${sceneId}`,
    { headers: { 'If-Match': '*' }, data: OCCLUSION_PATCH },
  );
  expect(patch.status(), 'PATCH фикстуры перекрытий').toBe(200);
  const active = await page.request.put(
    `/api/parties/${scratch.partyId}/active-scene`,
    { data: { sceneId } },
  );
  expect(active.status(), 'активная сцена').toBe(200);
  return { partyId: scratch.partyId, sceneId };
}

async function domTokenIds(scope: Locator): Promise<string[]> {
  return scope
    .locator('[data-token-id]')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-token-id') ?? ''),
    );
}

async function movedTokenLabelIds(scope: Locator): Promise<string[]> {
  return scope
    .locator('[data-testid="token-label"][data-label-moved="true"]')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-token-label-for') ?? ''),
    );
}

/** Выноска ровно у каждой сдвинутой подписи; хотя бы одна — из стопки. */
async function expectDeclutter(scope: Locator, surface: string) {
  const moved = await scope.locator('[data-label-moved="true"]').count();
  const leaders = await scope
    .locator(
      '[data-testid="diorama-label-leader"], [data-testid="token-label-leader"], [data-testid="zone-label-leader"]',
    )
    .count();
  expect(moved, `${surface}: подписи разведены`).toBeGreaterThanOrEqual(1);
  expect(leaders, `${surface}: выноска на каждую сдвинутую подпись`).toBe(
    moved,
  );
}

test.describe('срез видимости и перекрытия', () => {
  test(
    'desktop: ТВ 1920×1080 — tactical, cinematic и flat',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId, sceneId } = await seedWharf(page, context);

      // Player-allowlist больше не содержит токенов вовсе (RC-9); ТВ-вид
      // (display payload) их по-прежнему получает — это проверяют скриншоты.
      const visible = await page.request.get(
        `/api/parties/${partyId}/scenes/visible/${sceneId}`,
      );
      expect(visible.status(), 'allowlist-сцена').toBe(200);
      const playerScene = (
        (await visible.json()) as {
          scene: { tokens: Array<{ id: string; vitals?: unknown }> };
        }
      ).scene;
      expect(playerScene.tokens).toEqual([]);

      const issued = await page.request.post(
        `/api/parties/${partyId}/display`,
        { data: {} },
      );
      expect(issued.status(), 'выпуск display-ссылки').toBe(200);
      const { token } = (await issued.json()) as { token: string };

      // ── ТВ 1920×1080, тёмная тема, английский ──────────────────────────
      await openDarkTv(page, context, token);
      const screen = page.getByTestId('display-screen');
      await expect(screen).toBeVisible();
      await expect(screen).toContainText(EXP.sceneName);
      await expect(screen).toHaveAttribute('data-map-view', 'diorama');
      await expect(screen).toHaveAttribute('data-occlusion-mode', 'tactical');
      const diorama = page.getByTestId('diorama-svg');
      await expect(diorama).toBeVisible();
      await expect(diorama).toHaveAttribute('data-occlusion-mode', 'tactical');
      // На ТВ нет hover/выбора: в tactical фокус — текущий ход «Ash scout».
      // Он поднят наверх, а стена перед ним получает ауру-маску.
      await expect(diorama).toHaveAttribute(
        'data-focused-token-ids',
        EXP.turnTokenId,
      );
      await expect(diorama).toHaveAttribute(
        'data-aura-focus-ids',
        EXP.auraFocusTokenIds.join(','),
      );

      // Скрытый токен отсутствует и в DOM, и в подписях, и в тексте экрана.
      await expect(
        diorama.locator(`[data-token-id="${EXP.hiddenTokenId}"]`),
      ).toHaveCount(0);
      expect(await diorama.innerHTML()).not.toContain(EXP.hiddenTokenLabel);
      await expect(screen).not.toContainText(EXP.hiddenTokenLabel);

      // Все видимые токены на месте; у перекрытых — призраки с причиной.
      await expect(page.getByTestId('diorama-token')).toHaveCount(
        EXP.visibleTokenIds.length,
      );
      for (const id of EXP.visibleTokenIds) {
        await expect(
          diorama.locator(
            `[data-testid="diorama-token"][data-token-id="${id}"]`,
          ),
          `токен ${id}`,
        ).toHaveCount(1);
      }
      await expect(page.getByTestId('diorama-token-ghost')).toHaveCount(
        EXP.dioramaGhosts.length,
      );
      for (const ghost of EXP.dioramaGhosts) {
        const element = diorama.locator(
          `[data-testid="diorama-token-ghost"][data-ghost-token-id="${ghost.tokenId}"]`,
        );
        await expect(element, `призрак ${ghost.tokenId}`).toHaveCount(1);
        await expect(element).toHaveAttribute(
          'data-ghost-reason',
          ghost.reason,
        );
        await expect(
          diorama.locator(
            `[data-testid="diorama-token"][data-token-id="${ghost.tokenId}"]`,
          ),
          `оригинал ${ghost.tokenId} помечен data-occluded`,
        ).toHaveAttribute('data-occluded', ghost.reason);
      }
      await expect(
        diorama.locator('[data-testid="diorama-token-ghost"][data-token-id]'),
        'призрак не дублирует data-token-id',
      ).toHaveCount(0);

      // Focused «Ash scout» (ход): один раз, в слое focused, с кольцом хода и
      // без призрака; в objects его нет.
      const focusedToken = diorama.locator(
        `[data-testid="diorama-token"][data-token-id="${EXP.turnTokenId}"]`,
      );
      await expect(focusedToken).toHaveCount(1);
      await expect(focusedToken).toHaveAttribute('data-focused', 'true');
      await expect(focusedToken).toHaveAttribute('data-token-active', 'true');
      await expect(
        diorama.locator(
          `[data-layer="focused"] [data-token-id="${EXP.turnTokenId}"]`,
        ),
        'focused-токен поднят в слой focused',
      ).toHaveCount(1);
      await expect(
        diorama.locator(
          `[data-layer="objects"] [data-token-id="${EXP.turnTokenId}"]`,
        ),
        'focused-токен не дублируется в objects',
      ).toHaveCount(0);
      await expect(
        diorama.locator(
          `[data-testid="diorama-token-ghost"][data-ghost-token-id="${EXP.turnTokenId}"]`,
        ),
        'focused-токен не получает призрака',
      ).toHaveCount(0);

      // Стена-экран перед focused не срезается: аура + mask, исходная
      // opacity (0.95), без data-cutaway. Авто-cutaway стен на ТВ нет.
      expect(await diorama.locator('[data-cutaway="true"]').count()).toBe(
        EXP.cutawayWallIds.length,
      );
      const auraWall = diorama.locator(
        `[data-testid="diorama-wall"][data-wall-id="${EXP.auraWallId}:s0"]`,
      );
      await expect(auraWall, 'стена-экран перед focused').toHaveCount(1);
      await expect(auraWall).toHaveAttribute('data-aura', 'true');
      await expect(auraWall).toHaveAttribute('data-aura-for', EXP.turnTokenId);
      expect(await auraWall.getAttribute('data-cutaway')).toBeNull();
      expect(await auraWall.getAttribute('data-cutaway-kind')).toBeNull();
      expect(
        Number(await auraWall.getAttribute('opacity')),
        'аура-стена не срезана до 0.3',
      ).toBeCloseTo(0.95, 2);
      const auraMask = diorama.getByTestId('diorama-aura-mask');
      await expect(auraMask, 'маска ауры одна на сцену').toHaveCount(1);
      const auraMaskId = await auraMask.getAttribute('id');
      expect(auraMaskId, 'id маски детерминирован').toMatch(
        /^diorama-aura-sc_/,
      );
      await expect(auraWall).toHaveAttribute('mask', `url(#${auraMaskId})`);
      await expect(diorama.getByTestId('diorama-aura-gradient')).toHaveCount(
        EXP.auraFocusTokenIds.length,
      );
      await expect(
        auraMask.locator('circle[data-aura-token]'),
        'по кругу-градиенту на каждый focused-токен',
      ).toHaveCount(EXP.auraFocusTokenIds.length);
      // mask только на стенах: токены, призраки и подписи не маскируются.
      expect(
        await diorama
          .locator('[data-aura="true"]:not([data-testid="diorama-wall"])')
          .count(),
      ).toBe(0);
      expect(
        await diorama.locator('[data-testid="diorama-wall"]').count(),
      ).toBeGreaterThan(0);

      // Подписи: все видимые, в верхнем слое, стопка разведена с выносками.
      const dioramaLabels = page.getByTestId('diorama-token-label');
      await expect(dioramaLabels).toHaveCount(EXP.visibleTokenIds.length);
      for (const label of EXP.visibleTokenLabels) {
        await expect(
          dioramaLabels.filter({ hasText: label }),
          `подпись «${label}»`,
        ).toHaveCount(1);
      }
      await expect(
        diorama.locator('[data-token-id] [data-testid="diorama-token-label"]'),
        'подписи вынесены из групп токенов',
      ).toHaveCount(0);
      await expectDeclutter(diorama, 'диорама tactical');
      const movedPair = await diorama
        .locator('[data-testid="diorama-token-label"][data-label-moved="true"]')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-token-label-for') ?? ''),
        );
      expect(
        movedPair.some((id) => collidingLabelIds.has(id)),
        'сдвинута подпись из перекрывающейся пары',
      ).toBe(true);
      const dioramaText = await diorama.textContent();
      for (const text of EXP.zoneTexts) {
        expect(dioramaText, `подпись зоны «${text}»`).toContain(text);
      }

      // HP/ход: кольца у всех showHp-токенов, кроме Ember hound; ход у
      // focused «Ash scout» за стеной (кольцо остаётся на токене).
      await expect(page.getByTestId('diorama-token-hp-ring')).toHaveCount(
        EXP.hpRingTokenIds.length,
      );
      await expect(page.getByTestId('diorama-token-hp-arc')).toHaveCount(
        EXP.hpRingTokenIds.length,
      );
      await expect(
        diorama.locator(
          `[data-token-id="${EXP.noHpTokenId}"] [data-testid="diorama-token-hp-ring"]`,
        ),
        'showHp:false без кольца',
      ).toHaveCount(0);
      await expect(page.getByTestId('diorama-token-turn-ring')).toHaveCount(1);
      // UI-15: у активного «Ash scout» HP 7/12 (mid) — ход внутри базы, HP
      // снаружи; полосы не пересекаются, зазор и разные цвета (жёлтый/янтарь).
      await expectTurnRingSeparated(page, {
        view: 'diorama',
        tokenId: EXP.turnTokenId,
        tone: 'mid',
      });
      const turnToken = diorama.locator(
        `[data-testid="diorama-token"][data-token-id="${EXP.turnTokenId}"]`,
      );
      await expect(turnToken).toHaveAttribute('data-token-active', 'true');
      await expect(
        turnToken.locator('[data-testid="diorama-token-turn-ring"]'),
      ).toHaveCount(1);

      // Карточки «На сцене» и инициатива: скрытый отфильтрован, HP по showHp.
      await expect(page.getByTestId('display-stage-card')).toHaveCount(
        EXP.stageCardLabels.length,
      );
      for (const label of EXP.stageCardLabels) {
        await expect(
          page.getByTestId('display-stage-card').filter({ hasText: label }),
          `карточка «${label}»`,
        ).toHaveCount(1);
      }
      await expect(
        page
          .getByTestId('display-stage-card')
          .filter({ hasText: EXP.noHpTokenLabel }),
        'showHp:false не показывает 5/10',
      ).not.toContainText('5/10');
      await expect(
        page
          .getByTestId('display-stage-card')
          .filter({ hasText: EXP.turnTokenLabel }),
        'карточка текущего хода подсвечена',
      ).toHaveAttribute('data-active', 'true');
      const initiative = page.getByTestId('display-initiative');
      await expect(initiative).toContainText(`Round ${EXP.round}`);
      await expect(initiative.locator('li')).toHaveCount(
        EXP.visibleInitiativeTokenIds.length,
      );
      await expect(initiative).not.toContainText(EXP.hiddenTokenLabel);
      await expect(screen).toContainText(`Turn: ${EXP.turnTokenLabel}`);

      await expectNoRawI18nKeys(page, 'ТВ tactical (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ tactical: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-occlusion-tv-tactical-dark-en.png');

      // ── Переключатель: cinematic — без призраков, срезов и притухания ──
      const toggle = page.getByTestId('display-occlusion-toggle');
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await toggle.click();
      await expect(screen).toHaveAttribute('data-occlusion-mode', 'cinematic');
      await expect(diorama).toHaveAttribute('data-occlusion-mode', 'cinematic');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      expect(
        await page.evaluate((key) => localStorage.getItem(key), OCCLUSION_KEY),
      ).toBe('cinematic');
      await expect(page.getByTestId('diorama-token-ghost')).toHaveCount(0);
      await expect(
        diorama.locator('[data-testid="diorama-token"][data-occluded]'),
      ).toHaveCount(0);
      await expect(diorama.locator('[data-cutaway="true"]')).toHaveCount(0);
      // В cinematic ТВ не передаёт фокус: ауры, маски и focused-слоя нет.
      await expect(diorama.locator('[data-aura="true"]')).toHaveCount(0);
      await expect(diorama.getByTestId('diorama-aura-mask')).toHaveCount(0);
      await expect(diorama.getByTestId('diorama-aura-gradient')).toHaveCount(0);
      expect(await diorama.getAttribute('data-focused-token-ids')).toBeNull();
      expect(await diorama.getAttribute('data-aura-focus-ids')).toBeNull();
      await expect(
        diorama.locator(
          '[data-testid="diorama-token"][data-focused], [data-testid="diorama-token"][data-dimmed]',
        ),
      ).toHaveCount(0);
      await expect(page.getByTestId('diorama-token')).toHaveCount(
        EXP.visibleTokenIds.length,
      );
      // «Ash scout» остаётся в objects под цельной стеной-экраном (частично
      // скрыт): без ауры, mask и cutaway, с обычным кольцом хода.
      await expect(
        diorama.locator(`[data-layer="focused"] [data-token-id]`),
        'в cinematic focused-слоя нет',
      ).toHaveCount(0);
      await expect(
        diorama.locator(
          `[data-layer="objects"] [data-token-id="${EXP.turnTokenId}"]`,
        ),
        'ход в cinematic остаётся в objects',
      ).toHaveCount(1);
      await expect(
        diorama.locator(
          `[data-testid="diorama-token"][data-token-id="${EXP.turnTokenId}"] [data-testid="diorama-token-turn-ring"]`,
        ),
        'кольцо хода не теряется',
      ).toHaveCount(1);
      await expect(page.getByTestId('diorama-wall').first()).toBeAttached();
      const cinematicWall = diorama.locator(
        `[data-testid="diorama-wall"][data-wall-id="${EXP.auraWallId}:s0"]`,
      );
      await expect(cinematicWall).toHaveCount(1);
      expect(await cinematicWall.getAttribute('data-aura')).toBeNull();
      expect(await cinematicWall.getAttribute('mask')).toBeNull();
      expect(await cinematicWall.getAttribute('data-cutaway')).toBeNull();
      expect(
        Number(await cinematicWall.getAttribute('opacity')),
        'стена в cinematic цельная',
      ).toBeCloseTo(0.95, 2);
      // Порядок «перед/за стеной»: «Ash scout» за экраном рисуется ДО стены,
      // иначе его карточка прорезала бы стену (длинный сегмент стены по
      // центру глубже токена у дальнего конца).
      const objectOrder = await sceneObjectOrder(diorama);
      const scoutIndex = objectOrder.indexOf(EXP.turnTokenId);
      const screenIndex = objectOrder.indexOf(`wall:${EXP.auraWallId}:s0`);
      expect(scoutIndex, 'Ash scout в objects').toBeGreaterThanOrEqual(0);
      expect(screenIndex, 'стена-экран в objects').toBeGreaterThanOrEqual(0);
      expect(
        scoutIndex,
        'токен за стеной рисуется до стены в cinematic',
      ).toBeLessThan(screenIndex);
      await expect(dioramaLabels).toHaveCount(EXP.visibleTokenIds.length);
      await expect(page.getByTestId('diorama-token-hp-ring')).toHaveCount(
        EXP.hpRingTokenIds.length,
      );
      await expectDeclutter(diorama, 'диорама cinematic');
      await expect(screen).not.toContainText(EXP.hiddenTokenLabel);
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'scene-occlusion-tv-cinematic-dark-en.png');

      // Возврат в tactical: призраки, ход-фокус и аура снова на месте.
      await toggle.click();
      await expect(screen).toHaveAttribute('data-occlusion-mode', 'tactical');
      await expect(diorama).toHaveAttribute('data-occlusion-mode', 'tactical');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      expect(
        await page.evaluate((key) => localStorage.getItem(key), OCCLUSION_KEY),
      ).toBe('tactical');
      await expect(diorama).toHaveAttribute(
        'data-focused-token-ids',
        EXP.turnTokenId,
      );
      await expect(
        diorama.locator(
          `[data-testid="diorama-wall"][data-wall-id="${EXP.auraWallId}:s0"]`,
        ),
      ).toHaveAttribute('data-aura', 'true');
      await expect(diorama.getByTestId('diorama-aura-mask')).toHaveCount(1);
      await expect(page.getByTestId('diorama-token-ghost')).toHaveCount(
        EXP.dioramaGhosts.length,
      );

      // ── Flat: порядок по глубине, призрак заднего токена, подписи сверху ─
      await page.getByTestId('display-view-flat').click();
      const flat = page.getByTestId('display-scene');
      await expect(flat).toBeVisible();
      await expect(flat).toHaveAttribute('data-view', 'flat');
      await expect(flat).toHaveAttribute('data-occlusion-mode', 'tactical');
      // Flat на ТВ не получает фокус хода: подсветка хода — только кольцом.
      expect(
        await flat.getAttribute('data-focused-token-ids'),
        'flat не получает фокус хода',
      ).toBeNull();
      await expect(screen).toHaveAttribute('data-map-view', 'flat');
      await expect(page.getByTestId('diorama-svg')).toHaveCount(0);
      await expect(
        flat.locator(`[data-token-id="${EXP.hiddenTokenId}"]`),
        'скрытый наблюдатель не попал в flat',
      ).toHaveCount(0);
      await expect(flat.locator('[data-token-id]')).toHaveCount(
        EXP.visibleTokenIds.length,
      );
      expect(await domTokenIds(flat), 'порядок flat по глубине').toEqual(
        EXP.flatTokenOrder,
      );
      await expect(page.getByTestId('token-ghost')).toHaveCount(1);
      await expect(
        flat.locator(
          `[data-testid="token-ghost"][data-ghost-token-id="${EXP.flatGhostTokenIds[0]}"]`,
        ),
        'призрак перекрытого заднего токена',
      ).toHaveAttribute('data-ghost-reason', 'token');
      await expect(
        flat.locator('[data-testid="token-ghost"][data-token-id]'),
      ).toHaveCount(0);
      await expect(
        flat.locator(`[data-token-id="${EXP.overlapBackTokenId}"]`),
      ).toHaveAttribute('data-overlap', 'token');
      expect(
        await flat
          .locator(`[data-token-id="${EXP.behindWallTokenId}"]`)
          .getAttribute('data-overlap'),
        'flat не знает «за стеной»',
      ).toBeNull();
      await expect(
        flat.locator('[data-testid="token-hidden-marker"]'),
        'на ТВ нет маркера скрытого токена',
      ).toHaveCount(0);
      await expect(flat.locator('[data-testid="token-hp-ring"]')).toHaveCount(
        EXP.hpRingTokenIds.length,
      );
      await expect(flat.locator('[data-testid="token-hp-arc"]')).toHaveCount(
        EXP.hpRingTokenIds.length,
      );
      await expect(
        flat.locator(
          `[data-token-id="${EXP.noHpTokenId}"] [data-testid="token-hp-ring"]`,
        ),
      ).toHaveCount(0);
      await expect(flat.locator('[data-testid="token-turn-ring"]')).toHaveCount(
        1,
      );
      await expect(
        flat.locator(
          `[data-token-id="${EXP.turnTokenId}"] [data-testid="token-turn-ring"]`,
        ),
      ).toHaveCount(1);
      await expectTurnRingSeparated(page, {
        view: 'flat',
        tokenId: EXP.turnTokenId,
        tone: 'mid',
      });

      // Подписи — в верхнем слое; сдвинутые подписи стопки получили выноски.
      await expect(flat.getByTestId('token-label')).toHaveCount(
        EXP.visibleTokenIds.length,
      );
      await expect(
        flat.locator('[data-token-id] [data-testid="token-label"]'),
        'подписи перенесены в верхний слой',
      ).toHaveCount(0);
      const flatMovedTokens = await flat
        .locator('[data-testid="token-label"][data-label-moved="true"]')
        .count();
      const flatTokenLeaders = await flat
        .locator('[data-testid="token-label-leader"]')
        .count();
      const flatMovedZones = await flat
        .locator('[data-label-kind][data-label-moved="true"]')
        .count();
      const flatZoneLeaders = await flat
        .locator('[data-testid="zone-label-leader"]')
        .count();
      expect(
        flatMovedTokens,
        'подписи стопки разведены',
      ).toBeGreaterThanOrEqual(1);
      expect(
        flatTokenLeaders,
        'выноска на каждую сдвинутую подпись токена',
      ).toBe(flatMovedTokens);
      expect(flatZoneLeaders, 'выноска на каждую сдвинутую зону').toBe(
        flatMovedZones,
      );
      expect(
        (await movedTokenLabelIds(flat)).some((id) =>
          collidingLabelIds.has(id),
        ),
        'сдвинута подпись из стопки',
      ).toBe(true);
      const flatText = await flat.textContent();
      for (const text of EXP.zoneTexts) {
        expect(flatText, `flat: подпись зоны «${text}»`).toContain(text);
      }
      await expect(screen).not.toContainText(EXP.hiddenTokenLabel);
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'scene-occlusion-tv-flat-dark-en.png');

      // Flat cinematic: без призраков и data-overlap; стена — преграда:
      // отдельный слой wall-overlay рисуется после обычных токенов и до
      // focused/подписей. В tactical слоя нет, порядок прежний.
      await toggle.click();
      await expect(flat).toHaveAttribute('data-occlusion-mode', 'cinematic');
      await expect(page.getByTestId('token-ghost')).toHaveCount(0);
      await expect(flat.locator('[data-overlap]')).toHaveCount(0);
      await expect(flat.locator('[data-token-id]')).toHaveCount(
        EXP.visibleTokenIds.length,
      );
      await expect(flat.getByTestId('token-label')).toHaveCount(
        EXP.visibleTokenIds.length,
      );
      const flatOverlay = flat.locator('[data-layer="wall-overlay"]');
      await expect(flatOverlay).toHaveCount(1);
      await expect(
        flatOverlay.locator(`[data-primitive-id="${EXP.auraWallId}"]`),
        'стена-экран в слое поверх токенов',
      ).toHaveCount(1);
      const flatLayers = await flat
        .locator('[data-layer]')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-layer') ?? ''),
        );
      expect(
        flatLayers.indexOf('tokens'),
        'слой токенов',
      ).toBeGreaterThanOrEqual(0);
      expect(
        flatLayers.indexOf('wall-overlay'),
        'стена поверх токенов',
      ).toBeGreaterThan(flatLayers.indexOf('tokens'));
      expect(
        flatLayers.indexOf('wall-overlay'),
        'подписи выше стены',
      ).toBeLessThan(flatLayers.indexOf('labels'));
      await expectNoHorizontalOverflow(page);
      await screenshotPage(
        page,
        'scene-occlusion-tv-flat-cinematic-dark-en.png',
      );
      await toggle.click();
      await expect(flat).toHaveAttribute('data-occlusion-mode', 'tactical');
      await expect(flat.locator('[data-layer="wall-overlay"]')).toHaveCount(0);
      await expect(page.getByTestId('token-ghost')).toHaveCount(1);
    },
  );

  test(
    'desktop: GM-RUN — hover, перебор стопки и переключатель режима',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await seedWharf(page, context);
      await openApp(page, `/tables/${partyId}/run`);
      const run = page.getByTestId('gm-run');
      await expect(run).toBeVisible();
      await expect(run).toHaveAttribute('data-occlusion-mode', 'tactical');
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        EXP.sceneName,
      );
      const canvas = page.getByTestId('scene-canvas');
      await expect(canvas).toBeVisible();
      const svg = canvas.getByTestId('display-scene');
      await expect(svg).toBeVisible();
      await expect(svg).toHaveAttribute('data-occlusion-mode', 'tactical');

      // Все семь токенов записи, включая скрытого наблюдателя с маркером.
      await expect(canvas.locator('[data-token-id]')).toHaveCount(
        EXP.gmTokenIds.length,
      );
      expect(await domTokenIds(canvas), 'порядок GM-RUN по глубине').toEqual(
        EXP.gmFlatTokenOrder,
      );
      const hiddenToken = canvas.locator(
        `[data-token-id="${EXP.hiddenTokenId}"]`,
      );
      await expect(hiddenToken, 'скрытый токен виден мастеру').toHaveCount(1);
      await expect(
        hiddenToken.locator('[data-testid="token-hidden-marker"]'),
        'маркер скрытого токена',
      ).toHaveCount(1);
      await expect(
        canvas.locator('[data-testid="token-hidden-marker"]'),
      ).toHaveCount(1);
      await expect(
        page.getByTestId('gm-run-token-row').filter({
          hasText: EXP.hiddenTokenLabel,
        }),
      ).toContainText('Hidden');
      await expect(page.getByTestId('gm-run-token-row')).toHaveCount(
        EXP.gmTokenIds.length,
      );
      await expect(canvas.locator('[data-testid="token-hp-ring"]')).toHaveCount(
        EXP.gmHpRingTokenIds.length,
      );
      await expect(
        canvas.locator(
          `[data-token-id="${EXP.noHpTokenId}"] [data-testid="token-hp-ring"]`,
        ),
      ).toHaveCount(0);
      await expect(
        canvas.locator('[data-testid="token-turn-ring"]'),
      ).toHaveCount(1);

      // Tactical по умолчанию: призрак заднего токена стопки.
      await expect(page.getByTestId('token-ghost')).toHaveCount(1);
      await expect(
        canvas.locator(
          `[data-testid="token-ghost"][data-ghost-token-id="${EXP.overlapBackTokenId}"]`,
        ),
      ).toHaveAttribute('data-ghost-reason', 'token');
      await expect(
        canvas.locator(`[data-token-id="${EXP.overlapBackTokenId}"]`),
      ).toHaveAttribute('data-overlap', 'token');
      await expect(canvas.getByTestId('token-label')).toHaveCount(
        EXP.gmTokenIds.length,
      );

      await expectNoRawI18nKeys(page, 'GM-RUN (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'GM-RUN: axe serious/critical',
      ).toEqual([]);

      // Переключатель GM-RUN: cinematic без призраков, скрытый на месте.
      const toggle = page.getByTestId('gm-run-occlusion-toggle');
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await toggle.click();
      await expect(run).toHaveAttribute('data-occlusion-mode', 'cinematic');
      await expect(svg).toHaveAttribute('data-occlusion-mode', 'cinematic');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      expect(
        await page.evaluate((key) => localStorage.getItem(key), OCCLUSION_KEY),
      ).toBe('cinematic');
      await expect(page.getByTestId('token-ghost')).toHaveCount(0);
      await expect(canvas.locator('[data-overlap]')).toHaveCount(0);
      await expect(hiddenToken).toHaveCount(1);
      await toggle.click();
      await expect(run).toHaveAttribute('data-occlusion-mode', 'tactical');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      expect(
        await page.evaluate((key) => localStorage.getItem(key), OCCLUSION_KEY),
      ).toBe('tactical');
      await expect(page.getByTestId('token-ghost')).toHaveCount(1);

      // Hover: задний токен поднимается, перекрывающий передний тускнеет.
      const back = canvas.locator(
        `[data-token-id="${EXP.overlapBackTokenId}"]`,
      );
      const front = canvas.locator(
        `[data-token-id="${EXP.overlapFrontTokenId}"]`,
      );
      const box = await canvas
        .locator(
          `[data-token-id="${EXP.overlapBackTokenId}"] [data-testid="token-base"]`,
        )
        .boundingBox();
      expect(box, 'кружок заднего токена').not.toBeNull();
      const cellPx = box!.width / 0.8;
      const centerX = box!.x + box!.width / 2;
      const centerY = box!.y + box!.height / 2;
      // Левая видимая часть заднего токена: вне переднего и вне его клетки.
      await page.mouse.move(centerX - 0.3 * cellPx, centerY);
      await expect(back, 'hover поднимает задний токен').toHaveAttribute(
        'data-focused',
        'true',
      );
      await expect(front, 'передний токен притушен').toHaveAttribute(
        'data-dimmed',
        'true',
      );
      await expect(svg).toHaveAttribute(
        'data-focused-token-ids',
        EXP.overlapBackTokenId,
      );
      await expect(page.getByTestId('token-ghost')).toHaveCount(0);
      await expect(canvas.locator('[data-token-id][data-overlap]')).toHaveCount(
        0,
      );

      // Клик по общей области стопки выбирает передний, повторный — задний.
      const stackX = centerX + 0.25 * cellPx;
      await page.mouse.move(stackX, centerY);
      await page.mouse.click(stackX, centerY);
      const editor = page.getByTestId('gm-run-token-editor');
      await expect(
        editor,
        'первый клик выбирает передний токен стопки',
      ).toContainText(EXP.overlapFrontTokenLabel);
      await expect(front).toHaveAttribute('data-focused', 'true');
      await expect(back).toHaveAttribute('data-overlap', 'token');
      await expect(page.getByTestId('token-ghost')).toHaveCount(1);

      await page.mouse.click(stackX, centerY);
      await expect(editor, 'повторный клик перебирает стопку').toContainText(
        EXP.overlapBackTokenLabel,
      );
      await expect(back).toHaveAttribute('data-focused', 'true');
      await expect(canvas.getByTestId('token-selection')).toHaveCount(1);

      // Возвращаем курсор на видимый край заднего: выбран он, передний притушен.
      await page.mouse.move(centerX - 0.3 * cellPx, centerY);
      await expect(back).toHaveAttribute('data-focused', 'true');
      await expect(front).toHaveAttribute('data-dimmed', 'true');
      await expect(svg).toHaveAttribute(
        'data-focused-token-ids',
        EXP.overlapBackTokenId,
      );
      await expect(page.getByTestId('token-ghost')).toHaveCount(0);
      await screenshotPage(page, 'scene-occlusion-gm-run-desktop-en.png', {
        maskAvatar: false,
      });

      // Alt+клик по стопке — всегда следующий: задний → передний → задний.
      await page.mouse.move(stackX, centerY);
      await page.keyboard.down('Alt');
      await page.mouse.click(stackX, centerY);
      await page.keyboard.up('Alt');
      await expect(
        editor,
        'Alt+клик выбирает следующий токен стопки',
      ).toContainText(EXP.overlapFrontTokenLabel);
      await expect(front).toHaveAttribute('data-focused', 'true');
      await page.keyboard.down('Alt');
      await page.mouse.click(stackX, centerY);
      await page.keyboard.up('Alt');
      await expect(
        editor,
        'Alt+клик по кругу возвращает задний токен',
      ).toContainText(EXP.overlapBackTokenLabel);
    },
  );
});
