'use client';

import { ReactNode, useMemo } from 'react';

import { SheetSaveRegistryProvider } from '@/components/sheets/sheet-save-registry';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import type { SharePermissions } from '@/lib/share-permissions';
import type { Character } from '@/lib/types';

import {
  CharacterContext,
  type CharacterContextType,
  type RefreshResult,
} from './character-context';

/**
 * ─── LANDMARK: SHARED CHARACTER PROVIDER ────────────────────────────────────
 * Гостевая страница не имеет сессии и не должна грузить список чужих листов.
 * Этот провайдер подменяет `CharacterProvider` одним листом из props: лист
 * рендерится теми же секциями, но все мутации — no-op.
 *
 * Реальная защита от записи — серверная (у гостя нет cookie и PUT), а no-op
 * контекст и `readOnly` лишь не дают UI выглядеть редактируемым.
 */
export function SharedCharacterProvider({
  character,
  permissions,
  children,
}: {
  character: Character;
  permissions: SharePermissions;
  children: ReactNode;
}) {
  const { isSmallScreen, isTabletScreen } = useViewportFlags();

  const value = useMemo<CharacterContextType>(
    () => ({
      characters: [character],
      getCharacter: (id) => (id === character.id ? character : undefined),
      registerCompanionEngine: () => undefined,
      addCharacter: async () => undefined,
      updateCharacter: () => undefined,
      deleteCharacter: () => undefined,
      archiveCharacter: () => undefined,
      reorderCharacters: async () => false,
      pendingDraft: null,
      createPendingDraft: async () => undefined,
      discardPendingDraft: () => undefined,
      isLoaded: true,
      loadError: false,
      retryCharacters: async () => undefined,
      toast: () => undefined,
      // На телефоне гость получает тот же компактный рейл, что и владелец,
      // но в режиме `shared`: только разрешённые разделы, без редакторов.
      isCompactView: isSmallScreen,
      isPhoneView: isSmallScreen,
      isSmallScreen,
      isTabletScreen,
      toggleCompactView: () => undefined,
      hasUnsavedChanges: false,
      refreshCharacters: async (): Promise<RefreshResult> => 'skipped',
      // Гостевой лист не перечитывается: сессии нет, ссылка отдаёт одну версию.
      refreshCharacter: async (): Promise<RefreshResult> => 'skipped',
      // Заметки внутри элементов листа — отдельное право: владелец может
      // открыть диалог «Заметки», но закрыть подписи к предметам и ресурсам.
      hideNotes: !permissions.sheetNotes,
      setHideNotes: () => undefined,
      editMode: false,
      setEditMode: () => undefined,
      readOnly: true,
      shareAccess: permissions,
      flushSaves: async () => undefined,
      hasPendingSaves: () => false,
      retryPendingSaves: () => undefined,
      restoredPatchCount: 0,
      applyRestoredPatches: () => undefined,
      discardRestoredPatches: () => undefined,
    }),
    [character, isSmallScreen, isTabletScreen, permissions],
  );

  return (
    <CharacterContext.Provider value={value}>
      <SheetSaveRegistryProvider>{children}</SheetSaveRegistryProvider>
    </CharacterContext.Provider>
  );
}
