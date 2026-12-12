import { resolveCharacterSystemId } from '@/games/character-system';
import { getGameModule } from '@/games/registry';
import type { SystemId } from '@/games/types';

import { newCharacterId } from './character-id';
import {
  prepareNewCharacter,
  sanitizeCharacterPayload,
} from './character-payload';
import type {
  ParseExportResult,
  ParseWarning,
  ParseWarningCode,
} from './export-parse';
import { canAccessModule, isModuleEnabled } from './game-catalog';
import { createNote, createSession, createShared } from './parties/docs';
import { newGrantId } from './parties/ids';
import { PARTY_LIMITS } from './parties/limits';
import { archiveParty } from './parties/manage';
import type { PartyGrantRecord, PartyRecordV1 } from './parties/record';
import type { SceneRecord, SceneToken } from './parties/scene-types';
import {
  createPartyScene,
  setPartyActiveScene,
  updatePartyScene,
} from './parties/scenes';
import { createParty, updateParty } from './parties/store';
import type {
  PortableDoc,
  PortableSession,
  PortableTable,
} from './portable-table';
import { QuotaExceededError } from './quotas';
import { saveCharacterToServer } from './server-storage';
import type { Character } from './types';
import type { UserRole } from './user-role';

/**
 * ─── LANDMARK: IMPORT SERVICE ──────────────────────────────────────────────
 * Восстановление конверта `dcs-export` в аккаунт текущей сессии. Формат уже
 * разобран и проверен (`export-parse.ts`); здесь — только создание данных:
 *
 *   1. листы первыми: каждый получает новый серверный id, старый id попадает
 *      в карту old → new, чтобы гранты столов ссылались на новые листы;
 *   2. затем owner-столы: новый `partyId`, владелец — импортёр, документы и
 *      журнал пересоздаются сервисами P1, гранты пишутся от владельца;
 *   3. invite/display/участники не переносятся: в файле их нет, владелец
 *      приглашает игроков заново.
 *
 * Импорт не транзакционный: частичный сбой не откатывает уже созданное, а
 * попадает в `warnings` стабильными кодами — текст переводит UI, сервер не
 * диктует язык. Модуль серверный (fs через сервисы P1).
 */

export interface ImportedCharacterSummary {
  id: string;
  name: string;
  systemId: string;
}

export interface ImportedTableSummary {
  id: string;
  name: string;
}

/**
 * Предупреждение импорта: стабильный код и параметры; текст подставляет
 * словарь (`io.importWarning*`), поэтому сервер не зависит от локали.
 */
export type ImportWarningCode =
  | ParseWarningCode
  | 'character_module_forbidden'
  | 'character_module_disabled'
  | 'character_invalid'
  | 'character_quota'
  | 'character_storage'
  | 'table_invalid'
  | 'table_module_forbidden'
  | 'table_module_disabled'
  | 'table_create_failed'
  | 'grants_restore_failed'
  | 'grants_unresolved'
  | 'note_restore_failed'
  | 'shared_restore_failed'
  | 'shared_visibility_reset'
  | 'journal_restore_failed'
  | 'archive_restore_failed'
  | 'scene_restore_failed'
  | 'archived_restored'
  | 'copy_on_repeat';

export interface ImportWarning {
  code: ImportWarningCode;
  params?: Record<string, string | number>;
}

export interface ImportSummary {
  characters: ImportedCharacterSummary[];
  tables: ImportedTableSummary[];
  warnings: ImportWarning[];
}

export interface ImportServiceInput {
  uid: string;
  role: UserRole;
  displayName: string;
  parsed: Extract<ParseExportResult, { ok: true }>;
}

type ModuleAvailability = 'ok' | 'forbidden' | 'disabled';

async function moduleAvailability(
  role: UserRole,
  systemId: SystemId,
): Promise<ModuleAvailability> {
  if (!(await canAccessModule(role, systemId))) return 'forbidden';
  if (!(await isModuleEnabled(systemId))) return 'disabled';
  return 'ok';
}

function characterParams(
  index: number,
  name: unknown,
): Record<string, string | number> {
  return {
    index: index + 1,
    name: typeof name === 'string' && name.trim() ? name.trim() : '—',
  };
}

/**
 * Создать листы и вернуть карту старых id → новых. Лист, который не проходит
 * схему или редакция которого недоступна роли, пропускается с warning: это
 * данные из другого инстанса, и отказ по одному не должен терять остальные.
 */
async function importCharacters(
  input: ImportServiceInput,
  warnings: ImportWarning[],
  sheets: Partial<Character>[] = input.parsed.characters,
  archived = false,
): Promise<{
  created: ImportedCharacterSummary[];
  idMap: Map<string, string>;
}> {
  const created: ImportedCharacterSummary[] = [];
  const idMap = new Map<string, string>();

  for (let index = 0; index < sheets.length; index += 1) {
    const sheet = sheets[index] as Record<string, unknown>;
    const params = characterParams(index, sheet.name);
    const resolved = resolveCharacterSystemId(sheet);
    const gameModule = resolved ? getGameModule(resolved) : undefined;
    if (!resolved || !gameModule) {
      warnings.push({ code: 'character_invalid', params });
      continue;
    }

    const availability = await moduleAvailability(input.role, resolved);
    if (availability !== 'ok') {
      warnings.push({
        code:
          availability === 'disabled'
            ? 'character_module_disabled'
            : 'character_module_forbidden',
        params,
      });
      continue;
    }

    const { data } = sanitizeCharacterPayload(gameModule, sheet);
    const prepared = prepareNewCharacter(gameModule, data, {
      systemId: resolved,
      id: newCharacterId(),
      userId: input.uid,
    });
    if (!prepared.ok) {
      warnings.push({ code: 'character_invalid', params });
      continue;
    }

    try {
      const saved = await saveCharacterToServer(
        input.uid,
        prepared.character as unknown as Character,
      );
      created.push({
        id: saved.id,
        name: saved.name,
        systemId: saved.systemId ?? resolved,
      });
      if (archived) {
        // Архивный лист восстанавливаем активным: отдельного «архивного»
        // импорта нет, а терять данные при переносе нельзя.
        warnings.push({
          code: 'archived_restored',
          params: { name: saved.name },
        });
      }
      const oldId = typeof sheet.id === 'string' ? sheet.id : undefined;
      if (oldId) idMap.set(oldId, saved.id);
    } catch (error) {
      if (error instanceof QuotaExceededError) {
        warnings.push({ code: 'character_quota', params });
        break;
      }
      warnings.push({ code: 'character_storage', params });
      console.error('Import: character save failed', error);
    }
  }

  return { created, idMap };
}

/** Заметки мастера: id/rev/время выдаёт сервис, переносятся только данные. */
function portableNoteBody(doc: PortableDoc): Record<string, unknown> {
  return {
    title: doc.title,
    body: doc.body,
    ...(doc.tag === undefined ? {} : { tag: doc.tag }),
  };
}

async function restoreNotes(
  party: PartyRecordV1,
  uid: string,
  notes: PortableDoc[],
  warnings: ImportWarning[],
): Promise<void> {
  for (const note of notes) {
    try {
      await createNote(party, uid, portableNoteBody(note));
    } catch (error) {
      warnings.push({
        code: 'note_restore_failed',
        params: { name: party.name, title: note.title },
      });
      console.error('Import: note restore failed', error);
    }
  }
}

async function restoreShared(
  party: PartyRecordV1,
  uid: string,
  shared: PortableDoc[],
  warnings: ImportWarning[],
): Promise<void> {
  for (const doc of shared) {
    if (doc.visibility === 'restricted') {
      warnings.push({
        code: 'shared_visibility_reset',
        params: { name: party.name, title: doc.title },
      });
    }
    try {
      await createShared(party, uid, {
        ...portableNoteBody(doc),
        kind: doc.kind ?? 'note',
        visibility: 'all',
      });
    } catch (error) {
      warnings.push({
        code: 'shared_restore_failed',
        params: { name: party.name, title: doc.title },
      });
      console.error('Import: shared doc restore failed', error);
    }
  }
}

async function restoreJournal(
  party: PartyRecordV1,
  uid: string,
  ownerMemberId: string,
  journal: PortableSession[],
  warnings: ImportWarning[],
): Promise<void> {
  for (const session of journal) {
    try {
      await createSession(party, uid, {
        title: session.title,
        date: session.date,
        recap: session.recap,
        ...(session.gmNotes === undefined ? {} : { gmNotes: session.gmNotes }),
        attendance: session.attended ? [ownerMemberId] : [],
        ...(session.xp === undefined ? {} : { xp: session.xp }),
        ...(session.loot === undefined ? {} : { loot: session.loot }),
      });
    } catch (error) {
      warnings.push({
        code: 'journal_restore_failed',
        params: { name: party.name, title: session.title },
      });
      console.error('Import: journal restore failed', error);
    }
  }
}

/**
 * Гранты владельца на импортированные листы. `characterRef` из чужого
 * инстанса разрешается только через карту этого импорта; остальное — warning,
 * чтобы не выдать доступ к несуществующему/чужому листу.
 */
function buildOwnerGrants(
  ownerMemberId: string,
  table: PortableTable,
  idMap: Map<string, string>,
  warnings: ImportWarning[],
): PartyGrantRecord[] {
  const now = new Date().toISOString();
  const grants: PartyGrantRecord[] = [];
  let unresolved = 0;
  let activeSeen = false;

  for (const grant of table.grants) {
    const characterId = idMap.get(grant.characterRef);
    if (!characterId) {
      unresolved += 1;
      continue;
    }
    // Один активный грант на участника: при импорте «Мой персонаж» должен
    // остаться однозначным, как и в живой записи.
    let active = grant.active;
    if (active && activeSeen) active = false;
    if (active) activeSeen = true;
    grants.push({
      id: newGrantId(),
      memberId: ownerMemberId,
      characterId,
      mode: grant.mode,
      permissions: { ...grant.permissions },
      kind: grant.kind,
      active,
      visibleToPlayers: grant.visibleToPlayers,
      updatedAt: now,
    });
  }

  if (unresolved > 0) {
    warnings.push({
      code: 'grants_unresolved',
      params: { name: table.name, count: unresolved },
    });
  }
  return grants.slice(0, PARTY_LIMITS.grantsPerParty);
}

/**
 * Сцены: сервер выдаёт новые id/rev, содержимое переносится как есть. Токены
 * без `memberId` (состав стола в файл не входит); `characterId` маппится на
 * новый лист, если лист выгружался (NPC мастера), иначе связь отбрасывается.
 * Активная сцена восстанавливается по индексу в порядке файла.
 */
async function restoreScenes(
  party: PartyRecordV1,
  actorUid: string,
  scenes: PortableTable['scenes'],
  activeSceneIndex: number | undefined,
  idMap: Map<string, string>,
  warnings: ImportWarning[],
): Promise<void> {
  if (!scenes || scenes.length === 0) return;
  const created: SceneRecord[] = [];
  for (const scene of scenes) {
    try {
      const record = await createPartyScene(party, actorUid, {
        name: scene.name,
        grid: scene.grid,
        background: scene.background,
      });
      const tokens = scene.tokens.map((token) => {
        const { memberId: _unused, ...rest } = token as SceneToken;
        const mapped = token.characterId
          ? idMap.get(token.characterId)
          : undefined;
        if (mapped !== undefined) {
          return { ...rest, characterId: mapped };
        }
        const { characterId: _dropped, ...withoutLink } = rest;
        return withoutLink;
      });
      await updatePartyScene(
        party,
        actorUid,
        record.id,
        {
          primitives: scene.primitives,
          tokens,
          visibleToPlayers: scene.visibleToPlayers,
          ...(scene.folder === undefined ? {} : { folder: scene.folder }),
          ...(scene.initiative === undefined
            ? {}
            : { initiative: scene.initiative }),
        },
        record.rev,
      );
      created.push(record);
    } catch (error) {
      warnings.push({
        code: 'scene_restore_failed',
        params: { name: scene.name },
      });
      console.error('Import: scene restore failed', error);
    }
  }
  const active =
    activeSceneIndex === undefined ? undefined : created[activeSceneIndex];
  if (active) {
    try {
      await setPartyActiveScene(party, actorUid, active.id);
    } catch (error) {
      console.error('Import: active scene restore failed', error);
    }
  }
}

async function importTable(
  input: ImportServiceInput,
  table: PortableTable,
  idMap: Map<string, string>,
  warnings: ImportWarning[],
): Promise<ImportedTableSummary | null> {
  // Импорт — такой же путь создания стола, как `POST /api/parties`: стол
  // отключённого, скрытого для роли или неизвестного плагина не должен
  // появляться в `data/parties` и не должен обходить каталог редакций.
  const resolved = resolveCharacterSystemId({ systemId: table.systemId });
  if (!resolved) {
    warnings.push({ code: 'table_invalid', params: { name: table.name } });
    return null;
  }
  const availability = await moduleAvailability(input.role, resolved);
  if (availability !== 'ok') {
    warnings.push({
      code:
        availability === 'disabled'
          ? 'table_module_disabled'
          : 'table_module_forbidden',
      params: { name: table.name },
    });
    return null;
  }

  let party: PartyRecordV1;
  try {
    party = await createParty({
      name: table.name,
      description: table.description,
      systemId: resolved,
      ownerUid: input.uid,
      ownerDisplayName: input.displayName,
      settings: table.settings,
    });
  } catch (error) {
    warnings.push({
      code: 'table_create_failed',
      params: { name: table.name },
    });
    console.error('Import: party create failed', error);
    return null;
  }

  const ownerMemberId =
    party.members.find((member) => member.uid === input.uid)?.id ??
    party.members[0].id;
  const grants = buildOwnerGrants(ownerMemberId, table, idMap, warnings);
  if (grants.length > 0) {
    try {
      await updateParty(party.id, (current) => ({
        ...current,
        grants: [...current.grants, ...grants],
        grantsRev: current.grantsRev + 1,
      }));
    } catch (error) {
      warnings.push({
        code: 'grants_restore_failed',
        params: { name: table.name },
      });
      console.error('Import: grants restore failed', error);
    }
  }

  if (table.notes && table.notes.length > 0) {
    await restoreNotes(party, input.uid, table.notes, warnings);
  }
  if (table.shared && table.shared.length > 0) {
    await restoreShared(party, input.uid, table.shared, warnings);
  }
  if (table.journal && table.journal.length > 0) {
    await restoreJournal(
      party,
      input.uid,
      ownerMemberId,
      table.journal,
      warnings,
    );
  }

  await restoreScenes(
    party,
    input.uid,
    table.scenes,
    table.activeSceneIndex,
    idMap,
    warnings,
  );

  if (table.archivedAt) {
    const archived = await archiveParty(party.id, input.uid);
    if (!archived.ok) {
      warnings.push({
        code: 'archive_restore_failed',
        params: { name: table.name },
      });
    }
  }

  return { id: party.id, name: party.name };
}

export async function importExportData(
  input: ImportServiceInput,
): Promise<ImportSummary> {
  const warnings: ImportWarning[] = [
    ...(input.parsed.warnings as ParseWarning[]),
  ];
  const { created: activeCharacters, idMap } = await importCharacters(
    input,
    warnings,
  );
  const archivedImport =
    input.parsed.archivedCharacters.length > 0
      ? await importCharacters(
          input,
          warnings,
          input.parsed.archivedCharacters,
          true,
        )
      : { created: [], idMap: new Map<string, string>() };
  for (const [oldId, newId] of archivedImport.idMap) {
    if (!idMap.has(oldId)) idMap.set(oldId, newId);
  }
  const characters = [...activeCharacters, ...archivedImport.created];

  const tables: ImportedTableSummary[] = [];
  for (const table of input.parsed.tables) {
    const created = await importTable(input, table, idMap, warnings);
    if (created) tables.push(created);
  }

  if (characters.length > 0 || tables.length > 0) {
    warnings.push({ code: 'copy_on_repeat' });
  }

  return { characters, tables, warnings };
}
