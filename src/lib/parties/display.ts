import crypto from 'node:crypto';

import { withSheetLock } from '@/lib/data-lock';
import { getSessionSecret } from '@/lib/session';
import { readStoredUser } from '@/lib/user-schema';

import { requireGm } from './access';
import { hashesEqual } from './invite-crypto';
import type { PartyDisplayRecord, PartyRecordV1 } from './record';
import { listPartyRecords, readPartyRecord, updateParty } from './store';

/**
 * ─── LANDMARK: DISPLAY TOKEN ──────────────────────────────────────────────
 * Ссылка на экран игроков — bearer-токен без логина. Токен **не хранится**:
 * он детерминированно выводится HMAC-ом из секрета инстанса, id стола и
 * момента выпуска (`createdAt`). На диске лежит только SHA-256 токена —
 * для быстрой проверки и поиска стола по ссылке.
 *
 * Так мастер может показать ссылку повторно после перезагрузки панели, не
 * отказываясь от хэша на диске. Ротация — новый `createdAt` (и новый токен),
 * отзыв — удаление записи. Смена секрета инстанса (`DCS_INVITE_KEY` или
 * session secret) меняет производную: старые ссылки продолжают работать по
 * сохранённому хэшу, но панель честно покажет «перевыпустите», потому что
 * восстановить прежний токен уже нельзя. Это документируется в security.md:
 * защищённость ссылки равна защищённости секрета, а не только `party.json`.
 *
 * Одна ссылка на стол (D2): перевыпуск заменяет запись, и прежний адрес
 * перестаёт работать сразу.
 *
 * Поиск по хэшу идёт перебором записей столов (`party.json` читается через
 * кэш по подписи файла). Отдельный индекс хэшей сэкономил бы чтения, но
 * добавил бы второй источник истины, который расходится при отзыве; при
 * десятках столов перебор дешевле.
 *
 * Срок: `null` — до отзыва; ограничение 1…365 дней — на случай гостевого
 * экрана. Отзыв, архив стола, блокировка владельца и удаление партии
 * инвалидируют экран (fail closed).
 */

/** Длина токена: HMAC-SHA256 (32 байта) в base64url без padding. */
export const DISPLAY_TOKEN_LENGTH = 43;
export const DISPLAY_MAX_EXPIRY_DAYS = 365;

const DISPLAY_TOKEN_RE = new RegExp(`^[A-Za-z0-9_-]{${DISPLAY_TOKEN_LENGTH}}$`);
const DAY_MS = 24 * 60 * 60 * 1000;

/** Длительность ссылки из тела запроса. `null` — до отзыва. */
export type DisplayExpiryDays = number | null;

export type PartyDisplayReason =
  'invalid_payload' | 'gm_required' | 'party_archived' | 'not_found';

export class PartyDisplayError extends Error {
  readonly status: 400 | 403 | 404;
  readonly reason: PartyDisplayReason;

  constructor(
    status: 400 | 403 | 404,
    reason: PartyDisplayReason,
    message: string,
  ) {
    super(message);
    this.name = 'PartyDisplayError';
    this.status = status;
    this.reason = reason;
  }
}

/**
 * Состояние ссылки для панели мастера. Токен присутствует, только если
 * текущий секрет инстанса позволяет восстановить ровно ту ссылку, чей хэш
 * лежит на диске (`displayable`).
 */
export interface DisplayStatus {
  active: boolean;
  createdAt?: string;
  expiresAt?: string | null;
  displayable?: boolean;
  token?: string;
  path?: string;
}

/** Форма токена проверяется до любых обращений к диску. */
export function isDisplayToken(value: unknown): value is string {
  return typeof value === 'string' && DISPLAY_TOKEN_RE.test(value);
}

/** SHA-256 токена — единственное, что попадает в `party.json`. */
function hashDisplayToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Ключ HMAC дисплейных ссылок: явный `DCS_INVITE_KEY` (как у приглашений)
 * или доменная производная session secret. При смене ключа старые ссылки
 * продолжают пускать по хэшу, но восстановить их для показа нельзя.
 */
async function getDisplayKey(): Promise<Buffer> {
  const configured = process.env.DCS_INVITE_KEY?.trim();
  const base = configured
    ? Buffer.from(configured, 'base64')
    : await getSessionSecret();
  return crypto.createHmac('sha256', base).update('display:key').digest();
}

/** Токен ссылки: детерминированная HMAC-производная от стола и времени выпуска. */
export async function deriveDisplayToken(
  partyId: string,
  createdAt: string,
): Promise<string> {
  const key = await getDisplayKey();
  return crypto
    .createHmac('sha256', key)
    .update(`display:token:${partyId}:${createdAt}`)
    .digest('base64url');
}

/** Срок ссылки: `null` или целое число дней 1…365. */
export function isDisplayExpiryDays(
  value: unknown,
): value is DisplayExpiryDays {
  return (
    value === null ||
    (typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 1 &&
      value <= DISPLAY_MAX_EXPIRY_DAYS)
  );
}

function assertGm(party: PartyRecordV1, actorUid: string): void {
  if (!requireGm(party, actorUid)) {
    throw new PartyDisplayError(403, 'gm_required', 'Only the GM can do this.');
  }
}

function assertWritable(party: PartyRecordV1): void {
  if (party.archivedAt) {
    throw new PartyDisplayError(
      403,
      'party_archived',
      'An archived party is read-only.',
    );
  }
}

/** Прочитанная разбором ссылка: партия и момент истечения. */
export interface ResolvedDisplay {
  party: PartyRecordV1;
  expiresAt: string | null;
}

function isExpired(display: PartyDisplayRecord, nowMs: number): boolean {
  return display.expiresAt !== null && Date.parse(display.expiresAt) <= nowMs;
}

/**
 * Публичный разбор bearer-токена: `null` — ссылка неизвестна, отозвана,
 * истекла, стол архивный или владелец заблокирован. Все причины дают один
 * ответ, чтобы экран не подтверждал существование чужого стола.
 */
export async function resolvePartyDisplay(
  token: string,
  options: { nowMs?: number } = {},
): Promise<ResolvedDisplay | null> {
  if (!isDisplayToken(token)) return null;
  const hash = hashDisplayToken(token);
  const nowMs = options.nowMs ?? Date.now();

  const parties = await listPartyRecords();
  const party = parties.find((candidate) => candidate.display?.hash === hash);
  if (!party || !party.display) return null;
  if (party.archivedAt) return null;
  if (isExpired(party.display, nowMs)) return null;

  const owner = await readStoredUser(party.ownerUid);
  if (!owner || owner.isBlocked) return null;

  return { party, expiresAt: party.display.expiresAt };
}

/** Состояние ссылки для панели мастера. Архивный стол читается. */
export async function getPartyDisplayStatus(
  party: PartyRecordV1,
  actorUid: string,
): Promise<DisplayStatus> {
  assertGm(party, actorUid);
  if (!party.display) return { active: false };
  const token = await deriveDisplayToken(party.id, party.display.createdAt);
  const displayable = hashesEqual(hashDisplayToken(token), party.display.hash);
  return {
    active: true,
    createdAt: party.display.createdAt,
    expiresAt: party.display.expiresAt,
    displayable,
    ...(displayable ? { token, path: `/display/${token}` } : {}),
  };
}

export interface IssuedDisplay extends DisplayStatus {
  token: string;
  /** Путь на этом инстансе: клиент добавляет origin. */
  path: string;
}

/**
 * Выпустить новую ссылку или перевыпустить существующую: прежний токен
 * перестаёт работать в тот же момент.
 */
export async function issuePartyDisplay(
  party: PartyRecordV1,
  actorUid: string,
  input: unknown,
  options: { nowMs?: number } = {},
): Promise<IssuedDisplay> {
  assertGm(party, actorUid);
  assertWritable(party);

  let days: DisplayExpiryDays = null;
  if (input !== undefined && input !== null) {
    if (typeof input !== 'object' || Array.isArray(input)) {
      throw new PartyDisplayError(
        400,
        'invalid_payload',
        'Display options must be an object.',
      );
    }
    const raw = (input as Record<string, unknown>).days;
    if (raw !== undefined) {
      if (!isDisplayExpiryDays(raw)) {
        throw new PartyDisplayError(
          400,
          'invalid_payload',
          'days must be null or an integer from 1 to 365.',
        );
      }
      days = raw;
    }
  }

  const nowMs = options.nowMs ?? Date.now();

  const issued = await withSheetLock(`party:${party.id}`, async () => {
    const current = await readPartyRecord(party.id);
    if (!current) {
      throw new PartyDisplayError(404, 'not_found', 'Party not found.');
    }
    assertGm(current, actorUid);
    assertWritable(current);

    // Ротация обязана дать новый токен: HMAC зависит от времени выпуска,
    // поэтому при совпадении миллисекунды сдвигаем метку вперёд.
    let issuedAtMs = nowMs;
    let createdAt = new Date(issuedAtMs).toISOString();
    while (current.display?.createdAt === createdAt) {
      issuedAtMs += 1000;
      createdAt = new Date(issuedAtMs).toISOString();
    }
    const token = await deriveDisplayToken(party.id, createdAt);
    const hash = hashDisplayToken(token);
    const expiresAt =
      days === null ? null : new Date(nowMs + days * DAY_MS).toISOString();

    const updated = await updateParty(
      party.id,
      (fresh) => ({
        ...fresh,
        display: { hash, createdAt, expiresAt },
      }),
      { locked: true, keepRevision: true, nowMs },
    );
    if (!updated) {
      throw new PartyDisplayError(404, 'not_found', 'Party not found.');
    }
    return { token, createdAt, expiresAt };
  });

  return {
    active: true,
    displayable: true,
    createdAt: issued.createdAt,
    expiresAt: issued.expiresAt,
    token: issued.token,
    path: `/display/${issued.token}`,
  };
}

/** Отозвать ссылку. Повторный отзыв безвреден: экран уже закрыт. */
export async function revokePartyDisplay(
  party: PartyRecordV1,
  actorUid: string,
  options: { nowMs?: number } = {},
): Promise<void> {
  assertGm(party, actorUid);
  assertWritable(party);

  // Отсутствие ссылки проверяем под локом, а не по снимку: параллельный
  // перевыпуск не должен остаться действующим после «отозвать».
  await withSheetLock(`party:${party.id}`, async () => {
    const current = await readPartyRecord(party.id);
    if (!current) {
      throw new PartyDisplayError(404, 'not_found', 'Party not found.');
    }
    assertGm(current, actorUid);
    assertWritable(current);
    if (!current.display) return;
    await updateParty(
      party.id,
      (fresh) => {
        const next = { ...fresh };
        delete next.display;
        return next;
      },
      { locked: true, keepRevision: true, nowMs: options.nowMs },
    );
  });
}
