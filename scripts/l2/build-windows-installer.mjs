#!/usr/bin/env node
/**
 * ─── LANDMARK: L2 WINDOWS INSTALLER BUILDER ────────────────────────────────
 * Собирает per-user NSIS-установщик `dcs-<version>-win-x64-setup.exe` из
 * L1-комплекта `win-x64` (`scripts/l2/installer.nsi` + `makensis`).
 *
 * Установщик ставит тот же payload, что и комплект, в
 * `%LOCALAPPDATA%\DigitalCharsheets\app` (папку можно изменить на странице
 * выбора каталога) и не требует прав администратора (`RequestExecutionLevel
 * user`). Данные лаунчер держит отдельно, в
 * `%LOCALAPPDATA%\DigitalCharsheets\data`; установщик, обновление и
 * деинсталлятор их не трогают.
 *
 * Ярлыки ведут в `dcs-tray.exe`; в сборку попадает отдельная копия helper из
 * комплекта (`TRAY_HELPER`): установщик извлекает её в `$PLUGINSDIR` и до
 * изменения файлов вызывает `--shutdown --report-running --app-dir $INSTDIR`,
 * поэтому старый helper из установленной папки (или его отсутствие) не мешает.
 * Порядок установки/обновления, staging/откат, LAN через `--allow-lan`,
 * автозапуск и запись в «Параметры → Приложения» описаны в `installer.nsi` и
 * `scripts/l2/README.md`.
 *
 * Сборка требует только `makensis` (Linux: `apt-get install -y nsis`; Windows:
 * установленный NSIS) и работает на Linux и Windows. Автоподпись отложена:
 * если задан `DCS_SIGN_CMD`, команда запускается с путём к setup.exe (путь
 * подставляется вместо `{file}` или добавляется последним аргументом), после
 * чего SHA-256 и размер считаются заново; без переменной сборщик пишет в лог,
 * что setup.exe не подписан.
 *
 * Использование:
 *   node scripts/l2/build-windows-installer.mjs \
 *     [--kit-dir dist/dcs-0.57.0-win-x64] \
 *     [--out dist/dcs-0.57.0-win-x64-setup.exe] \
 *     [--makensis /usr/bin/makensis] [--sign-cmd '...'] \
 *     [--version 0.57.0] [--keep] [--verbose] [--help]
 *
 * Коды возврата: 0 — успех; 1 — ошибка.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(HERE, '../..');
const DEFAULT_TEMPLATE = join(HERE, 'installer.nsi');
const DEFAULT_ICON = join(DEFAULT_ROOT, 'src', 'app', 'favicon.ico');
const DEFAULT_LAN_HELPER = join(HERE, 'lan-access.cmd');
const DEFAULT_VERSION = JSON.parse(
  readFileSync(join(DEFAULT_ROOT, 'package.json'), 'utf8'),
).version;

/** Издатель в «Параметры → Приложения»: совпадает с LICENSE/NOTICE/package.json. */
const PUBLISHER = 'OtherSelf and Ruslan Komlev (ThFree)';
const LAN_HELPER_NAME = 'lan-access.cmd';

/** Обязательные файлы L1-комплекта win-x64; без них установщик не собрать. */
export const REQUIRED_KIT_FILES = [
  'server.js',
  'package.json',
  'start.js',
  'launcher.mjs',
  'desktop-agent.mjs',
  'desktop-ops.mjs',
  'desktop-protocol.mjs',
  'desktop-settings.mjs',
  'desktop-uninstall.mjs',
  'start.cmd',
  'start.command',
  'start.sh',
  'dcs-tray.exe',
  'NOTICE',
  'runtime/node.exe',
];

class InstallerError extends Error {}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function tail(text, limit = 1500) {
  const trimmed = String(text ?? '').trim();
  return trimmed.length > limit ? trimmed.slice(-limit) : trimmed;
}

function assertFile(path, label) {
  if (!existsSync(path)) {
    throw new InstallerError(`${label}: нет файла ${path}`);
  }
  if (!statSync(path).isFile()) {
    throw new InstallerError(`${label}: не файл ${path}`);
  }
}

/** Проверить комплект до упаковки и вернуть сводку по файлам. */
export function validateKitDir(kitDir) {
  const resolved = resolve(kitDir);
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new InstallerError(
      `комплект не найден: ${resolved} (сначала release --kits)`,
    );
  }
  const missing = REQUIRED_KIT_FILES.filter(
    (item) => !existsSync(join(resolved, ...item.split('/'))),
  );
  if (missing.length > 0) {
    throw new InstallerError(
      `в комплекте ${resolved} нет обязательных файлов: ${missing.join(', ')}`,
    );
  }
  if (existsSync(join(resolved, 'data'))) {
    throw new InstallerError(
      `в комплекте ${resolved} есть data/ — данные пользователя не входят в установщик`,
    );
  }
  return { dir: resolved, required: REQUIRED_KIT_FILES.length };
}

/** Текст `lan-access.cmd` для установки: CRLF (cmd.exe разбирает LF со сдвигом). */
export function renderLanAccessCmd({
  source = readFileSync(DEFAULT_LAN_HELPER, 'utf8'),
} = {}) {
  if (!source.includes('netsh advfirewall firewall add rule')) {
    throw new InstallerError(
      'lan-access.cmd: нет команды netsh advfirewall firewall add rule',
    );
  }
  return source.replace(/\r?\n/g, '\r\n');
}

/**
 * Манифест установленных файлов и список для аварийного удаления в кастомной
 * папке. Формат строк: `F|<путь>` — файл, `D|<путь>` — папка (сначала самые
 * глубокие), пути относительно `$INSTDIR` и через `\`. В манифест попадают
 * только payload и lan-access.cmd: data/ и чужие файлы не перечислены и потому
 * не удаляются.
 * @param {string} kitDir
 * @param {{ lanHelperPath?: string }} [options]
 * @returns {{ files: string[], dirs: string[], bytes: number, manifest: string, uninstallFallback: string }}
 */
export function buildPayloadManifest(
  kitDir,
  { lanHelperPath = DEFAULT_LAN_HELPER } = {},
) {
  const kit = validateKitDir(kitDir);
  assertFile(lanHelperPath, 'LAN-помощник');
  const files = [];
  const dirs = [];
  let bytes = 0;
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = relative(kit.dir, full).split(/[\\/]/).join('\\');
      if (entry.isDirectory()) {
        dirs.push(rel);
        visit(full);
      } else if (entry.isFile()) {
        files.push(rel);
        bytes += statSync(full).size;
      }
    }
  };
  visit(kit.dir);
  if (!files.includes(LAN_HELPER_NAME)) files.push(LAN_HELPER_NAME);
  bytes += statSync(lanHelperPath).size;
  files.sort();
  dirs.sort(
    (a, b) => b.split('\\').length - a.split('\\').length || a.localeCompare(b),
  );

  const lines = [
    ...files.map((file) => `F|${file}`),
    ...dirs.map((dir) => `D|${dir}`),
  ];

  const fallback = [];
  for (const entry of readdirSync(kit.dir, { withFileTypes: true }).sort(
    (a, b) => a.name.localeCompare(b.name),
  )) {
    if (entry.name === 'data') continue;
    fallback.push(
      entry.isDirectory()
        ? `RMDir /r "$INSTDIR\\${entry.name}"`
        : `Delete "$INSTDIR\\${entry.name}"`,
    );
  }
  fallback.push(`Delete "$INSTDIR\\${LAN_HELPER_NAME}"`);

  return {
    files,
    dirs,
    bytes,
    manifest: `${lines.join('\n')}\n`,
    uninstallFallback: fallback.map((line) => `      ${line}`).join('\n'),
  };
}

function versionToFour(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version));
  if (!match) {
    throw new InstallerError(`версия "${version}" не в формате X.Y.Z`);
  }
  return `${match[1]}.${match[2]}.${match[3]}.0`;
}

/**
 * Подставить значения в `installer.nsi`; незаполненный плейсхолдер — ошибка.
 * @param {object} [options]
 * @param {string} [options.template]
 * @param {string} [options.version]
 * @param {string} [options.publisher]
 * @param {string} options.payloadGlob
 * @param {string} options.outPath
 * @param {string} options.iconFile
 * @param {string} options.trayHelper
 * @param {string} options.lanHelper
 * @param {string} options.manifestFile
 * @param {number} [options.estimatedSizeKb]
 * @param {string} [options.customUninstallFallback]
 * @returns {string}
 */
export function renderInstallerScript({
  template = readFileSync(DEFAULT_TEMPLATE, 'utf8'),
  version = DEFAULT_VERSION,
  publisher = PUBLISHER,
  payloadGlob,
  outPath,
  iconFile,
  trayHelper,
  lanHelper,
  manifestFile,
  estimatedSizeKb = 0,
  customUninstallFallback = '',
} = {}) {
  for (const [name, value] of Object.entries({
    payloadGlob,
    outPath,
    iconFile,
    trayHelper,
    lanHelper,
    manifestFile,
  })) {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new InstallerError(`renderInstallerScript: не задан ${name}`);
    }
  }
  const replacements = {
    VERSION: String(version),
    VERSION4: versionToFour(version),
    PUBLISHER: publisher,
    PAYLOAD_GLOB: payloadGlob,
    OUT_FILE: outPath,
    ICON_FILE: iconFile,
    TRAY_HELPER: trayHelper,
    LAN_HELPER: lanHelper,
    MANIFEST_FILE: manifestFile,
    ESTIMATED_SIZE_KB: String(
      Math.max(1, Math.ceil(Number(estimatedSizeKb) || 0)),
    ),
    CUSTOM_UNINSTALL_FALLBACK: customUninstallFallback,
  };
  let script = template;
  for (const [key, value] of Object.entries(replacements)) {
    script = script.replaceAll(`{{${key}}}`, value);
  }
  const unresolved = script.match(/\{\{[A-Z0-9_]+\}\}/);
  if (unresolved) {
    throw new InstallerError(
      `installer.nsi: незаполненный плейсхолдер ${unresolved[0]}`,
    );
  }
  return script;
}

/** Найти `makensis`; `DCS_MAKENSIS` важнее PATH. */
export function findMakensis({
  env = process.env,
  probe = (command) => {
    const versionFlag = process.platform === 'win32' ? '/VERSION' : '-VERSION';
    const result = spawnSync(command, [versionFlag], { stdio: 'ignore' });
    return !result.error && result.status === 0;
  },
} = {}) {
  const candidates = [
    env.DCS_MAKENSIS?.trim(),
    'makensis',
    'makensis.exe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (probe(candidate)) return candidate;
  }
  throw new InstallerError(
    'не найден makensis: установите NSIS (Ubuntu/Debian: sudo apt-get install -y nsis; Windows: https://nsis.sourceforge.io) или задайте DCS_MAKENSIS=/path/to/makensis',
  );
}

/**
 * Необязательная OS-подпись setup.exe: `DCS_SIGN_CMD` запускается через shell
 * с путём к файлу (вместо `{file}` или последним аргументом). Команда не
 * печатается в лог: в ней может быть пароль сертификата.
 * @param {object} options
 * @param {string} options.exePath
 * @param {string} [options.signCommand]
 * @param {Record<string, string | undefined>} [options.env]
 * @param {(line: string) => void} [options.log]
 * @returns {{ signed: boolean }}
 */
export function signInstaller({
  exePath,
  signCommand,
  env = process.env,
  log = () => {},
}) {
  const resolvedExe = resolve(exePath);
  assertFile(resolvedExe, 'setup.exe');
  const command = typeof signCommand === 'string' ? signCommand.trim() : '';
  if (!command) {
    log(
      'L2: подпись: DCS_SIGN_CMD не задан — setup.exe не подписан (Windows SmartScreen может показать предупреждение)',
    );
    return { signed: false };
  }
  const quotedExe = `"${resolvedExe}"`;
  const line = command.includes('{file}')
    ? command.replaceAll('{file}', quotedExe)
    : `${command} ${quotedExe}`;
  log('L2: подпись: запускаю DCS_SIGN_CMD');
  const result = spawnSync(line, {
    shell: true,
    cwd: dirname(resolvedExe),
    env: { ...env, DCS_SETUP_FILE: resolvedExe },
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) {
    throw new InstallerError(
      `DCS_SIGN_CMD не запущен: ${errorMessage(result.error)}`,
    );
  }
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  for (const row of output.split(/\r?\n/).filter(Boolean).slice(0, 20)) {
    log(`L2: подпись: ${row.trim()}`);
  }
  if (result.status !== 0) {
    throw new InstallerError(
      `DCS_SIGN_CMD завершился с кодом ${result.status}: ${tail(output, 500)}`,
    );
  }
  assertFile(resolvedExe, 'setup.exe после подписи');
  log('L2: подпись: DCS_SIGN_CMD выполнен');
  return { signed: true };
}

/**
 * Собрать Windows-установщик из L1-комплекта.
 * @param {object} options
 * @param {string} options.kitDir каталог `dist/dcs-<version>-win-x64`
 * @param {string} [options.outPath]
 * @param {string} [options.version]
 * @param {string} [options.publisher]
 * @param {string} [options.templatePath]
 * @param {string} [options.iconPath]
 * @param {string} [options.trayHelperPath] по умолчанию `dcs-tray.exe` из комплекта
 * @param {string} [options.lanHelperPath]
 * @param {string} [options.makensis]
 * @param {string} [options.signCommand] важнее `env.DCS_SIGN_CMD`
 * @param {Record<string, string | undefined>} [options.env]
 * @param {boolean} [options.keep] оставить временный каталог сборки
 * @param {boolean} [options.verbose] печатать вывод makensis
 * @param {(line: string) => void} [options.log]
 */
export function buildWindowsInstaller({
  kitDir,
  outPath,
  version = DEFAULT_VERSION,
  publisher = PUBLISHER,
  templatePath = DEFAULT_TEMPLATE,
  iconPath = DEFAULT_ICON,
  trayHelperPath,
  lanHelperPath = DEFAULT_LAN_HELPER,
  makensis,
  signCommand,
  env = process.env,
  keep = false,
  verbose = false,
  log = () => {},
} = {}) {
  const kit = validateKitDir(kitDir);
  const resolvedOut = resolve(
    outPath ?? join(DEFAULT_ROOT, 'dist', `dcs-${version}-win-x64-setup.exe`),
  );
  const resolvedTrayHelper = resolve(
    trayHelperPath ?? join(kit.dir, 'dcs-tray.exe'),
  );
  assertFile(templatePath, 'шаблон installer.nsi');
  assertFile(iconPath, 'иконка');
  assertFile(resolvedTrayHelper, 'helper трея (dcs-tray.exe)');
  assertFile(lanHelperPath, 'LAN-помощник');
  const workRoot = mkdtempSync(join(tmpdir(), 'dcs-l2-installer-'));
  const scriptPath = join(workRoot, 'installer.nsi');
  const lanHelperFile = join(workRoot, LAN_HELPER_NAME);
  const manifestFile = join(workRoot, 'installed-files.txt');
  let report;
  try {
    log(`L2: комплект ${kit.dir}`);
    writeFileSync(
      lanHelperFile,
      renderLanAccessCmd({ source: readFileSync(lanHelperPath, 'utf8') }),
    );
    const payload = buildPayloadManifest(kit.dir, { lanHelperPath });
    writeFileSync(manifestFile, payload.manifest);
    writeFileSync(
      scriptPath,
      renderInstallerScript({
        template: readFileSync(templatePath, 'utf8'),
        version,
        publisher,
        payloadGlob: join(kit.dir, '*'),
        outPath: resolvedOut,
        iconFile: resolve(iconPath),
        trayHelper: resolvedTrayHelper,
        lanHelper: lanHelperFile,
        manifestFile,
        estimatedSizeKb: Math.ceil(payload.bytes / 1024),
        customUninstallFallback: payload.uninstallFallback,
      }),
    );

    const binary = makensis || findMakensis({ env });
    mkdirSync(dirname(resolvedOut), { recursive: true });
    rmSync(resolvedOut, { force: true });
    log(
      `L2: makensis собирает ${basename(resolvedOut)} (файлов payload ${payload.files.length}, папок ${payload.dirs.length})`,
    );
    const verbosity = process.platform === 'win32' ? '/V2' : '-V2';
    const result = spawnSync(binary, [verbosity, scriptPath], {
      cwd: workRoot,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (result.error) {
      throw new InstallerError(
        `makensis не запущен: ${errorMessage(result.error)}`,
      );
    }
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    if (verbose) {
      for (const row of output.split(/\r?\n/).filter(Boolean)) {
        log(`makensis: ${row}`);
      }
    }
    if (result.status !== 0) {
      throw new InstallerError(
        `makensis завершился с кодом ${result.status}: ${tail(output, 1500)}`,
      );
    }
    if (!existsSync(resolvedOut)) {
      throw new InstallerError(`makensis не создал ${resolvedOut}`);
    }

    const signReport = signInstaller({
      exePath: resolvedOut,
      signCommand: signCommand ?? env.DCS_SIGN_CMD ?? '',
      env,
      log,
    });
    const bytes = readFileSync(resolvedOut);
    if (bytes.length < 2 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) {
      throw new InstallerError(`${resolvedOut} не PE-файл (нет MZ)`);
    }
    report = {
      path: resolvedOut,
      size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      version,
      signed: signReport.signed,
      files: payload.files.length,
      dirs: payload.dirs.length,
      bytes: payload.bytes,
      kitDir: kit.dir,
    };
    return report;
  } catch (error) {
    // Неудачная сборка не должна оставлять «почти готовый» setup.exe.
    rmSync(resolvedOut, { force: true });
    throw error;
  } finally {
    if (keep) {
      log(`L2: временный каталог сохранён: ${workRoot}`);
    } else {
      rmSync(workRoot, { recursive: true, force: true });
    }
  }
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--keep':
        options.keep = true;
        break;
      case '--verbose':
        options.verbose = true;
        break;
      case '--kit-dir':
        options.kitDir = argv[++index];
        break;
      case '--out':
        options.outPath = argv[++index];
        break;
      case '--version':
        options.version = argv[++index];
        break;
      case '--makensis':
        options.makensis = argv[++index];
        break;
      case '--sign-cmd':
        options.signCommand = argv[++index];
        break;
      default:
        throw new InstallerError(`неизвестный аргумент: ${arg} (см. --help)`);
    }
  }
  return options;
}

function usage() {
  return `Сборка L2 Windows-установщика (per-user NSIS setup.exe из L1-комплекта win-x64)

  node scripts/l2/build-windows-installer.mjs [флаги]

  --kit-dir DIR    комплект dist/dcs-<version>-win-x64 (по умолчанию из package.json)
  --out FILE       куда положить setup.exe (по умолчанию dist/dcs-<version>-win-x64-setup.exe)
                   helper трея для $PLUGINSDIR берётся из комплекта (dcs-tray.exe)
  --version X.Y.Z  версия для имени, metadata и реестра (по умолчанию из package.json)
  --makensis FILE  путь к makensis (иначе DCS_MAKENSIS или PATH; нужен NSIS 3)
  --sign-cmd CMD   команда OS-подписи (иначе DCS_SIGN_CMD); путь к setup.exe
                   подставляется вместо {file} или добавляется последним аргументом
  --keep           оставить временный каталог сборки и манифест
  --verbose        печатать вывод makensis
  -h, --help       эта справка

  Подпись не обязательна: без DCS_SIGN_CMD сборщик пишет, что setup.exe не
  подписан. Команда подписи в лог не печатается (в ней может быть пароль).
  Связано: scripts/l2/installer.nsi, scripts/l2/lan-access.cmd, scripts/l2/README.md.
`;
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      process.stdout.write(usage());
      return;
    }
    const version = options.version ?? DEFAULT_VERSION;
    const kitDir =
      options.kitDir ?? join(DEFAULT_ROOT, 'dist', `dcs-${version}-win-x64`);
    const report = buildWindowsInstaller({
      ...options,
      version,
      kitDir,
      log: (line) => console.log(line),
    });
    console.log(
      `L2: готово — ${basename(report.path)} (${(report.size / 1024 / 1024).toFixed(1)} MiB, файлов ${report.files}, подпись: ${report.signed ? 'есть' : 'нет'})`,
    );
    console.log(`L2: SHA-256 ${report.sha256}`);
  } catch (error) {
    console.error(`[l2-installer] ОШИБКА: ${errorMessage(error)}`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
