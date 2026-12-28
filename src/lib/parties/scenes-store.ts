import fs from 'node:fs/promises';

import { quarantineFile } from '@/lib/characters';
import { logFailure } from '@/lib/log';
import {
  isRecord,
  normalizeSceneRecord,
  PartySceneError,
  SCENE_SCHEMA_VERSION,
  type SceneRecord,
} from '@/lib/scene';
import {
  getPartySceneFile,
  getPartyScenesDir,
  readThroughCache,
  writeJsonAtomic,
} from '@/lib/storage';
import { isSceneId } from '@/lib/storage/shared';

import {
  measurePartyFilePair,
  notePartyFileRemoval,
  notePartyFileWrite,
} from './dir-size';
import { jsonByteLength, SCENE_LIMITS } from './limits';
import { memberIdsOf } from './scenes-policy';
import { assertPartyDirFits } from './store';

/**
 * ─── LANDMARK: PARTY SCENES STORE ────────────────────────────────────────
 * Файловый слой сцен стола: путь `<data>/parties/<id>/scenes/<sceneId>.json`,
 * атомарная запись с `.bak`, карантин битого JSON, более новая схема не
 * перезаписывается. Сервис (`scenes.ts`) работает через эти функции, поэтому
 * чтение/запись и правила стола читаются отдельно.
 */
export async function readSceneFile(
  partyId: string,
  sceneId: string,
  memberIds: ReadonlySet<string>,
): Promise<SceneRecord | null> {
  const filePath = getPartySceneFile(partyId, sceneId);
  if (!filePath) return null;

  const record = await readThroughCache<SceneRecord>(filePath, (raw) =>
    normalizeSceneRecord(JSON.parse(raw) as unknown, memberIds),
  );
  if (record) return record;

  let exists = false;
  try {
    exists = (await fs.stat(filePath)).isFile();
  } catch {
    exists = false;
  }
  if (!exists) return null;

  // Более новую версию не карантиним и не перезаписываем: писать поверх неё
  // всё равно нельзя, а оператор увидит причину в журнале.
  let newer = false;
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(filePath, 'utf8'));
    newer =
      isRecord(parsed) &&
      typeof parsed.v === 'number' &&
      parsed.v > SCENE_SCHEMA_VERSION;
  } catch {
    newer = false;
  }
  if (newer) return null;

  await quarantineFile(filePath, {
    group: 'parties',
    name: `${partyId}-${sceneId}`,
    reason: 'файл сцены не разобрался',
    report: { kind: 'party', id: partyId },
  });
  return null;
}

/** Файлы сцен в каталоге: имена проверяются как id, порядок не важен. */
export async function listSceneFiles(
  partyId: string,
): Promise<Array<{ id: string; file: string }>> {
  const dir = getPartyScenesDir(partyId);
  if (!dir) return [];
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      logFailure('parties.scenes.list.failed', error);
    }
    return [];
  }
  const result: Array<{ id: string; file: string }> = [];
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    const id = entry.slice(0, -'.json'.length);
    if (!isSceneId(id)) continue;
    const file = getPartySceneFile(partyId, id);
    if (file) result.push({ id, file });
  }
  return result;
}

export interface WriteSceneFileOptions {
  /**
   * Обновлять `<file>.bak` перед подменой. Явный runtime-признак ведения
   * отключает копию: авторская версия сцены дороже промежуточного кадра боя,
   * а основной файл всё равно пишется атомарно и с fsync.
   */
  backup?: boolean;
}

export async function writeSceneFile(
  partyId: string,
  record: SceneRecord,
  options: WriteSceneFileOptions = {},
): Promise<void> {
  const dir = getPartyScenesDir(partyId);
  const filePath = getPartySceneFile(partyId, record.id);
  if (!dir || !filePath) {
    throw new PartySceneError(404, 'not_found', 'Party not found.');
  }
  const recordBytes = jsonByteLength(record);
  if (recordBytes > SCENE_LIMITS.sceneFileBytes) {
    throw new PartySceneError(
      409,
      'quota_exceeded',
      'The scene exceeds its byte limit.',
      { limit: 'bytes' },
    );
  }
  await assertPartyDirFits(partyId, recordBytes);
  const backup = options.backup ?? true;
  const before = await measurePartyFilePair(filePath);
  await fs.mkdir(dir, { recursive: true });
  if (backup) {
    await writeJsonAtomic(filePath, record, { backup: true });
  } else {
    await writeJsonAtomic(filePath, record, { backup: false });
  }
  notePartyFileWrite(partyId, before, { fileBytes: recordBytes, backup });
}

export async function removeSceneFile(
  partyId: string,
  sceneId: string,
): Promise<void> {
  const filePath = getPartySceneFile(partyId, sceneId);
  if (!filePath) return;
  const removed = await measurePartyFilePair(filePath);
  for (const target of [filePath, `${filePath}.bak`]) {
    try {
      await fs.unlink(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
    }
  }
  notePartyFileRemoval(partyId, removed);
}

export function sortByCreatedAt<T extends { createdAt: string; id: string }>(
  items: T[],
): T[] {
  return [...items].sort((left, right) =>
    left.createdAt === right.createdAt
      ? left.id.localeCompare(right.id)
      : left.createdAt.localeCompare(right.createdAt),
  );
}

export function sortBySceneOrder<T extends { createdAt: string; id: string }>(
  records: T[],
  order: readonly string[] | undefined,
): T[] {
  const index = new Map((order ?? []).map((id, position) => [id, position]));
  return [...records].sort((left, right) => {
    const leftIndex = index.get(left.id);
    const rightIndex = index.get(right.id);
    if (leftIndex !== undefined || rightIndex !== undefined) {
      return (
        (leftIndex ?? Number.MAX_SAFE_INTEGER) -
        (rightIndex ?? Number.MAX_SAFE_INTEGER)
      );
    }
    return left.createdAt === right.createdAt
      ? left.id.localeCompare(right.id)
      : left.createdAt.localeCompare(right.createdAt);
  });
}

export async function readScenes(
  partyId: string,
  memberIds: ReadonlySet<string>,
): Promise<SceneRecord[]> {
  const files = await listSceneFiles(partyId);
  const records: SceneRecord[] = [];
  for (const entry of files) {
    const record = await readSceneFile(partyId, entry.id, memberIds);
    if (record) records.push(record);
  }
  return sortByCreatedAt(records);
}
