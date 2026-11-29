import type { SandboxCharacter } from '../../types';

/**
 * Фикстура визуальных тестов песочницы. Богатая, но детерминированная:
 * фиксированные даты покупок, заполненные коллекции, состояния и вкладки
 * заметок, чтобы снимки показывали паттерны, а не пустые карточки.
 *
 * Файл — часть плагина: global-setup находит его по пути
 * `src/games/<id>/tests/fixtures/visual.ts`, поэтому удаление папки убирает и
 * фикстуру.
 */
const sandboxCharacter: Omit<SandboxCharacter, 'id'> = {
  systemId: 'sandbox',
  gameSystem: 'Sandbox — Test Game',
  schemaVersion: 4,
  name: 'Mira Vale',
  rank: 'Veteran',
  origin: 'Frontier world',
  role: 'Scout',
  stats: { might: 42, wits: 37 },
  manualTotal: 1,
  total: 80,
  items: [
    {
      id: 'item-rope',
      name: 'Rope (10 m)',
      qty: 1,
      weight: 2,
      status: 'carried',
      notes: '',
    },
    {
      id: 'item-rations',
      name: 'Rations',
      qty: 3,
      weight: 0.5,
      status: 'carried',
      notes: '',
    },
    {
      id: 'item-toolkit',
      name: 'Climbing kit',
      qty: 1,
      weight: 3,
      status: 'carried',
      notes: '',
    },
    {
      id: 'item-lantern',
      name: 'Lantern',
      qty: 1,
      weight: 1,
      status: 'lost',
      notes: 'Left in the tunnel.',
    },
  ],
  carryWeight: 6.5,
  xp: { earned: 600, spent: 150 },
  xpFree: 450,
  purchases: [
    {
      id: 'purchase-field-craft',
      label: 'Advance: Field craft',
      kind: 'advance',
      cost: 100,
      createdAt: '2026-01-10T12:00:00.000Z',
    },
    {
      id: 'purchase-climbing-kit',
      label: 'Gear: Climbing kit',
      kind: 'gear',
      cost: 50,
      createdAt: '2026-01-11T12:00:00.000Z',
    },
  ],
  conditions: [
    {
      id: 'condition-sprained-ankle',
      kind: 'injury',
      name: 'Sprained ankle',
      severity: 'minor',
      effect: 'Slow while marching.',
      notes: '',
      source: 'manual',
    },
    {
      id: 'condition-lucky-star',
      kind: 'boon',
      name: 'Lucky star',
      severity: 'minor',
      effect: 'Once per session, reroll a failed test.',
      notes: '',
      source: 'session',
    },
  ],
  notes:
    'Mira keeps a careful map of the frontier.\n\n- Water at the old mill\n- ' +
    'Do not trust the ferryman',
  noteTabs: [
    {
      id: 'note-2',
      title: 'Campaign log',
      body: 'Session 3: the tunnel collapsed behind us.',
    },
  ],
  companion: {
    id: 'servo-skull',
    name: 'Servo-skull',
    kind: 'familiar',
    notes: 'Floats, beeps, carries the lamp.',
  },
};

export default sandboxCharacter;
