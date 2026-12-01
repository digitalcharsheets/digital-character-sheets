import { FIELD_LIMITS } from '../shared/limits';
import { STAT_UPGRADE_STEP } from './dh-stats';
import {
  enforceDh2Fields,
  ensureConditions,
  migrateGender,
  migrateLegacyFields,
} from './normalize';

/**
 * ─── LANDMARK: DH2 MIGRATIONS ──────────────────────────────────────────────
 * Цепочка версий схемы листа DH2: `1 → 7`.
 *
 *   1 → 2  дискриминант редакции (`systemId`, legacy `edition` убран);
 *   2 → 3  поля 1-й редакции перенесены в notes, появились `influence` и
 *          `fatigue2nd` (2e-generation);
 *   3 → 4  состояния стали структурными записями `conditions`;
 *   4 → 5  пол — каноническим кодом (`gender`);
 *   5 → 6  замороженный текст пророчества (бэкфилл 0.22.0) — без правок данных.
 *   6 → 7  ступени Influence перенесены в базовое значение, флаги очищены:
 *          в правилах 2e у Влияния нет покупок за опыт;
 *   7 → 8  у умений удалено поле `type`: в правилах 2e нет деления
 *          basic/advanced.
 *
 * Шаги вызывают те же фазовые функции, что и `normalize`, поэтому цепочка и
 * нормализация не могут разойтись.
 */

type RawRecord = Record<string, unknown>;

/** v1 → v2: дискриминант редакции. */
export function migrateDh2V1toV2(
  character: Readonly<RawRecord>,
  _warnings: string[],
): RawRecord {
  const next: RawRecord = { ...character };
  delete next.edition;
  return next;
}

/** v2 → v3: 2e-generation — поля DH1 в notes, влияние и усталость 2e. */
export function migrateDh2V2toV3(
  character: Readonly<RawRecord>,
  warnings: string[],
): RawRecord {
  const next: RawRecord = { ...character };
  migrateLegacyFields(next, warnings);
  enforceDh2Fields(next, warnings);
  return next;
}

/** v3 → v4: состояния стали структурными записями. */
export function migrateDh2V3toV4(
  character: Readonly<RawRecord>,
  _warnings: string[],
): RawRecord {
  const next: RawRecord = { ...character };
  ensureConditions(next);
  return next;
}

/** v4 → v5: пол хранится кодом. */
export function migrateDh2V4toV5(
  character: Readonly<RawRecord>,
  warnings: string[],
): RawRecord {
  const next: RawRecord = { ...character };
  migrateGender(next, warnings);
  return next;
}

/**
 * v5 → v6: появляются необязательные `divinationText`/`divinationEffectText`
 * (бэкфилл 0.22.0). Шаг ничего не переписывает: у старых листов полей просто
 * нет, а UI покажет образец.
 */
export function migrateDh2V5toV6(
  character: Readonly<RawRecord>,
  _warnings: string[],
): RawRecord {
  return { ...character };
}

/**
 * v6 → v7: у Влияния больше нет ступеней повышения — в правилах 2e оно
 * меняется по сюжету и решению ГМ, а не покупается за опыт. Прибавку за уже
 * отмеченные ступени переносим в базовое значение, чтобы итоговое Влияние на
 * листе не изменилось; флаги очищаем.
 */
export function migrateDh2V6toV7(
  character: Readonly<RawRecord>,
  _warnings: string[],
): RawRecord {
  const next: RawRecord = { ...character };
  const upgrades = next.statUpgrades;
  if (!upgrades || typeof upgrades !== 'object' || Array.isArray(upgrades)) {
    return next;
  }
  const influence = (upgrades as RawRecord).influence;
  if (!Array.isArray(influence)) return next;
  const steps = influence.filter((value) => value === true).length;
  if (steps === 0) return next;

  const statsRaw = next.stats;
  const stats =
    statsRaw && typeof statsRaw === 'object' && !Array.isArray(statsRaw)
      ? { ...(statsRaw as RawRecord) }
      : {};
  const base =
    typeof stats.influence === 'number' && Number.isFinite(stats.influence)
      ? stats.influence
      : 0;
  // Верхняя граница схемы: иначе перенесённая прибавка сделает лист
  // невалидным для сохранения (характеристика 0–100).
  stats.influence = Math.min(
    FIELD_LIMITS.stat,
    base + steps * STAT_UPGRADE_STEP,
  );
  next.stats = stats;
  next.statUpgrades = {
    ...(upgrades as RawRecord),
    influence: [false, false, false, false, false],
  };
  return next;
}

/**
 * v7 → v8: у умений 2e нет деления basic/advanced. Поле `type` удаляем,
 * чтобы лист и экспорт не несли признак, которого нет в правилах.
 */
export function migrateDh2V7toV8(
  character: Readonly<RawRecord>,
  _warnings: string[],
): RawRecord {
  const next: RawRecord = { ...character };
  const skills = next.skills;
  if (!Array.isArray(skills)) return next;

  next.skills = skills.map((skill) => {
    if (!skill || typeof skill !== 'object' || Array.isArray(skill))
      return skill;
    if (!('type' in skill)) return skill;
    const copy = { ...(skill as RawRecord) };
    delete copy.type;
    return copy;
  });
  return next;
}
