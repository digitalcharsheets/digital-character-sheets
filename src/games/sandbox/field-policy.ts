import { isCreationReview } from '@/games/shared/creation-review';

import type { SandboxCharacter } from './types';

/**
 * ─── LANDMARK: CREATION FIELD POLICY ─────────────────────────────────────
 * «Выбрано при создании» — не то же самое, что «нельзя менять вообще».
 * Поле, заполненное при создании, блокируется на листе; пустое можно
 * дозаполнить позже, иначе игрок навсегда останется без происхождения,
 * которое забыл указать.
 *
 * Импортированный лист открывается в режиме проверки: замки снимаются до
 * подтверждения, потому что старые данные пришли без выбора игрока. Флаг
 * живёт во вкладке (`creation-review`), а не в листе, поэтому схема не
 * меняется.
 */
export type CreationField = 'origin' | 'role';

export function isFieldFilled(value: string | undefined): boolean {
  return (value ?? '').trim() !== '';
}

export function isCreationFieldLocked(
  character: Pick<SandboxCharacter, 'id' | 'origin' | 'role'>,
  field: CreationField,
): boolean {
  if (isCreationReview(character.id)) return false;
  return isFieldFilled(character[field]);
}
