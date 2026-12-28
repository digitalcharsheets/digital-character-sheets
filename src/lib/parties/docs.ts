import fs from 'node:fs/promises';

import { quarantineFile } from '@/lib/characters';
import { publishChange } from '@/lib/events';
import {
  afterDataLock,
  getFileSignature,
  getPartyJournalFile,
  getPartyNotesFile,
  getPartySharedFile,
  readThroughCache,
  withSheetLock,
  writeJsonAtomic,
} from '@/lib/storage';
import {
  isMemberId,
  isNoteId,
  isSessionId,
  isSharedId,
  newNoteId,
  newSessionId,
  newSharedId,
} from '@/lib/storage/shared';

import { requireGm } from './access';
import { measurePartyFilePair, notePartyFileWrite } from './dir-size';
import {
  noteView,
  sessionView,
  type StoredNoteDoc,
  type StoredSessionDoc,
} from './docs-views';
import { revMatches, type ExpectedRev } from './if-match';
import { jsonByteLength, PARTY_LIMITS } from './limits';
import type { PartyMemberRecord, PartyRecordV1 } from './record';
import { assertPartyDirFits } from './store';
import { PARTY_TOPICS } from './topics';
import {
  PARTY_DOC_TAGS,
  type PartyDocTag,
  type PartyNoteView,
  type PartySessionView,
} from './types';

/**
 * ─── LANDMARK: PARTY DOCUMENTS ────────────────────────────────────────────
 * Три файла каталога партии: `notes.json` (только мастер), `shared.json`
 * (заметки/раздатки с `visibility`) и `journal.json` (сессии и recap).
 *
 * Почему отдельные файлы, а не поля `party.json`: автосохранение заметок не
 * должно переписывать участников и гранты, а лимит на файл считается по
 * байтам. `rev` есть и у файла, и у документа: правка одного документа не
 * задевает соседние.
 *
 * Лимиты проверяются совместно — количество и байты: сто документов по
 * 50 000 символов иначе обошли бы «2 MiB на файл». Запись идёт под локом
 * `party-docs:<id>:<kind>`; битый файл копируется в карантин, как party.json.
 *
 * Чтение документов мастера игроку недоступно на уровне сервиса, а не только
 * UI: player payload собирается allowlist-ом, `gmNotes` вырезается из сессии.
 */

export type PartyDocsReason =
  | 'invalid_payload'
  | 'quota_exceeded'
  | 'rev_mismatch'
  | 'not_found'
  | 'gm_required'
  | 'party_archived'
  | 'handouts_disabled'
  | 'journal_disabled';

export class PartyDocsError extends Error {
  readonly status: 400 | 403 | 404 | 409;
  readonly reason: PartyDocsReason;
  readonly extra?: Record<string, unknown>;

  constructor(
    status: 400 | 403 | 404 | 409,
    reason: PartyDocsReason,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PartyDocsError';
    this.status = status;
    this.reason = reason;
    this.extra = extra;
  }
}

const DOC_TAGS = PARTY_DOC_TAGS;
interface DocFile<T> {
  v: 1;
  rev: number;
  updatedAt: string;
  docs: T[];
}

type DocKind = 'notes' | 'shared' | 'journal';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isValidDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    Number.isFinite(Date.parse(value))
  );
}
function isValidDateOnly(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}
function toIso(value: string): string {
  return new Date(value).toISOString();
}

function invalid(message: string): never {
  throw new PartyDocsError(400, 'invalid_payload', message);
}

function text(
  value: unknown,
  options: { required: boolean; max: number; label: string },
): string {
  if (value === undefined && !options.required) return '';
  if (typeof value !== 'string') invalid(`${options.label} must be a string.`);
  const trimmed = value.trim();
  if (options.required && trimmed === '') {
    invalid(`${options.label} is required.`);
  }
  if (value.length > options.max) {
    invalid(`${options.label} is longer than ${options.max} characters.`);
  }
  return value;
}

function optionalText(
  value: unknown,
  max: number,
  label: string,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > max) {
    invalid(`${label} must be a string up to ${max} characters.`);
  }
  return value;
}

function assertGm(party: PartyRecordV1, actorUid: string): void {
  if (!requireGm(party, actorUid)) {
    throw new PartyDocsError(403, 'gm_required', 'Only the GM can do this.');
  }
}

function assertWritable(party: PartyRecordV1): void {
  if (party.archivedAt) {
    throw new PartyDocsError(
      403,
      'party_archived',
      'An archived party is read-only.',
    );
  }
}

export function assertSharedReadable(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): void {
  if (member.role !== 'gm' && !party.settings.playersSeeHandouts) {
    throw new PartyDocsError(
      403,
      'handouts_disabled',
      'Handouts are disabled for players.',
    );
  }
}

export function assertJournalReadable(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): void {
  if (member.role !== 'gm' && !party.settings.playersSeeJournal) {
    throw new PartyDocsError(
      403,
      'journal_disabled',
      'The journal is disabled for players.',
    );
  }
}

export async function docFileSignature(
  filePath: string | null,
): Promise<string> {
  return filePath ? ((await getFileSignature(filePath)) ?? '-') : '-';
}

function emptyFile<T>(): DocFile<T> {
  return {
    v: 1,
    rev: 0,
    updatedAt: new Date().toISOString(),
    docs: [],
  };
}

function normalizeVisibility(value: unknown): 'all' | string[] | null {
  if (value === 'all') return 'all';
  if (!Array.isArray(value)) return null;
  const ids: string[] = [];
  for (const raw of value) {
    if (!isMemberId(raw)) return null;
    if (!ids.includes(raw)) ids.push(raw);
  }
  return ids.length > 0 ? ids : null;
}

function normalizeNoteBase(value: Record<string, unknown>) {
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  if (!title || title.length > PARTY_LIMITS.docTitleChars) return null;
  if (
    typeof value.body !== 'string' ||
    value.body.length > PARTY_LIMITS.docBodyChars
  ) {
    return null;
  }
  if (!isValidDate(value.createdAt) || !isValidDate(value.updatedAt)) {
    return null;
  }
  if (
    typeof value.rev !== 'number' ||
    !Number.isInteger(value.rev) ||
    value.rev < 1
  ) {
    return null;
  }
  if (value.tag !== undefined) {
    if (
      typeof value.tag !== 'string' ||
      !DOC_TAGS.includes(value.tag as PartyDocTag)
    ) {
      return null;
    }
  }
  return {
    title,
    body: value.body,
    tag: value.tag as PartyDocTag | undefined,
    createdAt: toIso(value.createdAt),
    updatedAt: toIso(value.updatedAt),
    rev: value.rev,
  };
}

function normalizeAuthorityNote(value: unknown): StoredNoteDoc | null {
  if (!isRecord(value) || !isNoteId(value.id)) return null;
  const base = normalizeNoteBase(value);
  if (!base) return null;
  if (value.kind !== 'note') return null;
  return { id: value.id, kind: 'note', ...base };
}

function normalizeSharedDoc(value: unknown): StoredNoteDoc | null {
  if (!isRecord(value) || !isSharedId(value.id)) return null;
  const base = normalizeNoteBase(value);
  if (!base) return null;
  if (value.kind !== 'note' && value.kind !== 'handout') return null;
  const visibility = normalizeVisibility(value.visibility);
  if (!visibility) return null;
  return { id: value.id, kind: value.kind, visibility, ...base };
}

function normalizeAttendance(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const ids: string[] = [];
  for (const raw of value) {
    if (!isMemberId(raw)) return null;
    if (!ids.includes(raw)) ids.push(raw);
  }
  return ids;
}

function normalizeSession(value: unknown): StoredSessionDoc | null {
  if (!isRecord(value) || !isSessionId(value.id)) return null;
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  if (!title || title.length > PARTY_LIMITS.docTitleChars) return null;
  if (!isValidDateOnly(value.date)) return null;
  if (
    typeof value.recap !== 'string' ||
    value.recap.length > PARTY_LIMITS.docBodyChars
  ) {
    return null;
  }
  if (
    value.gmNotes !== undefined &&
    (typeof value.gmNotes !== 'string' ||
      value.gmNotes.length > PARTY_LIMITS.docBodyChars)
  ) {
    return null;
  }
  const attendance = normalizeAttendance(value.attendance);
  if (!attendance) return null;
  if (value.xp !== undefined) {
    if (
      typeof value.xp !== 'number' ||
      !Number.isInteger(value.xp) ||
      value.xp < 0 ||
      value.xp > 1_000_000
    ) {
      return null;
    }
  }
  if (
    value.loot !== undefined &&
    (typeof value.loot !== 'string' ||
      value.loot.length > PARTY_LIMITS.docBodyChars)
  ) {
    return null;
  }
  if (!isValidDate(value.updatedAt)) return null;
  if (
    typeof value.rev !== 'number' ||
    !Number.isInteger(value.rev) ||
    value.rev < 1
  ) {
    return null;
  }

  return {
    id: value.id,
    title,
    date: value.date,
    recap: value.recap,
    ...(value.gmNotes === undefined ? {} : { gmNotes: value.gmNotes }),
    attendance,
    ...(value.xp === undefined ? {} : { xp: value.xp }),
    ...(value.loot === undefined ? {} : { loot: value.loot }),
    updatedAt: toIso(value.updatedAt),
    rev: value.rev,
  };
}

function normalizeDocFile<T>(
  value: unknown,
  normalizeDoc: (raw: unknown) => T | null,
): DocFile<T> | null {
  if (!isRecord(value) || value.v !== 1) return null;
  if (
    typeof value.rev !== 'number' ||
    !Number.isInteger(value.rev) ||
    value.rev < 0 ||
    !isValidDate(value.updatedAt) ||
    !Array.isArray(value.docs)
  ) {
    return null;
  }
  const docs: T[] = [];
  const ids = new Set<string>();
  for (const raw of value.docs) {
    const doc = normalizeDoc(raw);
    if (!doc) continue;
    const id = (doc as unknown as { id: string }).id;
    if (ids.has(id)) continue;
    ids.add(id);
    docs.push(doc);
  }
  return {
    v: 1,
    rev: value.rev,
    updatedAt: toIso(value.updatedAt),
    docs,
  };
}

interface DocFileConfig {
  file: (partyId: string) => string | null;
  normalize: (raw: unknown) => unknown | null;
  maxDocs: number;
  maxBytes: number;
}

function fileConfig(kind: DocKind): DocFileConfig {
  if (kind === 'notes') {
    return {
      file: getPartyNotesFile,
      normalize: normalizeAuthorityNote,
      maxDocs: PARTY_LIMITS.documentsPerFile,
      maxBytes: PARTY_LIMITS.notesFileBytes,
    };
  }
  if (kind === 'shared') {
    return {
      file: getPartySharedFile,
      normalize: normalizeSharedDoc,
      maxDocs: PARTY_LIMITS.documentsPerFile,
      maxBytes: PARTY_LIMITS.notesFileBytes,
    };
  }
  return {
    file: getPartyJournalFile,
    normalize: normalizeSession,
    maxDocs: PARTY_LIMITS.sessionsPerJournal,
    maxBytes: PARTY_LIMITS.journalFileBytes,
  };
}

async function readDocFile<T>(
  partyId: string,
  kind: DocKind,
  config: DocFileConfig,
): Promise<DocFile<T>> {
  const filePath = config.file(partyId);
  if (!filePath) return emptyFile<T>();

  const file = await readThroughCache<DocFile<T>>(filePath, (raw) =>
    normalizeDocFile<T>(
      JSON.parse(raw) as unknown,
      (doc) => config.normalize(doc) as T | null,
    ),
  );
  if (file) return file;

  let exists = false;
  try {
    exists = (await fs.stat(filePath)).isFile();
  } catch {
    exists = false;
  }
  if (!exists) return emptyFile<T>();

  // Более новую версию не карантиним и не считаем битой: писать поверх неё
  // всё равно нельзя, а оператор увидит причину в журнале.
  let newer = false;
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    newer = isRecord(parsed) && typeof parsed.v === 'number' && parsed.v > 1;
  } catch {
    newer = false;
  }
  if (newer) return emptyFile<T>();

  await quarantineFile(filePath, {
    group: 'parties',
    name: `${partyId}-${kind}`,
    reason: `файл ${kind}.json не разобрался`,
    report: { kind: 'party', id: partyId },
  });
  return emptyFile<T>();
}

async function writeDocFile<T>(
  partyId: string,
  kind: DocKind,
  config: DocFileConfig,
  file: DocFile<T>,
): Promise<void> {
  const filePath = config.file(partyId);
  if (!filePath) {
    throw new PartyDocsError(404, 'not_found', 'Party not found.');
  }
  if (file.docs.length > config.maxDocs) {
    throw new PartyDocsError(
      409,
      'quota_exceeded',
      `A file holds at most ${config.maxDocs} documents.`,
      { limit: kind === 'journal' ? 'sessions' : 'documents' },
    );
  }
  const fileBytes = jsonByteLength(file);
  if (fileBytes > config.maxBytes) {
    throw new PartyDocsError(
      409,
      'quota_exceeded',
      'The document file exceeds its byte limit.',
      { limit: 'bytes' },
    );
  }
  await assertPartyDirFits(partyId, fileBytes);
  const before = await measurePartyFilePair(filePath);
  await writeJsonAtomic(filePath, file, { backup: true });
  notePartyFileWrite(partyId, before, { fileBytes, backup: true });
}

async function mutateDocFile<T>(
  partyId: string,
  kind: DocKind,
  mutator: (docs: T[]) => { docs: T[]; changed: boolean },
  nowMs?: number,
): Promise<DocFile<T>> {
  const config = fileConfig(kind);
  return withSheetLock(`party-docs:${partyId}:${kind}`, async () => {
    const current = await readDocFile<T>(partyId, kind, config);
    const next = mutator(current.docs);
    if (!next.changed) return current;
    const saved: DocFile<T> = {
      v: 1,
      rev: current.rev + 1,
      updatedAt: new Date(nowMs ?? Date.now()).toISOString(),
      docs: next.docs,
    };
    await writeDocFile(partyId, kind, config, saved);
    const topic =
      kind === 'journal'
        ? PARTY_TOPICS.journal
        : kind === 'shared'
          ? PARTY_TOPICS.handouts
          : PARTY_TOPICS.notes;
    afterDataLock(() =>
      publishChange({
        type: 'party',
        partyId,
        topics: [topic],
        revisions: { [topic]: saved.rev },
      }),
    );
    return saved;
  });
}

export interface DocWriteOptions {
  nowMs?: number;
}

// ── заметки мастера ────────────────────────────────────────────────────────

export async function listNotes(
  party: PartyRecordV1,
  actorUid: string,
): Promise<PartyNoteView[]> {
  assertGm(party, actorUid);
  const file = await readDocFile<StoredNoteDoc>(
    party.id,
    'notes',
    fileConfig('notes'),
  );
  return file.docs.map((doc) => noteView(doc));
}

/** Дешёвая подпись списка заметок для раннего 304 (GM-проверка уже здесь). */
export async function notesListSignature(
  party: PartyRecordV1,
  actorUid: string,
): Promise<string> {
  assertGm(party, actorUid);
  return `notes\u0000${party.id}\u0000${await docFileSignature(
    getPartyNotesFile(party.id),
  )}`;
}

export async function createNote(
  party: PartyRecordV1,
  actorUid: string,
  input: unknown,
  options: DocWriteOptions = {},
): Promise<PartyNoteView> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isRecord(input)) invalid('Document must be an object.');

  const title = text(input.title, {
    required: true,
    max: PARTY_LIMITS.docTitleChars,
    label: 'title',
  });
  const body = text(input.body, {
    required: false,
    max: PARTY_LIMITS.docBodyChars,
    label: 'body',
  });
  if (input.tag !== undefined) {
    if (
      typeof input.tag !== 'string' ||
      !DOC_TAGS.includes(input.tag as PartyDocTag)
    ) {
      invalid('tag is not supported.');
    }
  }

  const now = new Date(options.nowMs ?? Date.now()).toISOString();
  const doc: StoredNoteDoc = {
    id: newNoteId(),
    title: title.trim(),
    body,
    kind: 'note',
    ...(input.tag === undefined ? {} : { tag: input.tag as PartyDocTag }),
    createdAt: now,
    updatedAt: now,
    rev: 1,
  };
  await mutateDocFile<StoredNoteDoc>(
    party.id,
    'notes',
    (docs) => ({ docs: [...docs, doc], changed: true }),
    options.nowMs,
  );
  return noteView(doc);
}

export async function updateNote(
  party: PartyRecordV1,
  actorUid: string,
  docId: string,
  input: unknown,
  expectedRev: ExpectedRev,
  options: DocWriteOptions = {},
): Promise<PartyNoteView> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isRecord(input)) invalid('Document must be an object.');

  let updated: StoredNoteDoc | null = null;
  await mutateDocFile<StoredNoteDoc>(
    party.id,
    'notes',
    (docs) => {
      const index = docs.findIndex((doc) => doc.id === docId);
      if (index < 0) {
        throw new PartyDocsError(404, 'not_found', 'Document not found.');
      }
      const current = docs[index];
      if (!revMatches(expectedRev, current.rev)) {
        throw new PartyDocsError(
          409,
          'rev_mismatch',
          'The document changed in another request.',
          { rev: current.rev },
        );
      }
      const title =
        input.title === undefined
          ? current.title
          : text(input.title, {
              required: true,
              max: PARTY_LIMITS.docTitleChars,
              label: 'title',
            }).trim();
      const body =
        input.body === undefined
          ? current.body
          : text(input.body, {
              required: false,
              max: PARTY_LIMITS.docBodyChars,
              label: 'body',
            });
      const tag =
        input.tag === undefined
          ? current.tag
          : typeof input.tag === 'string' &&
              DOC_TAGS.includes(input.tag as PartyDocTag)
            ? (input.tag as PartyDocTag)
            : invalid('tag is not supported.');
      updated = {
        ...current,
        title,
        body,
        ...(tag === undefined ? {} : { tag }),
        updatedAt: new Date(options.nowMs ?? Date.now()).toISOString(),
        rev: current.rev + 1,
      };
      const next = [...docs];
      next[index] = updated;
      return { docs: next, changed: true };
    },
    options.nowMs,
  );
  return noteView(updated!);
}

export async function deleteNote(
  party: PartyRecordV1,
  actorUid: string,
  docId: string,
): Promise<void> {
  assertGm(party, actorUid);
  assertWritable(party);
  await mutateDocFile<StoredNoteDoc>(party.id, 'notes', (docs) => {
    if (!docs.some((doc) => doc.id === docId)) {
      throw new PartyDocsError(404, 'not_found', 'Document not found.');
    }
    return { docs: docs.filter((doc) => doc.id !== docId), changed: true };
  });
}

// ── общие заметки и раздатки ────────────────────────────────────────────────

export async function listShared(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): Promise<PartyNoteView[]> {
  assertSharedReadable(party, member);
  const file = await readDocFile<StoredNoteDoc>(
    party.id,
    'shared',
    fileConfig('shared'),
  );
  const isGm = member.role === 'gm';
  return (
    file.docs
      .filter((doc) => {
        if (isGm) return true;
        if (doc.visibility === 'all') return true;
        return (
          Array.isArray(doc.visibility) && doc.visibility.includes(member.id)
        );
      })
      // Игроку аудитория не нужна и не должна утекать: бейдж у него общий.
      .map((doc) => noteView(doc, isGm))
  );
}

function sharedVisibility(
  value: unknown,
  party: PartyRecordV1,
): 'all' | string[] {
  const visibility = normalizeVisibility(value);
  if (!visibility) invalid('visibility must be "all" or member ids.');
  if (Array.isArray(visibility)) {
    const memberIds = new Set(party.members.map((member) => member.id));
    if (!visibility.every((id) => memberIds.has(id))) {
      invalid('visibility points to a non-member.');
    }
  }
  return visibility;
}

export async function createShared(
  party: PartyRecordV1,
  actorUid: string,
  input: unknown,
  options: DocWriteOptions = {},
): Promise<PartyNoteView> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isRecord(input)) invalid('Document must be an object.');

  const title = text(input.title, {
    required: true,
    max: PARTY_LIMITS.docTitleChars,
    label: 'title',
  });
  const body = text(input.body, {
    required: false,
    max: PARTY_LIMITS.docBodyChars,
    label: 'body',
  });
  if (input.kind !== 'note' && input.kind !== 'handout') {
    invalid('kind must be "note" or "handout".');
  }
  const visibility = sharedVisibility(input.visibility, party);
  const tag =
    input.tag === undefined
      ? undefined
      : typeof input.tag === 'string' &&
          DOC_TAGS.includes(input.tag as PartyDocTag)
        ? (input.tag as PartyDocTag)
        : invalid('tag is not supported.');

  const now = new Date(options.nowMs ?? Date.now()).toISOString();
  const doc: StoredNoteDoc = {
    id: newSharedId(),
    title: title.trim(),
    body,
    kind: input.kind,
    visibility,
    ...(tag === undefined ? {} : { tag }),
    createdAt: now,
    updatedAt: now,
    rev: 1,
  };
  await mutateDocFile<StoredNoteDoc>(
    party.id,
    'shared',
    (docs) => ({ docs: [...docs, doc], changed: true }),
    options.nowMs,
  );
  return noteView(doc);
}

export async function updateShared(
  party: PartyRecordV1,
  actorUid: string,
  docId: string,
  input: unknown,
  expectedRev: ExpectedRev,
  options: DocWriteOptions = {},
): Promise<PartyNoteView> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isRecord(input)) invalid('Document must be an object.');

  let updated: StoredNoteDoc | null = null;
  await mutateDocFile<StoredNoteDoc>(
    party.id,
    'shared',
    (docs) => {
      const index = docs.findIndex((doc) => doc.id === docId);
      if (index < 0) {
        throw new PartyDocsError(404, 'not_found', 'Document not found.');
      }
      const current = docs[index];
      if (!revMatches(expectedRev, current.rev)) {
        throw new PartyDocsError(
          409,
          'rev_mismatch',
          'The document changed in another request.',
          { rev: current.rev },
        );
      }
      if (
        input.kind !== undefined &&
        input.kind !== 'note' &&
        input.kind !== 'handout'
      ) {
        invalid('kind must be "note" or "handout".');
      }
      const title =
        input.title === undefined
          ? current.title
          : text(input.title, {
              required: true,
              max: PARTY_LIMITS.docTitleChars,
              label: 'title',
            }).trim();
      const body =
        input.body === undefined
          ? current.body
          : text(input.body, {
              required: false,
              max: PARTY_LIMITS.docBodyChars,
              label: 'body',
            });
      const visibility =
        input.visibility === undefined
          ? current.visibility!
          : sharedVisibility(input.visibility, party);
      const tag =
        input.tag === undefined
          ? current.tag
          : typeof input.tag === 'string' &&
              DOC_TAGS.includes(input.tag as PartyDocTag)
            ? (input.tag as PartyDocTag)
            : invalid('tag is not supported.');
      updated = {
        ...current,
        title,
        body,
        kind: (input.kind as 'note' | 'handout' | undefined) ?? current.kind,
        visibility,
        ...(tag === undefined ? {} : { tag }),
        updatedAt: new Date(options.nowMs ?? Date.now()).toISOString(),
        rev: current.rev + 1,
      };
      const next = [...docs];
      next[index] = updated;
      return { docs: next, changed: true };
    },
    options.nowMs,
  );
  return noteView(updated!);
}

export async function deleteShared(
  party: PartyRecordV1,
  actorUid: string,
  docId: string,
): Promise<void> {
  assertGm(party, actorUid);
  assertWritable(party);
  await mutateDocFile<StoredNoteDoc>(party.id, 'shared', (docs) => {
    if (!docs.some((doc) => doc.id === docId)) {
      throw new PartyDocsError(404, 'not_found', 'Document not found.');
    }
    return { docs: docs.filter((doc) => doc.id !== docId), changed: true };
  });
}

// ── журнал сессий ──────────────────────────────────────────────────────────

/**
 * Дата последней сессии журнала (`YYYY-MM-DD`) или `null`, если сессий нет.
 *
 * Витрине стола нужна одна дата, а не весь журнал с recap-ами: список «мои
 * столы» не должен тянуть документы. Чтение идёт через тот же кэш, что и
 * `listJournal`, поэтому вызов не добавляет дискового ввода на каждый ререндер.
 */
export async function getPartyLastSessionAt(
  partyId: string,
): Promise<string | null> {
  const file = await readDocFile<StoredSessionDoc>(
    partyId,
    'journal',
    fileConfig('journal'),
  );
  let latest: string | null = null;
  for (const doc of file.docs) {
    if (latest === null || doc.date > latest) latest = doc.date;
  }
  return latest;
}

export async function listJournal(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): Promise<PartySessionView[]> {
  assertJournalReadable(party, member);
  const file = await readDocFile<StoredSessionDoc>(
    party.id,
    'journal',
    fileConfig('journal'),
  );
  const includeGmNotes = member.role === 'gm';
  return file.docs.map((doc) => sessionView(doc, includeGmNotes));
}

function sessionFields(
  input: Record<string, unknown>,
  party: PartyRecordV1,
  base: Partial<StoredSessionDoc> = {},
): StoredSessionDoc {
  const title =
    input.title === undefined && base.title !== undefined
      ? base.title
      : text(input.title, {
          required: true,
          max: PARTY_LIMITS.docTitleChars,
          label: 'title',
        }).trim();
  const date =
    input.date === undefined && base.date !== undefined
      ? base.date
      : input.date;
  if (!isValidDateOnly(date)) invalid('date must be YYYY-MM-DD.');
  const recap =
    input.recap === undefined && base.recap !== undefined
      ? base.recap
      : text(input.recap, {
          required: false,
          max: PARTY_LIMITS.docBodyChars,
          label: 'recap',
        });
  const gmNotes =
    input.gmNotes === undefined
      ? base.gmNotes
      : optionalText(input.gmNotes, PARTY_LIMITS.docBodyChars, 'gmNotes');
  const attendance =
    input.attendance === undefined && base.attendance !== undefined
      ? base.attendance
      : normalizeAttendance(input.attendance);
  if (!attendance) invalid('attendance must be an array of member ids.');
  const memberIds = new Set(party.members.map((member) => member.id));
  if (!attendance.every((id) => memberIds.has(id))) {
    invalid('attendance points to a non-member.');
  }
  const xp =
    input.xp === undefined
      ? base.xp
      : typeof input.xp === 'number' &&
          Number.isInteger(input.xp) &&
          input.xp >= 0 &&
          input.xp <= 1_000_000
        ? input.xp
        : invalid('xp must be a non-negative integer.');
  const loot =
    input.loot === undefined
      ? base.loot
      : optionalText(input.loot, PARTY_LIMITS.docBodyChars, 'loot');

  return {
    id: base.id ?? newSessionId(),
    title,
    date,
    recap,
    ...(gmNotes === undefined ? {} : { gmNotes }),
    attendance,
    ...(xp === undefined ? {} : { xp }),
    ...(loot === undefined ? {} : { loot }),
    updatedAt: base.updatedAt ?? new Date().toISOString(),
    rev: base.rev ?? 1,
  };
}

export async function createSession(
  party: PartyRecordV1,
  actorUid: string,
  input: unknown,
  options: DocWriteOptions = {},
): Promise<PartySessionView> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isRecord(input)) invalid('Session must be an object.');
  const doc = sessionFields(input, party);
  doc.updatedAt = new Date(options.nowMs ?? Date.now()).toISOString();
  await mutateDocFile<StoredSessionDoc>(
    party.id,
    'journal',
    (docs) => ({ docs: [...docs, doc], changed: true }),
    options.nowMs,
  );
  return sessionView(doc, true);
}

export async function updateSession(
  party: PartyRecordV1,
  actorUid: string,
  sessionId: string,
  input: unknown,
  expectedRev: ExpectedRev,
  options: DocWriteOptions = {},
): Promise<PartySessionView> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isRecord(input)) invalid('Session must be an object.');

  let updated: StoredSessionDoc | null = null;
  await mutateDocFile<StoredSessionDoc>(
    party.id,
    'journal',
    (docs) => {
      const index = docs.findIndex((doc) => doc.id === sessionId);
      if (index < 0) {
        throw new PartyDocsError(404, 'not_found', 'Session not found.');
      }
      const current = docs[index];
      if (!revMatches(expectedRev, current.rev)) {
        throw new PartyDocsError(
          409,
          'rev_mismatch',
          'The session changed in another request.',
          { rev: current.rev },
        );
      }
      const next = sessionFields(input, party, {
        ...current,
        rev: current.rev + 1,
        updatedAt: new Date(options.nowMs ?? Date.now()).toISOString(),
      });
      updated = next;
      const copy = [...docs];
      copy[index] = next;
      return { docs: copy, changed: true };
    },
    options.nowMs,
  );
  return sessionView(updated!, true);
}

export async function deleteSession(
  party: PartyRecordV1,
  actorUid: string,
  sessionId: string,
): Promise<void> {
  assertGm(party, actorUid);
  assertWritable(party);
  await mutateDocFile<StoredSessionDoc>(party.id, 'journal', (docs) => {
    if (!docs.some((doc) => doc.id === sessionId)) {
      throw new PartyDocsError(404, 'not_found', 'Session not found.');
    }
    return {
      docs: docs.filter((doc) => doc.id !== sessionId),
      changed: true,
    };
  });
}
