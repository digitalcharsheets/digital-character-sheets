/**
 * Общие хелперы импорт-тестов раскладки: временный data-dir, стол мастера,
 * глава с локацией, сцена с размещением, экспорт/импорт стола и чтение сцен
 * по имени. Живут в support, чтобы `import-layout*`, `import-legacy-folder` и
 * `import.test.ts` не копировали один и тот же каркас.
 */

import { afterEach, beforeEach, expect, vi } from 'vitest';

import { resetWriteSeqGuard } from '@/lib/characters';
import { buildTableExport } from '@/lib/export-utils';
import {
  createChapter,
  createLocation,
  createParty,
  createPartyScene,
  getPartyScene,
  listPartyScenes,
  placeScene,
  readPartyRecord,
  type PartyChapterRecord,
  type PartyLocationRecord,
  type PartyRecordV1,
  type PlaceSceneTarget,
} from '@/lib/parties';
import type { PortableTable } from '@/lib/portable-table';
import type { SceneRecord } from '@/lib/scene';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import { removeDir, useTempDataDir } from '@tests/support';
import { meta } from '@tests/support/export-fixtures';
import {
  exportAs,
  IMPORT_TEST_DATE,
  importAs,
} from '@tests/support/export-import-api';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';

export interface ImportLayoutEnvOptions {
  /** Ожидаемые сбои импорт логирует JSON-событием в `console.error`; тест их глушит. */
  muteImportErrors?: boolean;
}

/**
 * Temp data-dir и сброс state-guards на каждый тест. Вызывать один раз на
 * файл на верхнем уровне — регистрирует `beforeEach`/`afterEach`.
 */
export function setupImportLayoutEnv(
  options: ImportLayoutEnvOptions = {},
): void {
  let dataDir = '';
  let errorSpy: ReturnType<typeof vi.spyOn> | undefined;
  beforeEach(() => {
    dataDir = useTempDataDir();
    resetWriteSeqGuard();
    resetAuthRateLimits();
    if (options.muteImportErrors) {
      errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    }
  });
  afterEach(() => {
    errorSpy?.mockRestore();
    errorSpy = undefined;
    removeDir(dataDir);
    resetWriteSeqGuard();
  });
}

/** Стол мастера, с которого тесты раскладки начинают сценарий. */
export async function newParty(ownerUid: string): Promise<PartyRecordV1> {
  return createParty({
    name: 'Стол мастера',
    description: 'Кампания',
    systemId: PARTY_TEST_SYSTEM,
    ownerUid,
    ownerDisplayName: 'Master',
  });
}

export interface SceneInputOptions {
  grid?: { unit: 'ft' | 'm'; size: number; cols?: number; rows?: number };
  background?: 'stone-dark' | 'paper' | 'none';
}

/** Вход `createPartyScene` с дефолтами тестов (24×16, ft 5, stone-dark). */
export function sceneInput(name: string, options: SceneInputOptions = {}) {
  return {
    name,
    grid: {
      cols: options.grid?.cols ?? 24,
      rows: options.grid?.rows ?? 16,
      unit: options.grid?.unit ?? 'ft',
      size: options.grid?.size ?? 5,
    },
    background: options.background ?? 'stone-dark',
  };
}

export interface ChapterLocationOptions {
  chapterName?: string;
  locationName?: string;
  unit?: 'ft' | 'm';
  size?: number;
  background?: 'stone-dark' | 'paper' | 'none';
  cols?: number;
  rows?: number;
}

/**
 * Глава с локацией под неё: частый каркас теста (по умолчанию «Акт I» и
 * «Замок» на сетке ft 5 со `stone-dark`). Возвращает записи, а не обёртки
 * мутаций, чтобы тестам были нужны только id и имена.
 */
export async function createChapterLocation(
  party: PartyRecordV1,
  uid: string,
  options: ChapterLocationOptions = {},
): Promise<{ chapter: PartyChapterRecord; location: PartyLocationRecord }> {
  const chapter = await createChapter(party, uid, {
    name: options.chapterName ?? 'Акт I',
  });
  const location = await createLocation(party, uid, {
    chapterId: chapter.chapter.id,
    name: options.locationName ?? 'Замок',
    ...(options.cols === undefined ? {} : { cols: options.cols }),
    ...(options.rows === undefined ? {} : { rows: options.rows }),
    grid: { unit: options.unit ?? 'ft', size: options.size ?? 5 },
    background: options.background ?? 'stone-dark',
  });
  return { chapter: chapter.chapter, location: location.location };
}

/** Создать сцену и сразу поставить её в главу/локацию (или оставить без родителя). */
export async function createPlacedScene(
  party: PartyRecordV1,
  uid: string,
  name: string,
  target: PlaceSceneTarget,
  options: SceneInputOptions = {},
): Promise<SceneRecord> {
  const scene = await createPartyScene(party, uid, sceneInput(name, options));
  if (target.kind !== 'none') {
    await placeScene(party, uid, scene.id, target);
  }
  return scene;
}

/** Экспорт стола владельцем через `GET /api/export?tableId=` (как в UI). */
export async function exportPartyTable(
  cookie: string,
  partyId: string,
): Promise<PortableTable> {
  const table = await exportAs(cookie, `?tableId=${partyId}`);
  return table as PortableTable;
}

/** Сцены импортированного стола: список и карта по имени. */
export async function importedScenes(party: PartyRecordV1, uid: string) {
  const list = await listPartyScenes(party, uid);
  const details = await Promise.all(
    list.scenes.map((summary) => getPartyScene(party, uid, summary.id)),
  );
  return { list, byName: new Map(details.map((item) => [item.name, item])) };
}

/** Одна сцена импортированного стола по имени; отсутствие — ошибка теста. */
export async function sceneByName(
  party: PartyRecordV1,
  uid: string,
  name: string,
): Promise<SceneRecord> {
  const list = await listPartyScenes(party, uid);
  const found = list.scenes.find((summary) => summary.name === name);
  expect(found, name).toBeDefined();
  return getPartyScene(party, uid, found!.id);
}

async function requireImportedTable(cookie: string, payload: unknown) {
  const res = await importAs(cookie, payload);
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.tables).toHaveLength(1);
  return { body, party: (await readPartyRecord(body.tables[0].id))! };
}

/** Импорт 5.2-стола: конверт собирается тем же `buildTableExport`, что и в UI. */
export function importPortableTable(cookie: string, table: PortableTable) {
  return requireImportedTable(
    cookie,
    buildTableExport(table, IMPORT_TEST_DATE),
  );
}

/**
 * Импорт legacy-таблицы без канонизации: `folder` и отсутствие структуры
 * должны дойти до парсера, поэтому конверт собирается вручную.
 */
export function importLegacyTable(
  cookie: string,
  table: unknown,
  version = '5.0',
) {
  return requireImportedTable(cookie, {
    metadata: meta('table', { version }),
    table,
  });
}
