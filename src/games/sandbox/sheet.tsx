'use client';

import * as React from 'react';

import { useCharacterContext } from '@/games/plugin-host';
import type { GameSheetProps, SheetHandle } from '@/games/types';
import { cn } from '@/lib/utils';

import { CreationReviewBanner } from './creation-review-banner';
import { CollectionSection } from './sections/collection-section';
import { CompanionSection } from './sections/companion-section';
import { ConditionsSection } from './sections/conditions-section';
import { DerivedSection } from './sections/derived-section';
import { SANDBOX_SECTION_IDS } from './sections/ids';
import { InfoSection } from './sections/info-section';
import { NarrativeSection } from './sections/narrative-section';
import { ProgressionSection } from './sections/progression-section';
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
 *
 * Заметки не рендерятся, когда гостевая ссылка их скрывает; остальные
 * секции остаются, но без кнопок правки (`showEditButtons`).
 */
export const SandboxSheet = React.forwardRef<
  SheetHandle,
  GameSheetProps<SandboxCharacter>
>(function SandboxSheet(
  { character, isCompactView, isPhoneView, activeCompactSection },
  ref,
) {
  const { showEditButtons, setHasUnsavedChanges, shareAccess } =
    useCharacterContext();

  const infoRef = React.useRef<SectionHandle>(null);
  const derivedRef = React.useRef<SectionHandle>(null);
  const collectionRef = React.useRef<SectionHandle>(null);
  const progressionRef = React.useRef<SectionHandle>(null);
  const conditionsRef = React.useRef<SectionHandle>(null);
  const companionRef = React.useRef<SectionHandle>(null);
  const narrativeRef = React.useRef<SectionHandle>(null);

  const [editing, setEditing] = React.useState<Record<string, boolean>>({});
  // Статус проверки импорта живёт вне React; счётчик заставляет лист
  // перерисоваться после подтверждения и вернуть замки.
  const [, setReviewNonce] = React.useState(0);

  const anyEditing = Object.values(editing).some((value) => value);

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
      progressionRef.current?.saveAll();
      conditionsRef.current?.saveAll();
      companionRef.current?.saveAll();
      narrativeRef.current?.saveAll();
    },
  }));

  const markEditing = (key: string) => (value: boolean) =>
    setEditing((current) => ({ ...current, [key]: value }));

  const sectionHidden = (id: string) =>
    isPhoneView && activeCompactSection !== id;

  const section = (id: string, content: React.ReactNode) => (
    <section
      id={id}
      className={styles.section}
      hidden={sectionHidden(id)}
      key={id}
    >
      {content}
    </section>
  );

  return (
    <div
      className={cn(styles.sheet, isCompactView && styles.compact)}
      data-testid="sandbox-sheet"
    >
      <CreationReviewBanner
        character={character}
        onFinished={() => setReviewNonce((value) => value + 1)}
      />

      {section(
        SANDBOX_SECTION_IDS.info,
        <InfoSection
          ref={infoRef}
          character={character}
          showEditButtons={showEditButtons}
          onEditingChange={markEditing('info')}
        />,
      )}

      {section(
        SANDBOX_SECTION_IDS.derived,
        <DerivedSection
          ref={derivedRef}
          character={character}
          showEditButtons={showEditButtons}
          onEditingChange={markEditing('derived')}
        />,
      )}

      {section(
        SANDBOX_SECTION_IDS.collection,
        <CollectionSection
          ref={collectionRef}
          character={character}
          showEditButtons={showEditButtons}
          onEditingChange={markEditing('collection')}
        />,
      )}

      {section(
        SANDBOX_SECTION_IDS.progression,
        <ProgressionSection
          ref={progressionRef}
          character={character}
          showEditButtons={showEditButtons}
          onEditingChange={markEditing('progression')}
        />,
      )}

      {section(
        SANDBOX_SECTION_IDS.conditions,
        <ConditionsSection
          ref={conditionsRef}
          character={character}
          showEditButtons={showEditButtons}
          onEditingChange={markEditing('conditions')}
        />,
      )}

      {section(
        SANDBOX_SECTION_IDS.companion,
        <CompanionSection
          ref={companionRef}
          character={character}
          showEditButtons={showEditButtons}
          onEditingChange={markEditing('companion')}
        />,
      )}

      {shareAccess?.notes !== false &&
        section(
          SANDBOX_SECTION_IDS.notes,
          <NarrativeSection
            ref={narrativeRef}
            character={character}
            showEditButtons={showEditButtons}
            onEditingChange={markEditing('narrative')}
          />,
        )}
    </div>
  );
});

SandboxSheet.displayName = 'SandboxSheet';
