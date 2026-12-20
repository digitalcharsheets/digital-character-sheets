import fs from 'fs/promises';
import path from 'path';

import { healCharacterDerive } from '@/lib/character-derive';
import { quarantineBrokenCharacter } from '@/lib/character-quarantine';
import {
  readCharacterRevision,
  setCharacterRevision,
} from '@/lib/character-revision';
import { normalizeCharacterRecord } from '@/lib/character-version';
import type { Language } from '@/lib/language';
import { logFailure } from '@/lib/log';
import {
  getCharactersDir,
  readThroughCache,
  resolveCharacterFile,
} from '@/lib/storage';
import { Character } from '@/lib/types';

import { buildCharacterCardSummaries } from '../card-summary-server';
import type { CharacterSummary } from '../shared';
import { invalidateCharacterCount } from './count';
import { fileExists } from './internal';

/**
 * Кэш списка листов на каталог. Подпись — readdir плюс `(имя, размер, mtime)`
 * каждого файла: правка существующего листа на месте (EXDEV-fallback или
 * внешний редактор) не меняет mtime каталога, а подпись файла меняет.
 * Дополнительно инвалидируем явно из save/update/delete, не полагаясь на
 * гранулярность mtime.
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

/**
 * Кэш карточек для `?view=summary`: ключ — каталог листов плюс язык (подпись
 * `CardSummary` локализована). Подпись файлов та же, что у списка и ETag;
 * явная инвалидация — из `invalidateCharacterList`.
 */
const CHARACTER_SUMMARY_CACHE_MAX = 64;
const CHARACTER_SUMMARY_CACHE_TTL_MS = 60_000;

const characterSummaryCache = new Map<
  string,
  {
    signature: string;
    summaries: CharacterSummary[];
    storedAt: number;
  }
>();

function summaryCacheKey(charsDir: string, language: Language): string {
  return `${charsDir}\u0000${language}`;
}

function rememberSummary(
  key: string,
  entry: { signature: string; summaries: CharacterSummary[]; storedAt: number },
): void {
  characterSummaryCache.delete(key);
  characterSummaryCache.set(key, entry);
  while (characterSummaryCache.size > CHARACTER_SUMMARY_CACHE_MAX) {
    const oldest = characterSummaryCache.keys().next().value;
    if (oldest === undefined) break;
    characterSummaryCache.delete(oldest);
  }
}

export function invalidateCharacterList(userId: string): void {
  const charsDir = getCharactersDir(userId);
  characterListCache.delete(charsDir);
  invalidateCharacterCount(charsDir);
  const prefix = `${charsDir}\u0000`;
  for (const key of [...characterSummaryCache.keys()]) {
    if (key.startsWith(prefix)) characterSummaryCache.delete(key);
  }
}

export async function readCharacterFile(
  userId: string,
  filePath: string,
  characterId: string,
): Promise<Character | null> {
  const character = await readThroughCache<Character>(filePath, (raw) => {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const normalized = normalizeCharacterRecord(parsed);
      // Неподдерживаемый лист (старая/новая версия схемы, неизвестный плагин)
      // не нормализуется и не «лечится»: файл отдаётся как есть, а preflight
      // не пустит такой лист в работу. Отставшие производные у листа текущей
      // версии чинит startup-обход и запись, а не чтение.
      const character = normalized.supported
        ? healCharacterDerive(
            normalized.character as unknown as Record<string, unknown>,
            typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 0,
          )
        : parsed;
      // Файл без `rev` читается как версия 0: клиент и серверная проверка
      // конфликта получают число даже у неподдерживаемого листа.
      return setCharacterRevision(
        character,
        readCharacterRevision(parsed),
      ) as unknown as Character;
    } catch (error) {
      logFailure('character.read.corrupted', error, { characterId });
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

/** JSON-файлы листов в каталоге; порядок readdir не гарантирован. */
async function characterListFiles(charsDir: string): Promise<string[]> {
  return (await fs.readdir(charsDir)).filter((file) => file.endsWith('.json'));
}

/**
 * Дешёвая подпись списка: имена файлов и `(size, mtime)` каждого. Это тот же
 * набор данных, что читает ETag, поэтому кэш списка и HTTP-валидатор видят
 * правку одного и того же файла одинаково — включая запись на месте без
 * rename, которая не трогает mtime каталога.
 */
async function characterListSignature(
  charsDir: string,
  files: readonly string[],
): Promise<string> {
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

// ЧТЕНИЕ: все листы пользователя; битый файл пропускается, а не роняет список.
// Каталог здесь не создаётся: у нового аккаунта листов ещё нет.
export async function loadCharacterList(
  userId: string,
  precomputedSignature?: string,
): Promise<CharacterListEntry[]> {
  const charsDir = getCharactersDir(userId);

  let files: string[];
  try {
    files = await characterListFiles(charsDir);
  } catch (error) {
    // ENOENT — обычное состояние нового аккаунта, а не ошибка: каталог
    // появляется с первым листом (чтение его не создаёт).
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      logFailure('character.list.failed', error, { userId });
    }
    return [];
  }

  // Подпись считается до чтения: если файл изменится между подписью и
  // разбором, запись ляжет под старую подпись и следующее чтение её
  // перечитает. Обратный порядок закэшировал бы старые данные как свежие.
  const signature =
    precomputedSignature ?? (await characterListSignature(charsDir, files));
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

/**
 * Все листы пользователя. `listSignature` — уже посчитанная подпись для
 * HTTP-валидатора: роут отдаёт её, чтобы не делать readdir+stat дважды.
 */
export async function getCharactersFromServer(
  userId: string,
  listSignature?: string,
): Promise<Character[]> {
  return (await loadCharacterList(userId, listSignature)).map(
    (entry) => entry.character,
  );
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

export interface CharacterListSnapshot {
  /** JSON-файлы листов на момент подписи (порядок readdir не гарантирован). */
  files: string[];
  /** Подпись для ETag и кэшей: readdir + `(имя, размер, mtime)` файлов. */
  signature: string;
}

/**
 * Дешёвый снимок списка: readdir + stat, без чтения и разбора файлов.
 * Роут берёт его один раз на запрос: по подписи отвечает 304, а `files`
 * передаёт summary-пути, чтобы не делать readdir второй раз.
 */
export async function getCharacterListSnapshot(
  userId: string,
): Promise<CharacterListSnapshot> {
  const charsDir = getCharactersDir(userId);
  let files: string[];
  try {
    files = await characterListFiles(charsDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return { files: [], signature: 'empty' };
    }
    throw error;
  }
  return { files, signature: await characterListSignature(charsDir, files) };
}

interface RawSummaryEntry {
  summary: CharacterSummary;
  raw: Record<string, unknown>;
}

/**
 * Сырая запись для карточки: разбираем JSON, но не нормализуем и не лечим
 * производные — дашборду нужны только подпись, имя, система и mtime. Битый
 * файл, как и в полном списке, уходит в карантин и не попадает в карточки.
 */
async function readRawSummaryEntry(
  userId: string,
  filePath: string,
  characterId: string,
): Promise<RawSummaryEntry | null> {
  let rawText: string;
  try {
    rawText = await fs.readFile(filePath, 'utf8');
  } catch {
    // Файл исчез между readdir и чтением — как и в полном списке, пропускаем.
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    logFailure('character.read.corrupted', error, { characterId });
    await quarantineBrokenCharacter(
      userId,
      characterId,
      filePath,
      'файл не разобрался как JSON-лист',
    );
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const error = new Error('character file is not a JSON object');
    logFailure('character.read.corrupted', error, { characterId });
    await quarantineBrokenCharacter(
      userId,
      characterId,
      filePath,
      'файл листа не является JSON-объектом',
    );
    return null;
  }
  const raw = parsed as Record<string, unknown>;

  let updatedAt: string | null = null;
  try {
    updatedAt = (await fs.stat(filePath)).mtime.toISOString();
  } catch {
    /* файл удалили между чтением и stat */
  }

  return {
    summary: {
      id:
        typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : characterId,
      name: typeof raw.name === 'string' ? raw.name : '',
      systemId: typeof raw.systemId === 'string' ? raw.systemId : null,
      updatedAt,
    },
    raw,
  };
}

/**
 * Карточки для `?view=summary`: id/имя/система/mtime плюс готовая подпись
 * `CardSummary`, посчитанная слотом плагина по сырому листу (без
 * `normalizeCharacterRecord` и `healCharacterDerive`). Повторный запрос с той
 * же подписью и языком не читает файлы; смена языка меняет ключ кэша, а
 * ETag в роуте учитывает язык.
 */
export async function getCharacterSummariesFromServer(
  userId: string,
  listSignature: string | undefined,
  language: Language,
  files?: readonly string[],
): Promise<CharacterSummary[]> {
  const charsDir = getCharactersDir(userId);
  let fileNames: readonly string[];
  if (files) {
    fileNames = files;
  } else {
    try {
      fileNames = await characterListFiles(charsDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return [];
      throw error;
    }
  }
  const signature =
    listSignature ?? (await characterListSignature(charsDir, fileNames));
  const cacheKey = summaryCacheKey(charsDir, language);
  const cached = characterSummaryCache.get(cacheKey);
  if (
    cached &&
    cached.signature === signature &&
    Date.now() - cached.storedAt <= CHARACTER_SUMMARY_CACHE_TTL_MS
  ) {
    rememberSummary(cacheKey, cached);
    return cached.summaries;
  }

  const entries = (
    await Promise.all(
      fileNames.map((file) =>
        readRawSummaryEntry(
          userId,
          path.join(charsDir, file),
          file.slice(0, -5),
        ),
      ),
    )
  )
    .filter((entry): entry is RawSummaryEntry => entry !== null)
    // Тот же порядок по умолчанию, что у полного списка: свежие сверху.
    .sort((a, b) =>
      (b.summary.updatedAt ?? '').localeCompare(a.summary.updatedAt ?? ''),
    );

  const cardSummaries = await buildCharacterCardSummaries(
    entries.map((entry) => entry.raw as unknown as Character),
    language,
  );
  const summaries = entries.map((entry, index) => ({
    ...entry.summary,
    cardSummary: cardSummaries[index] ?? null,
  }));
  rememberSummary(cacheKey, {
    signature,
    summaries,
    storedAt: Date.now(),
  });
  return summaries;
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

export type FileSummary = CharacterSummary;

export async function readFileSummary(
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
