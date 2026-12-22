import { expect, test } from '@playwright/test';

import { TG_POINT } from '../support/scene-token-groups-visual';
import { blockingViolations } from './axe';
import { expectPanelOpenToolbarUsable } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  clickWorld,
  expectTokenMenuTriggerClear,
  openTokenGroupEditor,
  seedTokenGroupScenes,
  selectedTokenRings,
} from './scene-token-groups-helpers';

/**
 * ─── LANDMARK: SCENE TOKEN GROUPS TABLET ──────────────────────────────────
 * Планшетный кадр групп токенов (G2): редактор 1024×768, клик по участнику
 * выбирает группу, инспектор — вторая колонка 340 px с подсказкой
 * «Group (2)» и действиями группировки (тулбар остаётся доступен); кнопка
 * «⋯» не перекрывает соседний токен; горизонтального overflow нет.
 */

test.describe('группы токенов (G2, планшет)', () => {
  test('tablet: группа выбрана, панель свойств показывает состав и действия', async ({
    page,
    context,
  }) => {
    const { partyId } = await seedTokenGroupScenes(page, context);
    await openTokenGroupEditor(page, partyId);

    await clickWorld(page, TG_POINT.t1);
    await expect(selectedTokenRings(page)).toHaveCount(2);
    const toggle = page.getByTestId('scene-editor-properties-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = page.getByTestId('scene-properties-panel');
    await expect(panel).toBeVisible();
    await expectPanelOpenToolbarUsable(page);
    await expect(panel.getByTestId('scene-token-group-hint')).toHaveText(
      'Group (2)',
    );
    await expect(page.getByTestId('scene-group-apply')).toBeDisabled();
    await expect(page.getByTestId('scene-ungroup-apply')).toBeEnabled();
    await expect(page.getByTestId('scene-resize-handle')).toHaveCount(0);
    await expect(page.getByTestId('scene-rotate-handle')).toHaveCount(0);
    expect(
      await blockingViolations(page),
      'планшет: группа токенов, axe serious/critical',
    ).toEqual([]);
    await expectNoRawI18nKeys(page, 'группа токенов (tablet, en)');
    await expectNoHorizontalOverflow(page);
    // Кнопка «⋯» (40×40 на планшете) не перекрывает соседний токен Raker.
    await expectTokenMenuTriggerClear(page);
    await screenshotPage(page, 'scene-token-groups-tablet-en.png', {
      maskAvatar: false,
      maxDiffPixelRatio: 0.02,
    });
  });
});
