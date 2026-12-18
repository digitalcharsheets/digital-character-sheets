import {
  newSceneGroupId,
  newScenePrimitiveId,
  newSceneTokenId,
} from '@/lib/storage/shared';

import { countScenePoints, SCENE_LIMITS } from './limits';
import {
  SCENE_SCHEMA_VERSION,
  type SceneBackground,
  type SceneGrid,
  type SceneInitiative,
  type SceneInitiativeEntry,
  type ScenePrimitive,
  type SceneRecord,
  type SceneTexture,
  type SceneToken,
} from './model';
import { parseSceneValue, ScenePayloadError } from './validation';

/**
 * ─── LANDMARK: SCENE DUPLICATION PLAN ─────────────────────────────────────
 * План дубликата сцены (G5.3): чистая функция возвращает содержимое новой
 * сцены, а не пишет её. Сервер создаёт сцену двумя шагами: `POST /scenes`
 * берёт `name`/`grid`/`background`/`texture`, затем `PATCH` — `primitives`,
 * `tokens`, `initiative` (если есть) и `visibleToPlayers: false`. Дубликат
 * создаётся скрытым от игроков, как и любая новая сцена: мастер сам решит,
 * когда открыть копию.
 *
 * Правила (решение владельца D83):
 *  - имя — `{name} (copy)`, обрезается до лимита 80 символов;
 *  - примитивы, токены и записи инициативы получают новые id; плоские группы
 *    пересобираются с новыми `grp_…` (одиночные группы не создаются);
 *  - `memberId`/`characterId` сохраняются: дубликат остаётся в той же
 *    таблице, где листы и участники те же; если исходная сцена унаследовала
 *    дубль связанного PC-листа, у второго токена ссылки снимаются (один лист
 *    — один связанный PC);
 *  - `turnTokenId` и строки инициативы ремапятся на новые id токенов;
 *    осиротевшие строки отбрасываются, `turnTokenId` вне строк → `null`;
 *  - **порталы не переносятся**: копия не должна ссылаться на сцены старой
 *    локации; глава/локация тоже не входят в план — UI решает, куда создать
 *    копию. Инициатива при этом переносится (она про токены, не про layout);
 *  - лимиты 300 примитивов / 64 токена / 600 точек проверяются явно; битая
 *    или legacy-геометрия (off-grid, которую strict-PATCH не примет) даёт
 *    `invalid-source`, а не тихо испорченную копию.
 */

/** Суффикс имени дубликата; длина входит в лимит имени сцены (80). */
export const SCENE_DUPLICATE_SUFFIX = ' (copy)';

export type SceneDuplicateErrorCode =
  'limit-primitives' | 'limit-tokens' | 'limit-points' | 'invalid-source';

/** Ошибка плана дубликата: лимит или невалидный источник. */
export class SceneDuplicateError extends Error {
  readonly code: SceneDuplicateErrorCode;

  constructor(code: SceneDuplicateErrorCode, message: string) {
    super(message);
    this.name = 'SceneDuplicateError';
    this.code = code;
  }
}

/** Готовый план: `name/grid/background/texture` → create, остальное → PATCH. */
export interface SceneDuplicatePlan {
  name: string;
  grid: SceneGrid;
  background: SceneBackground;
  texture: SceneTexture;
  primitives: ScenePrimitive[];
  tokens: SceneToken[];
  /** Трекер инициативы с ремапленными tokenId; отсутствует, если его не было. */
  initiative?: SceneInitiative;
  /** Дубликат всегда стартует скрытым от игроков (как новая сцена). */
  visibleToPlayers: boolean;
}

/**
 * Имя копии: `{name} (copy)` в пределах 80 символов. Длинное имя режется по
 * границе суффикса с обрезкой хвостовых пробелов; пустое имя → «scene (copy)».
 */
export function duplicateSceneName(name: string): string {
  const trimmed = name.trim() || 'scene';
  const maxBase = SCENE_LIMITS.nameChars - SCENE_DUPLICATE_SUFFIX.length;
  const base =
    trimmed.length > maxBase ? trimmed.slice(0, maxBase).trimEnd() : trimmed;
  return `${base || 'scene'}${SCENE_DUPLICATE_SUFFIX}`;
}

function copyPrimitives(
  primitives: readonly ScenePrimitive[],
): ScenePrimitive[] {
  const source = primitives.map(
    (primitive) =>
      ({
        ...structuredClone(primitive),
        id: newScenePrimitiveId(),
      }) as ScenePrimitive,
  );
  const counts = new Map<string, number>();
  for (const primitive of source) {
    if (primitive.groupId === undefined) continue;
    counts.set(primitive.groupId, (counts.get(primitive.groupId) ?? 0) + 1);
  }
  const groups = new Map<string, string>();
  return source.map((primitive) => {
    const groupId = primitive.groupId;
    if (groupId === undefined) return primitive;
    if ((counts.get(groupId) ?? 0) < 2) {
      const { groupId: _dropped, ...rest } = primitive;
      return rest as ScenePrimitive;
    }
    let next = groups.get(groupId);
    if (next === undefined) {
      next = newSceneGroupId();
      groups.set(groupId, next);
    }
    return { ...primitive, groupId: next };
  });
}

function copyTokens(tokens: readonly SceneToken[]): {
  tokens: SceneToken[];
  idMap: Map<string, string>;
} {
  const idMap = new Map<string, string>();
  const linked = new Set<string>();
  const copies = tokens.map((token) => {
    const nextId = newSceneTokenId();
    idMap.set(token.id, nextId);
    const copy = { ...structuredClone(token), id: nextId };
    // Тот же стол — ссылки сохраняем; но дубль связанного PC-листа в
    // исходной сцене (legacy) не должен переехать в копию: один лист — один
    // связанный PC-токен.
    if (copy.kind === 'pc' && copy.characterId !== undefined) {
      if (linked.has(copy.characterId)) {
        delete copy.memberId;
        delete copy.characterId;
      } else {
        linked.add(copy.characterId);
      }
    }
    return copy;
  });
  return { tokens: copies, idMap };
}

function copyInitiative(
  initiative: SceneInitiative | undefined,
  idMap: ReadonlyMap<string, string>,
): SceneInitiative | undefined {
  if (!initiative) return undefined;
  const entries: SceneInitiativeEntry[] = [];
  for (const entry of initiative.entries) {
    const tokenId = idMap.get(entry.tokenId);
    if (tokenId === undefined) continue;
    entries.push({ tokenId, value: entry.value });
  }
  const mappedTurn =
    initiative.turnTokenId === null
      ? null
      : (idMap.get(initiative.turnTokenId) ?? null);
  const turnTokenId =
    mappedTurn !== null && entries.some((entry) => entry.tokenId === mappedTurn)
      ? mappedTurn
      : null;
  return {
    enabled: initiative.enabled,
    round: initiative.round,
    turnTokenId,
    entries,
  };
}

const PROBE_SCENE_ID = 'sc_0000000000';
const PROBE_DATE = '2026-01-01T00:00:00.000Z';

/**
 * Собрать план дубликата. Источник не мутируется. Бросает
 * `SceneDuplicateError`: `limit-*` — источник не в лимитах сцены,
 * `invalid-source` — копия не проходит strict-разбор v9 (например, legacy
 * off-grid геометрия, которую PATCH новой сцены отверг бы).
 */
export function planSceneDuplicate(scene: SceneRecord): SceneDuplicatePlan {
  if (scene.primitives.length > SCENE_LIMITS.primitivesPerScene) {
    throw new SceneDuplicateError(
      'limit-primitives',
      `scene has more than ${SCENE_LIMITS.primitivesPerScene} primitives`,
    );
  }
  if (scene.tokens.length > SCENE_LIMITS.tokensPerScene) {
    throw new SceneDuplicateError(
      'limit-tokens',
      `scene has more than ${SCENE_LIMITS.tokensPerScene} tokens`,
    );
  }
  if (countScenePoints(scene.primitives) > SCENE_LIMITS.totalPointsPerScene) {
    throw new SceneDuplicateError(
      'limit-points',
      `scene has more than ${SCENE_LIMITS.totalPointsPerScene} points`,
    );
  }

  const name = duplicateSceneName(scene.name);
  const primitives = copyPrimitives(scene.primitives);
  const { tokens, idMap } = copyTokens(scene.tokens);
  const initiative = copyInitiative(scene.initiative, idMap);
  const probe = {
    v: SCENE_SCHEMA_VERSION,
    id: PROBE_SCENE_ID,
    name,
    grid: scene.grid,
    background: scene.background,
    texture: scene.texture,
    primitives,
    tokens,
    visibleToPlayers: false,
    ...(initiative === undefined ? {} : { initiative }),
    rev: 1,
    createdAt: PROBE_DATE,
    updatedAt: PROBE_DATE,
  };
  let parsed: SceneRecord;
  try {
    parsed = parseSceneValue(probe, null, true);
  } catch (error) {
    if (error instanceof ScenePayloadError) {
      throw new SceneDuplicateError('invalid-source', error.message);
    }
    throw error;
  }
  return {
    name: parsed.name,
    grid: parsed.grid,
    background: parsed.background,
    texture: parsed.texture,
    primitives: parsed.primitives,
    tokens: parsed.tokens,
    ...(parsed.initiative === undefined
      ? {}
      : { initiative: parsed.initiative }),
    visibleToPlayers: false,
  };
}
