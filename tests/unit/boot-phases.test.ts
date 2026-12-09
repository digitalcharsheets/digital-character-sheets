import { describe, expect, it } from 'vitest';

import {
  activeBootStepIndex,
  bootProgress,
  buildBootSteps,
} from '@/lib/boot-phases';

/** Флаги берём из самой функции: отдельный экспорт типа жил бы только тут. */
type BootSignals = Parameters<typeof buildBootSteps>[0];

/**
 * Экран запуска показывает причину ожидания, поэтому проверяется таблица
 * состояний, а не разметка: компонент только рисует то, что вернула эта
 * функция. Главное свойство — честность: поздний шаг не обгоняет ранний,
 * даже если его флаг пришёл раньше.
 */
function states(signals: Partial<BootSignals> = {}): string {
  const steps = buildBootSteps({
    hydrated: false,
    sessionLoading: true,
    dataLoaded: false,
    ...signals,
  });
  return steps.map((step) => `${step.id}:${step.state}`).join(' ');
}

describe('buildBootSteps', () => {
  it('до гидратации активен только интерфейс', () => {
    expect(states()).toBe('interface:active session:waiting sheets:waiting');
  });

  it('после гидратации ждёт сессию', () => {
    expect(states({ hydrated: true })).toBe(
      'interface:done session:active sheets:waiting',
    );
  });

  it('после сессии ждёт данные страницы', () => {
    expect(states({ hydrated: true, sessionLoading: false })).toBe(
      'interface:done session:done sheets:active',
    );
  });

  it('всё готово — активного шага нет', () => {
    const steps = buildBootSteps({
      hydrated: true,
      sessionLoading: false,
      dataLoaded: true,
    });
    expect(steps.map((step) => step.state)).toEqual(['done', 'done', 'done']);
    expect(activeBootStepIndex(steps)).toBe(-1);
  });

  it('данные не могут обогнать незавершённую сессию', () => {
    expect(
      states({ hydrated: true, sessionLoading: true, dataLoaded: true }),
    ).toBe('interface:done session:active sheets:waiting');
  });

  it('данные не могут обогнать ненаступившую гидратацию', () => {
    expect(states({ dataLoaded: true, sessionLoading: false })).toBe(
      'interface:active session:waiting sheets:waiting',
    );
  });
});

describe('bootProgress', () => {
  const progressOf = (signals: Partial<BootSignals>): number =>
    bootProgress(
      buildBootSteps({
        hydrated: false,
        sessionLoading: true,
        dataLoaded: false,
        ...signals,
      }),
    );

  it('полоса растёт вместе с числом завершённых шагов', () => {
    expect(progressOf({})).toBe(0);
    expect(progressOf({ hydrated: true })).toBeCloseTo(1 / 3);
    expect(progressOf({ hydrated: true, sessionLoading: false })).toBeCloseTo(
      2 / 3,
    );
    expect(
      progressOf({ hydrated: true, sessionLoading: false, dataLoaded: true }),
    ).toBe(1);
  });

  it('пустой список шагов не делит на ноль', () => {
    expect(bootProgress([])).toBe(0);
  });
});
