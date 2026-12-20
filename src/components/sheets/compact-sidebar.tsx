// src/components/sheets/compact-sidebar.tsx
'use client';

import { useState } from 'react';

import {
  BookText,
  Check,
  Eye,
  EyeOff,
  Pencil,
  Scale,
  Scroll,
} from 'lucide-react';

import {
  SheetUnsavedDialog,
  useEditModeControl,
} from '@/components/sheets/sheet-edit-mode';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { resolveCharacterSystemId } from '@/games/character-system-meta';
import { useGameUiSlots } from '@/hooks/use-game-ui-slots';
import { type Character } from '@/lib/types';
import { cn } from '@/lib/utils';

import { LanguageToggle } from '../layout/language-toggle';
import { Separator } from '../ui/separator';

interface CompactSidebarProps {
  character: Character;
  activeSection: string;
  onSectionChange: (id: string) => void;
  /** `shared` — гостевой лист: только разрешённые разделы, без правки. */
  mode?: 'owner' | 'shared';
  /** Гость: диалог заметок разрешён ссылкой. */
  sharedNotes?: boolean;
  /** Гость: журнал заданий разрешён ссылкой. */
  sharedJournal?: boolean;
  onNotesClick?: () => void;
  onJournalClick?: () => void;
}

/**
 * ─── LANDMARK: COMPACT SIDEBAR ─────────────────────────────────────────────
 * Мобильный сайдбар листа. Список секций — это слот плагина `CompactNav`
 * (этап 3): у D&D и DH разные наборы и разные i18n-ключи. Общие пункты
 * «Заметки / Журнал / Домашние правила» рисует ядро; тело диалога правил
 * приходит из слота `HouseRulesDialog`, поэтому игровых проверок здесь нет.
 */
export function CompactSidebar({
  character,
  activeSection,
  onSectionChange,
  mode = 'owner',
  sharedNotes = false,
  sharedJournal = false,
  onNotesClick,
  onJournalClick,
}: CompactSidebarProps) {
  const { t, tUnsafe } = useTranslation();
  const { hideNotes, setHideNotes } = useCharacterContext();
  const {
    editMode,
    toggleEditMode,
    pendingExit,
    confirmSave,
    confirmDiscard,
    stay,
  } = useEditModeControl();
  const [isHouseRulesDialogOpen, setIsHouseRulesDialogOpen] = useState(false);

  const uiSlots = useGameUiSlots(resolveCharacterSystemId(character));
  const navItems = uiSlots?.CompactNav?.(character) ?? [];
  const HouseRulesDialogSlot = uiSlots?.HouseRulesDialog;

  const showNotes = mode === 'shared' ? sharedNotes : true;
  const showJournal = mode === 'shared' ? sharedJournal : true;
  // Плагин может сам объявить пункт «Заметки» в своём `CompactNav` (так делает
  // песочница): тогда ядро не добавляет второй с тем же id, иначе в рейле
  // оказываются две кнопки с одинаковым доступным именем и одной целью.
  const pluginNavIds = new Set(navItems.map((item) => item.id));
  const extraSidebarItems = [
    ...(showNotes && !pluginNavIds.has('notes-section')
      ? [
          {
            labelKey: 'common.notes',
            id: 'notes-section',
            icon: <BookText className="h-5 w-5" />,
          },
        ]
      : []),
    ...(showJournal && !pluginNavIds.has('journal-section')
      ? [
          {
            labelKey: 'common.questJournal',
            id: 'journal-section',
            icon: <Scroll className="h-5 w-5" />,
          },
        ]
      : []),
    ...(mode === 'owner' && HouseRulesDialogSlot
      ? [
          {
            labelKey: 'common.houseRules',
            id: 'house-rules',
            icon: <Scale className="h-5 w-5" />,
          },
        ]
      : []),
  ];

  return (
    <TooltipProvider>
      <nav
        className={cn(
          'bg-card z-20 flex flex-col items-center gap-2 overflow-y-auto border-r p-2',
          // На низком экране (360x640) рейл не помещается целиком: без
          // прокрутки нижние кнопки уходили за границу окна.
          'min-h-0 w-16',
        )}
      >
        {navItems.map((item) => (
          <Tooltip key={item.id} delayDuration={0}>
            <TooltipTrigger asChild>
              <Button
                variant={activeSection === item.id ? 'secondary' : 'ghost'}
                onClick={() => onSectionChange(item.id)}
                aria-label={tUnsafe(item.labelKey)}
                aria-current={activeSection === item.id ? 'true' : undefined}
                data-section-id={item.id}
                className="w-full"
                size="icon"
              >
                {item.icon}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              <p>{tUnsafe(item.labelKey)}</p>
            </TooltipContent>
          </Tooltip>
        ))}

        <Separator className="my-2" />

        {extraSidebarItems.map((item) => (
          <Tooltip key={item.id} delayDuration={0}>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                onClick={() => {
                  if (item.id === 'notes-section' && onNotesClick) {
                    onNotesClick();
                    return;
                  }
                  if (item.id === 'journal-section' && onJournalClick) {
                    onJournalClick();
                    return;
                  }
                  if (item.id === 'house-rules') {
                    setIsHouseRulesDialogOpen(true);
                  } else {
                    onSectionChange(item.id);
                  }
                }}
                aria-label={tUnsafe(item.labelKey)}
                className="w-full"
                size="icon"
              >
                {item.icon}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              <p>{tUnsafe(item.labelKey)}</p>
            </TooltipContent>
          </Tooltip>
        ))}

        {mode === 'owner' && (
          <>
            <Separator className="my-2" />

            <Tooltip delayDuration={0}>
              <TooltipTrigger asChild>
                <Button
                  variant={hideNotes ? 'ghost' : 'secondary'}
                  onClick={() => setHideNotes(!hideNotes)}
                  aria-label={
                    hideNotes ? t('common.showNotes') : t('common.hideNotes')
                  }
                  className="w-full"
                  size="icon"
                >
                  {hideNotes ? (
                    <EyeOff className="h-5 w-5" />
                  ) : (
                    <Eye className="h-5 w-5" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                <p>
                  {hideNotes ? t('common.showNotes') : t('common.hideNotes')}
                </p>
              </TooltipContent>
            </Tooltip>

            <Tooltip delayDuration={0}>
              <TooltipTrigger asChild>
                <Button
                  variant={editMode ? 'secondary' : 'ghost'}
                  data-testid="edit-mode-toggle"
                  // Как и в шапке: не размываем поле до решения в диалоге.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={toggleEditMode}
                  aria-label={editMode ? t('common.done') : t('common.edit')}
                  aria-pressed={editMode}
                  className="w-full"
                  size="icon"
                >
                  {editMode ? (
                    <Check className="h-5 w-5" />
                  ) : (
                    <Pencil className="h-5 w-5" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                <p>{editMode ? t('common.done') : t('common.edit')}</p>
              </TooltipContent>
            </Tooltip>
          </>
        )}

        <div className="mt-auto flex flex-col items-center gap-2 pt-2">
          <Separator className="mb-2 w-full" />
          <LanguageToggle className="h-10 w-10" />
        </div>

        {mode === 'owner' && HouseRulesDialogSlot && (
          <HouseRulesDialogSlot
            characterId={character.id}
            open={isHouseRulesDialogOpen}
            onOpenChange={setIsHouseRulesDialogOpen}
          />
        )}
      </nav>
      <SheetUnsavedDialog
        open={pendingExit}
        onSave={confirmSave}
        onDiscard={confirmDiscard}
        onStay={stay}
      />
    </TooltipProvider>
  );
}
