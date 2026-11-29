import { carryFromCharacter } from './carry';
import { movementFromCharacter } from './movement';
import { closeTraining } from './skill-training';
import type { DH2Character } from './types';

/**
 * ─── LANDMARK: DH2 DERIVE ──────────────────────────────────────────────────
 * В файле лежат производные значения: кумулятивность тренировки навыка
 * (`+30`), темпы движения и грузоподъёмность. Движение зависит от эффективной
 * Ловкости, груз — от суммы бонусов Силы и Выносливости и от инвентаря;
 * поэтому оба пересчитываются при сохранении, иначе лист и выгрузка расходятся.
 *
 * Пересчёт чистый и идемпотентный; состав полей не меняет.
 */
export function deriveDh2(character: DH2Character): DH2Character {
  const carried = character.carry
    ? { ...character.carry, ...carryFromCharacter(character) }
    : undefined;
  const withDerived: DH2Character = {
    ...character,
    movement: movementFromCharacter(character),
    ...(carried ? { carry: carried } : {}),
  };

  // Неполный документ (черновик, legacy) не должен ломать сохранение: правим
  // только те структуры, которые в нём есть.
  if (!Array.isArray(character.skills)) return withDerived;
  return {
    ...withDerived,
    skills: character.skills.map((skill) => ({
      ...skill,
      training: closeTraining(skill.training),
    })),
  };
}
