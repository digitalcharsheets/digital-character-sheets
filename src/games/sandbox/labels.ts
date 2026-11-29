import type {
  SandboxConditionKind,
  SandboxItemStatus,
  SandboxPurchaseKind,
} from './types';

/**
 * ─── LANDMARK: SANDBOX LABELS ────────────────────────────────────────────
 * Один слой «код → i18n-ключ» для кодов листа. Его используют лист, история
 * и Excel: иначе одна и та же покупка подписана по-разному в четырёх местах,
 * а новый вид состояния требует правок в каждом.
 *
 * `translateOr` не подставляет «сырой ключ» вместо значения: если перевода
 * нет, возвращается исходный код (например, id), а не `sandbox.*`.
 */
export function itemStatusKey(status: SandboxItemStatus): string {
  return status === 'carried' ? 'sandbox.statusCarried' : 'sandbox.statusLost';
}

export function purchaseKindKey(kind: SandboxPurchaseKind): string {
  return kind === 'advance' ? 'sandbox.kindAdvance' : 'sandbox.kindGear';
}

export function conditionKindKey(kind: SandboxConditionKind): string {
  switch (kind) {
    case 'boon':
      return 'sandbox.conditionBoon';
    case 'curse':
      return 'sandbox.conditionCurse';
    default:
      return 'sandbox.conditionInjury';
  }
}

export function translateOr(
  t: (key: string) => string,
  key: string,
  fallback: string,
): string {
  const value = t(key);
  return value === key ? fallback : value;
}
