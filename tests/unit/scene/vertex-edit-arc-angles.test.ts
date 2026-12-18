import { describe, expect, it } from 'vitest';

import {
  describeVertexHandles,
  moveVertexHandle,
  normalizeVertexArcAngles,
  setPathArcFlags,
  VERTEX_ARC_MIN_SWEEP_DEGREES,
  type SceneArcPrimitive,
  type SceneRecord,
} from '@/lib/scene';

import { sceneWith } from '@tests/support/curve-ops-shapes';
import {
  arcPrimitive,
  ROTATE_30,
  SCALE_NONUNIFORM,
} from '@tests/support/scene-affine-fixtures';
import {
  expectPointClose,
  expectStrictVertexScene,
  handleOf,
  primitiveOf,
} from '@tests/support/vertex-edit-shapes';

/**
 * `arc` в vertex editing, часть 2: концы дуги и нормализация углов
 * (направление/closed/width), `matrix` v8, неподдерживаемые операции.
 * Дескриптор и центр/радиусы — в `vertex-edit-arc.test.ts`.
 */

function arcOf(record: SceneRecord, id: string): SceneArcPrimitive {
  const primitive = primitiveOf(record, id);
  if (primitive.kind !== 'arc') throw new Error('expected arc');
  return primitive;
}

function worldPoint(
  angleDegrees: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
) {
  const angle = (angleDegrees * Math.PI) / 180;
  return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
}

describe('концы дуги: углы, направление, нормализация', () => {
  function halfArc(): SceneArcPrimitive {
    return arcPrimitive({
      cx: 10,
      cy: 8,
      rx: 5,
      ry: 4,
      start: 30,
      end: 120,
      closed: false,
      width: 0.5,
    });
  }

  it('конец двигается по углу; обход остаётся положительным, start фиксирован', () => {
    const shape = halfArc();
    const source = sceneWith(shape);
    const moved = moveVertexHandle(
      source,
      shape.id,
      'arc:end',
      worldPoint(200, 10, 8, 5, 4),
    );
    const result = arcOf(moved, shape.id);
    expect(result.start).toBe(30);
    expect(result.end).toBeCloseTo(200, 6);
    expect(result).toMatchObject({ rx: 5, ry: 4, width: 0.5 });
    expectStrictVertexScene(moved);

    // Конец ушёл «назад» за start (10° < 30°): дуга становится длинной (340°),
    // направление не меняется.
    const wrapped = moveVertexHandle(
      source,
      shape.id,
      'arc:end',
      worldPoint(10, 10, 8, 5, 4),
    );
    const wrappedArc = arcOf(wrapped, shape.id);
    expect(wrappedArc.start).toBe(30);
    expect(wrappedArc.end).toBeCloseTo(370, 6);
    expect(wrappedArc.end - wrappedArc.start).toBeCloseTo(340, 6);
    expectStrictVertexScene(wrapped);
  });

  it('конец на start и почти на start: обход в (0; 360), полный оборот не хранится', () => {
    const shape = halfArc();
    const source = sceneWith(shape);
    const onStart = moveVertexHandle(
      source,
      shape.id,
      'arc:end',
      worldPoint(30, 10, 8, 5, 4),
    );
    const onStartArc = arcOf(onStart, shape.id);
    expect(onStartArc.start).toBe(30);
    expect(onStartArc.end - onStartArc.start).toBeCloseTo(
      VERTEX_ARC_MIN_SWEEP_DEGREES,
      9,
    );
    expectStrictVertexScene(onStart);

    const beforeStart = moveVertexHandle(
      source,
      shape.id,
      'arc:end',
      worldPoint(29.9, 10, 8, 5, 4),
    );
    const beforeArc = arcOf(beforeStart, shape.id);
    expect(beforeArc.end - beforeArc.start).toBeCloseTo(359.5, 6);
    expect(beforeArc.end).toBeLessThan(beforeArc.start + 360);
    expectStrictVertexScene(beforeStart);
  });

  it('start двигается по углу, end фиксируется; переход через end даёт длинную дугу', () => {
    const shape = halfArc();
    const source = sceneWith(shape);
    const short = moveVertexHandle(source, shape.id, 'arc:start', {
      x: 10 + 5 * Math.cos((90 * Math.PI) / 180),
      y: 8 + 4 * Math.sin((90 * Math.PI) / 180),
    });
    expect(arcOf(short, shape.id)).toMatchObject({ start: 90, end: 120 });
    expectStrictVertexScene(short);

    const long = moveVertexHandle(source, shape.id, 'arc:start', {
      x: 10 + 5 * Math.cos((150 * Math.PI) / 180),
      y: 8 + 4 * Math.sin((150 * Math.PI) / 180),
    });
    const longArc = arcOf(long, shape.id);
    expect(longArc.start).toBeCloseTo(150, 6);
    expect(longArc.end).toBeCloseTo(480, 6);
    expect(longArc.end - longArc.start).toBeCloseTo(330, 6);
    expectStrictVertexScene(long);

    // start ровно на end: минимальный обход 0.5°, конец сдвигается на него.
    const onEnd = moveVertexHandle(source, shape.id, 'arc:start', {
      x: 10 + 5 * Math.cos((120 * Math.PI) / 180),
      y: 8 + 4 * Math.sin((120 * Math.PI) / 180),
    });
    const onEndArc = arcOf(onEnd, shape.id);
    expect(onEndArc.start).toBe(120);
    expect(onEndArc.end - onEndArc.start).toBeCloseTo(
      VERTEX_ARC_MIN_SWEEP_DEGREES,
      9,
    );
    expectStrictVertexScene(onEnd);
  });

  it('normalizeVertexArcAngles: канон start∈[0;360), обход (0;360), направление положительное', () => {
    expect(normalizeVertexArcAngles(350, 10)).toEqual({ start: 350, end: 370 });
    expect(normalizeVertexArcAngles(10, 350)).toEqual({ start: 10, end: 350 });
    expect(normalizeVertexArcAngles(-30, 30)).toEqual({ start: 330, end: 390 });
    expect(normalizeVertexArcAngles(720, 10)).toEqual({ start: 0, end: 10 });
    expect(normalizeVertexArcAngles(0, -10)).toEqual({ start: 0, end: 350 });
    // Полный оборот/совпавшие углы недопустимы — минимальная дуга.
    expect(normalizeVertexArcAngles(0, 360)).toEqual({ start: 0, end: 0.5 });
    expect(normalizeVertexArcAngles(10, 10)).toEqual({ start: 10, end: 10.5 });
    // Соседний конец «чуть до start» — максимальная допустимая дуга 359.5°.
    expect(normalizeVertexArcAngles(30, 29.9)).toEqual({
      start: 30,
      end: 389.5,
    });
    expect(normalizeVertexArcAngles(0, 360.5)).toEqual({ start: 0, end: 0.5 });
    // 359.9999996° округляется в 0, а не в запрещённые 360.
    expect(normalizeVertexArcAngles(359.9999996, 10)).toEqual({
      start: 0,
      end: 10,
    });
    // Нечисловой ввод не даёт NaN: start → 0, end → start (минимальная дуга).
    expect(normalizeVertexArcAngles(Number.NaN, 90)).toEqual({
      start: 0,
      end: 90,
    });
    expect(normalizeVertexArcAngles(10, Number.NaN)).toEqual({
      start: 10,
      end: 10.5,
    });
  });
});

describe('closed/width сохраняются, matrix v8', () => {
  it('closed-дуга остаётся closed без width; открытая сохраняет width', () => {
    const closed = arcPrimitive({
      cx: 10,
      cy: 8,
      rx: 4,
      ry: 2,
      start: 20,
      end: 160,
      closed: true,
    });
    delete closed.width;
    const source = sceneWith(closed);
    expectStrictVertexScene(source);
    const angle = (250 * Math.PI) / 180;
    const moved = moveVertexHandle(source, closed.id, 'arc:end', {
      x: 10 + 4 * Math.cos(angle),
      y: 8 + 2 * Math.sin(angle),
    });
    const result = arcOf(moved, closed.id);
    expect(result).toMatchObject({ closed: true, start: 20 });
    expect(result.end).toBeCloseTo(250, 6);
    expect('width' in result).toBe(false);
    expectStrictVertexScene(moved);

    const centerMoved = moveVertexHandle(source, closed.id, 'arc:center', {
      x: 9,
      y: 7,
    });
    expect(arcOf(centerMoved, closed.id)).toMatchObject({
      closed: true,
      cx: 9,
      cy: 7,
    });
    expect('width' in arcOf(centerMoved, closed.id)).toBe(false);
    expectStrictVertexScene(centerMoved);

    const open = arcPrimitive({ width: 0.5 });
    const openSource = sceneWith(open);
    const openMoved = moveVertexHandle(openSource, open.id, 'arc:start', {
      x: 12,
      y: 8,
    });
    expect(arcOf(openMoved, open.id)).toMatchObject({
      closed: false,
      width: 0.5,
      start: 0,
    });
    expectStrictVertexScene(openMoved);
  });

  it('под matrix: ручки в мире, drag переводится обратной матрицей в локальные оси', () => {
    const shape = arcPrimitive({ matrix: ROTATE_30 });
    const source = sceneWith(shape);
    const [a, b, c, d, e, f] = ROTATE_30;
    const world = (x: number, y: number) => ({
      x: a * x + c * y + e,
      y: b * x + d * y + f,
    });
    const set = describeVertexHandles(shape);
    expectPointClose(handleOf(set, 'arc:center').world, world(8, 8));
    expectPointClose(handleOf(set, 'arc:rx').world, world(12, 8));
    expectPointClose(handleOf(set, 'arc:ry').world, world(8, 10));
    const startLocal = worldPoint(30, 8, 8, 4, 2);
    expectPointClose(
      handleOf(set, 'arc:start').world,
      world(startLocal.x, startLocal.y),
    );

    // rx: локальная цель (10.5; 8) → rx = 2.5, а не мировой сдвиг.
    const rxTarget = world(10.5, 8);
    const moved = moveVertexHandle(source, shape.id, 'arc:rx', rxTarget);
    const result = arcOf(moved, shape.id);
    expect(result.rx).toBeCloseTo(2.5, 6);
    expect(result).toMatchObject({ cx: 8, cy: 8, ry: 2, start: 30, end: 200 });
    expect(result.matrix).toEqual(ROTATE_30);
    expectStrictVertexScene(moved);

    // Центр: локальная цель (9.2; 8.5) → world → обратно.
    const centerMoved = moveVertexHandle(
      source,
      shape.id,
      'arc:center',
      world(9.2, 8.5),
    );
    expect(arcOf(centerMoved, shape.id)).toMatchObject({ cx: 9.2, cy: 8.5 });
    expectStrictVertexScene(centerMoved);

    // Конец на 270°: угол считается в локальной системе, а не по мировому vector.
    const endMoved = moveVertexHandle(source, shape.id, 'arc:end', world(8, 6));
    const endArc = arcOf(endMoved, shape.id);
    expect(endArc.start).toBe(30);
    expect(endArc.end).toBeCloseTo(270, 6);
    expectStrictVertexScene(endMoved);
  });

  it('под неравномерным масштабом указатель переводится обратной матрицей', () => {
    const shape = arcPrimitive({ matrix: SCALE_NONUNIFORM });
    const source = sceneWith(shape);
    const set = describeVertexHandles(shape);
    // Мир: x×2, y×0.5. Ручка rx локально (12;8) → мир (24;4).
    expect(handleOf(set, 'arc:rx').world).toEqual({ x: 24, y: 4 });
    const moved = moveVertexHandle(source, shape.id, 'arc:rx', {
      x: 22,
      y: 4,
    });
    const result = arcOf(moved, shape.id);
    expect(result.rx).toBeCloseTo(3, 6);
    expect(result).toMatchObject({ cx: 8, cy: 8, ry: 2 });
    expect(result.matrix).toEqual(SCALE_NONUNIFORM);
    expectStrictVertexScene(moved);

    // Мировой образ под масштабом обязан остаться в холсте: сдвиг центра на
    // (9;8.5) локально уводит начало дуги в мир x≈24.93 > 24 — отказ.
    expect(
      moveVertexHandle(source, shape.id, 'arc:center', { x: 18, y: 4.25 }),
    ).toBe(source);

    // Сдвиг на (8.5;8) локально — мир центра (17;4), дуга в холсте.
    const centerMoved = moveVertexHandle(source, shape.id, 'arc:center', {
      x: 17,
      y: 4,
    });
    expect(arcOf(centerMoved, shape.id)).toMatchObject({ cx: 8.5, cy: 8 });
    expectStrictVertexScene(centerMoved);
  });

  it('arc не поддерживает add/delete/flags: операции возвращают исходный документ', () => {
    const shape = arcPrimitive();
    const source = sceneWith(shape);
    expect(moveVertexHandle(source, shape.id, 'arc:nope', { x: 1, y: 1 })).toBe(
      source,
    );
    expect(setPathArcFlags(source, shape.id, 0, 0, { sweep: false })).toBe(
      source,
    );
  });
});
