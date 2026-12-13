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
}
