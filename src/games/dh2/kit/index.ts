/**
 * Локальный кит DH2: единственный вход к примитивам листа.
 *
 * Секции импортируют заголовки, строки и шкалу отсюда, а не собирают их
 * заново. Кит — композиция ядра (`@/components/ui/*`) и токенов темы игры:
 * своих копий Button/Input и своих цветов здесь быть не должно.
 */
export { IconTrigger, RowTrigger, SectionTrigger } from './collapsible';
export { MicroButton } from './micro-button';
export { PanelTrigger } from './panel-trigger';
export { PhoneSectionToggle } from './phone-section-toggle';
export { TinyIcon } from './tiny-icon';
