import { expect, test } from '@playwright/test';

import {
  TG_GROUP_ID,
  TG_IDS,
  TG_POINT,
  TG_POS,
} from '../support/scene-token-groups-visual';
import { blockingViolations } from './axe';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  clickWorld,
  dragWorld,
  expectTokenMenuTriggerClear,
  openTokenGroupEditor,
  readTokenGroupScene,
  saveSceneEditor,
  seedTokenGroupScenes,
  selectedTokenRings,
} from './scene-token-groups-helpers';

/**
 * ─── LANDMARK: SCENE TOKEN GROUPS VISUAL SCENARIO ─────────────────────────
 * Группы токенов (G2, v10) в редакторе на временной сцене «Token groups
 * workshop»: T1+T2 в группе (PC с ручными HP), T3/T4 вне групп, два
 * прямоугольника. Сценарий: клик по одиночному токену выбирает группу
 * («Group (2)» во второй строке и инспекторе, без resize/rotate-ручек),
 * Ctrl+клик — одиночный (состав группы в инспекторе), «Выбрать группу» из
 * меню, Ctrl+G для пары T3/T4, групповой drag к правому краю с общим
 * клэмпом (оба сдвигаются на +18, формация не сплющивается; одно сохранение),
 * смешанный выбор — подсказка и выключенная группировка. PNG — отдельным
 * коммитом; демо-стол не трогается.
 */

test.describe('группы токенов (G2)', () => {
  test(
    'desktop: выбор группы, Ctrl/Alt, меню, Ctrl+G, drag и mixed',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, sceneId } = await seedTokenGroupScenes(page, context);
      await openTokenGroupEditor(page, partyId);

      // 1. Обычный клик по одиночному участнику — вся группа.
      await clickWorld(page, TG_POINT.t1);
      await expect(selectedTokenRings(page)).toHaveCount(2);
      const toolbar = page.getByTestId('scene-toolbar-context');
      const panel = page.getByTestId('scene-properties-panel');
      await expect(toolbar.getByTestId('scene-token-group-hint')).toHaveText(
        'Group (2)',
      );
      await expect(panel.getByTestId('scene-token-group-hint')).toHaveText(
        'Group (2)',
      );
      await expect(page.getByTestId('scene-group-apply')).toBeDisabled();
      await expect(page.getByTestId('scene-ungroup-apply')).toBeEnabled();
      await expect(page.getByTestId('scene-resize-handle')).toHaveCount(0);
      await expect(page.getByTestId('scene-rotate-handle')).toHaveCount(0);
      expect(
        await blockingViolations(page),
        'группа токенов выбрана: axe serious/critical',
      ).toEqual([]);
      await expectNoRawI18nKeys(page, 'группа токенов (en)');
      await expectNoHorizontalOverflow(page);
      await expectTokenMenuTriggerClear(page);
      await screenshotPage(page, 'scene-token-groups-selected-desktop-en.png', {
        maskAvatar: false,
      });

      // 2. Ctrl+клик — только один токен; инспектор показывает состав группы.
      await clickWorld(page, TG_POINT.t1, 'Control');
      await expect(selectedTokenRings(page)).toHaveCount(1);
      await expect(page.getByTestId('token-group-info')).toBeVisible();
      await expect(page.getByTestId('token-group-info')).toContainText(
        'Group (2)',
      );
      await expect(page.getByTestId('token-group-members')).toContainText(
        'Mira',
      );
      await expect(page.getByTestId('token-group-select')).toBeEnabled();
      await expect(toolbar.getByTestId('scene-token-group-hint')).toHaveText(
        'Group (2)',
      );
      await expectTokenMenuTriggerClear(page);
      await screenshotPage(page, 'scene-token-groups-single-desktop-en.png', {
        maskAvatar: false,
      });

      // 3. «Выбрать группу» из меню `⋯` расширяет одиночный токен до группы.
      await page.getByTestId('scene-context-menu-trigger').click();
      await expect(page.getByTestId('scene-context-menu')).toBeVisible();
      const selectGroup = page.getByTestId('scene-context-menu-select-group');
      await expect(selectGroup).toBeEnabled();
      await screenshotPage(page, 'scene-token-groups-menu-desktop-en.png', {
        maskAvatar: false,
      });
      await selectGroup.click();
      await expect(selectedTokenRings(page)).toHaveCount(2);

      // 4. Ctrl+G группирует T3+T4.
      await clickWorld(page, TG_POINT.t3);
      await expect(selectedTokenRings(page)).toHaveCount(1);
      await clickWorld(page, TG_POINT.t4, 'Shift');
      await expect(selectedTokenRings(page)).toHaveCount(2);
      await page.keyboard.press('Control+g');
      await expect(toolbar.getByTestId('scene-token-group-hint')).toHaveText(
        'Group (2)',
      );
      await expect(page.getByTestId('scene-ungroup-apply')).toBeEnabled();

      // 5. Групповой drag T1+T2 к правому краю: общий клэмп +18 клеток.
      await clickWorld(page, TG_POINT.empty);
      await expect(selectedTokenRings(page)).toHaveCount(0);
      await clickWorld(page, TG_POINT.t1);
      await expect(selectedTokenRings(page)).toHaveCount(2);
      await dragWorld(page, TG_POINT.t1, { x: 23.5, y: 2.5 });
      await saveSceneEditor(page);
      const saved = await readTokenGroupScene(page, partyId, sceneId);
      const byId = Object.fromEntries(
        saved.tokens.map((token) => [token.id, token]),
      );
      expect(byId[TG_IDS.t1]).toMatchObject(TG_POS.movedT1);
      expect(byId[TG_IDS.t2]).toMatchObject(TG_POS.movedT2);
      expect(byId[TG_IDS.t3]).toMatchObject(TG_POS.t3);
      expect(byId[TG_IDS.t4]).toMatchObject(TG_POS.t4);
      expect(byId[TG_IDS.t1].groupId).toBe(TG_GROUP_ID);
      expect(byId[TG_IDS.t2].groupId).toBe(TG_GROUP_ID);
      expect(byId[TG_IDS.t3].groupId).toMatch(/^grp_/);
      expect(byId[TG_IDS.t3].groupId).not.toBe(TG_GROUP_ID);
      expect(byId[TG_IDS.t4].groupId).toBe(byId[TG_IDS.t3].groupId);

      // 6. Смешанный выбор (группа T3+T4 + прямоугольник): отказ с подсказкой.
      await clickWorld(page, TG_POINT.t3);
      await expect(selectedTokenRings(page)).toHaveCount(2);
      await clickWorld(page, TG_POINT.rectA, 'Shift');
      await expect(toolbar.getByTestId('scene-group-mixed-hint')).toContainText(
        'cannot mix',
      );
      await expect(panel.getByTestId('scene-group-mixed-hint')).toBeVisible();
      await expect(page.getByTestId('scene-group-selection')).toBeDisabled();
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'смешанный выбор: axe serious/critical',
      ).toEqual([]);
      await expectTokenMenuTriggerClear(page);
      await screenshotPage(page, 'scene-token-groups-mixed-desktop-en.png', {
        maskAvatar: false,
      });
    },
  );
});
