import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Обновление сборки: по умолчанию только баннер — во вкладке может быть
 * несохранённый ввод. Программная перезагрузка разрешена ровно в одном месте
 * (`build-watcher.tsx`) и только через `shouldAutoReload`: дашборд, видимая
 * вкладка, чистый ввод, пустая очередь. Статический тест ловит безусловный
 * `location.reload()`/`router.refresh()` в остальных компонентах обновления.
 */
const FILES_WITHOUT_RELOAD = [
  'src/components/layout/update-banner.tsx',
  'src/components/layout/client-error-guard.tsx',
];

const BUILD_WATCHER = 'src/components/layout/build-watcher.tsx';

describe('обновление сборки', () => {
  for (const file of FILES_WITHOUT_RELOAD) {
    it(`${file}: нет программной перезагрузки`, () => {
      const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
      expect(source).not.toContain('location.reload');
      expect(source).not.toContain('router.refresh');
    });
  }

  it('build-watcher: перезагрузка только под shouldAutoReload', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), BUILD_WATCHER),
      'utf8',
    );

    expect(source).toContain('shouldAutoReload(');
    expect(source).not.toContain('router.refresh');
    // Ровно одно место перезагрузки: второй вызов означал бы обход гейта.
    expect(source.match(/window\.location\.reload/g)).toHaveLength(1);
    // Вызов идёт после проверки, а не до неё.
    expect(source.indexOf('shouldAutoReload(')).toBeLessThan(
      source.indexOf('window.location.reload'),
    );
  });
});
