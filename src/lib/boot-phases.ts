// src/lib/boot-phases.ts

/**
 * ─── LANDMARK: BOOT PHASES ──────────────────────────────────────────────────
 * Экран запуска показывает не анимацию, а три фазы, которые вкладка проходит
 * до первого кадра интерфейса: доехал ли JS, восстановлена ли сессия, пришли
 * ли данные страницы. Смысл в том, чтобы по зависшему шагу была видна причина:
 * устаревшая сборка, медленный сервер или истёкшая сессия. Голый спиннер эту
 * причину скрывает.
 *
 * Порядок шагов фиксирован, а сигналы приходят не строго по очереди: экран
 * обязан оставаться честным, поэтому более поздний шаг не может обогнать
 * ранний. Здесь только вычисление состояний; разметка, тайминги и CSS живут в
 * `components/boot/boot-screen.tsx`, а таблица случаев — в unit-тестах.
 */

export type BootStepId = 'interface' | 'session' | 'sheets';

/**
 * `waiting` — до шага ещё не дошло; `active` — он и есть причина ожидания;
 * `done` — завершён.
 */
export type BootStepState = 'waiting' | 'active' | 'done';

export const BOOT_STEP_IDS: readonly BootStepId[] = [
  'interface',
  'session',
  'sheets',
] as const;

export interface BootStep {
  readonly id: BootStepId;
  readonly state: BootStepState;
}

export interface BootSignals {
  /** Документ гидрирован: React отрисовал дерево в браузере. */
  hydrated: boolean;
  /** Сессия ещё восстанавливается из localStorage. */
  sessionLoading: boolean;
  /** Данные страницы уже пришли (в ядре — `isLoaded` из `CharacterProvider`). */
  dataLoaded: boolean;
}

function buildStates(finished: readonly boolean[]): readonly BootStepState[] {
  // Индекс первого незавершённого шага; -1 — всё готово.
  const pending = finished.findIndex((value) => !value);
  return finished.map((_, index) => {
    if (pending === -1 || index < pending) return 'done';
    return index === pending ? 'active' : 'waiting';
  });
}

/**
 * Состояния шагов по флагам приложения. Сессия и данные не могут завершиться
 * раньше интерфейса: без гидратации экран о них ничего не знает, и врать
 * «готово» он не имеет права.
 */
export function buildBootSteps(signals: BootSignals): readonly BootStep[] {
  const finished = [
    signals.hydrated,
    signals.hydrated && !signals.sessionLoading,
    signals.hydrated && !signals.sessionLoading && signals.dataLoaded,
  ];
  const states = buildStates(finished);
  return BOOT_STEP_IDS.map((id, index) => ({ id, state: states[index] }));
}

/**
 * Доля завершённых шагов для полосы. Полоса — не «прогресс по времени»:
 * проценты по секундам пришлось бы выдумывать, а это единственное место на
 * экране, где выдумка сразу заметна.
 */
export function bootProgress(steps: readonly BootStep[]): number {
  if (steps.length === 0) return 0;
  const done = steps.filter((step) => step.state === 'done').length;
  return done / steps.length;
}

/** Индекс активного шага; -1 — ожидание закончилось. */
export function activeBootStepIndex(steps: readonly BootStep[]): number {
  return steps.findIndex((step) => step.state === 'active');
}
