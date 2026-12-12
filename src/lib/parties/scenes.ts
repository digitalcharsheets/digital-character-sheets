import fs from 'node:fs/promises';

import { quarantineFile } from '@/lib/character-quarantine';
import { getPartySceneFile, getPartyScenesDir } from '@/lib/data-dir';
import { withSheetLock } from '@/lib/data-lock';
import { writeJsonAtomic } from '@/lib/fs-atomic';
import { readThroughCache } from '@/lib/read-cache';
import { isSafeId } from '@/lib/security/paths';

import { requireGm } from './access';
import {
  isMemberId,
  isSceneId,
  isScenePrimitiveId,
  isSceneTokenId,
  newSceneId,
} from './ids';
import { jsonByteLength, SCENE_LIMITS } from './limits';
import type { PartyRecordV1 } from './record';
import { PartySceneError, type PartySceneReason } from './scene-errors';
import {
  SCENE_SCHEMA_VERSION,
  type PlayerSceneList,
  type SceneActiveState,
  type SceneBackground,
  type SceneGrid,
  type SceneGridUnit,
  type SceneInitiative,
  type SceneInitiativeEntry,
  type SceneList,
  type ScenePatch,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
  type SceneToken,
  type SceneTokenKind,
  type SceneTokenSize,
} from './scene-types';
import {
  asPayload,
  DEFAULT_BACKGROUND,
  DEFAULT_GRID,
  isRecord,
  normalizeBackground,
  normalizeGrid,
  normalizeSceneRecord,
  parseScenePatch,
  parseSceneValue,
  text,
} from './scene-validation';
import { assertPartyDirFits, readPartyRecord, updateParty } from './store';

export { PartySceneError, type PartySceneReason } from './scene-errors';
export { normalizeSceneRecord } from './scene-validation';

/**
 * ─── LANDMARK: PARTY SCENES ───────────────────────────────────────────────
 * Сцена — векторный JSON (`scenes/<id>.json`), а не картинка: у бэкапа нет
 * media-пайплайна, лимиты предсказуемы, темы работают на тех же токенах.
 * Примитивы и токены лежат одним файлом на локацию, поэтому перетаскивание
 * токена не переписывает участников и гранты стола.
 *
 * Всё, что видит игрок, собирает display-слой отдельно: здесь сцена отдаётся
 * мастеру целиком (включая скрытые токены и подписи). Скрытие — обязанность
 * allowlist-а экрана, а не этого модуля.
 *
 * Запись: `writeJsonAtomic` с `.bak` под локом `party:<id>` вместе с
 * `party.json`, потому что `scenesRev` и `activeSceneId` живут в записи
 * стола. `rev` стола при правке сцены не растёт (`keepRevision`): иначе
 * каждый токен ломал бы `If-Match` переименования стола.
 *
 * Битый файл сцены копируется в карантин и пропускается в списке; файл более
 * новой версии не перезаписывается и не считается битым.
 */

function assertGm(party: PartyRecordV1, actorUid: string): void {
  if (!requireGm(party, actorUid)) {
    throw new PartySceneError(403, 'gm_required', 'Only the GM can do this.');
  }
}

function assertWritable(party: PartyRecordV1): void {
  if (party.archivedAt) {
    throw new PartySceneError(
      403,
      'party_archived',
      'An archived party is read-only.',
    );
  }
}

function memberIdsOf(party: PartyRecordV1): Set<string> {
  return new Set(party.members.map((member) => member.id));
}

async function readSceneFile(
  partyId: string,
  sceneId: string,
  memberIds: ReadonlySet<string>,
): Promise<SceneRecord | null> {
  const filePath = getPartySceneFile(partyId, sceneId);
  if (!filePath) return null;

  const record = await readThroughCache<SceneRecord>(filePath, (raw) =>
    normalizeSceneRecord(JSON.parse(raw) as unknown, memberIds),
  );
  if (record) return record;

  let exists = false;
  try {
    exists = (await fs.stat(filePath)).isFile();
  } catch {
    exists = false;
  }
  if (!exists) return null;

  // Более новую версию не карантиним и не перезаписываем: писать поверх неё
  // всё равно нельзя, а оператор увидит причину в журнале.
  let newer = false;
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(filePath, 'utf8'));
    newer =
      isRecord(parsed) &&
      typeof parsed.v === 'number' &&
      parsed.v > SCENE_SCHEMA_VERSION;
  } catch {
    newer = false;
  }
  if (newer) return null;

  await quarantineFile(filePath, {
    group: 'parties',
    name: `${partyId}-${sceneId}`,
    reason: 'файл сцены не разобрался',
    report: { kind: 'party', id: partyId },
  });
  return null;
}

/** Файлы сцен в каталоге: имена проверяются как id, порядок не важен. */
async function listSceneFiles(
  partyId: string,
): Promise<Array<{ id: string; file: string }>> {
  const dir = getPartyScenesDir(partyId);
  if (!dir) return [];
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      console.error('Failed to list party scenes:', error);
    }
    return [];
  }
  const result: Array<{ id: string; file: string }> = [];
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    const id = entry.slice(0, -'.json'.length);
    if (!isSceneId(id)) continue;
    const file = getPartySceneFile(partyId, id);
    if (file) result.push({ id, file });
  }
  return result;
}

async function writeSceneFile(
  partyId: string,
  record: SceneRecord,
): Promise<void> {
  const dir = getPartyScenesDir(partyId);
  const filePath = getPartySceneFile(partyId, record.id);
  if (!dir || !filePath) {
    throw new PartySceneError(404, 'not_found', 'Party not found.');
  }
  if (jsonByteLength(record) > SCENE_LIMITS.sceneFileBytes) {
    throw new PartySceneError(
      409,
      'quota_exceeded',
      'The scene exceeds its byte limit.',
      { limit: 'bytes' },
    );
  }
  await assertPartyDirFits(partyId, jsonByteLength(record));
  await fs.mkdir(dir, { recursive: true });
  await writeJsonAtomic(filePath, record, { backup: true });
}

async function removeSceneFile(
  partyId: string,
  sceneId: string,
): Promise<void> {
  const filePath = getPartySceneFile(partyId, sceneId);
  if (!filePath) return;
  for (const target of [filePath, `${filePath}.bak`]) {
    try {
      await fs.unlink(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
    }
  }
}

function sortByCreatedAt<T extends { createdAt: string; id: string }>(
  items: T[],
): T[] {
  return [...items].sort((left, right) =>
    left.createdAt === right.createdAt
      ? left.id.localeCompare(right.id)
      : left.createdAt.localeCompare(right.createdAt),
  );
}

function sortBySceneOrder(
  records: SceneRecord[],
  order: readonly string[] | undefined,
): SceneRecord[] {
  const index = new Map((order ?? []).map((id, position) => [id, position]));
  return [...records].sort((left, right) => {
    const leftIndex = index.get(left.id);
    const rightIndex = index.get(right.id);
    if (leftIndex !== undefined || rightIndex !== undefined) {
      return (
        (leftIndex ?? Number.MAX_SAFE_INTEGER) -
        (rightIndex ?? Number.MAX_SAFE_INTEGER)
      );
    }
    return left.createdAt === right.createdAt
      ? left.id.localeCompare(right.id)
      : left.createdAt.localeCompare(right.createdAt);
  });
}

async function readScenes(
  partyId: string,
  memberIds: ReadonlySet<string>,
): Promise<SceneRecord[]> {
  const files = await listSceneFiles(partyId);
  const records: SceneRecord[] = [];
  for (const entry of files) {
    const record = await readSceneFile(partyId, entry.id, memberIds);
    if (record) records.push(record);
  }
  return sortByCreatedAt(records);
}

/**
 * Список сцен мастера. Архивный стол читается, но не правится: список нужен,
 * чтобы показать, что было на экране до архивации.
 */
export async function listPartyScenes(
  party: PartyRecordV1,
  actorUid: string,
): Promise<SceneList> {
  assertGm(party, actorUid);
  const records = sortBySceneOrder(
    await readScenes(party.id, memberIdsOf(party)),
    party.sceneOrder,
  );
  const activeSceneId = party.activeSceneId ?? null;
  return {
    scenes: records.map((record) => ({
      id: record.id,
      name: record.name,
      grid: record.grid,
      background: record.background,
      rev: record.rev,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      primitiveCount: record.primitives.length,
      tokenCount: record.tokens.length,
      visibleTokenCount: record.tokens.filter((token) => token.visible).length,
      active: record.id === activeSceneId,
      visibleToPlayers: record.visibleToPlayers,
      ...(record.folder === undefined ? {} : { folder: record.folder }),
    })),
    activeSceneId,
    scenesRev: party.scenesRev,
  };
}

/**
 * Сцены, которые мастер разрешил игрокам: витрина вкладки «Сцены». Счётчики
 * считаются только по видимым объектам, поэтому скрытые токены не утекают
 * даже числом, а `activeSceneId` отдаётся лишь для открытой сцены: `id`
 * скрытой активной сцены подтвердил бы её существование. Чтение каждой сцены
 * — как для мастера (миграция v1→v2 на лету), но фильтр `visibleToPlayers`
 * применяется здесь, а не в UI.
 */
export async function listPlayerVisibleScenes(
  party: PartyRecordV1,
): Promise<PlayerSceneList> {
  const records = await readScenes(party.id, memberIdsOf(party));
  const activeSceneId = party.activeSceneId ?? null;
  const scenes = records
    .filter((record) => record.visibleToPlayers)
    .map((record) => ({
      id: record.id,
      name: record.name,
      grid: { ...record.grid },
      background: record.background,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      primitiveCount: record.primitives.length,
      tokenCount: record.tokens.filter((token) => token.visible).length,
      ...(record.folder === undefined ? {} : { folder: record.folder }),
    }));
  return {
    scenes,
    activeSceneId:
      activeSceneId !== null &&
      scenes.some((scene) => scene.id === activeSceneId)
        ? activeSceneId
        : null,
  };
}

/** Одна разрешённая сцена целиком; `null` — нет сцены или она не открыта. */
export async function readPlayerVisibleScene(
  party: PartyRecordV1,
  sceneId: string,
): Promise<SceneRecord | null> {
  if (!isSceneId(sceneId)) return null;
  const scene = await readSceneFile(party.id, sceneId, memberIdsOf(party));
  return scene?.visibleToPlayers ? scene : null;
}

/**
 * Активная сцена для публичного экрана. Отдельный вход, а не `getPartyScene`:
 * display-слой не должен получать доступ к произвольной сцене по id и не
 * проверяет права — валидацию токена уже сделал `resolvePartyDisplay`.
 */
export async function readActivePartyScene(
  party: PartyRecordV1,
): Promise<SceneRecord | null> {
  const sceneId = party.activeSceneId;
  if (!sceneId) return null;
  return readSceneFile(party.id, sceneId, memberIdsOf(party));
}

/** Одна сцена целиком; мастер видит и скрытые токены. */
export async function getPartyScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string,
): Promise<SceneRecord> {
  assertGm(party, actorUid);
  if (!isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }
  const record = await readSceneFile(party.id, sceneId, memberIdsOf(party));
  if (!record) {
    throw new PartySceneError(404, 'not_found', 'Scene not found.');
  }
  return record;
}

/** Общий пролог мутаций сцены: лок стола, перечитывание записи, права. */
async function withSceneLock<T>(
  party: PartyRecordV1,
  actorUid: string,
  run: (current: PartyRecordV1) => Promise<T>,
): Promise<T> {
  return withSheetLock(`party:${party.id}`, async () => {
    const current = await readPartyRecord(party.id);
    if (!current) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    assertGm(current, actorUid);
    assertWritable(current);
    return run(current);
  });
}

/** Создать сцену; первая сцена (или замена пропавшей) сразу активна. */
export async function createPartyScene(
  party: PartyRecordV1,
  actorUid: string,
  input: unknown,
  options: { nowMs?: number } = {},
): Promise<SceneRecord> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isRecord(input)) {
    throw new PartySceneError(
      400,
      'invalid_payload',
      'Scene must be an object.',
    );
  }

  const nowMs = options.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();
  const { name, grid, background } = asPayload(() => ({
    name: text(input.name, {
      required: true,
      max: SCENE_LIMITS.nameChars,
      label: 'name',
    }),
    grid:
      input.grid === undefined
        ? { ...DEFAULT_GRID }
        : normalizeGrid(input.grid),
    background:
      input.background === undefined
        ? DEFAULT_BACKGROUND
        : normalizeBackground(input.background),
  }));

  return withSceneLock(party, actorUid, async (current) => {
    const memberIds = memberIdsOf(current);
    const files = await listSceneFiles(party.id);
    if (files.length >= SCENE_LIMITS.scenesPerParty) {
      throw new PartySceneError(
        409,
        'quota_exceeded',
        `A party holds at most ${SCENE_LIMITS.scenesPerParty} scenes.`,
        { limit: 'scenes' },
      );
    }

    const id = await allocateSceneId(party.id);
    const record: SceneRecord = {
      v: SCENE_SCHEMA_VERSION,
      id,
      name,
      grid,
      background,
      primitives: [],
      tokens: [],
      visibleToPlayers: false,
      rev: 1,
      createdAt: now,
      updatedAt: now,
    };
    await writeSceneFile(party.id, record);

    const keepActive =
      current.activeSceneId !== undefined &&
      (await readSceneFile(party.id, current.activeSceneId, memberIds)) !==
        null;
    const updated = await updateParty(
      party.id,
      (fresh) => ({
        ...fresh,
        scenesRev: fresh.scenesRev + 1,
        sceneOrder: [...(fresh.sceneOrder ?? []), record.id],
        ...(keepActive ? {} : { activeSceneId: record.id }),
      }),
      { locked: true, keepRevision: true, nowMs },
    );
    if (!updated) {
      await removeSceneFile(party.id, id);
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return record;
  });
}

/** Правка сцены: `expectedRev` — `rev` из `If-Match`, `any` — без сверки. */
export async function updatePartyScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string,
  input: unknown,
  expectedRev: number | 'any',
  options: { nowMs?: number } = {},
): Promise<SceneRecord> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }
  if (!isRecord(input)) {
    throw new PartySceneError(
      400,
      'invalid_payload',
      'Scene must be an object.',
    );
  }

  const nowMs = options.nowMs ?? Date.now();
  return withSceneLock(party, actorUid, async (current) => {
    const memberIds = memberIdsOf(current);
    const existing = await readSceneFile(party.id, sceneId, memberIds);
    if (!existing) {
      throw new PartySceneError(404, 'not_found', 'Scene not found.');
    }
    if (expectedRev !== 'any' && existing.rev !== expectedRev) {
      throw new PartySceneError(
        409,
        'rev_mismatch',
        'The scene changed in another request.',
        { rev: existing.rev },
      );
    }

    const patch = asPayload(() => parseScenePatch(input, existing.grid));
    const candidate: SceneRecord = {
      ...existing,
      ...(patch.name === undefined ? {} : { name: patch.name }),
      ...(patch.grid === undefined ? {} : { grid: patch.grid }),
      ...(patch.background === undefined
        ? {}
        : { background: patch.background }),
      ...(patch.primitives === undefined
        ? {}
        : { primitives: patch.primitives }),
      ...(patch.tokens === undefined ? {} : { tokens: patch.tokens }),
      ...(patch.visibleToPlayers === undefined
        ? {}
        : { visibleToPlayers: patch.visibleToPlayers }),
      ...(patch.folder === undefined
        ? {}
        : patch.folder === null
          ? { folder: undefined }
          : { folder: patch.folder }),
      ...(patch.initiative === undefined
        ? {}
        : { initiative: patch.initiative }),
      rev: existing.rev + 1,
      updatedAt: new Date(nowMs).toISOString(),
    };
    // Единый разбор кандидата: правка не может протащить то, что не пройдёт
    // проверку при следующем чтении с диска.
    const record = asPayload(() => parseSceneValue(candidate, memberIds, true));
    await writeSceneFile(party.id, record);

    const updated = await updateParty(
      party.id,
      (fresh) => ({ ...fresh, scenesRev: fresh.scenesRev + 1 }),
      { locked: true, keepRevision: true, nowMs },
    );
    if (!updated) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return record;
  });
}

/** Удалить сцену; если она была активной, экран переходит на соседнюю. */
export async function deletePartyScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string,
  options: { nowMs?: number } = {},
): Promise<SceneActiveState> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }

  return withSceneLock(party, actorUid, async (current) => {
    const memberIds = memberIdsOf(current);
    const existing = await readSceneFile(party.id, sceneId, memberIds);
    if (!existing) {
      throw new PartySceneError(404, 'not_found', 'Scene not found.');
    }
    await removeSceneFile(party.id, sceneId);

    const remaining = await readScenes(party.id, memberIds);
    const nextActive =
      current.activeSceneId === sceneId
        ? (remaining[0]?.id ?? null)
        : (current.activeSceneId ?? null);

    const updated = await updateParty(
      party.id,
      (fresh) => {
        const next = { ...fresh, scenesRev: fresh.scenesRev + 1 };
        if (next.sceneOrder) {
          next.sceneOrder = next.sceneOrder.filter((id) => id !== sceneId);
        }
        if (nextActive === null) delete next.activeSceneId;
        else next.activeSceneId = nextActive;
        return next;
      },
      { locked: true, keepRevision: true, nowMs: options.nowMs },
    );
    if (!updated) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return {
      activeSceneId: updated.activeSceneId ?? null,
      scenesRev: updated.scenesRev,
    };
  });
}

/** Сохранить порядок сцен мастера (перетаскивание в списке). */
export async function reorderPartyScenes(
  party: PartyRecordV1,
  actorUid: string,
  ids: unknown,
  options: { nowMs?: number } = {},
): Promise<SceneList> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (
    !Array.isArray(ids) ||
    ids.length > SCENE_LIMITS.scenesPerParty ||
    !ids.every((id) => isSceneId(id)) ||
    new Set(ids).size !== ids.length
  ) {
    throw new PartySceneError(
      400,
      'invalid_payload',
      'ids must be unique scene ids.',
    );
  }
  const order = ids as string[];
  return withSceneLock(party, actorUid, async (current) => {
    const files = await listSceneFiles(party.id);
    const existing = new Set(files.map((file) => file.id));
    if (
      order.length !== existing.size ||
      order.some((id) => !existing.has(id))
    ) {
      throw new PartySceneError(
        409,
        'rev_mismatch',
        'The scene set changed; reload the list.',
      );
    }
    const updated = await updateParty(
      party.id,
      (fresh) => ({
        ...fresh,
        sceneOrder: order,
        scenesRev: fresh.scenesRev + 1,
      }),
      { locked: true, keepRevision: true, nowMs: options.nowMs },
    );
    if (!updated) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return listPartyScenes(updated, actorUid);
  });
}

/** Выбрать активную сцену (или снять выбор — экран останется пустым). */
export async function setPartyActiveScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string | null,
  options: { nowMs?: number } = {},
): Promise<SceneActiveState> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (sceneId !== null && !isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }

  return withSceneLock(party, actorUid, async (current) => {
    if (sceneId !== null) {
      const scene = await readSceneFile(
        party.id,
        sceneId,
        memberIdsOf(current),
      );
      if (!scene) {
        throw new PartySceneError(404, 'not_found', 'Scene not found.');
      }
    }

    const updated = await updateParty(
      party.id,
      (fresh) => {
        const next = { ...fresh, scenesRev: fresh.scenesRev + 1 };
        if (sceneId === null) delete next.activeSceneId;
        else next.activeSceneId = sceneId;
        return next;
      },
      { locked: true, keepRevision: true, nowMs: options.nowMs },
    );
    if (!updated) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return {
      activeSceneId: updated.activeSceneId ?? null,
      scenesRev: updated.scenesRev,
    };
  });
}

/** Свободный `sc_…`: 50 бит энтропии, коллизию проверяем по каталогу. */
async function allocateSceneId(partyId: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = newSceneId();
    const filePath = getPartySceneFile(partyId, id);
    if (!filePath) continue;
    try {
      await fs.access(filePath);
    } catch {
      return id;
    }
  }
  throw new PartySceneError(
    409,
    'quota_exceeded',
    'Could not allocate a scene id.',
  );
}

/** Тело `PATCH`: каждое переданное поле проверяется, отсутствующее — нет. */
