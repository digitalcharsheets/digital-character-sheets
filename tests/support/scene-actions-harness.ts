import { expect, vi } from 'vitest';

import {
  LayoutRequestError,
  type LayoutTarget,
} from '@/components/parties/layout-client';
import type { SceneListData } from '@/components/scene/scene-client';
import type {
  PartyChapterRecord,
  PartyLocationRecord,
} from '@/lib/parties/shared';
import type {
  SceneBackground,
  SceneGrid,
  SceneRecord,
  SceneSummaryView,
} from '@/lib/scene';

import { G5_IDS, g5LayersScene } from './scene-g5-fixtures';
import { sceneSummaryOf } from './scene-summary';
import { toastMock } from './scene-ui-test';

/**
 * ─── LANDMARK: SCENE ACTIONS HARNESS ──────────────────────────────────────
 * Обвязка unit-тестов создания сцены из шаблона и дублирования (G5.3):
 * in-memory «сервер» с POST/PATCH/DELETE/PUT-placement поверх управляемого
 * fetch, список сцен и заглушка `library` (`refresh`/`placeScene`) с
 * настоящим `freePlacementFor`. Позволяет проверить порядок запросов,
 * `If-Match`, тела POST/PATCH, размещение в ту же локацию/главу и откат
 * пустой сцены при сбое PATCH без реального сервера и данных.
 */

export const ACTION_PARTY = G5_IDS.party;
export const CREATED_SCENE_ID = 'sc_NEW0000001';
export const SCENES_URL = `/api/parties/${ACTION_PARTY}/scenes`;
const NOW = '2026-12-19T10:00:00.000Z';

export interface RecordedCall {
  method: string;
  path: string;
  body: Record<string, unknown>;
  ifMatch: string | null;
}

export interface LocationSeed {
  id: string;
  name: string;
  cols: number;
  rows: number;
  grid: { unit: 'ft' | 'm'; size: number };
  background: SceneBackground;
  scenes?: Array<{ sceneId: string; x: number; y: number }>;
  chapterId?: string;
}

export interface ActionServer {
  scenes: Map<string, SceneRecord>;
  chapters: PartyChapterRecord[];
  locations: PartyLocationRecord[];
  calls: RecordedCall[];
  failures: {
    get?: boolean;
    post?: boolean;
    patch?: boolean;
    delete?: boolean;
    put?: boolean;
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function locationRecord(seed: LocationSeed): PartyLocationRecord {
  return {
    id: seed.id,
    chapterId: seed.chapterId ?? G5_IDS.chapter,
    name: seed.name,
    order: 0,
    cols: seed.cols,
    rows: seed.rows,
    grid: seed.grid,
    background: seed.background,
    visibleToPlayers: false,
    scenes: seed.scenes ?? [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function createActionServer(
  options: {
    scenes?: SceneRecord[];
    locations?: LocationSeed[];
    chapters?: Array<{ id: string; name: string }>;
  } = {},
): ActionServer {
  const chapters = (
    options.chapters ?? [{ id: G5_IDS.chapter, name: 'Chapter One' }]
  ).map((chapter, index) => ({
    id: chapter.id,
    name: chapter.name,
    order: index,
    createdAt: NOW,
    updatedAt: NOW,
  }));
  return {
    scenes: new Map(
      (options.scenes ?? [g5LayersScene()]).map((scene) => [scene.id, scene]),
    ),
    chapters,
    locations: (options.locations ?? []).map(locationRecord),
    calls: [],
    failures: {},
  };
}

/** Свежий список сцен из in-memory сервера (для `library.placeScene`). */
export function actionList(server: ActionServer): SceneListData {
  return {
    scenes: [...server.scenes.values()].map((scene) =>
      sceneSummaryOf(scene, { active: false }),
    ),
    chapters: server.chapters,
    locations: server.locations,
    activeSceneId: null,
    scenesRev: 1,
  };
}

/** Управляемый fetch: POST/PATCH/DELETE/GET/PUT-placement по сценам стола. */
export function installActionFetch(
  server: ActionServer,
  options: { createdId?: string } = {},
) {
  const createdId = options.createdId ?? CREATED_SCENE_ID;
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost');
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : {};
      const headers = new Headers(init?.headers);
      const path = url.pathname;
      const call: RecordedCall = {
        method,
        path,
        body,
        ifMatch: headers.get('if-match'),
      };
      if (method === 'GET' && path === SCENES_URL) {
        server.calls.push(call);
        return jsonResponse({ success: true, ...actionList(server) });
      }
      if (method === 'POST' && path === SCENES_URL) {
        server.calls.push(call);
        if (server.failures.post) {
          return jsonResponse(
            { error: 'boom', reason: 'invalid_payload' },
            500,
          );
        }
        const scene: SceneRecord = {
          v: 11,
          id: createdId,
          name: String(body.name),
          grid: body.grid as SceneGrid,
          background: (body.background as SceneBackground) ?? 'stone-dark',
          texture: (body.texture as SceneRecord['texture']) ?? 'off',
          primitives: [],
          tokens: [],
          visibleToPlayers: false,
          rev: 1,
          createdAt: NOW,
          updatedAt: NOW,
        };
        server.scenes.set(scene.id, scene);
        return jsonResponse({ success: true, scene }, 201);
      }
      const match = path.match(
        /^\/api\/parties\/[^/]+\/scenes\/([^/]+)(\/placement)?$/,
      );
      if (match) {
        const sceneId = match[1];
        const isPlacement = match[2] === '/placement';
        if (method === 'GET' && !isPlacement) {
          server.calls.push(call);
          if (server.failures.get) {
            return jsonResponse(
              { error: 'boom', reason: 'invalid_payload' },
              500,
            );
          }
          const scene = server.scenes.get(sceneId);
          return scene
            ? jsonResponse({ success: true, scene })
            : jsonResponse(
                { error: 'Scene not found.', reason: 'not_found' },
                404,
              );
        }
        if (method === 'PATCH' && !isPlacement) {
          server.calls.push(call);
          if (server.failures.patch) {
            return jsonResponse(
              { error: 'boom', reason: 'invalid_payload' },
              500,
            );
          }
          const scene = server.scenes.get(sceneId);
          if (!scene) {
            return jsonResponse(
              { error: 'Scene not found.', reason: 'not_found' },
              404,
            );
          }
          const saved: SceneRecord = {
            ...scene,
            ...(body as Partial<SceneRecord>),
            rev: scene.rev + 1,
            updatedAt: NOW,
          };
          server.scenes.set(sceneId, saved);
          return jsonResponse({ success: true, scene: saved });
        }
        if (method === 'DELETE' && !isPlacement) {
          server.calls.push(call);
          if (server.failures.delete) {
            return jsonResponse(
              { error: 'boom', reason: 'invalid_payload' },
              500,
            );
          }
          server.scenes.delete(sceneId);
          return jsonResponse({ success: true });
        }
        if (method === 'PUT' && isPlacement) {
          server.calls.push(call);
          if (server.failures.put) {
            return jsonResponse(
              { error: 'boom', reason: 'invalid_payload' },
              500,
            );
          }
          const scene = server.scenes.get(sceneId);
          if (!scene) {
            return jsonResponse(
              { error: 'Scene not found.', reason: 'not_found' },
              404,
            );
          }
          const target = body as unknown as LayoutTarget;
          const saved: SceneRecord = { ...scene };
          delete saved.chapterId;
          delete saved.locationId;
          if (target.kind === 'chapter') {
            saved.chapterId = target.chapterId;
          } else if (target.kind === 'location') {
            saved.locationId = target.locationId;
            const location = server.locations.find(
              (item) => item.id === target.locationId,
            );
            if (location) {
              location.scenes = [
                ...location.scenes,
                { sceneId, x: target.x, y: target.y },
              ];
            }
          }
          server.scenes.set(sceneId, saved);
          return jsonResponse({ success: true, scene: saved, scenesRev: 1 });
        }
      }
      throw new Error(`unexpected fetch ${method} ${path}`);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export interface LibraryStubOptions {
  /** Локация, в которой открыт обзор/создание (для `createContext.kind='location'`). */
  locationId?: string | null;
}

/**
 * Заглушка `library` из `use-scene-library`: `refresh` — мок, `placeScene`
 * считает свободное место по свежему списку (как настоящий контроллер) и
 * отправляет PUT-placement через тот же fetch; `null`-цель превращается в
 * `LayoutRequestError` `no_free_space`.
 */
export function createLibraryStub(
  server: ActionServer,
  options: LibraryStubOptions = {},
) {
  const placements: Array<{ sceneId: string; target: LayoutTarget }> = [];
  const refresh = vi.fn(async () => actionList(server));
  const placeScene = vi.fn(
    async (
      sceneId: string,
      targetOrResolver:
        LayoutTarget | ((fresh: SceneListData) => LayoutTarget | null),
    ): Promise<void> => {
      const fresh = actionList(server);
      const target =
        typeof targetOrResolver === 'function'
          ? targetOrResolver(fresh)
          : targetOrResolver;
      if (!target) {
        throw new LayoutRequestError(
          409,
          'layout_conflict',
          'The location has no free cell for the scene.',
          { code: 'no_free_space' },
        );
      }
      placements.push({ sceneId, target });
      const response = await fetch(`${SCENES_URL}/${sceneId}/placement`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': '*' },
        body: JSON.stringify(target),
      });
      if (!response.ok) {
        throw new LayoutRequestError(
          response.status,
          `http_${response.status}`,
          'placement failed',
        );
      }
    },
  );
  const currentLocation = options.locationId
    ? (server.locations.find((item) => item.id === options.locationId) ?? null)
    : null;
  return {
    library: { refresh, placeScene, currentLocation },
    placements,
    refresh,
    placeScene,
  };
}

/** Тост отказа сохранения, общий для create/duplicate-flow. */
export function expectDestructiveToast(title: string): void {
  expect(toastMock).toHaveBeenCalledWith({
    variant: 'destructive',
    title,
    description: 'Could not save the changes. Try again.',
  });
}

/**
 * Сцена/копия создана, но разместить не удалось: она не теряется, открывается
 * в редакторе, список перечитан (общий шаг create/duplicate-flow).
 */
export function expectSceneOpenedAfterPlacementFailure(
  created: boolean,
  state: { server: ActionServer; openSceneEditor: unknown; loadList: unknown },
): void {
  expect(created).toBe(true);
  expect(state.server.scenes.has(CREATED_SCENE_ID)).toBe(true);
  expect(state.openSceneEditor).toHaveBeenCalledWith(CREATED_SCENE_ID);
  expect(state.loadList).toHaveBeenCalledTimes(1);
}

/**
 * Откат при сбое PATCH/создания: пустая сцена/копия удалена, список перечитан,
 * редактор не открыт; `patch: false` — для сбоя на этапе POST (PATCH не было).
 */
export function expectFailedCreationCleanup(
  state: {
    server: ActionServer;
    stub: { refresh: unknown };
    openSceneEditor: unknown;
    loadList: unknown;
    created: boolean;
  },
  title: string,
  options: { patch?: boolean } = {},
): void {
  const methodCalls = (method: string) =>
    state.server.calls.filter((call) => call.method === method);
  expect(state.created).toBe(false);
  expect(methodCalls('POST')).toHaveLength(1);
  if (options.patch !== false) expect(methodCalls('PATCH')).toHaveLength(1);
  expect(methodCalls('DELETE')).toHaveLength(1);
  expect(state.server.scenes.has(CREATED_SCENE_ID)).toBe(false);
  expect(state.stub.refresh).not.toHaveBeenCalled();
  expect(state.openSceneEditor).not.toHaveBeenCalled();
  expect(state.loadList).toHaveBeenCalledTimes(1);
  expectDestructiveToast(title);
}
