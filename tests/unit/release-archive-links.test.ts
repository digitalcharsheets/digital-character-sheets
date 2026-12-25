import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import {
  ARCHIVE_OPS_FILES,
  renderArchiveDocs,
} from '../../scripts/release/archive-docs.mjs';
import {
  ARCHIVE_CONTRIBUTOR_DOCS,
  ARCHIVE_LINK_DOCS,
  ARCHIVE_UNIT_FILE,
  checkArchiveLinks,
} from '../../scripts/release/archive-links.mjs';

/**
 * ─── LANDMARK: ARCHIVE LINK CHECK FIXTURES ─────────────────────────────────
 * Link-check — релизный гейт: битая ссылка в RUNNING/README/docs/lan или
 * команда `node ops/...` без файла не должны пропустить архив к упаковке.
 * Собираем настоящий stage из шаблонов RUNNING/README, реальных docs/lan,
 * docs/deployment, unit и data-upgrade, а не выдуманные строки: так тест
 * ловит и ошибки шаблонов, и ложные срабатывания на реальных документах.
 *
 * docs/lan.md намеренно содержит репозиторные пути и `npm`-команды
 * инлайн-кодом с пометкой «from the repository» — успешный stage обязан
 * проходить; запрещена только markdown-ссылка на репозиторий.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const RELEASE = {
  version: '0.49.0',
  commit: '0123456789abcdef0123456789abcdef01234567',
  buildDate: '2026-12-15T12:00:00.000Z',
};

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function writeStageFile(
  stage: string,
  relative: string,
  content: string,
): void {
  const file = path.join(stage, ...relative.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function readRepo(relative: string): string {
  return fs.readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8');
}

function appendStageFile(stage: string, relative: string, text: string): void {
  fs.appendFileSync(path.join(stage, ...relative.split('/')), text);
}

function removeStageFile(stage: string, relative: string): void {
  fs.rmSync(path.join(stage, ...relative.split('/')), { force: true });
}

/** Полный stage архива, каким его видит link-check перед упаковкой. */
function makeStage(): string {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-links-'));
  tempDirs.push(stage);

  const docs = renderArchiveDocs(RELEASE);
  writeStageFile(stage, 'RUNNING.md', docs.running);
  writeStageFile(stage, 'README.md', docs.readme);

  for (const relative of [
    '.env.example',
    'CHANGELOG.md',
    'LICENSE',
    'NOTICE',
    'dcs.config.example.json',
    'dcs.config.private.example.json',
    'THIRD-PARTY-NOTICES.md',
    'keys/README.md',
    'keys/allowed_signers',
  ]) {
    writeStageFile(stage, relative, readRepo(relative));
  }
  // Модули desktop-агента рядом с launcher.mjs (docs/lan.md их перечисляет).
  for (const name of 'desktop-agent.mjs desktop-ops.mjs desktop-protocol.mjs desktop-settings.mjs desktop-uninstall.mjs'.split(
    ' ',
  )) {
    writeStageFile(stage, name, readRepo(`scripts/${name}`));
  }
  writeStageFile(stage, 'docs/lan.md', readRepo('docs/lan.md'));
  writeStageFile(stage, 'docs/deployment.md', readRepo('docs/deployment.md'));

  // licenses/ и root-файлы генерирует release.mjs; для link-check важен факт
  // наличия, содержимое проверяет release-licenses.test.ts.
  writeStageFile(stage, 'licenses/README.md', '# Лицензии поставки\n');
  writeStageFile(stage, 'server.js', '// standalone server stub\n');
  writeStageFile(stage, 'start.js', '// archive start stub\n');
  writeStageFile(stage, 'lan-edge-shim.cjs', '// LAN edge shim stub\n');
  writeStageFile(stage, 'launcher.mjs', '// launcher stub\n');
  writeStageFile(stage, 'start.cmd', '@echo off\n');
  writeStageFile(stage, 'start.command', '#!/bin/sh\n');
  writeStageFile(stage, 'start.sh', '#!/bin/sh\n');
  writeStageFile(stage, 'package.json', '{}\n');

  writeStageFile(stage, 'ops/dcs-backup.mjs', '// backup stub\n');
  writeStageFile(
    stage,
    'ops/data-upgrade.mjs',
    readRepo('scripts/data-upgrade.mjs'),
  );
  writeStageFile(
    stage,
    ARCHIVE_UNIT_FILE,
    readRepo('scripts/deploy/dcs-prod-archive.service'),
  );
  for (const dir of ['.next', 'node_modules', 'public']) {
    fs.mkdirSync(path.join(stage, dir), { recursive: true });
  }
  return stage;
}

function errorsFor(stage: string): string[] {
  return checkArchiveLinks(stage).errors;
}

function expectError(errors: string[], ...fragments: string[]): void {
  expect(
    errors.some((error) => fragments.every((part) => error.includes(part))),
    `ожидалась ошибка с ${fragments.join(', ')}; получено:\n${errors.join('\n')}`,
  ).toBe(true);
}

describe('link-check: успешный stage архива', () => {
  it('проходит на реальных RUNNING/README/lan/unit/data-upgrade', () => {
    const stage = makeStage();
    const report = checkArchiveLinks(stage);

    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.checked.docs).toEqual(
      expect.arrayContaining([...ARCHIVE_LINK_DOCS]),
    );
    expect(report.checked.links).toBeGreaterThan(40);
    expect(report.checked.paths).toBeGreaterThan(100);
    expect(report.checked.opsFiles).toEqual(
      expect.arrayContaining([...ARCHIVE_OPS_FILES]),
    );
  });

  it('допускает репозиторные упоминания docs/lan инлайн-кодом', () => {
    const stage = makeStage();
    const lan = fs.readFileSync(path.join(stage, 'docs/lan.md'), 'utf8');
    // Эти пути и команды в docs/lan помечены «from the repository» и не
    // являются инструкцией архиву; markdown-ссылками они быть не должны.
    expect(lan).toContain('scripts/dcs-backup.sh');
    expect(lan).toContain('npm run test:lan');
    expect(errorsFor(stage)).toEqual([]);
  });

  it('обязательные документы и ops-файлы перечислены в модуле', () => {
    expect(ARCHIVE_LINK_DOCS).toEqual([
      'RUNNING.md',
      'README.md',
      'docs/lan.md',
    ]);
    expect(ARCHIVE_CONTRIBUTOR_DOCS).toEqual(['docs/deployment.md']);
    expect(ARCHIVE_UNIT_FILE).toBe('ops/dcs-prod.service');
  });
});

describe('link-check: markdown-ссылки', () => {
  it('ловит битую ссылку в RUNNING и docs/lan', () => {
    const stage = makeStage();
    appendStageFile(
      stage,
      'RUNNING.md',
      '\n## Дополнительно\n\n[битая](missing-run.md)\n',
    );
    appendStageFile(stage, 'docs/lan.md', '\n[битая](../missing-lan.md)\n');

    const errors = errorsFor(stage);
    expectError(errors, 'RUNNING.md:', 'missing-run.md', 'не найдена');
    expectError(errors, 'docs/lan.md:', 'missing-lan.md', 'не найдена');
  });

  it('ловит ссылку за пределы архива', () => {
    const stage = makeStage();
    appendStageFile(stage, 'RUNNING.md', '\n[наружу](../outside.md)\n');

    expectError(errorsFor(stage), 'RUNNING.md:', '../outside.md', 'за пределы');
  });

  it('ловит repo-only ссылку в RUNNING, даже если файл репозитория рядом', () => {
    const stage = makeStage();
    writeStageFile(
      stage,
      'scripts/deploy/dcs-prod.service',
      readRepo('scripts/deploy/dcs-prod.service'),
    );
    appendStageFile(
      stage,
      'RUNNING.md',
      '\n[unit из чекаута](scripts/deploy/dcs-prod.service)\n',
    );

    const errors = errorsFor(stage);
    expectError(errors, 'RUNNING.md:', 'scripts/deploy/dcs-prod.service');
    expectError(errors, 'RUNNING.md:', 'репозитор');
  });

  it('ловит ссылку на contributor-док из docs/, даже если файл рядом', () => {
    const stage = makeStage();
    writeStageFile(
      stage,
      'docs/development.md',
      readRepo('docs/development.md'),
    );
    appendStageFile(stage, 'RUNNING.md', '\n[dev](docs/development.md)\n');

    const errors = errorsFor(stage);
    expectError(errors, 'RUNNING.md:', 'docs/development.md', 'репозитор');
  });

  it('ловит repo-only ссылку в README и docs/lan', () => {
    const stage = makeStage();
    appendStageFile(stage, 'README.md', '\n[dev](scripts/dcs-backup.sh)\n');
    appendStageFile(
      stage,
      'docs/lan.md',
      '\n[dev](../scripts/dcs-backup.sh)\n',
    );

    const errors = errorsFor(stage);
    expectError(errors, 'README.md:', 'scripts/dcs-backup.sh');
    expectError(errors, 'docs/lan.md:', 'scripts/dcs-backup.sh');
  });

  it('docs/deployment.md не разбирается: его contributor-ссылки справочные', () => {
    const stage = makeStage();
    appendStageFile(
      stage,
      'docs/deployment.md',
      '\n[dev](development.md)\n[scripts](../scripts/deploy/dcs-prod.service)\n[нет](nowhere/missing.md)\n',
    );

    expect(errorsFor(stage)).toEqual([]);
  });

  it('docs/deployment.md обязан быть в stage', () => {
    const stage = makeStage();
    removeStageFile(stage, 'docs/deployment.md');

    expectError(
      errorsFor(stage),
      'docs/deployment.md',
      'обязательный документ архива отсутствует',
    );
  });
});

describe('link-check: команды и пути RUNNING', () => {
  it('требует существования ops-файлов и команд node', () => {
    const stage = makeStage();
    removeStageFile(stage, 'ops/dcs-backup.mjs');
    removeStageFile(stage, 'start.js');
    appendStageFile(stage, 'RUNNING.md', '\nЗапуск: `node ops/ghost.mjs`\n');

    const errors = errorsFor(stage);
    expectError(errors, 'ops/dcs-backup.mjs', 'отсутствует в stage');
    expectError(errors, 'ops/dcs-backup.mjs', 'не найдена в архиве');
    expectError(errors, 'node start.js', 'отсутствующий файл архива');
    expectError(errors, 'node ops/ghost.mjs', 'отсутствующий файл архива');
    expect(errors.length).toBeGreaterThanOrEqual(4);
  });

  it('требует launcher.mjs и все обёртки запуска', () => {
    const stage = makeStage();
    const files = ['launcher.mjs', 'start.cmd', 'start.command', 'start.sh'];
    for (const file of files) removeStageFile(stage, file);
    const errors = errorsFor(stage);
    for (const file of files) expectError(errors, file, 'отсутствует в архиве');
  });

  it('ловит dev-команды и репозиторные пути в RUNNING инлайн-кодом', () => {
    const stage = makeStage();
    appendStageFile(
      stage,
      'RUNNING.md',
      '\nЗапуск из чекаута: `npm run build` и `scripts/dcs-backup.sh`.\n',
    );

    const errors = errorsFor(stage);
    expectError(errors, 'RUNNING.md:', 'npm run', 'dev-команда');
    expectError(errors, 'RUNNING.md:', 'scripts/dcs-backup.sh', 'репозитор');
  });

  it('ловит отсутствующий файл, упомянутый в unit и ops-скрипте', () => {
    const stage = makeStage();
    const unit = readRepo('scripts/deploy/dcs-prod-archive.service')
      .replace(
        'ExecStart=/usr/bin/node start.js',
        'ExecStart=/usr/bin/node start-missing.js',
      )
      .replace(
        'DCS_CONFIG_PATH=/opt/dcs/current/dcs.config.private.example.json',
        'DCS_CONFIG_PATH=/opt/dcs/current/dcs.missing.json',
      )
      .replace(
        'EnvironmentFile=-/opt/dcs/current/.env.local',
        'EnvironmentFile=-/opt/dcs/current/.env.local\nEnvironmentFile=/opt/dcs/current/missing.env',
      );
    writeStageFile(stage, ARCHIVE_UNIT_FILE, unit);
    writeStageFile(
      stage,
      'ops/dcs-backup.mjs',
      '// см. ops/old-backup.mjs и RUNNING.md\n',
    );

    const errors = errorsFor(stage);
    expectError(errors, 'ops/dcs-prod.service:', 'start-missing.js');
    expectError(errors, 'ops/dcs-prod.service:', 'DCS_CONFIG_PATH');
    expectError(errors, 'ops/dcs-prod.service:', 'missing.env');
    expectError(errors, 'ops/dcs-backup.mjs:', 'ops/old-backup.mjs');
    // Необязательный EnvironmentFile=-.../.env.local не обязан существовать.
    expect(errors.some((error) => error.includes('.env.local'))).toBe(false);
  });

  it('ловит unit, который запускает скрипт из репозитория', () => {
    const stage = makeStage();
    const unit = readRepo('scripts/deploy/dcs-prod-archive.service').replace(
      'ExecStart=/usr/bin/node start.js',
      'ExecStart=/usr/bin/node scripts/start.mjs',
    );
    writeStageFile(stage, ARCHIVE_UNIT_FILE, unit);

    expectError(errorsFor(stage), 'ops/dcs-prod.service:', 'scripts/start.mjs');
  });
});

describe('link-check: markdown в ops/', () => {
  it('проверяет ссылки в markdown-файлах ops', () => {
    const stage = makeStage();
    writeStageFile(
      stage,
      'ops/README.md',
      '# Ops\n\n[upgrade](data-upgrade.mjs), [unit](dcs-prod.service).\n',
    );
    expect(errorsFor(stage)).toEqual([]);

    appendStageFile(stage, 'ops/README.md', '\n[битая](missing.md)\n');
    expectError(errorsFor(stage), 'ops/README.md:', 'missing.md', 'не найдена');
  });

  it('запрещает repo-only пути в markdown ops и ops-скриптах', () => {
    const stage = makeStage();
    writeStageFile(
      stage,
      'ops/README.md',
      '# Ops\n\nСм. `scripts/start.mjs` и `npm run data:upgrade`.\n',
    );
    writeStageFile(
      stage,
      'ops/dcs-backup.mjs',
      '// источник: scripts/dcs-backup.sh\n',
    );

    const errors = errorsFor(stage);
    expectError(errors, 'ops/README.md:', 'scripts/start.mjs');
    expectError(errors, 'ops/README.md:', 'npm run', 'dev-команда');
    // Скрипт data-upgrade.mjs легитимно упоминает репозиторную форму
    // запуска в --help, поэтому repo-only пути в ops-скриптах не запрещены.
    expect(errors.some((error) => error.includes('ops/dcs-backup.mjs'))).toBe(
      false,
    );
  });
});

describe('link-check: все ошибки собираются за один проход', () => {
  it('возвращает несколько ошибок с файлом и целью', () => {
    const stage = makeStage();
    removeStageFile(stage, 'docs/lan.md');
    appendStageFile(stage, 'RUNNING.md', '\n[битая](docs/absent.md)\n');
    appendStageFile(stage, 'README.md', '\n[dev](scripts/tool.mjs)\n');

    const report = checkArchiveLinks(stage);
    expect(report.ok).toBe(false);
    expect(report.errors.length).toBeGreaterThanOrEqual(4);
    expectError(report.errors, 'docs/lan.md', 'обязательный документ');
    expectError(report.errors, 'RUNNING.md:', 'docs/absent.md');
    expectError(report.errors, 'README.md:', 'scripts/tool.mjs');
  });
});
