import { expect, test } from '@playwright/test';

import { G5_GRID, G5_IDS } from '../support/scene-g5-fixtures';
import { blockingViolations } from './axe';
import { sceneWorldToClient } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  clickLayerRow,
  closeEditor,
  editorOverlay,
  expectLayerOrder,
  G5_INITIAL_LAYER_KEYS,
  layerGroup,
  layerKeys,
  layerRow,
  layerTokens,
  openEditorTab,
  openG5Editor,
  seedG5Party,
} from './scene-g5-helpers';

/**
 * ─── LANDMARK: SCENE LAYERS VISUAL SCENARIO ───────────────────────────────
 * Панель слоёв (G5.1) на временной сцене «Layers workshop»: плоский список
 * сверху вниз (метка, эллипс, группа стен, пол), токены отдельной секцией,
 * выбор строки ↔ выделение на канвасе, Ctrl/Shift-мультивыбор, клавиатура
 * (стрелки/Home/End/±/Alt-стрелки/Enter), перемещение блоков и копирование/
 * вставка. Группа двигается как один блок; участники остаются рядом.
 *
 * Данные фикстуры PATCH-ятся в отдельный временный стол; общие эталоны и
 * демо-стол не трогаются. PNG (`scene-layers-desktop-en.png`,
 * `scene-layers-tablet-en.png`) обновляются отдельным коммитом.
 */
const labelKey = `sp:${G5_IDS.label}`;
const ellipseKey = `sp:${G5_IDS.ellipse}`;
const groupKey = `grp:${G5_IDS.group}`;
const southKey = `sp:${G5_IDS.southWall}`;
const northKey = `sp:${G5_IDS.northWall}`;
const floorKey = `sp:${G5_IDS.floor}`;
const hiddenTokenKey = `tk:${G5_IDS.hiddenToken}`;
const enemyTokenKey = `tk:${G5_IDS.enemyToken}`;
const pcTokenKey = `tk:${G5_IDS.pcToken}`;

test.describe('панель слоёв сцены (G5.1)', () => {
  test(
    'desktop: список, группа, выбор↔канвас, мультивыбор, клавиатура и буфер',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await seedG5Party(page, context);
      await openG5Editor(page, partyId);
      await openEditorTab(page, 'Layers');

      const panel = page.getByTestId('scene-layers-panel');
      await expect(panel).toBeVisible();
      await expect(page.getByTestId('scene-layers-objects-count')).toHaveText(
        '5/300',
      );
      await expect(page.getByTestId('scene-layers-tokens-count')).toHaveText(
        '3/64',
      );
      await expectLayerOrder(page, G5_INITIAL_LAYER_KEYS);
      await expect(
        page.getByTestId('scene-layer-row').filter({ hasText: 'Altar' }),
      ).toContainText('Altar · Label');
      await expect(layerGroup(page)).toContainText('Group (2)');
      await expect(layerTokens(page)).toHaveCount(3);
      await expect(layerTokens(page).first()).toContainText('Hidden scout');

      // Группа: клик по заголовку выбирает обе стены, участники видны.
      await clickLayerRow(page, groupKey);
      await expect(layerGroup(page)).toHaveAttribute('aria-selected', 'true');
      await expect(layerRow(page, southKey)).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(layerRow(page, northKey)).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(page.getByTestId('scene-transform-overlay')).toBeVisible();
      await expectNoRawI18nKeys(page, 'панель слоёв (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'вкладка «Слои»: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-layers-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // Выбор с канваса: клик по полу снимает группу и подсвечивает строку.
      const floorPoint = await sceneWorldToClient(page, G5_GRID, {
        x: 11,
        y: 7,
      });
      await page.mouse.click(floorPoint.x, floorPoint.y);
      await expect(layerRow(page, floorKey)).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(layerGroup(page)).toHaveAttribute('aria-selected', 'false');
      await expect(page.getByTestId('scene-transform-overlay')).toBeVisible();

      // Ctrl+клик: пол + метка; у множественного выбора рамки трансформа нет.
      await clickLayerRow(page, labelKey, ['Control']);
      await expect(layerRow(page, floorKey)).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(layerRow(page, labelKey)).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(page.getByTestId('scene-transform-overlay')).toHaveCount(0);
      await expect(
        page.locator('[data-testid="primitive-selection"]'),
      ).toHaveCount(2);

      // Shift+клик: диапазон от пола до метки берёт группу целиком.
      await clickLayerRow(page, floorKey);
      await clickLayerRow(page, labelKey, ['Shift']);
      await expect(
        page.locator('[data-testid="scene-layer-row"][aria-selected="true"]'),
      ).toHaveCount(5);
      await expect(layerGroup(page)).toHaveAttribute('aria-selected', 'true');
      await expect(
        page.locator('[data-testid="primitive-selection"]'),
      ).toHaveCount(5);

      // Токен: выбор строки даёт token-selection на канвасе.
      await clickLayerRow(page, pcTokenKey);
      await expect(page.locator('[data-testid="token-selection"]')).toHaveCount(
        1,
      );
      await expect(page.getByTestId('scene-transform-overlay')).toHaveCount(0);
      await expect(layerRow(page, pcTokenKey)).toBeFocused();

      // Клавиатура: Home/End/стрелки водят выбор, + и − двигают токен.
      // Home ведёт к верхней строке — метке Altar (не к блоку группы).
      await page.keyboard.press('Home');
      await expect(layerRow(page, labelKey)).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(layerRow(page, labelKey)).toBeFocused();
      await page.keyboard.press('End');
      await expect(layerRow(page, pcTokenKey)).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(layerRow(page, pcTokenKey)).toBeFocused();
      await page.keyboard.press('Shift+Equal');
      await expect
        .poll(() =>
          layerTokens(page).evaluateAll((elements) =>
            elements.map((element) => element.getAttribute('data-token-id')),
          ),
        )
        .toEqual([G5_IDS.hiddenToken, G5_IDS.pcToken, G5_IDS.enemyToken]);
      await page.keyboard.press('Minus');
      await expect
        .poll(() =>
          layerTokens(page).evaluateAll((elements) =>
            elements.map((element) => element.getAttribute('data-token-id')),
          ),
        )
        .toEqual([G5_IDS.hiddenToken, G5_IDS.enemyToken, G5_IDS.pcToken]);

      // Enter на группе сворачивает участников, ArrowRight разворачивает.
      await layerGroup(page).focus();
      await page.keyboard.press('Enter');
      await expect(layerGroup(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(layerRow(page, southKey)).toHaveCount(0);
      await page.keyboard.press('ArrowRight');
      await expect(layerGroup(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(layerRow(page, southKey)).toBeVisible();

      // Копирование и вставка кнопками: копия пола встаёт в конец и выделяется.
      await clickLayerRow(page, floorKey);
      await expect(page.getByTestId('scene-copy-selection')).toBeEnabled();
      await page.getByTestId('scene-copy-selection').click();
      const rowsBefore = await page.getByTestId('scene-layer-row').count();
      await page.getByTestId('scene-paste-selection').click();
      await expect(page.getByTestId('scene-layer-row')).toHaveCount(
        rowsBefore + 1,
      );
      await expect(
        page.locator('[data-testid="scene-layer-row"][aria-selected="true"]'),
      ).toHaveCount(1);
      await expect(
        page.locator('[data-testid="scene-layer-row"][aria-selected="true"]'),
      ).toContainText('Hall');

      // Ctrl+C/Ctrl+V на строке метки: ещё одна копия, выделение — новая метка.
      await clickLayerRow(page, labelKey);
      await page.keyboard.press('Control+C');
      await page.keyboard.press('Control+V');
      await expect(page.getByTestId('scene-layer-row')).toHaveCount(
        rowsBefore + 2,
      );
      await expect(
        page.locator('[data-testid="scene-layer-row"][aria-selected="true"]'),
      ).toContainText('Altar');

      await expectNoHorizontalOverflow(page);
      await closeEditor(page);
      await expect(editorOverlay(page)).toHaveCount(0);
    },
  );

  test(
    'desktop: перемещение блоков — ±, в начало/конец и Alt-стрелки',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await seedG5Party(page, context);
      await openG5Editor(page, partyId);
      await openEditorTab(page, 'Layers');

      // Пол перескакивает весь блок группы за один шаг.
      await clickLayerRow(page, floorKey);
      await layerRow(page, floorKey)
        .getByTestId('scene-layer-move-forward')
        .click();
      await expectLayerOrder(page, [
        labelKey,
        ellipseKey,
        floorKey,
        groupKey,
        southKey,
        northKey,
        hiddenTokenKey,
        enemyTokenKey,
        pcTokenKey,
      ]);

      // Группа — на передний план: участники остаются рядом, порядок сохранён.
      await layerRow(page, groupKey)
        .getByTestId('scene-layer-move-front')
        .click();
      await expectLayerOrder(page, [
        groupKey,
        southKey,
        northKey,
        labelKey,
        ellipseKey,
        floorKey,
        hiddenTokenKey,
        enemyTokenKey,
        pcTokenKey,
      ]);
      await expect(layerGroup(page)).toHaveAttribute('aria-selected', 'true');

      // Края: у верхней строки «вперёд» и «в начало» выключены.
      await expect(
        layerRow(page, groupKey).getByTestId('scene-layer-move-forward'),
      ).toBeDisabled();
      await expect(
        layerRow(page, groupKey).getByTestId('scene-layer-move-front'),
      ).toBeDisabled();
      await expect(
        layerRow(page, pcTokenKey).getByTestId('scene-layer-move-backward'),
      ).toBeDisabled();

      // Токен Raider — вперёд: он поднимается над скрытым дозорным.
      await clickLayerRow(page, enemyTokenKey);
      await layerRow(page, enemyTokenKey)
        .getByTestId('scene-layer-move-forward')
        .click();
      await expect
        .poll(() =>
          layerTokens(page).evaluateAll((elements) =>
            elements.map((element) => element.getAttribute('data-token-id')),
          ),
        )
        .toEqual([G5_IDS.enemyToken, G5_IDS.hiddenToken, G5_IDS.pcToken]);
      await expect(layerRow(page, enemyTokenKey)).toHaveAttribute(
        'aria-selected',
        'true',
      );

      // Alt+Shift+стрелка вниз: выбранная метка уходит на задний план.
      await clickLayerRow(page, labelKey);
      await expect(layerRow(page, labelKey)).toBeFocused();
      await page.keyboard.press('Alt+Shift+ArrowDown');
      await expect
        .poll(async () => {
          const keys = await layerKeys(page);
          return keys.slice(0, 6);
        })
        .toEqual([
          groupKey,
          southKey,
          northKey,
          ellipseKey,
          floorKey,
          labelKey,
        ]);

      // Alt+стрелка вверх: метка возвращается на один блок вперёд.
      await expect(layerRow(page, labelKey)).toBeFocused();
      await page.keyboard.press('Alt+ArrowUp');
      await expect
        .poll(async () => {
          const keys = await layerKeys(page);
          return keys.slice(0, 6);
        })
        .toEqual([
          groupKey,
          southKey,
          northKey,
          ellipseKey,
          labelKey,
          floorKey,
        ]);
    },
  );
});
