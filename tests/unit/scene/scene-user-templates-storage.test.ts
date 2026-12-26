import { describe, expect, it } from 'vitest';

import {
  addUserTemplate,
  browserUserTemplateStorage,
  clearUserTemplates,
  instantiateUserTemplate,
  normalizeUserTemplate,
  readUserTemplates,
  removeUserTemplate,
  SCENE_USER_TEMPLATES_KEY_PREFIX,
  SCENE_USER_TEMPLATES_LIMIT,
  SceneTemplateError,
  userTemplatesKey,
  writeUserTemplates,
  type SceneUserTemplate,
} from '@/lib/scene';
import { isSceneGroupId, isScenePrimitiveId } from '@/lib/storage/shared';

import {
  memoryStorage,
  OTHER_PARTY,
  PARTY,
  templateFromScene,
  throwingStorage,
} from '@tests/support/scene-template-fixtures';

/**
 * Пользовательские шаблоны (G5.3), localStorage: конверт с версией по ключу
 * стола, изоляция столов, битый JSON/чужие версии, лимит 20 и устойчивость к
 * недоступному storage. Данные никогда не уходят на сервер.
 */

describe('localStorage: чтение и запись', () => {
  it('хранит конверт с версией по ключу стола и изолирует столы', () => {
    const storage = memoryStorage();
    const template = templateFromScene();
    const added = addUserTemplate(storage, PARTY, template);
    expect(added.ok).toBe(true);
    expect(added.templates).toEqual([template]);
    expect([...storage.values.keys()]).toEqual([userTemplatesKey(PARTY)]);
    expect(userTemplatesKey(PARTY)).toBe(
      `${SCENE_USER_TEMPLATES_KEY_PREFIX}${PARTY}`,
    );
    expect(
      JSON.parse(storage.values.get(userTemplatesKey(PARTY)) ?? ''),
    ).toEqual({
      v: 2,
      templates: [template],
    });

    expect(readUserTemplates(storage, PARTY)).toEqual([template]);
    expect(readUserTemplates(storage, OTHER_PARTY)).toEqual([]);
    expect(readUserTemplates(storage, OTHER_PARTY)).not.toBe(
      readUserTemplates(storage, PARTY),
    );
    expect(readUserTemplates(null, PARTY)).toEqual([]);
    expect(readUserTemplates(throwingStorage(), PARTY)).toEqual([]);
    expect(browserUserTemplateStorage()).toBeNull();
  });

  it('переживает битый JSON, чужие версии и невалидные записи', () => {
    const storage = memoryStorage();
    const valid = templateFromScene();
    const valid2 = templateFromScene({ name: 'Второй' });
    valid2.id = 'tpl_0000000002';
    const key = userTemplatesKey(PARTY);

    storage.values.set(key, '{not json');
    expect(readUserTemplates(storage, PARTY)).toEqual([]);

    storage.values.set(key, JSON.stringify([valid]));
    expect(readUserTemplates(storage, PARTY)).toEqual([]);

    storage.values.set(key, JSON.stringify({ v: 3, templates: [valid] }));
    expect(readUserTemplates(storage, PARTY)).toEqual([]);

    storage.values.set(key, JSON.stringify({ v: 1, templates: 'nope' }));
    expect(readUserTemplates(storage, PARTY)).toEqual([]);

    storage.values.set(
      key,
      JSON.stringify({
        v: 2,
        templates: [
          valid,
          { ...valid, id: 'tpl_short' },
          { ...valid, id: 'tpl_0000000003', name: '   ' },
          { ...valid, id: 'tpl_0000000004', content: { primitives: 'bad' } },
          { ...valid, id: 'tpl_0000000005', createdAt: 'not-a-date' },
          valid2,
          { ...valid2, name: 'Дубль id' },
        ],
      }),
    );
    expect(readUserTemplates(storage, PARTY)).toEqual([valid, valid2]);
  });

  it('не доверяет ссылкам в ручном storage: снимает их при чтении', () => {
    const storage = memoryStorage();
    const template = templateFromScene();
    const tampered = {
      ...template,
      content: {
        ...template.content,
        tokens: [
          {
            id: 'tk_0000000009',
            kind: 'pc',
            memberId: 'm_0000000000',
            characterId: 'char_z',
            label: 'Взлом',
            x: 1,
            y: 1,
            size: 1,
            visible: true,
            showHp: true,
          },
        ],
      },
    };
    storage.values.set(
      userTemplatesKey(PARTY),
      JSON.stringify({ v: 2, templates: [tampered] }),
    );
    const [read] = readUserTemplates(storage, PARTY);
    expect(read.content.tokens).toHaveLength(1);
    expect(read.content.tokens[0].memberId).toBeUndefined();
    expect(read.content.tokens[0].characterId).toBeUndefined();
  });

  it('лимит 20: 21-й отклоняется, upsert того же id проходит', () => {
    const storage = memoryStorage();
    const templates: SceneUserTemplate[] = [];
    for (let index = 0; index < SCENE_USER_TEMPLATES_LIMIT; index += 1) {
      const template = templateFromScene({ name: `Шаблон ${index}` });
      template.id = `tpl_${String(index).padStart(10, '0')}`;
      templates.push(template);
      const result = addUserTemplate(storage, PARTY, template);
      expect(result.ok).toBe(true);
      expect(result.templates).toHaveLength(index + 1);
    }
    expect(readUserTemplates(storage, PARTY)).toHaveLength(
      SCENE_USER_TEMPLATES_LIMIT,
    );
    // Новый — в начало списка, как самый свежий.
    expect(readUserTemplates(storage, PARTY)[0].name).toBe('Шаблон 19');

    const extra = templateFromScene({ name: 'Лишний' });
    extra.id = 'tpl_0000000099';
    const rejected = addUserTemplate(storage, PARTY, extra);
    expect(rejected.ok).toBe(false);
    expect(rejected.reason).toBe('limit');
    expect(rejected.templates).toHaveLength(SCENE_USER_TEMPLATES_LIMIT);
    expect(readUserTemplates(storage, PARTY)).toHaveLength(
      SCENE_USER_TEMPLATES_LIMIT,
    );

    const replacement = templateFromScene({ name: 'Обновлённый' });
    replacement.id = templates[0].id;
    const updated = addUserTemplate(storage, PARTY, replacement);
    expect(updated.ok).toBe(true);
    expect(updated.templates).toHaveLength(SCENE_USER_TEMPLATES_LIMIT);
    expect(
      readUserTemplates(storage, PARTY).find(
        (item) => item.id === templates[0].id,
      )?.name,
    ).toBe('Обновлённый');
  });

  it('read отсекает записи сверх лимита и дубли id', () => {
    const storage = memoryStorage();
    const templates: SceneUserTemplate[] = [];
    for (let index = 0; index < SCENE_USER_TEMPLATES_LIMIT + 5; index += 1) {
      const template = templateFromScene({ name: `Шаблон ${index}` });
      template.id = `tpl_${String(index).padStart(10, '0')}`;
      templates.push(template);
    }
    storage.values.set(
      userTemplatesKey(PARTY),
      JSON.stringify({ v: 2, templates: [...templates, templates[0]] }),
    );
    const read = readUserTemplates(storage, PARTY);
    expect(read).toHaveLength(SCENE_USER_TEMPLATES_LIMIT);
    expect(read.map((item) => item.name)).toEqual(
      Array.from(
        { length: SCENE_USER_TEMPLATES_LIMIT },
        (_, i) => `Шаблон ${i}`,
      ),
    );
  });

  it('writeUserTemplates отбрасывает невалидное, add/remove/clear сообщают причины', () => {
    const storage = memoryStorage();
    const valid = templateFromScene();
    expect(
      writeUserTemplates(storage, PARTY, [
        valid,
        { ...valid, id: 'bad' } as SceneUserTemplate,
        valid,
      ]),
    ).toBe(true);
    expect(readUserTemplates(storage, PARTY)).toEqual([valid]);

    expect(addUserTemplate(storage, PARTY, { nope: true }).reason).toBe(
      'invalid',
    );
    expect(removeUserTemplate(storage, PARTY, 'tpl_0000000009')).toMatchObject({
      ok: false,
      reason: 'not-found',
    });
    expect(removeUserTemplate(storage, PARTY, valid.id)).toEqual({
      ok: true,
      templates: [],
    });
    expect(readUserTemplates(storage, PARTY)).toEqual([]);

    expect(addUserTemplate(storage, PARTY, valid).ok).toBe(true);
    expect(clearUserTemplates(storage, PARTY)).toBe(true);
    expect([...storage.values.keys()]).toEqual([]);
    expect(readUserTemplates(storage, PARTY)).toEqual([]);

    expect(addUserTemplate(throwingStorage(), PARTY, valid).reason).toBe(
      'storage',
    );
    expect(
      removeUserTemplate(throwingStorage(), PARTY, valid.id),
    ).toMatchObject({ ok: false, reason: 'not-found' });
    expect(writeUserTemplates(null, PARTY, [valid])).toBe(false);
    expect(clearUserTemplates(null, PARTY)).toBe(false);
  });
});

describe('normalizeUserTemplate / instantiateUserTemplate', () => {
  it('нормализует запись и отбрасывает лишние поля конверта', () => {
    const template = templateFromScene();
    const normalized = normalizeUserTemplate({
      ...template,
      name: '  Имя  ',
      extra: 'игнор',
    });
    expect(normalized?.name).toBe('Имя');
    expect(
      (normalized as unknown as Record<string, unknown>).extra,
    ).toBeUndefined();
    expect(
      normalizeUserTemplate({ ...template, id: 'grp_0000000000' }),
    ).toBeNull();
  });

  it('instantiate даёт новые id/группы и переносит содержимое', () => {
    const template = templateFromScene();
    const payload = instantiateUserTemplate(template);
    expect(payload.name).toBe('Тронный зал');
    expect(payload.primitives).toHaveLength(3);
    expect(payload.tokens).toHaveLength(2);
    const sourceIds = new Set(template.content.primitives.map((p) => p.id));
    for (const primitive of payload.primitives) {
      expect(sourceIds.has(primitive.id)).toBe(false);
      expect(isScenePrimitiveId(primitive.id)).toBe(true);
    }
    const groups = new Set(
      payload.primitives
        .map((primitive) => primitive.groupId)
        .filter((groupId): groupId is string => groupId !== undefined),
    );
    expect(groups.size).toBe(1);
    for (const groupId of groups) {
      expect(isSceneGroupId(groupId)).toBe(true);
      expect(groupId).not.toBe('grp_0000000001');
    }
    expect(
      payload.primitives.filter((primitive) => primitive.groupId !== undefined),
    ).toHaveLength(2);
    for (const token of payload.tokens) {
      expect(token.memberId).toBeUndefined();
      expect(token.characterId).toBeUndefined();
    }
    expect(instantiateUserTemplate(template, { name: 'Копия' }).name).toBe(
      'Копия',
    );
    const tampered = {
      ...template,
      content: { ...template.content, primitives: [{ id: 'sp_bad' }] },
    } as unknown as SceneUserTemplate;
    expect(() => instantiateUserTemplate(tampered)).toThrow(SceneTemplateError);
  });
});

describe('legacy v1 user templates → v12', () => {
  it('v1-конверт без режимов поднимает содержимое по v11-эвристике', () => {
    const storage = memoryStorage();
    const current = templateFromScene();
    const legacy = {
      ...current,
      content: {
        ...current.content,
        primitives: current.content.primitives.map((primitive) => {
          const copy = { ...primitive } as Record<string, unknown>;
          delete copy.wallMode;
          return copy;
        }),
      },
    };
    storage.values.set(
      userTemplatesKey(PARTY),
      JSON.stringify({ v: 1, templates: [legacy] }),
    );
    const [read] = readUserTemplates(storage, PARTY);
    const walls = read.content.primitives.filter(
      (primitive) => primitive.kind !== 'label' && primitive.role === 'wall',
    );
    expect(walls).toHaveLength(2);
    for (const primitive of walls) {
      expect(primitive).toMatchObject({ wallMode: 'area' });
    }
  });
});
