/**
 * Локальный кит D&D 5e: единственный вход к примитивам листа.
 *
 * Здесь заголовок секции, плотные иконочные кнопки (16/20 px, на телефоне
 * 40 px зоны нажатия) и чекбокс листа; остальное секции собирают из ядра и
 * `sheet.module.css`. Заводить примитив «на всякий случай» нельзя — мёртвый
 * экспорт валит `deadcode`.
 */
export { AccordionSectionHeader } from './accordion-section-header';
export { MicroButton } from './micro-button';
export { MicroTitle } from './micro-title';
export { SectionHeader } from './section-header';
export { SheetCheckbox } from './sheet-checkbox';
export { TinyIcon } from './tiny-icon';
