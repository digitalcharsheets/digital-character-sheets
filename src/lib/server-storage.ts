import fs from 'fs/promises';
import path from 'path';

import {
  matchesIfMatch,
  RevisionMismatchError,
  type IfMatch,
} from './character-conflict';
import { applyCharacterDerive, healCharacterDerive } from './character-derive';
import {
  appendCreateMarker,
  appendHistory,
  deleteCharacterHistory,
} from './character-history';
import { quarantineBrokenCharacter } from './character-quarantine';
import {
  readCharacterRevision,
  setCharacterRevision,
  stampCharacterRevision,
} from './character-revision';
import { normalizeCharacterRecord } from './character-version';
import {
  getArchiveDir,
  getArchiveFile,
  getCharactersDir,
  getTrashDir,
  getTrashFile,
  getTrashMetaFile,
  getUserDir,
} from './data-dir';
import { withDataLock, withSheetLock } from './data-lock';
import { writeJsonAtomic } from './fs-atomic';
import { diffCharacterRecords } from './history-diff';
import { isUid } from './ids';
import { revokePartyGrantsForCharacter } from './parties/grant-revoke';
import { enforceCharacterQuota } from './quotas';
import { invalidateCachedFile, readThroughCache } from './read-cache';
import { resolveCharacterFile } from './security/paths';
import { revokeShareForCharacter } from './shares';
import {
  createCharacterTrashMeta,
  isTrashExpired,
  moveFileOrDir,
  readTrashMeta,
} from './trash';
import { Character } from './types';

// Каталог пользователя создаётся при первой записи: профиль и листы
// появляются в одном месте.
async function ensureUserDir(userId: string): Promise<string> {
  const userDir = getUserDir(userId);
  await fs.mkdir(userDir, { recursive: true });
  return userDir;
}

// Подкаталог листов — рядом с user.json, чтобы удаление аккаунта было
// одним `rm -rf` по каталогу. Создаётся только на записи: чтение не должно
// оставлять каталоги для uid, которого нет в данных.
async function ensureCharactersDir(userId: string): Promise<string> {
  await ensureUserDir(userId);
  const charsDir = path.join(getUserDir(userId), 'characters');
  await fs.mkdir(charsDir, { recursive: true });
  return charsDir;
}

/**
 * ─── LANDMARK: STALE-WRITE GUARD ────────────────────────────────────────────
 * Клиент помечает каждый PUT парой `__page`/`__seq` (см. character-context).
 * Здесь мы запоминаем последний применённый `seq` для каждой загрузки
 * страницы и отбрасываем запоздавшие записи.
 *
 * Зачем: при уходе со страницы браузер шлёт keepalive-досылку со СВЕЖИМ
 * снимком, а обычный PUT со СТАРЫМИ данными может ещё лететь. Без этой
 * проверки порядок прихода запросов на сервер решал, какое значение останется
 * на диске, — отсюда «опыт то сохраняется, то нет».
 *
 * Состояние in-memory: окно гонки — секунды, переживать рестарт процесса ему
 * не нужно. Ключ — пользователь/лист, значения — последний seq для до 8
 * загрузок страниц (LRU), чтобы карта не росла бесконечно.
 */
const MAX_TRACKED_PAGES = 8;
const lastSeqBySheet = new Map<string, Map<string, number>>();

/** Ключ per-sheet лока: один лист — один ресурс. */
function sheetLockKey(userId: string, characterId: string): string {
  return `sheet:${userId}/${characterId}`;
}

/**
 * Кэш списка листов на каталог. Подпись — inode+mtime каталога: атомарная
 * запись заменяет файл через rename и меняет mtime каталога, поэтому список
 * перечитывается после любой записи. Дополнительно инвалидируем явно из
 * save/update/delete, не полагаясь на гранулярность mtime.
 */
interface CharacterListEntry {
  character: Character;
  updatedAt: string | null;
}

/**
 * Потолок списка: один кэш на каталог пользователя. LRU по вставке и TTL
 * ограничивают память при многих аккаунтах; подпись каталога всё равно
 * проверяется на каждое чтение, поэтому TTL — только гигиена памяти.
 */
const CHARACTER_LIST_CACHE_MAX = 64;
const CHARACTER_LIST_CACHE_TTL_MS = 60_000;

const characterListCache = new Map<
  string,
  { signature: string; entries: CharacterListEntry[]; storedAt: number }
>();

function invalidateCharacterList(userId: string): void {
  characterListCache.delete(getCharactersDir(userId));
}

export interface CharacterSummary {
  id: string;
  name: string;
  systemId: string | null;
  updatedAt: string | null;
}

export interface WriteToken {
  page: string;
  seq: number;
}

export function isStaleWrite(
  userId: string,
  characterId: string,
  token?: WriteToken,
): boolean {
  if (
    !token ||
    typeof token.page !== 'string' ||
    !token.page ||
    typeof token.seq !== 'number' ||
    !Number.isFinite(token.seq)
  ) {
    return false;
  }
  const sheetKey = `${userId}/${characterId}`;
  let pages = lastSeqBySheet.get(sheetKey);
  if (!pages) {
    pages = new Map();
    lastSeqBySheet.set(sheetKey, pages);
  }
  const applied = pages.get(token.page);
  if (applied !== undefined && token.seq < applied) return true;
  pages.set(token.page, token.seq);
  if (pages.size > MAX_TRACKED_PAGES) {
    const oldest = pages.keys().next().value;
    if (oldest !== undefined && oldest !== token.page) pages.delete(oldest);
  }
  return false;
}

/** Сброс кэша порядка записей. Нужен тестам и удалению листа. */
export function resetWriteSeqGuard(
  userId?: string,
  characterId?: string,
): void {
  if (!userId) {
    lastSeqBySheet.clear();
    return;
  }
  const key = characterId ? `${userId}/${characterId}` : null;
  if (key) {
    lastSeqBySheet.delete(key);
    return;
  }
  for (const existing of Array.from(lastSeqBySheet.keys())) {
    if (existing.startsWith(`${userId}/`)) lastSeqBySheet.delete(existing);
  }
}

/**
 * Разобрать файл листа через кэш. Подпись `(ino, mtime, size)` меняется при
 * записи через `writeJsonAtomic` (rename даёт новый inode), поэтому кэш не
 * отдаёт старые данные после сохранения.
 */
async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * `.bak` относится к живому файлу листа. Когда лист уезжает в архив/корзину
 * или удаляется, копия больше не нужна: иначе она осталась бы сиротой в
 * каталоге листов и продолжала занимать квоту.
 */
async function removeSheetBackup(filePath: string): Promise<void> {
  try {
    await fs.unlink(`${filePath}.bak`);
  } catch {
    /* копии не было */
  }
}

async function readCharacterFile(
  userId: string,
  filePath: string,
  characterId: string,
): Promise<Character | null> {
  const character = await readThroughCache<Character>(filePath, (raw) => {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const normalized = normalizeCharacterRecord(parsed);
      const healed = healCharacterDerive(
        normalized.character as unknown as Record<string, unknown>,
        typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 0,
      );
      // Файл без `rev` читается как версия 0: клиент и серверная проверка
      // конфликта получают число даже у legacy-листа, а миграция не нужна.
      return setCharacterRevision(
        healed,
        readCharacterRevision(parsed),
      ) as unknown as Character;
    } catch (error) {
      console.error(`Character file ${characterId} is corrupted:`, error);
      return null;
    }
  });
  if (character) return character;

  // `null` — либо файла нет, либо он не разобрался. Карантин нужен только
  // второму случаю: копия делается один раз на подпись файла.
  if (await fileExists(filePath)) {
    await quarantineBrokenCharacter(
      userId,
      characterId,
      filePath,
      'файл не разобрался как JSON-лист',
    );
  }
  return null;
}

// ЧТЕНИЕ: все листы пользователя; битый файл пропускается, а не роняет список.
// Каталог здесь не создаётся: у нового аккаунта листов ещё нет.
async function loadCharacterList(
  userId: string,
): Promise<CharacterListEntry[]> {
  const charsDir = getCharactersDir(userId);

  let dirStat;
  try {
    dirStat = await fs.stat(charsDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      console.error(`Error reading characters directory for ${userId}:`, error);
    }
    return [];
  }
  const signature = `${dirStat.ino}:${dirStat.mtimeMs}`;
  const cachedList = characterListCache.get(charsDir);
  if (cachedList && cachedList.signature === signature) {
    if (Date.now() - cachedList.storedAt <= CHARACTER_LIST_CACHE_TTL_MS) {
      // LRU: поднимаем запись в конец, чтобы вытеснялись давно не читанные.
      characterListCache.delete(charsDir);
      characterListCache.set(charsDir, cachedList);
      return cachedList.entries;
    }
    characterListCache.delete(charsDir);
  }

  let files: string[];
  try {
    files = (await fs.readdir(charsDir)).filter((file) =>
      file.endsWith('.json'),
    );
  } catch (error) {
    // ENOENT — обычное состояние нового аккаунта, а не ошибка: каталог
    // появляется с первым листом (чтение его не создаёт).
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      console.error(`Error reading characters directory for ${userId}:`, error);
    }
    return [];
  }

  const loaded = await Promise.all(
    files.map(async (file) => {
      const filePath = path.join(charsDir, file);
      const character = await readCharacterFile(
        userId,
        filePath,
        file.slice(0, -5),
      );
      if (!character) return null;
      let updatedAt: string | null = null;
      try {
        updatedAt = (await fs.stat(filePath)).mtime.toISOString();
      } catch {
        /* файл удалили между readdir и stat */
      }
      return { character, updatedAt };
    }),
  );

  const entries = loaded
    .filter((entry): entry is CharacterListEntry => !!entry)
    // Порядок по умолчанию — «свежие сверху»: `readdir` отдаёт файлы в
    // произвольном (хотя и стабильном) порядке, и карточки прыгали после
    // пересоздания каталога. Пользовательский порядок накладывается поверх.
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  characterListCache.set(charsDir, {
    signature,
    entries,
    storedAt: Date.now(),
  });
  while (characterListCache.size > CHARACTER_LIST_CACHE_MAX) {
    const oldest = characterListCache.keys().next().value;
    if (oldest === undefined) break;
    characterListCache.delete(oldest);
  }
  return entries;
}

export async function getCharactersFromServer(
  userId: string,
): Promise<Character[]> {
  return (await loadCharacterList(userId)).map((entry) => entry.character);
}

/** Наблюдаемость кэша списков листов (health/verbose, этап 6). */
export function characterListCacheStats(): {
  entries: number;
  max: number;
} {
  return {
    entries: characterListCache.size,
    max: CHARACTER_LIST_CACHE_MAX,
  };
}

/**
 * Дешёвая подпись списка листов для ETag: readdir + stat, без чтения и
 * разбора файлов. Меняется при создании/удалении/правке листа, поэтому
 * `If-None-Match` можно проверить до полного `parse+derive` (этап 6).
 */
export async function getCharacterListSignature(
  userId: string,
): Promise<string> {
  const charsDir = getCharactersDir(userId);
  let files: string[];
  try {
    files = (await fs.readdir(charsDir)).filter((file) =>
      file.endsWith('.json'),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return 'empty';
    throw error;
  }
  const parts = await Promise.all(
    files.map(async (file) => {
      try {
        const stat = await fs.stat(path.join(charsDir, file));
        return `${file}:${stat.size}:${Math.floor(stat.mtimeMs)}`;
      } catch {
        return `${file}:missing`;
      }
    }),
  );
  return parts.sort().join('|');
}

/** Карточки для `?view=summary`: без полного листа, с mtime файла. */
export async function getCharacterSummariesFromServer(
  userId: string,
): Promise<CharacterSummary[]> {
  return (await loadCharacterList(userId)).map(({ character, updatedAt }) => ({
    id: character.id,
    name: character.name,
    systemId:
      typeof character.systemId === 'string' ? character.systemId : null,
    updatedAt,
  }));
}

/**
 * ЧТЕНИЕ одного листа. `null` — файла нет, id небезопасен или файл битый.
 * Нужен PUT-роуту: валидировать патч можно только поверх текущего листа.
 */
export async function getCharacterFromServer(
  userId: string,
  characterId: string,
): Promise<Character | null> {
  const filePath = resolveCharacterFile(getCharactersDir(userId), characterId);
  if (!filePath) return null;

  return readCharacterFile(userId, filePath, characterId);
}

// ЗАПИСЬ: лист всегда живёт в своём файле, поэтому конфликтов между
// листами нет.
export async function saveCharacterToServer(
  userId: string,
  character: Character,
): Promise<Character> {
  const charsDir = getCharactersDir(userId);
  const filePath = resolveCharacterFile(charsDir, character.id);
  if (!filePath) {
    // Сюда попадает только программная ошибка: id нового листа выдаёт сервер,
    // а не клиент. Молча писать «как получилось» нельзя — это путь на диске.
    throw new Error(`Unsafe character id: ${String(character.id)}`);
  }
  await ensureCharactersDir(userId);
  let existed = true;
  let currentBytes = 0;
  try {
    const stat = await fs.stat(filePath);
    currentBytes = stat.size;
  } catch {
    existed = false;
  }
  const normalized = normalizeCharacterRecord(
    character as unknown as Record<string, unknown>,
  ).character;
  // Производные пересчитывает сервер: клиент мог прислать рассогласованный
  // лист, а в файле должен лежать согласованный.
  const derived = applyCharacterDerive(
    normalized as unknown as Record<string, unknown>,
  );
  // `rev` штампуется только здесь и в updateCharacterOnServer: создание
  // начинает счёт с 1, а перезапись существующего файла — +1 к версии на
  // диске, иначе повторная запись через серверный helper откатила бы счётчик.
  let baseRevision = 0;
  if (existed) {
    try {
      baseRevision = readCharacterRevision(
        JSON.parse(await fs.readFile(filePath, 'utf8')),
      );
    } catch {
      baseRevision = 0;
    }
  }
  const stamped = stampCharacterRevision(derived, baseRevision);
  // Квота проверяется до записи: новый лист или рост объёма сверх лимита
  // получают 409, а существующее превышение можно править без роста.
  await enforceCharacterQuota(userId, {
    isNewSheet: !existed,
    currentFileBytes: currentBytes,
    nextFileBytes: Buffer.byteLength(JSON.stringify(stamped), 'utf8'),
  });
  // `.bak` — предыдущая версия листа: одна копия рядом с файлом, в квоту
  // входит как байты, но не как лист (см. docs/data-storage.md).
  await withSheetLock(sheetLockKey(userId, character.id), () =>
    writeJsonAtomic(filePath, stamped as unknown as Character, {
      backup: true,
    }),
  );
  invalidateCharacterList(userId);
  if (!existed) {
    // Маркер «лист создан» — без полного diff. История best-effort: её сбой
    // не должен отменять создание листа. Не-UUID (старые тесты/fixtures)
    // пропускаем: боевой uid всегда UUID.
    if (isUid(userId)) {
      try {
        await appendCreateMarker(userId, character.id);
      } catch (historyError) {
        console.error(
          `Failed to append create marker for ${character.id}:`,
          historyError,
        );
      }
    }
  }
  return stamped as unknown as Character;
}

/**
 * ПЕРЕЗАПИСЬ: обновить один лист с защитой от запоздавших PUT.
 *
 * Возвращает:
 *   • `Character` — запись применена (или отброшена как устаревшая, тогда
 *     возвращается текущее содержимое файла);
 *   • `null` — файла нет (роут отдаст 404);
 * бросает — если чтение/запись не удались (роут отдаст 500, клиент повторит).
 *
 * `options.writeToken` — пара `__page`/`__seq` из тела PUT: защита от того,
 * что запоздавший запрос перетрёт более свежие данные.
 *
 * `options.ifMatch` — версия, на которой клиент сделал правку. Сравнение идёт
 * под per-sheet lock с файлом на диске: несовпадение бросает
 * `RevisionMismatchError` (роут → `409 rev_mismatch`), файл и история не
 * меняются.
 */
export async function updateCharacterOnServer(
  userId: string,
  characterId: string,
  data: Partial<Character>,
  options: { writeToken?: WriteToken; ifMatch?: IfMatch } = {},
): Promise<Character | null> {
  const filePath = resolveCharacterFile(getCharactersDir(userId), characterId);
  // Небезопасный id роут отсекает сам (400) — здесь он просто не даёт пути.
  if (!filePath) return null;

  // Чтение, проверка seq и запись — под одним локом. Иначе после перевода fs
  // на async два PUT могли прочитать один и тот же файл, оба пройти guard и
  // перезаписать друг друга в обратном порядке.
  const result = await withSheetLock(
    sheetLockKey(userId, characterId),
    async () => {
      let content: string;
      try {
        content = await fs.readFile(filePath, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
        throw error;
      }

      let character: Character;
      try {
        character = normalizeCharacterRecord(
          JSON.parse(content) as Record<string, unknown>,
        ).character;
      } catch (e) {
        // Битый файл: НЕ перезаписываем его молча — иначе потеряем остатки данных.
        console.error(`Character file ${characterId} is corrupted:`, e);
        await quarantineBrokenCharacter(
          userId,
          characterId,
          filePath,
          e instanceof Error ? e.message : 'файл не разобрался как JSON-лист',
        );
        throw new Error(`Character file ${characterId} is corrupted`);
      }

      // Проверка версии — до stale-write и до любых записей: клиент,
      // работавший на устаревшей версии, должен получить 409, а не «200,
      // но ничего не сохранено».
      const currentRevision = readCharacterRevision(character);
      if (
        options.ifMatch &&
        !matchesIfMatch(options.ifMatch, currentRevision)
      ) {
        throw new RevisionMismatchError(
          currentRevision,
          setCharacterRevision(
            character as unknown as Record<string, unknown>,
            currentRevision,
          ) as unknown as Character,
        );
      }

      if (isStaleWrite(userId, characterId, options.writeToken)) {
        console.warn(
          `Ignoring stale write for ${userId}/${characterId} ` +
            `(page ${options.writeToken?.page}, seq ${options.writeToken?.seq})`,
        );
        return { character, diff: null };
      }

      // Нормализация принимает «сырой» объект: спред Partial<Character> поверх
      // union-типа TS вывести не может, а normalize всё равно пересобирает лист.
      const updated: Character = normalizeCharacterRecord({
        ...character,
        ...data,
      } as Record<string, unknown>).character;

      // Производные пересчитываются до diff и до записи: в файл и в историю
      // попадает то, что увидит игрок, а не то, что прислал клиент.
      const derived = applyCharacterDerive(
        updated as unknown as Record<string, unknown>,
      ) as unknown as Character;

      // Считаем diff до добавления userId владельца: служебные поля в историю не
      // попадают, а сравнение идёт по содержанию листа.
      const diff = diffCharacterRecords(
        character as unknown as Record<string, unknown>,
        derived as unknown as Record<string, unknown>,
      );

      // Привязка к владельцу. Поле не входит в тип Character (это метаданные,
      // авторизация — по каталогу и cookie), но на диске оно должно быть: так
      // «плоский» бэкап и диагностика видят, чей это лист. Дописываем, если лист
      // пришёл из миграции/импорта без него.
      const withOwner = derived as unknown as Record<string, unknown>;
      if (!withOwner.userId) {
        withOwner.userId = userId;
      }

      // Штамп — после diff: иначе каждая правка писала бы в историю
      // «rev: 5 → 6». Запись, отброшенная как устаревшая, сюда не доходит:
      // файл не перезаписывается, счётчик не растёт.
      const stamped = stampCharacterRevision(
        withOwner,
        readCharacterRevision(character),
      ) as unknown as Character;

      await enforceCharacterQuota(userId, {
        isNewSheet: false,
        currentFileBytes: Buffer.byteLength(content, 'utf8'),
        nextFileBytes: Buffer.byteLength(JSON.stringify(stamped), 'utf8'),
      });

      await writeJsonAtomic(filePath, stamped, { backup: true });
      invalidateCharacterList(userId);
      return { character: stamped, diff };
    },
  );

  if (!result) return null;

  if (result.diff && isUid(userId)) {
    // Журнал не должен ломать сохранение: лист уже записан, ошибку только
    // логируем.
    try {
      await appendHistory(userId, characterId, result.diff);
    } catch (historyError) {
      console.error(
        `Failed to append history for ${userId}/${characterId}:`,
        historyError,
      );
    }
  }
  return result.character;
}

// УДАЛЕНИЕ: файл листа; true — удалили, false — файла не было или он занят.
export async function deleteCharacterFromServer(
  userId: string,
  characterId: string,
): Promise<boolean> {
  const filePath = resolveCharacterFile(getCharactersDir(userId), characterId);
  if (!filePath) return false;

  // Удаление файла, ссылки и журнала — под одним локом: иначе PUT, начавшийся
  // до удаления, мог дописать файл уже после того, как лист считался удалённым.
  return withDataLock(async () => {
    try {
      await fs.unlink(filePath);
    } catch {
      return false;
    }
    await removeSheetBackup(filePath);
    invalidateCharacterList(userId);

    resetWriteSeqGuard(userId, characterId);
    // Ссылка и журнал относятся к удалённому листу: убираем их best-effort,
    // чтобы не оставлять сирот и не отменять уже состоявшееся удаление файла.
    try {
      await revokeShareForCharacter(userId, characterId, { locked: true });
    } catch (shareError) {
      console.error(
        `Failed to revoke share link for deleted character ${characterId}:`,
        shareError,
      );
    }
    await deleteCharacterHistory(userId, characterId);
    // Жёсткое удаление (не корзина) тоже не должно оставлять висячих грантов.
    await revokePartyGrantsForCharacter(userId, characterId, {
      locked: true,
    }).catch((error: unknown) => {
      console.error(
        `Failed to revoke party grants for deleted character ${characterId}:`,
        error,
      );
    });
    return true;
  });
}

// ─── LANDMARK: ARCHIVE AND TRASH ────────────────────────────────────────────
// Архив и корзина — перемещение файла между каталогами, а не флаг в JSON.
// Активный список читает только characters/, поэтому архивные и удалённые
// листы не нужно фильтровать на каждом чтении. Всё, что меняет два каталога,
// идёт под withDataLock — так PUT не допишет файл уже после перемещения.

export interface ArchivedCharacterSummary extends CharacterSummary {
  archivedAt: string;
}

export interface TrashedCharacterSummary extends CharacterSummary {
  deletedAt: string;
  expiresAt: string;
}

type FileSummary = CharacterSummary;

async function readFileSummary(
  filePath: string,
  characterId: string,
): Promise<FileSummary | null> {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8')) as Record<
      string,
      unknown
    >;
    let updatedAt: string | null = null;
    try {
      updatedAt = (await fs.stat(filePath)).mtime.toISOString();
    } catch {
      // Файл исчез между чтением и stat: сводка всё равно пригодна.
    }
    return {
      id: characterId,
      name: typeof parsed.name === 'string' ? parsed.name : '',
      systemId: typeof parsed.systemId === 'string' ? parsed.systemId : null,
      updatedAt,
    };
  } catch {
    // Битый файл не должен ронять список архива: пропускаем его.
    return null;
  }
}

async function listJsonFileNames(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .filter((entry) => !entry.name.endsWith('.meta.json'))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/**
 * Архивировать лист: `characters/<id>.json` → `archive/<id>.json`.
 * Повторный вызов идемпотентен: если файл уже в архиве, вернётся его сводка.
 */
export async function archiveCharacterFromServer(
  userId: string,
  characterId: string,
): Promise<ArchivedCharacterSummary | null> {
  const source = resolveCharacterFile(getCharactersDir(userId), characterId);
  const destination = getArchiveFile(userId, characterId);
  if (!source || !destination) return null;

  return withDataLock(async () => {
    try {
      await fs.stat(source);
    } catch {
      // Источника нет: либо листа не существует, либо он уже в архиве.
      const existing = await readFileSummary(destination, characterId);
      if (!existing) return null;
      let archivedAt: string;
      try {
        archivedAt = (await fs.stat(destination)).mtime.toISOString();
      } catch {
        return null;
      }
      invalidateCharacterList(userId);
      return { ...existing, archivedAt };
    }

    await fs.mkdir(getArchiveDir(userId), { recursive: true });
    await moveFileOrDir(source, destination);
    await removeSheetBackup(source);
    const archivedAt = new Date().toISOString();
    const summary = await readFileSummary(destination, characterId);
    invalidateCharacterList(userId);
    resetWriteSeqGuard(userId, characterId);
    try {
      await revokeShareForCharacter(userId, characterId, { locked: true });
    } catch (error) {
      console.error(
        `Failed to revoke share link for archived character ${characterId}:`,
        error,
      );
    }
    return summary ? { ...summary, archivedAt } : null;
  });
}

/** Вернуть лист из архива; квота листов проверяется как при создании. */
export async function unarchiveCharacterFromServer(
  userId: string,
  characterId: string,
): Promise<CharacterSummary | null> {
  const source = getArchiveFile(userId, characterId);
  const destination = resolveCharacterFile(
    getCharactersDir(userId),
    characterId,
  );
  if (!source || !destination) return null;

  return withDataLock(async () => {
    try {
      await fs.stat(source);
    } catch {
      return null;
    }

    // Квота — не 500: роут превратит это в 409.
    await enforceCharacterQuota(userId, { isNewSheet: true });

    await fs.mkdir(getCharactersDir(userId), { recursive: true });
    await moveFileOrDir(source, destination);
    invalidateCharacterList(userId);
    resetWriteSeqGuard(userId, characterId);
    return readFileSummary(destination, characterId);
  });
}

/** Полный архивный лист (для выгрузки права на доступ и бэкапа). */
export async function getArchivedCharacterFromServer(
  userId: string,
  characterId: string,
): Promise<Character | null> {
  const filePath = getArchiveFile(userId, characterId);
  if (!filePath) return null;
  return readCharacterFile(userId, filePath, characterId);
}

export async function listArchivedCharacters(
  userId: string,
): Promise<ArchivedCharacterSummary[]> {
  const dir = getArchiveDir(userId);
  const files = await listJsonFileNames(dir);
  const entries = await Promise.all(
    files.map(async (file) => {
      const characterId = file.slice(0, -'.json'.length);
      const filePath = path.join(dir, file);
      const summary = await readFileSummary(filePath, characterId);
      if (!summary) return null;
      try {
        const stat = await fs.stat(filePath);
        return { ...summary, archivedAt: stat.mtime.toISOString() };
      } catch {
        return null;
      }
    }),
  );
  return entries
    .filter((entry): entry is ArchivedCharacterSummary => !!entry)
    .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}

/** Очистить архив навсегда: файлы, история и (на всякий случай) ссылки. */
export async function trashAllArchived(
  userId: string,
  now: number = Date.now(),
): Promise<number> {
  const archived = await listArchivedCharacters(userId);
  let moved = 0;
  for (const entry of archived) {
    const trashed = await trashArchivedCharacterFromServer(
      userId,
      entry.id,
      now,
    );
    if (trashed) moved += 1;
  }
  return moved;
}

async function readTrashedEntry(
  userId: string,
  characterId: string,
  now: number = Date.now(),
): Promise<TrashedCharacterSummary | null> {
  const file = getTrashFile(userId, characterId);
  const metaFile = getTrashMetaFile(userId, characterId);
  if (!file || !metaFile) return null;

  const summary = await readFileSummary(file, characterId);
  if (!summary) return null;

  let meta = await readTrashMeta(metaFile);
  if (!meta || meta.kind !== 'character') {
    // Метаданные могли не записаться: возраст файла — запасной ориентир.
    try {
      const stat = await fs.stat(file);
      meta = createCharacterTrashMeta(characterId, stat.mtimeMs);
    } catch {
      return null;
    }
  }
  if (isTrashExpired(meta, now)) return null;

  return {
    ...summary,
    deletedAt: meta.deletedAt,
    expiresAt: meta.expiresAt,
  };
}

/**
 * Удалить лист в корзину. `DELETE /api/characters/[id]` использует эту
 * функцию; `deleteCharacterFromServer` остаётся окончательным удалением для
 * очистки корзины и тестов.
 */
async function trashFromSource(
  userId: string,
  characterId: string,
  source: string | null,
  now: number,
): Promise<TrashedCharacterSummary | null> {
  const destination = getTrashFile(userId, characterId);
  const metaFile = getTrashMetaFile(userId, characterId);
  if (!source || !destination || !metaFile) return null;

  return withDataLock(async () => {
    try {
      await fs.stat(source);
    } catch {
      // Повторный DELETE не должен создавать вторую запись: отдаём уже
      // существующую, если срок ещё не истёк.
      return readTrashedEntry(userId, characterId, now);
    }

    await fs.mkdir(getTrashDir(userId), { recursive: true });
    await moveFileOrDir(source, destination);
    await removeSheetBackup(source);
    const meta = createCharacterTrashMeta(characterId, now);
    try {
      await writeJsonAtomic(metaFile, meta);
    } catch (error) {
      // Файл уже в корзине: метаданные — вспомогательные, восстановление
      // умеет опираться на mtime. Не отдаём 500 из-за них.
      console.error(
        `Failed to write trash metadata for ${userId}/${characterId}:`,
        error,
      );
    }

    invalidateCharacterList(userId);
    resetWriteSeqGuard(userId, characterId);
    try {
      await revokeShareForCharacter(userId, characterId, { locked: true });
    } catch (error) {
      console.error(
        `Failed to revoke share link for deleted character ${characterId}:`,
        error,
      );
    }
    return readTrashedEntry(userId, characterId, now);
  });
}

/**
 * Удалить лист в корзину. `DELETE /api/characters/[id]` использует эту
 * функцию; `deleteCharacterFromServer` остаётся окончательным удалением для
 * очистки корзины и тестов.
 */
export async function trashCharacterFromServer(
  userId: string,
  characterId: string,
  now: number = Date.now(),
): Promise<TrashedCharacterSummary | null> {
  return trashFromSource(
    userId,
    characterId,
    resolveCharacterFile(getCharactersDir(userId), characterId),
    now,
  );
}

/** Удалить в корзину лист, который уже лежит в архиве. */
export async function trashArchivedCharacterFromServer(
  userId: string,
  characterId: string,
  now: number = Date.now(),
): Promise<TrashedCharacterSummary | null> {
  return trashFromSource(
    userId,
    characterId,
    getArchiveFile(userId, characterId),
    now,
  );
}

export async function listTrashedCharacters(
  userId: string,
  now: number = Date.now(),
): Promise<TrashedCharacterSummary[]> {
  const dir = getTrashDir(userId);
  const files = await listJsonFileNames(dir);
  const entries = await Promise.all(
    files.map((file) => {
      const characterId = file.slice(0, -'.json'.length);
      return readTrashedEntry(userId, characterId, now);
    }),
  );
  return entries
    .filter((entry): entry is TrashedCharacterSummary => !!entry)
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

/** Вернуть лист из корзины. Просроченная запись не восстанавливается. */
export async function restoreCharacterFromTrash(
  userId: string,
  characterId: string,
  now: number = Date.now(),
): Promise<CharacterSummary | null> {
  const source = getTrashFile(userId, characterId);
  const metaFile = getTrashMetaFile(userId, characterId);
  const destination = resolveCharacterFile(
    getCharactersDir(userId),
    characterId,
  );
  if (!source || !metaFile || !destination) return null;

  return withDataLock(async () => {
    const entry = await readTrashedEntry(userId, characterId, now);
    if (!entry) {
      // Просрочено или уже удалено: чистим остатки, чтобы не копить мусор.
      await purgeTrashEntryLocked(userId, characterId);
      return null;
    }

    await enforceCharacterQuota(userId, { isNewSheet: true });
    await fs.mkdir(getCharactersDir(userId), { recursive: true });
    await moveFileOrDir(source, destination);
    await fs.unlink(metaFile).catch(() => undefined);
    invalidateCharacterList(userId);
    resetWriteSeqGuard(userId, characterId);
    return readFileSummary(destination, characterId);
  });
}

async function purgeTrashEntryLocked(
  userId: string,
  characterId: string,
): Promise<boolean> {
  const file = getTrashFile(userId, characterId);
  const metaFile = getTrashMetaFile(userId, characterId);
  if (!file || !metaFile) return false;

  let removed = false;
  try {
    await fs.unlink(file);
    invalidateCachedFile(file);
    removed = true;
  } catch {
    // Файла уже нет — не ошибка очистки.
  }
  await fs.unlink(metaFile).catch(() => undefined);
  await deleteCharacterHistory(userId, characterId);
  // Окончательная очистка — последняя точка, где можно снять гранты: до неё
  // архив/корзина обратимы и гранты сохраняются осознанно (D10 ARCHIVE).
  await revokePartyGrantsForCharacter(userId, characterId, {
    locked: true,
  }).catch((error: unknown) => {
    console.error(
      `Failed to revoke party grants for purged character ${characterId}:`,
      error,
    );
  });
  await revokeShareForCharacter(userId, characterId, { locked: true }).catch(
    () => undefined,
  );
  if (removed) invalidateCharacterList(userId);
  return removed;
}

export async function purgeTrashEntry(
  userId: string,
  characterId: string,
): Promise<boolean> {
  return withDataLock(() => purgeTrashEntryLocked(userId, characterId));
}

/** Очистить корзину целиком; возвращает число удалённых листов. */
export async function purgeTrash(userId: string): Promise<number> {
  const dir = getTrashDir(userId);
  const files = await listJsonFileNames(dir);
  if (files.length === 0) return 0;

  return withDataLock(async () => {
    let removed = 0;
    for (const file of files) {
      const characterId = file.slice(0, -'.json'.length);
      if (await purgeTrashEntryLocked(userId, characterId)) removed += 1;
    }
    return removed;
  });
}
