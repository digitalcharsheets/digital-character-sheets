import type { GameHistoryConfig } from '@/games/types';

import { conditionKindKey, itemStatusKey, purchaseKindKey } from './labels';

/**
 * Подписи экрана истории для эталонной игры. Ключи — из её словаря
 * (`sandbox.*`), кроме общих (имя листа, заметки); ядро по ним только рисует
 * «было/стало» и не знает, что такое ранг, предмет или покупка.
 *
 * Коллекции объявлены отдельно: без `collections` история показала бы путь
 * `items`, а не «Предметы · Верёвка · Количество». Кодовые значения
 * (`status`, `kind`) переводятся через `valueLabels`, иначе игрок увидит
 * `carried` вместо «В наличии».
 */
export const sandboxHistory: GameHistoryConfig = {
  labels: {
    name: 'common.name',
    rank: 'sandbox.rank',
    origin: 'sandbox.origin',
    role: 'sandbox.role',
    total: 'sandbox.total',
    manualTotal: 'sandbox.manualTotal',
    notes: 'sandbox.notes',
    'stats.might': 'sandbox.stat.might',
    'stats.wits': 'sandbox.stat.wits',
    items: 'sandbox.items',
    'items.name': 'common.name',
    'items.qty': 'sandbox.qty',
    'items.weight': 'sandbox.weight',
    'items.status': 'sandbox.status',
    'items.notes': 'sandbox.notes',
    carryWeight: 'sandbox.carryWeight',
    'xp.earned': 'sandbox.xpEarned',
    'xp.spent': 'sandbox.xpSpent',
    xpFree: 'sandbox.xpFree',
    purchases: 'sandbox.purchases',
    'purchases.label': 'sandbox.purchaseLabel',
    'purchases.kind': 'sandbox.purchaseKind',
    'purchases.cost': 'sandbox.cost',
    conditions: 'sandbox.conditions',
    'conditions.kind': 'sandbox.conditionKind',
    'conditions.name': 'common.name',
    'conditions.severity': 'sandbox.severity',
    'conditions.effect': 'sandbox.effect',
    'conditions.source': 'sandbox.source',
    'conditions.notes': 'sandbox.notes',
    'companion.name': 'sandbox.companionName',
    'companion.kind': 'sandbox.companionKind',
    'companion.notes': 'sandbox.notes',
  },
  collections: {
    items: 'sandbox.items',
    purchases: 'sandbox.purchases',
    conditions: 'sandbox.conditions',
  },
  itemLabelFields: ['name', 'title', 'description', 'label'],
  valueLabels: {
    'items.status': {
      carried: itemStatusKey('carried'),
      lost: itemStatusKey('lost'),
    },
    'purchases.kind': {
      advance: purchaseKindKey('advance'),
      gear: purchaseKindKey('gear'),
    },
    'conditions.kind': {
      injury: conditionKindKey('injury'),
      boon: conditionKindKey('boon'),
      curse: conditionKindKey('curse'),
    },
  },
  tokens: {
    yes: 'sandbox.yes',
    no: 'sandbox.no',
  },
};
