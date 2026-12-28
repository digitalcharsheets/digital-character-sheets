/**
 * ─── LANDMARK: CHANGE EVENTS ───────────────────────────────────────────────
 * Нейтральная процессная шина «данные изменились». Домены публикуют факт
 * записи (стол, лист, профиль), а подписчики сами решают, что и когда
 * перечитать. В событие не попадают payload, имена, HP, токены или uid
 * владельца сверх идентификатора, нужного для сопоставления.
 *
 * Набор слушателей лежит на `globalThis`, как view override и watchdog:
 * Next собирает route/page в разные чанки и переживает HMR, поэтому копии
 * модуля обязаны видеть один и тот же набор. Ошибка одного слушателя не
 * должна ломать писателя: публикация синхронная, но безопасная.
 *
 * Шина не является очередью: события не переживают рестарт и не
 * гарантируют доставку. Это осознанно — ТВ-экран остаётся на GET-payload и
 * при пропуске события сверяется редким conditional GET.
 */
export type ChangeEvent =
  | {
      type: 'party';
      partyId: string;
      /**
       * Темы, которые затронула запись. `undefined` — событие от старого
       * писателя без разметки; пустой массив — запись была, но ресурсы
       * стола не изменились (например, ТВ-переопределение вида).
       */
      topics?: readonly string[];
      /** Ревизия темы там, где у неё есть единый номер. */
      revisions?: Readonly<Record<string, number>>;
    }
  | { type: 'character'; uid: string; characterId: string }
  | { type: 'profile'; uid: string };

type ChangeListener = (event: ChangeEvent) => void;

interface ChangeEventsGlobal {
  __dcsChangeEvents?: Set<ChangeListener>;
}

function listeners(): Set<ChangeListener> {
  const holder = globalThis as typeof globalThis & ChangeEventsGlobal;
  holder.__dcsChangeEvents ??= new Set<ChangeListener>();
  return holder.__dcsChangeEvents;
}

/**
 * Подписаться на изменения. Возвращает идемпотентную отписку; её обязаны
 * вызвать при закрытии потока/абонента, иначе подписчик останется в
 * глобальном наборе до перезапуска процесса.
 */
export function subscribeToChanges(listener: ChangeListener): () => void {
  const current = listeners();
  current.add(listener);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    current.delete(listener);
  };
}

/**
 * Опубликовать факт изменения. Слушатели получают уведомление синхронно;
 * список обходится по копии, чтобы отписка во время обхода не ломала цикл.
 */
export function publishChange(event: ChangeEvent): void {
  for (const listener of [...listeners()]) {
    try {
      listener(event);
    } catch {
      // Сбой одного подписчика не должен отменять уже состоявшуюся запись.
    }
  }
}
