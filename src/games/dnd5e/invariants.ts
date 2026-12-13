import type { CharacterInvariantIssue } from '../types';
import type { DnD5eCharacter } from './types';

/**
 * ─── LANDMARK: DND5E INVARIANTS ────────────────────────────────────────────
 * Межполевые правила 5e, которые zod-схема выразить не может: хост вызывает
 * `validate` после схемы и derive на создании и сохранении. Отклоняются
 * только новые нарушения — старый лист с таким нарушением продолжает
 * сохраняться, пока патч его не ухудшает.
 *
 * Что проверяем (PHB):
 *   • мультикласс: есть активные классы, суммарные уровни оставляют хотя бы
 *     один уровень основному классу, нет двух записей одного класса;
 *   • экспертиза возможна только при владении навыком.
 *
 * Лимит настройки 3 остаётся предупреждением UI: удалять предметы нельзя.
 */
export function validateDnd5e(
  character: DnD5eCharacter,
): readonly CharacterInvariantIssue[] {
  const issues: CharacterInvariantIssue[] = [];
  const multiclasses = character.multiclasses ?? [];

  if (character.isMulticlass) {
    const active = multiclasses.filter((entry) => !entry.isDisabled);
    if (active.length === 0) {
      // Все ветки отключены — это «приостановленный» мультикласс: опыт
      // опустил уровень ниже суммы веток. Такой лист должен сохраняться,
      // иначе снижение опыта (и возврат к нему) невозможно, а введённый XP
      // теряется. Совсем пустой список при включённом флаге — ошибка.
      if (multiclasses.length === 0) {
        issues.push({
          path: 'multiclasses',
          message: 'Multiclassing is on but no class is listed',
        });
      }
    } else {
      const multiclassLevels = active.reduce(
        (sum, entry) => sum + entry.level,
        0,
      );
      if (character.level - multiclassLevels < 1) {
        issues.push({
          path: 'multiclasses',
          message: `Multiclass levels (${multiclassLevels}) leave no level for the primary class`,
        });
      }
      const seen = new Set<string>();
      multiclasses.forEach((entry, index) => {
        if (entry.isDisabled) return;
        const key = entry.class.trim().toLocaleLowerCase('en');
        if (!key) return;
        if (seen.has(key)) {
          issues.push({
            path: `multiclasses.${index}.class`,
            message: `Duplicate class "${entry.class}"`,
          });
          return;
        }
        seen.add(key);
      });
    }
  } else if (multiclasses.length > 0) {
    issues.push({
      path: 'isMulticlass',
      message: 'Classes are listed but multiclassing is off',
    });
  }

  character.skills.forEach((skill, index) => {
    if (skill.expertise && !skill.proficient) {
      issues.push({
        path: `skills.${index}.expertise`,
        message: `Expertise "${skill.name}" requires proficiency`,
      });
    }
  });

  return issues;
}
