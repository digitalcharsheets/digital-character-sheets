import fs from 'node:fs/promises';
import path from 'node:path';

import { getPartyDir } from '@/lib/storage';

import { PARTY_LIMITS } from './limits';

/**
 * ─── LANDMARK: PARTY DIR SIZE ─────────────────────────────────────────────
 * Квота каталога стола считается инкрементально: первая проверка, каждая
 * запись/удаление и периодическая или пороговая сверка обновляют счётчик в
 * памяти. Полный рекурсивный обход нужен только для сверки, а не на каждой
 * записи, но именно он видит внешние файлы, поэтому сверка идёт не реже
 * `PARTY_DIR_RECONCILE_MS` и при приближении к лимиту.
 *
 * Счётчик не авторитет: он оптимизация между сверками. Проверка остаётся
 * консервативной — новая версия файла учитывается целиком поверх текущего
 * размера, как и раньше.
 */

/** Периодическая сверка счётчика с диском. */
const PARTY_DIR_RECONCILE_MS = 60_000;
/** Доля лимита, после которой следующая проверка сверяется с диском. */
const PARTY_DIR_RECONCILE_RATIO = 0.9;

interface PartyDirUsage {
  bytes: number;
  reconciledAt: number;
  /** Растёт на каждом инкрементальном изменении: сверка не затирает их. */
  revision: number;
}

export interface PartyFilePairBytes {
  file: number;
  bak: number;
}

const usageByParty = new Map<string, PartyDirUsage>();

/**
 * Суммарный размер всех файлов каталога партии (рекурсивно: `scenes/`,
 * `invites.json`, документы). Это сверка с диском; горячий путь использует
 * счётчик и вызывает её только по условиям выше.
 */
export async function partyDirBytes(partyId: string): Promise<number> {
  const dir = getPartyDir(partyId);
  if (!dir) return 0;
  let total = 0;
  const walk = async (current: string): Promise<void> => {
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      try {
        total += (await fs.stat(full)).size;
      } catch {
        // Файл исчез между readdir и stat — не повод падать.
      }
    }
  };
  await walk(dir);
  return total;
}

/**
 * Сверка счётчика с диском. Записи, начавшиеся посреди обхода, меняют
 * ревизию: такая сверка могла не увидеть их результат, поэтому пробуем ещё
 * раз, иначе счётчик мог бы потерять только что записанные байты.
 */
async function reconcilePartyDirUsage(
  partyId: string,
  nowMs: number,
): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const before = usageByParty.get(partyId)?.revision ?? 0;
    const bytes = await partyDirBytes(partyId);
    if ((usageByParty.get(partyId)?.revision ?? 0) !== before) continue;
    usageByParty.set(partyId, { bytes, reconciledAt: nowMs, revision: before });
    return bytes;
  }
  const bytes = await partyDirBytes(partyId);
  const revision = usageByParty.get(partyId)?.revision ?? 0;
  usageByParty.set(partyId, { bytes, reconciledAt: nowMs, revision });
  return bytes;
}

/**
 * Текущий размер каталога для проверки квоты перед записью `extraBytes`.
 * Первое обращение инициализирует счётчик полным обходом; без приближения к
 * лимиту и свежей сверки обход не повторяется.
 */
export async function currentPartyDirBytes(
  partyId: string,
  extraBytes: number,
  nowMs: number,
): Promise<number> {
  const entry = usageByParty.get(partyId);
  if (
    entry &&
    nowMs - entry.reconciledAt < PARTY_DIR_RECONCILE_MS &&
    entry.bytes + extraBytes <=
      PARTY_LIMITS.partyDirBytes * PARTY_DIR_RECONCILE_RATIO
  ) {
    return entry.bytes;
  }
  return reconcilePartyDirUsage(partyId, nowMs);
}

function statSize(filePath: string): Promise<number> {
  return fs
    .stat(filePath)
    .then((stat) => stat.size)
    .catch(() => 0);
}

/** Размер файла и его `.bak` до записи: нужен для точной дельты счётчика. */
export async function measurePartyFilePair(
  filePath: string,
): Promise<PartyFilePairBytes> {
  const [file, bak] = await Promise.all([
    statSize(filePath),
    statSize(`${filePath}.bak`),
  ]);
  return { file, bak };
}

/**
 * Применить изменение от записи к счётчику. Файл пишется атомарно, поэтому
 * новая длина известна заранее, а `.bak` при `backup` становится копией
 * прежнего файла. Счётчик без первой сверки не существует — её инициализирует
 * ближайшая проверка квоты.
 */
export function notePartyFileWrite(
  partyId: string,
  before: PartyFilePairBytes,
  next: { fileBytes: number; backup: boolean },
): void {
  const entry = usageByParty.get(partyId);
  if (!entry) return;
  const nextBak = next.backup ? before.file : before.bak;
  entry.bytes += next.fileBytes + nextBak - before.file - before.bak;
  entry.bytes = Math.max(entry.bytes, 0);
  entry.revision += 1;
}

/** Применить удаление файла (вместе с `.bak`) к счётчику. */
export function notePartyFileRemoval(
  partyId: string,
  removed: PartyFilePairBytes,
): void {
  const entry = usageByParty.get(partyId);
  if (!entry) return;
  entry.bytes -= removed.file + removed.bak;
  entry.bytes = Math.max(entry.bytes, 0);
  entry.revision += 1;
}
