'use client';

import * as React from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  useCharacterContext,
  useSectionDraft,
  useSheetSaveRegistry,
  useTranslation,
} from '@/games/plugin-host';
import type { SheetHandle } from '@/games/types';

import styles from './sheet.module.css';
import type { ExampleCharacter } from './types';

/**
 * Кастомный React-лист эталонного плагина 2.0: ядро не знает, что здесь
 * внутри, ему важны только пропсы и `SheetHandle.saveAll()`. Правка
 * включается общим `editMode` из контекста, заметки — черновик секции с
 * автосохранением, `saveAll()` досылает его через реестр листа.
 */
export const ExampleSheet = React.forwardRef<
  SheetHandle,
  {
    character: ExampleCharacter;
    isCompactView: boolean;
    isPhoneView: boolean;
    activeCompactSection: string;
  }
>(({ character }, ref) => {
  const { updateCharacter, editMode } = useCharacterContext();
  const registry = useSheetSaveRegistry();
  const { t } = useTranslation();

  const { draft: notes, setDraft: setNotes } = useSectionDraft({
    source: character.notes,
    syncKey: character.id,
    save: (value) => {
      updateCharacter(character.id, { notes: value });
    },
  });

  React.useImperativeHandle(ref, () => ({
    saveAll: () => registry.saveAll(),
  }));

  return (
    <Card data-testid="example-sheet" className={styles.sheet}>
      <CardHeader>
        <CardTitle>{t('example.sheetTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-muted-foreground text-sm">
            {t('example.rank')}
          </span>
          <Input
            value={character.rank}
            readOnly={!editMode}
            onChange={(event) =>
              updateCharacter(character.id, { rank: event.target.value })
            }
          />
        </div>
        <Textarea
          value={notes}
          readOnly={!editMode}
          onChange={(event) => setNotes(event.target.value)}
          aria-label={t('example.notes')}
        />
      </CardContent>
    </Card>
  );
});

ExampleSheet.displayName = 'ExampleSheet';
