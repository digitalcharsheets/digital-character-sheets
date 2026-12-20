/**
 * Игровые инварианты DH1: дубли навыков. Схема их пропускает, хук `validate`
 * обязан отклонить новое нарушение, но не блокировать старый лист, который
 * уже содержит дубли, при правке другого поля.
 */

import { describe, expect, it } from 'vitest';

import {
  validateCharacterData,
  validateCharacterPatch,
} from '@/lib/characters';

import { createDh1Defaults } from '../../defaults';
import { dh1Module } from '../../index';
import type { DH1Character, Skill } from '../../types';

function sheet(): DH1Character {
  return {
    ...createDh1Defaults({ name: 'Инвариант', careerPath: 'Adept' }),
    id: 'invariant-sheet',
    systemId: 'dh1',
  } as DH1Character;
}

function skill(id: string, name: string, type: Skill['type'] = 'basic') {
  return {
    id,
    name,
    notes: '',
    type,
    training: { skilled: true, plus10: false, plus20: false, plus30: false },
  } satisfies Skill;
}

function withDuplicateSkills(base: DH1Character): DH1Character {
  const skills = [skill('skill-1', 'Awareness'), skill('skill-2', 'awareness')];
  return { ...base, skills } as unknown as DH1Character;
}

describe('validate DH1', () => {
  it('находит дубли навыков с путём поля', () => {
    const issues = dh1Module.validate?.(withDuplicateSkills(sheet())) ?? [];
    expect(issues).toHaveLength(1);
    expect(issues[0].path).toBe('skills.1.name');
    expect(issues[0].message.toLowerCase()).toContain('awareness');
  });

  it('чистый лист и пустые имена нарушений не дают', () => {
    expect(dh1Module.validate?.(sheet()) ?? []).toEqual([]);
    expect(
      dh1Module.validate?.({
        ...sheet(),
        skills: [skill('s1', ''), skill('s2', '   ')],
      } as unknown as DH1Character) ?? [],
    ).toEqual([]);
  });

  it('одинаковые названия в разных категориях — тоже дубль', () => {
    const issues =
      dh1Module.validate?.({
        ...sheet(),
        skills: [
          skill('s1', 'Dodge', 'basic'),
          skill('s2', 'Dodge', 'advanced'),
        ],
      } as unknown as DH1Character) ?? [];
    expect(issues).toHaveLength(1);
    expect(issues[0].path).toBe('skills.1.name');
  });
});

describe('инварианты DH1 в серверной валидации', () => {
  it('создание с дублем — invalid_invariant', () => {
    const result = validateCharacterData(
      dh1Module,
      withDuplicateSkills(sheet()) as unknown as Record<string, unknown>,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid_invariant');
    expect(result.issues[0].path).toBe('skills.1.name');
  });

  it('патч, добавляющий дубль, отклоняется', () => {
    const current = sheet();
    const patch = withDuplicateSkills(sheet()).skills;
    const result = validateCharacterPatch(
      dh1Module,
      current as unknown as Record<string, unknown>,
      { skills: patch } as Record<string, unknown>,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid_invariant');
  });

  it('старый лист с дублем можно сохранить при правке другого поля', () => {
    const legacy = withDuplicateSkills(sheet());
    const result = validateCharacterPatch(
      dh1Module,
      legacy as unknown as Record<string, unknown>,
      { name: 'Переименован' },
    );

    expect(result.ok).toBe(true);
  });

  it('чистый лист с двумя разными навыками проходит', () => {
    const clean = {
      ...sheet(),
      skills: [skill('s1', 'Awareness'), skill('s2', 'Dodge')],
    } as unknown as DH1Character;
    const result = validateCharacterData(
      dh1Module,
      clean as unknown as Record<string, unknown>,
    );
    expect(result.ok).toBe(true);
  });
});
