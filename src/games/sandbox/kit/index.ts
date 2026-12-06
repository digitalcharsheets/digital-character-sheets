/**
 * Локальный кит песочницы — образец для новой игры.
 *
 * Один вход к примитивам листа: секции импортируют `SectionCard` и
 * `EditSaveButton` отсюда, а не собирают заголовок, кнопку правки и
 * сохранения заново. Кит — композиция ядра (`@/components/ui/*`) и токенов
 * темы игры: своих копий Button/Input и своих цветов здесь быть не должно.
 */
export {
  EditSaveButton,
  SectionCard,
  type SectionHandle,
  type SandboxSectionProps,
} from './ui-helpers';
