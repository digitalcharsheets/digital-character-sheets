import fs from 'fs/promises';
import path from 'node:path';

import { logFailure } from '@/lib/log';
import {
  getPartyDir,
  getPartyFile,
  getPartyTrashDir,
  invalidateCachedFile,
  movePath,
  withDataLock,
} from '@/lib/storage';
import { isPartyId } from '@/lib/storage/shared';
import {
  isTrashExpired,
  parseTrashMeta,
  recordDestruction,
  TRASH_RETENTION_DAYS,
} from '@/lib/trash';

import { PARTY_LIMITS } from './limits';
import { listPartyRecords } from './store';

/**
 * ─── LANDMARK: PARTY TRASH ────────────────────────────────────────────────
 * Удалённый стол уезжает в `.trash/parties/<id>-<timestamp>/` с `meta.json`.
 * Пока корзина не показывала столы, кнопка «Удалить в корзину» фактически
 * прятала стол навсегда: восстановить его из UI было нельзя.
 *
 * Владелец видит и восстанавливает только свои записи (`ownerUid` в meta);
 * игроки — ничего. Восстановление возвращает каталог в `data/parties/<id>`,
 * убирает служебный `meta.json` и снова делает стол доступным участникам.
 * Просроченные записи не показываются и не восстанавливаются — их удаляет
 * `cleanupExpiredTrash`.
 */

export interface PartyTrashEntry {
  partyId: string;
  name: string;
  deletedAt: string;
  expiresAt: string;
  /** Данные для карточки `PartyCard`; старые записи без party.json дают null/0. */
  systemId: string | null;
  memberCount: number;
  grantCount: number;
}

interface TrashCandidate {
  dir: string;
  entry: PartyTrashEntry;
}

async function readCandidates(ownerUid: string): Promise<TrashCandidate[]> {
  let dirents;
  try {
    dirents = await fs.readdir(getPartyTrashDir(), { withFileTypes: true });
  } catch {
    return [];
  }
  const candidates: TrashCandidate[] = [];
  for (const dirent of dirents) {
    if (!dirent.isDirectory()) continue;
    const dir = path.join(getPartyTrashDir(), dirent.name);
    let raw: unknown;
    try {
      raw = JSON.parse(await fs.readFile(path.join(dir, 'meta.json'), 'utf8'));
    } catch {
      continue;
    }
    const meta = parseTrashMeta(raw);
    if (!meta || meta.kind !== 'party') continue;
    if (meta.ownerUid !== ownerUid) continue;
    if (isTrashExpired(meta)) continue;
    // Карточка стола показывает редакцию и счётчики; в корзине их нет в
    // meta.json, поэтому читаем тот же party.json, что лежит в тени. Битый
    // или старый файл не должен прятать запись: поля просто остаются пустыми.
    let card: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(
        await fs.readFile(path.join(dir, 'party.json'), 'utf8'),
      ) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        card = parsed as Record<string, unknown>;
      }
    } catch {
      // Тень без party.json всё равно показываем: восстановление решает владелец.
    }
    candidates.push({
      dir,
      entry: {
        partyId: meta.partyId,
        name:
          meta.name ??
          (typeof card.name === 'string' && card.name.trim()
            ? card.name
            : meta.partyId),
        deletedAt: meta.deletedAt,
        expiresAt: meta.expiresAt,
        systemId: typeof card.systemId === 'string' ? card.systemId : null,
        memberCount: Array.isArray(card.members) ? card.members.length : 0,
        grantCount: Array.isArray(card.grants) ? card.grants.length : 0,
      },
    });
  }
  return candidates;
}

/** Удалённые столы владельца: по одной (самой свежей) записи на стол. */
export async function listTrashedParties(
  ownerUid: string,
): Promise<PartyTrashEntry[]> {
  const candidates = await readCandidates(ownerUid);
  const byParty = new Map<string, PartyTrashEntry>();
  for (const candidate of candidates) {
    const previous = byParty.get(candidate.entry.partyId);
    if (!previous || candidate.entry.deletedAt > previous.deletedAt) {
      byParty.set(candidate.entry.partyId, candidate.entry);
    }
  }
  return [...byParty.values()].sort((a, b) =>
    b.deletedAt.localeCompare(a.deletedAt),
  );
}

export type RestoreTrashedPartyOutcome =
  | { ok: true; party: PartyTrashEntry }
  | { ok: false; status: 404 | 409; reason: string; error: string };

/** Вернуть стол из корзины в активные. Только владелец и только если id свободен. */
export async function restoreTrashedParty(
  partyId: string,
  actorUid: string,
): Promise<RestoreTrashedPartyOutcome> {
  if (!isPartyId(partyId)) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Party not found in trash.',
    };
  }
  return withDataLock(async () => {
    const candidates = (await readCandidates(actorUid))
      .filter((candidate) => candidate.entry.partyId === partyId)
      .sort((a, b) => b.entry.deletedAt.localeCompare(a.entry.deletedAt));
    const candidate = candidates[0];
    if (!candidate) {
      return {
        ok: false,
        status: 404,
        reason: 'not_found',
        error: 'Party not found in trash.',
      };
    }

    const destination = getPartyDir(partyId);
    const file = getPartyFile(partyId);
    if (!destination || !file) {
      return {
        ok: false,
        status: 404,
        reason: 'not_found',
        error: 'Party not found in trash.',
      };
    }
    try {
      await fs.access(destination);
      return {
        ok: false,
        status: 409,
        reason: 'party_exists',
        error: 'A party with this id already exists.',
      };
    } catch {
      // Свободно — можно возвращать.
    }

    // Проверяем владельца по самой записи стола, а не только по meta.json.
    let partyRaw: unknown;
    try {
      partyRaw = JSON.parse(
        await fs.readFile(path.join(candidate.dir, 'party.json'), 'utf8'),
      );
    } catch {
      return {
        ok: false,
        status: 404,
        reason: 'not_found',
        error: 'Party not found in trash.',
      };
    }
    const ownerUid = (partyRaw as { ownerUid?: unknown }).ownerUid;
    if (ownerUid !== actorUid) {
      return {
        ok: false,
        status: 404,
        reason: 'not_found',
        error: 'Party not found in trash.',
      };
    }

    // Восстановление возвращает стол в `data/parties`, поэтому держим те же
    // квоты, что `createParty`: иначе циклом «удалить → создать → восстановить»
    // можно превысить 20/50 и раздуть каталог.
    const parties = await listPartyRecords();
    if (
      parties.filter((party) => party.ownerUid === actorUid).length >=
      PARTY_LIMITS.partiesPerUser
    ) {
      return {
        ok: false,
        status: 409,
        reason: 'party_limit',
        error: `Party limit reached (${PARTY_LIMITS.partiesPerUser}).`,
      };
    }
    if (
      parties.filter((party) =>
        party.members.some((member) => member.uid === actorUid),
      ).length >= PARTY_LIMITS.membershipsPerUser
    ) {
      return {
        ok: false,
        status: 409,
        reason: 'membership_limit',
        error: `Membership limit reached (${PARTY_LIMITS.membershipsPerUser}).`,
      };
    }

    await movePath(candidate.dir, destination);
    await fs.unlink(path.join(destination, 'meta.json')).catch(() => undefined);
    invalidateCachedFile(file);
    return { ok: true, party: candidate.entry };
  });
}

/**
 * Удалить один стол из корзины навсегда. Смотрим только записи владельца:
 * чужой или уже очищенный `partyId` отвечает «не найдено», а не раскрывает
 * существование записи. Повторные копии одного id (после гонки удалений)
 * убираются все, чтобы стол не воскрес из оставшейся тени.
 */
export async function purgeTrashedParty(
  partyId: string,
  actorUid: string,
): Promise<boolean> {
  if (!isPartyId(partyId)) return false;
  return withDataLock(async () => {
    const candidates = (await readCandidates(actorUid)).filter(
      (candidate) => candidate.entry.partyId === partyId,
    );
    for (const candidate of candidates) {
      await fs.rm(candidate.dir, { recursive: true, force: true });
      await recordPartyDestruction(actorUid, candidate.entry.partyId);
    }
    return candidates.length > 0;
  });
}

/** Акт об уничтожении тени стола; ошибка не отменяет уже состоявшееся удаление. */
async function recordPartyDestruction(
  actorUid: string,
  partyId: string,
): Promise<void> {
  try {
    await recordDestruction({
      kind: 'party',
      uid: actorUid,
      objectId: partyId,
      reason: 'user_request',
      performedBy: 'system',
    });
  } catch (error) {
    logFailure('parties.destruction_act.failed', error, { partyId });
  }
}

/**
 * Очистить всю корзину владельца, не дожидаясь срока. Возвращаем число
 * удалённых записей, а не столов: так видно, что очищены и дубли.
 */
export async function purgeTrashedParties(actorUid: string): Promise<number> {
  return withDataLock(async () => {
    const candidates = await readCandidates(actorUid);
    let removed = 0;
    for (const candidate of candidates) {
      await fs.rm(candidate.dir, { recursive: true, force: true });
      removed += 1;
      await recordPartyDestruction(actorUid, candidate.entry.partyId);
    }
    return removed;
  });
}

/** Сколько дней стол живёт в корзине — для UI архива. */
export const PARTY_TRASH_RETENTION_DAYS = TRASH_RETENTION_DAYS;
