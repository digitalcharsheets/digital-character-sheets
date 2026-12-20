import type { CharacterInvariantIssue } from '../types';
import type { DH1Character } from './types';

/**
 * ─── LANDMARK: DH1 INVARIANTS ──────────────────────────────────────────────
 * Межполевые правила 1e, которые zod-схема выразить не может: один навык не
 * занимает две строки списка. Хост вызывает `validate` после схемы/derive;
 * дубли в старом листе не блокируют правку другого поля
 * (`validateCharacterPatch`), отклоняется только новое нарушение.
 *
 * Ранг, класс и ступени тренировки — производные: `derive` пересчитывает их
 * из карьеры, опыта и выборов развилок, поэтому сервер уже авторитетен для
 * EXP-порогов. Отрицательный остаток опыта — предупреждение UI (красная
 * цифра), а не отказ; выборы развилок вне графа и незакрытые ступени
 * характеристик осознанно допускаются у старых листов, поэтому инвариантом
 * не являются.
 */
export function validateDh1(
  character: DH1Character,
): readonly CharacterInvariantIssue[] {
  const seen = new Set<string>();
  const issues: CharacterInvariantIssue[] = [];
  for (const [index, skill] of (character.skills ?? []).entries()) {
    const key = skill.name.trim().toLocaleLowerCase('en');
    if (!key) continue;
    if (seen.has(key)) {
      issues.push({
        path: `skills.${index}.name`,
        message: `Duplicate skill "${skill.name}"`,
      });
      continue;
    }
    seen.add(key);
  }
  return issues;
}
