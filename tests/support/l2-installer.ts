import { readRepoFile } from './ci-workflow';

/**
 * ─── LANDMARK: L2 INSTALLER TEST HELPERS ───────────────────────────────────
 * Общие чтения шаблона NSIS для тестов установщика (`l2-installer`,
 * `l2-installer-update`, `l2-installer-build`): секция и функция по заголовку
 * и нормализованные строки, чтобы проверки не дублировали парсер.
 */

/** Шаблон `scripts/l2/installer.nsi` как есть (плейсхолдеры не подставлены). */
export const INSTALLER_TEMPLATE = readRepoFile('scripts/l2/installer.nsi');

/** Текст от заголовка секции до её `SectionEnd`. */
export function installerSection(text: string, header: string): string {
  const start = text.indexOf(header);
  if (start < 0) throw new Error(`в installer.nsi нет секции: ${header}`);
  const end = text.indexOf('SectionEnd', start);
  if (end < 0) throw new Error(`у секции ${header} нет SectionEnd`);
  return text.slice(start, end);
}

/** Текст функции NSIS от `Function <name>` до `FunctionEnd`. */
export function installerFunction(text: string, name: string): string {
  const header = `Function ${name}\n`;
  const start = text.indexOf(header);
  if (start < 0) throw new Error(`в installer.nsi нет функции: ${name}`);
  const end = text.indexOf('FunctionEnd', start);
  if (end < 0) throw new Error(`у функции ${name} нет FunctionEnd`);
  return text.slice(start, end);
}

/** Строки шаблона, содержащие `needle` (для проверок порядка и `/SD`). */
export function installerLines(text: string, needle: string): string[] {
  return text.split('\n').filter((line) => line.includes(needle));
}

/** Текст между маркерами (первое вхождение start после startFrom). */
export function between(
  text: string,
  start: string,
  end: string,
  startFrom = 0,
): string {
  const from = text.indexOf(start, startFrom);
  if (from < 0) throw new Error(`нет маркера ${start}`);
  const to = text.indexOf(end, from + start.length);
  if (to <= from) throw new Error(`нет маркера ${end} после ${start}`);
  return text.slice(from, to);
}
