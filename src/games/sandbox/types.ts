import type { CharacterRecord } from '@/games/types';

import type { NoteTab } from '../shared/types';

/** ─── LANDMARK: EXAMPLE PLUGIN TYPES ──────────────────────────────────────
 * Тестовая игра: минимальный лист с именем, рангом, двумя характеристиками,
 * заметками и необязательным спутником. Показывает, что новая игра — это
 * папка + манифест + собственные типы/схема/лист/форма, без правок ядра.
 *
 * Набор структур намеренно шире «двух полей»: предметы, покупки, состояния и
 * опыт — это минимальные данные, на которых держатся переносимые паттерны
 * (перетаскивание, журнал, состояния). Домен при этом остаётся нейтральным,
 * чтобы копия не притащила чужую игровую семантику.
 */

/**
 * `systemId` песочницы: один источник для модуля, дефолтов и нормализации.
 * Два литерала в разных файлах разошлись бы при переименовании шаблона.
 */
export const SANDBOX_SYSTEM_ID = 'sandbox' as const;

export const SANDBOX_STATS = ['might', 'wits'] as const;
export type SandboxStat = (typeof SANDBOX_STATS)[number];

/** Статус предмета: «потеряно» не попадает в итоговый вес и в экспорт. */
export const SANDBOX_ITEM_STATUSES = ['carried', 'lost'] as const;
export type SandboxItemStatus = (typeof SANDBOX_ITEM_STATUSES)[number];

/**
 * Вложенная сущность листа с виртуальным id `companion-<id>`: ядро знает
 * только формат id, а ищет и обновляет её плагин (`findEmbedded` /
 * `updateEmbedded`).
 */
export interface SandboxCompanion {
  id: string;
  name: string;
  kind: string;
  notes: string;
}

/** Строка коллекции. Порядок массива — это порядок на листе. */
export interface SandboxItem {
  id: string;
  name: string;
  qty: number;
  /** Вес одной единицы; итог считает `carryWeightOf`. */
  weight: number;
  status: SandboxItemStatus;
  notes: string;
}

/** Вид покупки: журнал опыта группирует записи и подписывает их. */
export const SANDBOX_PURCHASE_KINDS = ['advance', 'gear'] as const;
export type SandboxPurchaseKind = (typeof SANDBOX_PURCHASE_KINDS)[number];

/** Запись журнала покупок: подпись замораживается на момент покупки. */
export interface SandboxPurchase {
  id: string;
  label: string;
  kind: SandboxPurchaseKind;
  cost: number;
  createdAt: string;
}

/** Вид состояния: структурная запись вместо текста в заметках. */
export const SANDBOX_CONDITION_KINDS = ['injury', 'boon', 'curse'] as const;
export type SandboxConditionKind = (typeof SANDBOX_CONDITION_KINDS)[number];

export interface SandboxCondition {
  id: string;
  kind: SandboxConditionKind;
  name: string;
  severity?: string;
  effect?: string;
  notes?: string;
  source?: string;
}

/** Опыт хранится двумя числами: свободное значение вычисляет машина. */
export interface SandboxXp {
  earned: number;
  spent: number;
}

export interface SandboxCharacter extends CharacterRecord {
  systemId?: string;
  gameSystem?: string;
  rank: string;
  origin: string;
  role: string;
  stats: Record<SandboxStat, number>;
  /** Ручная поправка к сумме характеристик; сбрасывается кнопкой на листе. */
  manualTotal: number;
  /** Производное поле: сумма характеристик плюс `manualTotal`. */
  total: number;
  items: SandboxItem[];
  /** Производное поле: вес только `status: 'carried'`. */
  carryWeight: number;
  xp: SandboxXp;
  /** Производное поле: `xp.earned − xp.spent`, может быть отрицательным. */
  xpFree: number;
  purchases: SandboxPurchase[];
  conditions: SandboxCondition[];
  notes: string;
  noteTabs?: NoteTab[];
  companion?: SandboxCompanion;
}
