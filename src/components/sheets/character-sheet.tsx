'use client';

import React, { forwardRef, Suspense, useEffect, useState } from 'react';

import { Loader } from '@/components/loader';
import { useCharacterContext } from '@/context/character-context';
import { resolveCharacterSystemId } from '@/games/character-system-meta';
import type { AnyGameModule } from '@/games/registry-meta';
import type { SheetHandle } from '@/games/types';
import { type Character } from '@/lib/types';

import { SheetErrorBoundary } from './sheet-error-boundary';

/**
 * ─── LANDMARK: SHEET DISPATCHER ────────────────────────────────────────────
 * Лист выбирается по `systemId` через реестр: ядро больше не импортирует
 * компоненты редакций напрямую (этап 3). Компонент грузится лениво
 * (`components.loadSheet`), оборачивается в `Suspense` и `ErrorBoundary`,
 * а `ref` имеет типизированный контракт `SheetHandle.saveAll()`.
 *
 * Ошибка плагина не роняет страницу: шапка/сайдбар/диалоги рисуются ядром, а
 * вместо листа показывается «лист недоступен».
 */
export const CharacterSheet = forwardRef<
  SheetHandle,
  { character: Character; activeCompactSection: string }
>(({ character, activeCompactSection }, ref) => {
  const { isCompactView, isPhoneView, registerCompanionEngine } =
    useCharacterContext();
  const systemId = resolveCharacterSystemId(character);
  // Движок редакции грузится динамическим импортом: страницы листа и share
  // не должны тянуть модули/схемы в статический граф (их прелоадит Next).
  const [gameModule, setGameModule] = useState<AnyGameModule>();
  useEffect(() => {
    let active = true;
    setGameModule(undefined);
    if (!systemId) return;
    void import('@/games/registry-meta')
      .then((meta) => meta.loadGameModule(systemId))
      .then((loaded) => {
        if (active) setGameModule(loaded);
      })
      .catch((error: unknown) => {
        console.error(
          `[sheet] не удалось загрузить движок ${systemId}:`,
          error,
        );
      });
    return () => {
      active = false;
    };
  }, [systemId]);

  // Вложенные существа (спутники) обслуживает движок редакции; провайдеру он
  // не нужен до тех пор, пока лист не открыт, поэтому адаптер регистрируется
  // здесь, а не тянется в первый кадр приложения.
  React.useEffect(() => {
    if (!gameModule) return;
    registerCompanionEngine({
      findEmbedded: (character, id) => gameModule.findEmbedded?.(character, id),
      updateEmbedded: (character, id, data) =>
        gameModule.updateEmbedded?.(character, id, data),
    });
    return () => registerCompanionEngine(null);
  }, [gameModule, registerCompanionEngine]);

  // Lazy-компонент создаётся один раз на модуль: повторный рендер не
  // перезагружает бандл листа.
  const Sheet = React.useMemo(() => {
    if (!gameModule) return null;
    return React.lazy(gameModule.components.loadSheet);
  }, [gameModule]);

  if (!Sheet || !gameModule) return null;

  return (
    <SheetErrorBoundary systemId={systemId}>
      <Suspense
        fallback={
          <div
            className="flex items-center justify-center p-12"
            data-testid="sheet-loading"
          >
            <Loader className="h-6 w-6" />
          </div>
        }
      >
        <Sheet
          ref={ref}
          character={character}
          isCompactView={isCompactView}
          isPhoneView={isPhoneView}
          activeCompactSection={activeCompactSection}
        />
      </Suspense>
    </SheetErrorBoundary>
  );
});

CharacterSheet.displayName = 'CharacterSheet';
