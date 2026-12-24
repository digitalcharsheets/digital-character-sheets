#!/usr/bin/env node
/**
 * Проверка PE-артефакта dcs-tray.exe без внешних утилит: разбирает заголовки
 * PE, таблицу импорта, ресурсы (иконки, манифест, VERSIONINFO) и сверяет
 * версию/издателя с package.json. Используется build-wintray.mjs после линковки
 * и unit-тестом; ручной запуск:
 *
 *   node scripts/wintray/verify-pe.mjs scripts/wintray/build/dcs-tray.exe
 *   node scripts/wintray/verify-pe.mjs path/to/dcs-tray.exe --json
 *
 * Проверяет то, что важно поставке: x64, GUI-subsystem (без консоли), только
 * системные/CRT импорты (без libstdc++/libgcc/libwinpthread), per-monitor DPI
 * манифест с asInvoker (трей не требует администратора), иконки/версию.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

const EXPECTED_PRODUCT_NAME = 'Digital Character Sheets';
const EXPECTED_ORIGINAL_FILENAME = 'dcs-tray.exe';
const EXPECTED_INTERNAL_NAME = 'dcs-tray';

/** Ожидания по умолчанию из package.json (версия и издатель — единый источник). */
export function defaultExpectations(root = ROOT) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const author =
    typeof pkg.author === 'string' ? pkg.author : (pkg.author?.name ?? '');
  return {
    version: pkg.version,
    publisher: author,
    productName: EXPECTED_PRODUCT_NAME,
    originalFilename: EXPECTED_ORIGINAL_FILENAME,
    internalName: EXPECTED_INTERNAL_NAME,
  };
}

/** Разобрать версию вида 0.59.0-rc.2 в числовую тройку для FILEVERSION. */
export function parseVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version ?? ''));
  if (!match) throw new Error(`некорректная версия package.json: ${version}`);
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function align4(value) {
  return (value + 3) & ~3;
}

function readCString(buffer, offset) {
  let end = offset;
  while (end < buffer.length && buffer[end] !== 0) end += 1;
  if (end >= buffer.length) throw new Error('строка без нуля в PE');
  return buffer.toString('latin1', offset, end);
}

function readUtf16z(buffer, offset, limit) {
  let end = offset;
  let text = '';
  while (end + 1 < limit) {
    const code = buffer.readUInt16LE(end);
    end += 2;
    if (code === 0) break;
    text += String.fromCharCode(code);
  }
  return { text, next: end };
}

/**
 * Разобрать один блок VS_VERSIONINFO. Формат: wLength, wValueLength, wType,
 * szKey (UTF-16Z), выравнивание 4, значение (текст в WCHAR или байты), дети.
 */
function parseVersionBlock(buffer, offset, limit) {
  if (offset + 6 > limit) throw new Error('VERSIONINFO: обрыв заголовка блока');
  const wLength = buffer.readUInt16LE(offset);
  const wValueLength = buffer.readUInt16LE(offset + 2);
  const wType = buffer.readUInt16LE(offset + 4);
  if (wLength < 6) throw new Error('VERSIONINFO: нулевая длина блока');
  const blockEnd = Math.min(offset + wLength, limit);
  const key = readUtf16z(buffer, offset + 6, blockEnd);
  let pos = align4(key.next);
  const valueStart = pos;
  let value = null;
  if (wType === 1) {
    const byteLength = wValueLength * 2;
    if (valueStart + byteLength > blockEnd) {
      throw new Error(
        `VERSIONINFO: значение блока ${key.text} выходит за границу`,
      );
    }
    const raw = readUtf16z(buffer, valueStart, valueStart + byteLength);
    value = raw.text;
    pos = align4(valueStart + byteLength);
  } else {
    if (valueStart + wValueLength > blockEnd) {
      throw new Error(
        `VERSIONINFO: значение блока ${key.text} выходит за границу`,
      );
    }
    value =
      wValueLength > 0
        ? buffer.subarray(valueStart, valueStart + wValueLength)
        : null;
    pos = align4(valueStart + wValueLength);
  }
  const children = [];
  while (pos + 6 <= blockEnd) {
    const child = parseVersionBlock(buffer, pos, blockEnd);
    children.push(child);
    const next = align4(pos + child.wLength);
    if (next <= pos)
      throw new Error('VERSIONINFO: дочерний блок нулевой длины');
    pos = next;
  }
  return { wLength, wValueLength, wType, key: key.text, value, children };
}

/** Разобрать RT_VERSION: строки StringFileInfo и числовую версию. */
export function parseVersionResource(buffer) {
  const root = parseVersionBlock(buffer, 0, buffer.length);
  if (root.key !== 'VS_VERSION_INFO') {
    throw new Error(
      `VERSIONINFO: ожидался VS_VERSION_INFO, получено ${root.key}`,
    );
  }
  const fixed = root.value;
  if (!fixed || fixed.length < 52) {
    throw new Error('VERSIONINFO: нет VS_FIXEDFILEINFO');
  }
  if (fixed.readUInt32LE(0) !== 0xfeef04bd) {
    throw new Error('VERSIONINFO: неверная сигнатура VS_FIXEDFILEINFO');
  }
  const numeric = {
    file: [
      fixed.readUInt16LE(10),
      fixed.readUInt16LE(8),
      fixed.readUInt16LE(14),
      fixed.readUInt16LE(12),
    ],
    product: [
      fixed.readUInt16LE(18),
      fixed.readUInt16LE(16),
      fixed.readUInt16LE(22),
      fixed.readUInt16LE(20),
    ],
  };
  const strings = {};
  for (const child of root.children) {
    if (child.key !== 'StringFileInfo') continue;
    for (const table of child.children) {
      for (const entry of table.children) {
        if (typeof entry.value === 'string') strings[entry.key] = entry.value;
      }
    }
  }
  return { strings, numeric, fixed };
}

function parsePe(buffer) {
  if (buffer.length < 0x40 || buffer.readUInt16LE(0) !== 0x5a4d) {
    throw new Error('не MZ-заголовок');
  }
  const peOffset = buffer.readUInt32LE(0x3c);
  if (
    peOffset + 24 > buffer.length ||
    buffer.readUInt32LE(peOffset) !== 0x4550
  ) {
    throw new Error('не PE-заголовок');
  }
  const coff = peOffset + 4;
  const machine = buffer.readUInt16LE(coff);
  const numberOfSections = buffer.readUInt16LE(coff + 2);
  const sizeOfOptionalHeader = buffer.readUInt16LE(coff + 16);
  const optional = coff + 20;
  if (optional + sizeOfOptionalHeader > buffer.length) {
    throw new Error('усечённый optional header');
  }
  const magic = buffer.readUInt16LE(optional);
  if (magic !== 0x10b && magic !== 0x20b) {
    throw new Error(
      `неизвестный magic optional header: 0x${magic.toString(16)}`,
    );
  }
  const isPe32Plus = magic === 0x20b;
  const majorSubsystemVersion = buffer.readUInt16LE(optional + 48);
  const minorSubsystemVersion = buffer.readUInt16LE(optional + 50);
  const subsystem = buffer.readUInt16LE(optional + 68);
  const numberOfRvaAndSizes = buffer.readUInt32LE(
    optional + (isPe32Plus ? 108 : 92),
  );
  const dataDirectoriesOffset = optional + (isPe32Plus ? 112 : 96);
  const directories = [];
  for (let i = 0; i < Math.min(numberOfRvaAndSizes, 16); i += 1) {
    const at = dataDirectoriesOffset + i * 8;
    if (at + 8 > optional + sizeOfOptionalHeader) break;
    directories.push({
      rva: buffer.readUInt32LE(at),
      size: buffer.readUInt32LE(at + 4),
    });
  }

  const sectionsOffset = optional + sizeOfOptionalHeader;
  const sections = [];
  for (let i = 0; i < numberOfSections; i += 1) {
    const at = sectionsOffset + i * 40;
    if (at + 40 > buffer.length) throw new Error('усечённая таблица секций');
    sections.push({
      name: buffer.toString('latin1', at, at + 8).replace(/\0+$/, ''),
      virtualSize: buffer.readUInt32LE(at + 8),
      virtualAddress: buffer.readUInt32LE(at + 12),
      sizeOfRawData: buffer.readUInt32LE(at + 16),
      pointerToRawData: buffer.readUInt32LE(at + 20),
    });
  }

  const rvaToOffset = (rva) => {
    for (const section of sections) {
      const span = Math.max(section.virtualSize, section.sizeOfRawData);
      if (
        rva >= section.virtualAddress &&
        rva < section.virtualAddress + span
      ) {
        const offset =
          section.pointerToRawData + (rva - section.virtualAddress);
        if (offset >= buffer.length) break;
        return offset;
      }
    }
    throw new Error(`RVA 0x${rva.toString(16)} не отображается на файл`);
  };

  return {
    machine,
    isPe32Plus,
    subsystem,
    majorSubsystemVersion,
    minorSubsystemVersion,
    sections,
    directories,
    rvaToOffset,
  };
}

/** Обойти дерево ресурсов и вернуть Map(typeId -> [{id, lang, data}]). */
function parseResources(buffer, pe) {
  const resourceDirectory = pe.directories[2];
  if (!resourceDirectory || resourceDirectory.rva === 0) {
    return new Map();
  }
  const base = pe.rvaToOffset(resourceDirectory.rva);
  const limit = Math.min(buffer.length, base + resourceDirectory.size);
  const result = new Map();

  const walk = (directoryOffset, depth, typeId, nameId) => {
    if (directoryOffset + 16 > limit) {
      throw new Error('ресурсы: обрыв IMAGE_RESOURCE_DIRECTORY');
    }
    const named = buffer.readUInt16LE(directoryOffset + 12);
    const ids = buffer.readUInt16LE(directoryOffset + 14);
    const count = named + ids;
    for (let i = 0; i < count; i += 1) {
      const entryOffset = directoryOffset + 16 + i * 8;
      if (entryOffset + 8 > limit) {
        throw new Error('ресурсы: обрыв IMAGE_RESOURCE_DIRECTORY_ENTRY');
      }
      const nameField = buffer.readUInt32LE(entryOffset);
      const dataField = buffer.readUInt32LE(entryOffset + 4);
      const isNamed = (nameField & 0x80000000) !== 0;
      const id = isNamed ? null : nameField & 0xffff;
      const isDirectory = (dataField & 0x80000000) !== 0;
      if (depth === 0) {
        if (isDirectory) walk(base + (dataField & 0x7fffffff), 1, id, null);
      } else if (depth === 1) {
        if (isDirectory) walk(base + (dataField & 0x7fffffff), 2, typeId, id);
      } else if (!isDirectory) {
        const dataEntryOffset = base + dataField;
        if (dataEntryOffset + 16 > limit) {
          throw new Error('ресурсы: обрыв IMAGE_RESOURCE_DATA_ENTRY');
        }
        const rva = buffer.readUInt32LE(dataEntryOffset);
        const size = buffer.readUInt32LE(dataEntryOffset + 4);
        const dataOffset = pe.rvaToOffset(rva);
        if (dataOffset + size > buffer.length) {
          throw new Error('ресурсы: данные выходят за файл');
        }
        const list = result.get(typeId) ?? [];
        list.push({
          id: nameId,
          lang: id,
          data: buffer.subarray(dataOffset, dataOffset + size),
        });
        result.set(typeId, list);
      }
    }
  };
  walk(base, 0, null, null);
  return result;
}

function parseImports(buffer, pe) {
  const importDirectory = pe.directories[1];
  if (!importDirectory || importDirectory.rva === 0) return [];
  const imports = [];
  let offset = pe.rvaToOffset(importDirectory.rva);
  for (let i = 0; i < 512; i += 1) {
    if (offset + 20 > buffer.length) break;
    const originalFirstThunk = buffer.readUInt32LE(offset);
    const nameRva = buffer.readUInt32LE(offset + 12);
    const firstThunk = buffer.readUInt32LE(offset + 16);
    if (originalFirstThunk === 0 && nameRva === 0 && firstThunk === 0) break;
    if (nameRva === 0) throw new Error('импорт: пустое имя DLL');
    imports.push(readCString(buffer, pe.rvaToOffset(nameRva)));
    offset += 20;
  }
  return imports;
}

/**
 * Полная проверка PE. Не бросает исключений: ошибки собираются в errors.
 * @param {string} exePath
 * @param {Partial<ReturnType<typeof defaultExpectations>>} [expected]
 */
export function verifyTrayExe(exePath, expected = defaultExpectations()) {
  const errors = [];
  const info = {};
  try {
    const buffer = readFileSync(exePath);
    info.size = buffer.length;
    info.sha256 = undefined;
    const pe = parsePe(buffer);
    info.machine = pe.machine;
    info.isPe32Plus = pe.isPe32Plus;
    info.subsystem = pe.subsystem;
    info.subsystemVersion = `${pe.majorSubsystemVersion}.${pe.minorSubsystemVersion}`;
    info.sections = pe.sections.map((section) => section.name);
    if (pe.machine !== 0x8664) {
      errors.push(
        `machine 0x${pe.machine.toString(16)}: ожидался x86_64 (0x8664)`,
      );
    }
    if (!pe.isPe32Plus) errors.push('ожидался PE32+ (x64)');
    if (pe.subsystem !== 2) {
      errors.push(`subsystem ${pe.subsystem}: ожидался GUI (2), без консоли`);
    }
    if (pe.majorSubsystemVersion < 6) {
      errors.push(
        `версия subsystem ${pe.majorSubsystemVersion}.${pe.minorSubsystemVersion}: нужна >= 6.0`,
      );
    }

    const imports = parseImports(buffer, pe);
    info.imports = imports;
    const mingwRuntime = imports.filter((name) =>
      /^(libstdc\+\+|libgcc|libwinpthread)/i.test(name),
    );
    if (mingwRuntime.length > 0) {
      errors.push(
        `динамический MinGW runtime в импортах: ${mingwRuntime.join(', ')}`,
      );
    }
    if (!imports.some((name) => name.toLowerCase() === 'kernel32.dll')) {
      errors.push('в импортах нет KERNEL32.dll');
    }

    const resources = parseResources(buffer, pe);
    const icons = resources.get(3) ?? [];
    const groupIcons = resources.get(14) ?? [];
    const manifests = resources.get(24) ?? [];
    const versions = resources.get(16) ?? [];
    info.resources = {
      icons: icons.length,
      groupIcons: groupIcons.length,
      manifests: manifests.length,
      versions: versions.length,
    };
    if (icons.length === 0) errors.push('нет ресурсов RT_ICON (иконки)');
    if (groupIcons.length === 0) errors.push('нет ресурсов RT_GROUP_ICON');
    if (manifests.length === 0) errors.push('нет ресурса RT_MANIFEST');
    if (versions.length === 0) errors.push('нет ресурса RT_VERSION');

    if (manifests.length > 0) {
      const manifest = manifests[0].data
        .toString('utf8')
        .replace(/^\uFEFF/, '');
      info.manifest = {
        dpiAwareness: /PerMonitorV2/.test(manifest),
        dpiAwareLegacy: /<dpiAware[^>]*>\s*true\/pm\s*<\/dpiAware>/.test(
          manifest,
        ),
        asInvoker: /level="asInvoker"/.test(manifest),
        requiresAdmin: /requireAdministrator|highestAvailable/.test(manifest),
        commonControls: /Microsoft\.Windows\.Common-Controls/.test(manifest),
      };
      if (!info.manifest.dpiAwareness) {
        errors.push('манифест: нет dpiAwareness PerMonitorV2');
      }
      if (!info.manifest.dpiAwareLegacy) {
        errors.push('манифест: нет dpiAware true/pm');
      }
      if (!info.manifest.asInvoker) {
        errors.push('манифест: нет requestedExecutionLevel asInvoker');
      }
      if (info.manifest.requiresAdmin) {
        errors.push('манифест: трей не должен требовать администратора');
      }
    }

    if (versions.length > 0) {
      const version = parseVersionResource(versions[0].data);
      info.version = {
        strings: version.strings,
        numeric: version.numeric,
      };
      const want = parseVersion(expected.version);
      const [major, minor, patch] = version.numeric.file;
      if (
        major !== want.major ||
        minor !== want.minor ||
        patch !== want.patch
      ) {
        errors.push(
          `FILEVERSION ${major}.${minor}.${patch} не совпадает с package.json ${expected.version}`,
        );
      }
      const [pMajor, pMinor, pPatch] = version.numeric.product;
      if (
        pMajor !== want.major ||
        pMinor !== want.minor ||
        pPatch !== want.patch
      ) {
        errors.push(
          `PRODUCTVERSION ${pMajor}.${pMinor}.${pPatch} не совпадает с package.json ${expected.version}`,
        );
      }
      const strings = version.strings;
      const expectString = (key, value, label) => {
        if (!value) {
          errors.push(`VERSIONINFO: пустое ожидаемое поле ${key}`);
          return;
        }
        if (strings[key] !== value) {
          errors.push(
            `VERSIONINFO ${key}: ${JSON.stringify(strings[key])}, ожидалось ${JSON.stringify(value)}`,
          );
        }
        if (label) info.version[label] = strings[key] ?? null;
      };
      expectString('CompanyName', expected.publisher);
      expectString('ProductName', expected.productName);
      expectString('FileVersion', expected.version);
      expectString('ProductVersion', expected.version);
      expectString('OriginalFilename', expected.originalFilename);
      expectString('InternalName', expected.internalName);
      if (!strings.FileDescription)
        errors.push('VERSIONINFO: пустое FileDescription');
      if (!strings.LegalCopyright)
        errors.push('VERSIONINFO: пустое LegalCopyright');
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { ok: errors.length === 0, errors, info };
}

function printReport(exePath, report) {
  const info = report.info ?? {};
  const lines = [];
  lines.push(`PE: ${exePath}`);
  if (info.size != null) lines.push(`  размер: ${info.size} байт`);
  if (info.machine != null) {
    lines.push(
      `  machine: 0x${info.machine.toString(16)} (${info.machine === 0x8664 ? 'x86_64' : '?'}), PE32+: ${info.isPe32Plus ? 'да' : 'нет'}`,
    );
  }
  if (info.subsystem != null) {
    lines.push(
      `  subsystem: ${info.subsystem} (${info.subsystem === 2 ? 'Windows GUI' : '?'}), версия ${info.subsystemVersion}`,
    );
  }
  if (info.imports) lines.push(`  импорты: ${info.imports.join(', ')}`);
  if (info.resources) {
    lines.push(
      `  ресурсы: иконок ${info.resources.icons}, групп иконок ${info.resources.groupIcons}, манифестов ${info.resources.manifests}, версий ${info.resources.versions}`,
    );
  }
  if (info.version?.strings) {
    const strings = info.version.strings;
    lines.push(
      `  версия: ${strings.FileVersion} / ${strings.ProductVersion}; ProductName: ${strings.ProductName}; CompanyName: ${strings.CompanyName}; OriginalFilename: ${strings.OriginalFilename}`,
    );
  }
  if (info.manifest) {
    const m = info.manifest;
    lines.push(
      `  манифест: PerMonitorV2=${m.dpiAwareness ? 'да' : 'нет'}, asInvoker=${m.asInvoker ? 'да' : 'нет'}, admin=${m.requiresAdmin ? 'да' : 'нет'}`,
    );
  }
  lines.push(
    report.ok
      ? 'PE-ПРОВЕРКА OK'
      : `PE-ПРОВЕРКА FAILED:\n${report.errors.map((e) => `  - ${e}`).join('\n')}`,
  );
  console.log(lines.join('\n'));
}

function main() {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const files = args.filter((arg) => !arg.startsWith('--'));
  if (files.length !== 1) {
    console.error(
      'Использование: node scripts/wintray/verify-pe.mjs <dcs-tray.exe> [--json]',
    );
    process.exit(64);
  }
  const report = verifyTrayExe(files[0], defaultExpectations());
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printReport(files[0], report);
  }
  process.exit(report.ok ? 0 : 1);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
