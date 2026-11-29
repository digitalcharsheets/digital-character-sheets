import type { NormalizeOptions, NormalizeResult } from '@/games/types';

import { FIELD_LIMITS } from '../shared/limits';
import { carryWeightOf, freeExperience, totalScore } from './rules';
import {
  SANDBOX_CONDITION_KINDS,
  SANDBOX_ITEM_STATUSES,
  SANDBOX_PURCHASE_KINDS,
  type SandboxCharacter,
  type SandboxCondition,
  type SandboxConditionKind,
  type SandboxItem,
  type SandboxItemStatus,
  type SandboxPurchase,
  type SandboxPurchaseKind,
  type SandboxXp,
} from './types';

/**
 * ─── LANDMARK: EXAMPLE NORMALIZE ───────────────────────────────────────────
 * Приведение legacy/импортированного листа песочницы к её типу. Без
 * `applyDefaults` это только копия записи и приведение типов (нормализация
 * при старте); с ним пустые текстовые поля заполняются, как при импорте.
 *
 * Идемпотентна: повторный вызов на уже нормализованном листе ничего не
 * меняет и не порождает предупреждений. Требование контракта (SDK v1):
 * `normalize` есть у каждого плагина, иначе импорт legacy-данных ветвится
 * по игре в ядре.
 *
 * Массивы и `xp` создаются всегда, как и `stats`: схема требует их наличия, а
 * лист без коллекции не должен падать на сохранении. Производные поля
 * пересчитываются теми же формулами, что `derive`.
 */

const DEFAULT_STATS = { might: 10, wits: 10 } as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function integerIn(value: unknown, min: number, max: number, fallback = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.trunc(value), min), max);
}

function numberIn(value: unknown, min: number, max: number, fallback = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}

/** Запись после нормализации: `stats` всегда с обеими характеристиками. */
function withStats(value: unknown): Record<string, number> {
  const stats = isRecord(value) ? value : {};
  return {
    might: typeof stats.might === 'number' ? stats.might : DEFAULT_STATS.might,
    wits: typeof stats.wits === 'number' ? stats.wits : DEFAULT_STATS.wits,
  };
}

/** Спутник необязателен; если он есть, поля приводятся к строкам. */
function withCompanion(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const companion = value;
  const id = typeof companion.id === 'string' ? companion.id.trim() : '';
  if (!id) return undefined;
  return {
    id,
    name: text(companion.name),
    kind: text(companion.kind),
    notes: text(companion.notes),
  };
}

/**
 * Коллекция: строка без `id` не адресуема (нельзя ни переставить, ни
 * удалить), поэтому она отбрасывается с предупреждением, а не получает id
 * из воздуха — иначе нормализация перестала бы быть идемпотентной.
 */
function withItems(value: unknown, warnings: string[]): SandboxItem[] {
  if (!Array.isArray(value)) return [];
  const items: SandboxItem[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) {
      warnings.push('sandbox: пропущена запись items — не объект');
      continue;
    }
    const id = text(entry.id).trim();
    if (!id) {
      warnings.push('sandbox: пропущена запись items без id');
      continue;
    }
    const status = SANDBOX_ITEM_STATUSES.includes(
      entry.status as SandboxItemStatus,
    )
      ? (entry.status as SandboxItemStatus)
      : 'carried';
    items.push({
      id,
      name: text(entry.name),
      qty: integerIn(entry.qty, 0, FIELD_LIMITS.quantity, 0),
      weight: numberIn(entry.weight, 0, FIELD_LIMITS.weight, 0),
      status,
      notes: text(entry.notes),
    });
  }
  return items;
}

function withPurchases(value: unknown, warnings: string[]): SandboxPurchase[] {
  if (!Array.isArray(value)) return [];
  const purchases: SandboxPurchase[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) {
      warnings.push('sandbox: пропущена запись purchases — не объект');
      continue;
    }
    const id = text(entry.id).trim();
    if (!id) {
      warnings.push('sandbox: пропущена запись purchases без id');
      continue;
    }
    const kind = SANDBOX_PURCHASE_KINDS.includes(
      entry.kind as SandboxPurchaseKind,
    )
      ? (entry.kind as SandboxPurchaseKind)
      : 'gear';
    purchases.push({
      id,
      label: text(entry.label),
      kind,
      cost: integerIn(entry.cost, 0, FIELD_LIMITS.money, 0),
      createdAt: text(entry.createdAt),
    });
  }
  return purchases;
}

function withConditions(
  value: unknown,
  warnings: string[],
): SandboxCondition[] {
  if (!Array.isArray(value)) return [];
  const conditions: SandboxCondition[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) {
      warnings.push('sandbox: пропущена запись conditions — не объект');
      continue;
    }
    const id = text(entry.id).trim();
    if (!id) {
      warnings.push('sandbox: пропущена запись conditions без id');
      continue;
    }
    const kind = SANDBOX_CONDITION_KINDS.includes(
      entry.kind as SandboxConditionKind,
    )
      ? (entry.kind as SandboxConditionKind)
      : 'injury';
    conditions.push({
      id,
      kind,
      name: text(entry.name),
      severity: text(entry.severity),
      effect: text(entry.effect),
      notes: text(entry.notes),
      source: text(entry.source),
    });
  }
  return conditions;
}

function withXp(value: unknown): SandboxXp {
  const xp = isRecord(value) ? value : {};
  return {
    earned: integerIn(xp.earned, 0, FIELD_LIMITS.experience, 0),
    spent: integerIn(xp.spent, 0, FIELD_LIMITS.experience, 0),
  };
}

export function normalizeSandbox(
  raw: Readonly<Record<string, unknown>>,
  options: NormalizeOptions = {},
): NormalizeResult<SandboxCharacter> {
  const character: Record<string, unknown> = { ...raw };
  const warnings: string[] = [];

  if (options.applyDefaults) {
    if (typeof character.rank !== 'string' || character.rank === '') {
      character.rank = 'Novice';
    }
    if (typeof character.notes !== 'string') character.notes = '';
  }
  if (typeof character.origin !== 'string') character.origin = '';
  if (typeof character.role !== 'string') character.role = '';

  // Структура характеристик нужна и без `applyDefaults`: лист без `stats`
  // не пройдёт схему, а частичный объект терял бы вторую характеристику.
  const stats = withStats(character.stats);
  character.stats = stats;

  const items = withItems(character.items, warnings);
  const purchases = withPurchases(character.purchases, warnings);
  const conditions = withConditions(character.conditions, warnings);
  const xp = withXp(character.xp);
  const manualTotal = integerIn(character.manualTotal, -999, 999, 0);

  character.items = items;
  character.purchases = purchases;
  character.conditions = conditions;
  character.xp = xp;
  character.manualTotal = manualTotal;
  character.total = totalScore(stats.might, stats.wits, manualTotal);
  character.carryWeight = carryWeightOf(items);
  character.xpFree = freeExperience(xp);

  const companion = withCompanion(character.companion);
  if (companion) {
    character.companion = companion;
  } else {
    delete character.companion;
  }

  return {
    character: character as unknown as SandboxCharacter,
    warnings,
  };
}
