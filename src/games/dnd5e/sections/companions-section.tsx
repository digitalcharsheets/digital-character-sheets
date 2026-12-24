'use client';

import * as React from 'react';

import { Plus } from 'lucide-react';

import { AddButton } from '@/components/ui/add-button';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import {
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { SectionHeader } from '../kit';
import type { DnDCompanion } from '../types';
import { CompanionSheet, createEmptyCompanion } from './companion-sheet';

interface CompanionsSectionProps {
  characterId: string;
  companions?: DnDCompanion[];
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
}

const EMPTY_COMPANIONS: DnDCompanion[] = [];

function sameCompanionsList(
  next: readonly DnDCompanion[],
  current: readonly DnDCompanion[],
): boolean {
  if (next === current) return true;
  if (next.length !== current.length) return false;
  return next.every((item, index) => item === current[index]);
}

/**
 * Список компаньонов — общий черновик всего вложенного листа: добавление,
 * удаление и правки полей идут сюда, а в лист уходит один патч `companions`.
 * Вложенные секции в правке отдают патчи этому черновику (`onPersist`),
 * поэтому «Сохранить всё» и «Не сохранять» работают для компаньона целиком,
 * а пустой/нетронутый спутник не попадает в файл.
 */
export function DndCompanionsSection({
  characterId,
  companions,
  isCompactView,
  isPhoneView,
  activeCompactSection,
}: CompanionsSectionProps) {
  const { updateCharacter, editMode, setEditMode, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();
  const [isCompanionsOpen, setIsCompanionsOpen] = React.useState(true);
  const source = companions ?? EMPTY_COMPANIONS;
  const {
    draft: companionsDraft,
    setDraft,
    flush,
  } = useSectionDraft<DnDCompanion[]>({
    source,
    syncKey: characterId,
    save: (value) => {
      // Новый компаньон без имени — нетронутый Add: в лист не уходит. Уже
      // сохранённого спутника с очищенным именем не удаляем: это правка, а
      // не пустое добавление, и её отменит «Не сохранять»/reset.
      const persistedIds = new Set(source.map((item) => item.id));
      const meaningful = value.filter(
        (item) => persistedIds.has(item.id) || item.name.trim() !== '',
      );
      if (sameCompanionsList(meaningful, source)) return;
      updateCharacter(characterId, { companions: meaningful });
    },
  });

  const patchCompanion = React.useCallback(
    (
      companionId: string,
      patch: Record<string, unknown>,
      flushNow: boolean,
    ) => {
      setDraft((prev) =>
        prev.map((item) =>
          item.id === companionId
            ? ({ ...item, ...patch } as DnDCompanion)
            : item,
        ),
      );
      // Дочерний черновик уже выждал свою паузу/blur: не копим вторую,
      // иначе автосохранение вложенной секции растягивалось бы вдвое.
      if (flushNow) flush();
    },
    [flush, setDraft],
  );

  const handleAddCompanion = () => {
    if (readOnly) return;
    // Add в просмотре включает правку и кладёт пустого спутника в черновик:
    // без имени он не сохранится, а при выходе исчезнет.
    if (!editMode) setEditMode(true);
    setDraft((prev) => [...prev, createEmptyCompanion()]);
    // Пустой спутник не ждёт паузы: save отфильтрует его и очистит dirty,
    // а при выходе из правки его уберёт reset.
    flush();
  };

  const handleDeleteCompanion = (companionId: string) => {
    if (readOnly) return;
    const persisted = source.some((item) => item.id === companionId);
    setDraft((prev) => prev.filter((item) => item.id !== companionId));
    // Удаление ещё не сохранённого (пустого Add) спутника — не изменение
    // листа: сразу досылаем, чтобы не поднимать диалог на пустом.
    if (!persisted) flush();
  };

  return (
    <Collapsible
      id="companions-section"
      open={isCompanionsOpen}
      onOpenChange={setIsCompanionsOpen}
      className={cn(
        'space-y-8',
        isPhoneView &&
          activeCompactSection !== 'companions-section' &&
          'hidden',
      )}
    >
      {/*
        На телефоне заголовок и «Add Companion» стоят в потоке и переносятся
        на вторую строку: absolute-кнопка накладывалась на заголовок и резала
        его до «Comp…». С md заголовок снова по центру, кнопка — справа.
      */}
      <div className="relative mb-6 flex flex-wrap items-center justify-between gap-2 md:justify-center">
        <SectionHeader open={isCompanionsOpen} title={t('dnd.companions')} />
        {!readOnly && (
          <div className="md:absolute md:top-1/2 md:right-0 md:-translate-y-1/2">
            <AddButton
              editing={editMode}
              size="sm"
              className="max-md:h-10"
              title={t('dnd.newCompanion')}
              onClick={handleAddCompanion}
            >
              <Plus className="mr-2 h-4 w-4" /> {t('dnd.addCompanion')}
            </AddButton>
          </div>
        )}
      </div>

      <CollapsibleContent className="space-y-8">
        {companionsDraft.map((comp) => (
          <CompanionSheet
            key={comp.id}
            companion={comp}
            isNew={!source.some((item) => item.id === comp.id)}
            onPatch={(patch) => patchCompanion(comp.id, patch, false)}
            onPersist={(patch) => patchCompanion(comp.id, patch, true)}
            onFlush={() => flush()}
            onDelete={() => handleDeleteCompanion(comp.id)}
          />
        ))}

        {companionsDraft.length === 0 && !readOnly && (
          <div className="bg-muted/10 rounded-lg border-2 border-dashed p-12 text-center">
            <p className="text-muted-foreground mb-4">
              {t('dnd.noCompanionsAdded')}
            </p>
            <AddButton
              editing={editMode}
              size="sm"
              className="max-md:h-10"
              title={t('dnd.newCompanion')}
              onClick={handleAddCompanion}
            >
              <Plus className="mr-2 h-4 w-4" /> {t('dnd.addYourFirstCompanion')}
            </AddButton>
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
