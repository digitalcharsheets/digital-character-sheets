import type {
  SceneBackground,
  SceneGrid,
  SceneRecord,
  SceneTexture,
} from '@/lib/scene';
import { createDerivedCache, getFileSignature } from '@/lib/storage';

import { listSceneFiles, readSceneFile, sortByCreatedAt } from './scenes-store';

/**
 * ─── LANDMARK: PARTY SCENE SUMMARIES ──────────────────────────────────────
 * Сводка сцены для списков стола кэшируется по подписи файла. Список по-прежнему
 * делает readdir и stat каждого файла, поэтому внешняя правка меняет подпись и
 * видна на следующем чтении, но повторный список не читает и не нормализует
 * полную сцену. Вход в кэш — только успешно разобранная сцена; битый/удалённый
 * файл в кэш не попадает.
 *
 * Сводка хранит и поля раскладки (родитель, порталы, сетка, фон), чтобы
 * `listPartyScenes` проверял ссылочную целостность без полных сцен. Токены
 * считаются здесь же: игрок получает только primitiveCount, поэтому скрытые
 * токены не раскрываются даже числом.
 */
export interface SceneSummaryEntry {
  id: string;
  name: string;
  grid: SceneGrid;
  background: SceneBackground;
  texture: SceneTexture;
  rev: number;
  createdAt: string;
  updatedAt: string;
  primitiveCount: number;
  tokenCount: number;
  visibleTokenCount: number;
  visibleToPlayers: boolean;
  chapterId?: string;
  locationId?: string;
  portals: readonly { id: string; targetSceneId: string }[];
}

const sceneSummaryCache = createDerivedCache<SceneSummaryEntry>({
  max: 4096,
  maxBytes: 4 * 1024 * 1024,
  ttlMs: 5 * 60_000,
});

/** Наблюдаемость кэша сводок сцен: только размеры и байты. */
export function sceneSummaryCacheStats(): {
  entries: number;
  max: number;
  bytes: number;
  maxBytes: number;
} {
  return sceneSummaryCache.stats();
}

function summarize(record: SceneRecord): SceneSummaryEntry {
  return {
    id: record.id,
    name: record.name,
    grid: record.grid,
    background: record.background,
    texture: record.texture,
    rev: record.rev,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    primitiveCount: record.primitives.length,
    tokenCount: record.tokens.length,
    visibleTokenCount: record.tokens.filter((token) => token.visible).length,
    visibleToPlayers: record.visibleToPlayers,
    ...(record.chapterId === undefined ? {} : { chapterId: record.chapterId }),
    ...(record.locationId === undefined
      ? {}
      : { locationId: record.locationId }),
    portals: (record.portals ?? []).map((portal) => ({
      id: portal.id,
      targetSceneId: portal.targetSceneId,
    })),
  };
}

/**
 * Сводки всех читаемых сцен стола в порядке `createdAt`/`id` (как `readScenes`).
 * `memberIds` нужен нормализации сцены при промахе кэша; на саму сводку
 * состав участников не влияет.
 */
export async function listSceneSummaries(
  partyId: string,
  memberIds: ReadonlySet<string>,
): Promise<SceneSummaryEntry[]> {
  const files = await listSceneFiles(partyId);
  const entries = await Promise.all(
    files.map(async ({ id, file }) => {
      const signature = await getFileSignature(file);
      if (!signature) return null;
      return sceneSummaryCache.getOrLoad(
        `${partyId}\u0000${id}\u0000${signature}`,
        async () => {
          const record = await readSceneFile(partyId, id, memberIds);
          return record ? summarize(record) : null;
        },
      );
    }),
  );
  return sortByCreatedAt(
    entries.filter((entry): entry is SceneSummaryEntry => entry !== null),
  );
}
