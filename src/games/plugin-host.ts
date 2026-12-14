'use client';

/**
 * ─── LANDMARK: PLUGIN HOST API (runtime) ───────────────────────────────────
 * Runtime-часть Plugin API: хуки хоста, которые нужны листу и форме плагина.
 * Плагин импортирует их отсюда, а не из `@/context/*` и `@/hooks/*`, — так
 * границы плагинов остаются закрытыми, а хост может менять внутреннее
 * устройство контекстов, не задевая плагины (SDK v1, этап 5).
 *
 *   • `useCharacterContext` — чтение/запись листа и общие настройки листа;
 *   • `useSectionDraft`     — локальный черновик секции (dirty/save/reset);
 *   • `useSheetSaveRegistry` — регистрация save-колбэков секций в `saveAll`;
 *   • `EditSaveBar`         — общая кнопка «править/сохранить» секции;
 *   • `useTranslation`      — `t()` текущего языка (полные ключи `ns.key`,
 *                             в том числе собранные из данных плагина);
 *   • `useToast`            — тосты хоста;
 *   • `useSheetCollapse`    — раскрытие блока листа с памятью в localStorage;
 *   • `NarrativeSheet`      — правый Sheet заметок/предыстории с markdown;
 *   • `ConditionsList`      — структурированные состояния (Безумие/Порча);
 *   • `ExperienceLogSheet`  — правый Sheet журнала опыта.
 *
 * Модуль `'use client'`: его импортируют только клиентские компоненты.
 */
import { useTranslation as useHostTranslation } from '@/context/language-context';
import type { TranslationVars } from '@/lib/i18n';

export { useCharacterContext } from '@/context/character-context';
export {
  useSectionDraft,
  type SectionDraft,
  type SectionDraftOptions,
} from '@/hooks/use-section-draft';
export {
  useSheetSave,
  useSheetSaveRegistry,
} from '@/components/sheets/sheet-save-registry';
export {
  EditSaveBar,
  type EditSaveBarProps,
} from '@/components/sheets/edit-save-bar';
export { useToast } from '@/hooks/use-toast';
export { useSheetCollapse } from '@/hooks/use-sheet-collapse';
export { NarrativeSheet } from '@/components/sheets/narrative-sheet';
export {
  ConditionsList,
  type ConditionsLabels,
} from '@/components/sheets/conditions-list';
export {
  ExperienceLogSheet,
  type ExperienceLogRow,
} from '@/components/sheets/experience-log-sheet';
export {
  SortableDropZone,
  SortableItem,
  SortableRow,
  SortableRows,
} from '@/components/sheets/sortable-rows';

/**
 * Перевод для плагинов. В отличие от хостового `t`, ключ здесь не типизирован
 * `TranslationKey`: плагин собирает его из своих данных (`dh1.${kind}Abbr`,
 * `dh2.talent.${id}`), и статически такой ключ не вывести. Хостовые
 * компоненты получают строгий `t` из контекста напрямую.
 */
export function useTranslation() {
  const { tUnsafe, ...rest } = useHostTranslation();
  return {
    ...rest,
    t: (key: string, vars?: TranslationVars) => tUnsafe(key, vars),
  };
}
