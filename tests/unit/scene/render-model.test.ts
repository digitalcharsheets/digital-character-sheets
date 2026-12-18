import { describe, expect, it } from 'vitest';

import {
  SCENE_PALETTE,
  toRenderModel,
  toRenderModelFromDisplayScene,
  toRenderModelFromRecord,
  type SceneToken,
  type SceneTokenPresentation,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE RENDER MODEL ─────────────────────────────────────────
 * Рендер сцены получает `SceneRenderModel`, а не запись сцены или публичный
 * display-вид: цвет личности, инициалы и кольцо HP считают адаптеры. Тест
 * держит границу — движок не должен снова начать выводить presentation из
 * партии, а адаптеры не должны терять уже посчитанные поля.
 */

function token(overrides: Partial<SceneToken> = {}): SceneToken {
  return {
    id: 'sp_AAAAAAAAAA',
    kind: 'pc',
    label: 'Иван Петров',
    x: 1,
    y: 2,
    size: 1,
    visible: true,
    showHp: true,
    ...overrides,
  };
}

const PRESENTATION: SceneTokenPresentation = {
  color: '#123456',
  initials: 'ИП',
};

describe('scene: модель рендера', () => {
  it('переносит геометрию и presentation без доменных полей', () => {
    const scene = makeTestScene({
      tokens: [token({ opacity: 0.5 })],
    });
    const model = toRenderModel(scene, { sp_AAAAAAAAAA: PRESENTATION });

    expect(model.id).toBe(scene.id);
    expect(model.grid).toEqual(scene.grid);
    // Фактура сцены доезжает до рендера; `off` — прежний вид без паттернов.
    expect(model.texture).toBe('off');
    expect(model.tokens).toEqual([
      {
        id: 'sp_AAAAAAAAAA',
        kind: 'pc',
        label: 'Иван Петров',
        x: 1,
        y: 2,
        size: 1,
        opacity: 0.5,
        visible: true,
        showHp: true,
        presentation: PRESENTATION,
      },
    ]);
    expect(model.tokens[0]).not.toHaveProperty('memberId');
    expect(model.tokens[0]).not.toHaveProperty('manualVitals');
  });

  it('токен без presentation — ошибка адаптера, а не догадка рендера', () => {
    expect(() =>
      toRenderModel(makeTestScene({ tokens: [token()] }), {}),
    ).toThrow(/нет presentation для токена sp_AAAAAAAAAA/u);
  });

  it('публичный вид без visible/showHp получает безопасные значения', () => {
    const model = toRenderModel(
      {
        id: 'sc_BBBBBBBBBB',
        name: 'Сцена',
        grid: { cols: 4, rows: 4, unit: 'm', size: 1 },
        background: 'none',
        texture: 'off',
        primitives: [],
        rev: 3,
        tokens: [
          {
            id: 'tk_BBBBBBBBBB',
            kind: 'npc',
            label: 'Страж',
            x: 0,
            y: 0,
            size: 2,
          },
        ],
      },
      { tk_BBBBBBBBBB: PRESENTATION },
    );
    expect(model.tokens[0]).toMatchObject({ visible: true, showHp: false });
  });
});

describe('scene: адаптеры presentation', () => {
  it('редактор: цвет участника, инициалы; без manualVitals HP нет', () => {
    const scene = makeTestScene({
      tokens: [
        token({ memberId: 'm_AAAAAAAAAA', label: 'Анна Мария' }),
        token({ id: 'tk_BBBBBBBBBB', kind: 'npc', label: 'Страж' }),
        token({ id: 'tk_CCCCCCCCCC', kind: 'enemy', label: 'Гоблин' }),
      ],
    });
    const model = toRenderModelFromRecord(scene, { m_AAAAAAAAAA: '#abcdef' });

    expect(model.tokens[0].presentation).toEqual({
      color: '#abcdef',
      initials: 'АМ',
    });
    expect(model.tokens[1].presentation.color).toBe(SCENE_PALETTE.npc);
    expect(model.tokens[2].presentation.color).toBe(SCENE_PALETTE.enemy);
    for (const renderToken of model.tokens) {
      expect(renderToken.presentation.hp).toBeUndefined();
    }
  });

  it('переносит texture записи и allowlist-вида без подмены на off', () => {
    for (const texture of ['off', 'soft', 'strong'] as const) {
      expect(toRenderModelFromRecord(makeTestScene({ texture })).texture).toBe(
        texture,
      );
      expect(toRenderModel(makeTestScene({ texture }), {}).texture).toBe(
        texture,
      );
    }
    expect(
      toRenderModelFromDisplayScene({
        id: 'sc_BBBBBBBBBB',
        name: 'Сцена',
        grid: { cols: 4, rows: 4, unit: 'm', size: 1 },
        background: 'stone-dark',
        texture: 'strong',
        primitives: [],
        rev: 2,
        tokens: [],
      }).texture,
    ).toBe('strong');
  });

  it('редактор: PC без карты цветов получает детерминированный цвет личности', () => {
    const scene = makeTestScene({ tokens: [token({ label: 'Анна' })] });
    const first = toRenderModelFromRecord(scene);
    const second = toRenderModelFromRecord(scene);
    expect(first.tokens[0].presentation.color).toMatch(/^#[0-9a-f]{6}$/iu);
    expect(first.tokens[0].presentation.color).toBe(
      second.tokens[0].presentation.color,
    );
  });

  it('экран: цвет из allowlist-вида и кольцо HP из виталиев', () => {
    const view = {
      id: 'sc_BBBBBBBBBB',
      name: 'Сцена',
      grid: { cols: 4, rows: 4, unit: 'm' as const, size: 1 },
      background: 'stone-dark' as const,
      texture: 'soft' as const,
      primitives: [],
      rev: 2,
      tokens: [
        {
          id: 'tk_AAAAAAAAAA',
          kind: 'pc' as const,
          label: 'Анна Мария',
          x: 0,
          y: 0,
          size: 1 as const,
          showHp: true,
          color: '#fa0',
          vitals: [{ id: 'hp', label: 'HP', labelKey: 'hp', value: '12/20' }],
        },
      ],
    };
    const model = toRenderModelFromDisplayScene(view);
    expect(model.texture).toBe('soft');
    const prepared = model.tokens[0].presentation;
    expect(prepared.color).toBe('#fa0');
    expect(prepared.initials).toBe('АМ');
    expect(prepared.hp?.ratio).toBeCloseTo(0.6);
    expect(prepared.hp?.tone).toBe('mid');
  });

  it('экран: виталии при showHp:false не превращаются в кольцо HP', () => {
    // Сервер уже вырезает виталии без showHp, но рендер не должен доверять
    // этому: иначе любой другой адаптер раскрыл бы здоровье через кольцо.
    const model = toRenderModelFromDisplayScene({
      id: 'sc_BBBBBBBBBB',
      name: 'Сцена',
      grid: { cols: 4, rows: 4, unit: 'm', size: 1 },
      background: 'stone-dark',
      texture: 'off',
      primitives: [],
      rev: 2,
      tokens: [
        {
          id: 'tk_AAAAAAAAAA',
          kind: 'enemy',
          label: 'Страж',
          x: 0,
          y: 0,
          size: 1,
          showHp: false,
          color: '#a8453f',
          vitals: [{ id: 'hp', value: '12/20', isHealth: true }],
        },
      ],
    });
    expect(model.tokens[0].showHp).toBe(false);
    expect(model.tokens[0].presentation.hp).toBeUndefined();
  });
});

describe('scene: HP из manualVitals в записи', () => {
  it('showHp + manualVitals без листа даёт кольцо HP, как в display-payload', () => {
    const model = toRenderModelFromRecord(
      makeTestScene({
        tokens: [
          token({
            id: 'tk_mid',
            showHp: true,
            manualVitals: { current: 12, max: 30 },
          }),
          token({
            id: 'tk_high',
            kind: 'npc',
            label: 'Страж',
            showHp: true,
            manualVitals: { current: 9, max: 10 },
          }),
          token({
            id: 'tk_low',
            kind: 'enemy',
            label: 'Гоблин',
            showHp: true,
            manualVitals: { current: 1, max: 4 },
          }),
        ],
      }),
    );

    expect(model.tokens[0].presentation.hp).toEqual({
      ratio: 0.4,
      tone: 'mid',
    });
    expect(model.tokens[1].presentation.hp).toEqual({
      ratio: 0.9,
      tone: 'high',
    });
    expect(model.tokens[2].presentation.hp).toEqual({
      ratio: 0.25,
      tone: 'low',
    });
  });

  it('showHp:false скрывает ручные виталии', () => {
    const model = toRenderModelFromRecord(
      makeTestScene({
        tokens: [
          token({
            showHp: false,
            manualVitals: { current: 12, max: 30 },
          }),
        ],
      }),
    );
    expect(model.tokens[0].showHp).toBe(false);
    expect(model.tokens[0].presentation.hp).toBeUndefined();
  });

  it('токен, связанный с листом, HP из записи не получает', () => {
    // Виталии листа приходят только с ТВ/игрока через allowlist-адаптер;
    // запись не должна угадывать HP по manualVitals у связанного токена.
    const model = toRenderModelFromRecord(
      makeTestScene({
        tokens: [
          token({
            characterId: 'ch_AAAAAAAAAA',
            showHp: true,
            manualVitals: { current: 12, max: 30 },
          }),
          token({
            id: 'tk_linked_only',
            characterId: 'ch_BBBBBBBBBB',
            showHp: true,
          }),
        ],
      }),
    );
    for (const renderToken of model.tokens) {
      expect(renderToken.presentation.hp).toBeUndefined();
    }
  });

  it('скрытый токен сохраняет visible:false и получает HP из manualVitals', () => {
    // Маркер скрытости рисует рендер; HP для ручных виталиев считается и у
    // скрытого токена — так GM видит его здоровье в редакторе.
    const model = toRenderModelFromRecord(
      makeTestScene({
        tokens: [
          token({
            visible: false,
            showHp: true,
            manualVitals: { current: 12, max: 30 },
          }),
        ],
      }),
    );
    expect(model.tokens[0].visible).toBe(false);
    expect(model.tokens[0].presentation.hp).toEqual({
      ratio: 0.4,
      tone: 'mid',
    });
  });
});
