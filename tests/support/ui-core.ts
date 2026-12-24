import fs from 'node:fs';
import path from 'node:path';

/**
 * ─── LANDMARK: UI CORE FILE HELPERS ────────────────────────────────────────
 * Границы «ядра» и обход `src` для `ui-kit.test.ts` (размеры/контролы) и
 * `ui-rule10.test.ts` (акцентный текст). Один список префиксов, чтобы гейты
 * не разошлись в том, что считать ядром.
 */
const CORE_PREFIXES = [
  'src/app/',
  'src/components/',
  'src/context/',
  'src/hooks/',
  'src/lib/',
];

/**
 * Гейт смотрит только ядро: `src/games/<id>/**` — территория плагина, его
 * раскладка живёт в `sheet.module.css`, и ядро не вправе диктовать листу
 * размеры. `src/components/ui/` исключён здесь; гейт Rule 10 добавляет его
 * отдельно, потому что примитивы кита задают акцентные токены приложению.
 */
export function isCoreFile(file: string): boolean {
  if (file.startsWith('src/components/ui/')) return false;
  if (CORE_PREFIXES.some((prefix) => file.startsWith(prefix))) return true;
  if (file.startsWith('src/games/shared/')) return true;
  return /^src\/games\/plugin-[^/]+\.ts$/.test(file);
}

export function walk(dir: string, base: string, out: string[]): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        ['node_modules', '.next', '.git', 'test-results'].includes(entry.name)
      )
        continue;
      walk(full, base, out);
    } else {
      out.push(path.relative(base, full));
    }
  }
}
