/**
 * Игровые инварианты DH2: дубли навыков. Схема их пропускает, хук `validate`
 * обязан отклонить новое нарушение, но не блокировать старый лист, который
 * уже содержит дубли, при правке другого поля.
 */

import { describe, expect, it } from 'vitest';

import {
  validateCharacterData,
  validateCharacterPatch,
} from '@/lib/character-payload';

import { createDh2Defaults } from '../../defaults';
import { dh2Module } from '../../index';
import type { DH2Character } from '../../types';

function sheet(): DH2Character {
  return {
    ...createDh2Defaults({ name: 'Инвариант' }),
    id: 'invariant-sheet',
    systemId: 'dh2',
  } as DH2Character;
}

function skill(id: string, name: string) {
  return {
    id,
    name,
    notes: '',
    training: { skilled: true, plus10: false, plus20: false, plus30: false },
  };
}

function withDuplicateSkills(base: DH2Character): DH2Character {
  const skills = [skill('skill-1', 'Awareness'), skill('skill-2', 'awareness')];
  return { ...base, skills } as unknown as DH2Character;
}

describe('validate DH2', () => {
  it('находит дубли навыков с путём поля', () => {
    const issues = dh2Module.validate?.(withDuplicateSkills(sheet())) ?? [];
    expect(issues).toHaveLength(1);
    expect(issues[0].path).toBe('skills.1.name');
    expect(issues[0].message.toLowerCase()).toContain('awareness');
  });

  it('чистый лист нарушений не даёт', () => {
    expect(dh2Module.validate?.(sheet()) ?? []).toEqual([]);
  });
});

describe('инварианты в серверной валидации', () => {
  it('создание с дублем — invalid_invariant', () => {
    const result = validateCharacterData(
      dh2Module,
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
      dh2Module,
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
      dh2Module,
      legacy as unknown as Record<string, unknown>,
      { name: 'Переименован' },
    );

    expect(result.ok).toBe(true);
  });
});
