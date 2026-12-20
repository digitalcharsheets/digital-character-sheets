import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: CHANGELOG GENERATOR TESTS ────────────────────────────────────
 * `scripts/changelog.mjs` — генератор черновика секции из Conventional Commits
 * и проверка `CHANGELOG.md`. Здесь зафиксированы правила отображения типов,
 * формат секций и ошибки валидатора; сам файл проверяется на реальном
 * CHANGELOG, чтобы битая ссылка или пропавшая секция ловились в verify.
 */

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const SCRIPT = path.join(ROOT, 'scripts', 'changelog.mjs');
const CHANGELOG = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
const PACKAGE_VERSION = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'),
).version as string;

interface ParsedCommit {
  hash: string;
  type: string;
  scope: string | null;
  description: string;
  breaking: boolean;
}

interface ChangelogModule {
  parseCommit(commit: {
    hash?: string;
    subject: string;
    body?: string;
  }): ParsedCommit | null;
  classifyCommit(
    parsed: ParsedCommit | null,
    options?: { includeAll?: boolean },
  ): { section: string; bullet: string } | null;
  groupCommits(
    parsed: ParsedCommit[],
    options?: { includeAll?: boolean },
  ): Record<string, string[]>;
  renderSection(input: {
    version?: string;
    date?: string | null;
    groups: Record<string, string[]>;
  }): string;
  validateChangelog(
    text: string,
    options?: { root?: string; version?: string; fileLabel?: string },
  ): string[];
  extractVersionHeadings(text: string): Array<{
    line: number;
    raw: string;
    version: string | null;
    date: string | null;
    valid: boolean;
  }>;
}

let modulePromise: Promise<ChangelogModule> | undefined;

function changelog(): Promise<ChangelogModule> {
  modulePromise ??= import('../../scripts/changelog.mjs').then(
    (module) => module as unknown as ChangelogModule,
  );
  return modulePromise;
}

async function parsed(subject: string, body = ''): Promise<ParsedCommit> {
  const { parseCommit } = await changelog();
  const result = parseCommit({ hash: 'abc1234', subject, body });
  if (!result) throw new Error(`не разобран коммит: ${subject}`);
  return result;
}

describe('changelog: Conventional Commits → секции', () => {
  it('разбирает тип, область, описание и breaking', async () => {
    const { parseCommit } = await changelog();
    expect(
      parseCommit({
        hash: 'abc',
        subject: 'fix(security): убрать токены из логов',
        body: 'BREAKING CHANGE: старый формат не читается',
      }),
    ).toEqual({
      hash: 'abc',
      type: 'fix',
      scope: 'security',
      description: 'убрать токены из логов',
      breaking: true,
    });
    expect(
      parseCommit({ subject: 'feat!: новый контракт', body: '' }),
    ).toMatchObject({ type: 'feat', scope: null, breaking: true });
    expect(parseCommit({ subject: 'Merge branch main', body: '' })).toBeNull();
  });

  it('отображает типы в Added / Changed / Fixed / Security', async () => {
    const { classifyCommit } = await changelog();
    expect(classifyCommit(await parsed('feat(log): хелперы'))).toEqual({
      section: 'Added',
      bullet: '- **log:** хелперы',
    });
    expect(classifyCommit(await parsed('perf(cache): кэш'))).toEqual({
      section: 'Changed',
      bullet: '- **cache:** кэш',
    });
    expect(classifyCommit(await parsed('fix(security): токены'))).toEqual({
      section: 'Security',
      bullet: '- **security:** токены',
    });
    expect(classifyCommit(await parsed('security: граница'))).toEqual({
      section: 'Security',
      bullet: '- граница',
    });
    expect(
      classifyCommit(await parsed('fix(api): ответ'), { includeAll: true }),
    ).toEqual({ section: 'Fixed', bullet: '- **api:** ответ' });
  });

  it('пропускает release-коммиты и шумные типы, пока не задан --all', async () => {
    const { classifyCommit } = await changelog();
    expect(
      classifyCommit(await parsed('chore(release): выпустить 1.0.0')),
    ).toBeNull();
    expect(classifyCommit(await parsed('test(deps): тест'))).toBeNull();
    expect(classifyCommit(await parsed('ci(perf): workflow'))).toBeNull();
    expect(classifyCommit(await parsed('style: формат'))).toBeNull();
    expect(
      classifyCommit(await parsed('test(deps): тест'), { includeAll: true }),
    ).toEqual({ section: 'Changed', bullet: '- **deps:** тест' });
  });

  it('помечает breaking-пункт и сохраняет порядок коммитов', async () => {
    const { groupCommits } = await changelog();
    const commits = [
      await parsed('feat(api): первый'),
      await parsed('fix: второй'),
      await parsed('fix(db): третий', 'BREAKING CHANGE: миграция'),
    ];
    expect(groupCommits(commits)).toEqual({
      Added: ['- **api:** первый'],
      Fixed: ['- второй', '- **BREAKING:** **db:** третий'],
    });
  });
});

describe('changelog: рендер секции', () => {
  it('Unreleased идёт без даты, релиз — с датой и в порядке секций', async () => {
    const { renderSection } = await changelog();
    expect(
      renderSection({
        version: 'Unreleased',
        groups: { Fixed: ['- b'], Added: ['- a'] },
      }),
    ).toBe('## [Unreleased]\n\n### Added\n\n- a\n\n### Fixed\n\n- b\n');
    expect(
      renderSection({
        version: '0.57.0-rc.3',
        date: '2026-12-21',
        groups: { Changed: ['- c'] },
      }),
    ).toBe('## [0.57.0-rc.3] - 2026-12-21\n\n### Changed\n\n- c\n');
  });

  it('отклоняет версию без даты, дату у Unreleased и нереальную дату', async () => {
    const { renderSection } = await changelog();
    expect(() => renderSection({ version: '1.2.3', groups: {} })).toThrow(
      /нужна дата/,
    );
    expect(() =>
      renderSection({ version: 'Unreleased', date: '2026-12-20', groups: {} }),
    ).toThrow(/Unreleased не имеет даты/);
    expect(() =>
      renderSection({ version: '1.2.3', date: '2026-02-31', groups: {} }),
    ).toThrow(/реальной/);
    expect(() =>
      renderSection({
        version: 'not-a-version',
        date: '2026-12-20',
        groups: {},
      }),
    ).toThrow(/semver/);
  });
});

describe('changelog: проверка CHANGELOG.md', () => {
  it('текущий CHANGELOG проходит проверку формата, версии и ссылок', async () => {
    const { validateChangelog } = await changelog();
    expect(validateChangelog(CHANGELOG, { root: ROOT })).toEqual([]);
  });

  it('заголовки версий: Unreleased без даты, релизы с датой', async () => {
    const { extractVersionHeadings } = await changelog();
    const headings = extractVersionHeadings(CHANGELOG);
    expect(headings.length).toBeGreaterThan(50);
    const unreleased = headings.find((h) => h.version === 'Unreleased');
    expect(unreleased).toMatchObject({ date: null, valid: true });
    expect(headings[0]?.version).toBe('Unreleased');
    const current = headings.find((h) => h.version === PACKAGE_VERSION);
    expect(current, `нет секции ${PACKAGE_VERSION}`).toBeTruthy();
    expect(current?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('ловит пропавшую секцию текущей версии и дубль версии', async () => {
    const { validateChangelog } = await changelog();
    const base =
      '## [Unreleased]\n\n## [1.0.0] - 2026-12-20\n\n### Added\n\n- x\n';
    expect(validateChangelog(base, { root: ROOT, version: '1.0.0' })).toEqual(
      [],
    );
    expect(
      validateChangelog(base, { root: ROOT, version: '1.0.1' }).join('\n'),
    ).toMatch(/нет секции для текущей версии 1\.0\.1/);
    expect(
      validateChangelog(`${base}\n## [1.0.0] - 2026-12-21\n`, {
        root: ROOT,
        version: '1.0.0',
      }).join('\n'),
    ).toMatch(/версия 1\.0\.0 уже есть/);
  });

  it('ловит неверный формат заголовка, дату у Unreleased и битую ссылку', async () => {
    const { validateChangelog } = await changelog();
    const badHeading = validateChangelog(
      '## [Unreleased]\n\n## [1.0.0] - 20.12.2026\n\n- x\n',
      { root: ROOT, version: '1.0.0' },
    ).join('\n');
    expect(badHeading).toMatch(/не по формату/);

    const datedUnreleased = validateChangelog(
      '## [Unreleased] - 2026-12-20\n\n## [1.0.0] - 2026-12-20\n\n- x\n',
      { root: ROOT, version: '1.0.0' },
    ).join('\n');
    expect(datedUnreleased).toMatch(/у Unreleased не должно быть даты/);

    const deadLink = validateChangelog(
      '## [Unreleased]\n\n## [1.0.0] - 2026-12-20\n\nСм. [нет](docs/no-such-page.md).\n',
      { root: ROOT, version: '1.0.0' },
    ).join('\n');
    expect(deadLink).toMatch(/ведёт в никуда/);

    // Внешние ссылки, якоря и код не проверяются.
    const ignored = validateChangelog(
      '## [Unreleased]\n\n## [1.0.0] - 2026-12-20\n\n[внешняя](https://example.com/x) и `[код](no.md)`.\n',
      { root: ROOT, version: '1.0.0' },
    );
    expect(ignored).toEqual([]);
  });

  it('CLI --check завершается 0 на текущем репозитории', () => {
    const result = spawnSync(process.execPath, [SCRIPT, '--check'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('CHANGELOG.md в порядке');
  });
});
