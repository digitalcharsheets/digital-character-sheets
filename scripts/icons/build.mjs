#!/usr/bin/env node
/**
 * ============================================================================
 *  scripts/icons/build.mjs — иконки вкладок из SVG-мастеров
 * ============================================================================
 *
 *  Иконка — это мастер плюс сгенерированный растр, а не PNG, нарисованный
 *  руками: у PNG нет ни истории правок, ни лицензии, которую можно проверить.
 *
 *  Что собирается:
 *
 *    • ядро: `assets/brand/icon.svg` → `src/app/favicon.ico` (32/48) и
 *      `public/favicon-default.png` (32). Кадр 16 берётся из отдельного
 *      микро-мастера `assets/brand/icon-16.svg`: в 16 px от рисунка 32-го
 *      размера остаётся пятно, поэтому это другой рисунок, а не масштаб.
 *      ICO — контейнер с PNG-кадрами, его собирает `packIco`, потому что
 *      sharp не умеет ICO;
 *    • установка и превью ссылки: `assets/brand/icon-app.svg` (фон во весь
 *      квадрат, знак 86 %) → `src/app/apple-icon.png` (180) и
 *      `public/icons/icon-192.png`, `icon-512.png`; `icon-maskable.svg`
 *      (знак 70 %, круг 80 % безопасной зоны) → `maskable-512.png`. Скругление
 *      не рисуем: его накладывает лаунчер, а обрезанный самим файлом
 *      квадрат даёт кайму;
 *    • игры: `src/games/<id>/assets/favicon.svg` → `favicon.png` (32) рядом
 *      с мастером и запись в `src/games/favicons.generated.ts`;
 *    • плагин без мастера, но с готовым `favicon.png` (старые плагины и
 *      фикстуры) остаётся как есть и попадает в реестр;
 *    • плагин без иконки в реестр не попадает — хост показывает иконку ядра
 *      (`getGameFavicon` в `src/games/favicons.ts`). Это и есть «fallback»:
 *      дублировать файл ядра по папкам не нужно.
 *
 *  Список игр не хардкодится: `collectManifests` читает `plugin.json`, поэтому
 *  новая папка подхватывается сама, а удалённая исчезает из реестра.
 *
 *  Использование:
 *    npm run icons:build            # пересобрать растр и реестр
 *    npm run icons:check            # только сверить (шаг npm run verify)
 *    node scripts/icons/build.mjs --check
 *
 *  `--check` перерисовывает мастера в память и сравнивает байты с файлами:
 *  расхождение значит, что PNG отстал от SVG или его правили руками. Файлы
 *  при этом не пишутся. Растр детерминирован для одной версии sharp; после
 *  обновления sharp достаточно один раз прогнать `npm run icons:build`.
 *
 *  Рендер — sharp (devDependency): SVG-мастера маленькие, но растеризация
 *  через системный rsvg/ImageMagick сделала бы сборку зависимой от машины.
 *
 *  Связано: docs/plugin-layout.md § Icons, docs/game-modules.md,
 *           src/games/favicons.ts, scripts/predeploy.sh.
 * ============================================================================
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { collectManifests } from '../plugins/lib/manifests.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Корень приложения; тесты подменяют его временным каталогом. */
export const ROOT = resolve(HERE, '../..');

/** Размер иконки игры вкладки: один и тот же у ядра и у плагинов. */
export const ICON_SIZE = 32;

/**
 * Размеры кадров в `favicon.ico`. 16 — вкладка и legacy-браузеры, 32/48 —
 * закладки, 256 — ярлык на рабочем столе Windows: без него оболочка
 * растягивает 48 px на плитку и значок мылится.
 */
export const CORE_ICO_SIZES = [16, 32, 48, 64, 128, 256];

/** Кадр 16 рисуется отдельным мастером: сжатый 32-й в 16 px не читается. */
export const MICRO_MASTER = 'assets/brand/icon-16.svg';

/** Монохромная иконка: Android 13+ тонирует её сам, поэтому один цвет. */
export const MONOCHROME_ICON = {
  master: 'assets/brand/icon-mono.svg',
  size: 512,
  file: 'public/icons/monochrome-512.png',
  label: 'ядро · monochrome-512.png',
};

/** Иконки ярлыков приложения (долгое нажатие на иконку). */
export const SHORTCUT_ICONS = [
  {
    master: 'assets/brand/shortcut-new.svg',
    size: 96,
    file: 'public/icons/shortcut-new-96.png',
    label: 'ядро · shortcut-new-96.png',
  },
  {
    master: 'assets/brand/shortcut-archive.svg',
    size: 96,
    file: 'public/icons/shortcut-archive-96.png',
    label: 'ядро · shortcut-archive-96.png',
  },
];

/**
 * Экраны запуска iOS. Размеры — в пикселях устройства: iOS выбирает файл по
 * `media` из CSS-размеров и плотности, поэтому тройка (cssWidth, cssHeight,
 * dpr) должна давать ровно width×height.
 */
export const SPLASH_SCREENS = [
  { width: 640, height: 1136, cssWidth: 320, cssHeight: 568, dpr: 2 },
  { width: 750, height: 1334, cssWidth: 375, cssHeight: 667, dpr: 2 },
  { width: 1242, height: 2208, cssWidth: 414, cssHeight: 736, dpr: 3 },
  { width: 1125, height: 2436, cssWidth: 375, cssHeight: 812, dpr: 3 },
  { width: 828, height: 1792, cssWidth: 414, cssHeight: 896, dpr: 2 },
  { width: 1242, height: 2688, cssWidth: 414, cssHeight: 896, dpr: 3 },
  { width: 1170, height: 2532, cssWidth: 390, cssHeight: 844, dpr: 3 },
  { width: 1284, height: 2778, cssWidth: 428, cssHeight: 926, dpr: 3 },
  { width: 1179, height: 2556, cssWidth: 393, cssHeight: 852, dpr: 3 },
  { width: 1206, height: 2622, cssWidth: 402, cssHeight: 874, dpr: 3 },
  { width: 1290, height: 2796, cssWidth: 430, cssHeight: 932, dpr: 3 },
  { width: 1320, height: 2868, cssWidth: 440, cssHeight: 956, dpr: 3 },
];

/** Фон экрана запуска — цвет плитки знака. */
const SPLASH_BACKGROUND = '#4F60C9';

/** Иконки установки: полный фон, знак в безопасной зоне. */
export const APP_ICONS = [
  {
    master: 'assets/brand/icon-app.svg',
    size: 180,
    file: 'src/app/apple-icon.png',
    label: 'ядро · apple-icon.png',
  },
  {
    master: 'assets/brand/icon-app.svg',
    size: 192,
    file: 'public/icons/icon-192.png',
    label: 'ядро · icon-192.png',
  },
  {
    master: 'assets/brand/icon-app.svg',
    size: 512,
    file: 'public/icons/icon-512.png',
    label: 'ядро · icon-512.png',
  },
  {
    master: 'assets/brand/icon-maskable.svg',
    size: 512,
    file: 'public/icons/maskable-512.png',
    label: 'ядро · maskable-512.png',
  },
];

/** Размер PNG в ICO не может быть больше 256 (поле ширины — один байт). */
const ICO_MAX_SIZE = 256;

/**
 * План сборки: какие плагины есть и что у них с иконками.
 *
 * Ничего не пишет и не рисует — только читает дерево, поэтому план удобно
 * проверять в тестах и печатать в отчёте.
 *
 * @param {string} [root] корень приложения
 * @returns {{
 *   root: string,
 *   icons: {id: string, order: number, svg: string, svgExists: boolean,
 *           png: string, pngExists: boolean}[],
 *   missing: string[],
 * }}
 */
export function planIcons(root = ROOT) {
  const gamesDir = join(root, 'src/games');
  const plugins = collectManifests(gamesDir).map(
    ({ dirName, dir, manifest }) => {
      const svg = join(dir, 'assets/favicon.svg');
      const png = join(dir, 'assets/favicon.png');
      return {
        id: dirName,
        order: typeof manifest.order === 'number' ? manifest.order : 1000,
        svg,
        svgExists: existsSync(svg),
        png,
        pngExists: existsSync(png),
      };
    },
  );

  const icons = plugins
    .filter((plugin) => plugin.svgExists || plugin.pngExists)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id, 'en'));

  return {
    root,
    icons,
    // Без своей иконки плагин не ломает сборку: хост покажет иконку ядра.
    missing: plugins
      .filter((plugin) => !plugin.svgExists && !plugin.pngExists)
      .map((plugin) => plugin.id),
  };
}

/**
 * Отрисовать SVG в PNG заданного размера.
 *
 * `density` заставляет librsvg растеризовать мастер крупнее (32 px при 72 dpi
 * дают мыло), а `resize` возвращает точный размер иконки.
 *
 * @param {string} svgPath путь к мастеру
 * @param {number} size сторона квадрата в пикселях
 * @returns {Promise<Buffer>} PNG с альфой
 */
/** Экран запуска: фон во весь кадр и знак по центру. */
async function renderSplash(master, width, height) {
  const mark = Math.round(Math.min(width, height) * 0.48);
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: SPLASH_BACKGROUND,
    },
  })
    .composite([{ input: await renderPng(master, mark), gravity: 'center' }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** Список экранов запуска для `layout.tsx`: JSON, чтобы не тащить шрифты. */
export function generateSplashManifest(screens) {
  return `${JSON.stringify(
    screens.map(({ width, height, cssWidth, cssHeight, dpr }) => ({
      href: `/splash/${width}x${height}.png`,
      media:
        `(device-width: ${cssWidth}px) and (device-height: ${cssHeight}px)` +
        ` and (-webkit-device-pixel-ratio: ${dpr})`,
    })),
    null,
    2,
  )}\n`;
}

/** Отрисовать мастер в прямоугольник другого формата (превью ссылки). */
export async function renderRaster(svgPath, width, height) {
  return sharp(readFileSync(svgPath), { density: 384 })
    .resize(width, height, { fit: 'cover' })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

export async function renderPng(svgPath, size) {
  return sharp(readFileSync(svgPath), { density: 384 })
    .resize(size, size, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/**
 * Собрать ICO из PNG-кадров. Формат: ICONDIR (6 байт), по 16 байт на кадр,
 * затем сами PNG. Windows Vista+ и все браузеры понимают PNG внутри ICO,
 * поэтому отдельный BMP-кодировщик не нужен.
 *
 * @param {{size: number, png: Buffer}[]} frames
 * @returns {Buffer}
 */
export function packIco(frames) {
  if (frames.length === 0) throw new Error('ICO без кадров');
  for (const frame of frames) {
    if (frame.size < 1 || frame.size > ICO_MAX_SIZE) {
      throw new Error(`ICO: недопустимый размер кадра ${frame.size}`);
    }
  }

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(frames.length, 4);

  const entries = [];
  let offset = header.length + frames.length * 16;
  for (const frame of frames) {
    const entry = Buffer.alloc(16);
    // 256 кодируется нулём — сюда это не попадает, но формат такой.
    entry.writeUInt8(frame.size === ICO_MAX_SIZE ? 0 : frame.size, 0);
    entry.writeUInt8(frame.size === ICO_MAX_SIZE ? 0 : frame.size, 1);
    entry.writeUInt8(0, 2); // цветовая палитра
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(frame.png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += frame.png.length;
  }

  return Buffer.concat([header, ...entries, ...frames.map(({ png }) => png)]);
}

/**
 * Исходник `src/games/favicons.generated.ts`.
 *
 * Импорты сортируются по id (этого требует prettier-плагин импортов), записи —
 * по `order` плагина, как в реестре игр. Функция чистая: одинаковый план даёт
 * одинаковый текст, поэтому `--check` может сверять его побайтно.
 *
 * @param {{id: string, order: number}[]} icons
 * @returns {string}
 */
export function generateFaviconsModule(icons) {
  const byId = [...icons].sort((a, b) => a.id.localeCompare(b.id, 'en'));
  const imports = byId.map(
    (icon) => `import ${icon.id} from './${icon.id}/assets/favicon.png';`,
  );
  // Next типизирует импорт PNG как StaticImageData, Vite (unit-тесты) — как
  // строку: без нормализации реестр не собирается под `tsc`.
  const entries = icons.map((icon) => `  ${icon.id}: src(${icon.id}),`);
  const map = entries.length > 0 ? `{\n${entries.join('\n')}\n}` : '{}';
  const markEntries = icons
    .filter((icon) => icon.svgExists)
    .map((icon) => `  ${icon.id}: '/brand/${icon.id}.svg',`);
  const marks =
    markEntries.length > 0 ? `{\n${markEntries.join('\n')}\n}` : '{}';
  const helper =
    entries.length > 0
      ? `/** Next отдаёт StaticImageData, Vite (unit-тесты) — строку. */\n` +
        `function src(image: string | { src: string }): string {\n` +
        `  return typeof image === 'string' ? image : image.src;\n` +
        `}\n\n`
      : '';

  return `/**
 * ─── AUTO-GENERATED — НЕ РЕДАКТИРОВАТЬ ─────────────────────────────────────
 * Иконки вкладок и знаки шапки: \`assets/favicon.svg\` → \`favicon.png\` и
 * \`public/brand/<id>.svg\`. Собирается \`scripts/icons/build.mjs\`; плагин без
 * своей иконки сюда не попадает, и хост показывает знак ядра.
 *
 * Пересобрать:  npm run icons:build
 * Проверить:    npm run icons:check   (шаг \`npm run verify\`)
 */
${imports.length > 0 ? `${imports.join('\n')}\n\n` : ''}${helper}export const generatedFavicons: Readonly<Record<string, string>> = ${map};

export const generatedMarks: Readonly<Record<string, string>> = ${marks};
`;
}

/**
 * Пересобрать (или сверить) все иконки приложения.
 *
 * @param {{root?: string, check?: boolean}} [options]
 * @returns {Promise<{plan: ReturnType<typeof planIcons>,
 *                    stale: {file: string, label: string}[]}>}
 */
export async function buildIcons({ root = ROOT, check = false } = {}) {
  const plan = planIcons(root);
  const stale = [];

  /** Записать файл, если он отличается; в режиме `check` — только заметить. */
  async function emit(file, bytes, label) {
    const current = existsSync(file) ? readFileSync(file) : null;
    if (current && current.equals(bytes)) return;
    if (!check) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, bytes);
    }
    stale.push({ file, label });
  }

  const brand = join(root, 'assets/brand/icon.svg');
  if (!existsSync(brand)) {
    throw new Error(`нет мастер-иконки ядра: assets/brand/icon.svg`);
  }

  // Микро-мастер необязателен: без него кадр 16 рисуется из общего, и знак
  // просто мылится в вкладке — сборка из-за этого падать не должна.
  const microMaster = join(root, MICRO_MASTER);
  const micro = existsSync(microMaster) ? microMaster : brand;

  const frames = [];
  for (const size of CORE_ICO_SIZES) {
    frames.push({
      size,
      png: await renderPng(size === 16 ? micro : brand, size),
    });
  }
  await emit(
    join(root, 'src/app/favicon.ico'),
    packIco(frames),
    'ядро · favicon.ico',
  );

  const defaultPng = frames.find((frame) => frame.size === ICON_SIZE);
  await emit(
    join(root, 'public/favicon-default.png'),
    defaultPng.png,
    'ядро · favicon-default.png',
  );

  // Знак в шапке — тот же мастер без растеризации: вектор переживает зум
  // интерфейса (80–150%) и любой DPR, поэтому PNG на 24/48 px не нужны.
  await emit(
    join(root, 'public/brand-mark.svg'),
    readFileSync(brand),
    'ядро · brand-mark.svg',
  );

  // Лок-ап «знак + название»: для README, docs и писем, где иконки мало.
  // Текст в нём остаётся текстом (font-family с запасным system-ui), поэтому
  // копируется как есть и правится руками, без растеризации.
  for (const name of ['lockup', 'lockup-inverse']) {
    const master = join(root, `assets/brand/${name}.svg`);
    if (!existsSync(master)) continue;
    await emit(
      join(root, `public/brand/${name}.svg`),
      readFileSync(master),
      `ядро · brand/${name}.svg`,
    );
  }

  // Установка на телефон и превью ссылки: то же ядро, но в размерах, которые
  // просит ОС. Мастер без полного фона подменяется общим — тогда иконка
  // получится со скруглением, но сборка не встанет.
  for (const icon of APP_ICONS) {
    const master = join(root, icon.master);
    await emit(
      join(root, icon.file),
      await renderPng(existsSync(master) ? master : brand, icon.size),
      icon.label,
    );
  }

  // Монохром и ярлыки приложения: Android 13+ тонирует первый сам, второй
  // показывается в долгом нажатии на иконку.
  const monochromeMaster = join(root, MONOCHROME_ICON.master);
  if (existsSync(monochromeMaster)) {
    await emit(
      join(root, MONOCHROME_ICON.file),
      await renderPng(monochromeMaster, MONOCHROME_ICON.size),
      MONOCHROME_ICON.label,
    );
    // Тот же силуэт годится для закреплённой вкладки Safari: она маскирует
    // картинку в один цвет и берёт форму.
    await emit(
      join(root, 'public/brand/mask-icon.svg'),
      readFileSync(monochromeMaster),
      'ядро · brand/mask-icon.svg',
    );
  }

  for (const icon of SHORTCUT_ICONS) {
    const master = join(root, icon.master);
    if (!existsSync(master)) continue;
    await emit(
      join(root, icon.file),
      await renderPng(master, icon.size),
      icon.label,
    );
  }

  // Экраны запуска iOS. Без них «апка» с домашнего экрана открывается белой
  // вспышкой: iOS показывает пустой экран, пока грузится документ.
  const splashMaster = join(root, 'assets/brand/mark-paper.svg');
  if (existsSync(splashMaster)) {
    for (const screen of SPLASH_SCREENS) {
      await emit(
        join(root, `public/splash/${screen.width}x${screen.height}.png`),
        await renderSplash(splashMaster, screen.width, screen.height),
        `ядро · splash/${screen.width}x${screen.height}.png`,
      );
    }
    await emit(
      join(root, 'src/app/splash.generated.json'),
      Buffer.from(generateSplashManifest(SPLASH_SCREENS), 'utf8'),
      'ядро · splash.generated.json',
    );
  }

  const og = join(root, 'assets/brand/og.svg');
  if (existsSync(og)) {
    await emit(
      join(root, 'public/og.png'),
      await renderRaster(og, 1200, 630),
      'ядро · og.png',
    );
  }

  // Копии мастеров игр для шапки: на листе игры стоит знак игры, вне листа —
  // знак ядра. Тоже вектор — растр на 24/48 px не нужен.
  for (const icon of plan.icons) {
    if (!icon.svgExists) continue;
    await emit(
      join(root, 'public/brand', `${icon.id}.svg`),
      readFileSync(icon.svg),
      `${icon.id} · brand/${icon.id}.svg`,
    );
  }

  // Плагин только с готовым PNG (старый плагин или фикстура): не трогаем.
  for (const icon of plan.icons) {
    if (!icon.svgExists) continue;
    await emit(
      icon.png,
      await renderPng(icon.svg, ICON_SIZE),
      `${icon.id} · favicon.png`,
    );
  }

  await emit(
    join(root, 'src/games/favicons.generated.ts'),
    Buffer.from(generateFaviconsModule(plan.icons), 'utf8'),
    'реестр иконок',
  );

  return { plan, stale };
}

/**
 * CLI: собрать или сверить.
 *
 * @param {string[]} argv
 * @returns {Promise<number>} код возврата
 */
export async function main(argv) {
  const check = argv.includes('--check');
  try {
    const { plan, stale } = await buildIcons({ check });

    if (check) {
      if (stale.length > 0) {
        console.error(`✗ иконки отстали от мастеров (${stale.length}):`);
        for (const { file, label } of stale) {
          console.error(`  ${label}: ${file}`);
        }
        console.error('  Пересоберите: npm run icons:build');
        return 1;
      }
      console.log(
        `✓ иконки в синхроне с мастерами · ${plan.icons.length} игр(ы)`,
      );
      return 0;
    }

    console.log(
      `✓ иконки собраны · ${plan.icons.length} игр(ы), обновлено файлов: ${stale.length}`,
    );
    if (plan.missing.length > 0) {
      console.log(
        `  без своей иконки (показывается иконка ядра): ${plan.missing.join(', ')}`,
      );
    }
    return 0;
  } catch (error) {
    console.error(`✗ ${error.message}`);
    return 1;
  }
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
