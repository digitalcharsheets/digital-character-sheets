/**
 * ─── LANDMARK: SCENE UPGRADE ──────────────────────────────────────────────
 * Ленивое чтение старых записей: v7 → v8 (поля v7 без изменений, `matrix`
 * не появляется), v6 → v8 (v6-путь через Catmull-Rom → C-контур), v5 → v6 →
 * v8. Строгий разбор живёт в `parse.ts`; здесь только цепочки апгрейда и
 * `normalizeSceneRecord` — так основной валидатор не переваливает бюджет
 * строк, а апгрейд не импортирует модуль, который его реэкспортирует.
 */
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
 * Мягко поднять сцену v6 до v8: v6-путь конвертируется в контур C-сегментов,
 * остальные примитивы и поля сцены (порталы, токены, инициатива, группа,
 * родитель, `rev`, даты) сохраняются; запись разбирается с той же
 * терпимостью к legacy-геометрии 0.5, что и чтение с диска. Не-v6, v7-форма
 * пути в v6-записи, `arc`, `matrix` и битое содержимое дают `null` (без
 * исключений).
 */
export function upgradeSceneV6(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 6) return null;
  if (!Array.isArray(value.primitives)) return null;
  if (hasMatrixField(value)) return null;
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
  try {
    return parseSceneValue(
      { ...value, v: SCENE_SCHEMA_VERSION, primitives },
      memberIds,
      false,
      { lenientGeometry: true },
    );
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}

/**
 * Мягко поднять сцену v7 до v8: поля v7 (`arc`, `path` L/C/A, `groupId`,
 * порталы, токены, инициатива, `rev`, даты) валидируются и переносятся без
 * изменений, `matrix` остаётся отсутствующей. Любой `matrix` во входе
 * (примитивы, метки, токены, порталы, сама запись) даёт `null`: v7-запись
 * матрицы не содержала, и тихая потеря трансформации недопустима.
 * `lenientGeometry` действует только по явной опции: чтение с диска
 * (`normalizeSceneRecord`) передаёт `true`, строгий импорт — нет.
 */
export function upgradeSceneV7(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
  options: SceneParseOptions = {},
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 7) return null;
  if (hasMatrixField(value)) return null;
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
 * Мягко поднять сцену v5 до v8 цепочкой v5→v6→v8: поля v5 валидны в v6,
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
 * Сцена с диска или `null`; битый файл не роняет список. v7 читается строго
 * по структуре, но мягко по legacy-геометрии 0.5 (`upgradeSceneV7`), v6
 * поднимается `upgradeSceneV6`, v5 — цепочкой v5→v6→v8. v1–v4 и более новые
 * версии дают `null`: старые мигрирует data:upgrade, новые эта сборка не
 * читает.
 */
export function normalizeSceneRecord(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
): SceneRecord | null {
  if (isRecord(value)) {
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
