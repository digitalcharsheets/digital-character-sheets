import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: WINTRAY CONTRACT DOCS ───────────────────────────────────────
 * PROTOCOL.md — источник истины по NDJSON; C++-таблицы строк и разбор
 * состояний обязаны покрывать каждый код/состояние/причину оттуда, иначе
 * трей покажет сырой message агента вместо понятной причины. README фиксирует
 * CLI-режимы, окно/мутекс, коды возврата, первый вход/автозапуск и
 * ограничения этапов 3–4.
 */

const ROOT = process.cwd();
const WINTRAY = path.join(ROOT, 'scripts/wintray');

const protocol = readFileSync(path.join(WINTRAY, 'PROTOCOL.md'), 'utf8');
const strings = readFileSync(path.join(WINTRAY, 'strings.cpp'), 'utf8');
const protocolCode = readFileSync(path.join(WINTRAY, 'protocol.cpp'), 'utf8');
const readme = readFileSync(path.join(WINTRAY, 'README.md'), 'utf8');

function section(title: string): string {
  const start = protocol.indexOf(title);
  expect(start, `PROTOCOL.md: нет раздела ${title}`).toBeGreaterThanOrEqual(0);
  const rest = protocol.slice(start + title.length);
  const next = rest.search(/\n## /);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('wintray: контракт PROTOCOL.md ↔ C++', () => {
  it('каждый код ошибки из PROTOCOL.md имеет локализованный текст', () => {
    const codes = [
      ...section('## Коды ошибок').matchAll(/^\|\s*`([a-z_]+)`\s*\|/gm),
    ]
      .map((match) => match[1])
      .filter((code) => code !== 'code');
    expect(codes.length, 'кодов ошибок в PROTOCOL.md').toBeGreaterThanOrEqual(
      35,
    );
    expect(codes).toContain('port_unavailable');
    expect(codes).toContain('start_failed');
    const missing = codes.filter((code) => !strings.includes(`{"${code}",`));
    expect(missing, 'коды без строки в strings.cpp').toEqual([]);
  });

  it('все состояния из таблицы PROTOCOL.md разбираются в protocol.cpp', () => {
    const states = [
      ...section('### Событие состояния').matchAll(
        /^\|\s*`(stopped|starting|running|degraded|stopping|error)`\s*\|/gm,
      ),
    ].map((match) => match[1]);
    expect(states).toEqual([
      'stopped',
      'starting',
      'running',
      'degraded',
      'stopping',
      'error',
    ]);
    for (const state of states) {
      expect(protocolCode, `state ${state}`).toContain(`name == "${state}"`);
    }
  });

  it('причины degraded из PROTOCOL.md имеют локализованный текст', () => {
    for (const reason of [
      'data_dir',
      'disk',
      'data_dir_and_disk',
      'health_unreachable',
    ]) {
      expect(strings, `reason ${reason}`).toContain(`{"${reason}",`);
    }
  });
});

describe('wintray: README фиксирует внешний контракт', () => {
  it('окно, мутекс, CLI, коды возврата, логи и ограничения этапа 3', () => {
    for (const needle of [
      'DigitalCharsheets.Tray.Window',
      'Local\\DigitalCharsheets.Tray',
      '--background',
      '--shutdown',
      '--allow-lan',
      '--remove-lan',
      '--allow-lan-elevated',
      '--app-dir',
      'runtime\\node.exe',
      'launcher.mjs',
      'KILL_ON_JOB_CLOSE',
      'desktop-agent.log',
      'tray.log',
      'build-wintray.mjs',
      'verify-pe.mjs',
      'найдены процессы из папки приложения',
      '--report-running',
      'Startup-ярлык',
      'Первый вход',
      'setFirstRunSeen',
      'credentials',
      '--tray-log',
      'Параметры',
      'moveData',
      'cleanupPending',
      'backup',
      'restore',
      'win11-settings.ps1',
      '--uninstall-data',
      '--remove-lan',
      'Удаление данных',
      'DCS_TRAY_TEST_UNINSTALL_CHOICES',
      'win11-uninstall.ps1',
      '--lang',
      'desktop.json.language',
      'setLanguage',
      'Язык интерфейса',
      'win11-language.ps1',
      'этапы 3–10',
    ]) {
      expect(readme, `README: нет «${needle}»`).toContain(needle);
    }
  });
});
