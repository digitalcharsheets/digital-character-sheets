import { describe, expect, it } from 'vitest';

import { SCENE_PALETTE } from '@/components/parties/scene-palette';
import {
  renderModelFromDisplayView,
  renderModelFromRecord,
} from '@/components/parties/scene-render';
import {
  toRenderModel,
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
  it('редактор: цвет участника, инициалы и отсутствие HP из записи', () => {
    const scene = makeTestScene({
      tokens: [
        token({ memberId: 'm_AAAAAAAAAA', label: 'Анна Мария' }),
        token({ id: 'tk_BBBBBBBBBB', kind: 'npc', label: 'Страж' }),
        token({ id: 'tk_CCCCCCCCCC', kind: 'enemy', label: 'Гоблин' }),
      ],
    });
    const model = renderModelFromRecord(scene, { m_AAAAAAAAAA: '#abcdef' });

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

  it('редактор: PC без карты цветов получает детерминированный цвет личности', () => {
    const scene = makeTestScene({ tokens: [token({ label: 'Анна' })] });
    const first = renderModelFromRecord(scene);
    const second = renderModelFromRecord(scene);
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
    const model = renderModelFromDisplayView(view);
    const prepared = model.tokens[0].presentation;
    expect(prepared.color).toBe('#fa0');
    expect(prepared.initials).toBe('АМ');
    expect(prepared.hp?.ratio).toBeCloseTo(0.6);
    expect(prepared.hp?.tone).toBe('mid');
  });
});
