import type { SystemId } from '../types';

/**
 * ─── LANDMARK: SHARED_CHARACTER_TYPES ──────────────────────────────────────
 * Типы листа, не зависящие от игры/редакции. Живут отдельно от `lib/types`,
 * чтобы модули игр (`src/games/<id>/`) могли импортировать их, не подтягивая
 * клиентский фасад и не создавая циклов.
 *
 * Здесь только данные; поведение — в модулях и `src/lib`.
 */

/** Общая часть любого листа. */
export interface CharacterBase {
  id: string;
  name: string;
  characterClass: string;
  /**
   * Машинный ID редакции (значение `plugin.json#id`) — единственный
   * дискриминант листа. Файл без него считается неопознанным (`plugin_missing`).
   */
  systemId?: SystemId;
  backstory: string;
  notes: string;
  /** Дополнительные вкладки заметок; опциональны. */
  noteTabs?: NoteTab[];
  questLog: Quest[];
  /** Версия формата файла листа; файл без неё считается неподдерживаемым. */
  schemaVersion?: number;
}

/**
 * Дополнительная вкладка заметок. Первая вкладка — поле `notes`; здесь только
 * дополнительные, поэтому `notes` остаётся совместимым с экспортом и шарингом.
 */
export interface NoteTab {
  id: string;
  title: string;
  body: string;
}

/** Универсальный счётчик-ресурс (бой, дом. правила, способности). */
export interface CombatResource {
  id: string;
  description: string;
  current: number;
  max: number;
  notes?: string;
}

/** Цель квестового задания. */
export interface QuestObjective {
  id: string;
  text: string;
  completed: boolean;
}

/** Запись квестового журнала (общая для всех игр). */
export interface Quest {
  id: string;
  title: string;
  status: 'active' | 'completed';
  description: string;
  createdAt: string;
  updatedAt: string;
  // Optional UX fields (backward compatible)
  priority?: 'main' | 'side' | 'personal';
  notes?: string;
  rewards?: string;
  npcs?: string;
  locations?: string;
  objectives?: QuestObjective[];
}

/**
 * Текст в обеих локалях сайта: замороженное значение листа (бэкфилл 0.22.0).
 * Хранится в самом листе, чтобы смена языка не подменяла пользовательский
 * текст образцом.
 */
export interface LocalizedText {
  en?: string;
  ru?: string;
}
