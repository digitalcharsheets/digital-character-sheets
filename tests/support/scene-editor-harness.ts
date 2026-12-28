import { createElement, StrictMode, useCallback, type ReactNode } from 'react';

import { renderHook, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';

import { useSceneEditorControllerWithSession } from '@/components/scene/use-scene-editor';
import { useSceneSession } from '@/components/scene/use-scene-session';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import {
  addPrimitive,
  makePolygon,
  makeRect,
  type SceneRecord,
  type SceneSummaryView,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from './scene-fixtures';
import { sceneSummaryOf } from './scene-summary';

/**
 * ─── LANDMARK: SCENE EDITOR CONTROLLER HARNESS ────────────────────────────
 * Общая обвязка тестов контроллера редактора: управляемый fetch с
 * in-memory «сервером» сцен, отложенные ответы для гонок и StrictMode-обёртка.
 * Сами тесты разнесены по доменам (undo, сохранение, черновики, загрузка,
 * шорткаты) и подключают этот модуль; моки контекста/тоста объявляются в
 * каждом тестовом файле, потому что `vi.mock` поднимается только в нём.
 */

export const PARTY = 'p_AAAAAAAAAA';
export const SCENE_A_ID = 'sc_AAAAAAAAAA';
export const SCENE_B_ID = 'sc_BBBBBBBBBB';
export const UPDATED_AT = '2026-12-16T10:00:00.000Z';

export { makeTestScene, TEST_SCENE_GRID };

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error?: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export interface RouteContext {
  method: string;
  path: string;
  body: Record<string, unknown>;
  headers: Headers;
}

export interface PatchCall {
  sceneId: string;
  body: Record<string, unknown>;
  ifMatch: string | null;
}

export interface ActiveCall {
  sceneId: string;
  body: Record<string, unknown>;
}

export interface ApiHandlers {
  list?: () => Response | Promise<Response>;
  getScene?: Record<
    string,
    (context: RouteContext) => Response | Promise<Response>
  >;
  patch?: (
    sceneId: string,
    context: RouteContext,
    call: PatchCall,
  ) => Response | Promise<Response>;
  /** `PUT /active-scene`: по умолчанию меняет активную сцену на сервере. */
  active?: (
    sceneId: string,
    context: RouteContext,
  ) => Response | Promise<Response>;
}

export interface TestServer {
  scenes: Record<string, SceneRecord>;
  activeSceneId: string | null;
  scenesRev: number;
}

let server: TestServer = freshServer();

function freshServer(): TestServer {
  return {
    scenes: {
      [SCENE_A_ID]: makeTestScene({ id: SCENE_A_ID, name: 'A' }),
      [SCENE_B_ID]: makeTestScene({ id: SCENE_B_ID, name: 'B' }),
    },
    activeSceneId: SCENE_A_ID,
    scenesRev: 1,
  };
}

/** Сбросить in-memory сервер и браузерные хранилища перед тестом. */
export function resetHarness(): void {
  server = freshServer();
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.body.innerHTML = '';
}

export function getServer(): TestServer {
  return server;
}

/** Положить сцену в in-memory сервер (до рендера контроллера). */
export function putScene(scene: SceneRecord): void {
  server.scenes[scene.id] = scene;
}

function listBody(): unknown {
  return {
    success: true,
    scenes: Object.values(server.scenes).map((scene) =>
      sceneSummaryOf(scene, { active: server.activeSceneId === scene.id }),
    ),
    chapters: [],
    locations: [],
    activeSceneId: server.activeSceneId,
    scenesRev: server.scenesRev,
  };
}

/** Применить PATCH к in-memory серверу и вернуть сохранённую сцену. */
export function applyPatch(
  sceneId: string,
  body: Record<string, unknown>,
): Response {
  const base = server.scenes[sceneId];
  const saved: SceneRecord = {
    ...base,
    ...(body as Partial<SceneRecord>),
    rev: base.rev + 1,
    updatedAt: UPDATED_AT,
  };
  server.scenes[sceneId] = saved;
  return jsonResponse({ success: true, scene: saved });
}

/** Управляемый fetch: маршруты можно менять по ходу теста. */
export function mockApi(handlers: ApiHandlers = {}) {
  const patchCalls: PatchCall[] = [];
  const activeCalls: ActiveCall[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost');
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : {};
      const headers = new Headers(init?.headers);
      const context: RouteContext = {
        method,
        path: url.pathname,
        body,
        headers,
      };
      if (method === 'GET' && url.pathname === `/api/parties/${PARTY}/scenes`) {
        return handlers.list ? handlers.list() : jsonResponse(listBody());
      }
      if (
        method === 'GET' &&
        url.pathname === `/api/parties/${PARTY}/characters`
      ) {
        return jsonResponse({ success: true, characters: [] });
      }
      if (
        method === 'PUT' &&
        url.pathname === `/api/parties/${PARTY}/active-scene`
      ) {
        const sceneId = typeof body.sceneId === 'string' ? body.sceneId : '';
        activeCalls.push({ sceneId, body });
        if (handlers.active) return handlers.active(sceneId, context);
        server.activeSceneId = sceneId;
        server.scenesRev += 1;
        return jsonResponse({
          success: true,
          activeSceneId: server.activeSceneId,
          scenesRev: server.scenesRev,
        });
      }
      const sceneMatch = url.pathname.match(
        new RegExp(`^/api/parties/${PARTY}/scenes/([^/]+)$`),
      );
      if (sceneMatch) {
        const sceneId = sceneMatch[1];
        if (method === 'GET') {
          const handler = handlers.getScene?.[sceneId];
          return handler
            ? handler(context)
            : jsonResponse({ success: true, scene: server.scenes[sceneId] });
        }
        if (method === 'PATCH') {
          const call: PatchCall = {
            sceneId,
            body,
            ifMatch: context.headers.get('if-match'),
          };
          patchCalls.push(call);
          return handlers.patch
            ? handlers.patch(sceneId, context, call)
            : applyPatch(sceneId, body);
        }
        if (method === 'DELETE') {
          delete server.scenes[sceneId];
          if (server.activeSceneId === sceneId) server.activeSceneId = null;
          server.scenesRev += 1;
          return jsonResponse({
            success: true,
            activeSceneId: server.activeSceneId,
            scenesRev: server.scenesRev,
          });
        }
      }
      throw new Error(`unexpected fetch ${method} ${url.pathname}`);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, patchCalls, activeCalls };
}

function wrapper({ children }: { children: ReactNode }) {
  return createElement(StrictMode, null, children);
}

/**
 * Тестовый автономный контроллер редактора: до удаления старой вкладки он
 * жил в проде; теперь сеанс создаёт мастерская, а юнит-тестам нужен вход.
 */
function useSceneEditorController({
  partyId,
  archived,
}: {
  partyId: string;
  archived: boolean;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { isSmallScreen } = useViewportFlags();
  const readOnly = archived || isSmallScreen;
  const onActiveError = useCallback(
    () => toast({ variant: 'destructive', title: t('scenes.saveError') }),
    [t, toast],
  );
  const session = useSceneSession({
    partyId,
    mode: 'edit',
    readOnly,
    initialSceneId: null,
    onActiveError,
  });
  return useSceneEditorControllerWithSession(session, { partyId, archived });
}

/**
 * Отрисовать контроллер в StrictMode и дождаться загрузки списка и сцены A.
 */
export async function renderController() {
  const rendered = renderHook(
    () => useSceneEditorController({ partyId: PARTY, archived: false }),
    { wrapper },
  );
  await waitFor(() => {
    expect(rendered.result.current.list).not.toBeNull();
    expect(rendered.result.current.scene?.id).toBe(SCENE_A_ID);
  });
  return rendered;
}

/** Прямоугольник 2×2 в сцену (по умолчанию в клетках 2..4). */
export function rectIn(
  scene: SceneRecord,
  from = { x: 2, y: 2 },
  to = { x: 4, y: 4 },
): SceneRecord {
  const rect = makeRect(scene.grid, from, to, 'floor')!;
  return addPrimitive(scene, rect);
}

export function sceneWithRect(): SceneRecord {
  return rectIn(makeTestScene({ id: SCENE_A_ID, name: 'A' }));
}

/** Сцена, превышающая общий лимит точек (10 контуров по 64 точки). */
export function overLimitScene(): SceneRecord {
  let scene = makeTestScene({ id: SCENE_A_ID, name: 'A' });
  for (let index = 0; index < 10; index += 1) {
    scene = addPrimitive(
      scene,
      makePolygon(
        Array.from({ length: 64 }, (_, point) => ({
          x: (point % 20) * 0.5,
          y: Math.floor(point / 20) * 0.5,
        })),
        'floor',
      ),
    );
  }
  return scene;
}

export const idle = (ms = 0) =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Прочитать черновик сцены, не забирая его из sessionStorage. */
export function storedDraft(sceneId: string): SceneRecord | null {
  const raw = window.sessionStorage.getItem(
    `dcs:scene-draft:${PARTY}:${sceneId}`,
  );
  return raw === null ? null : (JSON.parse(raw) as SceneRecord);
}

/** Событие клавиатуры, которое всплывает до window и допускает preventDefault. */
export function pressKey(
  target: EventTarget,
  init: KeyboardEventInit & { code: string },
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}
