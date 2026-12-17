import { SCENE_LIMITS } from '../limits';
import type { SceneToken } from '../model';
import { invalid, isRecord } from './fields';

/**
 * ─── LANDMARK: SCENE TOKEN VALIDATION ─────────────────────────────────────
 * Проверки, относящиеся только к токенам: ручные виталии и правило «один
 * связанный PC-токен на лист персонажа». Вынесены из `validation/index.ts`,
 * чтобы основной валидатор не рос за бюджет 800 строк.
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
