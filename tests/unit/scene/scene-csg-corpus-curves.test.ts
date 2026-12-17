import { describe } from 'vitest';

import {
  arc,
  circle,
  defineCaseTable,
  ellipse,
  ELLIPSE_CAP_R4_R2,
  ellipsePath,
  halfDiskArcSpec,
  HORIZONTAL_LENS_E4_2_D3,
  rect,
  VERTICAL_LENS_E2_5_D3,
} from '@tests/support/csg-corpus';

/**
 * ─── LANDMARK: CSG CORPUS C1 (L/A): ЭЛЛИПСЫ И ДУГИ ────────────────────────
 * Эллипс−эллипс (осевые сдвиги, совпадение, повёрнутый path A), эллипс−
 * прямоугольник (сегмент/дуга), замкнутые дуги: arc∪rect, arc−circle,
 * arc−arc, совпадающие дуги, полукруги с общей хордой. Аналитика — πab,
 * линза через аффинное масштабирование, эллиптический сегмент; маппинг — arc
 * при «одна дуга + хорда» и path/ellipse иначе.
 */

const PI = Math.PI;

describe('CSG C1: эллипсы', () => {
  defineCaseTable([
    {
      name: 'эллипс ∪ эллипс: горизонтальный сдвиг → path из двух A',
      shapes: [ellipse(8, 8, 4, 2), ellipse(11, 8, 4, 2)],
      spec: {
        area: 16 * PI - HORIZONTAL_LENS_E4_2_D3,
        kinds: ['path'],
        pathContours: [1],
        arcs: 2,
        lines: 0,
        cubes: 0,
      },
    },
    {
      name: 'эллипс − эллипс: горизонтальный сдвиг → серп из двух A',
      shapes: [ellipse(8, 8, 4, 2), ellipse(11, 8, 4, 2)],
      kind: 'subtract',
      spec: {
        area: 8 * PI - HORIZONTAL_LENS_E4_2_D3,
        kinds: ['path'],
        pathContours: [1],
        arcs: 2,
        lines: 0,
      },
    },
    {
      name: 'эллипс ∪ эллипс: вертикальный сдвиг → path из двух A',
      shapes: [ellipse(12, 8, 2, 5), ellipse(12, 11, 2, 5)],
      spec: {
        area: 20 * PI - VERTICAL_LENS_E2_5_D3,
        kinds: ['path'],
        pathContours: [1],
        arcs: 2,
        lines: 0,
      },
    },
    {
      name: 'эллипс − эллипс: вертикальный сдвиг → серп из двух A',
      shapes: [ellipse(12, 8, 2, 5), ellipse(12, 11, 2, 5)],
      kind: 'subtract',
      spec: {
        area: 10 * PI - VERTICAL_LENS_E2_5_D3,
        kinds: ['path'],
        pathContours: [1],
        arcs: 2,
        lines: 0,
      },
    },
    {
      name: 'одинаковые эллипсы: union → ellipse',
      shapes: [ellipse(8, 8, 4, 2), ellipse(8, 8, 4, 2)],
      spec: {
        area: 8 * PI,
        kinds: ['ellipse'],
        ellipses: [{ cx: 8, cy: 8, rx: 4, ry: 2 }],
      },
    },
    {
      name: 'одинаковые эллипсы: difference → пусто',
      shapes: [ellipse(8, 8, 4, 2), ellipse(8, 8, 4, 2)],
      kind: 'subtract',
      spec: { empty: true, kinds: [] },
    },
    {
      name: 'повёрнутый эллипс (path A) ∪ одинаковый: полный эллипс не осевой → path',
      shapes: [ellipsePath(8, 8, 3, 1.5, 30), ellipsePath(8, 8, 3, 1.5, 30)],
      spec: {
        area: 4.5 * PI,
        kinds: ['path'],
        pathContours: [1],
        arcs: 2,
        lines: 0,
      },
    },
    {
      name: 'эллипс ∪ прямоугольник: отсечённый сегмент → path с A и пятью L',
      shapes: [ellipse(8, 8, 4, 2), rect(10, 5, 4, 6)],
      spec: {
        area: 8 * PI + 24 - ELLIPSE_CAP_R4_R2,
        kinds: ['path'],
        pathContours: [1],
        arcs: 1,
        lines: 5,
      },
    },
    {
      name: 'эллипс − прямоугольник: остаётся дуга 60…300 → arc',
      shapes: [ellipse(8, 8, 4, 2), rect(10, 5, 4, 6)],
      kind: 'subtract',
      spec: {
        area: 8 * PI - ELLIPSE_CAP_R4_R2,
        kinds: ['arc'],
        arc: { cx: 8, cy: 8, rx: 4, ry: 2, start: 60, end: 300 },
      },
    },
    {
      name: 'прямоугольник − эллипс: вырез сегмента → path с A и пятью L',
      shapes: [rect(10, 5, 4, 6), ellipse(8, 8, 4, 2)],
      kind: 'subtract',
      spec: {
        area: 24 - ELLIPSE_CAP_R4_R2,
        kinds: ['path'],
        pathContours: [1],
        arcs: 1,
        lines: 5,
      },
    },
  ]);
});

describe('CSG C1: замкнутые дуги', () => {
  defineCaseTable([
    {
      name: 'полукруг ∪ прямоугольник над хордой → path с A и тремя L',
      shapes: [arc(8, 8, 2, 2, 0, 180, { role: 'water' }), rect(6, 6, 4, 2)],
      spec: {
        area: 2 * PI + 8,
        kinds: ['path'],
        pathContours: [1],
        arcs: 1,
        lines: 3,
        cubes: 0,
      },
    },
    {
      name: 'полукруг ∪ прямоугольник внутри → arc 0…180',
      shapes: [arc(8, 8, 2, 2, 0, 180), rect(7, 8.5, 2, 1)],
      spec: halfDiskArcSpec(0, 180),
    },
    {
      name: 'совпадающие дуги: union → одна arc',
      shapes: [arc(8, 8, 2, 2, 0, 180), arc(8, 8, 2, 2, 0, 180)],
      spec: halfDiskArcSpec(0, 180),
    },
    {
      name: 'совпадающие дуги: difference → пусто',
      shapes: [arc(8, 8, 2, 2, 0, 180), arc(8, 8, 2, 2, 0, 180)],
      kind: 'subtract',
      spec: { empty: true, kinds: [] },
    },
    {
      name: 'нижний полукруг − верхний (общая хорда) → arc 0…180',
      shapes: [arc(8, 8, 2, 2, 0, 180), arc(8, 8, 2, 2, 180, 360)],
      kind: 'subtract',
      spec: halfDiskArcSpec(0, 180),
    },
    {
      name: 'верхний полукруг − нижний → arc 180…360',
      shapes: [arc(8, 8, 2, 2, 180, 360), arc(8, 8, 2, 2, 0, 180)],
      kind: 'subtract',
      spec: halfDiskArcSpec(180, 360),
    },
    {
      name: 'два полукруга с общей хордой: union → полный круг ellipse',
      shapes: [arc(8, 8, 2, 2, 0, 180), arc(8, 8, 2, 2, 180, 360)],
      spec: {
        area: 4 * PI,
        kinds: ['ellipse'],
        ellipses: [{ cx: 8, cy: 8, rx: 2, ry: 2 }],
      },
    },
    {
      name: 'дуга − круг, содержащий дугу → пусто',
      shapes: [arc(8, 8, 2, 2, 0, 180), circle(8, 8, 2)],
      kind: 'subtract',
      spec: { empty: true, kinds: [] },
    },
    {
      name: 'круг − нижний полукруг → верхний полукруг, arc 180…360',
      shapes: [circle(8, 8, 2), arc(8, 8, 2, 2, 0, 180)],
      kind: 'subtract',
      spec: halfDiskArcSpec(180, 360),
    },
    {
      name: 'полукруг − круг внутри → path с круглой дыркой (не arc)',
      shapes: [arc(8, 8, 3, 3, 0, 180), circle(8, 9.5, 1)],
      kind: 'subtract',
      spec: {
        area: 3.5 * PI,
        kinds: ['path'],
        pathContours: [2],
        arcs: 3,
        lines: 1,
      },
    },
    {
      name: 'полукруг ∪ свой ограничивающий прямоугольник → polygon (кривая внутри)',
      shapes: [arc(8, 8, 2, 2, 0, 180), rect(6, 8, 4, 2)],
      spec: {
        area: 8,
        kinds: ['polygon'],
        polygon: { points: 4, holes: 0 },
        arcs: 0,
        lines: 0,
      },
    },
  ]);
});
