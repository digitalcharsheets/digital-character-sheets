// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { exportScene } from '@/components/scene/scene-export';

import {
  exportRenderModel,
  renderExportMarkup,
} from '@tests/support/scene-export-fixtures';
import {
  expectCode,
  pngRequest,
  setupEnv,
} from '@tests/support/scene-export-mocks';

/**
 * Скачивание экспорта (G5.2): `<a download>` + Blob URL, освобождение URL,
 * отсутствие ссылки в DOM и отсутствие скачивания при ошибке/отмене.
 */

describe('exportScene: скачивание', () => {
  it('SVG: создаёт <a download>, кликает и освобождает URL; файл не остаётся в DOM', async () => {
    const model = exportRenderModel();
    const clicked: Array<{ href: string; download: string; rel: string }> = [];
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push({
          href: this.href,
          download: this.download,
          rel: this.rel,
        });
      });
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:download-mock');
    const revokeObjectURL = vi.fn();
    try {
      const result = await exportScene({
        scene: model,
        view: 'flat',
        format: 'svg',
        svg: renderExportMarkup(model, 'flat'),
        env: { createObjectURL, revokeObjectURL },
      });
      expect(result.filename).toBe('Затопленный_зал-flat.svg');
      expect(clicked).toHaveLength(1);
      expect(clicked[0].download).toBe('Затопленный_зал-flat.svg');
      expect(clicked[0].rel).toBe('noopener');
      expect(clicked[0].href).toContain('blob:download-mock');
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:download-mock');
      expect(document.querySelector('a[download]')).toBeNull();
    } finally {
      clickSpy.mockRestore();
    }
  });

  it('ошибка PNG не скачивает файл; сбой URL — download-failed', async () => {
    const clicked: string[] = [];
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push(this.download);
      });
    try {
      const broken = setupEnv({ image: 'error' });
      await expectCode(exportScene(pngRequest(broken.env)), 'rasterize-failed');
      expect(clicked).toEqual([]);

      const model = exportRenderModel();
      await expectCode(
        exportScene({
          scene: model,
          view: 'flat',
          format: 'svg',
          svg: renderExportMarkup(model, 'flat'),
          env: {
            createObjectURL: () => {
              throw new Error('no URL');
            },
            revokeObjectURL: vi.fn(),
          },
        }),
        'download-failed',
      );
      expect(clicked).toEqual([]);
    } finally {
      clickSpy.mockRestore();
    }
  });
});
