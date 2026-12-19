/**
 * Подписи и названия клипов демо-ролика в одном месте.
 *
 * Это не строки интерфейса приложения: подписи живут только в съёмочном
 * контуре и не попадают в i18n-словари. Ролик английский (решение D5).
 */

export const CLIP_TITLES = {
  '01-table': 'Create a Dark Heresy 2e table',
  '02-scene': 'Build a location and a scene',
  '03-sheet': 'Create a Dark Heresy 2e character',
  '04-join': 'Join the table with an invite code',
  '05-roster': 'The party is at the table',
  '06-run': 'Run the game: live HP on the GM screen',
  '07-live': 'The table TV follows the live character sheet',
} as const;

export type ClipId = keyof typeof CLIP_TITLES;
