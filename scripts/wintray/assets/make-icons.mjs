#!/usr/bin/env node
/**
 * Пересобрать иконки трея из мастеров приложения (dev-утилита, не часть
 * сборки `dcs-tray.exe`).
 *
 * Сама сборка PE читает только готовые `assets/tray-*.ico` и `assets/app.ico`:
 * ImageMagick/rsvg/sharp на сборочной машине не нужны. Этот скрипт нужен,
 * только когда меняются бейджи состояний или мастера `assets/brand/*.svg`.
 *
 * Запуск из корня репозитория (нужен devDependency `sharp`):
 *   node scripts/wintray/assets/make-icons.mjs
 *
 * Бейджи — `assets/badge-{running,stopped,degraded,error}.svg`; база — микро-
 * мастер `assets/brand/icon-16.svg` для 16 px и `assets/brand/icon.svg` для
 * остальных размеров (как у `src/app/favicon.ico`). Смысл состояния передаётся
 * формой бейджа (квадрат/треугольник/крест), а не только цветом; дублируется
 * текстом в tooltip и меню.
 */
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const APP_BRAND = join(ROOT, 'assets/brand');
const FAVICON = join(ROOT, 'src/app/favicon.ico');

/** Размеры кадров: 16/20/24/32 — DPI-масштабы трея, 48/64/256 — крупные. */
export const TRAY_ICO_SIZES = [16, 20, 24, 32, 48, 64, 256];

const STATES = [
  { name: 'neutral', badge: null },
  { name: 'running', badge: 'badge-running.svg' },
  { name: 'stopped', badge: 'badge-stopped.svg' },
  { name: 'degraded', badge: 'badge-degraded.svg' },
  { name: 'error', badge: 'badge-error.svg' },
];

function renderPng(svgPath, size, density = 384) {
  return sharp(readFileSync(svgPath), { density })
    .resize(size, size, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

function packIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const entries = [];
  let offset = header.length + frames.length * 16;
  for (const frame of frames) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(frame.size === 256 ? 0 : frame.size, 0);
    entry.writeUInt8(frame.size === 256 ? 0 : frame.size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(frame.png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += frame.png.length;
  }
  return Buffer.concat([header, ...entries, ...frames.map(({ png }) => png)]);
}

async function composeFrame(size, badgePath) {
  const baseMaster =
    size <= 16 ? join(APP_BRAND, 'icon-16.svg') : join(APP_BRAND, 'icon.svg');
  const base = await renderPng(baseMaster, size);
  if (!badgePath) return base;
  const badge = await renderPng(badgePath, size);
  return sharp(base)
    .composite([{ input: badge }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function main() {
  for (const state of STATES) {
    const frames = [];
    for (const size of TRAY_ICO_SIZES) {
      frames.push({
        size,
        png: await composeFrame(
          size,
          state.badge ? join(HERE, state.badge) : null,
        ),
      });
    }
    const target = join(HERE, `tray-${state.name}.ico`);
    writeFileSync(target, packIco(frames));
    console.log(`wrote ${target} (${TRAY_ICO_SIZES.join('/')})`);
  }
  const appIcon = join(HERE, 'app.ico');
  copyFileSync(FAVICON, appIcon);
  console.log(`copied src/app/favicon.ico -> ${appIcon}`);
}

await main();
