#!/usr/bin/env node
/**
 * ============================================================================
 *  scripts/quality/check-dead-code.mjs — мёртвые экспорты и файлы
 * ============================================================================
 *
 *  Зачем. За этапы разделения редакций в `src/` накопились экспорты и файлы,
 *  на которые никто не ссылается: `export-import-dialog.tsx` (270 строк),
 *  `lib/security/index.ts`, схемы DH2, синхронный двойник `hashRecoveryPhrase`.
 *  ESLint видит только локальные символы, `tsc` не включает noUnusedLocals, а
 *  экспорты и файлы не проверяет никто. Гейт закрывает именно эту дыру.
 *
 *  Что считается мёртвым:
 *    • `dead`   — экспорт без единой ссылки вне файла объявления;
 *    • `test-only` — ссылки есть, но только из тестов;
 *    • `export-only` — ссылки только внутри своего файла (не гейтится, D2);
 *    • мёртвый файл — исходник `src/`, который никто не импортирует.
 *
 *  Чего скрипт НЕ видит (осознанно, см. docs/development.md):
 *    • мёртвые локальные функции и переменные — это ESLint no-unused-vars;
 *    • неиспользуемые npm-зависимости — `npm run deps:check` (knip);
 *    • мёртвые ассеты (PNG/ICO/CSS) — `npm run assets:check`.
 *
 *  Исключения (без них гейт ложно падал бы на точках входа):
 *    • `src/app/**`, `instrumentation.ts`, `middleware.ts` — Next;
 *    • `games/<id>/{index,ui,sheet,create-form}` — `plugin.json` и `import()`;
 *    • `*.generated.ts` и файлы с заголовком `AUTO-GENERATED` (DH2-данные
 *      собирает `games/dh2/scripts/generate.mjs`, правка файла отменяется);
 *    • цели динамического `import('…')` — модуль живёт ради ленивой загрузки;
 *    • `<file>#<export>` из `plugin.json` — контракт манифеста, а не импорт;
 *    • `src/components/ui/**` — вендоренный shadcn: неиспользуемый
 *      `Dialog.close`/`Sheet.trigger` не «мёртвый код команды» (D10).
 *
 *  Храповики:
 *    • allowlist (`dead-code-allowlist.json`) — запись без `reason` или запись,
 *      которая уже не нужна, роняет проверку (D8);
 *    • `test-only` держится потолком `TEST_ONLY_MAX`: новые тест-симы можно
 *      добавлять только осознанно, поднимая число в том же коммите (D4).
 *
 *  Использование:
 *    npm run deadcode:check            # отчёт + exit 1 при нарушениях
 *    npm run deadcode:check -- --json  # машинный отчёт для CI/отладки
 *
 *  Связано: scripts/predeploy.sh, docs/testing.md, docs/development.md,
 *  scripts/quality/dead-code-allowlist.json, tests/unit/dead-code-check.test.ts.
 * ============================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '../..');

/**
 * Потолок `test-only` (храповик, D4). 81 — фактический замер после того, как
 * parity-тест DH1/DH2 перестал прятать ссылки за структурным кастом: к трём
 * копиям-симам (`STAT_UPGRADE_STEP`, `statTotal`, `TRAINING_KEYS`) добавилось
 * видимое использование. Новый тест-сим — осознанное изменение: удалить
 * прод-мёртвое или поднять потолок в том же коммите.
 *
 * 93 — осознанное повышение в SEC2: лимитер-снапшот, квоты, CSP/CSRF и TOTP
 * проверяются юнитами через те же экспорты, которыми пользуется рантайм.
 * 96 — фабрика wake-lock контроллера: юнит подставляет фейковое окружение
 * браузера, прод использует тот же код через singleton. Прод-мёртвых
 * экспортов нет; новые имена не должны тянуть потолок дальше без причины.
 *
 * 98 — фундамент почты (этап 1.2): lookupEmailOwner и claim/release индекса
 * адресов покрыты юнитами до подключения роутов подтверждения/сброса на
 * этапе 2. После этапа 2 эти символы используются рантаймом, и потолок
 * возвращается к 96.
 *
 * 105 — P1 закрыл API партий: store/access/grants/invites используются
 * роутами. Остались осознанные тест-симы (parseIncomingGrants, hashInviteCode,
 * findPartyByInviteCode, revokePartyGrantsForCharacter) — 98 недостижим без
 * удаления покрытия; потолок опущен со 114 до фактических 105.
 *
 * 99 — D&D 5e перешёл на собственную `DND5E_SCHEMA_VERSION`, поэтому SDK-константа
 * `CURRENT_SCHEMA_VERSION` больше не импортируется рантаймом: она остаётся
 * публичным контрактом Plugin API, и её используют только host-тесты DH.
 * Потолок поднят на 1 осознанно; когда SDK-константа уйдёт из публичного API,
 * потолок вернётся к 98.
 *
 * 124 — LOCATIONS: на этапе 1 новые экспорты модели/валидатора были
 * тест-симами (потолок поднимался до 137), но сервис, API и UI этапов 3–5
 * подключили их, поэтому потолок опущен до фактических 124. Дальше — только
 * вниз или с новой причиной.
 *
 * 125 — GM-RUN: один новый тест-сим порталов/миграции (сцена v5/portable
 * 5.2) поверх 124; после подключения к рантайму или удаления — опустить.
 *
 * 126 → 124 — DIORAMA: этап 1 держал `DioramaSvg` только в тестах; на этапе 3
 * он вошёл в ТВ-экран, а тест-хелперы вида карты остались приватными, поэтому
 * потолок опущен до фактических 124. Дальше — только вниз или с новой причиной.
 *
 * 121 — манифест `.bak` (`src/lib/storage/policy`):
 * его читает только тест соответствия писателей и флагов `{ backup: true }`,
 * в рантайме запись решение о бэкапе берёт из аргумента вызова, а не из
 * манифеста. Это осознанный тест-сим политики, а не мёртвый экспорт.
 *
 * 154 — D71–D73: новые тест-симы UI-модулей (кастомный холст локации,
 * URL-память вкладки Scenes, панорама просмотрщика сцены, режимы ножа и
 * пресеты масштаба). Это осознанные экспорты для unit/e2e-тестов; при
 * подключении к рантайму или удалении — опустить.
 *
 * Потолок `TEST_ONLY_MAX = 178` держит фактическое число после SCENE_WORKFLOW (D80):
 * +4 дал публичный вход почты (`src/lib/mail/index.ts`): он реэкспортирует
 * очередь и токены, поэтому `EnqueueMailInput` и TTL/лимит константы, которые
 * в проде живут внутри своих модулей, стали видны как тест-симы — их читают
 * интеграционные тесты. +5 дал вход переноса: `export-utils` собирается в
 * браузере через динамический `import()`, а после реэкспорта из входа пять
 * сборщиков конверта видны только тестам (статическая ссылка их не ловит). Потолок 111 держался после SYSTEMS:
 * +5 к 99 дала карта юридических данных (`src/lib/legal/data-map.ts`), ещё
 * +5 — parity-манифест экспорта (`src/lib/transfer/export-manifest.ts`); оба
 * по замыслу потребляются только тестами (гейты «текст = код» и полноты
 * экспорта), поэтому это осознанные тест-симы, а не мёртвый прод-экспорт.
 * +2 пришли с переносом display-адаптера в сцену: `toRenderModel` и
 * `SceneTokenPresentation` теперь импортируются только движком (внутри
 * файла) и тестами, хотя экспортируются как часть API render-model. Опускать потолок можно
 * только вместе с осознанным удалением тест-симов (`listPluginManifests`,
 * `loadGamePluginEngine`, `loadGameModule`, `getGameModuleAsync`,
 * `getGamePluginAsync`, `getLoadedGamePluginEngine` и т.п.), а не «на
 * единицу», иначе храповик перестаёт ловить новый мёртвый код. Реальный
 * уровень виден в `--json`-отчёте.
 *
 * 176 — S0 (ядро кривых, этап 1 SCENE_CURVES): публичный фасад
 * `ops/curve/index.ts` (booleanCurved, splitRegionByLine, сегменты,
 * пересечения, разбиение, уплотнение, регионы, петли, адаптеры) пока
 * потребляют только unit-тесты и корпус: нож подключает разбиение в этапе 4,
 * точный CSG — в SCENE_CSG, рендер/хит — в этапе 3. Как только они начнут
 * импортировать фасад, потолок опускается до фактического (храповик вниз).
 * `+22` к 154 — экспорты `ops/curve`, задействованные тестами (20 после
 * первых curve-тестов и ещё 2 после тестов сегментов/адаптеров). После
 * волны v7 часть экспортов ядра подключили edit/diorama/knife, а новые
 * SVG/адаптеры/knife-хелперы добавили тест-симы: фактический замер 175,
 * потолок опущен до 175.
 *
 * 177 — SCENE_CSG этап 3: UI и превью перешли на rich API `booleanOperation`
 * (он ушёл из test-only), а обёртки `mergePrimitives`/`subtractFromPrimitives`
 * (публичный контракт `@/lib/scene`: совместимость и тесты) и экспорт
 * `computeBooleanResult` (считает превью и проверяется тестами) остались без
 * прод-вызовов. Потолок поднят на 2 осознанно; при удалении обёрток или
 * возврате прод-вызова — опустить.
 *
 * 180 — SCENE_TRANSFORM (D74c): публичная математика аффинной матрицы v8 на
 * этапе 1 была test-only (валидация звала `matrixDet`/`matrixSingularValues`/
 * `roundSceneMatrix`/`isIdentityMatrix`), а мировой слой и рендер этапа 2
 * подключили `applyMatrix`/`matrixSvd`/`decomposeSceneMatrix` — счёт вернулся
 * к прежнему потолку. Остаются test-only до своих этапов:
 * `multiplyMatrices`/`invertMatrix`/`composeSceneMatrix` (редактор, этап 3) и
 * `toWorldSegments` (нож/CSG, этап 4); `upgradeSceneV7` уже используется
 * импортом portable. После этапов 3–4 потолок опускается до фактического.
 *
 * 225 — SCENE_ADVANCED D83 (G3+G4+G5, без бампа): +48 тест-симов публичного
 * API новых модулей — LOD/подписи (`curve-sampling` 6, `label-layout` 2,
 * `scene-lod` 2: `arcStepsForSweep` стал test-only после удаления мёртвого
 * `arcStepsForProfile`), vertex
 * (`vertex-edit` 1, `vertex-arc` 3, `scene-vertex-edit` 5), G5-core
 * (`user-templates` 8, `export-plan` 5, `clipboard` 4, `duplicate-scene` 2,
 * `templates` 2, `scene-export` 1), слои/шаблоны/буфер UI (`scene-layer-model`
 * 3, `scene-template-picker` 2, `use-scene-clipboard` 2). Это осознанные
 * публичные точки входа для unit/e2e-тестов и будущего v11; мёртвых
 * прод-экспортов нет (3 удалены: `SceneSceneActions`, `SceneLayersController`,
 * `arcStepsForProfile`). Потолок опускается по мере подключения к рантайму
 * или удаления тест-симов; долг — в `_BACKLOG.md`.
 */
export const TEST_ONLY_MAX = 225;

/** Файлы, которые Next или генератор вызывает сам, а не по импорту. */
const ENTRY_PATTERNS = [
  /^src\/app\//,
  /^src\/instrumentation\.ts$/,
  /^src\/middleware\.ts$/,
  /^src\/proxy\.ts$/,
  /^src\/games\/[^/]+\/(index|ui|sheet|create-form)\.(ts|tsx)$/,
  /\.generated\.ts$/,
];

const isTestPath = (file) =>
  /(^|\/)tests?\//.test(file) ||
  /\.(test|spec)\.[tj]sx?$/.test(file) ||
  /(^|\/)__tests__\//.test(file);

const isUiKit = (file) => file.startsWith('src/components/ui/');

/** Признак сгенерированного файла — заголовок, а не имя (D9). */
const hasGeneratedHeader = (text) => /AUTO-GENERATED/.test(text.slice(0, 2000));

const toPosix = (value) => value.split(path.sep).join('/');

function readJsonIfExists(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Цели `<file>#<export>` из всех `plugin.json`: это контракт манифеста,
 * а не импорт, и сканер ссылок их не видит.
 */
function collectManifestTargets(root) {
  const targets = new Set();
  const dir = path.join(root, 'src', 'games');
  if (!fs.existsSync(dir)) return targets;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = path.join(dir, entry.name, 'plugin.json');
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = readJsonIfExists(manifestPath);
    if (!manifest) continue;

    const visit = (value) => {
      if (typeof value === 'string') {
        const hash = value.indexOf('#');
        if (hash > 0) {
          const file = `src/games/${entry.name}/${value.slice(0, hash)}`;
          targets.add(`${file}::${value.slice(hash + 1)}`);
          targets.add(file);
        }
        return;
      }
      if (value && typeof value === 'object') {
        for (const nested of Object.values(value)) visit(nested);
      }
    };
    visit(manifest);
  }
  return targets;
}

/**
 * Разбор программы: экспорты, ссылки, импортированные файлы.
 *
 * @returns {{
 *   exports: Array<{file: string, line: number, name: string, status: string}>,
 *   deadFiles: string[],
 *   counts: {used: number, dead: number, exportOnly: number, testOnly: number},
 * }}
 */
export function analyze(root = DEFAULT_ROOT) {
  const configPath = path.join(root, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) {
    throw new Error(
      `не читается tsconfig.json: ${ts.flattenDiagnosticMessageText(config.error.messageText, '\n')}`,
    );
  }
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  const isTestFile = (file) => isTestPath(file);

  const program = ts.createProgram(
    parsed.fileNames.filter(
      (file) =>
        !file.includes('node_modules') &&
        !file.includes(`${path.sep}.next${path.sep}`),
    ),
    parsed.options,
  );
  const checker = program.getTypeChecker();
  const relOf = (file) => toPosix(path.relative(root, file));

  const manifestTargets = collectManifestTargets(root);

  /** Файлы, подтянутые динамическим `import('…')`: их экспорты не гейтятся. */
  const dynamicTargets = new Set();
  /** Все файлы, на которые есть статический импорт/реэкспорт. */
  const importedFiles = new Set();

  const resolveSpecifier = (specifier, fromFile) => {
    const resolved = ts.resolveModuleName(
      specifier,
      fromFile,
      parsed.options,
      ts.sys,
    ).resolvedModule;
    return resolved ? toPosix(path.normalize(resolved.resolvedFileName)) : null;
  };

  const sourceFiles = program
    .getSourceFiles()
    .filter((source) => !source.isDeclarationFile);

  for (const source of sourceFiles) {
    const fromFile = source.fileName;
    const visit = (node) => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        const specifier = node.moduleSpecifier;
        if (specifier && ts.isStringLiteral(specifier)) {
          const resolved = resolveSpecifier(specifier.text, fromFile);
          if (resolved) importedFiles.add(resolved);
        }
      }
      // import('…') — ленивая загрузка: цель живёт ради неё. Только из
      // прод-кода: тесты тоже импортируют модули динамически (изоляция,
      // vi.mock), но это не делает модуль «точкой входа» — иначе из анализа
      // выпадают identity/index, shared/defaults и другие живые файлы.
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const resolved = resolveSpecifier(node.arguments[0].text, fromFile);
        if (resolved) {
          importedFiles.add(resolved);
          if (!isTestFile(relOf(fromFile))) dynamicTargets.add(resolved);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  // ── 1. Экспорты, объявленные в src ───────────────────────────────────────
  const declSymbols = new Map();

  for (const source of sourceFiles) {
    const file = relOf(source.fileName);
    if (!file.startsWith('src/')) continue;
    if (isTestFile(file)) continue;
    if (isUiKit(file)) continue;
    if (ENTRY_PATTERNS.some((pattern) => pattern.test(file))) continue;
    if (hasGeneratedHeader(source.text)) continue;
    if (dynamicTargets.has(toPosix(path.normalize(source.fileName)))) continue;

    const moduleSymbol = checker.getSymbolAtLocation(source);
    if (!moduleSymbol) continue;

    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      let symbol = exported;
      if (symbol.flags & ts.SymbolFlags.Alias) {
        try {
          symbol = checker.getAliasedSymbol(symbol);
        } catch {
          /* оставляем исходный символ */
        }
      }
      if (!symbol?.declarations?.length) continue;

      const declaration =
        symbol.declarations.find(
          (item) => !item.getSourceFile().isDeclarationFile,
        ) ?? symbol.declarations[0];
      const declaredIn = relOf(declaration.getSourceFile().fileName);
      if (!declaredIn.startsWith('src/') || isTestFile(declaredIn)) continue;

      if (!declSymbols.has(symbol)) {
        const { line } = declaration
          .getSourceFile()
          .getLineAndCharacterOfPosition(declaration.getStart());
        declSymbols.set(symbol, {
          file: declaredIn,
          line: line + 1,
          name: exported.getName(),
        });
      }
    }
  }

  // ── 2. Ссылки на экспорты ────────────────────────────────────────────────
  const references = new Map(); // ts.Symbol -> Set<file>
  const record = (symbol, file) => {
    if (!symbol) return;
    if (!references.has(symbol)) references.set(symbol, new Set());
    references.get(symbol).add(file);
  };

  const resolveSymbol = (node) => {
    let symbol = checker.getSymbolAtLocation(node);
    if (!symbol) return null;
    if (symbol.flags & ts.SymbolFlags.Alias) {
      try {
        symbol = checker.getAliasedSymbol(symbol);
      } catch {
        return symbol;
      }
    }
    return symbol;
  };

  const isDeclarationName = (node) => {
    const parent = node.parent;
    if (!parent) return false;
    const named = [
      ts.isVariableDeclaration,
      ts.isFunctionDeclaration,
      ts.isClassDeclaration,
      ts.isInterfaceDeclaration,
      ts.isTypeAliasDeclaration,
      ts.isEnumDeclaration,
      ts.isEnumMember,
      ts.isParameter,
      ts.isPropertySignature,
      ts.isMethodSignature,
      ts.isPropertyDeclaration,
      ts.isMethodDeclaration,
      ts.isTypeParameterDeclaration,
      ts.isImportSpecifier,
      ts.isImportClause,
      ts.isNamespaceImport,
      ts.isExportSpecifier,
      ts.isModuleDeclaration,
    ].some((guard) => guard(parent));
    return named && parent.name === node;
  };

  // Ссылки ищем во всей программе, включая корневые конфиги: только
  // `next.config.ts` импортирует `readGitCheckoutSync`, и без него живой
  // экспорт выглядел бы мёртвым.
  for (const source of sourceFiles) {
    const file = relOf(source.fileName);
    const visit = (node) => {
      if (ts.isIdentifier(node)) {
        if (!isDeclarationName(node)) {
          if (ts.isShorthandPropertyAssignment(node.parent)) {
            record(
              checker.getShorthandAssignmentValueSymbol(node.parent),
              file,
            );
          }
          record(resolveSymbol(node), file);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  // ── 3. Классификация ─────────────────────────────────────────────────────
  const exportsReport = [];
  for (const [symbol, meta] of declSymbols) {
    if (manifestTargets.has(`${meta.file}::${meta.name}`)) continue;
    if (manifestTargets.has(meta.file)) continue;

    const referenceFiles = [...(references.get(symbol) ?? [])];
    const outside = referenceFiles.filter((file) => file !== meta.file);
    const nonTest = outside.filter((file) => !isTestFile(file));

    let status = 'used';
    if (outside.length === 0 && referenceFiles.length === 0) status = 'dead';
    else if (outside.length === 0) status = 'export-only';
    else if (nonTest.length === 0) status = 'test-only';

    exportsReport.push({ ...meta, status });
  }

  // ── 4. Мёртвые файлы ─────────────────────────────────────────────────────
  const deadFiles = [];
  for (const source of sourceFiles) {
    const file = relOf(source.fileName);
    if (!file.startsWith('src/')) continue;
    if (isTestFile(file)) continue;
    if (ENTRY_PATTERNS.some((pattern) => pattern.test(file))) continue;
    if (hasGeneratedHeader(source.text)) continue;
    if (manifestTargets.has(file)) continue;
    if (importedFiles.has(toPosix(path.normalize(source.fileName)))) continue;
    deadFiles.push(file);
  }

  const counts = { used: 0, dead: 0, 'export-only': 0, 'test-only': 0 };
  for (const item of exportsReport) counts[item.status] += 1;

  return {
    exports: exportsReport.sort(
      (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
    ),
    deadFiles: deadFiles.sort(),
    counts,
  };
}

/**
 * Сверка отчёта с allowlist и потолками. Возвращает список нарушений.
 */
export function validate(report, allowlist, limits = {}) {
  const problems = [];
  const entries = Array.isArray(allowlist?.allowed) ? allowlist.allowed : [];
  const deadKeys = new Set(
    report.exports
      .filter((item) => item.status === 'dead')
      .map((item) => `${item.file}::${item.name}`),
  );

  const used = new Set();
  for (const entry of entries) {
    if (
      !entry ||
      typeof entry.file !== 'string' ||
      typeof entry.name !== 'string'
    ) {
      problems.push(
        `allowlist: запись без file/name: ${JSON.stringify(entry)}`,
      );
      continue;
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      problems.push(
        `allowlist: нет reason у ${entry.file}::${entry.name} (D8)`,
      );
      continue;
    }
    const key = `${entry.file}::${entry.name}`;
    if (!deadKeys.has(key)) {
      problems.push(
        `allowlist: запись больше не нужна — ${key} (удалить из allowlist)`,
      );
      continue;
    }
    used.add(key);
  }

  for (const key of deadKeys) {
    if (used.has(key)) continue;
    const item = report.exports.find(
      (entry) => `${entry.file}::${entry.name}` === key,
    );
    problems.push(
      `мёртвый экспорт: ${item.file}:${item.line} ${item.name} — удалить или внести в allowlist с reason`,
    );
  }

  for (const file of report.deadFiles) {
    problems.push(
      `мёртвый файл: ${file} — нет импортёров (входы Next и плагинов не считаются)`,
    );
  }

  const testOnlyMax = limits.testOnlyMax ?? TEST_ONLY_MAX;
  if (report.counts['test-only'] > testOnlyMax) {
    problems.push(
      `test-only вырос: ${report.counts['test-only']} > ${testOnlyMax}. Новый тест-сим — осознанное решение: удалить прод-мёртвое или поднять потолок в том же коммите (D4)`,
    );
  }

  return problems;
}

function formatReport(report, problems) {
  const lines = [];
  lines.push(
    `экспортов: ${report.exports.length} (used ${report.counts.used}, dead ${report.counts.dead}, export-only ${report.counts['export-only']}, test-only ${report.counts['test-only']})`,
  );
  lines.push(`мёртвых файлов: ${report.deadFiles.length}`);

  const dead = report.exports.filter((item) => item.status === 'dead');
  if (dead.length > 0) {
    lines.push('', 'мёртвые экспорты:');
    for (const item of dead)
      lines.push(`  ${item.file}:${item.line}  ${item.name}`);
  }
  if (report.deadFiles.length > 0) {
    lines.push('', 'мёртвые файлы:');
    for (const file of report.deadFiles) lines.push(`  ${file}`);
  }
  if (problems.length > 0) {
    lines.push('', 'нарушения:');
    for (const problem of problems) lines.push(`  ✗ ${problem}`);
  }
  return lines.join('\n');
}

function main(argv) {
  const json = argv.includes('--json');
  const root = DEFAULT_ROOT;
  const allowlistPath = path.join(HERE, 'dead-code-allowlist.json');

  let allowlist = { allowed: [] };
  if (fs.existsSync(allowlistPath)) {
    allowlist = readJsonIfExists(allowlistPath);
    if (!allowlist) {
      console.error(
        `✗ ${toPosix(path.relative(root, allowlistPath))}: невалидный JSON`,
      );
      process.exit(1);
    }
  }

  const report = analyze(root);
  const problems = validate(report, allowlist);

  if (json) {
    process.stdout.write(
      `${JSON.stringify({ ...report, problems, limits: { testOnlyMax: TEST_ONLY_MAX } }, null, 2)}\n`,
    );
  } else {
    console.log(formatReport(report, problems));
    if (problems.length === 0) {
      console.log('\n✓ мёртвого кода вне allowlist нет');
    }
  }

  process.exit(problems.length === 0 ? 0 : 1);
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  main(process.argv.slice(2));
}
