'use client';

import { useTableResource } from '@/components/tables/data/use-table-resource';

/**
 * Свои листы выбранной редакции для диалогов привязки: один запрос
 * `/api/characters?view=summary` и один фильтр по `systemId`. Вынесено,
 * чтобы PC-диалог и NPC-диалог не держали две копии загрузки/фильтрации.
 */
export interface CharacterSummary {
  id: string;
  name: string;
  systemId: string;
  updatedAt: string;
}

export function useOwnSheets(
  systemId: string,
  open: boolean,
  excludeCharacterIds: readonly string[] = [],
) {
  const characters = useTableResource<CharacterSummary[]>(
    '/api/characters?view=summary',
    open,
  );
  const excluded = new Set(excludeCharacterIds);
  const sameEdition = (characters.data ?? []).filter(
    (character) =>
      character.systemId === systemId && !excluded.has(character.id),
  );
  return { characters, sameEdition };
}
