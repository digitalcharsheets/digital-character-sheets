import { describe, expect, it } from 'vitest';

import { applySavedRevision, sceneIfMatch, sceneSaveBody } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

describe('тело сохранения сцены', () => {
  it('включает инициативу, видимость игрокам и остальные поля', () => {
    const scene = makeTestScene({
      visibleToPlayers: true,
      initiative: {
        enabled: true,
        round: 2,
        turnTokenId: null,
        entries: [],
      },
    });
    const body = sceneSaveBody(scene);
    expect(body).toMatchObject({
      name: scene.name,
      texture: 'off',
      visibleToPlayers: true,
      initiative: {
        enabled: true,
        round: 2,
        turnTokenId: null,
        entries: [],
      },
    });
    expect(body.primitives).toEqual([]);
    expect(body.tokens).toEqual([]);
  });

  it('не отправляет memberId у NPC/врага — сервер такой PATCH отклонит', () => {
    const scene = makeTestScene({
      tokens: [
        {
          id: 'tk_AAAAAAAAAA',
          kind: 'enemy',
          memberId: 'm_abcdefghijklmnop',
          characterId: 'ch_enemy123',
          label: 'Митраторг',
          x: 1,
          y: 1,
          size: 1,
          visible: true,
          showHp: false,
        },
      ],
    });
    const body = sceneSaveBody(scene);
    expect(body.tokens[0]).not.toHaveProperty('memberId');
    expect(body.tokens[0]).toMatchObject({ characterId: 'ch_enemy123' });
  });

  it('не выдумывает инициативу, если её нет', () => {
    expect(sceneSaveBody(makeTestScene())).not.toHaveProperty('initiative');
  });

  it('включает фактуру, чтобы Save из редактора её не откатывал', () => {
    for (const texture of ['off', 'soft', 'strong'] as const) {
      const scene = makeTestScene({ texture });
      expect(sceneSaveBody(scene).texture).toBe(texture);
    }
  });

  it('включает порталы, чтобы редактор их сохранял', () => {
    const portals = [
      {
        id: 'po_0000000001',
        targetSceneId: 'sc_BBBBBBBBBB',
        x: 2,
        y: 3,
        label: 'Выход',
      },
      { id: 'po_0000000002', targetSceneId: 'sc_CCCCCCCCCC', x: 0, y: 0.5 },
    ];
    const scene = makeTestScene({ locationId: 'loc_0000000001', portals });
    const body = sceneSaveBody(scene);
    expect(body.portals).toEqual(portals);
    // Копии, а не те же объекты: черновик не должен мутировать через тело.
    expect(body.portals?.[0]).not.toBe(portals[0]);
    expect(body).not.toHaveProperty('chapterId');
    expect(body).not.toHaveProperty('locationId');
  });

  it('отправляет пустой portals как явную очистку, но не выдумывает поле', () => {
    // Сцена без поля portals — PATCH не трогает порталы на сервере.
    expect(sceneSaveBody(makeTestScene())).not.toHaveProperty('portals');
    // Черновик после удаления последнего перехода хранит [] — иначе сервер
    // оставил бы старые порталы (PATCH без поля их не очищает).
    expect(
      sceneSaveBody(
        makeTestScene({ locationId: 'loc_0000000001', portals: [] }),
      ).portals,
    ).toEqual([]);
  });
});

describe('родитель сцены и If-Match', () => {
  it('не отправляет folder и не управляет родителем через PATCH', () => {
    const body = sceneSaveBody(makeTestScene());
    expect(body).not.toHaveProperty('folder');
    expect(body).not.toHaveProperty('chapterId');
    expect(body).not.toHaveProperty('locationId');
  });

  it('собирает ETag в кавычках — формат, который понимает сервер', () => {
    expect(sceneIfMatch(7)).toBe('"7"');
    expect(sceneIfMatch(42)).toBe('"42"');
  });
});

describe('черновик после ответа сервера', () => {
  it('переносит rev/updatedAt в текущий черновик, не затирая правки в полёте', () => {
    const sent = makeTestScene({ name: 'Старое имя' });
    const current = makeTestScene({
      name: 'Новое имя',
      updatedAt: '2026-12-11T00:01:00.000Z',
    });
    const next = applySavedRevision(current, sent, {
      rev: 2,
      updatedAt: '2026-12-11T00:02:00.000Z',
    });
    expect(next).toMatchObject({
      name: 'Новое имя',
      rev: 2,
      updatedAt: '2026-12-11T00:02:00.000Z',
    });
  });

  it('не трогает черновик, если сцена успела смениться', () => {
    const sent = makeTestScene({ id: 'sc_AAAAAAAAAA' });
    const current = makeTestScene({ id: 'sc_BBBBBBBBBB', name: 'Другая' });
    expect(
      applySavedRevision(current, sent, {
        rev: 5,
        updatedAt: '2026-12-11T00:02:00.000Z',
      }),
    ).toBe(current);
  });

  it('возвращает null, когда черновика нет', () => {
    expect(
      applySavedRevision(null, makeTestScene(), {
        rev: 2,
        updatedAt: '2026-12-11T00:02:00.000Z',
      }),
    ).toBeNull();
  });
});
