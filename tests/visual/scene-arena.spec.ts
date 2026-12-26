import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  ARENA_EXPECTED,
  ARENA_PATCH,
  ARENA_SCENE_NAME,
} from '../support/scene-arena';
import { blockingViolations } from './axe';
import { openScratchScenesTab, seedScratchParty } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';
import { expectDisplayLive } from './layout-helpers';

/**
 * ─── LANDMARK: SUNKEN ARENA VISUAL SCENARIO ───────────────────────────────
 * Постоянная сложная сцена: 24×24, все роли и типы примитивов, дырка в воде,
 * токены 1/2/3 клеток, скрытый враг, showHp:false, ручные HP и инициатива.
 * Сценарий проходит путь владельца: временный стол → PATCH фикстуры →
 * активная сцена → публичная display-ссылка → ТВ 1920×1080 в тёмной теме
 * (диорама, flat, skew) → возврат в стол мастера (галерея и редактор).
 *
 * Проверки легенды (все шесть ролей), маркера скрытого токена и HP из
 * `manualVitals` в GM-превью/редакторе жёсткие: после интеграции renderer- и
 * editor-правок это контракт, а не ожидание.
 */

/**
 * Скрытый токен обязан быть в DOM мастера (редактор/GM-превью) и получить
 * маркер; на ТВ его нет вовсе. Маркер появился в renderer-правке, поэтому до
 * неё проверка только фиксирует, что токен на месте.
 */
async function expectHiddenMarker(scope: Locator, surface: string) {
  const hiddenToken = scope.locator(
    `[data-token-id="${ARENA_EXPECTED.hiddenTokenId}"]`,
  );
  await expect(hiddenToken, `${surface}: скрытый токен в DOM`).toHaveCount(1);
  const markers = scope.locator('[data-testid="token-hidden-marker"]');
  await expect(
    markers,
    `${surface}: маркер ровно у скрытого токена`,
  ).toHaveCount(1);
  await expect(
    hiddenToken.locator('[data-testid="token-hidden-marker"]'),
    `${surface}: маркер внутри скрытого токена`,
  ).toHaveCount(1);
}

/**
 * HP из manualVitals в GM-превью и редакторе считается адаптером
 * `toRenderModelFromRecord`; до интеграции колец нет. При появлении колец
 * требуем их у всех showHp-токенов, дугу (доли 0…1) и отсутствие у Ogre B.
 */
async function expectGmHpRings(scope: Locator, surface: string) {
  const rings = scope.locator('[data-testid="token-hp-ring"]');
  await expect(rings, `${surface}: HP-кольца всех showHp-токенов`).toHaveCount(
    ARENA_EXPECTED.editorHpRingTokenIds.length,
  );
  for (const id of ARENA_EXPECTED.editorHpRingTokenIds) {
    await expect(
      scope.locator(`[data-token-id="${id}"] [data-testid="token-hp-ring"]`),
      `${surface}: кольцо у ${id}`,
    ).toHaveCount(1);
  }
  await expect(
    scope.locator(
      `[data-token-id="${ARENA_EXPECTED.noHpTokenId}"] [data-testid="token-hp-ring"]`,
    ),
    `${surface}: showHp:false без кольца`,
  ).toHaveCount(0);
  // Все доли фикстуры между 0 и 1 — рисуется дуга, а не пустой трек.
  await expect(
    scope.locator('[data-testid="token-hp-arc"]'),
    `${surface}: дуги HP`,
  ).toHaveCount(ARENA_EXPECTED.editorHpRingTokenIds.length);
}

/**
 * Легенда ТВ: базовые роли были и до renderer-правки; door/decor появляются
 * вместе с ней. Если подпись двери уже есть, декор обязан быть рядом.
 */
async function expectTvLegend(page: Page) {
  const legend = page.locator('ul').filter({ hasText: 'floor' }).first();
  await expect(legend, 'легенда ТВ').toBeVisible();
  for (const label of ['floor', 'stone', 'water', 'hazard']) {
    await expect(legend, `легенда: ${label}`).toContainText(label);
  }
  await expect(legend, 'легенда: дверь').toContainText('door');
  await expect(legend, 'легенда: декор').toContainText('decor');
}

test.describe('сложная арена «Sunken arena»', () => {
  test(
    'desktop: ТВ-диорама/flat/skew, галерея и редактор',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      // ── Временный стол и сцена 24×24 ────────────────────────────────────
      const scratch = await seedScratchParty(page, context, {
        name: 'Arena Night',
        chapters: ['Chapter One'],
        standalone: [
          {
            name: ARENA_SCENE_NAME,
            chapter: 0,
            grid: { cols: 24, rows: 24 },
            background: 'stone-dark',
          },
        ],
      });
      const { partyId } = scratch;
      const sceneId = scratch.sceneIds[ARENA_SCENE_NAME];
      expect(sceneId, 'сцена арены создана').toBeTruthy();

      const patch = await page.request.patch(
        `/api/parties/${partyId}/scenes/${sceneId}`,
        { headers: { 'If-Match': '*' }, data: ARENA_PATCH },
      );
      expect(patch.status(), 'PATCH фикстуры арены').toBe(200);

      const active = await page.request.put(
        `/api/parties/${partyId}/active-scene`,
        { data: { sceneId } },
      );
      expect(active.status(), 'активная сцена').toBe(200);
      expect(
        ((await active.json()) as { activeSceneId: string }).activeSceneId,
      ).toBe(sceneId);

      // Player-allowlist больше не содержит токенов вовсе (RC-9): ни скрытого
      // врага, ни виталий, ни видимых токенов. ТВ-вид (display payload) их
      // по-прежнему получает — это проверяют скриншоты ниже.
      const visible = await page.request.get(
        `/api/parties/${partyId}/scenes/visible/${sceneId}`,
      );
      expect(visible.status(), 'allowlist-сцена для игрока').toBe(200);
      const playerScene = (
        (await visible.json()) as {
          scene: {
            tokens: Array<{ id: string; vitals?: unknown }>;
          };
        }
      ).scene;
      expect(playerScene.tokens).toEqual([]);

      const issued = await page.request.post(
        `/api/parties/${partyId}/display`,
        { data: {} },
      );
      expect(issued.status(), 'выпуск display-ссылки').toBe(200);
      const { token } = (await issued.json()) as { token: string };
      expect(token, 'токен display-ссылки').toBeTruthy();

      // ── ТВ 1920×1080, тёмная тема, английский ──────────────────────────
      await page.setViewportSize({ width: 1920, height: 1080 });
      await prepare(context, {
        authenticated: false,
        language: 'en',
        theme: 'dark',
      });
      await openApp(page, `/display/${token}`);
      await expectDisplayLive(page);
      const screen = page.getByTestId('display-screen');
      await expect(screen).toBeVisible();
      await expect(screen).toContainText('Arena Night');
      await expect(screen).toContainText(ARENA_EXPECTED.sceneName);
      await expect(page.locator('html')).toHaveClass(/dark/);
      await expect(screen).toHaveAttribute('data-map-view', 'diorama');
      await expect(page.getByTestId('display-view-diorama')).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Диорама: все видимые токены, скрытого нет ни в DOM, ни в подписях.
      const diorama = page.getByTestId('diorama-svg');
      await expect(diorama).toBeVisible();
      await expect(page.getByTestId('diorama-token')).toHaveCount(
        ARENA_EXPECTED.visibleTokenIds.length,
      );
      const dioramaMarkup = await diorama.innerHTML();
      expect(dioramaMarkup, 'скрытый враг не попал в диораму').not.toContain(
        ARENA_EXPECTED.hiddenTokenLabel,
      );
      await expect(page.getByTestId('diorama-token-hp-ring')).toHaveCount(
        ARENA_EXPECTED.hpRingTokenIds.length,
      );
      await expect(page.getByTestId('diorama-token-hp-arc')).toHaveCount(
        ARENA_EXPECTED.hpRingTokenIds.length,
      );
      await expect(
        diorama.locator(
          `[data-testid="diorama-token"][data-token-id="${ARENA_EXPECTED.noHpTokenId}"] [data-testid="diorama-token-hp-ring"]`,
        ),
        'Ogre Brute B с showHp:false без кольца',
      ).toHaveCount(0);
      await expect(page.getByTestId('diorama-token-turn-ring')).toHaveCount(1);
      const turnToken = diorama.locator(
        `[data-testid="diorama-token"][data-token-id="${ARENA_EXPECTED.turnTokenId}"]`,
      );
      await expect(turnToken).toHaveAttribute('data-token-active', 'true');
      await expect(
        turnToken.locator('[data-testid="diorama-token-turn-ring"]'),
      ).toHaveCount(1);

      // Подписи токенов и зон: все на месте и не меньше 10 px в кадре 1920.
      await expect(page.getByTestId('diorama-token-label')).toHaveCount(
        ARENA_EXPECTED.visibleTokenLabels.length,
      );
      for (const label of ARENA_EXPECTED.visibleTokenLabels) {
        await expect(
          page.getByTestId('diorama-token-label').filter({ hasText: label }),
          `подпись «${label}»`,
        ).toHaveCount(1);
      }
      const dioramaLabels = await page
        .getByTestId('diorama-token-label')
        .evaluateAll((nodes) =>
          nodes.map((node) => ({
            text: node.textContent ?? '',
            height: node.getBoundingClientRect().height,
          })),
        );
      for (const label of dioramaLabels) {
        expect(
          label.height,
          `высота подписи «${label.text}»`,
        ).toBeGreaterThanOrEqual(10);
      }
      const dioramaText = await diorama.textContent();
      for (const text of ARENA_EXPECTED.zoneTexts) {
        expect(dioramaText, `подпись зоны «${text}»`).toContain(text);
      }

      // Карточки «На сцене» и инициатива: скрытый шаман отфильтрован, HP
      // показывается только при showHp:true.
      await expect(page.getByTestId('display-stage-card')).toHaveCount(
        ARENA_EXPECTED.stageCardLabels.length,
      );
      for (const label of ARENA_EXPECTED.stageCardLabels) {
        await expect(
          page.getByTestId('display-stage-card').filter({ hasText: label }),
          `карточка «${label}»`,
        ).toHaveCount(1);
      }
      await expect(
        page
          .getByTestId('display-stage-card')
          .filter({ hasText: ARENA_EXPECTED.noHpTokenLabel }),
        'showHp:false не показывает 22/30',
      ).not.toContainText('22/30');
      await expect(
        page
          .getByTestId('display-stage-card')
          .filter({ hasText: 'Troll Warden' }),
      ).toContainText('34/42');
      const initiative = page.getByTestId('display-initiative');
      await expect(initiative).toContainText('Round 3');
      await expect(initiative.locator('li')).toHaveCount(
        ARENA_EXPECTED.visibleInitiativeTokenIds.length,
      );
      await expect(initiative).not.toContainText(
        ARENA_EXPECTED.hiddenTokenLabel,
      );
      await expect(screen).toContainText(
        `Turn: ${ARENA_EXPECTED.turnTokenLabel}`,
      );
      await expect(screen).not.toContainText(ARENA_EXPECTED.hiddenTokenLabel);

      await expectTvLegend(page);
      await expectNoRawI18nKeys(page, 'экран арены (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'экран арены: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-arena-tv-diorama-dark-en.png');

      // ── Flat: плоская карта, те же токены и кольца ─────────────────────
      await page.getByTestId('display-view-flat').click();
      const flat = page.getByTestId('display-scene');
      await expect(flat).toBeVisible();
      await expect(flat).toHaveAttribute('data-view', 'flat');
      await expect(page.getByTestId('diorama-svg')).toHaveCount(0);
      await expect(screen).toHaveAttribute('data-map-view', 'flat');
      await expect(flat.locator('[data-token-id]')).toHaveCount(
        ARENA_EXPECTED.visibleTokenIds.length,
      );
      await expect(
        flat.locator(`[data-token-id="${ARENA_EXPECTED.hiddenTokenId}"]`),
        'скрытый враг не попал в flat-кадр',
      ).toHaveCount(0);
      await expect(
        flat.locator('[data-testid="token-hidden-marker"]'),
        'на ТВ нет маркера скрытого токена',
      ).toHaveCount(0);
      await expect(flat.locator('[data-testid="token-hp-ring"]')).toHaveCount(
        ARENA_EXPECTED.hpRingTokenIds.length,
      );
      await expect(flat.locator('[data-testid="token-hp-arc"]')).toHaveCount(
        ARENA_EXPECTED.hpRingTokenIds.length,
      );
      await expect(flat.locator('[data-testid="token-turn-ring"]')).toHaveCount(
        1,
      );
      await expect(
        flat.locator(
          `[data-token-id="${ARENA_EXPECTED.turnTokenId}"] [data-testid="token-turn-ring"]`,
        ),
      ).toHaveCount(1);
      await expect(flat.locator('[data-testid="token-label"]')).toHaveCount(
        ARENA_EXPECTED.visibleTokenLabels.length,
      );
      const flatText = await flat.textContent();
      for (const text of ARENA_EXPECTED.zoneTexts) {
        expect(flatText, `flat: подпись зоны «${text}»`).toContain(text);
      }
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'scene-arena-tv-flat-dark-en.png');

      // ── Skew: 30°-скос, скрытого токена и маркера по-прежнему нет ──────
      await page.getByTestId('display-view-skew').click();
      await expect(flat).toHaveAttribute('data-view', 'skew');
      await expect(screen).toHaveAttribute('data-map-view', 'skew');
      await expect(flat.locator('[data-token-id]')).toHaveCount(
        ARENA_EXPECTED.visibleTokenIds.length,
      );
      await expect(
        flat.locator(`[data-token-id="${ARENA_EXPECTED.hiddenTokenId}"]`),
      ).toHaveCount(0);
      await expect(
        flat.locator('[data-testid="token-hidden-marker"]'),
      ).toHaveCount(0);
      await expect(flat.locator('[data-testid="token-hp-ring"]')).toHaveCount(
        ARENA_EXPECTED.hpRingTokenIds.length,
      );
      await expect(flat.locator('[data-testid="token-turn-ring"]')).toHaveCount(
        1,
      );
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'scene-arena-tv-skew-dark-en.png');

      // ── Возврат в стол мастера: галерея и редактор ─────────────────────
      await page.setViewportSize({ width: 1440, height: 900 });
      await prepare(context, {
        authenticated: false,
        language: 'en',
        theme: 'light',
      });
      await openScratchScenesTab(page, partyId);
      const card = page
        .getByTestId('scene-gallery-card')
        .filter({ hasText: ARENA_EXPECTED.sceneName });
      await expect(card, 'карточка арены в галерее').toHaveCount(1);
      await expect(page.getByTestId('library-on-tv')).toContainText(
        `Live: ${ARENA_EXPECTED.sceneName}`,
      );
      await expect(
        card.getByTestId('scene-gallery-activate'),
        'арена активна на ТВ',
      ).toHaveAttribute('aria-pressed', 'true');
      // Активная сцена теперь снимается с эфира тем же кружком (тумблер).
      await expect(card.getByTestId('scene-gallery-activate')).toBeEnabled();
      await expect(card.getByTestId('scene-gallery-activate')).toHaveAttribute(
        'aria-label',
        `Take scene “${ARENA_EXPECTED.sceneName}” off air`,
      );
      await expect(page.getByTestId('display-link-box')).toContainText(
        'The link is active.',
      );

      // GM-превью показывает всю сцену, включая скрытого врага; после
      // интеграции — с маркером и HP из manualVitals.
      const preview = card.getByTestId('scene-preview');
      await expect(preview).toHaveAttribute('data-preview-state', 'ready');
      const previewSvg = preview.getByTestId('display-scene');
      await expect(previewSvg).toBeVisible();
      await expect(previewSvg.locator('[data-token-id]')).toHaveCount(9);
      await expect(
        previewSvg.locator(
          `[data-token-id="${ARENA_EXPECTED.noHpTokenId}"] [data-testid="token-hp-ring"]`,
        ),
        'showHp:false без HP и в GM-превью',
      ).toHaveCount(0);
      await expectHiddenMarker(previewSvg, 'GM-превью');
      await expectGmHpRings(previewSvg, 'GM-превью');

      await expectNoRawI18nKeys(page, 'галерея арены (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'галерея арены: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-arena-gallery-desktop-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });

      // Редактор: все 9 токенов, включая скрытого; панель — «Properties».
      await card.getByTestId('scene-gallery-edit').click();
      const overlay = page.getByTestId('scene-editor-overlay');
      await expect(overlay).toBeVisible();
      await expect(overlay).toContainText(ARENA_EXPECTED.sceneName);
      const canvas = page.getByTestId('scene-canvas');
      await expect(canvas).toBeVisible();
      const canvasSvg = canvas.getByTestId('display-scene');
      await expect(canvasSvg).toBeVisible();
      await expect(canvasSvg.locator('[data-token-id]')).toHaveCount(9);
      await expect(
        canvasSvg.locator(`[data-token-id="${ARENA_EXPECTED.hiddenTokenId}"]`),
        'скрытый враг виден мастеру в редакторе',
      ).toHaveCount(1);
      await expect(
        canvasSvg.locator('[data-testid="token-label"]'),
      ).toHaveCount(9);
      await expect(
        canvasSvg.locator(
          `[data-token-id="${ARENA_EXPECTED.noHpTokenId}"] [data-testid="token-hp-ring"]`,
        ),
        'showHp:false без HP и в редакторе',
      ).toHaveCount(0);
      await expectHiddenMarker(canvasSvg, 'редактор');
      await expectGmHpRings(canvasSvg, 'редактор');

      await expectNoRawI18nKeys(page, 'редактор арены (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'редактор арены: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-arena-editor-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });
    },
  );
});
