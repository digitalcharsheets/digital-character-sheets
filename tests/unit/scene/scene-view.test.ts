import { describe, expect, it } from 'vitest';

import { toDisplaySceneView, toPlayerSceneRecord } from '@/lib/parties';
import type { DisplaySceneView } from '@/lib/parties/shared';
import { SCENE_SCHEMA_VERSION, type SceneRecord } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE VIEW MODEL ───────────────────────────────────────────
 * Превью галереи и read-only просмотр показывают мастеру сцену целиком,
 * включая скрытые токены. Это не публичный display-payload: конвертация не
 * должна ни терять скрытые токены, ни протаскивать лишние поля.
 */

const scene = {
  v: 9,
  id: 'sc_TESTSCENE01',
  name: 'Bridge',
  grid: { cols: 24, rows: 16, unit: 'ft', cellSize: 5 },
  background: 'stone-dark',
  texture: 'off',
  primitives: [
    {
      id: 'sp_AAAAAAAAAA',
      kind: 'rect',
      role: 'floor',
      x: 1,
      y: 2,
      w: 3,
      h: 4,
      opacity: 0.8,
    },
  ],
  tokens: [
    {
      id: 'tk_AAAAAAAAAA',
      kind: 'npc',
      label: 'Guard',
      x: 4,
      y: 5,
      size: 1,
      visible: true,
      showHp: true,
    },
    {
      id: 'tk_BBBBBBBBBB',
      kind: 'enemy',
      label: 'Hidden',
      x: 6,
      y: 7,
      size: 2,
      visible: false,
      showHp: false,
      opacity: 0.5,
    },
  ],
  visibleToPlayers: false,
  locationId: 'loc_0000000001',
  portals: [
    {
      id: 'po_AAAAAAAAAA',
      targetSceneId: 'sc_BBBBBBBBBB',
      x: 1,
      y: 1,
      label: 'Выход',
    },
  ],
  createdAt: '2026-05-01T00:00:00.000Z',
  updatedAt: '2026-05-01T00:00:00.000Z',
  rev: 3,
} as unknown as SceneRecord;

describe('toDisplaySceneView', () => {
  it('переносит сетку, примитивы и токены, включая скрытые', () => {
    const view = toDisplaySceneView(scene);

    expect(view).toMatchObject({
      id: 'sc_TESTSCENE01',
      name: 'Bridge',
      grid: { cols: 24, rows: 16 },
      background: 'stone-dark',
      texture: 'off',
      rev: 3,
    });
    expect(view.primitives).toHaveLength(1);
    expect(view.tokens.map((token) => token.id)).toEqual([
      'tk_AAAAAAAAAA',
      'tk_BBBBBBBBBB',
    ]);
    expect(view.tokens[1]).toMatchObject({
      label: 'Hidden',
      size: 2,
      opacity: 0.5,
    });
  });

  it('не протаскивает служебные поля сцены', () => {
    const view = toDisplaySceneView(scene) as unknown as Record<
      string,
      unknown
    >;

    expect(view.visibleToPlayers).toBeUndefined();
    expect(view.createdAt).toBeUndefined();
    expect(view.updatedAt).toBeUndefined();
    // Порталы — только ГМ-объект: в вид для рендера/превью и display-payload
    // они не попадают (allowlist/ТВ не расширяем).
    expect(view.portals).toBeUndefined();
    expect(view.locationId).toBeUndefined();
  });

  it('переносит выбранную фактуру сцены в вид без подмены на off', () => {
    for (const texture of ['off', 'soft', 'strong'] as const) {
      expect(toDisplaySceneView({ ...scene, texture }).texture).toBe(texture);
    }
  });
});

describe('toPlayerSceneRecord', () => {
  it('переносит только поля SceneToken, не протаскивая display-поля', () => {
    const view: DisplaySceneView = {
      id: 'sc_PLAYER0001',
      name: 'Bridge',
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      background: 'stone-dark',
      texture: 'off',
      primitives: [],
      rev: 4,
      tokens: [
        {
          id: 'tk_PLAYER0001',
          kind: 'pc',
          memberId: 'm_1',
          color: '#C92A2A',
          label: 'Mira Voss',
          x: 2,
          y: 3,
          size: 1,
          showHp: true,
          opacity: 0.5,
          characterName: 'Mira Voss',
          vitals: [
            {
              id: 'hp',
              labelKey: 'display.vitalsHp',
              value: '5/10',
              isHealth: true,
            },
          ],
          conditions: [{ id: 'c_1', labelKey: 'condition.tempHp' }],
        },
      ],
    };

    const record = toPlayerSceneRecord(view, {
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });

    expect(record.v).toBe(SCENE_SCHEMA_VERSION);
    expect(record.v).toBe(11);
    expect(record.texture).toBe('off');
    expect(record.visibleToPlayers).toBe(true);
    expect(record.tokens[0]).toEqual({
      id: 'tk_PLAYER0001',
      kind: 'pc',
      memberId: 'm_1',
      label: 'Mira Voss',
      x: 2,
      y: 3,
      size: 1,
      visible: true,
      showHp: true,
      opacity: 0.5,
    });
    // Цвет, виталии и состояния — presentation, а не поля записи: их несёт
    // render-модель allowlist-вида (toRenderModelFromDisplayScene).
    for (const field of ['color', 'vitals', 'conditions', 'characterName']) {
      expect(record.tokens[0]).not.toHaveProperty(field);
    }
    expect(record.tokens[0]).not.toHaveProperty('visibleToPlayers');
  });

  it('переносит texture allowlist-вида в запись игрока', () => {
    for (const texture of ['off', 'soft', 'strong'] as const) {
      const record = toPlayerSceneRecord(
        {
          id: 'sc_PLAYER0001',
          name: 'Bridge',
          grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
          background: 'stone-dark',
          texture,
          primitives: [],
          rev: 4,
          tokens: [],
        },
        {
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      );
      expect(record.texture).toBe(texture);
    }
  });
});
