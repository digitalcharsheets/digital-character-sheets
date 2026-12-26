import { describe, expect, it } from 'vitest';

import {
  DIORAMA_LABEL_MAX_WIDTH,
  dioramaContentBounds,
  dioramaLabels,
  dioramaObjects,
  dioramaViewBox,
  fitViewBox,
  toRenderModelFromRecord,
  unionFitBounds,
  wrapLabelForKind,
  type ScenePrimitive,
  type SceneRenderModel,
} from '@/lib/scene';

import {
  dioramaModel,
  dioramaToken,
} from '@tests/support/diorama-render-scenes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: DIORAMA CONTENT BOUNDS ─────────────────────────────────────
 * Авто-кадр диорамы: статика (пол/зоны/стены/подписи) и динамика (стендики
 * видимых токенов с кольцами/карточкой/подписью) раздельно; скрытые токены в
 * кадр не входят; дефолтный `dioramaViewBox(scene)` байт-в-байт прежний, а
 * `fit:'content'` добавляет маржу 1 клетка, минимум 6×6, 4:3 и fallback.
 */

const TV_ASPECT = 4 / 3;

function parseViewBox(viewBox: string): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  const [x, y, w, h] = viewBox.split(' ').map(Number);
  return { x, y, w, h };
}

function floorSixBySix(): SceneRenderModel {
  return toRenderModelFromRecord(
    makeTestScene({
      grid: { cols: 24, rows: 24, unit: 'ft', size: 5 },
      primitives: [
        {
          id: 'sp_floor',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 9,
          y: 9,
          w: 6,
          h: 6,
        },
      ],
    }),
  );
}

describe('dioramaContentBounds: статика и динамика раздельно', () => {
  const primitives: ScenePrimitive[] = [
    {
      id: 'sp_floor',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 2,
      y: 2,
      w: 4,
      h: 3,
      label: 'Hall',
    },
    {
      id: 'sp_wall',
      kind: 'rect',
      role: 'wall',
      opacity: 1,
      x: 10,
      y: 2,
      w: 2,
      h: 2,
      label: 'Vault',

      wallMode: 'line',
    },
  ];
  const visible = dioramaToken({
    id: 'tk_vis',
    x: 5,
    y: 5,
    label: 'Mira Voss',
  });
  const secret = dioramaToken({
    id: 'tk_hidden',
    x: 7,
    y: 7,
    label: 'Secret cultist',
    visible: false,
  });

  it('статика: пол, экструдированная стена и подписи; без токенов', () => {
    const scene = dioramaModel([visible], primitives);
    const bounds = dioramaContentBounds(scene);
    expect(bounds.static).not.toBeNull();
    expect(bounds.dynamic).not.toBeNull();
    // Скрытый токен в динамику не попадает: кадр с ним и без него одинаков.
    const withHidden = dioramaModel([visible, secret], primitives);
    const noHidden = dioramaModel([visible], primitives);
    expect(dioramaContentBounds(withHidden)).toEqual(
      dioramaContentBounds(noHidden),
    );
  });

  it('только токены: статика null, динамика по стендику; только стена — наоборот', () => {
    const tokensOnly = dioramaModel([dioramaToken({ id: 'tk_1', x: 5, y: 5 })]);
    expect(dioramaContentBounds(tokensOnly).static).toBeNull();
    expect(dioramaContentBounds(tokensOnly).dynamic).not.toBeNull();

    const wallOnly = dioramaModel(
      [],
      [
        {
          id: 'sp_wall',
          kind: 'rect',
          role: 'wall',
          opacity: 1,
          x: 3,
          y: 3,
          w: 2,
          h: 2,

          wallMode: 'line',
        },
      ],
    );
    expect(dioramaContentBounds(wallOnly).static).not.toBeNull();
    expect(dioramaContentBounds(wallOnly).dynamic).toBeNull();
  });

  it('пустая сцена → оба null', () => {
    expect(dioramaContentBounds(dioramaModel([]))).toEqual({
      static: null,
      dynamic: null,
    });
  });

  it('длинная подпись зоны входит в статику по реальному переносу строк', () => {
    const floor: ScenePrimitive = {
      id: 'sp_floor',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 2,
      y: 2,
      w: 4,
      h: 3,
    };
    const short = dioramaModel([], [{ ...floor, label: 'Hall' }]);
    const longText = 'Очень длинная подпись зоны для проверки кадра и полей';
    const long = dioramaModel([], [{ ...floor, label: longText }]);
    const shortBounds = dioramaContentBounds(short).static!;
    const longBounds = dioramaContentBounds(long).static!;
    // Якорь зоны — центр AABB фигуры (4; 3.5) клеток в изометрии.
    const centerX = (4 - 3.5) * 40 * Math.cos(Math.PI / 6);
    // Кадр считается по блоку после переноса (2 строки, ширина ≤ 9 клеток),
    // а не по однолинейной оценке: 80-символьное имя не растягивает viewBox.
    const block = wrapLabelForKind(
      longText,
      40 * 0.26,
      0,
      DIORAMA_LABEL_MAX_WIDTH,
      'zone',
    );
    expect(block.lines.length).toBe(2);
    expect(block.truncated).toBe(false);
    const halfWidth = Math.max(40 * 0.9, block.width / 2 + 40 * 0.1);
    expect(longBounds.minX).toBeCloseTo(centerX - halfWidth, 2);
    expect(longBounds.maxX).toBeCloseTo(centerX + halfWidth, 2);
    expect(longBounds.minX).toBeLessThan(shortBounds.minX - 50);
    expect(longBounds.maxX).toBeGreaterThan(shortBounds.maxX + 50);
  });

  it('переданные objects/labels дают те же bounds, что и пересчёт', () => {
    const scene = dioramaModel([visible], primitives);
    const options = {
      objects: dioramaObjects(scene),
      labels: dioramaLabels(scene),
    };
    expect(dioramaContentBounds(scene, options)).toEqual(
      dioramaContentBounds(scene),
    );
  });
});

describe('dioramaViewBox: дефолт и авто-кадр', () => {
  it('дефолт не меняется: пустая 2×2 — прежний кадр полной сетки', () => {
    const empty = toRenderModelFromRecord(
      makeTestScene({
        grid: { cols: 2, rows: 2, unit: 'ft', size: 5 },
        primitives: [],
        tokens: [],
      }),
    );
    expect(dioramaViewBox(empty)).toBe('-83.28 -14 166.56 108');
    expect(dioramaViewBox(empty, { fit: 'grid' })).toBe(
      '-83.28 -14 166.56 108',
    );
    // Пустой контент → fallback на полную сетку.
    expect(dioramaViewBox(empty, { fit: 'content' })).toBe(
      '-83.28 -14 166.56 108',
    );
  });

  it('на плотной сцене дефолт остаётся прежним, а content — другой кадр', () => {
    const scene = floorSixBySix();
    const full = dioramaViewBox(scene);
    expect(full).toBe(dioramaViewBox(scene, { fit: 'grid' }));
    const content = dioramaViewBox(scene, {
      fit: 'content',
      fitAspect: TV_ASPECT,
    });
    expect(content).not.toBe(full);
    const frame = parseViewBox(content);
    expect(frame.w / frame.h).toBeCloseTo(TV_ASPECT, 4);
  });

  it('content: пол 6×6 → 4:3-кадр 507,69×380,77 с маржой 46 px', () => {
    const scene = floorSixBySix();
    expect(
      dioramaViewBox(scene, { fit: 'content', fitAspect: TV_ASPECT }),
    ).toBe('-253.85 289.62 507.69 380.77');
    // Без аспекта — кадр по контенту: 415,69×240 + 92.
    expect(dioramaViewBox(scene, { fit: 'content' })).toBe(
      '-253.85 314 507.69 332',
    );
  });

  it('content без контента-статики (только токены) строится по стендику', () => {
    const token = dioramaToken({ id: 'tk_1', x: 5, y: 5 });
    const scene = dioramaModel([token]);
    const bounds = dioramaContentBounds(scene).dynamic!;
    const expected = fitViewBox({ bounds, fitAspect: TV_ASPECT });
    expect(
      dioramaViewBox(scene, { fit: 'content', fitAspect: TV_ASPECT }),
    ).toBe(expected);
    expect(expected).not.toBe(dioramaViewBox(scene));
  });

  it('гибридный frame из хука переопределяет расчёт; frame:null — fallback', () => {
    const scene = floorSixBySix();
    const custom = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    expect(dioramaViewBox(scene, { fit: 'content', frame: custom })).toBe(
      '-70 -70 240 240',
    );
    expect(dioramaViewBox(scene, { fit: 'content', frame: null })).toBe(
      dioramaViewBox(scene),
    );
  });

  it('видимый токен вне статики расширяет кадр, скрытый — нет', () => {
    const floor: ScenePrimitive = {
      id: 'sp_floor',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 9,
      y: 9,
      w: 6,
      h: 6,
    };
    const base = dioramaModel([], [floor]);
    const hidden = dioramaModel(
      [
        dioramaToken({
          id: 'tk_off',
          x: 22,
          y: 13,
          label: 'Mira Voss',
          visible: false,
        }),
      ],
      [floor],
    );
    const outside = dioramaModel(
      [
        dioramaToken({
          id: 'tk_off',
          x: 22,
          y: 13,
          label: 'Mira Voss',
          visible: true,
        }),
      ],
      [floor],
    );
    const hiddenBox = dioramaContentBounds(hidden);
    expect(hiddenBox.dynamic).toEqual(dioramaContentBounds(base).dynamic);
    expect(
      dioramaViewBox(hidden, { fit: 'content', fitAspect: TV_ASPECT }),
    ).toBe(dioramaViewBox(base, { fit: 'content', fitAspect: TV_ASPECT }));

    const visibleBox = dioramaContentBounds(outside);
    expect(visibleBox.dynamic).not.toEqual(hiddenBox.dynamic);
    const union = unionFitBounds(visibleBox.static, visibleBox.dynamic);
    expect(union!.maxX).toBeGreaterThan(visibleBox.static!.maxX + 100);
    expect(
      dioramaViewBox(outside, { fit: 'content', fitAspect: TV_ASPECT }),
    ).not.toBe(dioramaViewBox(base, { fit: 'content', fitAspect: TV_ASPECT }));
  });

  it('скрытый токен не влияет на дефолтный viewBox (прежний контракт)', () => {
    const floor: ScenePrimitive = {
      id: 'sp_floor',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 9,
      y: 9,
      w: 6,
      h: 6,
    };
    const base = dioramaModel([], [floor]);
    const withHidden = dioramaModel(
      [
        dioramaToken({
          id: 'tk_off',
          x: 22,
          y: 13,
          label: 'Mira Voss',
          visible: false,
        }),
      ],
      [floor],
    );
    expect(dioramaViewBox(withHidden)).toBe(dioramaViewBox(base));
  });
});
