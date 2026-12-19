import { expect, test } from '@playwright/test';

import {
  G5_SCENE_NAME,
  G5_USER_TEMPLATE_ID,
} from '../support/scene-g5-fixtures';
import { blockingViolations } from './axe';
import { expectToast, openScratchScenesTab } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  closeEditor,
  listPartyScenes,
  openCreateDialog,
  openEditorTab,
  openG5Editor,
  openG5Location,
  readSceneRecord,
  seedG5Party,
  seedUserTemplateInBrowser,
  submitCreateDialog,
  userTemplateTile,
} from './scene-g5-helpers';

/**
 * ─── LANDMARK: SCENE TEMPLATES VISUAL SCENARIO ────────────────────────────
 * Шаблоны и дубликат сцены (G5.3) на временном столе: диалог создания с
 * встроенными пресетами и пользовательским шаблоном с устройства (пометка
 * «On this device», удаление), создание сцены из «Комнаты» и из шаблона
 * (содержимое PATCH-ем), наследование клетки/фона локации, недоступность
 * шаблонов, не влезающих в холст, «Сохранить как шаблон» и дублирование
 * сцены в ту же главу/локацию без порталов.
 *
 * PNG (`scene-templates-desktop-en.png`, `scene-template-save-desktop-en.png`,
 * `scene-duplicate-desktop-en.png`, `scene-templates-tablet-en.png`)
 * обновляются отдельным коммитом.
 */
test.describe('шаблоны и дубликат сцены (G5.3)', () => {
  test(
    'desktop: создание из встроенного и пользовательского шаблонов',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, chapterId } = await seedG5Party(page, context);
      await seedUserTemplateInBrowser(page, partyId);
      await openScratchScenesTab(page, partyId);
      await openCreateDialog(page, 'library');

      const dialog = page.getByTestId('scene-create-dialog');
      await expect(page.getByTestId('scene-template-empty')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      for (const id of ['room', 'corridor', 'arena', 'camp']) {
        await expect(page.getByTestId(`scene-template-${id}`)).toBeEnabled();
      }
      await expect(userTemplateTile(page)).toContainText('Saved hall');
      await expect(userTemplateTile(page)).toContainText(
        'From the last session',
      );
      await expect(userTemplateTile(page)).toContainText('On this device');
      await expect(page.getByTestId('scene-template-local-hint')).toContainText(
        'stored only in this browser',
      );
      await expectNoRawI18nKeys(page, 'диалог создания (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'диалог создания: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-templates-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // «Комната»: размер/фон/фактура из пресета, пресеты размера выключены.
      await page.getByTestId('scene-template-room').click();
      await expect(page.getByTestId('scene-template-room')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(
        page.getByTestId('scene-template-empty'),
      ).not.toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('scene-grid-preset-24x16')).toBeDisabled();
      await expect(page.getByTestId('scene-template-grid-note')).toContainText(
        'come from the template',
      );
      await submitCreateDialog(page, 'Room from template');
      await expect(page.getByTestId('scene-editor-overlay')).toContainText(
        'Room from template',
      );
      let list = await listPartyScenes(page, partyId);
      const room = list.scenes.find(
        (item) => item.name === 'Room from template',
      );
      expect(room).toMatchObject({
        chapterId,
        grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
        background: 'stone-dark',
        texture: 'soft',
        tokenCount: 0,
      });
      expect(room?.primitiveCount ?? 0).toBeGreaterThan(0);
      await closeEditor(page);

      // Пользовательский шаблон с устройства: 2 фигуры и 1 токен.
      await openCreateDialog(page, 'library');
      await userTemplateTile(page).click();
      await expect(page.getByTestId('scene-grid-preset-24x16')).toBeDisabled();
      await submitCreateDialog(page, 'From saved');
      await expect(page.getByTestId('scene-editor-overlay')).toContainText(
        'From saved',
      );
      list = await listPartyScenes(page, partyId);
      const fromSaved = list.scenes.find((item) => item.name === 'From saved');
      expect(fromSaved).toMatchObject({
        chapterId,
        grid: { cols: 16, rows: 12, unit: 'ft', size: 5 },
        background: 'stone-dark',
        texture: 'soft',
        primitiveCount: 2,
        tokenCount: 1,
      });
      await closeEditor(page);

      // Удаление пользовательского шаблона: плитка исчезает, выбор — «Пустая».
      await openCreateDialog(page, 'library');
      await expect(userTemplateTile(page)).toBeVisible();
      await page
        .locator(
          `[data-testid="scene-template-delete"][data-template-id="${G5_USER_TEMPLATE_ID}"]`,
        )
        .click();
      await expect(userTemplateTile(page)).toHaveCount(0);
      await expect(page.getByTestId('scene-template-empty')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-template-local-hint')).toHaveCount(
        0,
      );
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
    },
  );

  test(
    'desktop: локация — шаблоны по холсту и «Сохранить как шаблон»',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, wideLocationId } = await seedG5Party(page, context);
      await openG5Location(page, partyId, 'Wide hall');
      await openCreateDialog(page, 'location');
      const dialog = page.getByTestId('scene-create-dialog');
      for (const id of ['room', 'corridor', 'arena', 'camp']) {
        await expect(page.getByTestId(`scene-template-${id}`)).toBeEnabled();
      }
      await page.getByTestId('scene-template-camp').click();
      await expect(
        page.getByTestId('scene-template-location-note'),
      ).toContainText('follow the location');
      await submitCreateDialog(page, 'Camp in hall');
      await expect(page.getByTestId('scene-editor-overlay')).toContainText(
        'Camp in hall',
      );
      const list = await listPartyScenes(page, partyId);
      const camp = list.scenes.find((item) => item.name === 'Camp in hall');
      expect(camp).toMatchObject({
        locationId: wideLocationId,
        grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
        background: 'stone-dark',
        texture: 'soft',
        tokenCount: 2,
      });
      expect(camp?.primitiveCount ?? 0).toBeGreaterThan(0);
      const wide = list.locations.find((item) => item.id === wideLocationId);
      expect(wide?.scenes.map((entry) => entry.sceneId)).toContain(camp?.id);
      await closeEditor(page);
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();

      // Маленький холст: встроенные шаблоны недоступны, «Пустая» и 16×12 — да.
      await openG5Location(page, partyId, 'Tiny room');
      await openCreateDialog(page, 'location');
      for (const id of ['room', 'corridor', 'arena', 'camp']) {
        await expect(page.getByTestId(`scene-template-${id}`)).toBeDisabled();
        await expect(page.getByTestId(`scene-template-${id}`)).toContainText(
          'Does not fit 16×12',
        );
      }
      await expect(page.getByTestId('scene-template-empty')).toBeEnabled();
      await expect(page.getByTestId('scene-grid-preset-16x12')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();

      // «Сохранить как шаблон» из редактора: имя/описание и тост.
      await openG5Editor(page, partyId);
      await openEditorTab(page, 'Scene');
      await page.getByTestId('scene-save-template').click();
      const saveDialog = page.getByTestId('scene-save-template-dialog');
      await expect(saveDialog).toBeVisible();
      await expect(saveDialog.getByLabel('Template name')).toHaveValue(
        G5_SCENE_NAME,
      );
      await saveDialog.getByLabel('Template name').fill('My workshop');
      await saveDialog
        .getByLabel('Description (optional)')
        .fill('Saved from the editor');
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'scene-template-save-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });
      await page.getByTestId('scene-save-template-submit').click();
      await expect(saveDialog).toHaveCount(0);
      await expectToast(page, 'Template “My workshop” saved on this device');
      await closeEditor(page);

      // Новый шаблон появился в диалоге создания с пометкой устройства.
      await openCreateDialog(page, 'library');
      const userTile = page.getByTestId('scene-template-user');
      await expect(userTile).toHaveCount(1);
      await expect(userTile).toContainText('My workshop');
      await expect(userTile).toContainText('Saved from the editor');
      await expect(userTile).toContainText('On this device');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
    },
  );

  test(
    'desktop: дублирование сцены в главу и в локацию, без порталов',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, chapterId, wideLocationId } = await seedG5Party(
        page,
        context,
      );
      await openG5Editor(page, partyId);
      await openEditorTab(page, 'Scene');
      await page.getByTestId('scene-duplicate-scene').click();
      await expectToast(page, 'Scene duplicated: “Layers workshop (copy)”');
      await expect(page.getByTestId('scene-editor-overlay')).toContainText(
        'Layers workshop (copy)',
      );
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      let list = await listPartyScenes(page, partyId);
      const copy = list.scenes.find(
        (item) => item.name === 'Layers workshop (copy)',
      );
      expect(copy).toMatchObject({
        chapterId,
        grid: { cols: 16, rows: 12, unit: 'ft', size: 5 },
        background: 'stone-dark',
        texture: 'soft',
        primitiveCount: 5,
        tokenCount: 3,
        visibleToPlayers: false,
      });
      expect(copy?.locationId).toBeUndefined();
      const copyRecord = await readSceneRecord(page, partyId, copy!.id);
      expect(copyRecord.portals).toBeUndefined();
      expect(copyRecord.primitives.map((item) => item.id)).not.toContain(
        'sp_AAAA000001',
      );
      expect(copyRecord.tokens.map((token) => token.label)).toEqual([
        'Mira',
        'Raider',
        'Hidden scout',
      ]);
      await closeEditor(page);
      const copyCard = page
        .getByTestId('scene-gallery-card')
        .filter({ hasText: 'Layers workshop (copy)' });
      await expect(copyCard).toHaveCount(1);
      await expect(copyCard).toContainText('5 shapes · 3 tokens');
      await screenshotPage(page, 'scene-duplicate-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // Сцена в локации: копия остаётся в той же локации и не тащит порталы.
      await openG5Location(page, partyId, 'Wide hall');
      const sourceRow = page
        .getByTestId('location-scene-row')
        .filter({ hasText: 'Wide scene' });
      await sourceRow.getByTestId('location-scene-edit').click();
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
      await openEditorTab(page, 'Scene');
      await page.getByTestId('scene-duplicate-scene').click();
      await expectToast(page, 'Scene duplicated: “Wide scene (copy)”');
      await expect(page.getByTestId('scene-editor-overlay')).toContainText(
        'Wide scene (copy)',
      );
      await closeEditor(page);
      await expect(page.getByTestId('location-overview')).toBeVisible();
      list = await listPartyScenes(page, partyId);
      const wideCopy = list.scenes.find(
        (item) => item.name === 'Wide scene (copy)',
      );
      expect(wideCopy).toMatchObject({ locationId: wideLocationId });
      const wide = list.locations.find((item) => item.id === wideLocationId);
      expect(wide?.scenes.map((entry) => entry.sceneId)).toContain(
        wideCopy?.id,
      );
      const wideCopyRecord = await readSceneRecord(page, partyId, wideCopy!.id);
      expect(wideCopyRecord.portals).toBeUndefined();
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
    },
  );
});
