import { describe, expect, it } from 'vitest';

import { parsePortableTable } from '@/lib/portable-table';

import {
  makeLayoutTable as baseTable,
  makeLayoutFields,
} from '@tests/support/portable-layout-fixtures';

/**
 * Холст локации в portable-формате: 5.3 требует `cols`/`rows` и проверяет,
 * что размещённые сцены в него влезают; 5.0–5.2 без холста получают
 * легаси-холст по bbox (`max(48,bbox)` × `max(32,bbox)`, пустая — 48×32).
 */

type RawLocation = Record<string, unknown>;

function location(overrides: RawLocation = {}): RawLocation {
  return {
    ref: 'location1',
    chapterRef: 'chapter1',
    name: 'Зал',
    order: 0,
    grid: { unit: 'ft', size: 5 },
    background: 'stone-dark',
    visibleToPlayers: false,
    scenes: [],
    ...overrides,
  };
}

function scene(
  name: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    name,
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: 'off',
    primitives: [],
    tokens: [],
    visibleToPlayers: false,
    ...overrides,
  };
}

function table(
  locations: RawLocation[],
  scenes: Record<string, unknown>[] = [scene('Зал')],
  overrides: Record<string, unknown> = {},
) {
  return baseTable({
    chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
    locations,
    scenes,
    activeSceneIndex: scenes.length > 0 ? 0 : undefined,
    ...overrides,
  });
}

const legacy = { formatVersion: '5.2' };

describe('parsePortableTable: холст 5.3', () => {
  it('читает cols/rows и проверяет, что сцены влезают в холст', () => {
    const parsed = parsePortableTable(
      table([
        location({
          cols: 72,
          rows: 48,
          scenes: [{ sceneIndex: 0, x: 48, y: 24 }],
        }),
      ]),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.table!.locations[0]).toMatchObject({
      cols: 72,
      rows: 48,
      scenes: [{ sceneIndex: 0, x: 48, y: 24 }],
    });
  });

  it('в 5.3 холст обязателен и должен быть парой целых 8…480', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [location(), 'холст локации обязателен'],
      [location({ cols: 48 }), 'задаётся парой'],
      [location({ cols: 7, rows: 32 }), 'меньше 8'],
      [location({ rows: 481, cols: 48 }), 'больше 480'],
      [location({ cols: 48.5, rows: 32 }), 'целое число'],
    ];
    for (const [loc, expected] of cases) {
      const parsed = parsePortableTable(table([loc], []));
      expect(parsed.ok, JSON.stringify(loc)).toBe(false);
      expect(parsed.errors.join(' ')).toContain(expected);
    }
  });

  it('сцена за холстом — invalid_table, а не тихая потеря', () => {
    const parsed = parsePortableTable(
      table(
        [
          location({
            cols: 48,
            rows: 32,
            scenes: [{ sceneIndex: 0, x: 25, y: 0 }],
          }),
        ],
        [
          scene('Широкая', {
            grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
          }),
        ],
      ),
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.join(' ')).toContain('не влезает в холст 48×32');
  });
});

describe('parsePortableTable: легаси-холст 5.0–5.2', () => {
  it('5.2 без холста: cols/rows считаются по bbox размещённых сцен', () => {
    const parsed = parsePortableTable(
      table(
        [
          location({
            scenes: [{ sceneIndex: 0, x: 30, y: 0 }],
          }),
        ],
        [scene('Зал', { grid: { cols: 24, rows: 32, unit: 'ft', size: 5 } })],
      ),
      'Стол',
      legacy,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    // bbox: 30 + 24 = 54, 0 + 32 = 32 → max(48,54) × max(32,32).
    expect(parsed.table!.locations[0]).toMatchObject({ cols: 54, rows: 32 });
  });

  it('5.2: пустая локация — 48×32, явный холст принимается как есть', () => {
    const parsed = parsePortableTable(
      table(
        [
          location({ ref: 'location1', scenes: [] }),
          location({
            ref: 'location2',
            name: 'Малая',
            order: 1,
            cols: 72,
            rows: 48,
            scenes: [{ sceneIndex: 0, x: 0, y: 0 }],
          }),
        ],
        [scene('Зал')],
      ),
      'Стол',
      legacy,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.table!.locations[0]).toMatchObject({ cols: 48, rows: 32 });
    expect(parsed.table!.locations[1]).toMatchObject({ cols: 72, rows: 48 });
  });

  it('5.2: bbox больше 480 — ошибка (fail closed, без клампа)', () => {
    const parsed = parsePortableTable(
      table(
        [location({ scenes: [{ sceneIndex: 0, x: 470, y: 0 }] })],
        [scene('Далёкая')],
      ),
      'Стол',
      legacy,
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.join(' ')).toContain('480');
    expect(parsed.errors.join(' ')).toContain('bbox');
  });

  it('5.1/5.0 без структуры локаций не получают холст', () => {
    const fields = makeLayoutFields();
    const { cols: _c, rows: _r, ...legacyLocation } = fields.locations[0];
    const parsed = parsePortableTable(
      {
        name: 'Стол',
        description: '',
        systemId: 'test-system',
        grants: [],
        chapters: undefined,
        locations: undefined,
        scenes: [
          {
            ...scene('Зал', {
              grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
            }),
            folder: '',
          },
        ],
      },
      'Стол',
      { formatVersion: '5.0' },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.table!.locations).toEqual([]);
    expect(legacyLocation).not.toHaveProperty('cols');
  });
});
