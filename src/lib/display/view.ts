/**
 * Общие помощники экрана стола. HP-помощники и инициалы переехали в ядро
 * (`@/lib/vitals`): они нужны и рендеру сцены, поэтому ре-экспорт сохраняет
 * существующие импорты. Разбор `Retry-After` живёт в потоковом клиенте
 * (`@/lib/live/client`), чтобы его не дублировать.
 */

export {
  hpFromVitals,
  hpRatio,
  hpTone,
  isHealthVital,
  tokenInitials,
  type HpValue,
  type HpTone,
  type VitalLike,
} from '@/lib/vitals';
