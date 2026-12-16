import { isChapterId, isLocationId } from '@/lib/storage/shared';

import { SCENE_SCHEMA_VERSION_V4, type SceneRecordV4 } from '../model';
import { isRecord, parseSceneValue, ScenePayloadError } from './index';

/**
 * ─── LANDMARK: SCENE VALIDATION V4 ────────────────────────────────────────
 * Сцена v4 отличается от v3 только родителем: `chapterId` (одиночная сцена
 * в главе) XOR `locationId` (сцена в локации), а `folder` запрещён. Геометрия,
 * токены и инициатива те же, поэтому ядро разбирает v3-копию без родителя, а
 * этот слой проверяет родительские поля и возвращает v4. Так валидаторы не
 * дублируют правила примитивов/токенов, пока рантайм ещё на v3.
 */

function invalid(message: string): never {
  throw new ScenePayloadError(message);
}

function parentId(
  value: unknown,
  guard: (candidate: unknown) => candidate is string,
  label: string,
): string | undefined {
  if (value === undefined) return undefined;
  if (!guard(value)) invalid(`${label} is invalid`);
  return value;
}

export function parseSceneValueV4(
  value: unknown,
  memberIds: ReadonlySet<string> | null,
  strictMembership: boolean,
): SceneRecordV4 {
  if (!isRecord(value)) invalid('scene must be an object');
  if (value.v !== SCENE_SCHEMA_VERSION_V4) {
    invalid('scene version is not supported');
  }
  if (value.folder !== undefined) {
    invalid('folder is not supported in scene v4');
  }
  const chapterId = parentId(value.chapterId, isChapterId, 'chapterId');
  const locationId = parentId(value.locationId, isLocationId, 'locationId');
  if (chapterId !== undefined && locationId !== undefined) {
    invalid('chapterId and locationId are mutually exclusive');
  }
  const core = parseSceneValue(
    {
      ...value,
      v: 3,
      folder: undefined,
      chapterId: undefined,
      locationId: undefined,
    },
    memberIds,
    strictMembership,
  );
  const { v: _v, folder: _folder, ...rest } = core;
  return {
    ...rest,
    v: 4,
    ...(chapterId === undefined ? {} : { chapterId }),
    ...(locationId === undefined ? {} : { locationId }),
  };
}

/** Мягкий вход чтения: невалидная v4-сцена — `null` (карантин), не throw. */
export function normalizeSceneRecordV4(
  value: unknown,
  memberIds: ReadonlySet<string> | null = null,
  strictMembership = false,
): SceneRecordV4 | null {
  try {
    return parseSceneValueV4(value, memberIds, strictMembership);
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}
