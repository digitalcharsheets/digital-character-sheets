/**
 * ─── LANDMARK: DND5E REST ──────────────────────────────────────────────────
 * Эффекты отдыха по PHB. Кнопка «Продолжительный отдых» раньше сбрасывала
 * ВСЕ потраченные кости хитов и ничего больше; по правилам долгий отдых
 * восстанавливает все хиты, половину потраченных костей, все ячейки, снимает
 * один уровень истощения, обнуляет временные хиты и спасброски от смерти.
 *
 * Считаем чистыми функциями: лист персонажа и лист спутника используют один
 * и тот же код, тесты не требуют React.
 */

export interface SpellSlotState {
  max: number;
  current: number;
}

/** Поля листа, которые участвуют в отдыхе (общие у персонажа и спутника). */
export interface RestState {
  level?: number;
  hitPoints?: { current: number; max: number };
  temporaryHitPoints?: number;
  deathSaves?: { successes: number; failures: number };
  hitDiceUsed?: Record<string, number>;
  exhaustion?: number;
  spellSlots?: Record<string, SpellSlotState>;
}

/**
 * Вернуть потраченные кости хитов: не больше половины общего числа (вниз).
 * Порядок восстановления — порядок ключей в записи `hitDiceUsed` (класс,
 * которым играли раньше, восстанавливается первым).
 */
function restoreSpentHitDice(
  used: Readonly<Record<string, number>>,
  totalDice: number,
): Record<string, number> {
  const allowance = Math.max(0, Math.floor(totalDice / 2));
  const next: Record<string, number> = { ...used };
  let left = allowance;
  for (const className of Object.keys(next)) {
    if (left <= 0) break;
    const spent = Math.max(0, next[className] ?? 0);
    const restored = Math.min(spent, left);
    next[className] = spent - restored;
    left -= restored;
  }
  return next;
}

/**
 * Патч долгого отдыха по PHB (Long Rest, Temporary Hit Points, Death Saves).
 * Без хотя бы 1 хита отдых не даёт пользы — возвращаем пустой патч.
 */
export function longRestPatch(state: RestState): Partial<RestState> {
  if (!state.hitPoints || state.hitPoints.current < 1) return {};
  const max = state.hitPoints.max;
  const patch: Partial<RestState> = {
    hitPoints: { current: max, max },
    temporaryHitPoints: 0,
    deathSaves: { successes: 0, failures: 0 },
    hitDiceUsed: restoreSpentHitDice(state.hitDiceUsed ?? {}, state.level ?? 1),
    exhaustion: Math.max(0, (state.exhaustion ?? 0) - 1),
  };
  if (state.spellSlots) {
    patch.spellSlots = Object.fromEntries(
      Object.entries(state.spellSlots).map(([level, slot]) => [
        level,
        { max: slot.max, current: slot.max },
      ]),
    );
  }
  return patch;
}
