/**
 * ─── LANDMARK: RELEASE LICENSE BUNDLE ──────────────────────────────────────
 * Комплект сторонних лицензий для релизного архива. Собирается из
 * фактического stage: пакеты `node_modules`, вендоренные ассеты из
 * `public/vendor`, тексты `OFL` шрифтов. Результат — файлы `licenses/*`,
 * которые `scripts/release.mjs` пишет в архив до упаковки.
 *
 * Почему генерация, а не закоммиченные копии: состав поставки зависит от
 * платформы и от того, что реально трассировал Next (например, `sharp` с
 * libvips). Коммит разъезжается с артефактом, генерация — нет. Источники
 * текстов для вендоренных ассетов лежат рядом с самими ассетами
 * (`public/vendor/<x>/LICENSE`), шрифтов — рядом со шрифтами в `src/`.
 *
 * Контракт: `collectLicenseBundle({ stageDir, repoRoot })` возвращает
 * `{ files: [{ path, content }], report }`; `assertComplete` превращает
 * неполноту в ошибку упаковки. Модуль не пишет на диск — это делает
 * `release.mjs`, поэтому функции проверяются unit-тестом на фикстурах.
 *
 * Тексты пакетов группируются по лицензии: одна каноническая копия текста на
 * лицензию (copyright-строки без персональных абзацев) плюс таблица
 * copyright по пакетам в `licenses/README.md`. Если тексты одного SPDX у
 * разных пакетов расходятся больше, чем copyright-строкой, — это ошибка:
 * значит нужен новый текст, а не автогруппировка.
 */
import fs from 'node:fs';
import path from 'node:path';

const LICENSE_FILE = /^(?:licen[cs]e|copying)(?:\.(?:md|txt|markdown))?$/i;
const NOTICE_FILE = /^notice(?:\.(?:md|txt))?$/i;
// Строка-утверждение об авторском праве: с заглавной Copyright или знаком ©.
// Тело Apache-2.0 содержит строки, начинающиеся со строчной «copyright
// notice…», — это не утверждение, их из текста лицензии не выкидываем.
const COPYRIGHT_LINE = /^(?:Copyright\b|©)/;

/**
 * Вендоренные ассеты, у которых нет npm-пакета в поставке: версия и текст
 * лицензии закреплены рядом с самим файлом. `marker` — признак того, что
 * ассет реально попал в stage.
 */
const VENDORED_ASSETS = [
  {
    assetDir: 'public/vendor/scalar',
    marker: /^api-reference-\d+\.\d+\.\d+\.js$/,
    licenseFile: 'public/vendor/scalar/LICENSE',
    spdx: 'MIT',
    title: 'Scalar API Reference',
    out: 'licenses/vendor/scalar.txt',
  },
  {
    assetDir: 'public/vendor/xlsx',
    marker: /^xlsx\.mini\.min\.js$/,
    licenseFile: 'public/vendor/xlsx/LICENSE',
    spdx: 'Apache-2.0',
    title: 'SheetJS (xlsx mini)',
    out: 'licenses/vendor/xlsx.txt',
  },
];

export class LicenseBundleError extends Error {
  constructor(problems) {
    super(`комплект лицензий неполон: ${problems.join('; ')}`);
    this.name = 'LicenseBundleError';
    this.problems = problems;
  }
}

function readIfExists(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function listDir(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** Первый по алфавиту файл, подходящий под шаблон (LICENSE, LICENSE.md, …). */
function findLicenseFile(dir, pattern) {
  const names = listDir(dir)
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  return names.length > 0 ? path.join(dir, names[0]) : null;
}

/** SPDX-идентификатор из `package.json`: строка, `{type}` или массив. */
function licenseIdOf(manifest) {
  const raw = manifest.license ?? manifest.licenses;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (raw && typeof raw.type === 'string') return raw.type;
  if (Array.isArray(raw)) {
    const ids = raw
      .map((item) => (typeof item === 'string' ? item : item?.type))
      .filter((item) => typeof item === 'string' && item);
    if (ids.length > 0) return ids.join(' OR ');
  }
  return 'UNKNOWN';
}

function slug(value) {
  return String(value)
    .replace(/[^A-Za-z0-9.+-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Текст без copyright-строк — общая часть лицензии для сверки и вывода. */
export function canonicalText(text) {
  return `${text
    .split('\n')
    .filter((line) => !COPYRIGHT_LINE.test(line.trim()))
    .join('\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`;
}

/**
 * Текст для сверки: без заголовка лицензии («MIT License» / «The MIT
 * License (MIT)»), пробелов и регистра заголовков. Расхождение тел — сигнал,
 * что автогруппировка неверна и нужен отдельный текст.
 */
function comparableText(text) {
  const lines = canonicalText(text).split('\n');
  while (
    lines.length > 0 &&
    /^(?:the\s+)?[a-z0-9.() -]*licen[cs]e(?:\s*\([^)]*\))?$/i.test(
      lines[0].trim(),
    )
  ) {
    lines.shift();
  }
  return lines.join('\n').replace(/\s+/g, ' ').trim();
}

/** Copyright-строки пакета: их обязаны сохранить MIT/ISC/BSD. */
export function copyrightLines(text) {
  if (!text) return [];
  return [
    ...new Set(
      text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => COPYRIGHT_LINE.test(line)),
    ),
  ];
}

/**
 * Все пакеты stage: `node_modules/@scope/name`, вложенные `node_modules`
 * обходятся рекурсивно, каталог считается пакетом при наличии
 * `package.json`. Порядок — по имени, чтобы отчёт и тесты были стабильны.
 */
export function scanPackages(nodeModulesDir, found = []) {
  for (const entry of listDir(nodeModulesDir)) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const dir = path.join(nodeModulesDir, entry.name);
    if (entry.name.startsWith('@')) {
      scanPackages(dir, found);
      continue;
    }
    const manifestPath = path.join(dir, 'package.json');
    if (!fs.existsSync(manifestPath)) continue;

    let manifest = {};
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      // Битый манифест в поставке — повод сообщить, а не молча пропустить.
      found.push({
        name: entry.name,
        version: '0.0.0',
        license: 'UNKNOWN',
        dir,
        text: null,
        notice: null,
        copyright: [],
        broken: true,
      });
      continue;
    }

    const licenseFile = findLicenseFile(dir, LICENSE_FILE);
    const noticeFile = findLicenseFile(dir, NOTICE_FILE);
    found.push({
      name: typeof manifest.name === 'string' ? manifest.name : entry.name,
      version:
        typeof manifest.version === 'string' ? manifest.version : '0.0.0',
      license: licenseIdOf(manifest),
      dir,
      text: licenseFile ? readIfExists(licenseFile) : null,
      notice: noticeFile ? readIfExists(noticeFile) : null,
      copyright: [],
      broken: false,
    });

    const nested = path.join(dir, 'node_modules');
    if (fs.existsSync(nested)) scanPackages(nested, found);
  }
  return found;
}

/** Тексты `OFL` шрифтов: ядро (`src/app/fonts`) и ассеты игровых плагинов. */
export function collectFontLicenses(repoRoot) {
  const fonts = [];
  const appFonts = path.join(repoRoot, 'src', 'app', 'fonts');
  for (const entry of listDir(appFonts)) {
    if (entry.isFile() && /^OFL-.+\.txt$/i.test(entry.name)) {
      fonts.push({
        label: entry.name.replace(/^OFL-|\.txt$/gi, ''),
        src: path.join(appFonts, entry.name),
        out: `licenses/fonts/${entry.name}`,
      });
    }
  }
  const gamesDir = path.join(repoRoot, 'src', 'games');
  for (const game of listDir(gamesDir)) {
    if (!game.isDirectory()) continue;
    const file = path.join(gamesDir, game.name, 'assets', 'OFL.txt');
    if (!fs.existsSync(file)) continue;
    fonts.push({
      label: game.name,
      src: file,
      out: `licenses/fonts/OFL-${slug(game.name)}.txt`,
    });
  }
  return fonts.sort((a, b) => a.out.localeCompare(b.out));
}

function vendoredAssetOf(stageDir, repoRoot, spec) {
  const assets = listDir(path.join(stageDir, spec.assetDir)).filter(
    (entry) => entry.isFile() && spec.marker.test(entry.name),
  );
  if (assets.length === 0) return null;

  const license = readIfExists(path.join(repoRoot, spec.licenseFile));
  const readme = readIfExists(path.join(stageDir, spec.assetDir, 'README.md'));
  const version = readme?.match(/\d+\.\d+\.\d+/)?.[0] ?? 'unknown';
  return {
    ...spec,
    version,
    assetFile: path.join(spec.assetDir, assets[0].name),
    license,
    copyright: copyrightLines(license),
  };
}

function renderReadme({ packages, groups, vendored, fonts, notices, notes }) {
  const lines = [
    '# Сторонние лицензии в этой сборке',
    '',
    'Сгенерировано `scripts/release/licenses.mjs` при упаковке архива;',
    'править вручную нельзя. Полный инвентарь зависимостей проекта —',
    '`THIRD-PARTY-NOTICES.md` в корне архива.',
    '',
    '## Пакеты',
    '',
    '| Пакет | Версия | Лицензия | Текст |',
    '| --- | --- | --- | --- |',
  ];
  for (const pkg of packages) {
    lines.push(
      `| \`${pkg.name}\` | ${pkg.version} | ${pkg.license} | \`${groups.get(pkg.license).file}\` |`,
    );
  }

  if (vendored.length > 0) {
    lines.push(
      '',
      '## Вендоренные ассеты',
      '',
      '| Ассет | Версия | Лицензия | Текст |',
      '| --- | --- | --- | --- |',
    );
    for (const item of vendored) {
      lines.push(
        `| \`${item.assetFile}\` | ${item.version} | ${item.spdx} | \`${item.out}\` |`,
      );
    }
  }

  if (fonts.length > 0) {
    lines.push(
      '',
      '## Шрифты (SIL OFL 1.1)',
      '',
      '| Шрифт | Текст лицензии |',
      '| --- | --- |',
    );
    for (const font of fonts) {
      lines.push(`| ${font.label} | \`${font.out}\` |`);
    }
  }

  const copyright = [
    ...packages.flatMap((pkg) =>
      pkg.copyright.map((line) => `- \`${pkg.name}@${pkg.version}\` — ${line}`),
    ),
    ...vendored.flatMap((item) =>
      item.copyright.map((line) => `- \`${item.title}\` — ${line}`),
    ),
  ];
  if (copyright.length > 0) {
    lines.push('', '## Copyright', '', ...copyright);
  }

  if (notices.length > 0) {
    lines.push(
      '',
      '## NOTICE',
      '',
      ...notices.map(
        (item) => `- \`${item.name}@${item.version}\` — \`${item.out}\``,
      ),
    );
  }

  if (notes.length > 0) {
    lines.push('', '## Примечания', '', ...notes.map((note) => `- ${note}`));
  }

  return `${lines.join('\n')}\n`;
}

function renderSourceOffer(lgplPackages) {
  const list = lgplPackages
    .map(
      (pkg) =>
        `- \`${pkg.name}@${pkg.version}\` — LGPL, файлы пакета в архиве (\`node_modules/${pkg.name}\`)`,
    )
    .join('\n');
  return `# Оферта исходного кода LGPL-компонентов

В этой сборке есть библиотеки под LGPL. Они поставляются отдельными файлами,
не изменены и загружаются динамически, поэтому их можно заменить на свою
сборку без пересборки приложения.

${list}

Исходный код доступен:

- sharp — <https://github.com/lovell/sharp> (Apache-2.0);
- libvips — <https://github.com/libvips/libvips> (LGPL-3.0-or-later);
- файлы пресборки libvips для sharp — <https://www.npmjs.com/package/@img/sharp-libvips-linux-x64>.

По запросу оператору предоставляется архив исходников, соответствующий
поставленной версии библиотеки. Текст лицензии — в каталоге \`licenses/\`.
`;
}

/**
 * Собрать комплект лицензий. Не пишет на диск: возвращает файлы и отчёт;
 * `problems` непуст, если поставку нельзя считать полной.
 */
export function collectLicenseBundle({ stageDir, repoRoot }) {
  const problems = [];
  const notes = [];
  const packages = scanPackages(path.join(stageDir, 'node_modules'));

  if (packages.length === 0) {
    problems.push('в node_modules поставки нет ни одного пакета');
  }

  // Трассировка Next копирует в standalone только рабочие файлы пакета, без
  // LICENSE/NOTICE. Поэтому список пакетов берём из поставки, а тексты — из
  // установленного node_modules репозитория; версии обязаны совпадать, иначе
  // текст может относиться к другой редакции лицензии.
  const repoPackages = new Map(
    scanPackages(path.join(repoRoot, 'node_modules')).map((pkg) => [
      pkg.name,
      pkg,
    ]),
  );
  for (const pkg of packages) {
    if (pkg.broken) {
      problems.push(`битый package.json у ${pkg.name}`);
    }
    if (pkg.license === 'UNKNOWN') {
      problems.push(`не указана лицензия у ${pkg.name}`);
    }
    if (pkg.text) continue;
    const source = repoPackages.get(pkg.name);
    if (!source) {
      problems.push(
        `нет установленного пакета ${pkg.name} для текста лицензии`,
      );
      continue;
    }
    if (source.version !== pkg.version) {
      problems.push(
        `версии ${pkg.name} расходятся: поставка ${pkg.version}, репозиторий ${source.version}`,
      );
      continue;
    }
    pkg.text = source.text;
    pkg.notice = source.notice;
  }

  const groups = new Map();
  for (const pkg of [...packages].sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!groups.has(pkg.license)) {
      groups.set(pkg.license, { file: '', packages: [], canonical: null });
    }
    groups.get(pkg.license).packages.push(pkg);
  }

  const files = [];
  for (const [license, group] of groups) {
    const withText = group.packages.filter((pkg) => pkg.text);
    if (withText.length === 0) {
      problems.push(
        `нет файла лицензии у пакетов с ${license}: ${group.packages.map((pkg) => pkg.name).join(', ')}`,
      );
      continue;
    }
    const canonical = canonicalText(withText[0].text);
    const key = comparableText(withText[0].text);
    for (const pkg of withText.slice(1)) {
      if (comparableText(pkg.text) !== key) {
        problems.push(
          `тексты ${license} расходятся: ${withText[0].name} и ${pkg.name}`,
        );
      }
    }
    const file = `licenses/${slug(license)}.txt`;
    group.file = file;
    files.push({ path: file, content: canonical });
    for (const pkg of group.packages) {
      pkg.copyright = copyrightLines(pkg.text);
      if (!pkg.text) {
        notes.push(
          `пакет \`${pkg.name}@${pkg.version}\` не содержит файла лицензии; приведён канонический текст \`${file}\``,
        );
      }
    }
  }
  for (const group of groups.values()) {
    if (!group.file)
      group.file = `licenses/${slug(group.packages[0].license)}.txt`;
  }

  // LGPL: текст обязателен, плюс оферта исходников. Странная поставка, но
  // гейт должен падать громко, а не терять текст.
  const lgplPackages = packages.filter((pkg) => /LGPL/i.test(pkg.license));
  if (lgplPackages.length > 0) {
    const lgplGroup = groups.get(lgplPackages[0].license);
    if (!lgplGroup?.file) {
      problems.push(
        `в поставке LGPL (${lgplPackages.map((pkg) => pkg.name).join(', ')}), но текста лицензии нет`,
      );
    }
    for (const pkg of lgplPackages) {
      pkg.copyright = copyrightLines(pkg.text);
    }
    files.push({
      path: 'licenses/SOURCE-OFFER.md',
      content: renderSourceOffer(lgplPackages),
    });
    notes.push('в поставке есть LGPL — добавлена оферта исходников');
  }

  const notices = [];
  for (const pkg of packages) {
    if (!pkg.notice) continue;
    const file = `licenses/NOTICE-${slug(pkg.name)}.txt`;
    files.push({ path: file, content: pkg.notice.trimEnd() + '\n' });
    notices.push({ name: pkg.name, version: pkg.version, out: file });
  }

  const vendored = VENDORED_ASSETS.map((spec) =>
    vendoredAssetOf(stageDir, repoRoot, spec),
  ).filter(Boolean);
  for (const item of vendored) {
    if (!item.license) {
      problems.push(
        `нет текста лицензии вендоренного ассета ${item.assetFile}`,
      );
      continue;
    }
    files.push({ path: item.out, content: item.license.trimEnd() + '\n' });
  }

  const fonts = collectFontLicenses(repoRoot);
  const stageFonts = listDir(
    path.join(stageDir, '.next', 'static', 'media'),
  ).filter((entry) => entry.isFile() && entry.name.endsWith('.woff2'));
  if (stageFonts.length > 0 && fonts.length === 0) {
    problems.push('в поставке есть .woff2, но текстов OFL не найдено');
  }
  for (const font of fonts) {
    const content = readIfExists(font.src);
    if (!content) {
      problems.push(`не читается текст OFL шрифта ${font.src}`);
      continue;
    }
    files.push({ path: font.out, content });
  }

  files.push({
    path: 'licenses/README.md',
    content: renderReadme({
      packages,
      groups,
      vendored,
      fonts,
      notices,
      notes,
    }),
  });

  return {
    files: files.sort((a, b) => a.path.localeCompare(b.path)),
    report: { packages, vendored, fonts, notices, notes, problems },
  };
}

/** Гейт упаковки: неполный комплект — ошибка, частичного архива быть не должно. */
export function assertComplete(bundle) {
  if (bundle.report.problems.length > 0) {
    throw new LicenseBundleError(bundle.report.problems);
  }
  return bundle;
}
