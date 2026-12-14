'use client';

import * as React from 'react';

import { useCharacterContext, useSheetSaveRegistry } from '@/games/plugin-host';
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

/**
 * Лист песочницы — композиция секций, а не один компонент.
 *
 * Режим правки один на весь лист (`editMode` из контекста), черновики секций
 * сами автосохраняются и регистрируются в реестре; `saveAll()` листа просто
 * досылает их в порядке монтирования. Это тот контракт, который копирует
 * новая игра: ядро не знает состава секций.
 *
 * `isPhoneView` решает, что отрисовано (одна секция и рейл), `isCompactView`
 * только складывает лист в одну колонку. Смешивать их нельзя: на планшете
 * компакт спрятал бы пол-листа.
 *
 * Заметки не рендерятся, когда гостевая ссылка их скрывает; остальные
 * секции остаются, но без правки (`readOnly`).
 */
export const SandboxSheet = React.forwardRef<
  SheetHandle,
  GameSheetProps<SandboxCharacter>
>(function SandboxSheet(
  { character, isCompactView, isPhoneView, activeCompactSection },
  ref,
) {
  const { shareAccess } = useCharacterContext();
  const saveRegistry = useSheetSaveRegistry();

  // Статус проверки импорта живёт вне React; счётчик заставляет лист
  // перерисоваться после подтверждения и вернуть замки.
  const [, setReviewNonce] = React.useState(0);

  React.useImperativeHandle(ref, () => ({
    saveAll: () => {
      saveRegistry.saveAll();
    },
  }));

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

      {section(SANDBOX_SECTION_IDS.info, <InfoSection character={character} />)}

      {section(
        SANDBOX_SECTION_IDS.derived,
        <DerivedSection character={character} />,
      )}

      {section(
        SANDBOX_SECTION_IDS.collection,
        <CollectionSection character={character} />,
      )}

      {section(
        SANDBOX_SECTION_IDS.progression,
        <ProgressionSection character={character} />,
      )}

      {section(
        SANDBOX_SECTION_IDS.conditions,
        <ConditionsSection character={character} />,
      )}

      {section(
        SANDBOX_SECTION_IDS.companion,
        <CompanionSection character={character} />,
      )}

      {shareAccess?.notes !== false &&
        section(
          SANDBOX_SECTION_IDS.notes,
          <NarrativeSection character={character} />,
        )}
    </div>
  );
});

SandboxSheet.displayName = 'SandboxSheet';
