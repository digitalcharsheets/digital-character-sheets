/**
 * Фактура сцены (`texture`): единственное место, где перечислены допустимые
 * значения. Вынесено из `parse.ts`, чтобы строгий разбор записи и PATCH не
 * вышли за бюджет строк, а сервис и импорт проверяли поле той же функцией.
 */
import type { SceneTexture } from '../model';
import { invalid } from './fields';

const TEXTURES: ReadonlySet<string> = new Set(['off', 'soft', 'strong']);

/** Чужое или отсутствующее значение — `ScenePayloadError` (400 `invalid_payload`). */
export function normalizeTexture(value: unknown): SceneTexture {
  if (typeof value !== 'string' || !TEXTURES.has(value)) {
    invalid('texture is not supported');
  }
  return value as SceneTexture;
}
