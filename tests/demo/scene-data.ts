import type { APIRequestContext } from '@playwright/test';

import { buildHallOfTheDrowned } from '../support/visual-seed-scenes';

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
  api: APIRequestContext;
}

export async function applyDemoSceneContent(
  options: DemoSceneContentOptions,
): Promise<void> {
  const { baseURL, tableId, sceneId, locationId, memberId, characterId, api } =
    options;
  const now = new Date().toISOString();
  const content = buildHallOfTheDrowned({
    id: sceneId,
    locationId,
    targets: { hall: sceneId, corridor: sceneId, east: sceneId },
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

export interface DemoScenePreviewOptions {
  baseURL: string;
  tableId: string;
  sceneId: string;
  locationId: string;
  api: APIRequestContext;
}

/**
 * Ранний пример сцены для обзора локации: стены, вода, враги и NPC из той же
 * фикстуры, но без PC-токена. Лист P1 появится позже, поэтому привязать
 * «Миру» пока не к чему; в 06-run сцена перезаписывается уже с PC. Так
 * создание сцены не заканчивается пустым чёрным полем.
 */
export async function applyDemoScenePreview(
  options: DemoScenePreviewOptions,
): Promise<void> {
  const { baseURL, tableId, sceneId, locationId, api } = options;
  const now = new Date().toISOString();
  const content = buildHallOfTheDrowned({
    id: sceneId,
    locationId,
    targets: { hall: sceneId, corridor: sceneId, east: sceneId },
    pc: { memberId: 'demo-preview', characterId: 'demo-preview' },
    round: 2,
    createdAt: now,
    updatedAt: now,
    rev: 1,
  });
  const tokens = content.tokens.filter((token) => token.kind !== 'pc');
  const tokenIds = new Set(tokens.map((token) => token.id));
  const sourceInitiative = content.initiative;
  const entries = (sourceInitiative?.entries ?? []).filter((entry) =>
    tokenIds.has(entry.tokenId),
  );
  const initiative = sourceInitiative
    ? {
        ...sourceInitiative,
        enabled: entries.length > 0,
        turnTokenId: entries[0]?.tokenId ?? sourceInitiative.turnTokenId,
        entries,
      }
    : { enabled: false, round: 2, turnTokenId: '', entries: [] };
  const response = await api.patch(
    `${baseURL}/api/parties/${tableId}/scenes/${sceneId}`,
    {
      headers: { 'If-Match': '*' },
      data: {
        background: content.background,
        texture: content.texture,
        primitives: content.primitives,
        tokens,
        initiative,
        visibleToPlayers: true,
      },
    },
  );
  if (!response.ok()) {
    throw new Error(
      `Не удалось подготовить пример сцены ${sceneId}: HTTP ${response.status()} ${await response.text()}`,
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
