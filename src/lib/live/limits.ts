import { parseRuntimeEnv, type RuntimeEnvSource } from '@/lib/env';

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
 * Пределы по умолчанию для эталонного профиля: 100 столов × 4 участника
 * (не более 24 соединений на стол), 100 ТВ и 200 экранов столов. Оператор
 * может поднять или опустить любой предел через `DCS_LIVE_MAX_*`; значения
 * проверяются `validateRuntimeEnv` на старте, а здесь разбираются отдельно,
 * чтобы health и юнит-тесты не зависели от порядка инициализации.
 */
export const LIVE_LIMIT_DEFAULTS: LiveLimitPolicy = {
  total: 1000,
  perIp: 64,
  perUser: 8,
  perParty: 24,
  perToken: 4,
};

export function getLiveLimits(
  source: RuntimeEnvSource = process.env,
): LiveLimitPolicy {
  const env = parseRuntimeEnv({
    DCS_LIVE_MAX_TOTAL: source.DCS_LIVE_MAX_TOTAL,
    DCS_LIVE_MAX_PER_IP: source.DCS_LIVE_MAX_PER_IP,
    DCS_LIVE_MAX_PER_USER: source.DCS_LIVE_MAX_PER_USER,
    DCS_LIVE_MAX_PER_PARTY: source.DCS_LIVE_MAX_PER_PARTY,
    DCS_LIVE_MAX_PER_TOKEN: source.DCS_LIVE_MAX_PER_TOKEN,
  });
  return {
    total: env.DCS_LIVE_MAX_TOTAL ?? LIVE_LIMIT_DEFAULTS.total,
    perIp: env.DCS_LIVE_MAX_PER_IP ?? LIVE_LIMIT_DEFAULTS.perIp,
    perUser: env.DCS_LIVE_MAX_PER_USER ?? LIVE_LIMIT_DEFAULTS.perUser,
    perParty: env.DCS_LIVE_MAX_PER_PARTY ?? LIVE_LIMIT_DEFAULTS.perParty,
    perToken: env.DCS_LIVE_MAX_PER_TOKEN ?? LIVE_LIMIT_DEFAULTS.perToken,
  };
}
