import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: VISUAL DEPLOYMENT ID HARNESS TESTS ──────────────────────────
 * `deploymentId` Next должен совпадать у `next build` и `next start`:
 * иначе force-dynamic страницы (`/connect`, `/share`, `/display`) отдают
 * серверный HTML, но не гидрируются (RSC/чанки с разным `?dpl=`), без ошибок
 * в консоли. Visual-харнесс задаёт один `DCS_GIT_COMMIT=0000000` для обоих
 * этапов и проверяет метку `.next` перед `--skip-build`; прод-архив передаёт
 * commit в сборку и подставляет его в `start.js`.
 */

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

function read(relative: string): string {
  return fs.readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8');
}

const visual = read('scripts/visual.sh');
const release = read('scripts/release.mjs');

describe('scripts/visual.sh: deploymentId сборки и рантайма', () => {
  it('экспортирует DCS_GIT_COMMIT=0000000 до next build, а не только для start', () => {
    const exportAt = visual.indexOf('export DCS_GIT_COMMIT=0000000');
    const buildAt = visual.indexOf('./node_modules/.bin/next build');
    const startAt = visual.indexOf('./node_modules/.bin/next start');
    expect(exportAt, 'export DCS_GIT_COMMIT').toBeGreaterThanOrEqual(0);
    expect(buildAt, 'next build').toBeGreaterThan(exportAt);
    expect(startAt, 'next start').toBeGreaterThan(buildAt);
    expect(visual).toContain('export DCS_GIT_BRANCH=visual');
    expect(visual).toContain('export DCS_BUILD_DATE=');
  });

  it('не задаёт DCS_GIT_COMMIT только в окружении next start', () => {
    // Раньше env стоял лишь у next start — build оставался без id (или с
    // commit из .git), и динамические страницы молча не гидрировались.
    const startBlocks = visual.split('./node_modules/.bin/next start').slice(1);
    for (const block of startBlocks) {
      const header = block.slice(0, 120);
      expect(header, 'env не должен повторяться у next start').not.toContain(
        'DCS_GIT_COMMIT=',
      );
    }
  });

  it('обычный режим поднимает LAN-сервер для /connect, а не только --base-url', () => {
    // Регрессия: LAN-сервер стоял в `elif [ -z "$BASE_URL" ]`, но в обычном
    // режиме BASE_URL уже был выставлен — 5 LAN-тестов /connect молча
    // пропускались. Внешний сервер различаем по EXTERNAL_BASE_URL.
    expect(visual).toContain('EXTERNAL_BASE_URL="${BASE_URL:-}"');
    expect(visual).toContain('if [ -n "$EXTERNAL_BASE_URL" ]; then');
    expect(visual).not.toContain('elif [ -z "$BASE_URL" ]; then');
    expect(visual).toContain('LAN_SERVER_LOG="$TMP_DIR/lan-server.log"');
    expect(visual).toContain('kill_lan_server');
  });

  it('--skip-build требует .next с dpl=0000000 и объясняет пересборку', () => {
    expect(visual).toContain(
      "grep -q 'dpl=0000000' .next/server/app/connect/page_client-reference-manifest.js",
    );
    expect(visual).toContain('пересоберите без --skip-build');
    expect(visual.indexOf("grep -q 'dpl=0000000'")).toBeLessThan(
      visual.indexOf('step "2/3 временный сервер'),
    );
  });
});

describe('production: build и start получают один commit', () => {
  it('release.mjs передаёт DCS_GIT_COMMIT в next build и в start.js', () => {
    expect(release).toContain('DCS_GIT_COMMIT: releaseCommit');
    expect(release).toContain(
      'process.env.DCS_GIT_COMMIT ||= __DCS_GIT_COMMIT__',
    );
  });
});
