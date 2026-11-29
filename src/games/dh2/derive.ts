import { movementFromCharacter } from './movement';
import { closeTraining } from './skill-training';
import type { DH2Character } from './types';

/**
 * ─── LANDMARK: DH2 DERIVE ──────────────────────────────────────────────────
 * В файле лежат производные значения: кумулятивность тренировки навыка
 * (`+30`) и темпы движения. Движение зависит от эффективной Ловкости, поэтому
 * пересчитывается при сохранении, иначе лист и выгрузка расходятся.
 *
 * Пересчёт чистый и идемпотентный; состав полей не меняет.
 */
export function deriveDh2(character: DH2Character): DH2Character {
  const withMovement: DH2Character = {
    ...character,
    movement: movementFromCharacter(character),
  };

  // Неполный документ (черновик, legacy) не должен ломать сохранение: правим
  // только те структуры, которые в нём есть.
  if (!Array.isArray(character.skills)) return withMovement;
  return {
    ...withMovement,
    skills: character.skills.map((skill) => ({
      ...skill,
      training: closeTraining(skill.training),
    })),
  };
}
