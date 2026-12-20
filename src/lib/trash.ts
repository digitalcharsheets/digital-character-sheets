import fs from 'fs/promises';
import { randomBytes } from 'node:crypto';
import type { Dirent } from 'node:fs';
import path from 'path';

import { getInstanceConfig } from '@/lib/config';
import { logFailure } from '@/lib/log';
import {
  appendText,
  clearReadCache,
  getAccountTrashDir,
  getDataDir,
  getHistoryFile,
  getPartyTrashDir,
  getTrashDir,
  getTrashMetaFile,
  getUserDir,
  getUsersDir,
  invalidateCachedFile,
  isSafeId,
  movePath,
  withDataLock,
  writeJsonAtomic,
  writeTextAtomic,
} from '@/lib/storage';
import { isPartyId } from '@/lib/storage/shared';

import { isUid } from './ids';

/**
 * ─── LANDMARK: TRASH ────────────────────────────────────────────────────────
 * Теневое хранение удалённых данных. Три независимых сценария:
 *   • лист персонажа — `<uid>/trash/<id>.json` + `<id>.meta.json`;
 *   • аккаунт — каталог в `<data-dir>/.trash/users/<uid>-<timestamp>`;
 *   • стол — каталог в `<data-dir>/.trash/parties/<id>-<timestamp>`.
 *
 * Срок один для всех — `TRASH_RETENTION_DAYS`. Метаданные лежат отдельным
 * файлом: JSON листа/стола остаётся собой, его схема не знает служебных полей.
 *
 * `cleanupExpiredTrash` идемпотентна и не бросает наружу ошибки отдельной
 * записи: одна битая запись не должна мешать очистить остальные. Вызывается
 * из стартового обслуживания и лениво из API архива с часовым throttle.
 * Архив стола (`archivedAt`) живёт в `data/parties` и очисткой не трогается.
 */
export const TRASH_RETENTION_DAYS = 14;
const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

/** Не чаще раза в час при ленивом вызове из API. */
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

let lastCleanupAt = 0;

export interface CharacterTrashMeta {
  version: 1;
  kind: 'character';
  deletedAt: string;
  expiresAt: string;
  characterId: string;
}

export interface AccountTrashMeta {
  version: 1;
  kind: 'account';
  deletedAt: string;
  expiresAt: string;
  uid: string;
}

/**
 * Тень удалённого стола. `name`/`ownerUid` — подсказка оператору при
 * восстановлении, а не данные для приложения. `reason` отличает обычное
 * удаление владельцем от каскада удаления аккаунта.
 */
export interface PartyTrashMeta {
  version: 1;
  kind: 'party';
  deletedAt: string;
  expiresAt: string;
  partyId: string;
  name?: string;
  ownerUid?: string;
  reason?: string;
}

export type TrashMeta = CharacterTrashMeta | AccountTrashMeta | PartyTrashMeta;

export interface TrashCleanupReport {
  characters: number;
  accounts: number;
  parties: number;
  errors: string[];
}

export function createCharacterTrashMeta(
  characterId: string,
  now: number = Date.now(),
): CharacterTrashMeta {
  return {
    version: 1,
    kind: 'character',
    deletedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + TRASH_RETENTION_MS).toISOString(),
    characterId,
  };
}

export function createAccountTrashMeta(
  uid: string,
  now: number = Date.now(),
): AccountTrashMeta {
  return {
    version: 1,
    kind: 'account',
    deletedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + TRASH_RETENTION_MS).toISOString(),
    uid,
  };
}

interface PartyTrashMetaOptions {
  now?: number;
  name?: string;
  ownerUid?: string;
  reason?: string;
}

export function createPartyTrashMeta(
  partyId: string,
  options: PartyTrashMetaOptions = {},
): PartyTrashMeta {
  const now = options.now ?? Date.now();
  const meta: PartyTrashMeta = {
    version: 1,
    kind: 'party',
    deletedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + TRASH_RETENTION_MS).toISOString(),
    partyId,
  };
  if (options.name) meta.name = options.name;
  if (options.ownerUid) meta.ownerUid = options.ownerUid;
  if (options.reason) meta.reason = options.reason;
  return meta;
}

/** Разбор метаданных: ответ из файла — внешние данные, поэтому проверяем. */
export function parseTrashMeta(raw: unknown): TrashMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  if (data.version !== 1) return null;
  if (typeof data.deletedAt !== 'string' || typeof data.expiresAt !== 'string')
    return null;
  if (Number.isNaN(Date.parse(data.deletedAt))) return null;
  if (Number.isNaN(Date.parse(data.expiresAt))) return null;

  if (data.kind === 'character') {
    const characterId = data.characterId;
    if (typeof characterId !== 'string' || !isSafeId(characterId)) return null;
    return {
      version: 1,
      kind: 'character',
      deletedAt: data.deletedAt,
      expiresAt: data.expiresAt,
      characterId,
    };
  }

  if (data.kind === 'account') {
    const uid = data.uid;
    if (typeof uid !== 'string' || !isUid(uid)) return null;
    return {
      version: 1,
      kind: 'account',
      deletedAt: data.deletedAt,
      expiresAt: data.expiresAt,
      uid,
    };
  }

  if (data.kind === 'party') {
    const partyId = data.partyId;
    if (typeof partyId !== 'string' || !isPartyId(partyId)) return null;
    const meta: PartyTrashMeta = {
      version: 1,
      kind: 'party',
      deletedAt: data.deletedAt,
      expiresAt: data.expiresAt,
      partyId,
    };
    if (typeof data.name === 'string' && data.name.trim() !== '')
      meta.name = data.name;
    if (typeof data.ownerUid === 'string' && isUid(data.ownerUid))
      meta.ownerUid = data.ownerUid;
    if (typeof data.reason === 'string' && data.reason.trim() !== '')
      meta.reason = data.reason;
    return meta;
  }

  return null;
}

export async function readTrashMeta(
  filePath: string,
): Promise<TrashMeta | null> {
  try {
    const raw = JSON.parse(await fs.readFile(filePath, 'utf8')) as unknown;
    return parseTrashMeta(raw);
  } catch {
    return null;
  }
}

export function isTrashExpired(
  meta: Pick<TrashMeta, 'expiresAt'>,
  now: number = Date.now(),
): boolean {
  const expiresAt = Date.parse(meta.expiresAt);
  return Number.isFinite(expiresAt) && expiresAt <= now;
}

/**
 * Перенести каталог аккаунта в теневую копию. Вызывается под `withDataLock`
 * (удаление своего/чужого аккаунта уже держит глобальный лок). Возвращает
 * `null`, если каталога нет: второй DELETE не должен создавать пустую тень.
 */
export async function moveAccountToTrash(
  uid: string,
): Promise<{ dir: string; meta: AccountTrashMeta } | null> {
  if (!isUid(uid)) return null;
  const source = getUserDir(uid);
  try {
    const stat = await fs.stat(source);
    if (!stat.isDirectory()) return null;
  } catch {
    return null;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const suffix = Math.random().toString(36).slice(2, 8);
  const destination = path.join(
    getAccountTrashDir(),
    `${uid}-${stamp}-${suffix}`,
  );
  // movePath сам создаёт каталог назначения и сбрасывает кэш обоих путей;
  // clearReadCache ниже снимает и ключи дочерних файлов аккаунта.
  await movePath(source, destination);
  clearReadCache();

  const meta = createAccountTrashMeta(uid);
  try {
    await writeJsonAtomic(path.join(destination, 'meta.json'), meta);
  } catch (error) {
    // Каталог уже перемещён: терять его из-за метаданных нельзя. Очистка
    // такую запись пропустит до ручного разбора оператором.
    logFailure('trash.account_metadata.failed', error);
  }
  return { dir: destination, meta };
}

interface CleanupOptions {
  now?: number;
  /** Игнорировать часовой throttle (старт приложения, тесты). */
  force?: boolean;
}

async function listDirectory(dir: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function cleanupCharacterTrash(
  uid: string,
  now: number,
  report: TrashCleanupReport,
): Promise<void> {
  const trashDir = getTrashDir(uid);
  const entries = await listDirectory(trashDir);

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    if (entry.name.endsWith('.meta.json')) continue;
    const characterId = entry.name.slice(0, -'.json'.length);
    if (!isSafeId(characterId)) continue;

    const metaFile = getTrashMetaFile(uid, characterId);
    if (!metaFile) continue;

    let meta = await readTrashMeta(metaFile);
    if (!meta) {
      // Метаданные могли не записаться (сбой посреди удаления). Возраст
      // файла — единственный оставшийся ориентир; без него не удаляем.
      try {
        const stat = await fs.stat(path.join(trashDir, entry.name));
        meta = {
          version: 1,
          kind: 'character',
          deletedAt: stat.mtime.toISOString(),
          expiresAt: new Date(stat.mtimeMs + TRASH_RETENTION_MS).toISOString(),
          characterId,
        };
      } catch {
        continue;
      }
    }

    if (meta.kind !== 'character' || !isTrashExpired(meta, now)) continue;

    try {
      await fs.unlink(path.join(trashDir, entry.name));
      await fs.unlink(metaFile).catch(() => undefined);
      // Журнал изменений живёт по пути, который знает `data-dir`: удаляем файл
      // вместе с записью корзины, чтобы не оставлять сирот после срока.
      const historyFile = getHistoryFile(uid, characterId);
      if (historyFile) {
        await fs.unlink(historyFile).catch(() => undefined);
        invalidateCachedFile(historyFile);
      }
      report.characters += 1;
      await recordCleanupDestruction(report, {
        kind: 'character',
        uid,
        objectId: characterId,
        now,
      });
    } catch (error) {
      report.errors.push(
        `character ${uid}/${characterId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

async function cleanupAccountTrash(
  now: number,
  report: TrashCleanupReport,
): Promise<void> {
  const root = getAccountTrashDir();
  const entries = await listDirectory(root);

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    const meta = await readTrashMeta(path.join(dir, 'meta.json'));
    // Без метаданных не удаляем: каталог мог остаться от ручного разбора.
    if (!meta || meta.kind !== 'account' || !isTrashExpired(meta, now))
      continue;
    try {
      await fs.rm(dir, { recursive: true, force: true });
      report.accounts += 1;
      await recordCleanupDestruction(report, {
        kind: 'account',
        uid: meta.uid,
        objectId: null,
        now,
      });
    } catch (error) {
      report.errors.push(
        `account ${entry.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

/**
 * Тень удалённого стола чистится только по валидной метке срока: каталог без
 * `meta.json` мог остаться от ручного восстановления оператором, и удалять его
 * молча нельзя. Архив стола лежит в `data/parties` и здесь не участвует.
 */
async function cleanupPartyTrash(
  now: number,
  report: TrashCleanupReport,
): Promise<void> {
  const root = getPartyTrashDir();
  const entries = await listDirectory(root);

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    const meta = await readTrashMeta(path.join(dir, 'meta.json'));
    if (!meta || meta.kind !== 'party' || !isTrashExpired(meta, now)) continue;
    try {
      await fs.rm(dir, { recursive: true, force: true });
      report.parties += 1;
      await recordCleanupDestruction(report, {
        kind: 'party',
        uid: meta.ownerUid ?? null,
        objectId: meta.partyId,
        now,
      });
    } catch (error) {
      report.errors.push(
        `party ${entry.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

/**
 * Удалить просроченные записи корзины, теневые копии аккаунтов и столов.
 * Ошибки складываются в отчёт, а не бросаются: старт приложения не должен
 * падать из-за одного недоступного файла.
 */
export async function cleanupExpiredTrash(
  options: CleanupOptions = {},
): Promise<TrashCleanupReport> {
  const now = options.now ?? Date.now();
  const report: TrashCleanupReport = {
    characters: 0,
    accounts: 0,
    parties: 0,
    errors: [],
  };

  if (!options.force && now - lastCleanupAt < CLEANUP_INTERVAL_MS) {
    return report;
  }
  lastCleanupAt = now;

  // Очистка меняет те же каталоги, что restore/purge: без глобального лока
  // она могла бы удалить файл между проверкой срока и возвратом листа.
  return withDataLock(async () => {
    const users = await listDirectory(getUsersDir());
    for (const user of users) {
      if (!user.isDirectory() || !isUid(user.name)) continue;
      await cleanupCharacterTrash(user.name, now, report);
    }

    await cleanupAccountTrash(now, report);
    await cleanupPartyTrash(now, report);
    try {
      await pruneExpiredDestructionRecords(now);
    } catch (error) {
      report.errors.push(
        `destruction records: ${error instanceof Error ? error.message : String(error)}`,
      );
      logFailure('trash.destruction_records.failed', error);
    }
    return report;
  });
}

/* ─── DESTRUCTION ACTS AND JOURNAL ────────────────────────────────────────── */

/**
 * ─── LANDMARK: DESTRUCTION ACTS / JOURNAL ───────────────────────────────────
 * Приказ Роскомнадзора № 179 (ч. 7 ст. 21 152-ФЗ) требует подтверждать
 * уничтожение персональных данных актом и выгрузкой из журнала событий;
 * акт и выгрузка хранятся три года с момента уничтожения (п. 8 приказа).
 * Когда корзина действительно удаляет данные — истёк срок, пользователь
 * очистил корзину или оператор выполнил `trash purge`, — пишем:
 *   • `<data-dir>/destruction/acts/<actId>.json` — акт (0600);
 *   • `<data-dir>/destruction/journal.jsonl` — append-only журнал событий
 *     (одна строка на акт, 0600); он же служит выгрузкой для обработки.
 *
 * Акт намеренно минимален: идентификаторы субъекта и объекта (uid, id листа
 * или стола), категории, причина, способ и дата. Логина, displayName, e-mail
 * и содержимого листов/столов в нём нет — «лишних ПДн» не пишем. Реквизиты
 * оператора и название ИСПДн берутся из `dcs.config.json` (`legal.operator`,
 * `instance.publicName`); если они не заполнены, в акте остаются пустые
 * значения — это принятый риск владельца, а не подмена. Электронная подпись
 * не применяется: это внутренняя запись оператора, бумажную копию при
 * необходимости подписывают вручную. Записи старше трёх лет удаляет
 * `cleanupExpiredTrash` вместе с суточной уборкой.
 */
const DESTRUCTION_DIR_NAME = 'destruction';
const DESTRUCTION_ACTS_DIR_NAME = 'acts';
const DESTRUCTION_JOURNAL_NAME = 'journal.jsonl';
/** п. 8 приказа № 179: акт и выгрузка из журнала хранятся три года. */
const DESTRUCTION_ACT_RETENTION_DAYS = 3 * 365;
const DESTRUCTION_ACT_RETENTION_MS =
  DESTRUCTION_ACT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const DESTRUCTION_METHOD = 'file_delete';
const DESTRUCTION_METHOD_TEXT =
  'файловое удаление файлов и каталогов (unlink / rm -rf) в каталоге данных; ' +
  'резервные копии перезаписываются при ротации (до 30 дней)';

type DestructionTargetKind = 'account' | 'character' | 'party';
type DestructionReason =
  'retention_expired' | 'user_request' | 'operator_purge';

interface DestructionOperator {
  name: string;
  postalAddress: string;
  contactEmail: string;
  registryNumber: string;
}

interface DestructionSubject {
  kind: DestructionTargetKind;
  uid: string | null;
  objectId: string | null;
}

interface DestructionAct {
  version: 1;
  id: string;
  destroyedAt: string;
  retainUntil: string;
  operator: DestructionOperator;
  /** Обработка по поручению не ведётся: сервер на оборудовании оператора. */
  processor: null;
  informationSystem: string;
  subject: DestructionSubject;
  categories: string[];
  method: string;
  methodText: string;
  reason: DestructionReason;
  reasonText: string;
  performedBy: 'system' | 'operator';
  responsible: string | null;
  signature: null;
}

interface DestructionJournalEntry {
  event: 'destruction';
  actId: string;
  destroyedAt: string;
  retainUntil: string;
  subject: DestructionSubject;
  categories: string[];
  informationSystem: string;
  reason: DestructionReason;
  reasonText: string;
}

const DESTRUCTION_CATEGORIES: Readonly<
  Record<DestructionTargetKind, readonly string[]>
> = {
  account: [
    'учётная запись и вход: логин, отображаемое имя, хэши пароля и фразы восстановления, TOTP-секрет, резервные коды',
    'листы персонажей, архив, корзина и история изменений',
    'почтовый контакт (если был указан)',
  ],
  character: ['лист персонажа', 'история изменений листа'],
  party: [
    'параметры стола, участники и гранты',
    'заметки мастера и раздатки',
    'журнал сессий',
    'векторные сцены',
    'ссылка на экран стола',
  ],
};

const DESTRUCTION_REASON_TEXT: Readonly<Record<DestructionReason, string>> = {
  retention_expired: 'истёк срок хранения в корзине (14 дней)',
  user_request: 'пользователь удалил запись из корзины досрочно',
  operator_purge: 'оператор очистил корзину досрочно (trash purge)',
};

function destructionDir(): string {
  return path.join(getDataDir(), DESTRUCTION_DIR_NAME);
}

function destructionActsDir(): string {
  return path.join(destructionDir(), DESTRUCTION_ACTS_DIR_NAME);
}

function destructionJournalFile(): string {
  return path.join(destructionDir(), DESTRUCTION_JOURNAL_NAME);
}

function destructionOperatorConfig(): {
  operator: DestructionOperator;
  informationSystem: string;
} {
  const config = getInstanceConfig();
  const operator = config.legal.operator;
  return {
    operator: {
      name: operator.name,
      postalAddress: operator.postalAddress,
      contactEmail: operator.contactEmail,
      registryNumber: operator.registryNumber,
    },
    informationSystem:
      config.instance.publicName.trim() || 'Digital Character Sheets',
  };
}

function newDestructionActId(now: number): string {
  const stamp = new Date(now).toISOString().replace(/[-:.]/gu, '');
  return `act_${stamp}_${randomBytes(4).toString('hex')}`;
}

function destructionObjectId(
  kind: DestructionTargetKind,
  objectId: string | null,
): string | null {
  if (kind === 'character')
    return objectId && isSafeId(objectId) ? objectId : null;
  if (kind === 'party')
    return objectId && isPartyId(objectId) ? objectId : null;
  return null;
}

function destructionSubject(
  kind: DestructionTargetKind,
  uid: string | null,
  objectId: string | null,
): DestructionSubject {
  return {
    kind,
    uid: isUid(uid) ? uid : null,
    objectId: destructionObjectId(kind, objectId),
  };
}

/**
 * Записать акт об уничтожении и строку журнала. Вызывается только после
 * фактического удаления данных; ошибку пробрасывает, чтобы вызывающий мог
 * сообщить о ней (данные уже удалены — откатывать нечего).
 */
export async function recordDestruction(input: {
  kind: DestructionTargetKind;
  uid: string | null;
  objectId: string | null;
  reason: DestructionReason;
  now?: number;
  performedBy?: 'system' | 'operator';
}): Promise<void> {
  const now = input.now ?? Date.now();
  const { operator, informationSystem } = destructionOperatorConfig();
  const destroyedAt = new Date(now).toISOString();
  const retainUntil = new Date(
    now + DESTRUCTION_ACT_RETENTION_MS,
  ).toISOString();
  const act: DestructionAct = {
    version: 1,
    id: newDestructionActId(now),
    destroyedAt,
    retainUntil,
    operator,
    processor: null,
    informationSystem,
    subject: destructionSubject(input.kind, input.uid, input.objectId),
    categories: [...DESTRUCTION_CATEGORIES[input.kind]],
    method: DESTRUCTION_METHOD,
    methodText: DESTRUCTION_METHOD_TEXT,
    reason: input.reason,
    reasonText: DESTRUCTION_REASON_TEXT[input.reason],
    performedBy: input.performedBy ?? 'system',
    responsible: operator.name.trim() ? operator.name : null,
    signature: null,
  };
  const journalEntry: DestructionJournalEntry = {
    event: 'destruction',
    actId: act.id,
    destroyedAt: act.destroyedAt,
    retainUntil: act.retainUntil,
    subject: act.subject,
    categories: act.categories,
    informationSystem: act.informationSystem,
    reason: act.reason,
    reasonText: act.reasonText,
  };
  const actsDir = destructionActsDir();
  await fs.mkdir(actsDir, { recursive: true });
  await writeJsonAtomic(path.join(actsDir, `${act.id}.json`), act, {
    mode: 0o600,
  });
  await appendText(
    destructionJournalFile(),
    `${JSON.stringify(journalEntry)}\n`,
    { mode: 0o600 },
  );
}

async function recordCleanupDestruction(
  report: TrashCleanupReport,
  input: {
    kind: DestructionTargetKind;
    uid: string | null;
    objectId: string | null;
    now: number;
  },
): Promise<void> {
  try {
    await recordDestruction({
      ...input,
      reason: 'retention_expired',
      performedBy: 'system',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`destruction act: ${message}`);
    logFailure('trash.destruction_act.failed', error);
  }
}

function destructionRecordExpired(record: unknown, now: number): boolean {
  if (!record || typeof record !== 'object') return false;
  const candidate = record as { retainUntil?: unknown; destroyedAt?: unknown };
  const retainUntil =
    typeof candidate.retainUntil === 'string'
      ? Date.parse(candidate.retainUntil)
      : NaN;
  if (Number.isFinite(retainUntil)) return retainUntil <= now;
  const destroyedAt =
    typeof candidate.destroyedAt === 'string'
      ? Date.parse(candidate.destroyedAt)
      : NaN;
  return (
    Number.isFinite(destroyedAt) &&
    destroyedAt + DESTRUCTION_ACT_RETENTION_MS <= now
  );
}

/**
 * Удалить акты и строки журнала старше трёх лет. Битую или нечитаемую запись
 * оставляем: доказательство важнее чистоты каталога. Журнал переписывается
 * атомарно, чтобы читатель не увидел половину строки.
 */
async function pruneExpiredDestructionRecords(now: number): Promise<void> {
  const actsDir = destructionActsDir();
  const entries = await listDirectory(actsDir);
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const file = path.join(actsDir, entry.name);
    try {
      const raw = JSON.parse(await fs.readFile(file, 'utf8')) as unknown;
      if (destructionRecordExpired(raw, now)) await fs.unlink(file);
    } catch {
      // Битый/недоступный акт не удаляем.
    }
  }

  const journalFile = destructionJournalFile();
  let text: string;
  try {
    text = await fs.readFile(journalFile, 'utf8');
  } catch {
    return;
  }
  const kept: string[] = [];
  let dropped = false;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let expired = false;
    try {
      expired = destructionRecordExpired(JSON.parse(line), now);
    } catch {
      expired = false;
    }
    if (expired) {
      dropped = true;
      continue;
    }
    kept.push(line);
  }
  if (dropped) {
    await writeTextAtomic(
      journalFile,
      kept.length > 0 ? `${kept.join('\n')}\n` : '',
      { mode: 0o600 },
    );
  }
}
