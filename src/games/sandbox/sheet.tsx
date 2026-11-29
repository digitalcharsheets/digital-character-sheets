'use client';

import * as React from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';
import type { GameSheetProps, SheetHandle } from '@/games/types';
import { cn } from '@/lib/utils';

import { CollectionSection } from './sections/collection-section';
import { CompanionSection } from './sections/companion-section';
import { DerivedSection } from './sections/derived-section';
import { SANDBOX_SECTION_IDS } from './sections/ids';
import { InfoSection } from './sections/info-section';
import styles from './sheet.module.css';
import type { SandboxCharacter } from './types';
import type { SectionHandle } from './ui-helpers';

/**
 * Лист песочницы — композиция секций, а не один компонент.
 *
 * Каждая секция владеет своим черновиком и умеет `saveAll`; лист только
 * собирает их через refs и сообщает хосту, что есть несохранённые правки.
 * Это тот контракт, который копирует новая игра: ядро не знает состава
 * секций, но кнопка «Сохранить» в шапке сохраняет всё открытое.
 *
 * `isPhoneView` решает, что отрисовано (одна секция и рейл), `isCompactView`
 * только складывает лист в одну колонку. Смешивать их нельзя: на планшете
 * компакт спрятал бы пол-листа.
 */
export const SandboxSheet = React.forwardRef<
  SheetHandle,
  GameSheetProps<SandboxCharacter>
>(function SandboxSheet(
  { character, isCompactView, isPhoneView, activeCompactSection },
  ref,
) {
  const {
    updateCharacter,
    showEditButtons,
    setHasUnsavedChanges,
    shareAccess,
  } = useCharacterContext();
  const { t } = useTranslation();

  const infoRef = React.useRef<SectionHandle>(null);
  const derivedRef = React.useRef<SectionHandle>(null);
  const collectionRef = React.useRef<SectionHandle>(null);
  const companionRef = React.useRef<SectionHandle>(null);

  const [notes, setNotes] = React.useState(character.notes);
  const [editing, setEditing] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => {
    setNotes(character.notes);
  }, [character.notes]);

  const notesDirty = notes !== character.notes;
  const anyEditing =
    notesDirty || Object.values(editing).some((value) => value);

  React.useEffect(() => {
    setHasUnsavedChanges(anyEditing);
  }, [anyEditing, setHasUnsavedChanges]);

  React.useEffect(
    () => () => {
      setHasUnsavedChanges(false);
    },
    [setHasUnsavedChanges],
  );

  React.useImperativeHandle(ref, () => ({
    saveAll: () => {
      infoRef.current?.saveAll();
      derivedRef.current?.saveAll();
      collectionRef.current?.saveAll();
      companionRef.current?.saveAll();
      if (notes !== character.notes) {
        updateCharacter(character.id, { notes });
      }
    },
  }));

  const sectionHidden = (id: string) =>
    isPhoneView && activeCompactSection !== id;

  return (
    <div
      className={cn(styles.sheet, isCompactView && styles.compact)}
      data-testid="sandbox-sheet"
    >
      <section
        id={SANDBOX_SECTION_IDS.info}
        className={styles.section}
        hidden={sectionHidden(SANDBOX_SECTION_IDS.info)}
      >
        <InfoSection
          ref={infoRef}
          character={character}
          showEditButtons={showEditButtons}
          onEditingChange={(value) =>
            setEditing((current) => ({ ...current, info: value }))
          }
        />
      </section>

      <section
        id={SANDBOX_SECTION_IDS.derived}
        className={styles.section}
        hidden={sectionHidden(SANDBOX_SECTION_IDS.derived)}
      >
        <DerivedSection
          ref={derivedRef}
          character={character}
          showEditButtons={showEditButtons}
          onEditingChange={(value) =>
            setEditing((current) => ({ ...current, derived: value }))
          }
        />
      </section>

      <section
        id={SANDBOX_SECTION_IDS.collection}
        className={styles.section}
        hidden={sectionHidden(SANDBOX_SECTION_IDS.collection)}
      >
        <CollectionSection
          ref={collectionRef}
          character={character}
          showEditButtons={showEditButtons}
          onEditingChange={(value) =>
            setEditing((current) => ({ ...current, collection: value }))
          }
        />
      </section>

      <section
        id={SANDBOX_SECTION_IDS.companion}
        className={styles.section}
        hidden={sectionHidden(SANDBOX_SECTION_IDS.companion)}
      >
        <CompanionSection
          ref={companionRef}
          character={character}
          showEditButtons={showEditButtons}
          onEditingChange={(value) =>
            setEditing((current) => ({ ...current, companion: value }))
          }
        />
      </section>

      {shareAccess?.notes !== false && (
        <section
          id={SANDBOX_SECTION_IDS.notes}
          className={styles.section}
          hidden={sectionHidden(SANDBOX_SECTION_IDS.notes)}
        >
          <Card>
            <CardHeader>
              <CardTitle className="font-headline text-base">
                {t('sandbox.notes')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Textarea
                value={notes}
                readOnly={!showEditButtons}
                onChange={(event) => setNotes(event.target.value)}
                aria-label={t('sandbox.notes')}
              />
            </CardContent>
          </Card>
        </section>
      )}
    </div>
  );
});

SandboxSheet.displayName = 'SandboxSheet';
