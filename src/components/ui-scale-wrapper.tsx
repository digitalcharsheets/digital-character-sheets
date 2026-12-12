// src/components/ui-scale-wrapper.tsx
'use client';

import { ReactNode, useEffect, useRef } from 'react';

import { useUISettings } from '@/hooks/use-ui-settings';
import { wakeLockController } from '@/lib/screen-wake-lock';

export function UIScaleWrapper({ children }: { children: ReactNode }) {
  const { uiScale, keepScreenAwake } = useUISettings();
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Настройка «не выключать экран» живёт в UI-настройках; сам блокировщик
  // переживает навигацию, потому что подключён здесь, а не на /settings.
  // Это лишь одна из двух причин держать блокировку: экран стола держит её
  // сам через hold(), поэтому его ТВ не засыпает при выключенной настройке.
  useEffect(() => {
    wakeLockController.setEnabled(keepScreenAwake);
  }, [keepScreenAwake]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    // LANDMARK: EMPTY_SPACE_FIX
    const inverse = 100 / uiScale;
    el.style.transformOrigin = 'top left';
    el.style.transform = `scale(${uiScale})`;
    el.style.width = `${inverse}vw`;
    el.style.height = `${inverse}dvh`;
  }, [uiScale]);

  return (
    <div
      ref={wrapperRef}
      data-ui-scale-wrapper=""
      className="bg-background flex flex-col"
      style={{
        /*
          LANDMARK: APP_SHELL_OUT_OF_FLOW
          Оболочка приложения вынесена из потока документа (`position: fixed;
          inset: 0`). Причина: при масштабе интерфейса ≠ 100% она
          раскладывается в 1/scale раз больше вьюпорта, и если она остаётся
          в потоке, у `body` появляется прокручиваемый «излишек» — ровно тот,
          из-за которого при `scrollIntoView()` (переход между секциями)
          уезжали шапка и левое меню. `overflow: clip` на html/body это
          лечит не во всех случаях: Radix при открытии диалога ставит
          `body { overflow: hidden }` инлайном и перебивает `clip` — тогда
          корень снова становится программно прокручиваемым.

          Fixed-элемент не участвует в расчёте прокручиваемого overflow
          документа, поэтому сдвинуть корень (и утащить за ним шапку с
          меню) становится физически нечем. Прокрутка контента остаётся
          там, где и была — внутри `<main>`.
        */
        position: 'fixed',
        inset: 0,
        willChange: 'transform',
        transformOrigin: 'top left',
        width: '100vw',
        height: '100dvh',
        /*
          ─── LANDMARK: SCALE_IS_ZOOM ───
          Оболочка — контейнер запросов: её inline-size равен ширине раскладки
          (`100/scale vw`). По нему полосы листа и шапки понимают, сколько
          места у контента реально есть, — иначе при масштабе 150% медиа-запросы
          продолжали видеть окно 1440 и включали десктопную сетку в 960 px.
        */
        containerType: 'inline-size',
      }}
    >
      {children}
    </div>
  );
}
