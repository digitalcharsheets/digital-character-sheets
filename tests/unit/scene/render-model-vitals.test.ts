import { describe, expect, it } from 'vitest';

import {
  hpFromSummaryVitals,
  toRenderModelFromDisplayScene,
  toRenderModelFromRecord,
  type SceneMemberVitals,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE RENDER MODEL VITALS ──────────────────────────────────
 * Живые HP связанного листа в GM-адаптере: лист (`memberVitals`) важнее
 * ручных виталиев, при недоступном листе — fallback на ручные, без контекста
 * — прежнее поведение. ТВ/игрок (allowlist-адаптер) не меняется.
 */

const BASE_TOKEN: SceneToken = {
  id: 'tk_BASE',
  kind: 'pc',
  label: 'Mira Voss',
  x: 1,
  y: 2,
  size: 1,
  visible: true,
  showHp: true,
};

const LIVE: SceneMemberVitals = {
  ch_1: { current: 38, max: 45 },
};

function modelOf(
  token: SceneToken,
  memberVitals?: SceneMemberVitals,
  colors?: Record<string, string>,
) {
  return toRenderModelFromRecord(
    makeTestScene({ tokens: [token] }),
    colors,
    memberVitals,
  ).tokens[0].presentation;
}

describe('scene: HP из витрины ростера', () => {
  it('здоровье берётся по healthVitalId, а не по первому виталию', () => {
    expect(
      hpFromSummaryVitals(
        [
          { id: 'ac', value: '15' },
          { id: 'wounds', value: '4/7' },
          { id: 'hp', value: '1/9' },
        ],
        'wounds',
      ),
    ).toEqual({ current: 4, max: 7 });
    expect(hpFromSummaryVitals([{ id: 'hp', value: '38/45' }], 'hp')).toEqual({
      current: 38,
      max: 45,
    });
  });

  it('без healthVitalId работает общее правило hpFromVitals', () => {
    expect(
      hpFromSummaryVitals([
        { id: 'ac', value: '15' },
        { id: 'hp', value: '12/20' },
      ]),
    ).toEqual({ current: 12, max: 20 });
    expect(hpFromSummaryVitals([{ id: 'ac', value: '15' }])).toBeNull();
  });

  it('нечисловой, нулевой максимум и пустая витрина — HP нет', () => {
    expect(hpFromSummaryVitals([], 'hp')).toBeNull();
    expect(hpFromSummaryVitals(undefined, 'hp')).toBeNull();
    for (const value of ['n/a', '38', '38/', '38/0', '-/45', '']) {
      expect(
        hpFromSummaryVitals([{ id: 'hp', value }], 'hp'),
        `значение «${value}»`,
      ).toBeNull();
    }
  });

  it('отрицательный запас и current > max не отбрасываются', () => {
    expect(hpFromSummaryVitals([{ id: 'hp', value: '-3/10' }], 'hp')).toEqual({
      current: -3,
      max: 10,
    });
    expect(hpFromSummaryVitals([{ id: 'hp', value: '50/45' }], 'hp')).toEqual({
      current: 50,
      max: 45,
    });
  });
});

describe('scene: toRenderModelFromRecord и живые HP', () => {
  it('связанный PC с showHp показывает HP листа, а не ручные виталии', () => {
    const prepared = modelOf(
      {
        ...BASE_TOKEN,
        characterId: 'ch_1',
        manualVitals: { current: 3, max: 10 },
      },
      LIVE,
    );
    expect(prepared.hp?.ratio).toBeCloseTo(38 / 45);
    expect(prepared.hp?.tone).toBe('high');
  });

  it('связанный NPC/враг тоже получает HP листа по characterId', () => {
    const prepared = modelOf(
      { ...BASE_TOKEN, kind: 'enemy', label: 'Harpy A', characterId: 'ch_1' },
      LIVE,
    );
    expect(prepared.hp?.tone).toBe('high');
    expect(prepared.color).toBeTruthy();
  });

  it('showHp:false скрывает и HP листа', () => {
    const prepared = modelOf(
      { ...BASE_TOKEN, characterId: 'ch_1', showHp: false },
      LIVE,
    );
    expect(prepared.hp).toBeUndefined();
  });

  it('скрытый токен сохраняет visible:false и получает HP листа', () => {
    const model = toRenderModelFromRecord(
      makeTestScene({
        tokens: [
          { ...BASE_TOKEN, characterId: 'ch_1', visible: false, showHp: true },
        ],
      }),
      undefined,
      LIVE,
    );
    expect(model.tokens[0].visible).toBe(false);
    expect(model.tokens[0].presentation.hp?.tone).toBe('high');
  });

  it('несвязанный токен остаётся на ручных виталиях при любом контексте', () => {
    const prepared = modelOf(
      { ...BASE_TOKEN, manualVitals: { current: 9, max: 18 } },
      LIVE,
    );
    expect(prepared.hp).toEqual({ ratio: 0.5, tone: 'mid' });
  });

  it('лист недоступен — fallback на ручные виталии', () => {
    const token = {
      ...BASE_TOKEN,
      characterId: 'ch_1',
      manualVitals: { current: 9, max: 18 },
    };
    expect(modelOf(token, {}).hp).toEqual({ ratio: 0.5, tone: 'mid' });
    expect(modelOf(token, { ch_other: { current: 1, max: 2 } }).hp).toEqual({
      ratio: 0.5,
      tone: 'mid',
    });
    // Явный undefined в карте — тоже «значения нет».
    expect(modelOf(token, { ch_1: undefined }).hp).toEqual({
      ratio: 0.5,
      tone: 'mid',
    });
  });

  it('лист недоступен и ручных нет — кольца нет', () => {
    expect(
      modelOf({ ...BASE_TOKEN, characterId: 'ch_1' }, {}).hp,
    ).toBeUndefined();
  });

  it('без memberVitals связанный токен HP из записи не получает (как раньше)', () => {
    const prepared = modelOf({
      ...BASE_TOKEN,
      characterId: 'ch_1',
      manualVitals: { current: 9, max: 18 },
    });
    expect(prepared.hp).toBeUndefined();
  });

  it('доли зажаты: current > max даёт полное кольцо, ноль и минус — пустое', () => {
    const over = modelOf(
      { ...BASE_TOKEN, characterId: 'ch_1' },
      { ch_1: { current: 50, max: 45 } },
    );
    expect(over.hp).toEqual({ ratio: 1, tone: 'high' });
    const zero = modelOf(
      { ...BASE_TOKEN, characterId: 'ch_1' },
      { ch_1: { current: 0, max: 10 } },
    );
    expect(zero.hp).toEqual({ ratio: 0, tone: 'low' });
    const negative = modelOf(
      { ...BASE_TOKEN, characterId: 'ch_1' },
      { ch_1: { current: -4, max: 10 } },
    );
    expect(negative.hp).toEqual({ ratio: 0, tone: 'low' });
  });

  it('цвет PC по-прежнему берётся из memberColors', () => {
    const prepared = modelOf(
      { ...BASE_TOKEN, memberId: 'm_1', characterId: 'ch_1' },
      LIVE,
      { m_1: '#0B7285' },
    );
    expect(prepared.color).toBe('#0B7285');
  });
});

describe('scene: allowlist-адаптер ТВ/игрока не изменился', () => {
  const viewToken = {
    id: 'tk_pc',
    kind: 'pc' as const,
    label: 'Mira Voss',
    x: 0,
    y: 0,
    size: 1 as const,
  };

  it('HP экрана — только из виталиев allowlist-вида; без них кольца нет', () => {
    const linked = toRenderModelFromDisplayScene({
      id: 'sc_BBBBBBBBBB',
      name: 'Сцена',
      grid: { cols: 4, rows: 4, unit: 'm', size: 1 },
      background: 'stone-dark',
      texture: 'off',
      primitives: [],
      rev: 2,
      tokens: [{ ...viewToken, showHp: true }],
    });
    expect(linked.tokens[0].presentation.hp).toBeUndefined();

    const withVitals = toRenderModelFromDisplayScene({
      id: 'sc_BBBBBBBBBB',
      name: 'Сцена',
      grid: { cols: 4, rows: 4, unit: 'm', size: 1 },
      background: 'stone-dark',
      texture: 'off',
      primitives: [],
      rev: 2,
      tokens: [
        {
          ...viewToken,
          showHp: true,
          vitals: [{ id: 'hp', value: '5/10', isHealth: true }],
        },
      ],
    });
    expect(withVitals.tokens[0].presentation.hp).toEqual({
      ratio: 0.5,
      tone: 'mid',
    });
  });
});
