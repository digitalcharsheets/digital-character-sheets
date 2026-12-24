'use client';

import * as React from 'react';

import { Minus, Plus, Scale } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';

import { HouseRulesDialog } from '../sections/house-rules-dialog';
import type { DnD5eCharacter } from '../types';

/**
 * ─── LANDMARK: DND5E HEADER SLOTS ──────────────────────────────────────────
 * Всё игровое в шапке: подпись «уровень/раса/класс/предыстория», счётчик
 * вдохновения, кнопка домашних правил и сам диалог. Хост просто вызывает
 * слот плагина и не знает названия редакции.
 */

function translateOr(
  t: (key: string) => string,
  key: string,
  fallback: string,
): string {
  const translated = t(key);
  return translated === key ? fallback : translated;
}

function stripNonLetters(value: string): string {
  return value.replace(/[^a-zA-Z]/g, '');
}

/** Подпись под именем в шапке: «Lvl 5 Human Fighter | Soldier». */
export function dnd5eHeaderSubtitle(
  character: DnD5eCharacter,
  t: (key: string) => string,
): string {
  const race = character.race || '';
  const background = character.background || '';
  const characterClass = character.characterClass || '';

  const translatedRace = translateOr(
    t,
    `dnd.race${stripNonLetters(race)}`,
    race,
  );
  const translatedClass = translateOr(
    t,
    `dnd.class${characterClass}`,
    characterClass,
  );
  const translatedBackground = translateOr(
    t,
    `dnd.bg${stripNonLetters(background)}`,
    background,
  );

  return `${t('dnd.lvl')} ${character.level || 1} ${translatedRace} ${translatedClass} | ${translatedBackground}`;
}

/** Кнопка/счётчик вдохновения + домашние правила. */
export function DndHeaderActions({
  character,
  isPhoneView,
}: {
  character: DnD5eCharacter;
  isCompactView: boolean;
  isPhoneView: boolean;
}) {
  const { updateCharacter } = useCharacterContext();
  const { t } = useTranslation();
  const [isHouseRulesOpen, setIsHouseRulesOpen] = React.useState(false);

  const handleInspirationChange = (delta: number) => {
    const current = parseInt(character.inspiration) || 0;
    const maxInspiration = character.allowInspirationHomeRule ? 999 : 1;
    const next = Math.max(0, Math.min(maxInspiration, current + delta));
    updateCharacter(character.id, { inspiration: next.toString() });
  };

  return (
    <>
      {/* На телефоне пилюля уплотняется: вместе с кнопкой «Столы» шапка D&D
          должна оставаться в одну строку на 390–412 px. Кнопки «−/+»
          сохраняют тач-цель 32 px. Это специальный контрол шапки, поэтому он
          не переведён на общий Stepper листа: 24 px квадрат с 40 px зоной
          нажатия на телефоне раздул бы пилюлю и сломал однострочность. */}
      <div
        role="group"
        aria-label={t('dnd.inspiration')}
        className="border-primary/20 bg-primary/10 flex shrink-0 items-center gap-1 rounded-full border px-1 py-1 sm:gap-2 sm:px-2 md:ml-2 md:px-3"
      >
        {/* Подпись: на sm..md и с xl — полная; на md–lg (768–1279), где
            подзаголовок шапки виден и делит место с действиями, — короткая
            «Insp.»/«Вдохн.», иначе на 1024 он обрезался. На <sm подпись
            скрыта: смысл «+/-» понятен по иконкам. Полное имя группы
            остаётся в `aria-label`. */}
        <span className="header-field-label header-inspiration-full text-primary text-10px hidden font-bold tracking-widest uppercase sm:inline md:hidden">
          {t('dnd.inspiration')}
        </span>
        <span className="header-field-label header-inspiration-short text-primary text-10px hidden font-bold tracking-widest uppercase md:inline">
          {t('dnd.inspirationShort')}
        </span>
        <div className="flex items-center gap-0 sm:gap-1">
          {/* md:h-6: −/+ вдохновения в шапке; `icon-md` (32 px) на md+ её
              раздувает, а ядрового `icon-md-touch` нет — allowance. */}
          <Button
            size="icon-md"
            variant="ghost"
            aria-label={t('common.decrease')}
            className="text-primary hover:bg-primary/20 md:h-6 md:w-6"
            onClick={() => handleInspirationChange(-1)}
          >
            <Minus className="h-3 w-3" />
          </Button>
          <span className="text-primary min-w-[0.5rem] text-center text-sm font-black sm:min-w-[1rem]">
            {character.inspiration || '0'}
          </span>
          <Button
            size="icon-md"
            variant="ghost"
            aria-label={t('common.increase')}
            className="text-primary hover:bg-primary/20 md:h-6 md:w-6"
            onClick={() => handleInspirationChange(1)}
          >
            <Plus className="h-3 w-3" />
          </Button>
        </div>
        {/* h-7: кнопка «Правила» в плотной шапке; `sm` (36 px) переносит
            шапку на планшете, а `xs` меняет паддинги и шрифт. */}
        {!isPhoneView && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsHouseRulesOpen(true)}
            className="h-7 px-2 xl:ml-2"
            aria-label={t('common.houseRules')}
          >
            <Scale className="h-4 w-4 xl:mr-2" />
            <span className="hidden xl:inline">{t('common.houseRules')}</span>
          </Button>
        )}
      </div>

      <HouseRulesDialog
        open={isHouseRulesOpen}
        onOpenChange={setIsHouseRulesOpen}
        characterId={character.id}
      />
    </>
  );
}

/** Тело диалога домашних правил — хост даёт кнопку, плагин — содержимое. */
export function DndHouseRulesDialogSlot({
  characterId,
  open,
  onOpenChange,
}: {
  characterId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <HouseRulesDialog
      open={open}
      onOpenChange={onOpenChange}
      characterId={characterId}
    />
  );
}
