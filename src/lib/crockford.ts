/**
 * Общий алфавит Crockford base32 и генератор случайного тела id.
 *
 * Живёт отдельно от `ids.ts`, потому что тело сценовых id генерирует и
 * клиент (редактор создаёт токены и примитивы до сохранения). Модуль
 * использует только Web Crypto, доступный и в Node 22+, и в браузере, — ни
 * одной серверной зависимости.
 */

export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 10 символов тела: 50 бит энтропии, читается вслух без I/L/O/U. */
export const CROCKFORD_BODY_LENGTH = 10;

/** Случайное тело id указанной длины. */
export function randomCrockfordBody(length: number): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let body = '';
  for (let index = 0; index < length; index += 1) {
    // 256 делится на 32 нацело: смещения распределения здесь нет.
    body += CROCKFORD_ALPHABET[bytes[index] % CROCKFORD_ALPHABET.length];
  }
  return body;
}
