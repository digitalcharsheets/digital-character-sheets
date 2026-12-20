import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { getMemoryWarnBytes } from '@/lib/env';

/**
 * ─── LANDMARK: MEMORY BUDGET ───────────────────────────────────────────────
 * Порог watchdog'а, шаблоны systemd и `.env.example` — один бюджет памяти.
 * 640 MiB откалиброваны по soak-прогону (рабочий набор 550–620 MiB) и должны
 * оставаться ниже `MemoryHigh=768M`: иначе предупреждение приходит уже после
 * троттлинга cgroup, а 512 MiB давали ложные срабатывания в штатной нагрузке.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const MIB = 1024 * 1024;
const UNITS = ['dcs-prod.service', 'dcs-prod-archive.service'] as const;

function read(relative: string): string {
  return fs.readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8');
}

function directives(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith(';'));
}

function bytes(value: string): number {
  const match = /^(\d+)([MG])$/.exec(value);
  if (!match) throw new Error(`не разобрано значение памяти: ${value}`);
  const amount = Number(match[1]);
  return match[2] === 'G' ? amount * 1024 * MIB : amount * MIB;
}

function unitMemory(name: (typeof UNITS)[number]): {
  warn: number;
  heapMiB: number;
  high: number;
  max: number;
} {
  const lines = directives(read(`scripts/deploy/${name}`));
  const env = (key: string) => {
    const line = lines.find((item) => item.startsWith(`Environment=${key}=`));
    expect(line, `${name}: Environment=${key}`).toBeDefined();
    return line?.slice(`Environment=${key}=`.length) ?? '';
  };
  const directive = (key: string) => {
    const line = lines.find((item) => item.startsWith(`${key}=`));
    expect(line, `${name}: ${key}`).toBeDefined();
    return line?.slice(`${key}=`.length) ?? '';
  };
  return {
    warn: Number(env('DCS_MEMORY_WARN_BYTES')),
    heapMiB: Number(env('NODE_OPTIONS').replace('--max-old-space-size=', '')),
    high: bytes(directive('MemoryHigh')),
    max: bytes(directive('MemoryMax')),
  };
}

describe('бюджет памяти: env, .env.example и systemd-юниты', () => {
  it('дефолт env и .env.example — 640 MiB', () => {
    expect(getMemoryWarnBytes({})).toBe(640 * MIB);
    const example = read('.env.example');
    expect(example).toMatch(/^DCS_MEMORY_WARN_BYTES=671088640$/m);
  });

  it('оба юнита задают этот же порог и держат его ниже MemoryHigh', () => {
    for (const name of UNITS) {
      const memory = unitMemory(name);
      expect(memory.warn, name).toBe(getMemoryWarnBytes({}));
      expect(memory.warn, `${name}: warn < MemoryHigh`).toBeLessThan(
        memory.high,
      );
      expect(memory.high, `${name}: MemoryHigh < MemoryMax`).toBeLessThan(
        memory.max,
      );
      expect(
        memory.heapMiB * MIB,
        `${name}: --max-old-space-size < MemoryHigh`,
      ).toBeLessThan(memory.high);
    }
  });

  it('шаблон чекаута и архивный unit согласованы по памяти', () => {
    const checkout = unitMemory('dcs-prod.service');
    const archive = unitMemory('dcs-prod-archive.service');
    expect(archive).toEqual(checkout);
  });
});
