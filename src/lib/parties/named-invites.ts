import fs from 'node:fs/promises';

import {
  getPartyInvitesFile,
  withSheetLock,
  writeJsonAtomic,
} from '@/lib/storage';
import { isInviteId, newInviteId } from '@/lib/storage/shared';

import { measurePartyFilePair, notePartyFileWrite } from './dir-size';
import { normalizeInviteCode } from './invite-code';
import {
  generateInviteCode,
  hashesEqual,
  hashInviteCode,
  inviteDaysMs,
} from './invite-crypto';
import {
  isInviteHash,
  isInviteMaxUses,
  isInviteUses,
  isValidIsoDate,
} from './invite-fields';
import { jsonByteLength, PARTY_LIMITS } from './limits';
import type { PartyRecordV1 } from './record';
import { listPartyRecords } from './store';

/**
 * ─── LANDMARK: NAMED INVITES ──────────────────────────────────────────────
 * Именные одноразовые приглашения живут отдельным `parties/<id>/invites.json`
 * (v1), чтобы не менять схему `party.json`. Общий код остаётся в `party.json`
 * и продолжает работать: join читает оба источника.
 *
 * На диске — только HMAC кода: сам код показывается один раз при выпуске и
 * больше не восстанавливается. Статус считается из полей записи:
 * `revoked` → `accepted` (uses/maxUses) → `expired` → `pending`.
 *
 * Терминальные записи (revoked/accepted/expired) не копятся вечно: они
 * хранятся `namedInviteRetentionDays` дней от момента смены статуса и
 * вычищаются при чтении списка, выпуске/отзыве и стартовой уборке. Лимит
 * активных по-прежнему считает только `pending`.
 *
 * Запись идёт под тем же `party:<id>`, что и правка стола; join уже держит
 * глобальный `withDataLock`, поэтому `markNamedInviteAccepted` не берёт лок
 * сам (иначе был бы deadlock).
 */

export type NamedInviteStatus = 'pending' | 'accepted' | 'expired' | 'revoked';

export interface NamedInviteRecord {
  id: string;
  label: string;
  /** HMAC-SHA256 нормализованного кода; сам код не хранится. */
  codeHash: string;
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  uses: number;
  revokedAt?: string;
  acceptedAt?: string;
}

/** Приглашение для ответа API: без хэша кода. */
export interface NamedInviteView {
  id: string;
  label: string;
  status: NamedInviteStatus;
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  uses: number;
  acceptedAt?: string;
  revokedAt?: string;
}

interface NamedInvitesFile {
  v: 1;
  invites: NamedInviteRecord[];
}

const FILE_VERSION = 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeInvite(value: unknown): NamedInviteRecord | null {
  if (!isRecord(value)) return null;
  if (!isInviteId(value.id)) return null;
  const label = typeof value.label === 'string' ? value.label.trim() : '';
  if (!label || label.length > PARTY_LIMITS.inviteLabelChars) return null;
  if (!isInviteHash(value.codeHash)) return null;
  if (!isValidIsoDate(value.createdAt) || !isValidIsoDate(value.expiresAt)) {
    return null;
  }
  if (!isInviteUses(value.uses) || !isInviteMaxUses(value.maxUses)) {
    return null;
  }

  const record: NamedInviteRecord = {
    id: value.id,
    label,
    codeHash: value.codeHash,
    createdAt: new Date(value.createdAt).toISOString(),
    expiresAt: new Date(value.expiresAt).toISOString(),
    maxUses: value.maxUses,
    uses: value.uses,
  };
  if (isValidIsoDate(value.revokedAt)) {
    record.revokedAt = new Date(value.revokedAt).toISOString();
  }
  if (isValidIsoDate(value.acceptedAt)) {
    record.acceptedAt = new Date(value.acceptedAt).toISOString();
  }
  return record;
}

/** Записи стола; битые элементы отбрасываются, файл не роняет join. */
export async function readNamedInvites(
  partyId: string,
): Promise<NamedInviteRecord[]> {
  const file = getPartyInvitesFile(partyId);
  if (!file) return [];
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || parsed.v !== FILE_VERSION) return [];
  if (!Array.isArray(parsed.invites)) return [];

  const invites: NamedInviteRecord[] = [];
  const ids = new Set<string>();
  for (const entry of parsed.invites) {
    const invite = normalizeInvite(entry);
    if (!invite || ids.has(invite.id)) continue;
    ids.add(invite.id);
    invites.push(invite);
  }
  return invites;
}

async function writeNamedInvites(
  partyId: string,
  invites: NamedInviteRecord[],
): Promise<void> {
  const file = getPartyInvitesFile(partyId);
  if (!file) throw new Error('Invalid party id.');
  const payload: NamedInvitesFile = { v: FILE_VERSION, invites };
  const before = await measurePartyFilePair(file);
  await writeJsonAtomic(file, payload, { backup: true });
  notePartyFileWrite(partyId, before, {
    fileBytes: jsonByteLength(payload),
    backup: true,
  });
}

export function namedInviteStatus(
  invite: NamedInviteRecord,
  nowMs = Date.now(),
): NamedInviteStatus {
  if (invite.revokedAt) return 'revoked';
  if (invite.acceptedAt || invite.uses >= invite.maxUses) return 'accepted';
  if (Date.parse(invite.expiresAt) <= nowMs) return 'expired';
  return 'pending';
}

export function toNamedInviteView(
  invite: NamedInviteRecord,
  nowMs = Date.now(),
): NamedInviteView {
  return {
    id: invite.id,
    label: invite.label,
    status: namedInviteStatus(invite, nowMs),
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    maxUses: invite.maxUses,
    uses: invite.uses,
    ...(invite.acceptedAt ? { acceptedAt: invite.acceptedAt } : {}),
    ...(invite.revokedAt ? { revokedAt: invite.revokedAt } : {}),
  };
}

/**
 * Момент смены терминального статуса — от него считается retention.
 * `pending` не чистится; у `accepted` без `acceptedAt` (битая/старая запись с
 * `uses >= maxUses`) отсчёт идёт от `expiresAt`, иначе она не удалилась бы
 * никогда.
 */
function namedInviteTerminalAt(
  invite: NamedInviteRecord,
  nowMs: number,
): number | null {
  const status = namedInviteStatus(invite, nowMs);
  if (status === 'pending') return null;
  if (status === 'revoked') {
    return Date.parse(invite.revokedAt ?? invite.expiresAt);
  }
  if (status === 'accepted') {
    return Date.parse(invite.acceptedAt ?? invite.expiresAt);
  }
  return Date.parse(invite.expiresAt);
}

function retainNamedInvites(
  invites: NamedInviteRecord[],
  nowMs: number,
): { retained: NamedInviteRecord[]; pruned: number } {
  const retentionMs = inviteDaysMs(PARTY_LIMITS.namedInviteRetentionDays);
  const retained = invites.filter((invite) => {
    const terminalAt = namedInviteTerminalAt(invite, nowMs);
    return terminalAt === null || nowMs - terminalAt < retentionMs;
  });
  return { retained, pruned: invites.length - retained.length };
}

/**
 * Чистка под уже взятым `party:<id>`: переписывает файл только если реально
 * удалили хотя бы одну запись.
 */
async function pruneNamedInvitesLocked(
  partyId: string,
  nowMs: number,
): Promise<{ retained: NamedInviteRecord[]; pruned: number }> {
  const result = retainNamedInvites(await readNamedInvites(partyId), nowMs);
  if (result.pruned > 0) {
    await writeNamedInvites(partyId, result.retained);
  }
  return result;
}

/**
 * Авточистка терминальных именных приглашений старше retention. `pending` не
 * трогает; возвращает число удалённых записей.
 */
export async function pruneNamedInvites(
  partyId: string,
  options: { nowMs?: number } = {},
): Promise<number> {
  const nowMs = options.nowMs ?? Date.now();
  return withSheetLock(`party:${partyId}`, async () => {
    const { pruned } = await pruneNamedInvitesLocked(partyId, nowMs);
    return pruned;
  });
}

export async function listNamedInvites(
  partyId: string,
  options: { nowMs?: number } = {},
): Promise<NamedInviteView[]> {
  const nowMs = options.nowMs ?? Date.now();
  return withSheetLock(`party:${partyId}`, async () => {
    const { retained } = await pruneNamedInvitesLocked(partyId, nowMs);
    return retained.map((invite) => toNamedInviteView(invite, nowMs));
  });
}

export type NamedInviteFailure = {
  ok: false;
  status: 400 | 409;
  reason:
    'invalid_label' | 'invalid_lifetime' | 'invalid_max_uses' | 'invite_limit';
  error: string;
};

export interface CreateNamedInviteInput {
  partyId: string;
  label: string;
  days?: number;
  maxUses?: number;
  nowMs?: number;
}

export type CreateNamedInviteOutcome =
  { ok: true; code: string; invite: NamedInviteView } | NamedInviteFailure;

/**
 * Выпустить именное приглашение. Код возвращается один раз; в файле остаётся
 * HMAC. Лимит активных считается по ещё живым приглашениям: отозванные и
 * принятые не мешают выпускать новые. Перед проверкой лимита снимаются
 * терминальные записи старше retention.
 */
export async function createNamedInvite(
  input: CreateNamedInviteInput,
): Promise<CreateNamedInviteOutcome> {
  const label = input.label.trim();
  if (!label || label.length > PARTY_LIMITS.inviteLabelChars) {
    return {
      ok: false,
      status: 400,
      reason: 'invalid_label',
      error: `label must contain 1 to ${PARTY_LIMITS.inviteLabelChars} characters.`,
    };
  }
  if (
    input.days !== undefined &&
    (!Number.isInteger(input.days) ||
      input.days < 1 ||
      input.days > PARTY_LIMITS.inviteMaxDays)
  ) {
    return {
      ok: false,
      status: 400,
      reason: 'invalid_lifetime',
      error: `days must be an integer from 1 to ${PARTY_LIMITS.inviteMaxDays}.`,
    };
  }
  if (
    input.maxUses !== undefined &&
    (!Number.isInteger(input.maxUses) ||
      input.maxUses < 1 ||
      input.maxUses > PARTY_LIMITS.inviteMaxUses)
  ) {
    return {
      ok: false,
      status: 400,
      reason: 'invalid_max_uses',
      error: `maxUses must be an integer from 1 to ${PARTY_LIMITS.inviteMaxUses}.`,
    };
  }

  return withSheetLock(`party:${input.partyId}`, async () => {
    const nowMs = input.nowMs ?? Date.now();
    const { retained: invites } = await pruneNamedInvitesLocked(
      input.partyId,
      nowMs,
    );
    const active = invites.filter(
      (invite) => namedInviteStatus(invite, nowMs) === 'pending',
    ).length;
    if (active >= PARTY_LIMITS.namedInvitesPerParty) {
      return {
        ok: false,
        status: 409,
        reason: 'invite_limit',
        error: `A party holds at most ${PARTY_LIMITS.namedInvitesPerParty} active named invites.`,
      };
    }

    const code = generateInviteCode();
    const days = input.days ?? PARTY_LIMITS.inviteDefaultDays;
    const createdAt = new Date(nowMs).toISOString();
    const invite: NamedInviteRecord = {
      id: newInviteId(),
      label,
      codeHash: await hashInviteCode(code),
      createdAt,
      expiresAt: new Date(nowMs + inviteDaysMs(days)).toISOString(),
      maxUses: input.maxUses ?? 1,
      uses: 0,
    };
    await writeNamedInvites(input.partyId, [...invites, invite]);
    return { ok: true, code, invite: toNamedInviteView(invite, nowMs) };
  });
}

export async function revokeNamedInvite(
  partyId: string,
  inviteId: string,
  options: { nowMs?: number } = {},
): Promise<{ ok: true; revoked: boolean } | { ok: false; status: 400 }> {
  if (!isInviteId(inviteId)) return { ok: false, status: 400 };

  return withSheetLock(`party:${partyId}`, async () => {
    const nowMs = options.nowMs ?? Date.now();
    const { retained: invites } = await pruneNamedInvitesLocked(partyId, nowMs);
    const index = invites.findIndex((invite) => invite.id === inviteId);
    if (index === -1 || invites[index].revokedAt) {
      return { ok: true, revoked: index !== -1 };
    }
    invites[index] = {
      ...invites[index],
      revokedAt: new Date(nowMs).toISOString(),
    };
    await writeNamedInvites(partyId, invites);
    return { ok: true, revoked: true };
  });
}

export interface NamedInviteMatch {
  party: PartyRecordV1;
  invite: NamedInviteRecord;
}

/**
 * Найти стол по именному коду. Сканирование всех столов — тот же порядок, что
 * у общего кода: кодов немного, а отдельного глобального индекса нет.
 */
export async function findNamedInviteByCode(
  code: string,
  options: { nowMs?: number } = {},
): Promise<NamedInviteMatch | null> {
  const normalized = normalizeInviteCode(code);
  if (!normalized) return null;
  const hash = await hashInviteCode(normalized);
  const nowMs = options.nowMs ?? Date.now();

  for (const party of await listPartyRecords()) {
    if (party.archivedAt) continue;
    const invites = await readNamedInvites(party.id);
    const invite = invites.find((entry) => hashesEqual(entry.codeHash, hash));
    if (!invite) continue;
    if (namedInviteStatus(invite, nowMs) !== 'pending') return null;
    return { party, invite };
  }
  return null;
}

/**
 * Отметить успешный вход. Вызывается только из join под `withDataLock`:
 * повторный вход того же участника сюда не доходит, поэтому `uses` не растёт
 * дважды. `acceptedAt` ставится один раз, даже если `maxUses` больше одного.
 */
export async function markNamedInviteAccepted(
  partyId: string,
  inviteId: string,
  nowMs = Date.now(),
): Promise<void> {
  const invites = await readNamedInvites(partyId);
  const index = invites.findIndex((invite) => invite.id === inviteId);
  if (index === -1) return;
  const invite = invites[index];
  if (namedInviteStatus(invite, nowMs) !== 'pending') return;
  invites[index] = {
    ...invite,
    uses: invite.uses + 1,
    acceptedAt: invite.acceptedAt ?? new Date(nowMs).toISOString(),
  };
  await writeNamedInvites(partyId, invites);
}
