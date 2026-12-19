import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { expectToast } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  closeEditor,
  openExportDialog,
  openG5Editor,
  seedG5Party,
} from './scene-g5-helpers';

/**
 * ─── LANDMARK: SCENE EXPORT VISUAL SCENARIO ───────────────────────────────
 * Диалог экспорта (G5.2) на временной сцене «Layers workshop»: дефолты
 * (плоский вид + SVG), переключение вида (skew/диорама), PNG-опции (1×/2×,
 * фон сцены/прозрачный), скрытый рендер и реальное скачивание файлов:
 * SVG открывается как самостоятельный XML без скрытого GM-токена, PNG —
 * валидный растр нужного размера (16×12 клеток × 40 px = 640×480 при 1×).
 * Отдельного сервера и внешних зависимостей экспорт не требует.
 *
 * PNG-эталоны (`scene-export-desktop-en.png`, `scene-export-png-desktop-en.png`,
 * `scene-export-tablet-en.png`) обновляются отдельным коммитом.
 */
function pngDimensions(buffer: Buffer): { width: number; height: number } {
  expect(buffer.subarray(0, 8)).toEqual(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

test.describe('экспорт сцены (G5.2)', () => {
  test(
    'desktop: диалог, SVG/PNG-скачивание, скрытые токены и HP',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await seedG5Party(page, context);
      await openG5Editor(page, partyId);
      await openExportDialog(page);
      const dialog = page.getByTestId('scene-export-dialog');

      // Дефолты: плоский вид (как редактор) и SVG; PNG-опций нет.
      await expect(page.getByTestId('scene-export-view-flat')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-export-format-svg')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('scene-export-scales')).toHaveCount(0);
      await expect(dialog).toContainText('Hidden GM tokens are not included');
      await expect(
        page
          .getByTestId('scene-export-render')
          .locator('svg[data-testid="display-scene"]'),
      ).toHaveAttribute('data-view', 'flat');
      await expectNoRawI18nKeys(page, 'диалог экспорта (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'диалог экспорта: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-export-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // Вид: skew и диорама перерисовывают скрытый рендер; PNG показывает
      // масштаб и фон.
      await page.getByTestId('scene-export-view-skew').click();
      await expect(
        page
          .getByTestId('scene-export-render')
          .locator('svg[data-testid="display-scene"]'),
      ).toHaveAttribute('data-view', 'skew');
      await page.getByTestId('scene-export-format-png').click();
      await expect(page.getByTestId('scene-export-scales')).toBeVisible();
      await expect(page.getByTestId('scene-export-backgrounds')).toBeVisible();
      await expect(page.getByTestId('scene-export-scale-2')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.getByTestId('scene-export-view-diorama').click();
      await expect(
        page
          .getByTestId('scene-export-render')
          .locator('svg[data-testid="diorama-svg"]'),
      ).toHaveAttribute('data-view', 'diorama');
      await page.getByTestId('scene-export-scale-1').click();
      await page.getByTestId('scene-export-bg-transparent').click();
      await expect(page.getByTestId('scene-export-scale-1')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(
        page.getByTestId('scene-export-bg-scene'),
      ).not.toHaveAttribute('aria-pressed', 'true');
      await screenshotPage(page, 'scene-export-png-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // PNG 2× в диораме: файл скачивается, это валидный PNG.
      await page.getByTestId('scene-export-scale-2').click();
      const [dioramaPng] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('scene-export-run').click(),
      ]);
      expect(dioramaPng.suggestedFilename()).toBe(
        'Layers_workshop-diorama.png',
      );
      const dioramaPath = await dioramaPng.path();
      expect(dioramaPath).not.toBeNull();
      const dioramaBuffer = await readFile(dioramaPath!);
      const dioramaSize = pngDimensions(dioramaBuffer);
      expect(dioramaSize.width).toBeGreaterThanOrEqual(640);
      expect(dioramaSize.height).toBeGreaterThanOrEqual(480);
      expect(dioramaSize.width % 2).toBe(0);
      await expect(page.getByTestId('scene-export-dialog')).toHaveCount(0);
      await expectToast(page, 'Exported: Layers_workshop-diorama.png');

      // SVG: самостоятельный XML, видимые токены/HP на месте, скрытый — вырезан.
      await openExportDialog(page);
      await expect(page.getByTestId('scene-export-view-flat')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      const [svgDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('scene-export-run').click(),
      ]);
      expect(svgDownload.suggestedFilename()).toBe('Layers_workshop-flat.svg');
      const svgPath = await svgDownload.path();
      expect(svgPath).not.toBeNull();
      const svg = await readFile(svgPath!, 'utf8');
      expect(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(
        true,
      );
      expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(svg).toContain('data-view="flat"');
      expect(svg).toContain('Mira');
      expect(svg).toContain('Raider');
      expect(svg).not.toContain('Hidden scout');
      expect(svg).not.toContain('tk_AAAA000003');
      expect(svg).not.toContain('<script');
      expect(svg).toContain('token-hp-ring');
      await expect(page.getByTestId('scene-export-dialog')).toHaveCount(0);
      await expectToast(page, 'Exported: Layers_workshop-flat.svg');

      // PNG 1× с фоном сцены: 16×12 клеток × 40 px = 640×480.
      await openExportDialog(page);
      await page.getByTestId('scene-export-format-png').click();
      await page.getByTestId('scene-export-scale-1').click();
      const [flatPng] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('scene-export-run').click(),
      ]);
      expect(flatPng.suggestedFilename()).toBe('Layers_workshop-flat.png');
      const flatPath = await flatPng.path();
      expect(flatPath).not.toBeNull();
      expect(pngDimensions(await readFile(flatPath!))).toEqual({
        width: 640,
        height: 480,
      });
      await expectToast(page, 'Exported: Layers_workshop-flat.png');

      // Отмена: диалог закрывается, редактор остаётся, файл не скачивается.
      await openExportDialog(page);
      await page
        .getByTestId('scene-export-dialog')
        .getByRole('button', { name: 'Cancel' })
        .click();
      await expect(page.getByTestId('scene-export-dialog')).toHaveCount(0);
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
      await closeEditor(page);
      await expectNoHorizontalOverflow(page);
    },
  );
});
