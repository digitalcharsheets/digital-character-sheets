/**
 * Идентификаторы секций листа. Одно место на лист и на мобильный рейл:
 * `CompactNav` прокручивает страницу к элементу с ровно таким `id`, и
 * расхождение между списком и разметкой видно только в браузере. Общая
 * константа делает это расхождение ошибкой компиляции, а не визуальной.
 */
export const SANDBOX_SECTION_IDS = {
  info: 'info-section',
  derived: 'derived-section',
  collection: 'collection-section',
  progression: 'progression-section',
  conditions: 'conditions-section',
  companion: 'companion-section',
  notes: 'notes-section',
} as const;
