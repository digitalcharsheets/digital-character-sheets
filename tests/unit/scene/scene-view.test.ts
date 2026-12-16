import { describe, expect, it } from 'vitest';

import { toDisplaySceneView } from '@/lib/parties';
import type { SceneRecord } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE VIEW MODEL ───────────────────────────────────────────
 * Превью галереи и read-only просмотр показывают мастеру сцену целиком,
 * включая скрытые токены. Это не публичный display-payload: конвертация не
 * должна ни терять скрытые токены, ни протаскивать лишние поля.
 */

const scene = {
  v: 5,
  id: 'sc_TESTSCENE01',
  name: 'Bridge',
  grid: { cols: 24, rows: 16, unit: 'ft', cellSize: 5 },
  background: 'stone-dark',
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
});
