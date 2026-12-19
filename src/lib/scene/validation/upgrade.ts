/**
 * ─── LANDMARK: SCENE UPGRADE ──────────────────────────────────────────────
 * Ленивое чтение старых записей: v9 → v10 — тождественное преобразование
 * (поля v9 валидируются по v9-правилам, `token.groupId` запрещён); v8 → v10
 * цепочкой v8→v9→v10 (v8-поля валидируются и получают `texture: 'off'`),
 * v7 → v10 (v7→v8→v9→v10, `matrix` не появляется), v6 → v10 (v6-путь через
 * Catmull-Rom → C-контур), v5 → v6 → v10. Строгий разбор живёт в `parse.ts`;
 * здесь только цепочки апгрейда и `normalizeSceneRecord` — так основной
 * валидатор не переваливает бюджет строк, а апгрейд не импортирует модуль,
 * который его реэкспортирует.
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
 * Мягко поднять сцену v6 до v10: v6-путь конвертируется в контур C-сегментов,
 * остальные примитивы и поля сцены (порталы, токены, инициатива, группа,
 * родитель, `rev`, даты) сохраняются, `texture` получает `MIGRATED_TEXTURE`;
 * запись разбирается с той же терпимостью к legacy-геометрии 0.5, что и
 * чтение с диска. Не-v6, v7-форма пути в v6-записи, `arc`, `matrix`,
 * `texture`, `token.groupId` и битое содержимое дают `null` (без исключений).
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
 * Мягко поднять сцену v7 до v10 цепочкой v7→v8→v9→v10: поля v7 (`arc`,
 * `path` L/C/A, `groupId`, порталы, токены, инициатива, `rev`, даты)
 * валидируются и переносятся без изменений, `matrix` остаётся
 * отсутствующей, `texture` получает `MIGRATED_TEXTURE`. Любой `matrix`,
 * `texture` или `token.groupId` во входе даёт `null`: v7-запись их не
 * содержала, и тихая потеря трансформации/выбора фактуры/появление чужой
 * группы недопустимы. `lenientGeometry` действует только по явной опции:
 * чтение с диска (`normalizeSceneRecord`) передаёт `true`, строгий импорт —
 * нет.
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
 * Мягко поднять сцену v8 до v10 цепочкой v8→v9→v10: поля v8 (matrix/мир,
 * локальная геометрия v7, порталы, токены, инициатива, группа, родитель,
 * `rev`, даты) валидируются по v8-правилам и переносятся без изменений,
 * `texture` получает `MIGRATED_TEXTURE`. Любой `texture` или `token.groupId`
 * во входе даёт `null`: v8-запись их не содержала, и тихая потеря/подмена
 * выбора или появление чужой группы недопустимы. `lenientGeometry` действует
 * только по явной опции и, как в v8, не ослабляет матрицу и мировые границы
 * холста.
 */
export function upgradeSceneV8(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
  options: SceneParseOptions = {},
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 8) return null;
  if (hasTextureField(value) || hasTokenGroupId(value)) return null;
  try {
    return parseSceneValue(
      { ...value, v: SCENE_SCHEMA_VERSION, texture: MIGRATED_TEXTURE },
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
 * Мягко поднять сцену v9 до v10: преобразование тождественное — `v: 10`,
 * геометрия, `texture`, `matrix`, группы примитивов, порталы, токены,
 * инициатива и родитель переносятся без изменений. Вход обязан быть
 * валидной v9-записью: `token.groupId` в v9 не существовал и даёт `null`
 * (иначе невалидный старый вход стал бы валидным v10), отсутствие или битая
 * `texture` тоже. `lenientGeometry` действует только по явной опции.
 */
export function upgradeSceneV9(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
  options: SceneParseOptions = {},
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 9) return null;
  if (hasTokenGroupId(value)) return null;
  try {
    return parseSceneValue(
      { ...value, v: SCENE_SCHEMA_VERSION },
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
 * Мягко поднять сцену v5 до v10 цепочкой v5→v6→v8→v10: поля v5 валидны в v6,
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
 * Сцена с диска или `null`; битый файл не роняет список. v9 поднимается
 * `upgradeSceneV9` (тождественно, строго по v9-полям), v8 — `upgradeSceneV8`
 * (строго по v8-полям, мягко по legacy-геометрии 0.5), v7 — `upgradeSceneV7`,
 * v6 — `upgradeSceneV6`, v5 — цепочкой v5→v6→v8→v10; strict v10 разбирается
 * напрямую. v1–v4 и более новые версии дают `null`: старые мигрирует
 * data:upgrade, новые эта сборка не читает.
 */
export function normalizeSceneRecord(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
): SceneRecord | null {
  if (isRecord(value)) {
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
