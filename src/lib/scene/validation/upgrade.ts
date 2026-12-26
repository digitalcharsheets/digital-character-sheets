/**
 * ─── LANDMARK: SCENE UPGRADE ──────────────────────────────────────────────
 * Ленивое чтение старых записей: v10 → v11 — тождественное преобразование
 * (поля v10 валидируются по v10-правилам, группы токенов сохраняются,
 * `width` у rect/ellipse/polygon/замкнутой arc запрещён); v9 → v11 (v9-поля,
 * `token.groupId` запрещён); v8 → v11 цепочкой (v8-поля валидируются и
 * получают `texture: 'off'`), v7 → v11 (v7→v8→v9→v10→v11, `matrix` не
 * появляется), v6 → v11 (v6-путь через Catmull-Rom → C-контур), v5 → v6 →
 * v11. Строгий разбор живёт в `parse.ts`; здесь только цепочки апгрейда и
 * `normalizeSceneRecord` — так основной валидатор не переваливает бюджет
 * строк, а апгрейд не импортирует модуль, который его реэкспортирует.
 */
import { MIGRATED_TEXTURE } from '../defaults';
import { SCENE_LIMITS } from '../limits';
import {
  SCENE_SCHEMA_VERSION,
  type ScenePoint,
  type SceneRecord,
} from '../model';
import { catmullRomBeziers } from '../path-geometry';
import { isRecord, ScenePayloadError } from './fields';
import { parseSceneValue } from './parse';
import type { SceneParseOptions } from './snap';

/**
 * В v6/v7 поля `matrix` не было. Запись с ним не поднимаем (`null`), а не
 * теряем трансформацию молча: v7-вход обязан быть без матрицы, иначе ленивое
 * чтение и `data:upgrade` разошлись бы.
 */
function hasMatrixField(value: Record<string, unknown>): boolean {
  if (value.matrix !== undefined) return true;
  for (const field of ['primitives', 'tokens', 'portals'] as const) {
    const list = value[field];
    if (!Array.isArray(list)) continue;
    if (list.some((item) => isRecord(item) && item.matrix !== undefined)) {
      return true;
    }
  }
  return false;
}

/**
 * В v9 и раньше `group.id` у токенов не было. Запись с ним не поднимаем
 * (`null`), а не принимаем за валидную v9: иначе старый вход тихо получил бы
 * поле, которого в его схеме не существовало, и ленивое чтение разошлось бы
 * с data:upgrade.
 */
function hasTokenGroupId(value: Record<string, unknown>): boolean {
  if (!Array.isArray(value.tokens)) return false;
  return value.tokens.some(
    (token) => isRecord(token) && token.groupId !== undefined,
  );
}

/**
 * В v10 и раньше `width` у rect/ellipse/polygon и замкнутой arc не
 * существовало (он был только у polyline, открытой arc и path). Запись с
 * таким полем не поднимаем (`null`), а не принимаем за валидную старую
 * версию: иначе ленивое чтение молча создало бы поле, которого в схеме
 * входа не было, и разошлось бы с data:upgrade.
 */
function hasClosedShapeWidth(value: Record<string, unknown>): boolean {
  if (!Array.isArray(value.primitives)) return false;
  return value.primitives.some((primitive) => {
    if (!isRecord(primitive) || primitive.width === undefined) return false;
    if (
      primitive.kind === 'rect' ||
      primitive.kind === 'ellipse' ||
      primitive.kind === 'polygon'
    ) {
      return true;
    }
    return primitive.kind === 'arc' && primitive.closed === true;
  });
}

/** Порог v11-эвристики для тонких rect и малых ellipse; локальные размеры. */
const LEGACY_WALL_AREA_MAX = 1.5;

function finiteDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Режим старой замкнутой стены без поля `wallMode`: тонкие rect и малые
 * ellipse — area, остальные закрытые фигуры — line. Открытые стены и не-стены
 * возвращают undefined. Форма проверяется до строгого разбора; битые поля
 * остаются ошибкой разбора, а не поводом угадывать режим.
 */
function legacyWallMode(
  primitive: Record<string, unknown>,
): 'line' | 'area' | undefined {
  if (primitive.role !== 'wall') return undefined;
  if (primitive.kind === 'rect') {
    if (!finiteDimension(primitive.w) || !finiteDimension(primitive.h)) {
      return undefined;
    }
    return Math.min(primitive.w, primitive.h) <= LEGACY_WALL_AREA_MAX
      ? 'area'
      : 'line';
  }
  if (primitive.kind === 'ellipse') {
    if (!finiteDimension(primitive.rx) || !finiteDimension(primitive.ry)) {
      return undefined;
    }
    return primitive.rx <= LEGACY_WALL_AREA_MAX &&
      primitive.ry <= LEGACY_WALL_AREA_MAX
      ? 'area'
      : 'line';
  }
  if (primitive.kind === 'polygon') return 'line';
  if (primitive.kind === 'arc') {
    return primitive.closed === true ? 'line' : undefined;
  }
  if (primitive.kind === 'path') {
    if (!Array.isArray(primitive.contours)) return undefined;
    return primitive.contours.some(
      (contour) =>
        isRecord(contour) &&
        contour.closed === true &&
        Array.isArray(contour.segments) &&
        contour.segments.length > 0,
    )
      ? 'line'
      : undefined;
  }
  return undefined;
}

/**
 * Добавить v11-эвристику ко всем старым сценам без `wallMode`. Поле входа
 * здесь запрещено: до v12 его не существовало; иначе старый вход с полем
 * молча стал бы валидным. Возвращает копию; `null` — вход с `wallMode`.
 */
export function applyLegacyWallModesToPrimitives(
  primitives: readonly unknown[],
): unknown[] | null {
  let invalidInput = false;
  const result = primitives.map((primitive) => {
    if (!isRecord(primitive)) return primitive;
    if (primitive.wallMode !== undefined) {
      invalidInput = true;
      return primitive;
    }
    const mode = legacyWallMode(primitive);
    return mode === undefined ? primitive : { ...primitive, wallMode: mode };
  });
  return invalidInput ? null : result;
}

function addLegacyWallModes(
  value: Record<string, unknown>,
): Record<string, unknown> | null {
  if (!Array.isArray(value.primitives)) return value;
  const primitives = applyLegacyWallModesToPrimitives(value.primitives);
  return primitives ? { ...value, primitives } : null;
}

/**
 * В v8 и раньше поля `texture` не было. Запись с ним не поднимаем (`null`),
 * а не теряем выбор фактуры молча: старый вход обязан быть без `texture`,
 * иначе ленивое чтение и `data:upgrade` разошлись бы.
 */
function hasTextureField(value: Record<string, unknown>): boolean {
  if (value.texture !== undefined) return true;
  for (const field of ['primitives', 'tokens', 'portals'] as const) {
    const list = value[field];
    if (!Array.isArray(list)) continue;
    if (list.some((item) => isRecord(item) && item.texture !== undefined)) {
      return true;
    }
  }
  return false;
}

/**
 * v6-путь (`points` + `closed`) → контур из C-сегментов Catmull-Rom 1/6:
 * форма сохраняется до коэффициента, поэтому сэмплы v6 и v8 совпадают.
 * Открытый путь из n опорных точек даёт n−1 сегментов, замкнутый — n
 * (последний возвращается в `start`); `width` открытого сохраняется,
 * `fillRule` — `evenodd`. `null` — форма не v6: `contours`/`fillRule`,
 * `width` у замкнутого, неверное число точек или нечисловые координаты.
 */
function convertV6Path(primitive: Record<string, unknown>): unknown | null {
  if ('contours' in primitive || 'fillRule' in primitive) return null;
  const { points, closed, ...rest } = primitive;
  if (typeof closed !== 'boolean' || !Array.isArray(points)) return null;
  const minPoints = closed
    ? SCENE_LIMITS.minPointsPerClosedPrimitive
    : SCENE_LIMITS.minPointsPerPrimitive;
  if (
    points.length < minPoints ||
    points.length > SCENE_LIMITS.pointsPerPrimitive
  ) {
    return null;
  }
  if (closed && primitive.width !== undefined) return null;
  const anchorsAreFinite = points.every(
    (point) =>
      isRecord(point) &&
      typeof point.x === 'number' &&
      Number.isFinite(point.x) &&
      typeof point.y === 'number' &&
      Number.isFinite(point.y),
  );
  if (!anchorsAreFinite) return null;
  const anchors = points as ScenePoint[];
  const start = anchors[0];
  const beziers = catmullRomBeziers(anchors, closed);
  return {
    ...rest,
    kind: 'path',
    fillRule: 'evenodd',
    contours: [
      {
        closed,
        start: { x: start.x, y: start.y },
        segments: beziers.map(({ c1, c2, end }) => ({
          type: 'C',
          c1x: c1.x,
          c1y: c1.y,
          c2x: c2.x,
          c2y: c2.y,
          x: end.x,
          y: end.y,
        })),
      },
    ],
  };
}

/**
 * Мягко поднять сцену v6 до v11: v6-путь конвертируется в контур C-сегментов,
 * остальные примитивы и поля сцены (порталы, токены, инициатива, группа,
 * родитель, `rev`, даты) сохраняются, `texture` получает `MIGRATED_TEXTURE`;
 * запись разбирается с той же терпимостью к legacy-геометрии 0.5, что и
 * чтение с диска. Не-v6, v7-форма пути в v6-записи, `arc`, `matrix`,
 * `texture`, `token.groupId`, `width` у rect/ellipse/polygon/замкнутой arc и
 * битое содержимое дают `null` (без исключений).
 */
export function upgradeSceneV6(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 6) return null;
  if (!Array.isArray(value.primitives)) return null;
  if (hasMatrixField(value) || hasTextureField(value)) return null;
  const primitives: unknown[] = [];
  for (const raw of value.primitives) {
    if (isRecord(raw) && raw.kind === 'path') {
      const converted = convertV6Path(raw);
      if (converted === null) return null;
      primitives.push(converted);
      continue;
    }
    if (isRecord(raw) && raw.kind === 'arc') return null;
    primitives.push(raw);
  }
  // Шаг v6→v8 проверяет геометрию с той же терпимостью, что и чтение с диска;
  // дальше запись поднимается до v9 общим шагом v8→v9.
  return upgradeSceneV8({ ...value, v: 8, primitives }, memberIds, {
    lenientGeometry: true,
  });
}

/**
 * Мягко поднять сцену v7 до v11 цепочкой v7→v8→v9→v10→v11: поля v7 (`arc`,
 * `path` L/C/A, `groupId`, порталы, токены, инициатива, `rev`, даты)
 * валидируются и переносятся без изменений, `matrix` остаётся
 * отсутствующей, `texture` получает `MIGRATED_TEXTURE`. Любой `matrix`,
 * `texture`, `token.groupId` или `width` у rect/ellipse/polygon/замкнутой
 * arc во входе даёт `null`: v7-запись их не содержала, и тихая потеря
 * трансформации/выбора фактуры/появление чужой группы недопустимы.
 * `lenientGeometry` действует только по явной опции: чтение с диска
 * (`normalizeSceneRecord`) передаёт `true`, строгий импорт — нет.
 */
export function upgradeSceneV7(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
  options: SceneParseOptions = {},
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 7) return null;
  if (hasMatrixField(value) || hasTextureField(value)) return null;
  return upgradeSceneV8({ ...value, v: 8 }, memberIds, options);
}

/**
 * Мягко поднять сцену v8 до v11 цепочкой v8→v9→v10→v11: поля v8
 * (matrix/мир, локальная геометрия v7, порталы, токены, инициатива, группа,
 * родитель, `rev`, даты) валидируются по v8-правилам и переносятся без
 * изменений, `texture` получает `MIGRATED_TEXTURE`. Любой `texture`,
 * `token.groupId` или `width` у rect/ellipse/polygon/замкнутой arc во входе
 * даёт `null`: v8-запись их не содержала, и тихая потеря/подмена выбора или
 * появление чужой группы недопустимы. `lenientGeometry` действует только по
 * явной опции и, как в v8, не ослабляет матрицу и мировые границы холста.
 */
export function upgradeSceneV8(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
  options: SceneParseOptions = {},
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 8) return null;
  if (
    hasTextureField(value) ||
    hasTokenGroupId(value) ||
    hasClosedShapeWidth(value)
  ) {
    return null;
  }
  const withModes = addLegacyWallModes(value);
  if (!withModes) return null;
  try {
    return parseSceneValue(
      { ...withModes, v: SCENE_SCHEMA_VERSION, texture: MIGRATED_TEXTURE },
      memberIds,
      false,
      options,
    );
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}

/**
 * Мягко поднять сцену v10 до v11: преобразование тождественное — `v: 11`,
 * геометрия, `texture`, `matrix`, плоские группы примитивов и токенов,
 * порталы, токены, инициатива и родитель переносятся без изменений. Вход
 * обязан быть валидной v10-записью: `width` у rect/ellipse/polygon и
 * замкнутой arc в v10 не существовал и даёт `null` (иначе невалидный старый
 * вход стал бы валидным v11); группы токенов v10 сохраняются.
 * `lenientGeometry` действует только по явной опции.
 */
export function upgradeSceneV10(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
  options: SceneParseOptions = {},
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 10) return null;
  if (hasClosedShapeWidth(value)) return null;
  const withModes = addLegacyWallModes(value);
  if (!withModes) return null;
  try {
    return parseSceneValue(
      { ...withModes, v: SCENE_SCHEMA_VERSION },
      memberIds,
      false,
      options,
    );
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}

/**
 * Мягко поднять сцену v9 до v11: преобразование тождественное — `v: 11`,
 * геометрия, `texture`, `matrix`, группы примитивов, порталы, токены,
 * инициатива и родитель переносятся без изменений. Вход обязан быть
 * валидной v9-записью: `token.groupId` в v9 не существовал, а `width` у
 * rect/ellipse/polygon/замкнутой arc появился только в v11 — оба дают `null`
 * (иначе невалидный старый вход стал бы валидным v11), отсутствие или битая
 * `texture` тоже. `lenientGeometry` действует только по явной опции.
 */
export function upgradeSceneV9(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
  options: SceneParseOptions = {},
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 9) return null;
  if (hasTokenGroupId(value) || hasClosedShapeWidth(value)) return null;
  const withModes = addLegacyWallModes(value);
  if (!withModes) return null;
  try {
    return parseSceneValue(
      { ...withModes, v: SCENE_SCHEMA_VERSION },
      memberIds,
      false,
      options,
    );
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}

/**
 * Мягко поднять сцену v5 до v11 цепочкой v5→v6→v8→v11: поля v5 валидны в v6,
 * поэтому запись получает версию v6 и ту же конвертацию, что и ленивое
 * чтение v6 (включая v6-путь в синтетической записи). Не-v5 → `null`.
 */
export function upgradeSceneV5(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 5) return null;
  return upgradeSceneV6({ ...value, v: 6 }, memberIds);
}

/**
 * Мягко поднять сцену v11 до v12: поля v11 валидируются по-прежнему, а каждой
 * замкнутой стене явно проставляется режим по эвристике (тонкие rect и малые
 * ellipse — area, остальные закрытые — line). Вход v11 с `wallMode` не
 * поднимается: поля в v11 не было. `v` становится 12; открытые стены поля не
 * получают.
 */
export function upgradeSceneV11(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
  options: SceneParseOptions = {},
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 11) return null;
  const withModes = addLegacyWallModes(value);
  if (!withModes) return null;
  try {
    return parseSceneValue(
      { ...withModes, v: SCENE_SCHEMA_VERSION },
      memberIds,
      false,
      options,
    );
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}

/**
 * Сцена с диска или `null`; битый файл не роняет список. v10 поднимается
 * `upgradeSceneV10` (тождественно, строго по v10-полям, группы токенов
 * сохраняются), v9 — `upgradeSceneV9` (строго по v9-полям), v8 —
 * `upgradeSceneV8` (строго по v8-полям, мягко по legacy-геометрии 0.5),
 * v7 — `upgradeSceneV7`, v6 — `upgradeSceneV6`, v5 — цепочкой
 * v5→v6→v8→v11; strict v11 разбирается напрямую. v1–v4 и более новые версии
 * дают `null`: старые мигрирует data:upgrade, новые эта сборка не читает.
 */
export function normalizeSceneRecord(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
): SceneRecord | null {
  if (isRecord(value)) {
    if (value.v === 11) {
      return upgradeSceneV11(value, memberIds, { lenientGeometry: true });
    }
    if (value.v === 10) {
      return upgradeSceneV10(value, memberIds, { lenientGeometry: true });
    }
    if (value.v === 9) {
      return upgradeSceneV9(value, memberIds, { lenientGeometry: true });
    }
    if (value.v === 8) {
      return upgradeSceneV8(value, memberIds, { lenientGeometry: true });
    }
    if (value.v === 7) {
      return upgradeSceneV7(value, memberIds, { lenientGeometry: true });
    }
    if (value.v === 6) return upgradeSceneV6(value, memberIds);
    if (value.v === 5) return upgradeSceneV5(value, memberIds);
  }
  try {
    return parseSceneValue(value, memberIds, false, { lenientGeometry: true });
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}
