import { carryWeightOf, freeExperience, totalScore } from './rules';
import type { SandboxItem, SandboxXp } from './types';

/**
 * ─── LANDMARK: EXAMPLE MIGRATIONS ─────────────────────────────────────────
 * Цепочка версий листа песочницы: `1 → 2` убирает legacy-дискриминант
 * `edition`, `2 → 3` добавляет производное `total`, `3 → 4` — коллекции,
 * покупки, состояния, опыт и ручную поправку. Шаги идемпотентны и
 * возвращают документ целиком — так же, как у боевых плагинов.
 *
 * `3 → 4` не удаляет ни одного поля (`removes: []` в манифесте): старый лист
 * открывается, а не превращается в новый. Производные поля шаг пересчитывает
 * теми же формулами, что `derive`, иначе мигрированный лист показывал бы итог
 * от старых чисел.
 */
export function migrateV1toV2(
  character: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const next = { ...character };
  delete next.edition;
  return next;
}

/**
 * `total` — производное значение; при переносе считаем его из характеристик,
 * а если их нет — берём дефолтную сумму. Шаг не трогает `schemaVersion`:
 * версию выставляет раннер после цепочки.
 */
export function migrateV2toV3(
  character: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  if (typeof character.total === 'number') return { ...character };
  const stats =
    character.stats && typeof character.stats === 'object'
      ? (character.stats as Record<string, unknown>)
      : {};
  const might = typeof stats.might === 'number' ? stats.might : 10;
  const wits = typeof stats.wits === 'number' ? stats.wits : 10;
  return { ...character, total: might + wits };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function integerFrom(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.trunc(value)
    : fallback;
}

/**
 * v3 → v4: новые структуры заполняются пустыми значениями, а производные
 * пересчитываются. Поля, которых нет в v3, появляются; существующие не
 * перезаписываются, поэтому повторный прогон на уже мигрированном листе
 * ничего не меняет.
 */
export function migrateV3toV4(
  character: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...character };
  const stats = isRecord(next.stats) ? next.stats : {};
  const might = integerFrom(stats.might, 10);
  const wits = integerFrom(stats.wits, 10);
  const manualTotal = integerFrom(next.manualTotal, 0);

  if (typeof next.origin !== 'string') next.origin = '';
  if (typeof next.role !== 'string') next.role = '';
  if (!Array.isArray(next.items)) next.items = [];
  if (!Array.isArray(next.purchases)) next.purchases = [];
  if (!Array.isArray(next.conditions)) next.conditions = [];

  const xpSource = isRecord(next.xp) ? next.xp : {};
  const xp: SandboxXp = {
    earned: integerFrom(xpSource.earned, 0),
    spent: integerFrom(xpSource.spent, 0),
  };

  next.manualTotal = manualTotal;
  next.xp = xp;
  next.total = totalScore(might, wits, manualTotal);
  next.carryWeight = carryWeightOf(next.items as SandboxItem[]);
  next.xpFree = freeExperience(xp);

  return next;
}
