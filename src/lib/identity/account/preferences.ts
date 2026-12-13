import { normalizeCharacterOrder } from '../../characters';
import { withDataLock } from '../../data-lock';
import type { Language } from '../../language';
import {
  readStoredUser,
  USER_SCHEMA_VERSION,
  writeStoredUser,
  type StoredUser,
} from '../../user-schema';

/**
 * Настройки профиля, не требующие пароля: язык и порядок карточек.
 *
 * Оба приходят на каждое действие в UI и пишутся под data-lock, чтобы не
 * откатить параллельную админскую правку; через `updateUserProfile` они не
 * идут, потому что подтверждение личности здесь не нужно.
 */

/**
 * Сохранить пользовательский порядок карточек.
 *
 * Как и язык, это не смена профиля с паролем: приходит на каждое перетаскивание
 * и пишется под data-lock, чтобы не откатить параллельную правку админа.
 */
export async function updateUserCharacterOrder(
  currentUserId: string,
  order: readonly string[],
): Promise<StoredUser | null> {
  const normalized = normalizeCharacterOrder(order) ?? [];
  return withDataLock(async () => {
    const fresh = await readStoredUser(currentUserId);
    if (!fresh) return null;
    const current = fresh.characterOrder ?? [];
    if (
      current.length === normalized.length &&
      current.every((id, index) => id === normalized[index])
    ) {
      return fresh;
    }

    const updated: StoredUser = {
      ...fresh,
      schemaVersion: USER_SCHEMA_VERSION,
      characterOrder: normalized,
      updatedAt: new Date().toISOString(),
    };
    await writeStoredUser(currentUserId, updated);
    return updated;
  });
}

/**
 * Сохранить выбранный язык интерфейса.
 *
 * Не через `updateUserProfile`: смена языка не требует пароля, не трогает
 * логин и индекс, и приходит на каждое переключение в UI. Профиль
 * перечитывается под локом, чтобы не откатить параллельную правку админа
 * (роль, блокировка, логин).
 */
export async function updateUserLanguage(
  currentUserId: string,
  language: Language,
): Promise<StoredUser | null> {
  return withDataLock(async () => {
    const fresh = await readStoredUser(currentUserId);
    if (!fresh) return null;
    if (fresh.language === language) return fresh;

    const updated: StoredUser = {
      ...fresh,
      schemaVersion: USER_SCHEMA_VERSION,
      language,
      updatedAt: new Date().toISOString(),
    };
    await writeStoredUser(currentUserId, updated);
    return updated;
  });
}
