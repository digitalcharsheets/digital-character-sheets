import { scanUserRecords } from '../user-schema';

/**
 * Есть ли активный админ кроме `excludeUid`. Проверка последнего админа
 * нужна и смене роли, и блокировке, и удалению: во всех трёх случаях система
 * не должна остаться без того, кто может войти в панель.
 */
export async function hasOtherActiveAdmin(
  excludeUid: string,
): Promise<boolean> {
  return (await scanUserRecords()).records.some(
    (record) =>
      record.uid !== excludeUid &&
      record.user.role === 'admin' &&
      !record.user.isBlocked,
  );
}
