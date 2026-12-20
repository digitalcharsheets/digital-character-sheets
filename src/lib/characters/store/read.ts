import fs from 'fs/promises';
import path from 'path';

import { healCharacterDerive } from '@/lib/character-derive';
import { quarantineBrokenCharacter } from '@/lib/character-quarantine';
import {
  readCharacterRevision,
  setCharacterRevision,
} from '@/lib/character-revision';
import { normalizeCharacterRecord } from '@/lib/character-version';
import { logFailure } from '@/lib/log';
import {
  getCharactersDir,
  readThroughCache,
  resolveCharacterFile,
} from '@/lib/storage';
import { Character } from '@/lib/types';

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

export function invalidateCharacterList(userId: string): void {
  const charsDir = getCharactersDir(userId);
  characterListCache.delete(charsDir);
  invalidateCharacterCount(charsDir);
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

/**
 * Дешёвая подпись списка листов для ETag: readdir + stat, без чтения и
 * разбора файлов. Меняется при создании/удалении/правке листа, поэтому
 * `If-None-Match` можно проверить до полного `parse+derive` (этап 6).
 * Та же подпись валидирует кэш списка, так что 304 и кэш не расходятся.
 */
export async function getCharacterListSignature(
  userId: string,
): Promise<string> {
  const charsDir = getCharactersDir(userId);
  let files: string[];
  try {
    files = await characterListFiles(charsDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return 'empty';
    throw error;
  }
  return characterListSignature(charsDir, files);
}

/** Карточки для `?view=summary`: без полного листа, с mtime файла. */
export async function getCharacterSummariesFromServer(
  userId: string,
  listSignature?: string,
): Promise<CharacterSummary[]> {
  return (await loadCharacterList(userId, listSignature)).map(
    ({ character, updatedAt }) => ({
      id: character.id,
      name: character.name,
      systemId:
        typeof character.systemId === 'string' ? character.systemId : null,
      updatedAt,
    }),
  );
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
