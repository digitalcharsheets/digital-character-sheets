import type { CharacterInvariantIssue } from '../types';
import { isChosenMulticlass } from './progression-rules';
import type { DnD5eCharacter } from './types';

/**
 * ─── LANDMARK: DND5E INVARIANTS ────────────────────────────────────────────
 * Межполевые правила 5e, которые zod-схема выразить не может: хост вызывает
 * `validate` после схемы и derive на создании и сохранении. Отклоняются
 * только новые нарушения — старый лист с таким нарушением продолжает
 * сохраняться, пока патч его не ухудшает.
 *
 * Что проверяем (PHB):
 *   • мультикласс: суммарные уровни активных веток оставляют хотя бы один
 *     уровень основному классу, нет двух записей одного класса; включённый
 *     флаг без выбранных классов допустим (класс выбирают позже), а
 *     выключенный флаг со списком веток — нет;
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
    // Пустой список и ветка без класса (`class: ''`) — промежуточное
    // состояние формы: флаг можно включить до выбора класса, а нетронутый
    // Add не занимает уровни. Ветки с `isDisabled` — «приостановленный»
    // мультикласс: опыт опустил уровень ниже суммы веток, и лист должен
    // сохраняться, чтобы введённый XP и возврат к прежнему уровню не терялись.
    const active = multiclasses.filter(
      (entry) => !entry.isDisabled && isChosenMulticlass(entry),
    );
    if (active.length > 0) {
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
        if (entry.isDisabled || !isChosenMulticlass(entry)) return;
        const key = entry.class.trim().toLocaleLowerCase('en');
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
