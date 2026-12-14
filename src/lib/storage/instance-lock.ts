import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { getDataDir } from './data-dir';

/**
 * ─── LANDMARK: INSTANCE LOCK ────────────────────────────────────────────────
 * Один процесс на data-dir. Локи (`withDataLock`, `withSheetLock`) и кэш
 * чтения координаты внутри процесса: второй сервер на том же каталоге
 * перезаписывал бы файлы по устаревшим снимкам, и ни одна проверка этого бы
 * не заметила. Поэтому при старте процесс берёт файл `<data-dir>/.instance.lock`
 * с собственным PID и отказывается стартовать, если живой процесс уже держит
 * каталог.
 *
 * Это защита от случайного второго инстанса, а не поддержка multi-process:
 * полноценный параллельный доступ (внешние локи или БД) — отдельное решение.
 * Файл — отдельный от каталога-мьютекса `.lock`: тот удаляется `rmdir` после
 * каждой операции, и файл внутри него оставил бы лок навсегда.
 */

const INSTANCE_LOCK_FILE = '.instance.lock';

export interface InstanceLockInfo {
  pid: number;
  /** Момент захвата: по нему оператор видит, когда процесс получил каталог. */
  startedAt: string;
}

/** Каталог, который залочен другим процессом. */
export class InstanceLockError extends Error {
  readonly dataDir: string;
  readonly holder: InstanceLockInfo | null;

  constructor(dataDir: string, holder: InstanceLockInfo | null) {
    super(
      holder
        ? `Data directory is already in use by process ${holder.pid} (acquired ${holder.startedAt}): ${dataDir}`
        : `Data directory is already in use by another process: ${dataDir}`,
    );
    this.name = 'InstanceLockError';
    this.dataDir = dataDir;
    this.holder = holder;
  }
}

/** Жив ли процесс с этим PID. `EPERM` — процесс есть, но чужой. */
function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

function parseLock(raw: string): InstanceLockInfo | null {
  try {
    const parsed = JSON.parse(raw) as Partial<InstanceLockInfo>;
    if (typeof parsed.pid !== 'number' || !Number.isInteger(parsed.pid)) {
      return null;
    }
    return {
      pid: parsed.pid,
      startedAt:
        typeof parsed.startedAt === 'string' ? parsed.startedAt : 'unknown',
    };
  } catch {
    return null;
  }
}

export interface InstanceLockHandle {
  readonly info: InstanceLockInfo;
  readonly file: string;
  /** Снять лок. Идемпотентно; чужой лок не удаляется. */
  release(): Promise<void>;
}

/** Синхронное снятие для обработчиков сигналов и `exit`. */
function releaseSync(file: string, pid: number): void {
  try {
    const current = parseLock(fsSync.readFileSync(file, 'utf8'));
    if (current && current.pid === pid) fsSync.unlinkSync(file);
  } catch {
    /* файла нет или он уже чужой */
  }
}

/**
 * Захватить data-dir за текущим процессом.
 *
 * Живой чужой PID — `InstanceLockError` (вызывающий старт не продолжает).
 * Брошенный лок (PID мёртв, файл битый) снимается и перезаписывается: после
 * падения процесса каталог не должен оставаться занятым навсегда.
 */
async function acquireInstanceLock(
  options: {
    dataDir?: string;
    pid?: number;
  } = {},
): Promise<InstanceLockHandle> {
  const dataDir = options.dataDir ?? getDataDir();
  const pid = options.pid ?? process.pid;
  const file = path.join(dataDir, INSTANCE_LOCK_FILE);
  await fs.mkdir(dataDir, { recursive: true });

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const handle = await fs.open(file, 'wx');
      try {
        const info: InstanceLockInfo = {
          pid,
          startedAt: new Date().toISOString(),
        };
        await handle.writeFile(`${JSON.stringify(info)}\n`, 'utf8');
        return {
          info,
          file,
          release: () => releaseOwnLock(file, pid),
        };
      } finally {
        await handle.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error;
    }

    let raw: string;
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch {
      continue;
    }
    const holder = parseLock(raw);
    if (holder && holder.pid === pid) {
      // Повторный вход того же процесса (повторный register, тесты): свой лок
      // не мешает, но и второй файл не нужен.
      return { info: holder, file, release: () => releaseOwnLock(file, pid) };
    }
    if (holder && isPidAlive(holder.pid)) {
      throw new InstanceLockError(dataDir, holder);
    }
    // PID мёртв или файл не разобран — лок брошен. Удаляем и пробуем снова;
    // гонку двух стартующих процессов решает эксклюзивное создание выше.
    try {
      await fs.unlink(file);
    } catch {
      /* кто-то уже снял или подменил */
    }
  }

  throw new InstanceLockError(dataDir, null);
}

async function releaseOwnLock(file: string, pid: number): Promise<void> {
  try {
    const raw = await fs.readFile(file, 'utf8');
    const current = parseLock(raw);
    if (!current || current.pid !== pid) return;
    await fs.unlink(file);
  } catch {
    /* уже снят */
  }
}

let heldLock: { file: string; pid: number } | null = null;
let handlersInstalled = false;

function installHandlers(): void {
  if (handlersInstalled) return;
  handlersInstalled = true;

  process.once('exit', () => {
    if (heldLock) releaseSync(heldLock.file, heldLock.pid);
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      if (heldLock) releaseSync(heldLock.file, heldLock.pid);
      // Другие обработчики (graceful shutdown Next/обёртки) есть — они
      // завершат процесс сами. Если нет — возвращаем сигналу поведение по
      // умолчанию: иначе процесс остался бы жить вопреки сигналу.
      if (process.listenerCount(signal) === 0)
        process.kill(process.pid, signal);
    });
  }
}

/**
 * Взять лок и повесить освобождение на завершение процесса (в том числе на
 * SIGINT/SIGTERM). Возвращает дескриптор, если нужно снять раньше.
 */
export async function holdInstanceLock(
  options: { dataDir?: string; pid?: number } = {},
): Promise<InstanceLockHandle> {
  installHandlers();
  const handle = await acquireInstanceLock(options);
  heldLock = { file: handle.file, pid: handle.info.pid };
  return {
    ...handle,
    release: async () => {
      await handle.release();
      if (heldLock?.file === handle.file) heldLock = null;
    },
  };
}
