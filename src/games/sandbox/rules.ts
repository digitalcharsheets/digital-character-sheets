import type { SandboxItem, SandboxXp } from './types';

/**
 * ─── LANDMARK: SANDBOX RULES ───────────────────────────────────────────────
 * Чистые формулы листа. Живут отдельно от `derive`, `defaults` и миграций,
 * потому что их вызывают все четыре: сохранённое значение, черновик, старый
 * файл и пересчёт на записи обязаны считаться одной функцией. Копия формулы
 * в дефолтах и в `derive` разошлась бы после первой правки.
 *
 * Функции терпят отсутствующие/нечисловые поля: лист на этапе редактирования
 * может быть частичным, и падение здесь сорвало бы сохранение.
 */

function finite(value: number | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Итог листа: сумма характеристик плюс ручная поправка. */
export function totalScore(
  might: number | undefined,
  wits: number | undefined,
  manualTotal = 0,
): number {
  return (
    Math.trunc(finite(might)) +
    Math.trunc(finite(wits)) +
    Math.trunc(finite(manualTotal))
  );
}

/**
 * Вес переносимого: только `carried`, количество умножается на вес единицы.
 * Округление до тысячных убирает хвосты плавающей точки, которые иначе
 * попадают в историю и Excel как «3.5000000000000004».
 */
export function carryWeightOf(
  items: readonly SandboxItem[] | undefined,
): number {
  const total = (items ?? []).reduce((sum, item) => {
    if (!item || item.status !== 'carried') return sum;
    return sum + finite(item.qty) * finite(item.weight);
  }, 0);
  return Math.round(total * 1000) / 1000;
}

/** Свободный опыт: начислено минус потрачено, без клампа (минус — сигнал). */
export function freeExperience(xp: SandboxXp | undefined): number {
  return Math.trunc(finite(xp?.earned)) - Math.trunc(finite(xp?.spent));
}
