import { describe, expect, it } from 'vitest';

import {
  applySavedRevision,
  sceneIfMatch,
  sceneSaveBody,
} from '@/lib/parties/scene-save-body';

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
});

describe('папка сцены и If-Match', () => {
  it('очищает папку явным null, иначе сервер оставит старое значение', () => {
    expect(sceneSaveBody(makeTestScene())).toHaveProperty('folder', null);
  });

  it('сохраняет имя папки как есть', () => {
    const body = sceneSaveBody(makeTestScene({ folder: 'Акт I' }));
    expect(body.folder).toBe('Акт I');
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
