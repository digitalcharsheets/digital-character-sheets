import type { PartyRecordV1 } from './record';

/**
 * ─── LANDMARK: PARTY LIVE TOPICS ──────────────────────────────────────────
 * Контракт инвалидаций стола. Адресат — SSE-поток стола; данные по-прежнему
 * живут только в GET. Общие темы описывают ресурс, тема `scene:<id>` —
 * конкретную сцену. Скрытые сцены и заметки фильтруются адаптером по правам,
 * поэтому идентификатор темы не является правом доступа.
 */
export const PARTY_TOPICS = {
  meta: 'party.meta',
  roster: 'party.roster',
  notes: 'party.notes',
  handouts: 'party.handouts',
  journal: 'party.journal',
  scenes: 'party.scenes',
  display: 'party.display',
} as const;

const SCENE_TOPIC_PREFIX = 'scene:';

export function sceneTopic(sceneId: string): string {
  return `${SCENE_TOPIC_PREFIX}${sceneId}`;
}

export function sceneIdFromTopic(topic: string): string | null {
  if (!topic.startsWith(SCENE_TOPIC_PREFIX)) return null;
  const sceneId = topic.slice(SCENE_TOPIC_PREFIX.length);
  return sceneId || null;
}

export interface PartyChangeTopics {
  topics: string[];
  revisions: Record<string, number>;
}

function changed(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) !== JSON.stringify(right);
}

/**
 * Темы, которые меняет запись `party.json`. Это запасной вывод для мутаций
 * верхнего уровня; точечные пути (контент сцены, документы) передают свой
 * набор явно. Поля, меняющие только `rev`/`updatedAt`, тем не дают: иначе
 * любое движение токена возвращало бы карточку и весь список сцен.
 */
export function derivePartyChangeTopics(
  previous: PartyRecordV1,
  next: PartyRecordV1,
): PartyChangeTopics {
  const topics = new Set<string>();
  const metaChanged =
    previous.name !== next.name ||
    previous.description !== next.description ||
    previous.systemId !== next.systemId ||
    previous.archivedAt !== next.archivedAt ||
    changed(previous.settings, next.settings) ||
    changed(previous.members, next.members) ||
    changed(previous.grants, next.grants) ||
    previous.grantsRev !== next.grantsRev;
  if (metaChanged) topics.add(PARTY_TOPICS.meta);

  const rosterChanged =
    changed(previous.members, next.members) ||
    changed(previous.grants, next.grants) ||
    previous.grantsRev !== next.grantsRev ||
    previous.settings.playersSeeRoster !== next.settings.playersSeeRoster ||
    previous.settings.playersSeeOtherCharacters !==
      next.settings.playersSeeOtherCharacters;
  if (rosterChanged) topics.add(PARTY_TOPICS.roster);

  if (
    previous.settings.playersSeeHandouts !== next.settings.playersSeeHandouts
  ) {
    topics.add(PARTY_TOPICS.handouts);
  }
  if (previous.settings.playersSeeJournal !== next.settings.playersSeeJournal) {
    topics.add(PARTY_TOPICS.journal);
  }
  if (
    previous.activeSceneId !== next.activeSceneId ||
    previous.scenesRev !== next.scenesRev ||
    changed(previous.sceneOrder, next.sceneOrder) ||
    changed(previous.chapters, next.chapters) ||
    changed(previous.locations, next.locations)
  ) {
    topics.add(PARTY_TOPICS.scenes);
  }
  if (changed(previous.display, next.display)) {
    topics.add(PARTY_TOPICS.display);
  }
  if (previous.archivedAt !== next.archivedAt) {
    topics.add(PARTY_TOPICS.display);
  }

  const revisions: Record<string, number> = {};
  if (topics.has(PARTY_TOPICS.meta)) revisions[PARTY_TOPICS.meta] = next.rev;
  if (topics.has(PARTY_TOPICS.scenes)) {
    revisions[PARTY_TOPICS.scenes] = next.scenesRev;
  }
  return { topics: [...topics].sort(), revisions };
}
