import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  ARCHIVE_COPIED_FILES,
  renderArchiveDocs,
} from '../../scripts/release/archive-docs.mjs';

/**
 * ─── LANDMARK: ARCHIVE SYSTEMD UNIT ────────────────────────────────────────
 * `scripts/deploy/dcs-prod-archive.service` копируется в архив как
 * `ops/dcs-prod.service` и должен запускать `node start.js` из распакованной
 * папки, а не `scripts/start.mjs` чекаута. Значения сверяются с RUNNING
 * §7.2 и docs/lan.md: LAN — режим по умолчанию, публичный HTTPS — через
 * HOSTNAME=127.0.0.1 без DCS_LAN/DCS_EDGE; лимиты памяти согласованы с
 * NODE_OPTIONS.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const UNIT_RELATIVE = 'scripts/deploy/dcs-prod-archive.service';
const unit = fs.readFileSync(
  path.join(ROOT, ...UNIT_RELATIVE.split('/')),
  'utf8',
);
const unitLines = unit.split('\n').map((line) => line.trim());
const directives = unitLines.filter(
  (line) => line && !line.startsWith('#') && !line.startsWith(';'),
);
const comments = unitLines.filter((line) => line.startsWith('#')).join('\n');

const release = renderArchiveDocs({
  version: '0.49.0',
  commit: '0123456789abcdef0123456789abcdef01234567',
  buildDate: '2026-12-15T12:00:00.000Z',
});
const lanDoc = fs.readFileSync(path.join(ROOT, 'docs', 'lan.md'), 'utf8');

describe('архивный systemd unit: запуск из архива', () => {
  it('запускает node start.js из /opt/dcs/current, а не скрипт чекаута', () => {
    expect(unit).toContain('WorkingDirectory=/opt/dcs/current');
    expect(unit).toContain('ExecStart=/usr/bin/node start.js');
    expect(unit).not.toContain('scripts/start.mjs');
    expect(unit).not.toMatch(/\bscripts\//);
    expect(unit).not.toMatch(/\bnpm\b/);
    expect(unit).toContain('Type=simple');
    expect(unit).toContain('User=dcs');
    expect(unit).toContain('Group=dcs');
    expect(unit).toContain('After=network.target');
    expect(unit).toContain('WantedBy=multi-user.target');
  });

  it('задаёт LAN-режим и пути данных по умолчанию', () => {
    const required = [
      'Environment=NODE_ENV=production',
      'Environment=PORT=3000',
      'Environment=HOSTNAME=0.0.0.0',
      'Environment=DCS_LAN=1',
      'Environment=DCS_EDGE=local',
      'Environment=DCS_DATA_DIR=/var/lib/dcs',
      'Environment=DCS_CONFIG_PATH=/opt/dcs/current/dcs.config.private.example.json',
      'Environment=DCS_MEMORY_WARN_BYTES=671088640',
      'Environment=NODE_OPTIONS=--max-old-space-size=640',
      'EnvironmentFile=-/opt/dcs/current/.env.local',
    ];
    for (const line of required) {
      expect(directives, line).toContain(line);
    }
    expect(directives).toContain('Restart=always');
    expect(directives).toContain('RestartSec=3');
  });

  it('держит лимиты памяти выше --max-old-space-size', () => {
    expect(directives).toContain('MemoryHigh=768M');
    expect(directives).toContain('MemoryMax=1G');
    const heap = /^Environment=NODE_OPTIONS=--max-old-space-size=(\d+)$/.exec(
      directives.find((line) =>
        line.startsWith('Environment=NODE_OPTIONS=--max-old-space-size='),
      ) ?? '',
    );
    expect(heap, 'NODE_OPTIONS=--max-old-space-size').not.toBeNull();
    expect(Number(heap?.[1])).toBeGreaterThanOrEqual(256);
    expect(Number(heap?.[1])).toBeLessThan(1024);
    const warning = /^Environment=DCS_MEMORY_WARN_BYTES=(\d+)$/.exec(
      directives.find((line) =>
        line.startsWith('Environment=DCS_MEMORY_WARN_BYTES='),
      ) ?? '',
    );
    expect(warning, 'DCS_MEMORY_WARN_BYTES').not.toBeNull();
    expect(Number(warning?.[1])).toBeLessThan(768 * 1024 * 1024);
  });

  it('указывает на файлы архива, а не пользовательские', () => {
    const configBasename = 'dcs.config.private.example.json';
    expect(
      directives.find((line) =>
        line.startsWith('Environment=DCS_CONFIG_PATH='),
      ),
    ).toBe(`Environment=DCS_CONFIG_PATH=/opt/dcs/current/${configBasename}`);
    expect(ARCHIVE_COPIED_FILES).toContain(configBasename);
    expect(directives).toContain(
      'EnvironmentFile=-/opt/dcs/current/.env.local',
    );
    // Опциональный `.env.local` создаёт оператор; необязательность задаёт «-».
    expect(unit).not.toContain('EnvironmentFile=/opt/dcs/current/.env.local');
  });

  it('комментирует LAN по умолчанию и переключение на публичный HTTPS', () => {
    expect(comments).toContain('LAN');
    expect(comments).toContain('HTTPS');
    expect(comments).toContain('HOSTNAME=127.0.0.1');
    expect(comments).toContain('DCS_LAN=1');
    expect(comments).toContain('DCS_EDGE=local');
    expect(comments).toContain('прокси');
    expect(comments).toContain('RUNNING.md §7.2');
    expect(comments).toContain('docs/lan.md');
  });
});

describe('архивный unit: согласованность с RUNNING §7.2 и docs/lan.md', () => {
  it('RUNNING §7.2 и docs/lan описывают те же значения', () => {
    for (const token of [
      'ExecStart=/usr/bin/node start.js',
      'DCS_LAN=1',
      'HOSTNAME=0.0.0.0',
      'DCS_DATA_DIR=/var/lib/dcs',
      'PORT=3000',
      'Restart=always',
      'ops/dcs-prod.service',
    ]) {
      expect(release.running, `RUNNING: ${token}`).toContain(token);
    }
    for (const token of [
      'ops/dcs-prod.service',
      'node start.js',
      'DCS_LAN=1',
      'HOSTNAME=0.0.0.0',
      'DCS_DATA_DIR=/var/lib/dcs',
      'PORT=3000',
    ]) {
      expect(lanDoc, `docs/lan: ${token}`).toContain(token);
    }
    expect(release.running).toContain('dcs.config.private.example.json');
    expect(directives).toContain('Environment=HOSTNAME=0.0.0.0');
    expect(directives).toContain('Environment=DCS_EDGE=local');
  });

  it('docs/lan подтверждает адаптацию unit под node start.js', () => {
    expect(lanDoc).toContain('ops/dcs-prod.service');
    expect(lanDoc).toContain('ExecStart` runs `node start.js`');
    expect(lanDoc).toContain(
      'scripts/deploy/dcs-prod.service` (from the repository)',
    );
  });
});
