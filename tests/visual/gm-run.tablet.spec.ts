import { expect, test } from '@playwright/test';

import {
  CORRIDOR_EXPECTED,
  HALL_EXPECTED,
} from '../support/visual-seed-scenes';
import { blockingViolations } from './axe';
import {
  clickCanvasToken,
  dragCanvasTokenByCells,
  expectRunSaved,
  expectSceneState,
  fetchRunScene,
  openGmRun,
  portalMarker,
  runSceneList,
  tokenCircleBox,
} from './gm-run-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getRunParty,
  screenshotPage,
} from './helpers';

/**
 * Планшетный экран ведения (1024×768) — основное устройство: список
 * сцен полосой сверху, карта и панель токенов 340 px рядом, полный набор
 * live-действий (выбор, HP, undo, drag, PC из ростера, портал) и переход в
 * редактор. У проекта `tablet` свой стол `visual-run`, поэтому мутации и
 * снимки не пересекаются с desktop/mobile. В зале пять токенов (скрытый шаман
 * среди них), в коридоре — видимый враг и скрытый послушник.
 */
test.describe('экран ведения (планшет)', () => {
  test('tablet: полный экран ведения', async ({ page, context }) => {
    const run = getRunParty();
    test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
    const partyId = run!.id;

    await openGmRun(page, context, partyId);
    await expect(page.getByTestId('gm-run')).toHaveAttribute(
      'data-layout',
      'tablet',
    );
    await expect(page.getByTestId('scene-canvas')).toBeVisible();

    // Шапка на 1024: название сцены и контекст читаются целиком, а
    // дублирующей плашки «Live: name» нет — остаётся один статус ТВ.
    await expect(page.getByTestId('gm-run-on-tv')).toHaveCount(0);
    const sceneName = page.getByTestId('gm-run-scene-name');
    const sceneContext = page.getByTestId('gm-run-context');
    await expect(sceneName).toHaveText('Hall of the drowned');
    await expect(sceneContext).toHaveText('Flooded crypt · Chapter 1');
    await expect(sceneName).toHaveAttribute('title', 'Hall of the drowned');
    await expect(sceneContext).toHaveAttribute(
      'title',
      'Flooded crypt · Chapter 1',
    );
    expect(
      await sceneName.evaluate((el) => el.scrollWidth > el.clientWidth + 1),
      'название сцены обрезано на 1024',
    ).toBe(false);
    expect(
      await sceneContext.evaluate((el) => el.scrollWidth > el.clientWidth + 1),
      'контекст сцены обрезан на 1024',
    ).toBe(false);

    // Планшет: полоса сцен вместо боковой колонки, панель токенов 340 px.
    const strip = page.locator(
      '[data-testid="gm-run-scenes"][data-variant="strip"]',
    );
    await expect(strip).toBeVisible();
    await expect(
      page.locator('[data-testid="gm-run-scenes"][data-variant="sidebar"]'),
    ).toHaveCount(0);
    // По умолчанию раскрыт только путь текущей сцены: локация с Hall;
    // одиночная группа главы свёрнута. Её раскрываем — видны все 4 сцены.
    await expect(page.getByTestId('gm-run-scene-item')).toHaveCount(3);
    await expect(strip.getByTestId('gm-run-scene-group')).toHaveCount(2);
    await expect(
      strip
        .getByTestId('gm-run-scene-item')
        .filter({ hasText: 'Hall of the drowned' }),
    ).toHaveAttribute('data-active', 'true');
    const standaloneToggle = strip
      .getByTestId('gm-run-scene-group-toggle')
      .filter({ hasText: 'Standalone scenes' });
    await expect(standaloneToggle).toHaveAttribute('aria-expanded', 'false');
    await standaloneToggle.click();
    await expect(standaloneToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('gm-run-scene-item')).toHaveCount(4);

    // Панель токенов на планшете по умолчанию свёрнута, чтобы не съедать
    // карту; кнопка в шапке раскрывает её на 340 px.
    const panel = page.getByTestId('gm-run-token-panel');
    const panelToggle = page.getByTestId('gm-run-panel-toggle');
    await expect(panel).toBeHidden();
    await expect(panelToggle).toHaveAttribute('aria-expanded', 'false');
    await panelToggle.click();
    await expect(panelToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toBeVisible();
    await expect.poll(async () => (await panel.boundingBox())?.width).toBe(340);
    await expect(page.getByTestId('gm-run-save-state')).toHaveAttribute(
      'data-state',
      'saved',
    );
    await expect(page.getByTestId('gm-run-tv-status')).toHaveAttribute(
      'data-state',
      'live',
    );

    // Геометрия read-only, маркеры переходов — поверх карты.
    await expect(
      page.getByRole('button', { name: 'Rectangle', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByTestId('scene-properties-panel')).toHaveCount(0);
    await expect(page.getByTestId('scene-portal-marker')).toHaveCount(2);

    await expectNoRawI18nKeys(page, 'ведение на планшете (en)');
    await expectNoHorizontalOverflow(page);
    // На планшете подсказка называет тап и перетаскивание пустого места, а не
    // Space/среднюю кнопку/колесо/Ctrl (их на устройстве нет).
    const canvasHint = page.getByTestId('gm-run-canvas-hint');
    await expect(canvasHint).toContainText('Drag empty space to pan');
    await expect(canvasHint).toContainText('Fit');
    await expect(canvasHint).not.toContainText('Space or the middle button');
    await expect(canvasHint).not.toContainText('Ctrl/Cmd');
    await expect(canvasHint).not.toContainText('wheel');
    expect(
      await blockingViolations(page),
      'ведение на планшете: axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'gm-run-tablet-en.png', { maskAvatar: false });

    const list = await runSceneList(page, partyId);
    const hallId = list.scenes.find(
      (s) => s.name === 'Hall of the drowned',
    )!.id;
    const corridorId = list.scenes.find(
      (s) => s.name === 'Collapsed corridor',
    )!.id;

    // Выбор токена на карте и HP: автосохранение без кнопки Save.
    await clickCanvasToken(page, 'Drowned guard');
    await expect(page.getByTestId('gm-run-token-editor')).toContainText(
      'Drowned guard',
    );
    await expect(page.getByTestId('token-selection')).toHaveCount(1);
    await page.getByTestId('run-vitals-current').fill('7');
    await expectSceneState(
      page,
      partyId,
      hallId,
      (scene) =>
        scene.tokens.find((t) => t.label === 'Drowned guard')?.manualVitals
          ?.current === 7,
      'HP токена не сохранился',
    );
    await expectRunSaved(page);
    await screenshotPage(page, 'gm-run-tablet-token-en.png', {
      maskAvatar: false,
    });

    // Показ HP и undo кнопкой в шапке (на планшете она видна).
    await page.getByTestId('gm-run-show-hp').click();
    await expectSceneState(
      page,
      partyId,
      hallId,
      (scene) =>
        scene.tokens.find((t) => t.label === 'Drowned guard')?.showHp === false,
      'showHp=false не сохранился',
    );
    await expectRunSaved(page);
    await expect(page.getByTestId('gm-run-undo')).toBeEnabled();
    await page.getByTestId('gm-run-undo').click();
    await expectSceneState(
      page,
      partyId,
      hallId,
      (scene) =>
        scene.tokens.find((t) => t.label === 'Drowned guard')?.showHp === true,
      'undo не вернул showHp=true',
    );
    await expectRunSaved(page);

    // Перетаскивание с привязкой к сетке.
    await dragCanvasTokenByCells(page, 'Drowned guard', -2, 0);
    await expectSceneState(
      page,
      partyId,
      hallId,
      (scene) => {
        const token = scene.tokens.find((t) => t.label === 'Drowned guard');
        return Boolean(token && token.x < 13 && token.x >= 10 && token.y === 8);
      },
      'перетаскивание токена не сохранилось',
    );
    await expectRunSaved(page);

    // PC из ростера: Каэль добавляется, токен встаёт на свободную клетку.
    await page.getByTestId('gm-run-add-player').click();
    const dialog = page.getByTestId('gm-run-add-player-dialog');
    await expect(dialog).toBeVisible();
    await dialog
      .getByTestId('gm-run-pc-option')
      .filter({ hasText: 'Kael Rourke' })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('gm-run-token-row')).toHaveCount(
      HALL_EXPECTED.tokenCount + 1,
    );
    await expect(page.getByTestId('gm-run-token-editor')).toContainText(
      'Kael Rourke',
    );
    await expectSceneState(
      page,
      partyId,
      hallId,
      (scene) =>
        scene.tokens.length === HALL_EXPECTED.tokenCount + 1 &&
        scene.tokens.some(
          (token) =>
            token.label === 'Kael Rourke' &&
            token.kind === 'pc' &&
            Boolean(token.characterId),
        ),
      'PC-токен Каэля не сохранился',
    );
    await expectRunSaved(page);

    // Портал: активная сцена и ТВ переключаются на коридор; токены зала
    // остаются в зале, в коридор ничего не переносится.
    const hallTokens = JSON.stringify(
      (await fetchRunScene(page, partyId, hallId)).tokens,
    );
    await portalMarker(page, 'To the corridor').click();
    await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
      'Collapsed corridor',
    );
    await expect(
      strip
        .getByTestId('gm-run-scene-item')
        .filter({ hasText: 'Collapsed corridor' }),
    ).toHaveAttribute('data-active', 'true');
    await expect(
      strip
        .getByTestId('gm-run-scene-item')
        .filter({ hasText: 'Hall of the drowned' }),
    ).toHaveAttribute('data-active', 'false');
    await expect(page.getByTestId('gm-run-token-row')).toHaveCount(
      CORRIDOR_EXPECTED.tokenLabels.length,
    );
    await expect(
      page.getByTestId('gm-run-token-row').filter({ hasText: 'Rubble lurker' }),
    ).toContainText('Rubble lurker');
    await expect(
      page
        .getByTestId('gm-run-token-row')
        .filter({ hasText: 'Collapsed acolyte' }),
    ).toContainText('Hidden');
    await expect
      .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
        message: 'активная сцена не переключилась',
      })
      .toBe(corridorId);
    expect(
      JSON.stringify((await fetchRunScene(page, partyId, hallId)).tokens),
      'токены зала не должны меняться при переходе',
    ).toBe(hallTokens);
    expect(
      (await fetchRunScene(page, partyId, corridorId)).tokens.map(
        (token) => token.label,
      ),
    ).toEqual([...CORRIDOR_EXPECTED.tokenLabels]);

    // Переключатель ведёт в редактирование мастерской на той же сцене,
    // без overlay и без смены вкладки.
    await page.getByTestId('gm-workspace-mode-edit').click();
    await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
    await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
      'Collapsed corridor',
    );
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `/tables/${partyId}/gm` &&
        url.searchParams.get('mode') === 'edit' &&
        url.searchParams.get('scene') === corridorId,
    );
    await expectNoHorizontalOverflow(page);
  });
});

/**
 * Тач-жест ведения: палец шире токена, поэтому касание рядом с кружком
 * (в пределах ~22 CSS px) обязано тянуть токен, а не панорамировать карту.
 * Проверяем через CDP touch-события — обычный page.mouse даёт pointerType
 * `mouse`, для которого допуск не применяется.
 */
test.describe('экран ведения (планшет, touch)', () => {
  test.use({ hasTouch: true });

  test('касание рядом с токеном тянет его, а не панорамирует карту', async ({
    page,
    context,
  }) => {
    const run = getRunParty();
    test.skip(!run, 'нет посещённого стола ведения (нужен data-dir)');
    const partyId = run!.id;

    await openGmRun(page, context, partyId);
    // Предыдущий сценарий мог оставить текущей другую сцену — открываем зал
    // явно, чтобы токен Drowned guard был на карте.
    await page
      .getByTestId('gm-run-scene-item')
      .filter({ hasText: 'Hall of the drowned' })
      .click();
    await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
      'Hall of the drowned',
    );
    const list = await runSceneList(page, partyId);
    const hallId = list.scenes.find(
      (scene) => scene.name === 'Hall of the drowned',
    )!.id;
    const before = (await fetchRunScene(page, partyId, hallId)).tokens.find(
      (token) => token.label === 'Drowned guard',
    )!;

    const circle = await tokenCircleBox(page, 'Drowned guard');
    const cellPx = circle.width / 0.8;
    const centerX = circle.x + circle.width / 2;
    const centerY = circle.y + circle.height / 2;
    // Старт в 0.7 клетки от центра: мимо кружка (радиус 0.4), но в допуске
    // касания; без допуска этот жест начинал бы панораму карты.
    const startX = centerX + 0.7 * cellPx;
    const startY = centerY;

    const cdp = await context.newCDPSession(page);
    const touch = async (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      x?: number,
      y?: number,
    ) => {
      await cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          type === 'touchEnd' ? [] : [{ x: Math.round(x!), y: Math.round(y!) }],
      });
    };
    await touch('touchStart', startX, startY);
    await touch('touchMove', startX + 2 * cellPx, startY);
    await touch('touchMove', startX + 2 * cellPx, startY);
    await touch('touchEnd');

    await expectSceneState(
      page,
      partyId,
      hallId,
      (scene) => {
        const token = scene.tokens.find((t) => t.label === 'Drowned guard');
        return Boolean(
          token &&
          token.x >= before.x + 1.5 &&
          token.x <= before.x + 2.5 &&
          Math.abs(token.y - before.y) < 0.01,
        );
      },
      'тач-drag рядом с токеном не сдвинул его на ~2 клетки',
    );
    await expectRunSaved(page);
  });
});
