import {
  ARC_SAMPLE_CAP,
  arcStepsForSweep,
  CUBIC_SAMPLE_CAP,
  DIORAMA_ISO_MAX_SCALE,
  ELLIPSE_SAMPLE_CAP,
  ellipseStepsForRadius,
  SILHOUETTE_TOLERANCE_PX,
  toleranceCellsForScreen,
  WALL_ELLIPSE_SAMPLE_CAP,
  type SampleCap,
} from './curve-sampling';

/**
 * ─── LANDMARK: SCENE LOD ──────────────────────────────────────────────────
 * Политики LOD для трёх мест, где геометрия уплотняется в ломаную:
 * диорама (реальные обходы пола, стен и кривых), хит-тест/сэмплинг плоской
 * карты и таргетинг ножа по старым эллипсам. Данные `arc`/`path`/`matrix`
 * не меняются — это только выбор числа сэмплов.
 *
 * Профиль задаёт допуск силуэта (экранные px), масштаб проекции и потолки
 * шагов. Допуск один — 0.35 px из решения 0.3–0.4 px; различаются масштаб
 * (изометрия растягивает мир до √1.5) и потолки (стена-эллипс дороже пола).
 * Детерминизм: профиль — константы, потолки — чистые функции геометрии.
 */

export interface LodProfile {
  /** Допуск стрелки силуэта, экранные пиксели viewBox. */
  readonly tolerancePx: number;
  /** Максимальное растяжение проекции мира: 1 у плоской карты, √1.5 у изометрии. */
  readonly projectionScale: number;
  readonly ellipse: SampleCap;
  readonly wallEllipse: SampleCap;
  readonly arc: SampleCap;
  readonly cubic: SampleCap;
}

/** Плоская карта и хит-тест: 1 клетка = 40 px, изометрии нет. */
export const FLAT_LOD: LodProfile = {
  tolerancePx: SILHOUETTE_TOLERANCE_PX,
  projectionScale: 1,
  ellipse: ELLIPSE_SAMPLE_CAP,
  wallEllipse: WALL_ELLIPSE_SAMPLE_CAP,
  arc: ARC_SAMPLE_CAP,
  cubic: CUBIC_SAMPLE_CAP,
};

/** Диорама: тот же допуск, но с поправкой на растяжение изометрии. */
export const DIORAMA_LOD: LodProfile = {
  tolerancePx: SILHOUETTE_TOLERANCE_PX,
  projectionScale: DIORAMA_ISO_MAX_SCALE,
  ellipse: ELLIPSE_SAMPLE_CAP,
  wallEllipse: WALL_ELLIPSE_SAMPLE_CAP,
  arc: ARC_SAMPLE_CAP,
  cubic: CUBIC_SAMPLE_CAP,
};

/** Хит-тест и сэмплинг плоской карты: тот же профиль, что у плоской карты. */
export const HIT_LOD: LodProfile = FLAT_LOD;

/**
 * Таргетинг ножа по старым эллипсам (полигональная аппроксимация только для
 * выбора цели). Допуск грубее рендера (0.5 px): цель выбирается с запасом
 * клика, зато маленький эллипс не платит 32 сегментами. Потолок 32 — не
 * хуже прежней аппроксимации `ELLIPSE_SEGMENTS`; CSG и нож-результат
 * остаются на прежнем 32-угольнике (`primitivePolygon` по умолчанию).
 */
export const KNIFE_TARGET_LOD: LodProfile = {
  tolerancePx: 0.5,
  projectionScale: 1,
  ellipse: { min: 8, max: 32 },
  wallEllipse: { min: 8, max: 32 },
  arc: ARC_SAMPLE_CAP,
  cubic: CUBIC_SAMPLE_CAP,
};

/**
 * Общий потолок шагов эллипсов-стен на сцену. 100 типичных стен-эллипсов
 * укладываются в адаптивные 2–3 тыс. шагов; бюджет начинает резать только
 * плотные стеновые сцены (≈ 150+ эллипсов), чтобы экструзия не взорвала
 * разметку. Бюджет детерминирован: от него зависит только число эллипсов
 * с ролью `wall` в сцене, а не порядок вызовов.
 */
export const DIORAMA_WALL_ELLIPSE_STEP_BUDGET = 4096;

/** Сколько эллипсов-стен в сцене (для общего потолка шагов). */
export function countWallEllipses(
  primitives: ReadonlyArray<{ kind: string; role?: string }>,
): number {
  let count = 0;
  for (const primitive of primitives) {
    if (primitive.kind === 'ellipse' && primitive.role === 'wall') count += 1;
  }
  return count;
}

/**
 * Адаптивный потолок шагов одного эллипса-стены: `min(профильный потолок,
 * floor(бюджет / число стен-эллипсов))`, но не ниже пола. При 100 стенах
 * потолок 40 (для большинства размеров не срабатывает), при 300 — 13.
 */
export function wallEllipseStepCap(
  wallEllipseCount: number,
  profile: LodProfile = DIORAMA_LOD,
): number {
  if (!(wallEllipseCount > 0)) return profile.wallEllipse.max;
  const budgetCap = Math.floor(
    DIORAMA_WALL_ELLIPSE_STEP_BUDGET / wallEllipseCount,
  );
  return Math.max(
    profile.wallEllipse.min,
    Math.min(profile.wallEllipse.max, budgetCap),
  );
}

/** Шаги эллипса в профиле: пол/декор или стена (свой потолок). */
export function ellipseStepsForProfile(
  rx: number,
  ry: number,
  options: {
    profile?: LodProfile;
    wall?: boolean;
    /** Дополнительный потолок сцены (например, `wallEllipseStepCap`). */
    maxSteps?: number;
  } = {},
): number {
  const profile = options.profile ?? DIORAMA_LOD;
  const cap = options.wall ? profile.wallEllipse : profile.ellipse;
  const effectiveCap: SampleCap =
    options.maxSteps === undefined
      ? cap
      : {
          min: Math.min(cap.min, options.maxSteps),
          max: Math.max(cap.min, Math.min(cap.max, options.maxSteps)),
        };
  return ellipseStepsForRadius(rx, ry, {
    tolerancePx: profile.tolerancePx,
    projectionScale: profile.projectionScale,
    cap: effectiveCap,
  });
}

/** Шаги дуги в профиле (угол `sweep` в радианах). */
export function arcStepsForProfile(
  rx: number,
  ry: number,
  sweepRadians: number,
  profile: LodProfile = DIORAMA_LOD,
): number {
  return arcStepsForSweep(rx, ry, sweepRadians, {
    tolerancePx: profile.tolerancePx,
    projectionScale: profile.projectionScale,
    cap: profile.arc,
  });
}

/** Допуск уплотнения кривых диорамы в клетках мира (экранный допуск / масштаб). */
export function dioramaCurveToleranceCells(
  profile: LodProfile = DIORAMA_LOD,
): number {
  return toleranceCellsForScreen(profile.tolerancePx, profile.projectionScale);
}

/**
 * Допуск уплотнения для хит-теста и сэмплинга плоской карты в клетках:
 * 0.35 px / 40 px = 0.00875 клетки. Прежний 1e-3 давал 0.04 px — в 8 раз
 * точнее, чем нужно для выбора с допуском 0.25 клетки (10 px).
 */
export function hitFlattenToleranceCells(
  profile: LodProfile = HIT_LOD,
): number {
  return toleranceCellsForScreen(profile.tolerancePx, profile.projectionScale);
}

/** Шаги эллипса для таргетинга ножа (старые эллипсы, только выбор цели). */
export function knifeTargetEllipseSteps(rx: number, ry: number): number {
  return ellipseStepsForProfile(rx, ry, {
    profile: KNIFE_TARGET_LOD,
    wall: false,
  });
}
