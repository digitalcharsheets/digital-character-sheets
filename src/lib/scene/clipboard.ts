import {
  newSceneGroupId,
  newScenePrimitiveId,
  newSceneTokenId,
} from '@/lib/storage/shared';

import { countScenePoints, SCENE_LIMITS } from './limits';
import type {
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
  SceneToken,
} from './model';
import { clampSceneToGrid, translatePrimitive } from './ops/edit';
import {
  primitiveIdsOf,
  tokenIdsOf,
  type SceneSelection,
} from './ops/selection';
import { parseSceneValue, ScenePayloadError } from './validation';

/**
 * ─── LANDMARK: SCENE CLIPBOARD ────────────────────────────────────────────
 * Копирование выделенного между сценами и столами (G5.3). Буфер — обычный
 * JSON, поэтому его можно положить в системный буфер обмена или передать
 * строкой; сервер о нём не знает:
 *
 *   { "kind": "dcs-scene-clipboard", "version": 1,
 *     "primitives": [...], "tokens": [...] }
 *
 * `copySceneSelection` снимает снимок выбранного (примитивы + плоские группы,
 * токены отдельно или смешанно) в порядке z-слоя сцены. `pasteSceneClipboard`
 * атомарно добавляет копии в конец сцены:
 *  - новые `sp_…`/`tk_…`; плоские группы пересобираются с новыми `grp_…`
 *    (группа из одного участника не создаётся — как в `duplicatePrimitives`);
 *  - `memberId`/`characterId` снимаются у всех токенов при `sameTable: false`
 *    (перенос в другой стол: там нет ни участников, ни листов) и у PC-токена
 *    при конфликте листа в целевой сцене (один лист — один связанный PC);
 *  - координаты сохраняются, затем клэмпятся в сетку целевой сцены (с
 *    опциональным сдвигом `offset`), включая матричные фигуры, дуги и пути;
 *  - лимиты 300 примитивов / 64 токена / 600 точек проверяются до записи:
 *    при превышении не вставляется ничего (`limit-*`), сцена не меняется;
 *  - результат копий прогоняется строгим `parseSceneValue` на пробной сцене,
 *    поэтому битый JSON/чужая версия/невалидная геометрия — отказ, а не
 *    полу-применённая вставка.
 *
 * Инициатива не копируется (у сцены свой трекер); вставленные токены в неё не
 * попадают. Портал/локация/глава буфером не переносятся.
 */

/** Метка формата буфера: чужие JSON-строки не принимаем за сцену. */
export const SCENE_CLIPBOARD_KIND = 'dcs-scene-clipboard';
/** Версия формата буфера; несовпадение — явный отказ `unsupported-version`. */
export const SCENE_CLIPBOARD_VERSION = 1;

/** Снимок выбранного: только данные, без id сцены/стола. */
export interface SceneClipboardPayload {
  kind: typeof SCENE_CLIPBOARD_KIND;
  version: typeof SCENE_CLIPBOARD_VERSION;
  primitives: ScenePrimitive[];
  tokens: SceneToken[];
}

export type SceneClipboardParseReason =
  'invalid-json' | 'invalid-format' | 'unsupported-version';

export type SceneClipboardParseResult =
  | { ok: true; payload: SceneClipboardPayload }
  | { ok: false; reason: SceneClipboardParseReason };

/** Причины отказа вставки: разбор буфера, пустой буфер, лимиты, валидация. */
export type SceneClipboardPasteReason =
  | SceneClipboardParseReason
  | 'empty'
  | 'limit-primitives'
  | 'limit-tokens'
  | 'limit-points'
  | 'invalid-payload';

export interface PasteSceneClipboardOptions {
  /**
   * Тот же стол (участники и листы доступны): ссылки сохраняются, кроме
   * конфликта PC-листа. По умолчанию `false` — безопасный режим «чужой
   * стол»: `memberId`/`characterId` снимаются у всех токенов.
   */
  sameTable?: boolean;
  /** Сдвиг копий до клэмпа, в клетках (шаг сетки 0.5). По умолчанию 0. */
  offset?: ScenePoint;
}

export interface SceneClipboardPasteSuccess {
  ok: true;
  scene: SceneRecord;
  /** id вставленных примитивов в порядке добавления (z-конец сцены). */
  primitiveIds: string[];
  /** id вставленных токенов в порядке добавления. */
  tokenIds: string[];
  /** Сколько токенов потеряли привязку `memberId`/`characterId`. */
  strippedLinks: number;
}

export interface SceneClipboardPasteFailure {
  ok: false;
  reason: SceneClipboardPasteReason;
  /** Сцена без изменений — вставка атомарна. */
  scene: SceneRecord;
}

export type SceneClipboardPasteResult =
  SceneClipboardPasteSuccess | SceneClipboardPasteFailure;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Снимок выбранного в порядке сцены; пустое выделение даёт пустой буфер. */
export function copySceneSelection(
  scene: SceneRecord,
  selection: SceneSelection,
): SceneClipboardPayload {
  const primitiveIds = new Set(primitiveIdsOf(selection));
  const tokenIds = new Set(tokenIdsOf(selection));
  return {
    kind: SCENE_CLIPBOARD_KIND,
    version: SCENE_CLIPBOARD_VERSION,
    primitives: scene.primitives
      .filter((primitive) => primitiveIds.has(primitive.id))
      .map((primitive) => structuredClone(primitive)),
    tokens: scene.tokens
      .filter((token) => tokenIds.has(token.id))
      .map((token) => structuredClone(token)),
  };
}

/** Сериализовать снимок в JSON-строку для системного буфера/передачи. */
export function serializeSceneClipboard(
  payload: SceneClipboardPayload,
): string {
  return JSON.stringify({
    kind: SCENE_CLIPBOARD_KIND,
    version: SCENE_CLIPBOARD_VERSION,
    primitives: payload.primitives,
    tokens: payload.tokens,
  });
}

/** Снимок выбранного сразу строкой — для `navigator.clipboard.writeText`. */
export function copySceneSelectionToJson(
  scene: SceneRecord,
  selection: SceneSelection,
): string {
  return serializeSceneClipboard(copySceneSelection(scene, selection));
}

function parseSceneClipboardValue(value: unknown): SceneClipboardParseResult {
  if (!isRecord(value)) return { ok: false, reason: 'invalid-format' };
  if (value.kind !== SCENE_CLIPBOARD_KIND) {
    return { ok: false, reason: 'invalid-format' };
  }
  if (typeof value.version !== 'number' || !Number.isInteger(value.version)) {
    return { ok: false, reason: 'invalid-format' };
  }
  if (value.version !== SCENE_CLIPBOARD_VERSION) {
    return { ok: false, reason: 'unsupported-version' };
  }
  if (!Array.isArray(value.primitives) || !Array.isArray(value.tokens)) {
    return { ok: false, reason: 'invalid-format' };
  }
  return {
    ok: true,
    payload: {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: value.primitives as ScenePrimitive[],
      tokens: value.tokens as SceneToken[],
    },
  };
}

/** Разобрать JSON-строку буфера. Никогда не бросает и не доверяет форме. */
export function parseSceneClipboard(text: string): SceneClipboardParseResult {
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: false, reason: 'invalid-json' };
  }
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
  return parseSceneClipboardValue(value);
}

function stripTokenLinks(token: SceneToken): number {
  if (token.memberId === undefined && token.characterId === undefined) return 0;
  delete token.memberId;
  delete token.characterId;
  return 1;
}

/**
 * Вставить буфер в сцену. `clipboard` — payload или JSON-строка. Все проверки
 * идут до сборки результата: при отказе возвращается исходная сцена.
 */
export function pasteSceneClipboard(
  scene: SceneRecord,
  clipboard: SceneClipboardPayload | string | unknown,
  options: PasteSceneClipboardOptions = {},
): SceneClipboardPasteResult {
  const fail = (
    reason: SceneClipboardPasteReason,
  ): SceneClipboardPasteFailure => ({ ok: false, reason, scene });
  const parsed =
    typeof clipboard === 'string'
      ? parseSceneClipboard(clipboard)
      : parseSceneClipboardValue(clipboard);
  if (!parsed.ok) return fail(parsed.reason);
  const { primitives: sourcePrimitives, tokens: sourceTokens } = parsed.payload;
  if (sourcePrimitives.length + sourceTokens.length === 0) {
    return fail('empty');
  }
  if (sourcePrimitives.length > SCENE_LIMITS.primitivesPerScene) {
    return fail('limit-primitives');
  }
  if (sourceTokens.length > SCENE_LIMITS.tokensPerScene) {
    return fail('limit-tokens');
  }
  if (
    scene.primitives.length + sourcePrimitives.length >
    SCENE_LIMITS.primitivesPerScene
  ) {
    return fail('limit-primitives');
  }
  if (scene.tokens.length + sourceTokens.length > SCENE_LIMITS.tokensPerScene) {
    return fail('limit-tokens');
  }
  const offset = options.offset ?? { x: 0, y: 0 };
  if (!Number.isFinite(offset.x) || !Number.isFinite(offset.y)) {
    return fail('invalid-payload');
  }
  const hasOffset = offset.x !== 0 || offset.y !== 0;

  // Копии: новые id, плоские группы — новый grp_ только если в буфере ≥ 2
  // участника (одиночка из группы теряет groupId, как при дублировании).
  let copies: ScenePrimitive[];
  let tokenCopies: SceneToken[];
  try {
    const clones = sourcePrimitives.map((primitive) => {
      if (!isRecord(primitive)) throw new Error('primitive is not an object');
      return structuredClone(primitive) as ScenePrimitive;
    });
    const counts = new Map<string, number>();
    for (const copy of clones) {
      if (typeof copy.groupId !== 'string') continue;
      counts.set(copy.groupId, (counts.get(copy.groupId) ?? 0) + 1);
    }
    const groups = new Map<string, string>();
    copies = clones.map((copy) => {
      const sourceGroup =
        typeof copy.groupId === 'string' ? copy.groupId : undefined;
      const base = {
        ...copy,
        id: newScenePrimitiveId(),
      } as ScenePrimitive;
      if (sourceGroup === undefined) {
        if ('groupId' in base) {
          const { groupId: _dropped, ...rest } = base;
          return rest as ScenePrimitive;
        }
        return base;
      }
      if ((counts.get(sourceGroup) ?? 0) < 2) {
        const { groupId: _dropped, ...rest } = base;
        return rest as ScenePrimitive;
      }
      let next = groups.get(sourceGroup);
      if (next === undefined) {
        next = newSceneGroupId();
        groups.set(sourceGroup, next);
      }
      return { ...base, groupId: next };
    });
    tokenCopies = sourceTokens.map((token) => {
      if (!isRecord(token)) throw new Error('token is not an object');
      return {
        ...(structuredClone(token) as SceneToken),
        id: newSceneTokenId(),
      };
    });
  } catch {
    return fail('invalid-payload');
  }

  // Ссылки: чужой стол — снимаем у всех; свой стол — только конфликт листа
  // (в сцене уже есть связанный PC с тем же characterId или он повторяется
  // в самом буфере). Один лист — один связанный PC-токен.
  const sameTable = options.sameTable === true;
  let strippedLinks = 0;
  if (!sameTable) {
    strippedLinks = tokenCopies.reduce(
      (sum, token) => sum + stripTokenLinks(token),
      0,
    );
  } else {
    const linked = new Set<string>();
    for (const token of scene.tokens) {
      if (token.kind === 'pc' && token.characterId !== undefined) {
        linked.add(token.characterId);
      }
    }
    for (const token of tokenCopies) {
      if (token.kind !== 'pc' || token.characterId === undefined) continue;
      if (linked.has(token.characterId)) {
        strippedLinks += stripTokenLinks(token);
      } else {
        linked.add(token.characterId);
      }
    }
  }

  if (hasOffset) {
    copies = copies.map((primitive) =>
      translatePrimitive(primitive, offset.x, offset.y),
    );
    tokenCopies = tokenCopies.map((token) => ({
      ...token,
      x: token.x + offset.x,
      y: token.y + offset.y,
    }));
  }

  // Клэмп в сетку целевой сцены: копии прогоняются через общий clamp, но
  // существующие объекты сцены не трогаем — временная сцена содержит только
  // копии. Это же чинит матричные фигуры, дуги/пути и токены у края.
  const clamped = clampSceneToGrid({
    ...scene,
    primitives: copies,
    tokens: tokenCopies,
    portals: undefined,
    initiative: undefined,
  });

  // Строгая проверка копий: форма, типы, геометрия, уникальность PC-листов,
  // лимит точек на копии. Целевая сцена уже валидна; её поля только дают
  // контекст разбору (сетка, id, ревизия).
  let parsedCopies: SceneRecord;
  try {
    parsedCopies = parseSceneValue(
      {
        v: scene.v,
        id: scene.id,
        name: scene.name,
        grid: scene.grid,
        background: scene.background,
        texture: scene.texture,
        primitives: clamped.primitives,
        tokens: clamped.tokens,
        visibleToPlayers: scene.visibleToPlayers,
        ...(scene.chapterId === undefined
          ? {}
          : { chapterId: scene.chapterId }),
        ...(scene.locationId === undefined
          ? {}
          : { locationId: scene.locationId }),
        rev: scene.rev,
        createdAt: scene.createdAt,
        updatedAt: scene.updatedAt,
      },
      null,
      true,
    );
  } catch (error) {
    if (error instanceof ScenePayloadError) return fail('invalid-payload');
    throw error;
  }

  const nextPrimitives = [...scene.primitives, ...parsedCopies.primitives];
  const nextTokens = [...scene.tokens, ...parsedCopies.tokens];
  if (countScenePoints(nextPrimitives) > SCENE_LIMITS.totalPointsPerScene) {
    return fail('limit-points');
  }

  return {
    ok: true,
    scene: {
      ...scene,
      primitives: nextPrimitives,
      tokens: nextTokens,
    },
    primitiveIds: parsedCopies.primitives.map((primitive) => primitive.id),
    tokenIds: parsedCopies.tokens.map((token) => token.id),
    strippedLinks,
  };
}
