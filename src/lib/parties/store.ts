import fs from 'node:fs/promises';
import path from 'node:path';

import { quarantineFile } from '@/lib/characters';
import { publishChange } from '@/lib/events';
import { logFailure } from '@/lib/log';
import {
  afterDataLock,
  getPartiesDir,
  getPartyDir,
  getPartyFile,
  readThroughCache,
  withDataLock,
  withSheetLock,
  writeJsonAtomic,
} from '@/lib/storage';
import { isPartyId, readRevisionField } from '@/lib/storage/shared';

import { jsonByteLength, PARTY_LIMITS } from './limits';
import {
  createPartyRecord,
  normalizePartyRecord,
  PARTY_SCHEMA_VERSION,
  type CreatePartyRecordInput,
  type PartyRecordV1,
} from './record';
import { derivePartyChangeTopics, PARTY_TOPICS } from './topics';

/**
 * ─── LANDMARK: PARTY STORE ─────────────────────────────────────────────────
 * `data/parties/<id>/party.json` — одна запись на партию, как лист на файл.
 * Чтение идёт через `readThroughCache` (подпись inode/mtime/size), запись —
 * `writeJsonAtomic` с `.bak`, поэтому процесс не оставляет обрезанный JSON.
 *
 * Блокировки:
 *   • создание — под глобальным `withDataLock`: оно считает все партии
 *     пользователя и не должно гоняться с параллельным созданием;
 *   • правка одной партии — под `withSheetLock('party:<id>')`: разные партии
 *     пишутся параллельно, одна — строго по очереди;
 *   • `updateParty({ locked: true })` нужен вызывающему, который уже держит
 *     `withDataLock` (каскад удаления листа/аккаунта): повторный захват дал бы
 *     deadlock.
 *
 * Битый или неразобранный `party.json` не роняет список: файл копируется в
 * карантин, партия пропускается (fail closed), остальные читаются.
 */

export type PartyStoreErrorCode =
  | 'party_limit'
  | 'membership_limit'
  | 'record_too_large'
  | 'invalid_record'
  | 'rev_mismatch';

export class PartyStoreError extends Error {
  readonly code: PartyStoreErrorCode;

  constructor(code: PartyStoreErrorCode, message: string) {
    super(message);
    this.name = 'PartyStoreError';
    this.code = code;
  }
}

export interface UpdatePartyOptions {
  /** Вызывающий уже держит глобальный `withDataLock`. */
  locked?: boolean;
  nowMs?: number;
  /**
   * Не двигать `rev`/`updatedAt`: вызывающий меняет только подсистему со
   * своим счётчиком (`scenesRev`). Иначе перетаскивание токена на карте
   * ломало бы `If-Match` у того, кто в этот момент переименовывает стол, и
   * поднимало бы стол в списке «свежих» без правки самой партии.
   */
  keepRevision?: boolean;
  /**
   * Оптимистичная блокировка по `rev`: если запись уже ушла вперёд, мутация
   * отклоняется `rev_mismatch` вместо перезаписи чужой правки. Проверка
   * внутри лока, поэтому не гоняется с параллельной записью.
   */
  expectedRev?: number;
  /**
   * Явные темы события. Нужны точечным путям: контент сцены меняет только
   * `scene:<id>`, хотя запись стола для `scenesRev` ещё обновляется. Без
   * переданного набора темы выводятся из разницы записей.
   */
  topics?: readonly string[];
  /** Ревизии тем для события; для `party.meta`/`party.scenes` дополняются. */
  revisions?: Readonly<Record<string, number>>;
}

/** Версия файла до нормализации: нужна, чтобы не карантинить более новый v. */
async function readPartyFileVersion(filePath: string): Promise<number | null> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const version = (parsed as Record<string, unknown>).v;
    return typeof version === 'number' ? version : null;
  } catch {
    return null;
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Прочитать запись партии. `null` — нет файла, id небезопасен или файл не
 * разобрался. Файл более новой версии не карантинится: его нельзя
 * перезаписывать, но и «битым» он не является.
 */
export async function readPartyRecord(
  partyId: string,
): Promise<PartyRecordV1 | null> {
  const filePath = getPartyFile(partyId);
  if (!filePath) return null;

  const record = await readThroughCache<PartyRecordV1>(filePath, (raw) =>
    normalizePartyRecord(JSON.parse(raw) as unknown),
  );
  if (record) return record;

  if (!(await fileExists(filePath))) return null;
  const version = await readPartyFileVersion(filePath);
  if (version !== null && version > PARTY_SCHEMA_VERSION) return null;

  await quarantineFile(filePath, {
    group: 'parties',
    name: partyId,
    reason: 'файл не разобрался как party.json',
    report: { kind: 'party', id: partyId },
  });
  return null;
}

/**
 * Все читаемые партии. Порядок — свежие сверху: `updatedAt` меняется только
 * осмысленной правкой, поэтому список не прыгает от чтения.
 */
export async function listPartyRecords(): Promise<PartyRecordV1[]> {
  let names: string[];
  try {
    const entries = await fs.readdir(getPartiesDir(), { withFileTypes: true });
    names = entries.filter((entry) => entry.isDirectory()).map((e) => e.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      logFailure('parties.list.failed', error);
    }
    return [];
  }

  const records = await Promise.all(
    names.filter((name) => isPartyId(name)).map((id) => readPartyRecord(id)),
  );
  return records
    .filter((record): record is PartyRecordV1 => record !== null)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

/**
 * Суммарный размер всех файлов каталога партии (рекурсивно: `scenes/`,
 * `invites.json`, документы). `PARTY_LIMITS.partyDirBytes` обещает лимит
 * каталога, а не только `party.json`, поэтому считаем на каждой записи.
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
 * Не дать каталогу партии выйти за `partyDirBytes` перед записью. Проверка
 * консервативная (старая версия файла учитывается в текущем размере), поэтому
 * на границе лимита может отказать чуть раньше — лучше, чем диск сверх квоты.
 */
export async function assertPartyDirFits(
  partyId: string,
  extraBytes: number,
): Promise<void> {
  const current = await partyDirBytes(partyId);
  if (current + extraBytes > PARTY_LIMITS.partyDirBytes) {
    throw new PartyStoreError(
      'record_too_large',
      'Party directory exceeds the byte limit.',
    );
  }
}

/**
 * Создать партию. Лимиты проверяются по всем партиям: `partiesPerUser` — где
 * uid владелец, `membershipsPerUser` — где он вообще участник (свои и чужие
 * столы вместе).
 */
export async function createParty(
  input: CreatePartyRecordInput,
): Promise<PartyRecordV1> {
  return withDataLock(async () => {
    const parties = await listPartyRecords();
    const owned = parties.filter(
      (party) => party.ownerUid === input.ownerUid,
    ).length;
    if (owned >= PARTY_LIMITS.partiesPerUser) {
      throw new PartyStoreError(
        'party_limit',
        `Party limit reached (${PARTY_LIMITS.partiesPerUser}).`,
      );
    }
    const memberships = parties.filter((party) =>
      party.members.some((member) => member.uid === input.ownerUid),
    ).length;
    if (memberships >= PARTY_LIMITS.membershipsPerUser) {
      throw new PartyStoreError(
        'membership_limit',
        `Membership limit reached (${PARTY_LIMITS.membershipsPerUser}).`,
      );
    }

    const record = createPartyRecord(input);
    await assertPartyDirFits(record.id, jsonByteLength(record));

    const dir = getPartyDir(record.id);
    const filePath = getPartyFile(record.id);
    if (!dir || !filePath) {
      throw new PartyStoreError('invalid_record', 'Party id is not path-safe.');
    }
    await fs.mkdir(dir, { recursive: true });
    await writeJsonAtomic(filePath, record, { backup: true });
    return record;
  });
}

/**
 * Прочитать, изменить и записать партию под её локом. `updater` возвращает
 * `null`, если менять нечего; тогда файл не переписывается.
 *
 * `rev` растёт на сервере, а `grantsRev` — только при правке грантов: клиент
 * фиксирует обе версии независимо. Неизменяемые поля (`id`, `ownerUid`,
 * `createdAt`) сторожатся здесь, чтобы ошибка вызывающего не переписала
 * владельца.
 */
export async function updateParty(
  partyId: string,
  updater: (party: PartyRecordV1) => PartyRecordV1 | null,
  options: UpdatePartyOptions = {},
): Promise<PartyRecordV1 | null> {
  if (!isPartyId(partyId)) return null;

  const run = async (): Promise<PartyRecordV1 | null> => {
    const current = await readPartyRecord(partyId);
    if (!current) return null;
    if (
      options.expectedRev !== undefined &&
      current.rev !== options.expectedRev
    ) {
      throw new PartyStoreError(
        'rev_mismatch',
        'The party changed in another request.',
      );
    }

    const next = updater(current);
    if (!next) return null;
    if (
      next.v !== PARTY_SCHEMA_VERSION ||
      next.id !== current.id ||
      next.ownerUid !== current.ownerUid ||
      next.createdAt !== current.createdAt
    ) {
      throw new PartyStoreError(
        'invalid_record',
        'Party updater changed an immutable field.',
      );
    }

    const saved: PartyRecordV1 = options.keepRevision
      ? { ...next, rev: current.rev, updatedAt: current.updatedAt }
      : {
          ...next,
          rev: readRevisionField(current, 'rev') + 1,
          updatedAt: new Date(options.nowMs ?? Date.now()).toISOString(),
        };
    // Последний барьер: в файл уходит только то, что снова проходит
    // нормализацию. Ошибка в updater (лишнее поле, битый грант) не должна
    // попасть на диск и «вылечиться» только при следующем чтении.
    const checked = normalizePartyRecord(saved);
    if (!checked) {
      throw new PartyStoreError(
        'invalid_record',
        'Party updater produced an invalid record.',
      );
    }
    await assertPartyDirFits(partyId, jsonByteLength(checked));

    const filePath = getPartyFile(partyId);
    if (!filePath) {
      throw new PartyStoreError('invalid_record', 'Party id is not path-safe.');
    }
    await writeJsonAtomic(filePath, checked, { backup: true });
    const derived = derivePartyChangeTopics(current, checked);
    const topics = [...(options.topics ?? derived.topics)].sort();
    const revisions: Record<string, number> = {
      ...(options.revisions ?? {}),
    };
    if (
      topics.includes(PARTY_TOPICS.meta) &&
      revisions[PARTY_TOPICS.meta] === undefined
    ) {
      revisions[PARTY_TOPICS.meta] = checked.rev;
    }
    if (
      topics.includes(PARTY_TOPICS.scenes) &&
      revisions[PARTY_TOPICS.scenes] === undefined
    ) {
      revisions[PARTY_TOPICS.scenes] = checked.scenesRev;
    }
    // Если вызывающий держит глобальный лок, публикация уйдёт после его снятия.
    afterDataLock(() =>
      publishChange({
        type: 'party',
        partyId: checked.id,
        topics,
        ...(Object.keys(revisions).length > 0 ? { revisions } : {}),
      }),
    );
    return checked;
  };

  return options.locked ? run() : withSheetLock(`party:${partyId}`, run);
}
