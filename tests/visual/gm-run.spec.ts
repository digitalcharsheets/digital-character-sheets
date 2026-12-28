import { expect, test } from '@playwright/test';

import {
  CORRIDOR_EXPECTED,
  HALL_EXPECTED,
  HALL_INITIATIVE_SEED,
  HALL_TOKEN_POSES,
} from '../support/visual-seed-scenes';
import { blockingViolations } from './axe';
import {
  clickCanvasToken,
  dragCanvasTokenByCells,
  expectRunSaved,
  expectSceneState,
  fetchRunScene,
  openGmRun,
  openRunTab,
  portalMarker,
  runSceneList,
  type RunSceneToken,
} from './gm-run-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getRunParty,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';

/**
 * Экран ведения ГМ (`/tables/<id>/gm`): отдельный маршрут, read-only
 * геометрия, live-токены с автосохранением и undo/redo, PC из ростера,
 * инициатива, ручной переход по порталу с обновлением ТВ и вход в редактор.
 * Стол `visual-run` свой у каждого проекта, поэтому снимки и мутации не
 * пересекаются с редактором/ТВ/игроком.
 *
 * Зал «Hall of the drowned» — богатая сцена 24×16: пять токенов (Мира, страж,
 * дозорный 2×2, проводник и скрытый шаман), инициатива из пяти строк и два
 * перехода; коридор — два токена (видимый и скрытый); восточный зал пуст.
 */
test.describe('экран ведения', () => {
  test(
    'desktop: карта read-only, live-токены, инициатива, переход и редактор',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const partyId = run!.id;

      await openGmRun(page, context, partyId);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page.getByTestId('scene-canvas')).toBeVisible();

      const list = await runSceneList(page, partyId);
      const hallId = list.scenes.find(
        (s) => s.name === 'Hall of the drowned',
      )!.id;
      const corridorId = list.scenes.find(
        (s) => s.name === 'Collapsed corridor',
      )!.id;
      const eastId = list.scenes.find((s) => s.name === 'East chamber')!.id;
      expect(list.activeSceneId).toBe(hallId);

      // Верхняя полоса: «Ведение», сцена, контекст, ТВ и статус. Дублирующей
      // плашки «Live: name» нет: имя сцены уже слева, а бейдж один — тумблер
      // эфира текущей сцены (здесь она активна, поэтому «В эфире»/Live).
      await expect(page.getByTestId('gm-run-title')).toHaveText('Run game');
      const sceneName = page.getByTestId('gm-run-scene-name');
      const sceneContext = page.getByTestId('gm-run-context');
      await expect(sceneName).toHaveText('Hall of the drowned');
      await expect(sceneContext).toContainText('Flooded crypt');
      await expect(sceneContext).toContainText('Chapter 1');
      await expect(page.getByTestId('gm-run-on-tv')).toHaveCount(0);
      // Название и контекст читаются целиком, без многоточия.
      expect(
        await sceneName.evaluate((el) => el.scrollWidth > el.clientWidth + 1),
        'название сцены обрезано на десктопе',
      ).toBe(false);
      expect(
        await sceneContext.evaluate(
          (el) => el.scrollWidth > el.clientWidth + 1,
        ),
        'контекст сцены обрезан на десктопе',
      ).toBe(false);
      await expect(page.getByTestId('gm-run-tv-status')).toHaveAttribute(
        'data-state',
        'live',
      );
      await expect(page.getByTestId('gm-run-save-state')).toHaveAttribute(
        'data-state',
        'saved',
      );

      // Список сцен: локация и глава, активная и текущая сцена помечены.
      const sidebar = page.locator(
        '[data-testid="gm-run-scenes"][data-variant="sidebar"]',
      );
      await expect(sidebar).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-group')).toHaveCount(2);
      // По умолчанию раскрыт только путь текущей сцены: глава и локация с
      // Hall of the drowned; одиночная группа главы свёрнута.
      await expect(page.getByTestId('gm-run-scene-item')).toHaveCount(3);
      await expect(
        sidebar
          .getByTestId('gm-run-scene-group')
          .filter({ hasText: 'Flooded crypt' }),
      ).toContainText('Hall of the drowned');
      const chapterToggle = sidebar
        .getByTestId('gm-run-scene-chapter-toggle')
        .filter({ hasText: 'Chapter 1' });
      await expect(chapterToggle).toHaveAttribute('aria-expanded', 'true');
      const standaloneToggle = sidebar
        .getByTestId('gm-run-scene-group-toggle')
        .filter({ hasText: 'Standalone scenes' });
      await expect(standaloneToggle).toHaveAttribute('aria-expanded', 'false');
      // Свёрнутую группу раскрываем — видны все четыре сцены.
      await standaloneToggle.click();
      await expect(standaloneToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByTestId('gm-run-scene-item')).toHaveCount(4);
      await expect(
        sidebar
          .getByTestId('gm-run-scene-group')
          .filter({ hasText: 'Standalone scenes' }),
      ).toContainText('Camp by the river');
      // Сворачиваем главу с активной сценой: у свёрнутой группы остаётся
      // зелёная точка, сцены скрыты.
      await chapterToggle.click();
      await expect(chapterToggle).toHaveAttribute('aria-expanded', 'false');
      await expect(
        chapterToggle.getByTestId('gm-run-scene-active-dot'),
      ).toHaveCount(1);
      await expect(page.getByTestId('gm-run-scene-item')).toHaveCount(0);
      await chapterToggle.click();
      await expect(page.getByTestId('gm-run-scene-item')).toHaveCount(4);
      const hallItem = sidebar
        .getByTestId('gm-run-scene-item')
        .filter({ hasText: 'Hall of the drowned' });
      await expect(hallItem).toHaveAttribute('data-active', 'true');
      await expect(hallItem).toHaveAttribute('aria-current', 'true');
      await expect(
        sidebar
          .getByTestId('gm-run-scene-item')
          .filter({ hasText: 'Collapsed corridor' }),
      ).toHaveAttribute('data-active', 'false');

      // Токены и инициатива на старте: пять токенов, скрытый шаман, ход Миры.
      await expect(page.getByTestId('gm-run-token-row')).toHaveCount(
        HALL_EXPECTED.tokenCount,
      );
      await expect(
        page
          .getByTestId('gm-run-token-row')
          .filter({ hasText: HALL_EXPECTED.hiddenTokenLabel }),
      ).toContainText('Hidden');
      await expect(
        page.getByTestId('gm-run-token-row').filter({ hasText: 'Mira Voss' }),
      ).toContainText('Current turn');
      await expect(page.getByTestId('gm-run-token-editor-hint')).toBeVisible();
      // Инициатива — отдельная вкладка правой панели.
      await expect(page.getByTestId('initiative-list')).toHaveCount(0);
      await openRunTab(page, 'initiative');
      await expect(page.getByTestId('initiative-list')).toBeVisible();
      await expect(page.getByTestId('initiative-row')).toHaveCount(
        HALL_INITIATIVE_SEED.entries.length,
      );
      await expect(page.locator('#initiative-round')).toHaveValue(
        String(HALL_EXPECTED.round),
      );
      await openRunTab(page, 'tokens');
      await expect(page.getByTestId('token-turn-ring')).toHaveCount(1);

      // Переходы — маркеры поверх карты, не токены и не примитивы.
      await expect(page.getByTestId('scene-portal-marker')).toHaveCount(2);
      await expect(portalMarker(page, 'To the corridor')).toBeVisible();
      await expect(portalMarker(page, 'To the east chamber')).toBeVisible();

      // Геометрия read-only: нет тулбара фигур, ролей, инспектора и ручек.
      await expect(
        page.getByRole('button', { name: 'Rectangle', exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'Hand', exact: true }),
      ).toHaveCount(0);
      await expect(page.getByTestId('scene-properties-panel')).toHaveCount(0);
      await expect(page.getByTestId('scene-resize-handle')).toHaveCount(0);
      const before = await fetchRunScene(page, partyId, hallId);
      const beforePrimitives = JSON.stringify(before.primitives);

      // Клик и двойной клик по фигуре не выбирают и не открывают её редактор;
      // ПКМ в ведении не открывает контекстное меню геометрии.
      const labelBox = await page
        .locator('[data-testid="scene-canvas"] [data-primitive-kind="label"]')
        .first()
        .boundingBox();
      expect(labelBox).not.toBeNull();
      await page.mouse.click(
        labelBox!.x + labelBox!.width / 2,
        labelBox!.y + labelBox!.height / 2,
      );
      await page.mouse.dblclick(
        labelBox!.x + labelBox!.width / 2,
        labelBox!.y + labelBox!.height / 2,
      );
      await page.mouse.click(
        labelBox!.x + labelBox!.width / 2,
        labelBox!.y + labelBox!.height / 2,
        { button: 'right' },
      );
      await expect(page.getByTestId('primitive-selection')).toHaveCount(0);
      await expect(page.getByTestId('scene-shape-editor')).toHaveCount(0);
      await expect(page.getByTestId('scene-label-editor')).toHaveCount(0);
      await expect(page.getByTestId('scene-context-menu')).toHaveCount(0);

      await expectNoRawI18nKeys(page, 'экран ведения (en)');
      await expectNoHorizontalOverflow(page);
      // На десктопе подсказка остаётся клавиатурно-мышиной.
      const canvasHint = page.getByTestId('gm-run-canvas-hint');
      await expect(canvasHint).toContainText('Space or the middle button pans');
      await expect(canvasHint).toContainText('Ctrl/Cmd-click');
      expect(
        await blockingViolations(page),
        'экран ведения: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'gm-run-desktop-en.png', {
        maskAvatar: false,
      });

      // Выбор токена на карте открывает его live-свойства.
      await clickCanvasToken(page, 'Drowned guard');
      await expect(page.getByTestId('gm-run-token-editor')).toContainText(
        'Drowned guard',
      );
      await expect(page.getByTestId('token-selection')).toHaveCount(1);
      await expect(page.getByTestId('gm-run-pos-x')).toHaveValue('12');
      await expect(page.getByTestId('gm-run-pos-y')).toHaveValue('8');
      await expect(page.getByTestId('run-vitals-current')).toHaveValue('9');
      await expect(page.getByTestId('run-vitals-max')).toHaveValue('18');
      await expect(page.getByTestId('gm-run-visible')).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(page.getByTestId('gm-run-show-hp')).toHaveAttribute(
        'aria-checked',
        'true',
      );

      // HP: ручные виталии меняются и автосохраняются без кнопки Save.
      await page.getByTestId('run-vitals-current').fill('6');
      await expectSceneState(
        page,
        partyId,
        hallId,
        (scene) =>
          scene.tokens.find((t) => t.label === 'Drowned guard')?.manualVitals
            ?.current === 6,
        'HP токена не сохранился',
      );
      await expect(
        page.getByRole('progressbar', { name: 'HP / Wounds' }),
      ).toHaveAttribute('aria-valuenow', '6');
      await expectRunSaved(page);
      await screenshotPage(page, 'gm-run-token-desktop-en.png', {
        maskAvatar: false,
      });

      // Видимость, undo и redo состояния токенов.
      await page.getByTestId('gm-run-visible').click();
      await expect(page.getByTestId('gm-run-visible')).toHaveAttribute(
        'aria-checked',
        'false',
      );
      await expectSceneState(
        page,
        partyId,
        hallId,
        (scene) =>
          scene.tokens.find((t) => t.label === 'Drowned guard')?.visible ===
          false,
        'visible=false не сохранился',
      );
      await expect(
        page
          .getByTestId('gm-run-token-row')
          .filter({ hasText: 'Drowned guard' }),
      ).toContainText('Hidden');
      await expect(page.getByTestId('gm-run-undo')).toBeEnabled();
      await page.getByTestId('gm-run-undo').click();
      await expectSceneState(
        page,
        partyId,
        hallId,
        (scene) =>
          scene.tokens.find((t) => t.label === 'Drowned guard')?.visible ===
          true,
        'undo не вернул visible=true',
      );
      await expect(page.getByTestId('gm-run-redo')).toBeEnabled();
      await page.getByTestId('gm-run-redo').click();
      await expectSceneState(
        page,
        partyId,
        hallId,
        (scene) =>
          scene.tokens.find((t) => t.label === 'Drowned guard')?.visible ===
          false,
        'redo не вернул visible=false',
      );
      await page.getByTestId('gm-run-undo').click();
      await expectSceneState(
        page,
        partyId,
        hallId,
        (scene) =>
          scene.tokens.find((t) => t.label === 'Drowned guard')?.visible ===
          true,
        'повторный undo не вернул visible=true',
      );
      await expectRunSaved(page);

      // Позиция: число X с шагом 0.5 и перетаскивание с привязкой к сетке.
      await page.getByTestId('gm-run-pos-x').fill('11.5');
      await expectSceneState(
        page,
        partyId,
        hallId,
        (scene) =>
          scene.tokens.find((t) => t.label === 'Drowned guard')?.x === 11.5,
        'X токена не сохранился',
      );
      await expectRunSaved(page);
      await dragCanvasTokenByCells(page, 'Drowned guard', 2, 0);
      await expectSceneState(
        page,
        partyId,
        hallId,
        (scene) => {
          const token = scene.tokens.find((t) => t.label === 'Drowned guard');
          return Boolean(
            token && token.x > 11.5 && token.x <= 14.5 && token.y === 8,
          );
        },
        'перетаскивание токена не сохранилось',
      );
      const moved = (await fetchRunScene(page, partyId, hallId)).tokens.find(
        (t) => t.label === 'Drowned guard',
      )!;
      expect(Number.isInteger(moved.x * 2), 'позиция с шагом 0.5').toBe(true);
      await expectRunSaved(page);

      // Инициатива: значение, следующий ход, раунд — всё в сцене.
      await openRunTab(page, 'initiative');
      const miraRow = page
        .getByTestId('initiative-row')
        .filter({ hasText: 'Mira Voss' });
      await miraRow.getByRole('spinbutton').fill('22');
      await expectSceneState(
        page,
        partyId,
        hallId,
        (scene) =>
          scene.initiative?.entries.find(
            (entry) =>
              entry.tokenId ===
              scene.tokens.find((t) => t.label === 'Mira Voss')?.id,
          )?.value === 22,
        'значение инициативы не сохранилось',
      );
      await page.getByRole('button', { name: 'Next turn' }).click();
      await expectSceneState(
        page,
        partyId,
        hallId,
        (scene) =>
          scene.initiative?.turnTokenId ===
          scene.tokens.find((t) => t.label === 'Drowned guard')?.id,
        'следующий ход не сохранился',
      );
      await expect(page.getByTestId('token-turn-ring')).toHaveCount(1);
      await page.locator('#initiative-round').fill('3');
      await expectSceneState(
        page,
        partyId,
        hallId,
        (scene) => scene.initiative?.round === 3,
        'раунд инициативы не сохранился',
      );
      await expectRunSaved(page);
      await openRunTab(page, 'tokens');
      await expect(
        page
          .getByTestId('gm-run-token-row')
          .filter({ hasText: 'Drowned guard' }),
      ).toContainText('Current turn');

      // «Добавить игрока»: Мира уже на сцене — выбирается её токен, дубль не
      // создаётся; Каэль добавляется PC-токеном с привязкой к листу.
      await page.getByTestId('gm-run-add-player').click();
      const dialog = page.getByTestId('gm-run-add-player-dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByTestId('gm-run-pc-option')).toHaveCount(2);
      await expect(
        dialog.getByTestId('gm-run-pc-option').filter({ hasText: 'Mira Voss' }),
      ).toHaveAttribute('data-on-scene', 'true');
      await expect(
        dialog
          .getByTestId('gm-run-pc-option')
          .filter({ hasText: 'Kael Rourke' }),
      ).toHaveAttribute('data-on-scene', 'false');
      await screenshotPage(page, 'gm-run-add-player-desktop-en.png', {
        maskAvatar: false,
      });
      await dialog
        .getByTestId('gm-run-pc-option')
        .filter({ hasText: 'Mira Voss' })
        .click();
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByText(
          'This sheet already has a token on the scene — selected it.',
          { exact: true },
        ),
      ).toBeVisible();
      await expect(page.getByTestId('gm-run-token-editor')).toContainText(
        'Mira Voss',
      );
      await expect(page.getByTestId('gm-run-token-row')).toHaveCount(
        HALL_EXPECTED.tokenCount,
      );
      expect((await fetchRunScene(page, partyId, hallId)).tokens).toHaveLength(
        HALL_EXPECTED.tokenCount,
      );
      await expect(page.getByTestId('token-selection')).toHaveCount(1);

      await page.getByTestId('gm-run-add-player').click();
      await dialog
        .getByTestId('gm-run-pc-option')
        .filter({ hasText: 'Kael Rourke' })
        .click();
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByText('Player token added to the scene.', { exact: true }),
      ).toBeVisible();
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
        (scene) => {
          const kael = scene.tokens.find((t) => t.label === 'Kael Rourke');
          return Boolean(
            kael &&
            kael.kind === 'pc' &&
            kael.visible &&
            kael.showHp &&
            kael.characterId,
          );
        },
        'PC-токен Каэля не сохранился',
      );
      await expectRunSaved(page);
      const afterAdd = await fetchRunScene(page, partyId, hallId);
      // Новый токен встал на свободную клетку и не перекрывает существующих.
      const kael = afterAdd.tokens.find((t) => t.label === 'Kael Rourke')!;
      const overlaps = afterAdd.tokens.some(
        (token) =>
          token.id !== kael.id &&
          kael.x < token.x + token.size &&
          kael.x + kael.size > token.x &&
          kael.y < token.y + token.size &&
          kael.y + kael.size > token.y,
      );
      expect(overlaps, 'новый PC-токен перекрыл другой токен').toBe(false);

      // ТВ: до перехода показывает зал и не показывает порталы.
      const tv = await context.newPage();
      await tv.setViewportSize({ width: 1920, height: 1080 });
      await openApp(tv, `/display/${run!.token}`);
      await expect(tv.getByTestId('display-screen')).toBeVisible();
      await expect(tv.getByTestId('display-screen')).toContainText(
        'Hall of the drowned',
      );
      await expect(tv.getByTestId('display-screen')).toContainText(
        'Drowned guard',
      );
      await expect(tv.getByTestId('display-screen')).toContainText(
        'Drowned sentinel',
      );
      // Выше тест перевёл ход на Drowned guard и выставил раунд 3.
      await expect(tv.getByTestId('display-screen')).toContainText(
        `Round ${HALL_EXPECTED.round + 1}`,
      );
      await expect(tv.getByTestId('display-screen')).not.toContainText(
        HALL_EXPECTED.hiddenTokenLabel,
      );
      await expect(tv.getByTestId('scene-portal-marker')).toHaveCount(0);

      // Портал: клик переключает активную сцену, грузит цель и обновляет ТВ.
      const hallTokensBefore = JSON.stringify(afterAdd.tokens);
      await portalMarker(page, 'To the corridor').click();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Collapsed corridor',
      );
      const corridorItem = sidebar
        .getByTestId('gm-run-scene-item')
        .filter({ hasText: 'Collapsed corridor' });
      await expect(corridorItem).toHaveAttribute('data-active', 'true');
      await expect(corridorItem).toHaveAttribute('aria-current', 'true');
      await expect(hallItem).toHaveAttribute('data-active', 'false');
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
          message: 'активная сцена не переключилась на коридор',
        })
        .toBe(corridorId);
      await expect(tv.getByTestId('display-screen')).toContainText(
        'Collapsed corridor',
        { timeout: 15_000 },
      );
      await expect(tv.getByTestId('display-screen')).not.toContainText(
        'Hall of the drowned',
      );
      await expect(tv.getByTestId('display-screen')).toContainText(
        'Rubble lurker',
      );
      await expect(tv.getByTestId('display-screen')).not.toContainText(
        CORRIDOR_EXPECTED.hiddenTokenLabel,
      );
      await expect(tv.getByTestId('scene-portal-marker')).toHaveCount(0);

      // Бейдж «В эфире» — тумблер в обе стороны: клик снимает коридор с
      // эфира, и ТВ показывает заглушку; повторный клик возвращает сцену.
      const tvStatus = page.getByTestId('gm-run-tv-status');
      await expect(tvStatus).toHaveAttribute('data-state', 'live');
      await expect(tvStatus).toHaveText('Live');
      await expect(tvStatus).toHaveAttribute('aria-pressed', 'true');
      await expect(tvStatus).toHaveAccessibleName(
        'Take scene “Collapsed corridor” off air',
      );
      await tvStatus.click();
      await expect(tvStatus).toHaveAttribute('data-state', 'off-air');
      await expect(tvStatus).toHaveText('Not live');
      await expect(tvStatus).toHaveAttribute('aria-pressed', 'false');
      await expect(tvStatus).toHaveAccessibleName(
        'Show scene “Collapsed corridor” live',
      );
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
          message: 'клик по бейджу не снял сцену с эфира',
        })
        .toBeNull();
      await expect(tv.getByTestId('display-empty')).toBeVisible({
        timeout: 15_000,
      });
      await expect(tv.getByTestId('display-empty')).toContainText(
        'No scene on air',
      );
      await expect(tv.getByTestId('display-empty')).toContainText(
        'The GM is preparing the next scene',
      );
      await expect(tv.getByTestId('display-screen')).not.toContainText(
        'Collapsed corridor',
      );
      await expect(tv.getByTestId('display-screen')).not.toContainText(
        'Hall of the drowned',
      );
      await tvStatus.click();
      await expect(tvStatus).toHaveAttribute('data-state', 'live');
      await expect(tvStatus).toHaveText('Live');
      await expect(corridorItem).toHaveAttribute('data-active', 'true');
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
          message: 'повторный клик не вернул коридор в эфир',
        })
        .toBe(corridorId);
      await expect(tv.getByTestId('display-screen')).toContainText(
        'Collapsed corridor',
        { timeout: 15_000 },
      );
      await expect(tv.getByTestId('display-empty')).toHaveCount(0);
      await tv.close();

      // Токены и HP остались в своих сценах: в коридоре его враг и скрытый
      // послушник, в зале — Мира, Каэль и враги без автопереноса.
      await expect(page.getByTestId('gm-run-token-row')).toHaveCount(
        CORRIDOR_EXPECTED.tokenLabels.length,
      );
      await expect(
        page
          .getByTestId('gm-run-token-row')
          .filter({ hasText: 'Rubble lurker' }),
      ).toContainText('Rubble lurker');
      await expect(
        page
          .getByTestId('gm-run-token-row')
          .filter({ hasText: 'Collapsed acolyte' }),
      ).toContainText('Hidden');
      const corridor = await fetchRunScene(page, partyId, corridorId);
      expect(corridor.tokens.map((t) => t.label)).toEqual([
        ...CORRIDOR_EXPECTED.tokenLabels,
      ]);
      const hallAfter = await fetchRunScene(page, partyId, hallId);
      expect(JSON.stringify(hallAfter.tokens)).toBe(hallTokensBefore);

      // Обратный переход возвращает зал с сохранённым состоянием токенов.
      await portalMarker(page, 'Back to the hall').click();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Hall of the drowned',
      );
      await expectSceneState(
        page,
        partyId,
        corridorId,
        () => true,
        'коридор недоступен',
      );
      await expect(page.getByTestId('gm-run-token-row')).toHaveCount(
        HALL_EXPECTED.tokenCount + 1,
      );
      const backHall = await fetchRunScene(page, partyId, hallId);
      const guardBack = backHall.tokens.find(
        (t) => t.label === 'Drowned guard',
      )!;
      expect(guardBack.manualVitals?.current, 'HP врага не потерялся').toBe(6);
      expect(guardBack.x, 'позиция врага не потерялась').toBe(moved.x);
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
          message: 'активная сцена не вернулась в зал',
        })
        .toBe(hallId);

      // Список сцен — предпросмотр у мастера: клик открывает сцену, но эфир
      // остаётся на прежней. Бейдж-тумблер показывает «Не в эфире» и сам
      // отправляет текущую сцену в эфир; отдельной кнопки в панели инициативы
      // больше нет. Пустая сцена показывает пустое состояние.
      const eastItem = sidebar
        .getByTestId('gm-run-scene-item')
        .filter({ hasText: 'East chamber' });
      await eastItem.click();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'East chamber',
      );
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/tables/${partyId}/gm` &&
          url.searchParams.get('scene') === eastId,
      );
      await expect(page.getByTestId('gm-run-tokens-empty')).toContainText(
        'No tokens on this scene yet.',
      );
      // Эфир не переключился автоматически: активной осталась прежняя сцена.
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
          message: 'список сцен не должен сам переключать эфир',
        })
        .toBe(hallId);
      await expect(eastItem).toHaveAttribute('data-active', 'false');
      await expect(
        sidebar
          .getByTestId('gm-run-scene-item')
          .filter({ hasText: 'Hall of the drowned' }),
      ).toHaveAttribute('data-active', 'true');
      await expect(tvStatus).toHaveAttribute('data-state', 'off-air');
      await expect(tvStatus).toHaveText('Not live');
      await expect(tvStatus).toHaveAccessibleName(
        'Show scene “East chamber” live',
      );
      await expect(
        page.getByRole('button', { name: 'Show live', exact: true }),
      ).toHaveCount(0);
      await screenshotPage(page, 'gm-run-off-air-desktop-en.png', {
        maskAvatar: false,
      });

      // Клик по серому бейджу отправляет выбранную сцену в эфир: он зелёный,
      // активная сцена сменилась (ТВ подхватит её на ближайшем опросе).
      await tvStatus.click();
      await expect(tvStatus).toHaveAttribute('data-state', 'live');
      await expect(tvStatus).toHaveText('Live');
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
          message: 'бейдж не отправил сцену в эфир',
        })
        .toBe(eastId);
      await expect(eastItem).toHaveAttribute('data-active', 'true');

      // Возврат в зал: снова предпросмотр, затем бейдж; и ещё раз в обе
      // стороны — активный зал снимается с эфира и возвращается.
      await sidebar
        .getByTestId('gm-run-scene-item')
        .filter({ hasText: 'Hall of the drowned' })
        .click();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Hall of the drowned',
      );
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/tables/${partyId}/gm` &&
          url.searchParams.get('scene') === hallId,
      );
      await expect(page.getByTestId('gm-run-token-row')).toHaveCount(
        HALL_EXPECTED.tokenCount + 1,
      );
      await expect(tvStatus).toHaveAttribute('data-state', 'off-air');
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
          message: 'переход в зал не должен менять эфир',
        })
        .toBe(eastId);
      await tvStatus.click();
      await expect(tvStatus).toHaveAttribute('data-state', 'live');
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
          message: 'бейдж не вернул зал в эфир',
        })
        .toBe(hallId);
      await tvStatus.click();
      await expect(tvStatus).toHaveAttribute('data-state', 'off-air');
      await expect(tvStatus).toHaveText('Not live');
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
          message: 'клик по «В эфире» не снял зал с эфира',
        })
        .toBeNull();
      await expect(
        page
          .getByTestId('gm-run-scene-item')
          .filter({ hasText: 'Hall of the drowned' }),
      ).toHaveAttribute('data-active', 'false');
      await tvStatus.click();
      await expect(tvStatus).toHaveAttribute('data-state', 'live');
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId, {
          message: 'бейдж не вернул зал в эфир после снятия',
        })
        .toBe(hallId);

      // Геометрия не изменилась ни от кликов, ни от панорамы/перетаскивания:
      // в ведении она только рисуется.
      const after = await fetchRunScene(page, partyId, hallId);
      expect(JSON.stringify(after.primitives)).toBe(beforePrimitives);

      // Переключатель ведёт в редактирование мастерской без перезагрузки:
      // `mode=edit` и сцена остаются в адресе, сцена та же.
      await page.getByTestId('gm-workspace-mode-edit').click();
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Hall of the drowned',
      );
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/tables/${partyId}/gm` &&
          url.searchParams.get('mode') === 'edit' &&
          url.searchParams.get('scene') === hallId,
      );
    },
  );

  test(
    'desktop: переходы в редакторе — список, добавление, удаление и сцена без локации',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const partyId = run!.id;
      await prepare(context, { account: 'run', language: 'en' });
      await openApp(page, `/tables/${partyId}?tab=scenes&legacy=1`);
      const list = await runSceneList(page, partyId);
      const hallId = list.scenes.find(
        (s) => s.name === 'Hall of the drowned',
      )!.id;
      const campId = list.scenes.find(
        (s) => s.name === 'Camp by the river',
      )!.id;
      const corridorId = list.scenes.find(
        (s) => s.name === 'Collapsed corridor',
      )!.id;

      // Сцена общая с предыдущим сценарием: он добавляет PC Каэля, двигает
      // стража, меняет его HP/видимость и ход. Возвращаем токены и инициативу
      // к исходному сиду через API, иначе снимок редактора зависит от порядка
      // и исхода предыдущего теста.
      const hallBefore = await fetchRunScene(page, partyId, hallId);
      // Позы и инициатива сброса — из того же модуля, что сид: сценарий не
      // хранит копию координат и не разъедется с global-setup.
      const allowed = new Set(HALL_TOKEN_POSES.map((pose) => pose.label));
      const resetPose = new Map(
        HALL_TOKEN_POSES.map((pose) => [pose.label, pose]),
      );
      const seedTokens = hallBefore.tokens
        .filter((token) => allowed.has(token.label))
        .map((token) => {
          const pose = resetPose.get(token.label)!;
          return {
            ...token,
            x: pose.x,
            y: pose.y,
            visible: pose.visible,
            ...(pose.hp === null
              ? {}
              : {
                  manualVitals: { current: pose.hp[0], max: pose.hp[1] },
                }),
          };
        });
      const tokenId = (label: string) =>
        seedTokens.find((token) => token.label === label)!.id;
      const reset = await page.request.patch(
        `/api/parties/${partyId}/scenes/${hallId}`,
        {
          headers: { 'If-Match': `"${hallBefore.rev}"` },
          data: {
            tokens: seedTokens,
            initiative: {
              enabled: true,
              round: HALL_INITIATIVE_SEED.round,
              turnTokenId: tokenId(HALL_INITIATIVE_SEED.turnLabel),
              entries: HALL_INITIATIVE_SEED.entries.map((entry) => ({
                tokenId: tokenId(entry.label),
                value: entry.value,
              })),
            },
          },
        },
      );
      expect(reset.ok(), 'сброс сцены перед снимком редактора').toBe(true);

      // Глубокий вход `?scene=` сразу открывает редактор нужной сцены.
      await openApp(
        page,
        `/tables/${partyId}?tab=scenes&legacy=1&scene=${hallId}`,
      );
      const overlay = page.getByTestId('scene-editor-overlay');
      await expect(overlay).toBeVisible();
      await expect(overlay).toContainText('Hall of the drowned');
      await overlay.getByRole('tab', { name: 'Scene' }).click();

      const panel = page.getByTestId('scene-portals-panel');
      await expect(panel).toBeVisible();
      await expect(panel).toContainText('Transitions');
      await expect(page.getByTestId('scene-portal-row')).toHaveCount(2);
      const rows = page.getByTestId('scene-portal-row');
      await expect(rows.filter({ hasText: 'To the corridor' })).toContainText(
        'Collapsed corridor',
      );
      await expect(
        rows.filter({ hasText: 'To the east chamber' }),
      ).toContainText('East chamber');
      // Маркеры переходов видны и в редакторе (только как ориентир).
      await expect(overlay.getByTestId('scene-portal-marker')).toHaveCount(2);
      await page.getByTestId('scene-portals-panel').scrollIntoViewIfNeeded();

      const before = await fetchRunScene(page, partyId, hallId);
      const beforePrimitives = JSON.stringify(before.primitives);

      // Удаляем переход в восточную сцену.
      await rows
        .filter({ hasText: 'To the east chamber' })
        .getByRole('button', { name: 'Remove transition to “East chamber”' })
        .click();
      await expect(page.getByTestId('scene-portal-row')).toHaveCount(1);

      // Добавляем новый переход: цель — только сцена той же локации.
      await page.locator('#portal-target').click();
      await expect(
        page.getByRole('option', { name: 'East chamber' }),
      ).toBeVisible();
      await expect(
        page.getByRole('option', { name: 'Hall of the drowned' }),
      ).toHaveCount(0);
      await expect(
        page.getByRole('option', { name: 'Camp by the river' }),
      ).toHaveCount(0);
      await page.getByRole('option', { name: 'East chamber' }).click();
      await page.locator('#portal-x').fill('20.5');
      await page.locator('#portal-y').fill('13.5');
      await page.locator('#portal-label').fill('East door');
      await page.getByTestId('scene-portal-add').click();
      await expect(page.getByTestId('scene-portal-row')).toHaveCount(2);
      const added = page
        .getByTestId('scene-portal-row')
        .filter({ hasText: 'East door' });
      await expect(added).toContainText('East chamber');
      await expect(added).toContainText('20.5; 13.5');
      await expect(overlay.getByTestId('scene-portal-marker')).toHaveCount(2);
      await screenshotPage(page, 'scene-editor-portals-desktop-en.png', {
        maskAvatar: false,
      });

      // Обычное сохранение редактора (PATCH всей сцены) уносит переходы.
      await overlay.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByTestId('scene-save-state')).toHaveText('Saved');
      await expect
        .poll(async () => {
          const scene = await fetchRunScene(page, partyId, hallId);
          return scene.portals?.length;
        })
        .toBe(2);
      const saved = await fetchRunScene(page, partyId, hallId);
      expect(saved.portals).toHaveLength(2);
      const eastDoor = saved.portals!.find((p) => p.label === 'East door')!;
      expect(eastDoor.targetSceneId).toBe(
        list.scenes.find((s) => s.name === 'East chamber')!.id,
      );
      expect(eastDoor.x).toBe(20.5);
      expect(eastDoor.y).toBe(13.5);
      expect(eastDoor.id).toMatch(/^po_[0-9A-HJKMNP-TV-Z]{10}$/);
      expect(
        saved.portals!.filter((p) => p.targetSceneId === corridorId),
      ).toHaveLength(1);
      expect(
        saved.portals!.some((p) => p.targetSceneId === campId),
        'переход в сцену вне локации не должен сохраняться',
      ).toBe(false);
      expect(JSON.stringify(saved.primitives), 'геометрия не изменилась').toBe(
        beforePrimitives,
      );

      // Сцена без локации: секция «Переходы» недоступна, добавления нет.
      await openApp(
        page,
        `/tables/${partyId}?tab=scenes&legacy=1&scene=${campId}`,
      );
      await expect(overlay).toBeVisible();
      await expect(overlay).toContainText('Camp by the river');
      await overlay.getByRole('tab', { name: 'Scene' }).click();
      await expect(page.getByTestId('scene-portals-panel')).toContainText(
        'Transitions are available only for a scene inside a location.',
      );
      await expect(page.getByTestId('scene-portal-add')).toHaveCount(0);
      await expect(page.locator('#portal-target')).toHaveCount(0);
      await expect(overlay.getByTestId('scene-portal-marker')).toHaveCount(0);
    },
  );

  test(
    'desktop: ведение доступно только мастеру; посторонний получает «не найдено»',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const partyId = run!.id;

      // Игрок стола: понятный отказ с возвратом в стол.
      await openGmRun(page, context, partyId, { account: 'runPlayer' });
      const forbidden = page.getByTestId('gm-run-forbidden');
      await expect(forbidden).toBeVisible();
      await expect(forbidden).toContainText('GM only');
      await expect(forbidden).toContainText(
        'Running the game is available only to the table’s GM.',
      );
      await expect(page.getByTestId('gm-run')).toHaveCount(0);
      await expect(page.getByTestId('scene-canvas')).toHaveCount(0);
      await expect(
        forbidden.getByRole('link', { name: 'Back to table' }),
      ).toHaveAttribute('href', `/tables/${partyId}`);
      // Шапка, карточка и подвал — на одной shell-сетке 1152: шапка и подвал
      // начинаются на одной вертикали, карточка центрирована в ней.
      const shellGrid = await page.evaluate(() => {
        const box = (element: Element | null) => {
          if (!element) return null;
          const rect = element.getBoundingClientRect();
          return {
            left: rect.left,
            width: rect.width,
            center: rect.left + rect.width / 2,
          };
        };
        return {
          header: box(
            document.querySelector('[data-testid="app-header"] .header-inner'),
          ),
          footer: box(
            document.querySelector('[data-testid="site-footer"] > div'),
          ),
          card: box(document.querySelector('[data-testid="gm-run-forbidden"]')),
        };
      });
      expect(shellGrid.header, 'шапка на месте').not.toBeNull();
      expect(shellGrid.footer, 'подвал на месте').not.toBeNull();
      expect(shellGrid.card, 'карточка отказа на месте').not.toBeNull();
      expect(
        Math.abs(shellGrid.header!.left - shellGrid.footer!.left),
        'шапка и подвал начинаются на одной вертикали',
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(shellGrid.header!.width - shellGrid.footer!.width),
        'шапка и подвал одной ширины',
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(shellGrid.header!.center - shellGrid.card!.center),
        'карточка центрирована в shell',
      ).toBeLessThanOrEqual(1);
      expect(
        shellGrid.header!.width,
        'шапка ограничена shell, а не всей шириной окна',
      ).toBeLessThanOrEqual(1152 + 1);
      await expectNoRawI18nKeys(page, 'отказ ведения (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'отказ ведения: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'gm-run-forbidden-desktop-en.png');

      // Не участник стола: 404, как у несуществующего стола. Здесь не
      // `openApp`: 404-ответ опроса стола остаётся незакрытым потоком, и
      // `networkidle` не наступает — ждём сам экран «не найдено».
      await prepare(context, { account: 'canonical', language: 'en' });
      await page.goto(`/tables/${partyId}/gm`, {
        waitUntil: 'domcontentloaded',
      });
      const notFound = page.getByTestId('gm-run-not-found');
      await expect(notFound).toBeVisible();
      await expect(notFound).toContainText('Table not found');
      await expect(
        notFound.getByRole('link', { name: 'Back to tables' }),
      ).toHaveAttribute('href', '/tables');
    },
  );

  test(
    'desktop: битый переход не переключает сцену и не трогает ТВ',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const partyId = run!.id;
      await prepare(context, { account: 'run', language: 'en' });
      const list = await runSceneList(page, partyId);
      const hallId = list.scenes.find(
        (s) => s.name === 'Hall of the drowned',
      )!.id;
      const campId = list.scenes.find(
        (s) => s.name === 'Camp by the river',
      )!.id;

      // Подменяем GET зала: добавляем переход в сцену другой локации (сервер
      // такой не сохранит, но сцена могла устареть/прийти из старого файла).
      await page.route(
        `**/api/parties/${partyId}/scenes/${hallId}`,
        async (route) => {
          if (route.request().method() !== 'GET') {
            await route.continue();
            return;
          }
          const response = await route.fetch();
          const body = (await response.json()) as {
            scene: {
              portals?: Array<{
                id: string;
                targetSceneId: string;
                x: number;
                y: number;
                label?: string;
              }>;
            };
          };
          body.scene.portals = [
            ...(body.scene.portals ?? []),
            {
              id: 'po_00000000A1',
              targetSceneId: campId,
              x: 5,
              y: 9,
              label: 'Broken gate',
            },
          ];
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(body),
          });
        },
      );

      const activeCalls: string[] = [];
      page.on('request', (request) => {
        if (
          request.method() === 'PUT' &&
          request.url().includes('/active-scene')
        ) {
          activeCalls.push(request.postData() ?? '');
        }
      });

      await openGmRun(page, context, partyId);
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Hall of the drowned',
      );
      await expect(page.getByTestId('scene-portal-marker')).toHaveCount(3);
      await portalMarker(page, 'Broken gate').click();
      await expect(
        page.getByText('The transition leads to a scene of another location.', {
          exact: true,
        }),
      ).toBeVisible();
      await page.waitForTimeout(400);
      expect(
        activeCalls,
        'битый переход не должен вызывать PUT /active-scene',
      ).toEqual([]);
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Hall of the drowned',
      );
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId)
        .toBe(hallId);

      // Исправный переход рядом продолжает работать.
      await portalMarker(page, 'To the corridor').click();
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Collapsed corridor',
      );
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId)
        .not.toBe(hallId);
      expect(activeCalls).toHaveLength(1);
      await page.unroute(`**/api/parties/${partyId}/scenes/${hallId}`);
    },
  );
  test(
    'desktop: ГМ пушит вид ТВ; ТВ выбирает вручную, ГМ переопределяет',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const partyId = run!.id;
      await openGmRun(page, context, partyId);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      // Повтор после падения не должен унаследовать чужое переопределение.
      await page.request.put(`/api/parties/${partyId}/display-view`, {
        data: { view: null },
      });

      const tv = await context.newPage();
      await tv.setViewportSize({ width: 1920, height: 1080 });
      await openApp(tv, `/display/${run!.token}`);
      await expect(tv.getByTestId('diorama-svg')).toBeVisible();
      await expect(tv.getByTestId('display-view-group')).toBeVisible();

      // ТВ сам выбирает все три представления, пока ГМ не переопределил.
      await tv.getByTestId('display-view-flat').click();
      await expect(tv.getByTestId('display-scene')).toHaveAttribute(
        'data-view',
        'flat',
      );
      await tv.getByTestId('display-view-skew').click();
      await expect(tv.getByTestId('display-scene')).toHaveAttribute(
        'data-view',
        'skew',
      );
      await tv.getByTestId('display-view-diorama').click();
      await expect(tv.getByTestId('diorama-svg')).toBeVisible();

      // ГМ пушит плоскую карту; ТВ получает её опросом, его кнопки заблокированы.
      const gmSelect = page.getByTestId('gm-run-tv-view');
      await expect(gmSelect).toContainText('As on TV');
      await gmSelect.click();
      await page.getByRole('option', { name: 'Flat map' }).click();
      await expect(tv.getByTestId('display-screen')).toHaveAttribute(
        'data-map-view',
        'flat',
        { timeout: 15_000 },
      );
      await expect(tv.getByTestId('display-scene')).toHaveAttribute(
        'data-view',
        'flat',
      );
      await expect(tv.getByTestId('display-view-flat')).toBeDisabled();
      // Видимого бейджа «Chosen by the GM» нет: только обёртка с признаком
      // переопределения и подсказка в title/aria.
      const viewByGm = tv.getByTestId('display-view-by-gm');
      await expect(viewByGm).toHaveAttribute('data-overridden', 'true');
      await expect(viewByGm).toHaveAttribute(
        'title',
        'View selected by the GM — switching is locked',
      );
      await expect(viewByGm).not.toContainText('Chosen by the GM');
      await expect(viewByGm).not.toContainText(
        'View selected by the GM — switching is locked',
      );
      await expect(tv.getByTestId('display-view-flat')).toHaveAttribute(
        'title',
        'Chosen by the GM',
      );
      await expect(tv.getByTestId('display-view-flat')).toHaveAttribute(
        'aria-label',
        'Flat map — View selected by the GM — switching is locked',
      );

      // ГМ переопределяет на скос и на диораму в любой момент.
      await gmSelect.click();
      await page.getByRole('option', { name: 'Skew' }).click();
      await expect(tv.getByTestId('display-screen')).toHaveAttribute(
        'data-map-view',
        'skew',
        { timeout: 15_000 },
      );
      await gmSelect.click();
      await page.getByRole('option', { name: 'Diorama' }).click();
      await expect(tv.getByTestId('diorama-svg')).toBeVisible({
        timeout: 15_000,
      });

      // «Как на ТВ» снимает переопределение: ТВ возвращается к своему выбору
      // (последний локальный был «диорама»), кнопки снова активны.
      await gmSelect.click();
      await page.getByRole('option', { name: 'As on TV' }).click();
      await expect(tv.getByTestId('display-view-by-gm')).toHaveCount(0);
      await expect(tv.getByTestId('display-view-flat')).toBeEnabled();
      await expect(tv.getByTestId('diorama-svg')).toBeVisible();

      // ТВ вручную выбирает скос; ГМ снова переопределяет на плоскую карту;
      // снятие переопределения возвращает ТВ его локальный скос.
      await tv.getByTestId('display-view-skew').click();
      await expect(tv.getByTestId('display-scene')).toHaveAttribute(
        'data-view',
        'skew',
      );
      await gmSelect.click();
      await page.getByRole('option', { name: 'Flat map' }).click();
      await expect(tv.getByTestId('display-screen')).toHaveAttribute(
        'data-map-view',
        'flat',
        { timeout: 15_000 },
      );
      await gmSelect.click();
      await page.getByRole('option', { name: 'As on TV' }).click();
      await expect(tv.getByTestId('display-screen')).toHaveAttribute(
        'data-map-view',
        'skew',
        { timeout: 15_000 },
      );
      await expect(tv.getByTestId('display-scene')).toHaveAttribute(
        'data-view',
        'skew',
      );
      await tv.close();
    },
  );

  test(
    'слой сцены восстанавливается после листа',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const tablePathname = `/tables/${run!.id}`;

      // Стол ведения — единственный посеянный с PC-токеном в сцене: только у
      // него из редактора сцены есть «Открыть лист» в инспекторе токена.
      await prepare(context, { account: 'run', language: 'en' });
      await openApp(page, `${tablePathname}?tab=scenes&legacy=1`);
      await expect(page.getByTestId('scenes-library')).toBeVisible();

      // Открываем локацию: URL фиксирует слой (`chapter` + `location`).
      const locationCard = page
        .getByTestId('location-card')
        .filter({ hasText: 'Flooded crypt' })
        .first();
      await locationCard.getByTestId('location-open-button').click();
      await expect(page.getByTestId('location-overview')).toBeVisible();
      const overviewUrl = page.url();

      // Редактор сцены поверх обзора — не место: адрес слоя и параметры не
      // меняются, `scene=` не появляется.
      const sceneRow = page
        .getByTestId('location-scene-row')
        .filter({ hasText: 'Hall of the drowned' })
        .first();
      await sceneRow.getByTestId('location-scene-edit').click();
      const overlay = page.getByTestId('scene-editor-overlay');
      await expect(overlay).toBeVisible();
      expect(new URL(page.url()).searchParams.get('scene')).toBeNull();
      expect(page.url()).toBe(overviewUrl);

      // Выбираем PC-токен и открываем его read-only лист.
      const token = overlay.locator('[data-token-label="Mira Voss"]').first();
      await expect(token).toBeVisible();
      const box = await token.boundingBox();
      expect(box, 'токен PC виден в редакторе').not.toBeNull();
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await expect(overlay.getByText('Selected token')).toBeVisible();
      await overlay.getByRole('link', { name: 'Open sheet' }).click();
      await page.waitForURL(/\/tables\/[^/]+\/character\/[^/]+\/[^/]+/);

      // Back ведёт на слой, с которого открыли лист: локация и глава на месте,
      // параметра редактора нет.
      const back = page.getByRole('link', { name: 'Back', exact: true });
      const expectedBack = `${new URL(overviewUrl).pathname}${new URL(overviewUrl).search}`;
      await expect(back).toHaveAttribute('href', expectedBack);
      await back.click();
      await expect(page).toHaveURL(overviewUrl);
      await expect(page.getByTestId('location-overview')).toBeVisible();
      expect(new URL(page.url()).searchParams.get('location')).not.toBeNull();
      expect(new URL(page.url()).searchParams.get('scene')).toBeNull();
      // Редактор живёт вне истории: возврат восстанавливает слой, а не
      // локальный оверлей (для мастера это `?tab=scenes&legacy=1&location=...`).
      await expect(page.getByTestId('scene-editor-overlay')).toHaveCount(0);
    },
  );
  test(
    'desktop: Back возвращает стол с той же вкладкой и слоем, холодный вход — в обзор',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const partyId = run!.id;
      const tablePathname = `/tables/${partyId}`;

      // Ведение открыто со вкладки «Персонажи»: Back возвращает её, а не
      // вкладку «Сцены» и не список столов.
      await prepare(context, { account: 'run', language: 'en' });
      await openApp(page, `${tablePathname}?tab=characters`);
      await expect(page.getByTestId('tab-characters')).toHaveAttribute(
        'data-state',
        'active',
      );
      await page.getByTestId('table-run').click();
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/tables/${partyId}/gm` &&
          url.searchParams.get('scene') !== null,
      );
      await page.getByTestId('gm-run-back').click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === tablePathname &&
          url.searchParams.get('tab') === 'characters',
      );
      await expect(page.getByTestId('tab-characters')).toHaveAttribute(
        'data-state',
        'active',
      );
      await expect(page.getByTestId('gm-run')).toHaveCount(0);
      // После возврата стрелка стола ведёт к родителю `/tables` (холодный
      // вход), а не «вперёд» обратно в ведение.
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveAttribute('href', '/tables');

      // Браузерная «назад» ведёт туда же, куда кнопка ведения.
      await page.getByTestId('table-run').click();
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === tablePathname &&
          url.searchParams.get('tab') === 'characters',
      );
      await expect(page.getByTestId('tab-characters')).toHaveAttribute(
        'data-state',
        'active',
      );

      // Слой сцены: «Вести игру» из редактора кладёт `?scene=`, который
      // остаётся постоянной частью адреса; Back возвращает слой под
      // редактором (обзор локации), а стрелка стола на нём ведёт в
      // библиотеку, не «вперёд» в ведение.
      await openApp(page, `${tablePathname}?tab=scenes&legacy=1`);
      await expect(page.getByTestId('scenes-library')).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('chapter') !== null)
        .toBe(true);
      const libraryUrl = page.url();
      await page
        .getByTestId('location-card')
        .filter({ hasText: 'Flooded crypt' })
        .first()
        .getByTestId('location-open-button')
        .click();
      await expect(page.getByTestId('location-overview')).toBeVisible();
      const overviewUrl = page.url();
      await page
        .getByTestId('location-scene-row')
        .filter({ hasText: 'Hall of the drowned' })
        .first()
        .getByTestId('location-scene-edit')
        .click();
      const overlay = page.getByTestId('scene-editor-overlay');
      await expect(overlay).toBeVisible();
      await overlay.getByTestId('scene-editor-run').click();
      await expect(page.getByTestId('gm-run')).toBeVisible();
      // `?scene=` остаётся в адресе: это место, а не одноразовый вход.
      await expect
        .poll(() => new URL(page.url()).searchParams.get('scene'))
        .not.toBeNull();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/tables/${partyId}/gm` &&
          url.searchParams.get('scene') !== null,
      );
      await page.getByTestId('gm-run-back').click();
      await expect(page).toHaveURL(overviewUrl);
      await expect(page.getByTestId('location-overview')).toBeVisible();
      const expectedLibraryHref = `${new URL(libraryUrl).pathname}${new URL(libraryUrl).search}`;
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveAttribute('href', expectedLibraryHref);

      // Холодный вход в ведение: предыдущего места нет — Back заменяет запись
      // на обзор стола; стрелка стола ведёт к родителю `/tables`, а не в run.
      await openApp(page, `${tablePathname}/gm`);
      await expect(page.getByTestId('gm-run')).toBeVisible();
      await page.getByTestId('gm-run-back').click();
      await expect(page).toHaveURL(new RegExp(`${tablePathname}$`));
      await expect(
        page.getByRole('heading', { name: 'The Sunken Vault', level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveAttribute('href', '/tables');
      await expect(page.getByTestId('gm-run')).toHaveCount(0);
    },
  );
});

test.describe('экран ведения (телефон)', () => {
  test(
    'phone: только чтение — без drag, правок, добавления и перехода',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const run = getRunParty();
      test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
      const partyId = run!.id;

      await openGmRun(page, context, partyId);
      const root = page.getByTestId('gm-run');
      await expect(root).toBeVisible();
      await expect(root).toHaveAttribute('data-layout', 'readonly');
      await expect(page.getByTestId('gm-run-mobile-readonly')).toContainText(
        'view-only',
      );
      const mobileSceneName = page.getByTestId('gm-run-scene-name');
      await expect(mobileSceneName).toHaveText('Hall of the drowned');
      // На 412 шапка остаётся однострочной: полное имя доступно в title,
      // дублирующей плашки эфира нет.
      await expect(mobileSceneName).toHaveAttribute(
        'title',
        'Hall of the drowned',
      );
      await expect(page.getByTestId('gm-run-on-tv')).toHaveCount(0);
      await expect(page.getByTestId('scene-canvas')).toHaveAttribute(
        'data-run-mode',
        'true',
      );

      // Ни редактирования, ни добавления, ни списка сцен/панели токенов.
      await expect(page.getByTestId('gm-run-edit-scene')).toHaveCount(0);
      await expect(page.getByTestId('gm-run-add-player')).toHaveCount(0);
      await expect(page.getByTestId('gm-run-undo')).toHaveCount(0);
      await expect(page.getByTestId('gm-run-token-panel')).toHaveCount(0);
      await expect(page.getByTestId('gm-run-scenes')).toHaveCount(0);
      await expect(page.getByTestId('gm-run-token-editor')).toHaveCount(0);
      await expect(page.getByTestId('gm-run-zoom')).toHaveCount(0);

      // Токены видны только списком для чтения; скрытый шаман помечен.
      const readonlyTokens = page.getByTestId('gm-run-readonly-tokens');
      await expect(readonlyTokens).toContainText('Mira Voss');
      await expect(readonlyTokens).toContainText('Drowned guard');
      await expect(
        readonlyTokens.locator('li').filter({ hasText: 'Shaman' }),
      ).toContainText('Hidden');

      await expectNoRawI18nKeys(page, 'ведение на телефоне (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ведение на телефоне: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'gm-run-mobile-en.png', {
        maskAvatar: false,
      });

      // Тап по токену и по маркеру перехода ничего не меняет: канвас
      // выключен, маркеры не интерактивны, серверная сцена прежняя.
      const list = await runSceneList(page, partyId);
      const hallId = list.scenes.find(
        (s) => s.name === 'Hall of the drowned',
      )!.id;
      const before = await fetchRunScene(page, partyId, hallId);
      const box = await page
        .locator(
          '[data-testid="scene-canvas"] [data-token-label="Drowned guard"]',
        )
        .first()
        .locator('circle')
        .first()
        .boundingBox();
      expect(box).not.toBeNull();
      await page.touchscreen.tap(
        box!.x + box!.width / 2,
        box!.y + box!.height / 2,
      );
      await expect(page.getByTestId('token-selection')).toHaveCount(0);
      const marker = await page
        .getByTestId('scene-portal-marker')
        .filter({ hasText: 'To the corridor' })
        .boundingBox();
      expect(marker).not.toBeNull();
      await page.touchscreen.tap(
        marker!.x + marker!.width / 2,
        marker!.y + marker!.height / 2,
      );
      await page.waitForTimeout(400);
      await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
        'Hall of the drowned',
      );
      await expect
        .poll(async () => (await runSceneList(page, partyId)).activeSceneId)
        .toBe(hallId);
      const after = await fetchRunScene(page, partyId, hallId);
      const tokenShape = (token: RunSceneToken) => ({
        id: token.id,
        x: token.x,
        y: token.y,
        visible: token.visible,
        showHp: token.showHp,
        manualVitals: token.manualVitals,
      });
      expect(after.tokens.map(tokenShape)).toEqual(
        before.tokens.map(tokenShape),
      );
    },
  );
});

test(
  'desktop: старый /run редиректит в /gm с сохранением query',
  { tag: ['@fast', '@desktop'] },
  async ({ page, context }) => {
    const run = getRunParty();
    test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
    const partyId = run!.id;
    await prepare(context, { account: 'run', language: 'en' });
    const list = await runSceneList(page, partyId);
    const sceneId = list.activeSceneId ?? list.scenes[0]?.id ?? null;
    expect(sceneId, 'у стола ведения есть сцена').not.toBeNull();

    await page.goto(`/tables/${partyId}/run?scene=${sceneId}&probe=keep`);
    await expect(page.getByTestId('gm-run')).toBeVisible();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `/tables/${partyId}/gm` &&
        url.searchParams.get('scene') === sceneId &&
        url.searchParams.get('probe') === 'keep',
    );
  },
);
