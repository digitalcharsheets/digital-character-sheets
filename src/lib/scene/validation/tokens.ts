import { isSceneTokenId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../limits';
import type {
  SceneInitiative,
  SceneInitiativeEntry,
  SceneToken,
} from '../model';
import { invalid, isRecord } from './fields';

/**
 * ─── LANDMARK: SCENE TOKEN VALIDATION ─────────────────────────────────────
 * Проверки, относящиеся только к токенам: ручные виталии, инициатива и
 * правило «один связанный PC-токен на лист персонажа». Вынесены из
 * `validation/index.ts`, чтобы основной валидатор не рос за бюджет 800 строк.
 */

/**
 * Ручные виталии «несвязанного» токена: целые, максимум ≥ 1, текущее не
 * больше максимума. Проверяются как данные сцены, а не как лист: сервер не
 * знает, как редакция считает здоровье.
 */
export function normalizeManualVitals(
  value: unknown,
): SceneToken['manualVitals'] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) invalid('token.manualVitals must be an object');
  const { current, max } = value;
  if (
    typeof current !== 'number' ||
    !Number.isInteger(current) ||
    current < 0 ||
    current > SCENE_LIMITS.manualVitalsMax
  ) {
    invalid(
      `manualVitals.current must be an integer 0…${SCENE_LIMITS.manualVitalsMax}`,
    );
  }
  if (
    typeof max !== 'number' ||
    !Number.isInteger(max) ||
    max < 1 ||
    max > SCENE_LIMITS.manualVitalsMax
  ) {
    invalid(
      `manualVitals.max must be an integer 1…${SCENE_LIMITS.manualVitalsMax}`,
    );
  }
  if (current > max) invalid('manualVitals.current cannot exceed max');
  return { current, max };
}

/**
 * Инициатива сцены. При чтении с диска `tokenIds` — полный набор токенов,
 * поэтому строка без токена делает сцену невалидной; в патче `tokenIds:null`
 * проверяет только форму, а состав сверяет финальный разбор сцены.
 */
export function normalizeInitiative(
  value: unknown,
  tokenIds: ReadonlySet<string> | null,
): SceneInitiative {
  if (!isRecord(value)) invalid('scene.initiative must be an object');
  if (typeof value.enabled !== 'boolean') {
    invalid('initiative.enabled must be a boolean');
  }
  if (
    typeof value.round !== 'number' ||
    !Number.isInteger(value.round) ||
    value.round < 1 ||
    value.round > 999
  ) {
    invalid('initiative.round must be an integer 1…999');
  }
  if (!Array.isArray(value.entries)) {
    invalid('initiative.entries must be an array');
  }
  if (value.entries.length > SCENE_LIMITS.tokensPerScene) {
    invalid('initiative.entries is too long');
  }
  const seen = new Set<string>();
  const entries: SceneInitiativeEntry[] = value.entries.map((raw) => {
    if (!isRecord(raw)) invalid('initiative entry must be an object');
    if (!isSceneTokenId(raw.tokenId)) invalid('initiative tokenId is invalid');
    if (tokenIds !== null && !tokenIds.has(raw.tokenId)) {
      invalid('initiative entry references an unknown token');
    }
    if (seen.has(raw.tokenId)) invalid('duplicate initiative token');
    seen.add(raw.tokenId);
    if (
      typeof raw.value !== 'number' ||
      !Number.isInteger(raw.value) ||
      raw.value < -999 ||
      raw.value > 999
    ) {
      invalid('initiative.value must be an integer -999…999');
    }
    return { tokenId: raw.tokenId, value: raw.value };
  });
  const turnTokenId =
    value.turnTokenId === null || value.turnTokenId === undefined
      ? null
      : value.turnTokenId;
  if (turnTokenId !== null) {
    if (!isSceneTokenId(turnTokenId))
      invalid('initiative.turnTokenId is invalid');
    if (!seen.has(turnTokenId)) {
      invalid('initiative.turnTokenId must be in entries');
    }
  }
  return {
    enabled: value.enabled,
    round: value.round,
    turnTokenId,
    entries,
  };
}

/**
 * Один лист персонажа — один связанный PC-токен на сцену. Иначе два
 * токена-игрока спорили бы за HP и состояние одного листа, а ГМ-ран
 * «Добавить игрока» уже считает связь с листом уникальной. Несвязанные PC
 * (без `characterId`, с ручными виталиями) и любые NPC/враги разрешены.
 */
export function assertUniqueLinkedPcTokens(
  tokens: readonly SceneToken[],
): void {
  const linked = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== 'pc' || token.characterId === undefined) continue;
    if (linked.has(token.characterId)) {
      invalid('token.characterId is already linked to another pc token');
    }
    linked.add(token.characterId);
  }
}
