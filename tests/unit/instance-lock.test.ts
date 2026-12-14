import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { holdInstanceLock, InstanceLockError } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * Один процесс на data-dir. Второй стартующий процесс видит живой PID и
 * отказывается, а брошенный лок (PID мёртв) снимается, чтобы каталог не
 * остался занятым после падения.
 */

let dataDir = '';

beforeEach(async () => {
  dataDir = useTempDataDir();
  await fs.mkdir(dataDir, { recursive: true });
});

afterEach(async () => {
  delete process.env.DCS_DATA_DIR;
  removeDir(dataDir);
});

function lockPath(): string {
  return path.join(dataDir, '.instance.lock');
}

async function writeLock(contents: string): Promise<void> {
  await fs.writeFile(lockPath(), contents, 'utf8');
}

/** PID процесса, который уже завершился: имитирует упавший инстанс. */
async function deadPid(): Promise<number> {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], {
    stdio: 'ignore',
  });
  await new Promise<void>((resolve, reject) => {
    child.once('exit', () => resolve());
    child.once('error', reject);
  });
  return child.pid as number;
}

describe('instance lock', () => {
  it('захватывает каталог и пишет PID со временем захвата', async () => {
    const handle = await holdInstanceLock();
    const raw = JSON.parse(await fs.readFile(lockPath(), 'utf8')) as {
      pid: number;
      startedAt: string;
    };
    expect(raw.pid).toBe(process.pid);
    expect(Number.isFinite(Date.parse(raw.startedAt))).toBe(true);
    await handle.release();
    await expect(fs.stat(lockPath())).rejects.toThrow();
  });

  it('не даёт захватить каталог, который держит живой чужой процесс', async () => {
    const otherPid = process.ppid;
    await writeLock(
      `${JSON.stringify({ pid: otherPid, startedAt: '2026-01-01T00:00:00.000Z' })}\n`,
    );
    await expect(holdInstanceLock()).rejects.toBeInstanceOf(InstanceLockError);
    const raw = JSON.parse(await fs.readFile(lockPath(), 'utf8')) as {
      pid: number;
    };
    expect(raw.pid).toBe(otherPid);
  });

  it('снимает брошенный лок мёртвого процесса и захватывает каталог', async () => {
    const dead = await deadPid();
    await writeLock(
      `${JSON.stringify({ pid: dead, startedAt: '2026-01-01T00:00:00.000Z' })}\n`,
    );
    const handle = await holdInstanceLock();
    const raw = JSON.parse(await fs.readFile(lockPath(), 'utf8')) as {
      pid: number;
    };
    expect(raw.pid).toBe(process.pid);
    await handle.release();
  });

  it('считает битый файл брошенным локом', async () => {
    await writeLock('не-json');
    const handle = await holdInstanceLock();
    const raw = JSON.parse(await fs.readFile(lockPath(), 'utf8')) as {
      pid: number;
    };
    expect(raw.pid).toBe(process.pid);
    await handle.release();
  });

  it('повторный захват тем же процессом идемпотентен', async () => {
    const first = await holdInstanceLock();
    const second = await holdInstanceLock();
    expect(second.info.pid).toBe(first.info.pid);
    await second.release();
    await expect(fs.stat(lockPath())).rejects.toThrow();
  });

  it('освобождение не удаляет чужой лок', async () => {
    const handle = await holdInstanceLock();
    const otherPid = process.ppid;
    await writeLock(
      `${JSON.stringify({ pid: otherPid, startedAt: '2026-01-01T00:00:00.000Z' })}\n`,
    );
    await handle.release();
    const raw = JSON.parse(await fs.readFile(lockPath(), 'utf8')) as {
      pid: number;
    };
    expect(raw.pid).toBe(otherPid);
  });

  it('holdInstanceLock отдаёт дескриптор, который снимает лок', async () => {
    const handle = await holdInstanceLock();
    expect(handle.info.pid).toBe(process.pid);
    await handle.release();
    await expect(fs.stat(lockPath())).rejects.toThrow();
  });
});
