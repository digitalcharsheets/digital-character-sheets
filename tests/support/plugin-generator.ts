import fs from 'node:fs';

let cached: Promise<unknown> | undefined;

/**
 * Общий загрузчик генератора реестра для тестов плагинов: модуль `.mjs`
 * импортируется один раз, а тесты лишь сужают тип под нужный набор функций.
 */
export function loadPluginGenerator<T>(): Promise<T> {
  cached ??= import('../../scripts/plugins/generate.mjs');
  return cached as Promise<T>;
}

/** Удалить временные каталоги теста (вызывается из `afterEach`). */
export function cleanupTempDirs(dirs: string[]): void {
  for (const dir of dirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
