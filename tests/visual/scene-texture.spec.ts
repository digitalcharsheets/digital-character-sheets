import { expect, test } from '@playwright/test';

import { TEXTURE_EXPECTED } from '../support/scene-texture';
import { blockingViolations } from './axe';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  captureTextureEditorState,
  closeTextureEditor,
  expectDisplayTextureScene,
  expectEditorTextureCanvas,
  expectTextureEditorStateStable,
  expectTextureTokenLabelsReadable,
  openTextureDisplay,
  openTextureEditor,
  openTextureSettings,
  openTextureViewer,
  patchTexture,
  patternMarkup,
  readTextureScene,
  refreshTextureDisplay,
  seedTextureScenes,
  setTextureViaSelect,
} from './texture-helpers';

/**
 * ─── LANDMARK: SURFACE TEXTURE VISUAL SCENARIO ────────────────────────────
 * Фактуры поверхностей на временной сцене «Texture showcase» (16×12, 1 m,
 * paper, все роли, matrix-фигуры и группа, токены/HP/скрытый/инициатива,
 * портал в соседнюю сцену):
 *  - ТВ 1920×1080: flat Off/Soft/Strong (PATCH + reload), skew Soft,
 *    диорама Soft/Strong; проверяются `data-texture`, паттерны/заливки,
 *    скрытый токен и портал не утекают, HP/подписи/инициатива на месте;
 *  - редактор сцены локации: фон заблокирован, Select «Фактуры» доступен,
 *    выбор Strong сохраняется и переживает повторное открытие; смена
 *    фактуры не двигает токены/подписи/портал;
 *  - телефон: экран игрока и read-only просмотрщик при Strong.
 *
 * Данные PATCH-ятся в отдельном временном столе: демо-стол и общие эталоны
 * не трогаются.
 */

test.describe('фактуры поверхностей сцены', () => {
  test(
    'desktop: ТВ flat — Off, Soft, Strong после PATCH и reload',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedTextureScenes(page, context);
      await patchTexture(
        page,
        scratch.partyId,
        scratch.showcaseId,
        'off',
        scratch.neighborId,
      );
      const { token } = await openTextureDisplay(
        page,
        context,
        scratch.partyId,
        scratch.showcaseId,
        { tv: true },
      );

      // Off: плоская карта без единого паттерна/ссылки фактуры, v8-разметка.
      await page.getByTestId('display-view-flat').click();
      await expectDisplayTextureScene(page, 'flat', 'off');
      await expectNoRawI18nKeys(page, 'ТВ flat Off (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ flat Off: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-texture-tv-flat-off-en.png');

      // Soft: PATCH + reload — экран получает новую фактуру с сервера.
      await patchTexture(
        page,
        scratch.partyId,
        scratch.showcaseId,
        'soft',
        scratch.neighborId,
      );
      await refreshTextureDisplay(page, token);
      await page.getByTestId('display-view-flat').click();
      await expectDisplayTextureScene(page, 'flat', 'soft');
      await expectTextureTokenLabelsReadable(page);
      const softFloor = await patternMarkup(page, 'floor');
      await expectNoRawI18nKeys(page, 'ТВ flat Soft (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ flat Soft: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-texture-tv-flat-soft-en.png');

      // Strong: тот же экран после reload рисует более выразительный рисунок.
      await patchTexture(
        page,
        scratch.partyId,
        scratch.showcaseId,
        'strong',
        scratch.neighborId,
      );
      await refreshTextureDisplay(page, token);
      await page.getByTestId('display-view-flat').click();
      await expectDisplayTextureScene(page, 'flat', 'strong');
      await expectTextureTokenLabelsReadable(page);
      const strongFloor = await patternMarkup(page, 'floor');
      expect(
        strongFloor,
        'Strong рисует другой рисунок пола, чем Soft',
      ).not.toBe(softFloor);
      await expectNoRawI18nKeys(page, 'ТВ flat Strong (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ flat Strong: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-texture-tv-flat-strong-en.png');
    },
  );

  test(
    'desktop: ТВ — skew Soft и диорама Soft/Strong',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedTextureScenes(page, context);
      const { token } = await openTextureDisplay(
        page,
        context,
        scratch.partyId,
        scratch.showcaseId,
        { tv: true },
      );

      // По умолчанию на ТВ — диорама; Soft приходит из фикстуры.
      await expectDisplayTextureScene(page, 'diorama', 'soft');
      const softFloor = await patternMarkup(page, 'floor');
      await expectNoRawI18nKeys(page, 'ТВ диорама Soft (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ диорама Soft: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-texture-tv-diorama-soft-en.png');

      // Skew: та же плоская фактура внутри наклонённой группы.
      await page.getByTestId('display-view-skew').click();
      await expectDisplayTextureScene(page, 'skew', 'soft');
      await expect(
        page
          .getByTestId('display-scene')
          .locator('g[transform="matrix(0.866 0.5 -0.866 0.5 0 0)"]'),
        'skew: наклонённая группа',
      ).toHaveCount(1);
      await expect(page.getByTestId('diorama-svg')).toHaveCount(0);
      await expectNoRawI18nKeys(page, 'ТВ skew Soft (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ skew Soft: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-texture-tv-skew-soft-en.png');

      // Strong в диораме: грани стен с изометрическим patternTransform.
      await patchTexture(
        page,
        scratch.partyId,
        scratch.showcaseId,
        'strong',
        scratch.neighborId,
      );
      await refreshTextureDisplay(page, token);
      await page.getByTestId('display-view-diorama').click();
      await expectDisplayTextureScene(page, 'diorama', 'strong');
      const strongFloor = await patternMarkup(page, 'floor');
      expect(strongFloor, 'диорама Strong: другой рисунок пола').not.toBe(
        softFloor,
      );
      const diorama = page.getByTestId('diorama-svg');
      await expect(
        diorama.locator('pattern[id$="-tex-wall-top"]'),
        'верх стены: изометрическая плита',
      ).toHaveAttribute('patternTransform', 'matrix(0.866 0.5 -0.866 0.5 0 0)');
      await expect(
        diorama.locator('[data-wall-face="top"]').first(),
        'грань top залита паттерном',
      ).toHaveAttribute('fill', /-tex-wall-top\)$/u);
      await expectNoRawI18nKeys(page, 'ТВ диорама Strong (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ диорама Strong: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-texture-tv-diorama-strong-en.png');
    },
  );

  test(
    'desktop: редактор — Select «Фактуры», Strong с сохранением и канвас',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedTextureScenes(page, context);
      const before = await readTextureScene(
        page,
        scratch.partyId,
        scratch.showcaseId,
      );
      expect(before.texture, 'стартовая фактура showcase').toBe('soft');
      expect(
        (before.portals ?? []).map((portal) => portal.id),
        'портал фикстуры на месте',
      ).toContain(TEXTURE_EXPECTED.portalId);

      await openTextureEditor(page, scratch.partyId);
      const overlay = page.getByTestId('scene-editor-overlay');
      await openTextureSettings(page);

      // Сцена в локации: фон/сетка принадлежат локации, фактура — сцене.
      await expect(
        overlay.getByRole('combobox', { name: 'Background' }),
        'фон заблокирован локацией',
      ).toBeDisabled();
      await expect(
        overlay.getByRole('combobox', { name: 'Unit' }),
        'единицы заблокированы локацией',
      ).toBeDisabled();
      await expect(
        overlay.getByTestId('scene-location-grid-hint'),
        'подсказка о локации',
      ).toContainText('Texture gallery');
      const select = page.getByTestId('scene-texture-select');
      await expect(select, 'Select фактуры доступен в локации').toBeEnabled();
      await expect(select).toContainText('Soft');
      await expect(page.getByTestId('scene-texture-hint')).toContainText(
        'Off keeps the map as before',
      );

      const softRoot = await expectEditorTextureCanvas(page, 'soft');
      await expectTextureTokenLabelsReadable(page, softRoot);
      const stateBefore = await captureTextureEditorState(page);
      const softFloor = await patternMarkup(page, 'floor');
      await expectNoRawI18nKeys(page, 'редактор фактур Soft (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'редактор Soft: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-texture-editor-soft-desktop-en.png', {
        maskAvatar: false,
      });

      // Выбор Strong в Select → сохранение → канвас и паттерны обновились.
      await setTextureViaSelect(page, 'strong', { checkOptions: true });
      await expect(select).toContainText('Strong');
      const strongFloor = await patternMarkup(page, 'floor');
      expect(strongFloor, 'канвас перерисован Strong-рисунком').not.toBe(
        softFloor,
      );
      const strongRoot = await expectEditorTextureCanvas(page, 'strong');
      await expectTextureTokenLabelsReadable(page, strongRoot);
      const stateAfter = await captureTextureEditorState(page);
      expectTextureEditorStateStable(stateBefore, stateAfter);
      await expectNoRawI18nKeys(page, 'редактор фактур Strong (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'редактор Strong: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-texture-editor-strong-desktop-en.png', {
        maskAvatar: false,
      });

      // Сервер принял только фактуру: токены, подписи, портал и геометрия те же.
      const saved = await readTextureScene(
        page,
        scratch.partyId,
        scratch.showcaseId,
      );
      expect(saved.texture, 'сохранённая фактура').toBe('strong');
      expect(saved.primitives, 'фигуры не изменились').toEqual(
        before.primitives,
      );
      expect(saved.tokens, 'токены и HP не изменились').toEqual(before.tokens);
      expect(saved.initiative, 'инициатива не изменилась').toEqual(
        before.initiative,
      );
      expect(saved.portals, 'портал не изменился').toEqual(before.portals);
      expect(saved.portals?.[0]?.targetSceneId, 'цель портала').toBe(
        scratch.neighborId,
      );
      expect(saved.grid, 'сетка не изменилась').toEqual(before.grid);
      expect(saved.background, 'фон не изменился').toBe(before.background);

      // Повторное открытие: Strong приходит с сервера на канвас и в Select.
      await closeTextureEditor(page);
      await openTextureEditor(page, scratch.partyId);
      await openTextureSettings(page);
      await expect(page.getByTestId('scene-texture-select')).toContainText(
        'Strong',
      );
      const reopenedRoot = await expectEditorTextureCanvas(page, 'strong');
      await expectTextureTokenLabelsReadable(page, reopenedRoot);
      await expect(page.getByTestId('scene-portal-marker')).toContainText(
        TEXTURE_EXPECTED.portalLabel,
      );
      await expect(page.getByTestId('scene-portal-marker')).toHaveAttribute(
        'data-target-scene-id',
        scratch.neighborId,
      );
    },
  );

  test(
    'phone: экран игрока — Strong flat, скрытый токен и портал не утекли',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const scratch = await seedTextureScenes(page, context);
      await patchTexture(
        page,
        scratch.partyId,
        scratch.showcaseId,
        'strong',
        scratch.neighborId,
      );
      await openTextureDisplay(
        page,
        context,
        scratch.partyId,
        scratch.showcaseId,
      );

      // На телефоне экран плоский, группы видов нет.
      await expect(page.getByTestId('display-view-group')).toHaveCount(0);
      const map = await expectDisplayTextureScene(page, 'flat', 'strong');
      await expect(map).toHaveAttribute('data-texture', 'strong');
      await expectTextureTokenLabelsReadable(page, map);
      await expectNoRawI18nKeys(page, 'экран игрока Strong (телефон, en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'экран игрока Strong (телефон): axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-texture-display-mobile-en.png');
    },
  );

  test(
    'phone: read-only просмотр showcase — Strong на канвасе',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const scratch = await seedTextureScenes(page, context);
      await patchTexture(
        page,
        scratch.partyId,
        scratch.showcaseId,
        'strong',
        scratch.neighborId,
      );
      await openTextureViewer(page, scratch.partyId, scratch.showcaseId);

      const viewer = page.getByTestId('scene-viewer');
      await expect(viewer).toBeVisible();
      await expect(viewer).toContainText(TEXTURE_EXPECTED.sceneName);
      // Просмотрщик мастера: скрытый токен виден, порталов и ручек нет.
      const root = await expectEditorTextureCanvas(page, 'strong', {
        readOnly: true,
      });
      await expectTextureTokenLabelsReadable(page, root);
      // Порталы локации под просмотром не считаются: у самой сцены их нет.
      await expect(viewer.getByTestId('scene-portal-marker')).toHaveCount(0);
      await expectNoRawI18nKeys(page, 'просмотр фактур (телефон, en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'просмотр фактур (телефон): axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-texture-viewer-mobile-en.png', {
        maskAvatar: false,
      });
    },
  );
});
