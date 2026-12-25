import { describe, expect, it } from 'vitest';

import { jobBlock, readRepoFile as read } from '../support/ci-workflow';

/**
 * ─── LANDMARK: PORTABLE KITS CI AND DOWNLOAD DOCS ──────────────────────────
 * L1-комплекты (win-x64, mac-arm64, linux-x64) собираются на Linux, а
 * запускаются на своей ОС в отдельном workflow `portable.yml`: smoke не
 * должен подменять проверку комплекта `npm run verify` (он bash-only) и не
 * ставит зависимости на windows/macos-раннерах. Тест держит контракт между
 * workflow, release.yml и пользовательской документацией: имена артефактов,
 * матрицу ОС, запуск через `runtime/` комплекта, подпись и приложение kits к
 * GitHub Release, а также честный раздел Download (mac-x64 — вторая волна).
 */

/** Пары `os`/`target` из matrix.include smoke-джобы. */
function matrixLegs(smoke: string): string[] {
  return [
    ...smoke.matchAll(/- os: ([a-z0-9-]+)\n\s+target: ([a-z0-9-]+)/g),
  ].map((match) => `${match[1]}/${match[2]}`);
}

/** Окно текста вокруг слова: смысл проверяем рядом с упоминанием. */
function around(text: string, needle: string, radius = 260): string {
  const at = text.indexOf(needle);
  expect(at, `нет упоминания «${needle}»`).toBeGreaterThanOrEqual(0);
  return text.slice(Math.max(0, at - radius), at + needle.length + radius);
}

const portable = read('.github/workflows/portable.yml');
const release = read('.github/workflows/release.yml');
const ci = read('.github/workflows/ci.yml');
const readme = read('README.md');
const lan = read('docs/lan.md');
const testing = read('docs/testing.md');
const deployment = read('docs/deployment.md');

const KIT_FILES = [
  'dcs-*-win-x64.zip',
  'dcs-*-mac-arm64.zip',
  'dcs-*-linux-x64.tar.gz',
] as const;

describe('portable.yml: триггеры, права и параллельность', () => {
  it('запускается на PR, stable-тегах, ночью и вручную, но не на push веток', () => {
    expect(portable).toMatch(/^on:\n/m);
    expect(portable).toContain('  pull_request:');
    expect(portable).toMatch(/push:\n\s+tags:\n\s+- 'v\*'\n\s+- '!v\*-\*'/);
    expect(portable).toMatch(/schedule:\n\s+- cron: '0 4 \* \* \*'/);
    expect(portable).toContain('  workflow_dispatch:');
    expect(portable).not.toContain('branches: [main, thfree-dev]');
  });

  it('только чтение содержимого, без секретов; отменяет устаревший запуск', () => {
    expect(portable).toMatch(/permissions:\n\s+contents: read/);
    expect(portable).not.toContain('contents: write');
    expect(portable).not.toMatch(/\bsecrets\./);
    expect(portable).toMatch(/concurrency:\n\s+group:/);
    expect(portable).toMatch(/cancel-in-progress: true/);
  });
});

describe('portable.yml: job build собирает комплекты на Linux', () => {
  const build = jobBlock(portable, 'build');

  it('ubuntu-latest, Node из .nvmrc, npm ci и release --kits', () => {
    expect(build).toContain('runs-on: ubuntu-latest');
    expect(build).toContain('actions/checkout@');
    expect(build).toContain('actions/setup-node@');
    expect(build).toContain('node-version-file: .nvmrc');
    expect(build).toContain('npm ci');
    expect(build).toContain('npm run release -- --kits');
    expect(build).not.toContain('npm run verify');
  });

  it('проверяет SHA256SUMS до выгрузки артефакта', () => {
    expect(build).toContain('sha256sum -c SHA256SUMS');
    expect(build.indexOf('sha256sum -c SHA256SUMS')).toBeLessThan(
      build.indexOf('actions/upload-artifact@'),
    );
  });

  it('грузит L0, три комплекта, SHA256SUMS и .sig одним артефактом portable-kits', () => {
    expect(build).toContain('name: portable-kits');
    for (const file of KIT_FILES) expect(build, file).toContain(`dist/${file}`);
    expect(build).toContain('dist/dcs-*-node.tar.gz');
    expect(build).toContain('dist/dcs-*-node.zip');
    expect(build).toContain('dist/SHA256SUMS');
    expect(build).toContain('dist/SHA256SUMS.sig');
    expect(build).toContain('if-no-files-found: error');
  });

  it('собирает Windows installer и трей тем же release --kits --installer (nsis, MinGW)', () => {
    expect(build).toContain('apt-get install -y nsis');
    expect(build).toContain('g++-mingw-w64-x86-64');
    expect(build).toContain('npm run release -- --kits --installer');
    expect(build).toContain('dist/dcs-*-win-x64-setup.exe');
  });

  it('кэширует рантайм в .cache/runtime и ограничивает время', () => {
    expect(build).toContain(
      'RUNTIME_CACHE: ${{ github.workspace }}/.cache/runtime',
    );
    expect(build).toContain('actions/cache@');
    expect(build).toMatch(/timeout-minutes: \d+/);
  });
});

describe('portable.yml: job smoke гоняет каждый комплект на своей ОС', () => {
  const smoke = jobBlock(portable, 'smoke');

  it('зависит от build и покрывает три платформы', () => {
    expect(smoke).toContain('needs: build');
    expect(smoke).toContain('runs-on: ${{ matrix.os }}');
    expect(smoke).toContain('fail-fast: false');
    expect(matrixLegs(smoke)).toEqual([
      'ubuntu-latest/linux-x64',
      'windows-latest/win-x64',
      'macos-15/mac-arm64',
    ]);
  });

  it('скачивает portable-kits и распаковывает свой комплект родной утилитой', () => {
    expect(smoke).toContain('actions/download-artifact@');
    expect(smoke).toContain('name: portable-kits');
    for (const os of ['Linux', 'macOS', 'Windows']) {
      expect(smoke, os).toContain(`runner.os == '${os}'`);
    }
    expect(smoke).toContain('tar -xzf');
    expect(smoke).toContain('unzip -q');
    expect(smoke).toContain('Expand-Archive');
    expect(smoke).toContain('linux-x64.tar.gz');
    expect(smoke).toContain('mac-arm64.zip');
    expect(smoke).toContain('win-x64.zip');
  });

  it('запускает kit-smoke и tray-smoke из checkout через runtime комплекта', () => {
    expect(smoke).toContain('actions/checkout@');
    expect(smoke).toContain('scripts/kit-smoke.mjs');
    expect(smoke).toContain('scripts\\kit-smoke.mjs');
    expect(smoke).toContain('--app-dir');
    expect(smoke).toContain('--node');
    expect(smoke).toContain('runtime/node');
    expect(smoke).toContain('runtime\\node.exe');
    expect(smoke).toContain('scripts\\tray-smoke.mjs');
    expect(smoke).toContain('tray-smoke-win-x64.log');
  });

  it('не зовёт npm/verify: только node из комплекта', () => {
    expect(smoke).not.toMatch(/\bnpm\b/);
    expect(portable).not.toContain('npm run verify');
    expect(portable).not.toContain('test:visual');
  });

  it('страхует таймаутом и грузит логи при падении', () => {
    expect(smoke).toMatch(/timeout-minutes: \d+/);
    expect(smoke).toMatch(/if: failure\(\)/);
    expect(smoke).toContain('kit-smoke-${{ matrix.target }}');
    expect(smoke).toContain('smoke-logs/');
    expect(smoke).toContain('tee ');
  });
});

describe('scripts/kit-smoke.mjs: комплект проверяется без npm/verify', () => {
  const kitSmoke = read('scripts/kit-smoke.mjs');

  it('ходит только через node:* и runtime комплекта, а не через npm', () => {
    expect(kitSmoke).not.toMatch(/npm\s+run\s+verify/);
    expect(kitSmoke).not.toMatch(/['"]npm['"]/);
    expect(kitSmoke).not.toContain('predeploy.sh');
    for (const token of ['--app-dir', '--node', 'launcher.mjs', '--keep']) {
      expect(kitSmoke, token).toContain(token);
    }
  });
});

describe('ci.yml: verify и visual остаются отдельным контуром', () => {
  it('verify и visual не перенесены в portable.yml и сохранили команды', () => {
    const verify = jobBlock(ci, 'verify');
    const visual = jobBlock(ci, 'visual');
    expect(verify).toContain('npm ci');
    expect(verify).toContain('npm run verify');
    expect(visual).toContain('npm run test:visual:fast');
    expect(ci).toMatch(/push:\n\s+branches: \[main, thfree-dev\]/);
  });
});

describe('release.yml: тег-релиз собирает и прикладывает L1-комплекты', () => {
  const releaseJob = jobBlock(release, 'release');

  it('сохраняет tag-flow, права и concurrency', () => {
    expect(release).toMatch(/push:\n\s+tags:\n\s+- 'v\*'/);
    expect(release).toContain('workflow_dispatch:');
    expect(release).toContain('type: string');
    expect(release).toMatch(/permissions:\n\s+contents: write/);
    expect(release).toMatch(/concurrency:\n\s+group: release-/);
    expect(releaseJob).toContain('actions/checkout@');
    expect(releaseJob).toContain('ref: ${{ inputs.tag || github.ref }}');
  });

  it('собирает комплекты с подписью, не меняя ключ и секреты', () => {
    expect(releaseJob).toContain('node scripts/release.mjs --kits');
    expect(releaseJob).toContain(
      'DCS_RELEASE_SIGNING_KEY: ${{ secrets.DCS_RELEASE_SIGNING_KEY }}',
    );
    expect(releaseJob).toContain(
      'DCS_RELEASE_SIGNER: ${{ secrets.DCS_RELEASE_SIGNER }}',
    );
    expect(releaseJob).toContain('if [ -z "${DCS_RELEASE_SIGNING_KEY:-}" ]');
    expect(releaseJob).toContain('chmod 600 "$key"');
  });

  it('прикладывает к GitHub Release три комплекта и SHA256SUMS(.sig)', () => {
    for (const file of KIT_FILES) {
      expect(releaseJob, file).toContain(`dist/${file}`);
    }
    expect(releaseJob).toContain('dist/dcs-*-node.tar.gz');
    expect(releaseJob).toContain('dist/dcs-*-node.zip');
    expect(releaseJob).toContain('dist/SHA256SUMS');
    expect(releaseJob).toContain('dist/SHA256SUMS.sig');
    expect(releaseJob).toContain(
      'gh release upload "$TAG" "${assets[@]}" --clobber',
    );
    expect(releaseJob).toContain('gh release create "$TAG" "${assets[@]}"');
    expect(releaseJob).toContain('--notes-file "$notes"');
  });

  it('канал выбирается по суффиксу тега: pre-release без сборки и без Latest', () => {
    expect(releaseJob).toContain('case "$version" in');
    expect(releaseJob).toContain('*-*) prerelease=true');
    expect(releaseJob).toContain(
      'gh release create "$TAG" --title "$TAG" --notes-file "$notes" --prerelease',
    );
    expect(releaseJob).toContain(
      'gh release edit "$TAG" --notes-file "$notes" --prerelease=true',
    );
    expect(releaseJob).toContain(
      "if: steps.channel.outputs.prerelease != 'true'",
    );
  });

  it('стабильный путь проверяет версию, подпись тега и не повышает старый pre-release', () => {
    expect(releaseJob).toContain('does not match package.json version $pkg');
    expect(releaseJob).toContain('tag -v "$TAG"');
    expect(releaseJob).toContain('isPrerelease');
    expect(releaseJob).toContain('refusing to promote it to stable');
  });
});

describe('README: раздел Download for Windows/macOS/Linux', () => {
  it('обещает L1-комплекты для трёх платформ и L0 для установленного Node', () => {
    expect(readme).toContain('## Download for Windows/macOS/Linux');
    for (const target of ['win-x64', 'mac-arm64', 'linux-x64']) {
      expect(readme, target).toContain(target);
    }
    for (const wrapper of ['start.cmd', 'start.command', 'start.sh']) {
      expect(readme, wrapper).toContain(wrapper);
    }
    expect(readme).toContain('dcs-<version>-node.tar.gz');
    expect(readme).toContain('dcs-<version>-node.zip');
    expect(readme).toMatch(/\bL0\b/);
    expect(readme).toMatch(/\bL1\b/);
    expect(readme).toContain('No terminal');
    expect(readme).toContain('RUNNING.md');
    expect(readme).toContain('(docs/lan.md)');
  });

  it('описывает одно подтверждение SmartScreen/Gatekeeper', () => {
    expect(readme).toContain('SmartScreen');
    expect(readme).toContain('Gatekeeper');
    expect(readme).toContain('More info');
    expect(readme).toMatch(/one confirmation/i);
    expect(readme).toContain('Do not disable SmartScreen or Gatekeeper');
  });

  it('не обещает mac-x64 сейчас: только вторая волна', () => {
    const text = around(readme, 'mac-x64');
    expect(text).toMatch(/second wave/i);
    expect(text).toMatch(/not part of\s+this release/);
  });
});

describe('docs/lan.md: L1-раздел для оператора', () => {
  it('перечисляет три комплекта, runtime и mac-x64 как вторую волну', () => {
    for (const target of ['win-x64', 'mac-arm64', 'linux-x64']) {
      expect(lan, target).toContain(target);
    }
    expect(lan).toContain('runtime/node');
    expect(lan).toContain('runtime/node.exe');
    expect(lan).toContain('runtime/LICENSE');
    const mac = around(lan, 'mac-x64');
    expect(mac).toMatch(/second wave/i);
    expect(mac).toMatch(/not part of\s+this release/);
  });

  it('описывает data-dir, --portable, обновление рядом, размер и права', () => {
    for (const token of [
      '%LOCALAPPDATA%\\DigitalCharsheets\\data',
      'Application Support/DigitalCharsheets/data',
      'XDG_DATA_HOME',
      '--portable',
      'beside the old one',
      '0755',
      '80 MB',
      '300 MB',
      'SHA256SUMS.sig',
      'SmartScreen',
      'Gatekeeper',
      // WINTRAY: вход через трей, автозапуск, LAN через helper и обновление.
      'dcs-tray.exe',
      '--background',
      '--allow-lan',
      'app.staging',
      'desktop.json',
      'scripts/l2/installer-smoke.ps1',
      '--uninstall-data',
      'desktop-uninstall.mjs',
      'data-move.json',
      '--remove-lan',
      'InstallerLanguage',
      '--lang',
    ]) {
      expect(lan, token).toContain(token);
    }
  });

  it('не делает markdown-ссылок на RUNNING.md, ops/ и репозиторные файлы', () => {
    const links = [...lan.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)].map(
      (match) => match[1],
    );
    const repoOnly = links.filter(
      (href) =>
        /^(?:\.\.\/)?(?:RUNNING\.md|ops\/|scripts\/|src\/|tests\/|\.github\/)/.test(
          href,
        ) || href.includes('RUNNING.md'),
    );
    expect(repoOnly).toEqual([]);
  });
});

describe('docs/testing.md: kit-smoke, CI-матрица и локальный запуск', () => {
  it('описывает portable.yml, матрицу и запуск через runtime комплекта', () => {
    for (const token of [
      '.github/workflows/portable.yml',
      'scripts/kit-smoke.mjs',
      'ubuntu-latest',
      'windows-latest',
      'macos-15',
      'linux-x64',
      'win-x64',
      'mac-arm64',
      'npm run release -- --kits',
      '--app-dir',
      '--node',
      'Expand-Archive',
      'kit-smoke-<target>',
    ]) {
      expect(testing, token).toContain(token);
    }
  });

  it('прямо говорит: smoke вне verify и не зовёт npm run verify', () => {
    expect(testing).toMatch(/not part of\s+`npm run verify`/);
    expect(testing).toMatch(/never calls `npm run verify`/);
    expect(testing).toContain('--keep');
  });
});

describe('docs/deployment.md: комплекты в релизном архиве', () => {
  it('описывает --kits, три комплекта и SHA256SUMS(.sig)', () => {
    for (const token of [
      '--kits',
      'dcs-<version>-win-x64.zip',
      'dcs-<version>-mac-arm64.zip',
      'dcs-<version>-linux-x64.tar.gz',
      'scripts/runtime.json',
      'mac-x64',
      'SHA256SUMS.sig',
      'SHA256SUMS',
      'testing.md#portable-kits-ci-and-kit-smoke',
    ]) {
      expect(deployment, token).toContain(token);
    }
    expect(around(deployment, 'mac-x64')).toMatch(/second wave/i);
  });
});
