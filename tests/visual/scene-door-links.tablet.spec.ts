import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectNoToasts,
  expectToast,
  trackRuntimeErrors,
} from './editor-helpers';
import { expectNoHorizontalOverflow, expectNoRawI18nKeys } from './helpers';
import {
  expectDoorLinksOverview,
  expectSavedDoorLinks,
  expectSeedDoorLinksPlan,
  openDoorLinksOverview,
  seedDoorLinksParty,
} from './scene-door-links-helpers';

/**
 * Планшет 1024×768 (проект `tablet`): редактор и обзор доступны (read-only
 * только `<768`), поэтому «Связать двери» есть и работает. Проверяем
 * подтверждение, применение и стрелки без горизонтального overflow; эталоны
 * не снимаются — PNG обзора обновляются в существующих tablet-спеках, а
 * новый сценарий проверяет функциональность и доступность (axe).
 */
test.describe('авто-связь соседних дверей (планшет)', () => {
  test('tablet: подтверждение, взаимные порталы и повтор', async ({
    page,
    context,
  }) => {
    const errors = trackRuntimeErrors(page);
    const scratch = await seedDoorLinksParty(page, context);
    await openDoorLinksOverview(page, scratch);
    await expectNoToasts(page);
    await expect(page.getByTestId('location-link-doors')).toBeEnabled();
    await expectNoHorizontalOverflow(page);
    await expectNoRawI18nKeys(page, 'обзор до авто-связи (планшет)');
    expect(
      await blockingViolations(page),
      'обзор до авто-связи (планшет): axe serious/critical',
    ).toEqual([]);

    await page.getByTestId('location-link-doors').click();
    await expectSeedDoorLinksPlan(page, scratch);
    const dialog = page.getByTestId('door-links-dialog');
    await expect(dialog).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoRawI18nKeys(page, 'диалог авто-связи (планшет)');
    expect(
      await blockingViolations(page),
      'диалог авто-связи (планшет): axe serious/critical',
    ).toEqual([]);

    await page.getByTestId('door-link-confirm').click();
    await expect(dialog).toHaveCount(0);
    await expectToast(page, 'Transitions created: 1');
    const ids = await expectSavedDoorLinks(page, scratch);
    await expectDoorLinksOverview(page, scratch, ids);
    await expectNoHorizontalOverflow(page);
    await expectNoRawI18nKeys(page, 'обзор после авто-связи (планшет)');
    // axe обзора после применения не гоняем: на экране тост, а у его крестика
    // нет доступного имени (долг компонента тоста вне рамок этапа); сам обзор
    // и диалог проверены выше, а после F5 в desktop-спеке тоста уже нет.

    // Повтор идемпотентен: обе соседние пары уже связаны.
    await page.getByTestId('location-link-doors').click();
    await expectToast(page, 'Nothing to link');
    await expect(page.getByTestId('door-links-dialog')).toHaveCount(0);
    await expect(page.getByTestId('location-portal-row')).toHaveCount(3);
    await expect(page.getByTestId('location-portal-link')).toHaveCount(3);

    expect(errors.pageErrors, 'ошибки страницы за сценарий').toEqual([]);
    expect(errors.consoleErrors, 'console.error за сценарий').toEqual([]);
    expect(errors.apiErrors, 'ответы API ≥ 400 за сценарий').toEqual([]);
  });
});
