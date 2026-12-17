'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';

import type { SceneListData } from '@/components/scene/scene-client';

import {
  isStaleLayoutError,
  layoutErrorNotice,
  LayoutRequestError,
  reloadSceneList,
  type LayoutErrorContext,
  type LayoutNotice,
} from './layout-client';

/**
 * ─── LANDMARK: LAYOUT QUEUE ───────────────────────────────────────────────
 * Общая инфраструктура мутаций раскладки: очередь запросов, свежий снимок
 * списка, повтор после `rev_mismatch` и перевод ошибки в ключ словаря.
 *
 * Сервер принимает `If-Match` по `scenesRev`, поэтому два параллельных
 * запроса с одной ревизией гарантированно получили бы отказ. Очередь
 * сохраняет порядок действий (стрелки, перетаскивание), а устаревшую
 * ревизию один раз перечитывает и повторяет. Хук не показывает ошибки сам:
 * `reportError` возвращает описание, а библиотека или диалог решают, где его
 * показать.
 */
export interface LayoutQueue {
  listRef: MutableRefObject<SceneListData | null>;
  /** Записать локальное состояние и синхронизировать ref для следующих мутаций. */
  commitList: (next: SceneListData) => void;
  /** Применить список с сервера (обновляет и выбранную сцену в `useSceneData`). */
  applyFresh: (next: SceneListData) => void;
  /** Перечитать список с сервера и вернуть его. */
  refresh: () => Promise<SceneListData>;
  /** Выполнить мутацию последовательно с остальными. */
  enqueue: <T>(task: () => Promise<T>) => Promise<T>;
  /** Запретить запись на архивном/мобильном столе. */
  ensureWritable: () => void;
  /** Мутация с одним повтором после `rev_mismatch` на свежем списке. */
  runWithRetry: <T>(task: (fresh: SceneListData) => Promise<T>) => Promise<T>;
  /**
   * Описание ошибки для UI; устаревший список перечитывается в фоне.
   * `context` добавляет размеры холста/имя локации для `scene_out_of_canvas`.
   */
  reportError: (error: unknown, context?: LayoutErrorContext) => LayoutNotice;
  busy: boolean;
}

export function useLayoutQueue({
  partyId,
  readOnly,
  list,
  setList,
  applyList,
}: {
  partyId: string;
  readOnly: boolean;
  list: SceneListData | null;
  setList: Dispatch<SetStateAction<SceneListData | null>>;
  applyList: (next: SceneListData) => void;
}): LayoutQueue {
  const listRef = useRef<SceneListData | null>(list);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const [pending, setPending] = useState(0);

  useEffect(() => {
    listRef.current = list;
  }, [list]);

  const commitList = useCallback(
    (next: SceneListData) => {
      listRef.current = next;
      setList(next);
    },
    [setList],
  );

  const applyFresh = useCallback(
    (next: SceneListData) => {
      listRef.current = next;
      applyList(next);
    },
    [applyList],
  );

  const refresh = useCallback(async (): Promise<SceneListData> => {
    const fresh = await reloadSceneList(partyId);
    applyFresh(fresh);
    return fresh;
  }, [applyFresh, partyId]);

  const enqueue = useCallback(<T>(task: () => Promise<T>): Promise<T> => {
    setPending((count) => count + 1);
    const run = queueRef.current.then(task, task);
    queueRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run.finally(() => setPending((count) => Math.max(0, count - 1)));
  }, []);

  const ensureWritable = useCallback(() => {
    if (readOnly) {
      throw new LayoutRequestError(403, 'read_only', 'The table is read-only.');
    }
  }, [readOnly]);

  const runWithRetry = useCallback(
    async <T>(task: (fresh: SceneListData) => Promise<T>): Promise<T> => {
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const fresh = listRef.current;
        if (!fresh) {
          throw new LayoutRequestError(
            0,
            'no_list',
            'The scene list is not loaded yet.',
          );
        }
        try {
          return await task(fresh);
        } catch (error) {
          lastError = error;
          if (
            attempt === 0 &&
            error instanceof LayoutRequestError &&
            error.reason === 'rev_mismatch'
          ) {
            await refresh();
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    },
    [refresh],
  );

  const reportError = useCallback(
    (error: unknown, context?: LayoutErrorContext): LayoutNotice => {
      const names = new Map(
        (listRef.current?.scenes ?? []).map((scene) => [scene.id, scene.name]),
      );
      if (isStaleLayoutError(error)) {
        void refresh().catch(() => undefined);
      }
      return layoutErrorNotice(error, names, context);
    },
    [refresh],
  );

  return {
    listRef,
    commitList,
    applyFresh,
    refresh,
    enqueue,
    ensureWritable,
    runWithRetry,
    reportError,
    busy: pending > 0,
  };
}
