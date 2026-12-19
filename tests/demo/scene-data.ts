import type { APIRequestContext } from '@playwright/test';

import {
  buildCollapsedCorridor,
  buildEastChamber,
  buildHallOfTheDrowned,
} from '../support/visual-seed-scenes';

/**
 * Наполнение созданной через UI сцены богатой фикстурой: стены, вода,
 * токены и инициатива. Это фон для кадра, а не замена демонстрируемого
 * создания: глава, локация и сцена создаются мастером в интерфейсе.
 *
 * Токен PC привязывается к листу P1 через `memberId`/`characterId`; без
 * действующего гранта сервер отклонит сцену, поэтому сценарий вызывает
 * функцию после подключения листа.
 */

export interface DemoSceneContentOptions {
  baseURL: string;
  tableId: string;
  sceneId: string;
  locationId: string;
  memberId: string;
  characterId: string;
  corridorSceneId?: string;
  eastSceneId?: string;
  api: APIRequestContext;
}

export async function applyDemoSceneContent(
  options: DemoSceneContentOptions,
): Promise<void> {
  const {
    baseURL,
    tableId,
    sceneId,
    locationId,
    memberId,
    characterId,
    corridorSceneId = sceneId,
    eastSceneId = sceneId,
    api,
  } = options;
  const now = new Date().toISOString();
  const content = buildHallOfTheDrowned({
    id: sceneId,
    locationId,
    targets: {
      hall: sceneId,
      corridor: corridorSceneId,
      east: eastSceneId,
    },
    pc: { memberId, characterId },
    round: 2,
    createdAt: now,
    updatedAt: now,
    rev: 1,
  });

  const response = await api.patch(
    `${baseURL}/api/parties/${tableId}/scenes/${sceneId}`,
    {
      headers: { 'If-Match': '*' },
      data: {
        background: content.background,
        texture: content.texture,
        primitives: content.primitives,
        tokens: content.tokens,
        initiative: content.initiative,
        portals: content.portals,
        visibleToPlayers: true,
      },
    },
  );
  if (!response.ok()) {
    throw new Error(
      `Не удалось наполнить сцену ${sceneId}: HTTP ${response.status()} ${await response.text()}`,
    );
  }
}

export interface DemoLocationPreviewOptions {
  baseURL: string;
  tableId: string;
  locationId: string;
  hallSceneId: string;
  corridorSceneId: string;
  eastSceneId: string;
  api: APIRequestContext;
}

/**
 * Пример собранной локации: три сцены на общем холсте с переходами.
 * PC-токен Миры ещё не создан, поэтому «Мира» из зала не пишется; в 06-run
 * зал перезаписывается уже с PC. Переходы настоящие: каждый портал ведёт на
 * id соседней сцены, поэтому их видно в обзоре локации и можно проверить
 * в экране ведения.
 */
export async function applyDemoLocationPreview(
  options: DemoLocationPreviewOptions,
): Promise<void> {
  const {
    baseURL,
    tableId,
    locationId,
    hallSceneId,
    corridorSceneId,
    eastSceneId,
    api,
  } = options;
  const now = new Date().toISOString();
  const targets = {
    hall: hallSceneId,
    corridor: corridorSceneId,
    east: eastSceneId,
  };
  const hall = buildHallOfTheDrowned({
    id: hallSceneId,
    locationId,
    targets,
    pc: { memberId: 'demo-preview', characterId: 'demo-preview' },
    round: 2,
    createdAt: now,
    updatedAt: now,
    rev: 1,
  });
  const corridor = buildCollapsedCorridor({
    id: corridorSceneId,
    locationId,
    targets,
    createdAt: now,
    updatedAt: now,
    rev: 1,
  });
  const east = buildEastChamber({
    id: eastSceneId,
    locationId,
    targets,
    withTokens: true,
    createdAt: now,
    updatedAt: now,
    rev: 1,
  });
  const hallTokens = hall.tokens.filter((token) => token.kind !== 'pc');
  const hallTokenIds = new Set(hallTokens.map((token) => token.id));
  const hallInitiative = hall.initiative
    ? {
        ...hall.initiative,
        enabled:
          hall.initiative.entries.some((entry) =>
            hallTokenIds.has(entry.tokenId),
          ) === true,
        turnTokenId:
          hall.initiative.entries.find((entry) =>
            hallTokenIds.has(entry.tokenId),
          )?.tokenId ?? hall.initiative.turnTokenId,
        entries: hall.initiative.entries.filter((entry) =>
          hallTokenIds.has(entry.tokenId),
        ),
      }
    : undefined;
  await patchScenePreview(api, baseURL, tableId, hallSceneId, {
    background: hall.background,
    texture: hall.texture,
    primitives: hall.primitives,
    tokens: hallTokens,
    initiative: hallInitiative,
    portals: hall.portals,
    visibleToPlayers: true,
  });
  for (const [sceneId, scene] of [
    [corridorSceneId, corridor],
    [eastSceneId, east],
  ] as const) {
    await patchScenePreview(api, baseURL, tableId, sceneId, {
      background: scene.background,
      texture: scene.texture,
      primitives: scene.primitives,
      tokens: scene.tokens,
      initiative: scene.initiative,
      portals: scene.portals,
      visibleToPlayers: true,
    });
  }
}

async function patchScenePreview(
  api: APIRequestContext,
  baseURL: string,
  tableId: string,
  sceneId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const response = await api.patch(
    `${baseURL}/api/parties/${tableId}/scenes/${sceneId}`,
    { headers: { 'If-Match': '*' }, data },
  );
  if (!response.ok()) {
    throw new Error(
      `Не удалось подготовить сцену ${sceneId}: HTTP ${response.status()} ${await response.text()}`,
    );
  }
}

export async function ensureActiveScene(options: {
  baseURL: string;
  tableId: string;
  sceneId: string;
  api: APIRequestContext;
}): Promise<void> {
  const { baseURL, tableId, sceneId, api } = options;
  const response = await api.put(
    `${baseURL}/api/parties/${tableId}/active-scene`,
    { data: { sceneId } },
  );
  if (!response.ok()) {
    throw new Error(
      `Не удалось показать сцену ${sceneId} на ТВ: HTTP ${response.status()}`,
    );
  }
}

export async function issueDisplayToken(options: {
  baseURL: string;
  tableId: string;
  api: APIRequestContext;
}): Promise<string> {
  const { baseURL, tableId, api } = options;
  const response = await api.post(`${baseURL}/api/parties/${tableId}/display`, {
    data: {},
  });
  if (!response.ok()) {
    throw new Error(
      `Не удалось выпустить ссылку ТВ: HTTP ${response.status()}`,
    );
  }
  const body = (await response.json()) as { token?: string };
  if (!body.token) {
    throw new Error('Ответ выпуска ТВ не вернул токен');
  }
  return body.token;
}
