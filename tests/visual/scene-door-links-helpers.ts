import { expect, type BrowserContext, type Page } from '@playwright/test';

import type { ScenePortal, ScenePrimitive, SceneRecord } from '@/lib/scene';

import {
  DOOR_LINKS_BACKGROUND,
  DOOR_LINKS_CELL,
  DOOR_LINKS_GRID,
  DOOR_LINKS_LOCATION_NAME,
  DOOR_LINKS_MANUAL,
  DOOR_LINKS_PLACEMENTS,
  DOOR_LINKS_POINTS,
  DOOR_LINKS_PRIMITIVES,
  DOOR_LINKS_SCENE_NAMES,
  doorLinksManualPortal,
} from '../support/scene-door-links';
import {
  expectMapPreviewsReady,
  openLocationOverview,
  openScratchScenesTab,
  seedScratchParty,
} from './editor-helpers';
import { openLocationPanel } from './location-label-helpers';

/**
 * ─── LANDMARK: SCENE DOOR LINKS VISUAL HELPERS ────────────────────────────
 * Общая обвязка сценария авто-связи дверей для desktop- и tablet-спек:
 * сид временного стола «Door links» (West room, Middle hall, East room),
 * PATCH дверей и ручного перехода Middle→East, чтение GM-записей и проверки
 * диалога/итоговых стрелок.
 *
 * Сценарий: West↔Middle связывается автоматически, Middle→East уже связан
 * ручным переходом и пропускается, West↔East — несоседние и не связываются.
 */

export interface DoorLinksScratch {
  partyId: string;
  locationId: string;
  westId: string;
  middleId: string;
  eastId: string;
  manual: ScenePortal;
}

interface DoorLinksPlanWant {
  pairs: Array<{ sourceId: string; targetId: string }>;
  skipped: Array<{
    sourceId: string;
    targetId: string;
    reason: 'already-linked' | 'no-door' | 'no-match' | 'limit';
  }>;
}

async function patchScene(
  page: Page,
  partyId: string,
  sceneId: string,
  data: { primitives?: ScenePrimitive[]; portals?: ScenePortal[] },
): Promise<SceneRecord> {
  const response = await page.request.patch(
    `/api/parties/${partyId}/scenes/${sceneId}`,
    { headers: { 'If-Match': '*' }, data },
  );
  expect(response.status(), `PATCH сцены ${sceneId}`).toBe(200);
  const body = (await response.json()) as { scene: SceneRecord };
  return body.scene;
}

/** Временный стол сценария: три сцены в ряд, двери и ручной переход. */
export async function seedDoorLinksParty(
  page: Page,
  context: BrowserContext,
): Promise<DoorLinksScratch> {
  const scratch = await seedScratchParty(page, context, {
    name: 'Door links scratch',
    chapters: ['Chapter One'],
    locations: [
      {
        chapter: 0,
        name: DOOR_LINKS_LOCATION_NAME,
        cols: 48,
        rows: 32,
        grid: DOOR_LINKS_CELL,
        background: DOOR_LINKS_BACKGROUND,
        scenes: [
          {
            name: DOOR_LINKS_SCENE_NAMES.west,
            grid: DOOR_LINKS_GRID,
            x: DOOR_LINKS_PLACEMENTS.west.x,
            y: DOOR_LINKS_PLACEMENTS.west.y,
          },
          {
            name: DOOR_LINKS_SCENE_NAMES.middle,
            grid: DOOR_LINKS_GRID,
            x: DOOR_LINKS_PLACEMENTS.middle.x,
            y: DOOR_LINKS_PLACEMENTS.middle.y,
          },
          {
            name: DOOR_LINKS_SCENE_NAMES.east,
            grid: DOOR_LINKS_GRID,
            x: DOOR_LINKS_PLACEMENTS.east.x,
            y: DOOR_LINKS_PLACEMENTS.east.y,
          },
        ],
      },
    ],
  });
  const locationId = scratch.locationIds[0];
  const westId = scratch.sceneIds[DOOR_LINKS_SCENE_NAMES.west];
  const middleId = scratch.sceneIds[DOOR_LINKS_SCENE_NAMES.middle];
  const eastId = scratch.sceneIds[DOOR_LINKS_SCENE_NAMES.east];
  expect(locationId, 'локация сценария дверей создана').toBeTruthy();
  expect(westId, 'сцена West room создана').toBeTruthy();
  expect(middleId, 'сцена Middle hall создана').toBeTruthy();
  expect(eastId, 'сцена East room создана').toBeTruthy();

  const manual = doorLinksManualPortal(eastId);
  await patchScene(page, scratch.partyId, westId, {
    primitives: DOOR_LINKS_PRIMITIVES.west,
  });
  await patchScene(page, scratch.partyId, middleId, {
    primitives: DOOR_LINKS_PRIMITIVES.middle,
    portals: [manual],
  });
  await patchScene(page, scratch.partyId, eastId, {
    primitives: DOOR_LINKS_PRIMITIVES.east,
  });
  return {
    partyId: scratch.partyId,
    locationId,
    westId,
    middleId,
    eastId,
    manual,
  };
}

/** Открыть обзор локации сценария и дождаться превью трёх сцен. */
export async function openDoorLinksOverview(
  page: Page,
  scratch: DoorLinksScratch,
): Promise<void> {
  await openScratchScenesTab(page, scratch.partyId);
  await openLocationOverview(page, DOOR_LINKS_LOCATION_NAME);
  await expectMapPreviewsReady(page, 3);
}

/** Свежая GM-запись сцены: примитивы и порталы для проверок и повтора. */
export async function readDoorLinksScene(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<SceneRecord> {
  const response = await page.request.get(
    `/api/parties/${partyId}/scenes/${sceneId}`,
  );
  expect(response.ok(), `GET сцены ${sceneId}`).toBe(true);
  const body = (await response.json()) as { scene: SceneRecord };
  return body.scene;
}

/** Пары и пропуски в открытом диалоге подтверждения (порядок значим). */
export async function expectDoorLinksPlan(
  page: Page,
  want: DoorLinksPlanWant,
): Promise<void> {
  const dialog = page.getByTestId('door-links-dialog');
  await expect(dialog).toBeVisible();
  const pairs = dialog.getByTestId('door-link-pair');
  await expect(pairs).toHaveCount(want.pairs.length);
  for (const [index, pair] of want.pairs.entries()) {
    await expect(pairs.nth(index)).toHaveAttribute(
      'data-source-scene-id',
      pair.sourceId,
    );
    await expect(pairs.nth(index)).toHaveAttribute(
      'data-target-scene-id',
      pair.targetId,
    );
  }
  const skips = dialog.getByTestId('door-link-skip');
  await expect(skips).toHaveCount(want.skipped.length);
  for (const [index, skip] of want.skipped.entries()) {
    await expect(skips.nth(index)).toHaveAttribute(
      'data-source-scene-id',
      skip.sourceId,
    );
    await expect(skips.nth(index)).toHaveAttribute(
      'data-target-scene-id',
      skip.targetId,
    );
    await expect(skips.nth(index)).toHaveAttribute('data-reason', skip.reason);
  }
}

/**
 * Ожидаемый план сценария-фикстуры: West→Middle в работу, Middle–East уже
 * связан ручным переходом и пропускается.
 */
export async function expectSeedDoorLinksPlan(
  page: Page,
  scratch: DoorLinksScratch,
): Promise<void> {
  await expectDoorLinksPlan(page, {
    pairs: [{ sourceId: scratch.westId, targetId: scratch.middleId }],
    skipped: [
      {
        sourceId: scratch.middleId,
        targetId: scratch.eastId,
        reason: 'already-linked',
      },
    ],
  });
}

export interface DoorLinksAutoIds {
  westPortalId: string;
  middlePortalId: string;
}

const PORTAL_ID = /^po_[0-9A-HJKMNP-TV-Z]{10}$/;

/**
 * Проверить серверный итог авто-связи: взаимные порталы West↔Middle в точках
 * дверей, ручной Middle→East цел, East и несоседняя пара West↔East не
 * затронуты, дублей нет.
 */
export async function expectSavedDoorLinks(
  page: Page,
  scratch: DoorLinksScratch,
): Promise<DoorLinksAutoIds> {
  const west = await readDoorLinksScene(page, scratch.partyId, scratch.westId);
  const middle = await readDoorLinksScene(
    page,
    scratch.partyId,
    scratch.middleId,
  );
  const east = await readDoorLinksScene(page, scratch.partyId, scratch.eastId);

  const westPortals = west.portals ?? [];
  const middlePortals = middle.portals ?? [];
  expect(westPortals, 'West room: один авто-портал').toHaveLength(1);
  expect(westPortals[0]).toMatchObject({
    targetSceneId: scratch.middleId,
    x: DOOR_LINKS_POINTS.westDoor.x,
    y: DOOR_LINKS_POINTS.westDoor.y,
  });
  expect(westPortals[0].id).toMatch(PORTAL_ID);
  expect(westPortals[0], 'авто-портал без label').not.toHaveProperty('label');

  expect(middlePortals, 'Middle hall: ручной + обратный').toHaveLength(2);
  expect(middlePortals[0], 'ручной переход не тронут').toEqual(scratch.manual);
  expect(middlePortals[1]).toMatchObject({
    targetSceneId: scratch.westId,
    x: DOOR_LINKS_POINTS.middleDoor.x,
    y: DOOR_LINKS_POINTS.middleDoor.y,
  });
  expect(middlePortals[1].id).toMatch(PORTAL_ID);
  expect(middlePortals[1], 'обратный портал без label').not.toHaveProperty(
    'label',
  );
  expect(middlePortals[1].id).not.toBe(westPortals[0].id);
  expect(
    middlePortals.filter((portal) => portal.targetSceneId === scratch.eastId),
    'второй портал в East room не создан',
  ).toEqual([scratch.manual]);
  expect(new Set(middlePortals.map((portal) => portal.id)).size).toBe(2);

  // East room и несоседняя пара West↔East не затронуты.
  expect(east.portals ?? [], 'East room без собственных порталов').toEqual([]);
  expect(
    westPortals.some((portal) => portal.targetSceneId === scratch.eastId),
    'West→East (несоседние) не создан',
  ).toBe(false);
  expect(
    middlePortals.filter((portal) => portal.targetSceneId === scratch.eastId),
    'ручной Middle→East ровно один',
  ).toHaveLength(1);
  return {
    westPortalId: westPortals[0].id,
    middlePortalId: middlePortals[1].id,
  };
}

/** Строки списка «Переходы» и стрелки карты после авто-связи. */
export async function expectDoorLinksOverview(
  page: Page,
  scratch: DoorLinksScratch,
  ids: DoorLinksAutoIds,
): Promise<void> {
  // Список переходов — во вкладке «Переходы» (D95); стрелки на карте видны
  // с любой вкладки.
  await openLocationPanel(page, 'portals');
  const rows = page.getByTestId('location-portal-row');
  await expect(rows).toHaveCount(3);
  const links = page.getByTestId('location-portal-link');
  await expect(links).toHaveCount(3);

  // Ручной переход: та же строка, подпись и стрелка.
  const manualRow = page.locator(
    `[data-testid="location-portal-row"][data-portal-id="${DOOR_LINKS_MANUAL.id}"]`,
  );
  await expect(manualRow).toHaveCount(1);
  await expect(manualRow.getByTestId('location-portal-route')).toHaveText(
    'Middle hall → East room',
  );
  await expect(manualRow.getByTestId('location-portal-caption')).toHaveText(
    DOOR_LINKS_MANUAL.label,
  );
  await expect(
    page.locator(
      `[data-testid="location-portal-link"][data-portal-id="${DOOR_LINKS_MANUAL.id}"]`,
    ),
  ).toHaveCount(1);

  // Авто-пара West↔Middle: маршруты, локализованные подписи без label.
  const westRow = page.locator(
    `[data-testid="location-portal-row"][data-source-scene-id="${scratch.westId}"]`,
  );
  await expect(westRow).toHaveCount(1);
  await expect(westRow).toHaveAttribute('data-portal-id', ids.westPortalId);
  await expect(westRow.getByTestId('location-portal-route')).toHaveText(
    'West room → Middle hall',
  );
  const middleToWestRow = page.locator(
    `[data-testid="location-portal-row"][data-source-scene-id="${scratch.middleId}"][data-target-scene-id="${scratch.westId}"]`,
  );
  await expect(middleToWestRow).toHaveCount(1);
  await expect(middleToWestRow).toHaveAttribute(
    'data-portal-id',
    ids.middlePortalId,
  );
  await expect(middleToWestRow.getByTestId('location-portal-route')).toHaveText(
    'Middle hall → West room',
  );
  await expect(
    page.locator(
      `[data-testid="location-portal-link"][data-portal-id="${ids.westPortalId}"]`,
    ),
  ).toHaveCount(1);
  await expect(
    page.locator(
      `[data-testid="location-portal-link"][data-portal-id="${ids.middlePortalId}"]`,
    ),
  ).toHaveCount(1);
  // Подписи карты: ручная «Old passage» и имена целей у авто-переходов.
  const labels = page.getByTestId('location-portal-label');
  await expect(labels).toHaveCount(3);
  await expect(
    labels.filter({ hasText: /^Old passage$/ }),
    'подпись ручного перехода',
  ).toHaveCount(1);
  await expect(
    labels.filter({ hasText: /^Middle hall$/ }),
    'подпись авто-перехода West→Middle',
  ).toHaveCount(1);
  await expect(
    labels.filter({ hasText: /^West room$/ }),
    'подпись авто-перехода Middle→West',
  ).toHaveCount(1);
}
