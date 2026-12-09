// src/lib/boot-timing.ts

/**
 * ─── LANDMARK: BOOT TIMING ──────────────────────────────────────────────────
 * Когда экран запуска вообще показывать, когда честно сказать «дольше
 * обычного» и когда выезжать аварийной карточке.
 *
 * Числа лежат отдельно по двум причинам. Первая: их подбирают по ощущениям, а
 * не по коду, и они должны быть видны в одном месте. Вторая: часть из них
 * обязана работать без JavaScript — задержка карточки собирается в CSS из той
 * же константы, что и JS-сторож, поэтому «сколько ждать» описано ровно один
 * раз.
 *
 * Механика ожидания разная на двух концах:
 *   • быстрый канал — экран не должен появляться вовсе: первые 400 мс виден
 *     только фон темы, совпадающий с фоном приложения;
 *   • медленный канал — таймер отсчитывается не от старта страницы, а от
 *     последнего прогресса, и порог зависит от типа соединения.
 */

/**
 * Появление блоков сверху вниз. Работает без JS и без CSS-чанков: задержки
 * стоят на элементах, кейфрейм объявлен в инлайн-`<style>`.
 */
export const BOOT_REVEAL_MS = {
  mark: 400,
  title: 700,
  steps: 900,
  bar: 1_000,
  hint: 1_200,
} as const;

/** Когда подпись перестаёт обещать «меньше секунды». */
export const BOOT_HINT_SLOW_MS = 3_000;

/**
 * Карточка без JavaScript. Здесь мы не знаем ничего: ни типа соединения, ни
 * того, доехали ли скрипты. Поэтому ждём дольше порогов с JS и пишем
 * нейтрально — «обновление или медленная сеть», а не «страница устарела».
 */
export const BOOT_STALL_NO_JS_MS = 12_000;

export type ConnectionQuality = 'fast' | 'medium' | 'slow';

/** Подмножество `NetworkInformation`, которого достаточно для решения. */
export interface ConnectionLike {
  readonly effectiveType?: string;
  readonly saveData?: boolean;
}

/**
 * Качество канала по `navigator.connection`. Неизвестный или отсутствующий
 * тип считается быстрым: пугать «медленным соединением» без данных нельзя.
 * `saveData` — явное «берегу трафик», его уважаем как медленный канал.
 */
export function connectionQuality(
  info?: ConnectionLike | null,
): ConnectionQuality {
  if (!info) return 'fast';
  if (info.saveData) return 'slow';
  switch (info.effectiveType) {
    case 'slow-2g':
    case '2g':
      return 'slow';
    case '3g':
      return 'medium';
    default:
      return 'fast';
  }
}

/**
 * Сколько ждать без прогресса, прежде чем показывать карточку. На медленном
 * канале 8 секунд — это середина загрузки, а не признак поломки.
 */
export function stallDelayMs(quality: ConnectionQuality): number {
  switch (quality) {
    case 'slow':
      return 25_000;
    case 'medium':
      return 15_000;
    default:
      return 8_000;
  }
}
