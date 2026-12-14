/**
 * Локальный кит песочницы — образец для новой игры.
 *
 * Один вход к примитивам листа: секции импортируют `SectionCard` отсюда, а
 * кнопку правки и сохранения рисует общий `EditSaveBar` хоста (SDK секций);
 * сохранение идёт через `useSectionDraft` и реестр `saveAll`. Кит — композиция ядра (`@/components/ui/*`) и токенов
 * темы игры: своих копий Button/Input и своих цветов здесь быть не должно.
 */
export { SectionCard, type SandboxSectionProps } from './ui-helpers';
