/**
 * Единая политика активных live-соединений. Адаптеры передают только
 * измерения (IP, пользователь, стол, публичный токен), а решение о лимите
 * принимает ядро, чтобы счётчики не разъезжались между потоками.
 */
export interface LiveLimitPolicy {
  total: number;
  perIp?: number;
  perUser?: number;
  perParty?: number;
  perToken?: number;
}

/**
 * Единые пределы активных SSE-соединений. Теги, которых нет в запросе, в
 * соответствующем лимите не учитываются: публичный ТВ не знает пользователя
 * и стола, поэтому его ограничивают только общий и адресный пределы.
 */
const LIMITS: LiveLimitPolicy = {
  total: 200,
  perIp: 16,
  perToken: 4,
};

export function getLiveLimits(): LiveLimitPolicy {
  return LIMITS;
}
