import { FIELD_LIMITS } from '../shared/limits';
import { freeExperience } from './rules';
import type { SandboxPurchase, SandboxPurchaseKind, SandboxXp } from './types';

/**
 * ─── LANDMARK: PROGRESSION RULES ──────────────────────────────────────────
 * Покупка — чистый патч: журнал, потраченный опыт и свободный остаток
 * считаются вместе, поэтому строку журнала нельзя сохранить без списания, а
 * удаление строки не может «забыть» вернуть цену.
 *
 * Проверки мягкие: `purchaseIssues` возвращает машинные коды, а решение
 * «покупать всё равно» остаётся за игроком и ГМ. Запрещает только пустая
 * подпись — строку без названия потом невозможно опознать в журнале.
 */
export type PurchaseIssue = 'empty-label' | 'no-xp';

function newPurchaseId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return `purchase-${cryptoApi.randomUUID()}`;
  }
  return `purchase-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(Math.trunc(value), min), max);
}

export function purchaseIssues(
  label: string,
  cost: number,
  xp: SandboxXp,
): PurchaseIssue[] {
  const issues: PurchaseIssue[] = [];
  if (label.trim() === '') issues.push('empty-label');
  if (cost > freeExperience(xp)) issues.push('no-xp');
  return issues;
}

export interface BuyPurchaseInput {
  label: string;
  kind: SandboxPurchaseKind;
  cost: number;
  /** Фиксированный id/дата — только для тестов и демо. */
  id?: string;
  createdAt?: string;
}

/**
 * Патч листа. Псевдоним, а не интерфейс: `updateCharacter` принимает
 * `Partial<Character>` с индексной сигнатурой, и только объектный тип даёт
 * неявную индексную сигнатуру без приведения типов на границе плагина.
 */
export type ProgressionPatch = {
  purchases: SandboxPurchase[];
  xp: SandboxXp;
  xpFree: number;
};

/** Добавить покупку и списать её стоимость; `spent` не уходит ниже нуля. */
export function buyPurchase(
  purchases: readonly SandboxPurchase[],
  xp: SandboxXp,
  input: BuyPurchaseInput,
): ProgressionPatch {
  const cost = clampInt(input.cost, 0, FIELD_LIMITS.money);
  const nextXp: SandboxXp = {
    earned: clampInt(xp.earned, 0, FIELD_LIMITS.experience),
    spent: clampInt(xp.spent + cost, 0, FIELD_LIMITS.experience),
  };
  const purchase: SandboxPurchase = {
    id: input.id ?? newPurchaseId(),
    label: input.label.trim(),
    kind: input.kind,
    cost,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
  return {
    purchases: [...purchases, purchase],
    xp: nextXp,
    xpFree: freeExperience(nextXp),
  };
}

/**
 * Удалить покупку и вернуть ровно её стоимость. Верхняя граница `spent`
 * защищает старый лист, где опыт правили руками: возврат не должен сделать
 * потраченное отрицательным.
 */
export function removePurchase(
  purchases: readonly SandboxPurchase[],
  xp: SandboxXp,
  id: string,
): ProgressionPatch {
  const entry = purchases.find((purchase) => purchase.id === id);
  const nextXp: SandboxXp = {
    earned: clampInt(xp.earned, 0, FIELD_LIMITS.experience),
    spent: clampInt(xp.spent - (entry?.cost ?? 0), 0, FIELD_LIMITS.experience),
  };
  return {
    purchases: purchases.filter((purchase) => purchase.id !== id),
    xp: nextXp,
    xpFree: freeExperience(nextXp),
  };
}
