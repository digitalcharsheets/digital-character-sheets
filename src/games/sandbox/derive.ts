import { carryWeightOf, freeExperience, totalScore } from './rules';
import type { SandboxCharacter } from './types';

/**
 * ─── LANDMARK: SANDBOX DERIVE ──────────────────────────────────────────────
 * Пересчёт производных: итог листа, вес переносимого и свободный опыт.
 * Формулы — в `rules.ts`; здесь только сборка нового документа без мутации
 * входа.
 *
 * Три блока намеренно разные по источнику: итог зависит от характеристик и
 * ручной поправки, вес — от коллекции, свободный опыт — от журнала. Так
 * видно, что `derive` умеет считать не только «поле + поле», а любой срез
 * листа, и что сервер и клиент получают одно и то же значение.
 *
 * Частичный документ не должен ронять сохранение: отсутствующие структуры
 * дают нули, а не `TypeError` (см. `rules.ts`).
 */
export function deriveSandbox(character: SandboxCharacter): SandboxCharacter {
  return {
    ...character,
    total: totalScore(
      character.stats?.might,
      character.stats?.wits,
      character.manualTotal,
    ),
    carryWeight: carryWeightOf(character.items),
    xpFree: freeExperience(character.xp),
  };
}
