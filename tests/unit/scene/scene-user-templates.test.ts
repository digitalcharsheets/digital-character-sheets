import { describe, expect, it } from 'vitest';

import {
  isUserTemplateId,
  newUserTemplateId,
  SCENE_USER_TEMPLATE_DESCRIPTION_MAX,
  SCENE_USER_TEMPLATE_NAME_MAX,
  SceneTemplateError,
  userTemplateFromScene,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';
import {
  FIXED_NOW,
  templateFromScene,
} from '@tests/support/scene-template-fixtures';

/**
 * Пользовательские шаблоны (G5.3), чистая часть: снимок сцены как шаблон
 * (без порталов/инициативы/ссылок), проверка имени/описания/содержимого и
 * материализация в новую сцену. Хранилище — в `scene-user-templates-storage.test.ts`.
 */

describe('userTemplateFromScene', () => {
  it('собирает переносимый шаблон: без порталов, инициативы и привязок к листам', () => {
    const template = templateFromScene({
      locationId: 'loc_0000000000',
      portals: [
        {
          id: 'po_0000000000',
          targetSceneId: 'sc_0000000000',
          x: 2,
          y: 2,
        },
      ],
      initiative: {
        enabled: true,
        round: 2,
        turnTokenId: 'tk_0000000001',
        entries: [
          { tokenId: 'tk_0000000001', value: 18 },
          { tokenId: 'tk_0000000002', value: 9 },
        ],
      },
    });
    expect(template.id).toBe('tpl_0000000000');
    expect(isUserTemplateId(template.id)).toBe(true);
    expect(template.name).toBe('Тронный зал');
    expect(template.description).toBe('Зал для приёмов');
    expect(template.createdAt).toBe(FIXED_NOW);
    expect(template.updatedAt).toBe(FIXED_NOW);
    expect(template.content.primitives).toHaveLength(3);
    expect(template.content.grid).toEqual({
      cols: 24,
      rows: 16,
      unit: 'ft',
      size: 5,
    });
    expect(template.content.background).toBe('stone-dark');
    expect(template.content.texture).toBe('off');
    expect(template.content.tokens).toHaveLength(2);
    for (const token of template.content.tokens) {
      expect(token.memberId).toBeUndefined();
      expect(token.characterId).toBeUndefined();
    }
    // Видимость и ручные виталии — свойства токена, а не ссылки: остаются.
    expect(template.content.tokens[0]).toMatchObject({
      label: 'Герой',
      visible: true,
      showHp: true,
      manualVitals: { current: 7, max: 10 },
    });
    expect(template.content.tokens[1]).toMatchObject({
      label: 'Страж',
      visible: false,
      showHp: false,
    });
    expect(
      (template.content as unknown as Record<string, unknown>).portals,
    ).toBeUndefined();
    expect(
      (template.content as unknown as Record<string, unknown>).initiative,
    ).toBeUndefined();
    expect(
      (template as unknown as Record<string, unknown>).locationId,
    ).toBeUndefined();
  });

  it('проверяет имя, описание, id и содержимое', () => {
    const scene = makeTestScene({ name: '  Сцена  ' });
    expect(userTemplateFromScene(scene).name).toBe('Сцена');
    expect(userTemplateFromScene(scene, { name: 'Свой шаблон' }).name).toBe(
      'Свой шаблон',
    );
    expect(() => userTemplateFromScene(scene, { name: '   ' })).toThrow(
      SceneTemplateError,
    );
    expect(() =>
      userTemplateFromScene(scene, {
        name: 'x'.repeat(SCENE_USER_TEMPLATE_NAME_MAX + 1),
      }),
    ).toThrow(/longer than 80/);
    expect(() =>
      userTemplateFromScene(scene, {
        description: 'd'.repeat(SCENE_USER_TEMPLATE_DESCRIPTION_MAX + 1),
      }),
    ).toThrow(/longer than 160/);
    expect(() => userTemplateFromScene(scene, { id: 'bad' })).toThrow(
      SceneTemplateError,
    );
    // Legacy off-grid геометрия не пройдёт strict-PATCH новой сцены: шаблон
    // не сохраняем, а не отдаём заведомо невалидный контент.
    const legacy = makeTestScene({
      primitives: [
        {
          id: 'sp_0000000001',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 0.3,
          y: 1,
          w: 2,
          h: 2,
        },
      ],
    });
    expect(() => userTemplateFromScene(legacy)).toThrow(
      /not a valid scene template/,
    );
    try {
      userTemplateFromScene(legacy);
    } catch (error) {
      expect((error as SceneTemplateError).code).toBe('invalid-content');
    }
  });

  it('новый id шаблона — tpl_ + 10 Crockford', () => {
    const id = newUserTemplateId();
    expect(id).toMatch(/^tpl_[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(isUserTemplateId(id)).toBe(true);
    expect(isUserTemplateId('tpl_bad')).toBe(false);
    expect(isUserTemplateId('grp_0000000000')).toBe(false);
  });
});
