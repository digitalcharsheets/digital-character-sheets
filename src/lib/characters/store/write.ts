import fs from 'fs/promises';

import { getCharacterModule } from '@/games/character-system';
import { RevisionMismatchError } from '@/lib/character-conflict';
import { applyCharacterDerive } from '@/lib/character-derive';
import {
  appendCreateMarker,
  appendHistory,
  deleteCharacterHistory,
} from '@/lib/character-history';
import { quarantineBrokenCharacter } from '@/lib/character-quarantine';
import {
  readCharacterRevision,
  setCharacterRevision,
  stampCharacterRevision,
} from '@/lib/character-revision';
import { normalizeCharacterRecord } from '@/lib/character-version';
import { publishChange } from '@/lib/events';
import { diffCharacterRecords } from '@/lib/history-diff';
import { isUid } from '@/lib/ids';
import { logFailure, logWarn } from '@/lib/log';
import { enforceCharacterQuota } from '@/lib/quotas';
import { revokeShareForCharacter } from '@/lib/shares';
import {
  afterDataLock,
  getCharactersDir,
  resolveCharacterFile,
  withDataLock,
  withSheetLock,
  writeJsonAtomic,
} from '@/lib/storage';
import { matchesIfMatch, type IfMatch } from '@/lib/storage/shared';
import { Character } from '@/lib/types';

import type { WriteToken } from '../shared';
import {
  ensureCharactersDir,
  removeSheetBackup,
  sheetLockKey,
} from './internal';
import { invalidateCharacterList } from './read';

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
  afterDataLock(() =>
    publishChange({
      type: 'character',
      uid: userId,
      characterId: character.id,
    }),
  );
  if (!existed) {
    // Маркер «лист создан» — без полного diff. История best-effort: её сбой
    // не должен отменять создание листа. Не-UUID (старые тесты/fixtures)
    // пропускаем: боевой uid всегда UUID.
    if (isUid(userId)) {
      try {
        await appendCreateMarker(userId, character.id);
      } catch (historyError) {
        logFailure('character.history.create_marker.failed', historyError, {
          characterId: character.id,
        });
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
        logFailure('character.write.corrupted', e, { characterId });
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
        logWarn('character.write.stale_ignored', {
          characterId,
          page: options.writeToken?.page,
          seq: options.writeToken?.seq,
          userId,
        });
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
      const historyConfig = getCharacterModule(character)?.history;
      const diff = diffCharacterRecords(
        character as unknown as Record<string, unknown>,
        derived as unknown as Record<string, unknown>,
        { itemLabelFields: historyConfig?.itemLabelFields },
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
      afterDataLock(() =>
        publishChange({ type: 'character', uid: userId, characterId }),
      );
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
      logFailure('character.history.append.failed', historyError, {
        characterId,
        userId,
      });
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
    afterDataLock(() =>
      publishChange({ type: 'character', uid: userId, characterId }),
    );

    resetWriteSeqGuard(userId, characterId);
    // Ссылка и журнал относятся к удалённому листу: убираем их best-effort,
    // чтобы не оставлять сирот и не отменять уже состоявшееся удаление файла.
    try {
      await revokeShareForCharacter(userId, characterId, { locked: true });
    } catch (shareError) {
      logFailure('character.delete.share_revoke.failed', shareError, {
        characterId,
      });
    }
    await deleteCharacterHistory(userId, characterId);
    return true;
  });
}
