import type { VitalLike } from '@/lib/vitals';

/**
 * Витрина листа, нужная GM-превью и ведению: только здоровье. Полная
 * `PartySummaryData` приходит с ростера, но сцена знает лишь эти поля —
 * ядро не зависит от доменной модели стола.
 */
export interface SceneRosterSummary {
  /** id виталия здоровья редакции (`hp`, `wounds`); без него — по `isHealth`/id. */
  readonly healthVitalId?: string;
  /** Виталии витрины: значение — строка плагина (`38/45`). */
  readonly vitals: readonly VitalLike[];
}

/**
 * Минимальная форма ростера, нужная редактору и панели свойств сцены: кто
 * доступен для привязки к токену, как подписать лист и каким цветом рисовать
 * PC-токен. Полный `RosterEntryView` остаётся в parties; сцена зависит от
 * этой формы, а не от доменной модели стола.
 */
export interface SceneRosterEntry {
  memberId: string;
  memberColor: string;
  characterId: string;
  characterName: string | null;
  kind: 'pc' | 'npc' | 'enemy' | 'ally';
  available: boolean;
  /**
   * Витрина листа: `/characters` отдаёт её GM при `mode: 'sheet'` и
   * доступном листе; нужна для живых HP связанных токенов в GM-превью и
   * ведении. Без неё токен остаётся на ручных виталиях.
   */
  summary?: SceneRosterSummary;
}
