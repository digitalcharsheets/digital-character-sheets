import { expect, type BrowserContext, type Page } from '@playwright/test';

import {
  KNIFE_ARC_ANGLE_TOLERANCE_DEG,
  KNIFE_ARC_POINT_TOLERANCE,
  KNIFE_BACKGROUND,
  KNIFE_DECOR_SEAM,
  KNIFE_GRID,
  KNIFE_IDS,
  KNIFE_LABELS,
  KNIFE_LINES,
  KNIFE_SCENE_NAME,
  KNIFE_SPLIT_ARCS,
  KNIFE_WINDOW_ARC,
  KNIFE_WINDOW_GAP_CENTER_DEG,
  KNIFE_WINDOW_GAP_LENGTH,
  KNIFE_WINDOW_WALL_PARTS,
  knifeSeedPatch,
  type KnifeArcExpectation,
} from '../support/scene-knife';
import {
  dragSceneKnifeLine,
  openSceneEditorFromGallery,
  openScratchScenesTab,
  seedScratchParty,
} from './editor-helpers';

/**
 * ─── LANDMARK: SCENE KNIFE VISUAL HELPERS ─────────────────────────────────
 * Общая обвязка сценария B для desktop- и tablet-спек: сид сцены «Knife lab»
 * 24×24 с PATCH-фикстурой (круглая стена + заполненный круг + круглая и
 * прямая стены + открытая не-стена), жесты ножа в мировых клетках, проверки
 * DOM-счётчиков и строгая сверка сохранённой геометрии через API.
 *
 * Геометрия результата проверяется по сохранённой сцене (GET): только сервер
 * знает `closed`/`start`/`end`/`groupId`; DOM подтверждает, что редактор
 * отрисовал именно `arc`/`polyline`, без `polygon`/`path`. Точная геометрия
 * ножа покрыта unit-тестами `scene-knife-*`; здесь — сквозной путь и эталоны.
 */

export interface KnifeScratch {
  partyId: string;
  sceneId: string;
}

/** Число примитивов в исходной фикстуре «Knife lab». */
const KNIFE_SEED_COUNT = 5;

/** Число примитивов после Split: 4 дуги + нижняя стена + две прямые. */
const KNIFE_AFTER_SPLIT_COUNT = 7;

/** Число примитивов после Window: 5 дуг + 2 части прямой + не-стена. */
export const KNIFE_AFTER_WINDOW_COUNT = 8;

export interface KnifeDomCounts {
  arcs: number;
  polylines: number;
  ellipses: number;
}

/** Исходная фикстура: 3 эллипса (две верхние стены/заливка + арка окна) и 2 прямые. */
export const KNIFE_DOM_SEED: KnifeDomCounts = {
  arcs: 0,
  polylines: 2,
  ellipses: 3,
};

/** После Split: 4 дуги (2 открытые стены + 2 закрытые заливки) и 3 целых фигуры. */
export const KNIFE_DOM_AFTER_SPLIT: KnifeDomCounts = {
  arcs: 4,
  polylines: 2,
  ellipses: 1,
};

/** После Window: 5 дуг (4 от Split + C-дуга окна), 3 polyline, эллипсов нет. */
export const KNIFE_DOM_AFTER_WINDOW: KnifeDomCounts = {
  arcs: 5,
  polylines: 3,
  ellipses: 0,
};

/** Временный стол сценария B: сцена «Knife lab» 24×24 и PATCH её примитивов. */
export async function seedKnifeParty(
  page: Page,
  context: BrowserContext,
): Promise<KnifeScratch> {
  const scratch = await seedScratchParty(page, context, {
    name: 'Knife scratch',
    chapters: ['Chapter One'],
    standalone: [
      {
        name: KNIFE_SCENE_NAME,
        chapter: 0,
        grid: KNIFE_GRID,
        background: KNIFE_BACKGROUND,
      },
    ],
  });
  const sceneId = scratch.sceneIds[KNIFE_SCENE_NAME];
  expect(sceneId, 'сцена ножа создана').toBeTruthy();
  const response = await page.request.patch(
    `/api/parties/${scratch.partyId}/scenes/${sceneId}`,
    { headers: { 'If-Match': '*' }, data: knifeSeedPatch() },
  );
  expect(response.status(), 'PATCH фикстуры ножа').toBe(200);
  return { partyId: scratch.partyId, sceneId };
}

/** Открыть вкладку сцен и редактор «Knife lab»; дождаться пяти фигур. */
export async function openKnifeEditor(
  page: Page,
  scratch: KnifeScratch,
): Promise<void> {
  await openScratchScenesTab(page, scratch.partyId);
  await openKnifeEditorFromGallery(page);
}

/**
 * Открыть редактор «Knife lab» из уже показанной галереи (повторное открытие
 * после F5) и дождаться загрузки ожидаемого числа примитивов: у исходной
 * фикстуры их пять, после сохранённого Split — семь, после Window — восемь.
 */
export async function openKnifeEditorFromGallery(
  page: Page,
  expectedPrimitives: number = KNIFE_SEED_COUNT,
): Promise<void> {
  await openSceneEditorFromGallery(page, KNIFE_SCENE_NAME);
  await expect(page.locator('[data-primitive-kind]')).toHaveCount(
    expectedPrimitives,
  );
}

/** Включить нож в режиме Split и проверить вторую строку тулбара. */
export async function selectKnifeSplit(page: Page): Promise<void> {
  await page.getByTestId('scene-tool-knife').click();
  await expect(page.getByTestId('scene-knife-mode-split')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('scene-knife-mode-window')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByTestId('scene-knife-hint')).toContainText(
    'Drag the knife across shapes',
  );
  await expect(page.locator('[data-testid="scene-canvas"]')).toHaveClass(
    /cursor-crosshair/,
  );
}

/** Переключить нож в Window с заданной шириной проёма (по умолчанию 2). */
export async function selectKnifeWindow(
  page: Page,
  size: 1 | 2 = 2,
): Promise<void> {
  await page.getByTestId('scene-knife-mode-window').click();
  await expect(page.getByTestId('scene-knife-mode-window')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('scene-knife-mode-split')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByTestId('scene-knife-window-size')).toContainText(
    'Opening (cells)',
  );
  await page.getByTestId(`scene-knife-window-${size}`).click();
  await expect(page.getByTestId(`scene-knife-window-${size}`)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('scene-knife-hint')).toContainText(
    'Drag the knife across a wall to cut an opening',
  );
}

/**
 * Снять выделение после разреза: новые части становятся выделением, а нож
 * режет выбранные фигуры вместо пересечённых, поэтому перед следующим жестом
 * выделение обязано быть пустым. Esc с активным ножом снимает выделение и не
 * закрывает редактор.
 */
export async function clearKnifeSelection(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('primitive-selection')).toHaveCount(0);
  await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
}

/** Split горизонталью y=7 через оба верхних круга. */
export async function knifeSplitBothRounds(page: Page): Promise<void> {
  await dragSceneKnifeLine(
    page,
    KNIFE_GRID,
    KNIFE_LINES.split.from,
    KNIFE_LINES.split.to,
  );
}

/** Window 2 клетки в круглую стену (7,18): одно пересечение слева. */
export async function knifeWindowArch(page: Page): Promise<void> {
  await dragSceneKnifeLine(
    page,
    KNIFE_GRID,
    KNIFE_LINES.windowArch.from,
    KNIFE_LINES.windowArch.to,
  );
}

/** Window 2 клетки поперёк прямой стены [(14,18)…(22,18)] в x=18. */
export async function knifeWindowWall(page: Page): Promise<void> {
  await dragSceneKnifeLine(
    page,
    KNIFE_GRID,
    KNIFE_LINES.windowWall.from,
    KNIFE_LINES.windowWall.to,
  );
}

/** Промах «Окна» по открытой не-стене `decorSeam`: только тост, без разреза. */
export async function knifeMissDecorSeam(page: Page): Promise<void> {
  await dragSceneKnifeLine(
    page,
    KNIFE_GRID,
    KNIFE_LINES.decorMiss.from,
    KNIFE_LINES.decorMiss.to,
  );
}

/** Счётчики примитивов на канвасе: типы по факту рендера `SceneSvg`. */
export async function expectKnifeDomCounts(
  page: Page,
  counts: KnifeDomCounts,
): Promise<void> {
  await expect(page.locator('[data-primitive-kind="arc"]')).toHaveCount(
    counts.arcs,
  );
  await expect(page.locator('[data-primitive-kind="polyline"]')).toHaveCount(
    counts.polylines,
  );
  await expect(page.locator('[data-primitive-kind="ellipse"]')).toHaveCount(
    counts.ellipses,
  );
  await expect(page.locator('[data-primitive-kind="polygon"]')).toHaveCount(0);
  await expect(page.locator('[data-primitive-kind="path"]')).toHaveCount(0);
  await expect(page.locator('[data-primitive-kind]')).toHaveCount(
    counts.arcs + counts.polylines + counts.ellipses,
  );
}

// ─── Сохранённая геометрия (строгий разбор сервера) ─────────────────────────

interface SavedPrimitive {
  id: string;
  kind: string;
  role?: string;
  opacity?: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
  width?: number;
  closed?: boolean;
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  start?: number;
  end?: number;
  points?: Array<{ x: number; y: number }>;
}

interface SavedArc {
  id: string;
  kind: 'arc';
  role: string;
  opacity: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
  width?: number;
  closed: boolean;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  start: number;
  end: number;
}

interface SavedPolyline {
  id: string;
  kind: 'polyline';
  role: string;
  opacity: number;
  label?: string;
  width?: number;
  points: Array<{ x: number; y: number }>;
}

export interface SavedKnifeScene {
  rev: number;
  primitives: SavedPrimitive[];
}

function isArc(primitive: SavedPrimitive): primitive is SavedArc {
  return primitive.kind === 'arc';
}

function isPolyline(primitive: SavedPrimitive): primitive is SavedPolyline {
  return primitive.kind === 'polyline';
}

/** Прочитать сохранённую сцену ножа (строгий ответ сервера). */
export async function readKnifeScene(
  page: Page,
  scratch: KnifeScratch,
): Promise<SavedKnifeScene> {
  const response = await page.request.get(
    `/api/parties/${scratch.partyId}/scenes/${scratch.sceneId}`,
  );
  expect(response.status(), 'GET сцены ножа').toBe(200);
  return ((await response.json()) as { scene: SavedKnifeScene }).scene;
}

function expectUniquePrimitiveIds(scene: SavedKnifeScene): void {
  const ids = scene.primitives.map((primitive) => primitive.id);
  expect(new Set(ids).size, 'id примитивов уникальны').toBe(ids.length);
}

function normalizeDeg(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

function angularDistanceDeg(left: number, right: number): number {
  const diff = Math.abs(normalizeDeg(left) - normalizeDeg(right));
  return Math.min(diff, 360 - diff);
}

/** Середина дуги по углу: (start + end) / 2; для полукругов 90° и 270°. */
function arcMidDeg(arc: SavedArc): number {
  return normalizeDeg((arc.start + arc.end) / 2);
}

function arcSweepDeg(arc: SavedArc): number {
  return arc.end - arc.start;
}

/** Точка на эллипсе дуги при заданном угле (0° = +X, по часовой в экране). */
function arcPoint(
  arc: Pick<SavedArc, 'cx' | 'cy' | 'rx' | 'ry'>,
  angleDeg: number,
): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: arc.cx + arc.rx * Math.cos(rad),
    y: arc.cy + arc.ry * Math.sin(rad),
  };
}

function expectPointNear(
  label: string,
  actual: { x: number; y: number },
  expected: { x: number; y: number },
  tolerance: number,
): void {
  expect(
    Math.hypot(actual.x - expected.x, actual.y - expected.y),
    `${label}: отклонение от (${expected.x}, ${expected.y})`,
  ).toBeLessThanOrEqual(tolerance);
}

function findArcByMid(
  arcs: SavedArc[],
  expected: KnifeArcExpectation,
): SavedArc | undefined {
  return arcs.find(
    (arc) =>
      Math.abs(arc.cx - expected.cx) < 1e-6 &&
      Math.abs(arc.cy - expected.cy) < 1e-6 &&
      angularDistanceDeg(arcMidDeg(arc), expected.midDeg) <=
        KNIFE_ARC_ANGLE_TOLERANCE_DEG,
  );
}

/**
 * Сверка дуги: тип/центр/радиусы/стиль/подпись — точно, а угол середины и
 * свип — с допуском жеста. `expectedSweepDeg`: 180 у полукругов Split и
 * 360 минус угол проёма у C-дуги Window.
 */
function expectArcMatches(
  actual: SavedArc,
  expected: KnifeArcExpectation,
  expectedSweepDeg: number,
): void {
  expect(actual.kind).toBe('arc');
  expect(actual.cx, 'cx дуги').toBeCloseTo(expected.cx, 6);
  expect(actual.cy, 'cy дуги').toBeCloseTo(expected.cy, 6);
  expect(actual.rx, 'rx дуги').toBeCloseTo(expected.rx, 6);
  expect(actual.ry, 'ry дуги').toBeCloseTo(expected.ry, 6);
  expect(actual.start, 'start дуги в 0…360').toBeGreaterThanOrEqual(0);
  expect(actual.start, 'start дуги в 0…360').toBeLessThan(360);
  expect(actual.end, 'end > start').toBeGreaterThan(actual.start);
  expect(actual.end, 'end < start + 360').toBeLessThan(actual.start + 360);
  expect(
    angularDistanceDeg(arcMidDeg(actual), expected.midDeg),
    `середина дуги ${expected.cx},${expected.cy} (ожидается ${expected.midDeg}°)`,
  ).toBeLessThanOrEqual(KNIFE_ARC_ANGLE_TOLERANCE_DEG);
  expect(
    Math.abs(arcSweepDeg(actual) - expectedSweepDeg),
    `свип дуги ${expected.cx},${expected.cy} (ожидается ${expectedSweepDeg}°)`,
  ).toBeLessThanOrEqual(KNIFE_ARC_ANGLE_TOLERANCE_DEG);
  expect(actual.closed, 'closed дуги').toBe(expected.closed);
  expect(actual.role, 'роль дуги').toBe(expected.role);
  expect(actual.opacity, 'opacity дуги').toBeCloseTo(expected.opacity, 6);
  // Ширина есть только у открытой дуги; у закрытой `width` запрещён моделью.
  expect(actual.width, 'width дуги').toBe(expected.width);
  expect(actual.dash, 'dash дуги').toBe(expected.dash);
  expect(actual.dashSpacing, 'dashSpacing дуги').toBe(expected.dashSpacing);
  expect(actual.groupId, 'groupId дуги').toBe(expected.groupId);
}

/** Сверка двух полукругов Split: стиль, полукруглость, общие точки реза. */
function expectSplitCircle(
  arcs: SavedArc[],
  bottom: KnifeArcExpectation,
  top: KnifeArcExpectation,
  sourceLabel: string,
): void {
  const bottomArc = findArcByMid(arcs, bottom);
  const topArc = findArcByMid(arcs, top);
  expect(
    bottomArc,
    `нижний полукруг (${bottom.cx},${bottom.cy})`,
  ).toBeDefined();
  expect(topArc, `верхний полукруг (${top.cx},${top.cy})`).toBeDefined();
  expectArcMatches(bottomArc!, bottom, 180);
  expectArcMatches(topArc!, top, 180);

  // Подпись — ровно у одной из двух частей и именно у длинной (при равных
  // половинах — у первой, нижней): субпиксельный сдвиг линии меняет, какая
  // половина длиннее, поэтому сравниваем свипы, а не сторону.
  const labels = [bottomArc!.label, topArc!.label].filter(
    (label): label is string => label !== undefined,
  );
  expect(labels, `подпись «${sourceLabel}» ровно у одной части`).toEqual([
    sourceLabel,
  ]);
  const bottomSweep = arcSweepDeg(bottomArc!);
  const topSweep = arcSweepDeg(topArc!);
  const labeledArc = bottomSweep >= topSweep ? bottomArc! : topArc!;
  expect(labeledArc.label, `подпись «${sourceLabel}» у большей части`).toBe(
    sourceLabel,
  );

  // Дуги сходятся в двух общих точках реза; каждая лежит на окружности и на
  // горизонтали y ≈ cy (линия идёт через центр), поэтому дуги — ровные
  // полукруги без «волн» и ступенек.
  const bottomStart = arcPoint(bottomArc!, bottomArc!.start);
  const bottomEnd = arcPoint(bottomArc!, bottomArc!.end);
  const topStart = arcPoint(topArc!, topArc!.start);
  const topEnd = arcPoint(topArc!, topArc!.end);
  expectPointNear('общая точка реза (слева)', bottomEnd, topStart, 1e-6);
  expectPointNear('общая точка реза (справа)', bottomStart, topEnd, 1e-6);
  for (const [label, point] of [
    ['левая точка реза', bottomEnd],
    ['правая точка реза', bottomStart],
  ] as const) {
    expect(
      Math.hypot(point.x - bottom.cx, point.y - bottom.cy),
      `${label}: на окружности радиуса ${bottom.rx}`,
    ).toBeCloseTo(bottom.rx, 5);
    expect(
      Math.abs(point.y - bottom.cy),
      `${label}: линия реза горизонтальна (y ≈ ${bottom.cy})`,
    ).toBeLessThanOrEqual(KNIFE_ARC_POINT_TOLERANCE);
    expect(
      Math.abs(Math.abs(point.x - bottom.cx) - bottom.rx),
      `${label}: x ≈ cx ± r`,
    ).toBeLessThanOrEqual(KNIFE_ARC_POINT_TOLERANCE);
  }
}

function expectSplitArcsUnchanged(arcs: SavedArc[]): void {
  expectSplitCircle(
    arcs,
    KNIFE_SPLIT_ARCS.wallBottom,
    KNIFE_SPLIT_ARCS.wallTop,
    KNIFE_LABELS.roundWall,
  );
  expectSplitCircle(
    arcs,
    KNIFE_SPLIT_ARCS.floorBottom,
    KNIFE_SPLIT_ARCS.floorTop,
    KNIFE_LABELS.roundFloor,
  );
}

/**
 * Строгая сверка сцены после Split: 4 дуги (стена — открытые без крышек,
 * заливка — закрытые с хордой), подписи/роли/толщина/группа сохранены, дуги
 * ровные полукруги без `polygon`/`path`; нижняя стена и прямые не тронуты.
 */
export function expectKnifeSplitSaved(scene: SavedKnifeScene): void {
  expect(scene.primitives, 'примитивов после Split').toHaveLength(
    KNIFE_AFTER_SPLIT_COUNT,
  );
  expectUniquePrimitiveIds(scene);
  expect(
    scene.primitives.filter(
      (primitive) => primitive.kind === 'polygon' || primitive.kind === 'path',
    ),
    'ступенчатых polygon/path после Split нет',
  ).toEqual([]);
  const arcs = scene.primitives.filter(isArc);
  expect(arcs, 'дуг после Split').toHaveLength(4);
  expectSplitArcsUnchanged(arcs);
  expect(
    scene.primitives
      .filter((primitive) => primitive.kind === 'ellipse')
      .map((primitive) => primitive.id),
    'нетронутый эллипс — только нижняя круглая стена',
  ).toEqual([KNIFE_IDS.windowArch]);
  expect(
    scene.primitives
      .filter((primitive) => primitive.kind === 'polyline')
      .map((primitive) => primitive.id)
      .sort(),
    'прямые стены не тронуты',
  ).toEqual([KNIFE_IDS.decorSeam, KNIFE_IDS.straightWall].sort());
}

/**
 * Строгая сверка C-образной дуги Window: одна открытая дуга вокруг (7,18)
 * r=3 с проёмом ровно 2 клетки по дуге слева; концы — на окружности у
 * (4.167, 17.017) и (4.167, 18.983), середина дуги справа (0°).
 */
function expectWindowArc(arcs: SavedArc[]): void {
  const expected = KNIFE_WINDOW_ARC;
  const matches = arcs.filter(
    (arc) =>
      Math.abs(arc.cx - expected.cx) < 1e-6 &&
      Math.abs(arc.cy - expected.cy) < 1e-6,
  );
  expect(matches, 'C-образная дуга окна').toHaveLength(1);
  const arc = matches[0]!;
  expect(arc.label, 'подпись C-дуги').toBe(expected.label);
  const gapDeg = (KNIFE_WINDOW_GAP_LENGTH / expected.rx) * (180 / Math.PI);
  expectArcMatches(arc, expected, 360 - gapDeg);

  // Длина проёма = длина удалённой дуги; она не зависит от сдвига линии реза.
  const removedDeg = 360 - arcSweepDeg(arc);
  const removedLength = (removedDeg * Math.PI * expected.rx) / 180;
  expect(removedLength, 'длина проёма по дуге, клеток').toBeCloseTo(
    KNIFE_WINDOW_GAP_LENGTH,
    3,
  );
  // Проём слева (около 180°), дуга проходит через правую точку (0°).
  const gapCenter = normalizeDeg((arc.start + arc.end) / 2 + 180);
  expect(
    angularDistanceDeg(gapCenter, KNIFE_WINDOW_GAP_CENTER_DEG),
    'центр проёма слева',
  ).toBeLessThanOrEqual(KNIFE_ARC_ANGLE_TOLERANCE_DEG);
  expect(arc.start, 'дуга проходит через 0° (правую точку)').toBeLessThan(360);
  expect(arc.end, 'дуга проходит через 0° (правую точку)').toBeGreaterThan(360);

  // Концы — ровно на окружности; лежат по обе стороны от оси X, на левой
  // стороне: C-образная дуга с разрывом слева, а не полукруг и не полигон.
  const halfGapRad = KNIFE_WINDOW_GAP_LENGTH / 2 / expected.rx;
  const edgeX = expected.cx - expected.rx * Math.cos(halfGapRad);
  const edgeY = expected.ry * Math.sin(halfGapRad);
  const from = arcPoint(arc, arc.start);
  const to = arcPoint(arc, arc.end);
  for (const [label, point, sign] of [
    ['начало дуги', from, -1],
    ['конец дуги', to, 1],
  ] as const) {
    expect(
      Math.hypot(point.x - expected.cx, point.y - expected.cy),
      `${label}: на окружности радиуса ${expected.rx}`,
    ).toBeCloseTo(expected.rx, 5);
    expect(
      point.x,
      `${label}: слева от центра (C-образный проём)`,
    ).toBeLessThan(expected.cx);
    expectPointNear(
      label,
      point,
      { x: edgeX, y: expected.cy + sign * edgeY },
      KNIFE_ARC_POINT_TOLERANCE,
    );
  }
}

/**
 * Строгая сверка сцены после Window: дуги Split целы, круглая стена стала
 * одной открытой C-образной дугой с проёмом ровно 2 клетки по дуге, прямая
 * стена — двумя открытыми частями, не-стена `decorSeam` не изменилась.
 */
export function expectKnifeWindowSaved(scene: SavedKnifeScene): void {
  expect(scene.primitives, 'примитивов после Window').toHaveLength(
    KNIFE_AFTER_WINDOW_COUNT,
  );
  expectUniquePrimitiveIds(scene);
  expect(
    scene.primitives.filter(
      (primitive) => primitive.kind === 'polygon' || primitive.kind === 'path',
    ),
    'ступенчатых polygon/path после Window нет',
  ).toEqual([]);
  expect(
    scene.primitives.filter((primitive) => primitive.kind === 'ellipse'),
    'круглая стена-эллипс заменена дугой',
  ).toEqual([]);

  const arcs = scene.primitives.filter(isArc);
  expect(arcs, 'дуг после Window').toHaveLength(5);
  expectSplitArcsUnchanged(arcs);
  expectWindowArc(arcs);

  // Прямая стена: две открытые части, подпись у первой (равные длины).
  const wallParts = scene.primitives
    .filter(isPolyline)
    .filter((part) => part.role === 'wall');
  expect(wallParts, 'частей прямой стены').toHaveLength(2);
  const actualParts = [...wallParts].sort(
    (left, right) => (left.points[0]?.x ?? 0) - (right.points[0]?.x ?? 0),
  );
  const expectedParts = [...KNIFE_WINDOW_WALL_PARTS].sort(
    (left, right) => (left.points[0]?.x ?? 0) - (right.points[0]?.x ?? 0),
  );
  for (const [index, expected] of expectedParts.entries()) {
    const part = actualParts[index]!;
    expect(part.kind, `часть ${index}: kind`).toBe(expected.kind);
    expect(part.role, `часть ${index}: role`).toBe(expected.role);
    expect(part.points, `часть ${index}: точки`).toEqual(expected.points);
    expect(part.width, `часть ${index}: толщина`).toBe(expected.width);
    expect(part.opacity, `часть ${index}: opacity`).toBe(expected.opacity);
    expect(part.label, `часть ${index}: подпись`).toBe(expected.label);
  }

  // Открытая не-стена не изменилась и не стала частью проёма.
  const decor = scene.primitives
    .filter(isPolyline)
    .filter((primitive) => primitive.role === 'decor');
  expect(decor, 'открытая не-стена').toHaveLength(1);
  expect(decor[0]).toMatchObject({
    id: KNIFE_DECOR_SEAM.id,
    kind: KNIFE_DECOR_SEAM.kind,
    role: KNIFE_DECOR_SEAM.role,
    opacity: KNIFE_DECOR_SEAM.opacity,
    label: KNIFE_DECOR_SEAM.label,
    points: KNIFE_DECOR_SEAM.points,
  });
}
