import { z, type ZodType } from 'zod';

import {
  FIELD_LIMITS,
  idString,
  listOf,
  noteString,
  shortString,
} from '../shared/limits';
import { noteTabsSchema } from '../shared/schemas';
import {
  SANDBOX_CONDITION_KINDS,
  SANDBOX_ITEM_STATUSES,
  SANDBOX_PURCHASE_KINDS,
  type SandboxCharacter,
} from './types';

/**
 * Схема листа песочницы. Числовые домены ограничены (`1…99`): без `min`/`max`
 * негативный контракт (`plugin-conformance.test.ts`) принимает `stats.might:
 * 999`, и лист с невалидной характеристикой сохраняется. Границы — часть
 * контракта плагина, а не только UI.
 *
 * Верхний уровень — `z.looseObject`: хост кладёт в файл служебные поля
 * (`userId`, время создания), которых нет в типе редакции. Строгая `z.object`
 * молча вырезала бы их при сохранении. Вложенные структуры — тоже
 * `looseObject`: новая версия плагина не должна терять чужие поля при
 * пересохранении.
 */

/** Диапазон итога: сумма двух характеристик 2…198 плюс ручная поправка. */
const TOTAL_MIN = 2 - 999;
const TOTAL_MAX = 198 + 999;

const itemSchema = z.looseObject({
  id: idString(),
  name: z.string().max(FIELD_LIMITS.name),
  qty: z.number().int().min(0).max(FIELD_LIMITS.quantity),
  weight: z.number().min(0).max(FIELD_LIMITS.weight),
  status: z.enum(SANDBOX_ITEM_STATUSES),
  notes: noteString(),
});

const purchaseSchema = z.looseObject({
  id: idString(),
  label: z.string().max(FIELD_LIMITS.name),
  kind: z.enum(SANDBOX_PURCHASE_KINDS),
  cost: z.number().int().min(0).max(FIELD_LIMITS.money),
  createdAt: z.string().max(FIELD_LIMITS.short),
});

const conditionSchema = z.looseObject({
  id: idString(),
  kind: z.enum(SANDBOX_CONDITION_KINDS),
  name: z.string().max(FIELD_LIMITS.name),
  severity: shortString().optional(),
  effect: z.string().max(FIELD_LIMITS.note).optional(),
  notes: noteString().optional(),
  source: shortString().optional(),
});

export const sandboxCharacterSchema = z.looseObject({
  id: z.string().min(1).max(FIELD_LIMITS.id),
  name: z.string().max(FIELD_LIMITS.name),
  systemId: z.string().optional(),
  gameSystem: z.string().optional(),
  schemaVersion: z.number().optional(),
  rank: z.string().max(FIELD_LIMITS.short),
  origin: shortString(),
  role: shortString(),
  stats: z.object({
    might: z.number().int().min(1).max(99),
    wits: z.number().int().min(1).max(99),
  }),
  manualTotal: z.number().int().min(-999).max(999),
  total: z.number().int().min(TOTAL_MIN).max(TOTAL_MAX),
  items: listOf(itemSchema),
  /** Потолок взят грубо: точную сумму задаёт правило, а не схема. */
  carryWeight: z.number().min(0).max(1_000_000_000),
  xp: z.object({
    earned: z.number().int().min(0).max(FIELD_LIMITS.experience),
    spent: z.number().int().min(0).max(FIELD_LIMITS.experience),
  }),
  xpFree: z
    .number()
    .int()
    .min(-FIELD_LIMITS.experience)
    .max(FIELD_LIMITS.experience),
  purchases: listOf(purchaseSchema),
  conditions: listOf(conditionSchema),
  notes: z.string().max(FIELD_LIMITS.long),
  noteTabs: noteTabsSchema.optional(),
  companion: z
    .looseObject({
      id: idString(),
      name: z.string().max(FIELD_LIMITS.name),
      kind: shortString(),
      notes: noteString(),
    })
    .optional(),
}) satisfies ZodType<SandboxCharacter>;
