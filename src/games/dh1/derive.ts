import { rankForCharacter, resolveCharacterClass } from './dark-heresy-ranks';
import { movementFromCharacter } from './movement';
import { closeTraining } from './skill-training';
import type { DH1Character } from './types';

/**
 * ─── LANDMARK: DH1 DERIVE ──────────────────────────────────────────────────
 * В dh1 в файле лежат производные значения, которые обязаны совпадать на
 * листе, в JSON и Excel: кумулятивность тренировки навыка (`plus30` без
 * `plus20` не существует), актуальные `rank`/`characterClass` и движение.
 *
 * Ранг и класс — снимок создания, который обязан следовать за опытом и
 * карьерой: иначе шапка, карточка и экспорт расходятся с правилами. Лист без
 * карьеры оставляет свои значения — это legacy/свободный лист.
 *
 * Движение зависит от эффективной Ловкости (база + 5 за ступень), а не только
 * от базы при создании; иначе после покупки характеристики лист показывал бы
 * одно, а выгрузка — другое.
 *
 * Пересчёт чистый и идемпотентный; он не создаёт и не удаляет поля: если
 * карьеры и ранга в документе нет, трогать нечего.
 */
export function deriveDh1(character: DH1Character): DH1Character {
  const next: DH1Character = { ...character };
  if (next.careerPath) {
    next.rank = rankForCharacter(next);
    next.characterClass = resolveCharacterClass(next);
  }

  const withMovement: DH1Character = {
    ...next,
    movement: movementFromCharacter(next),
  };

  // Неполный документ (черновик, legacy) не должен ломать сохранение: правим
  // только те структуры, которые в нём есть.
  if (!Array.isArray(next.skills)) return withMovement;
  return {
    ...withMovement,
    skills: next.skills.map((skill) => ({
      ...skill,
      training: closeTraining(skill.training),
    })),
  };
}
