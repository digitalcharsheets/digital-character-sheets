import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  ARCHIVE_COPIED_FILES,
  ARCHIVE_DOC_PLACEHOLDERS,
  ARCHIVE_DOC_TEMPLATES,
  ARCHIVE_GENERATED_DOCS,
  ARCHIVE_KNOWN_TARGETS,
  ARCHIVE_OPS_FILES,
  ARCHIVE_OPS_SOURCES,
  ARCHIVE_README_TARGETS,
  ARCHIVE_TEMPLATES_DIR,
  extractRelativeMarkdownLinks,
  renderArchiveDocs,
  renderTemplate,
} from '../../scripts/release/archive-docs.mjs';

/**
 * ─── LANDMARK: RELEASE ARCHIVE DOCS ────────────────────────────────────────
 * Архивный README и RUNNING — единственная инструкция, которую видит
 * оператор распакованной поставки. Сборку standalone здесь не запускаем:
 * проверяем рендер шаблонов, полноту гайда и то, что ссылки и команды ведут
 * только на файлы архива, а не в исходники репозитория.
 *
 * `ops/` — реальный операторский набор архива (`ARCHIVE_OPS_FILES`): ссылки
 * RUNNING на него должны быть в списке известных целей, а release.mjs обязан
 * копировать исходники из `scripts/` под операторскими именами.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const RELEASE = {
  version: '0.50.0',
  commit: '0123456789abcdef0123456789abcdef01234567',
  buildDate: '2026-12-15T12:00:00.000Z',
};
const docs = renderArchiveDocs(RELEASE);

describe('release archive docs: рендер шаблонов', () => {
  it('печатает версию, коммит и дату в README и RUNNING', () => {
    for (const [name, text] of [
      ['README', docs.readme],
      ['RUNNING', docs.running],
    ] as const) {
      expect(text, name).toContain(
        `# Digital Character Sheets ${RELEASE.version}`,
      );
      expect(text, name).toContain(RELEASE.version);
      expect(text, name).toContain(RELEASE.commit);
      expect(text, name).toContain(RELEASE.buildDate);
      expect(text, name).not.toMatch(/\{\{[^}]*\}\}/);
    }
  });

  it('без коммита честно пишет unknown, без версии или даты — падает', () => {
    const withoutCommit = renderArchiveDocs({
      version: RELEASE.version,
      commit: '',
      buildDate: RELEASE.buildDate,
    });
    expect(withoutCommit.running).toContain('`unknown`');
    expect(withoutCommit.readme).toContain('`unknown`');

    expect(() =>
      renderArchiveDocs({
        commit: RELEASE.commit,
        buildDate: RELEASE.buildDate,
      }),
    ).toThrow(/version/);
    expect(() =>
      renderArchiveDocs({ version: RELEASE.version, commit: RELEASE.commit }),
    ).toThrow(/buildDate/);
  });

  it('renderTemplate не оставляет нераскрытых плейсхолдеров', () => {
    expect(() => renderTemplate('x {{MISSING}}', {})).toThrow(/MISSING/);
    expect(() => renderTemplate('x {{VERSION}}', { VERSION: '' })).toThrow(
      /VERSION/,
    );
    expect(() => renderTemplate('x {{version}}', { VERSION: '1' })).toThrow(
      /нераскрытый/,
    );
  });

  it('шаблоны лежат в scripts/release/templates и используют общие поля', () => {
    for (const name of Object.values(ARCHIVE_DOC_TEMPLATES)) {
      const file = path.join(ARCHIVE_TEMPLATES_DIR, name);
      expect(fs.existsSync(file), file).toBe(true);
      const template = fs.readFileSync(file, 'utf8');
      for (const placeholder of ARCHIVE_DOC_PLACEHOLDERS) {
        expect(template, `${name}: ${placeholder}`).toContain(
          `{{${placeholder}}}`,
        );
      }
    }
  });
});

describe('release archive docs: архивный README', () => {
  it('ссылается только на разрешённые файлы архива', () => {
    const targets = extractRelativeMarkdownLinks(docs.readme);

    for (const target of targets) {
      expect(ARCHIVE_README_TARGETS, target).toContain(target);
      expect(ARCHIVE_KNOWN_TARGETS, target).toContain(target);
    }
    for (const required of ARCHIVE_README_TARGETS) {
      expect(targets, required).toContain(required);
    }
  });

  it('не содержит dev-команд и обещает только архивный запуск', () => {
    expect(docs.readme).not.toMatch(/\bnpm\b/);
    expect(docs.readme).not.toContain('scripts/');
    expect(docs.readme).toContain('node start.js');
    expect(docs.readme).toContain('runtime/');
    expect(docs.readme).toContain('start.cmd');
    expect(docs.readme).toContain('DCS_LAN=1');
    expect(docs.readme).toContain('HOSTNAME=0.0.0.0');
  });
});

describe('release archive docs: RUNNING', () => {
  it('покрывает запуск, управление, обновление, бэкап, LAN и troubleshooting', () => {
    const required = [
      'Node.js >= 22.12',
      'Node ниже 22.12',
      'runtime/',
      'start.cmd',
      'node start.js',
      '.initial-admin.txt',
      'DCS_DATA_DIR',
      'PORT',
      'HOSTNAME',
      'DCS_LAN',
      'DCS_EDGE',
      'DCS_CONFIG_PATH',
      'DCS_CONFIG',
      '.env.example',
      '.env.local',
      'DCS_COOKIE_SECURE',
      'DCS_COOKIE_INSECURE',
      'DCS_SESSION_SECRET',
      'Ctrl+C',
      'SIGTERM',
      'systemctl stop dcs-prod',
      'systemctl restart dcs-prod',
      'ops/dcs-prod.service',
      'ops/dcs-backup.mjs',
      'ops/data-upgrade.mjs',
      '--dry-run',
      '--apply',
      '--backup-dir',
      '/api/health',
      '/api/version',
      '503',
      'degraded',
      'только для чтения',
      'EADDRINUSE',
      'journalctl',
      'SHA256SUMS',
      'SHA256SUMS.sig',
      'sha256sum -c',
      'ssh-keygen -Y verify',
      'preflight',
      '-H',
      'HOSTNAME=127.0.0.1',
      'dcs.config.private.example.json',
      'docs/lan.md',
      'firewall',
      '152-ФЗ',
    ];
    for (const token of required) {
      expect(docs.running, token).toContain(token);
    }
  });

  it('ссылается только на известные файлы архива, включая ops', () => {
    const targets = extractRelativeMarkdownLinks(docs.running);

    for (const target of targets) {
      expect(ARCHIVE_KNOWN_TARGETS, target).toContain(target);
    }
    for (const target of ARCHIVE_OPS_FILES) {
      expect(targets, target).toContain(target);
    }
    expect(targets).toContain('docs/lan.md');
    expect(targets).toContain('docs/deployment.md');
    expect(targets).toContain('.env.example');
  });

  it('не ведёт в исходники репозитория и не использует dev-команды', () => {
    expect(docs.running).not.toMatch(/\bnpm\b/);
    expect(docs.running).not.toContain('scripts/');
    expect(docs.running).not.toMatch(/\bpackage\.json\b/);
  });
});

describe('release archive docs: извлечение ссылок', () => {
  it('понимает относительные ссылки, якоря и внешние адреса', () => {
    const markdown = [
      '[a](RUNNING.md)',
      '[b](./docs/lan.md#lan)',
      '[c](https://example.org/docs)',
      '[d](#section)',
      '![img](licenses/README.md "title")',
      '[e](docs/../LICENSE)',
      '[f](mailto:operator@example.org)',
    ].join(' ');

    expect(extractRelativeMarkdownLinks(markdown)).toEqual([
      'RUNNING.md',
      'docs/lan.md',
      'licenses/README.md',
      'LICENSE',
    ]);
  });
});

describe('release archive docs: связка с release.mjs', () => {
  const source = fs.readFileSync(
    path.join(ROOT, 'scripts', 'release.mjs'),
    'utf8',
  );

  it('копирует документы и шаблоны по общему списку, а не dev-README', () => {
    expect(ARCHIVE_COPIED_FILES).toEqual(
      expect.arrayContaining([
        '.env.example',
        'docs/lan.md',
        'docs/deployment.md',
        'dcs.config.example.json',
        'dcs.config.private.example.json',
        'CHANGELOG.md',
        'LICENSE',
        'NOTICE',
      ]),
    );
    expect(ARCHIVE_COPIED_FILES).not.toContain('README.md');
    expect(
      ARCHIVE_COPIED_FILES.some((file) => file.startsWith('scripts/')),
    ).toBe(false);
    expect(ARCHIVE_GENERATED_DOCS).toEqual(['README.md', 'RUNNING.md']);

    expect(source).toContain('for (const relative of ARCHIVE_COPIED_FILES)');
    expect(source).not.toContain("join(root, 'README.md')");
  });

  it('рендерит README и RUNNING из шаблонов до упаковки', () => {
    expect(source).toContain("from './release/archive-docs.mjs'");
    expect(source).toContain('renderArchiveDocs(');
    expect(source).toContain(
      "writeFileSync(join(stageDir, 'README.md'), archiveDocs.readme)",
    );
    expect(source).toContain(
      "writeFileSync(join(stageDir, 'RUNNING.md'), archiveDocs.running)",
    );
  });

  it('копирует ops-набор под операторскими именами из единого списка', () => {
    expect(ARCHIVE_OPS_SOURCES).toEqual([
      { source: 'scripts/dcs-backup.mjs', target: 'ops/dcs-backup.mjs' },
      { source: 'scripts/data-upgrade.mjs', target: 'ops/data-upgrade.mjs' },
      {
        source: 'scripts/deploy/dcs-prod-archive.service',
        target: 'ops/dcs-prod.service',
      },
    ]);
    expect(ARCHIVE_OPS_FILES).toEqual([
      'ops/dcs-backup.mjs',
      'ops/data-upgrade.mjs',
      'ops/dcs-prod.service',
    ]);
    for (const target of ARCHIVE_OPS_FILES) {
      expect(ARCHIVE_KNOWN_TARGETS).toContain(target);
    }

    expect(source).toContain(
      'for (const { source, target } of ARCHIVE_OPS_SOURCES)',
    );
    expect(source).toContain('cpSync(join(root, source), targetPath)');
    expect(source).toContain('...ARCHIVE_OPS_FILES');
  });

  it('не кладёт ops в forbidden и проверяет ops-исходники до сборки', () => {
    const forbidden = source.match(/const forbidden = \[([\s\S]*?)\];/);
    expect(forbidden).not.toBeNull();
    expect(forbidden?.[1]).not.toMatch(/'ops'/);
    expect(forbidden?.[1]).toContain("'scripts'");
    expect(source).toContain(
      '...ARCHIVE_OPS_SOURCES.map((entry) => entry.source)',
    );
  });

  it('делает link-check после лицензий и до упаковки', () => {
    const render = source.indexOf('renderArchiveDocs(');
    const startScript = source.indexOf(
      "writeFileSync(join(stageDir, 'start.js'), startScript)",
    );
    const licenses = source.indexOf('collectLicenseBundle(');
    const links = source.indexOf('checkArchiveLinks(stageDir)');
    const packing = source.indexOf("console.log('release: packing tar.gz')");

    expect(render).toBeGreaterThan(-1);
    expect(startScript).toBeGreaterThan(render);
    expect(licenses).toBeGreaterThan(startScript);
    expect(links).toBeGreaterThan(licenses);
    expect(packing).toBeGreaterThan(links);

    expect(source).toContain("from './release/archive-links.mjs'");
    expect(source).toContain('for (const error of linkReport.errors)');
  });

  it('падает с понятной ошибкой, если документов или ops-исходников нет до сборки', () => {
    expect(source).toContain('missingArchiveSources');
    expect(source).toContain('нет файлов для архива');
    expect(source).toContain('ARCHIVE_COPIED_FILES');
    expect(source).toContain(
      '...ARCHIVE_OPS_SOURCES.map((entry) => entry.source)',
    );
    expect(source).toContain('ops-скрипты и unit');
  });
});
