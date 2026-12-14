import type { DnD5eCharacter } from '../../types';

/**
 * Фикстура визуальных тестов D&D 5e.
 *
 * Данные специально «богатые»: так на скриншотах видно не пустые карточки,
 * а реальные значения, таблицы, бейджи и длинный контент. Все даты —
 * фиксированные, чтобы PNG не зависели от дня запуска.
 *
 * Файл — часть плагина: global-setup находит его по пути
 * `src/games/<id>/tests/fixtures/visual.ts`, поэтому удаление папки игры
 * убирает и её фикстуру, не ломая визуальный хост.
 */

export const dndCharacter: Omit<DnD5eCharacter, 'id' | 'userId'> = {
  systemId: 'dnd5e',
  schemaVersion: 4,
  name: 'Seraphina Vael',
  characterClass: 'Wizard',
  race: 'High Elf',
  background: 'Sage',
  alignment: 'Neutral Good',
  level: 7,
  experiencePoints: 23000,
  initiative: 3,
  treasure: 'Scepter of the Nameless Star (not sold)',
  symbol: 'Sigil of the Emerald Spire',
  allies: [
    {
      id: 'ally-visual-1',
      name: 'The Lantern Guild',
      notes: 'occasional informants',
    },
  ],
  age: '146',
  eyes: 'Silver',
  skin: 'Pale',
  height: '5\'7"',
  weight: '128 lb',
  hair: 'Black',
  backstory:
    'Archivist of the Emerald Spire. Seraphina left the tower after a forbidden ' +
    'text predicted the return of a nameless star. She keeps copious notes and ' +
    'trusts very few people with them.',
  notes:
    'Owes a favour to the Lantern Guild.\n\nQuest hook: the ninth page of the ' +
    'Codex Empyrean is missing.',
  questLog: [
    {
      id: 'quest-visual-1',
      title: 'The Missing Ninth Page',
      status: 'active',
      priority: 'main',
      description:
        'Find the ninth page of the Codex Empyrean before the observatory ' +
        'conclave convenes.',
      createdAt: '2025-01-05T10:00:00.000Z',
      updatedAt: '2025-02-11T16:30:00.000Z',
      notes: 'The ink reacts to moonlight.',
      rewards: '100 gp and access to the restricted archive',
      npcs: 'Archivist Morn, Guildmaster Ilyana',
      locations: 'Emerald Spire, Old Observatory',
      objectives: [
        { id: 'obj-1', text: 'Interview Archivist Morn', completed: true },
        { id: 'obj-2', text: 'Search the west wing', completed: false },
        { id: 'obj-3', text: 'Decipher the margin notes', completed: false },
      ],
    },
  ],
  inspiration: '1',
  proficiencyBonus: 3,
  // Домашнее правило визуальных фикстур: дары видны и на 7-м уровне,
  // поэтому уникальную секцию D&D можно снимать без отдельного листа 20-го.
  allowDivineBoonsBeforeLevel20: true,
  divineBoons: [
    'Boon of the Unbound Page: Once per long rest, read a sealed text as if it were open.',
    'Boon of Quiet Stars: Advantage on saving throws against being charmed.',
  ],
  customHouseRules: [
    {
      name: 'Feat at level 1',
      description: 'Every character starts with one free feat at level 1.',
    },
    {
      name: 'Spell scroll crafting',
      description: 'Crafting a scroll takes half the usual time and gold.',
    },
  ],
  stats: {
    strength: 8,
    dexterity: 14,
    constitution: 12,
    intelligence: 18,
    wisdom: 13,
    charisma: 10,
  },
  statNotes: {
    intelligence: 'Headband of Intellect (not attuned)',
    wisdom: 'Observant feat bonus',
  },
  savingThrows: [
    { name: 'Strength', proficient: false, value: -1 },
    { name: 'Dexterity', proficient: false, value: 2 },
    { name: 'Constitution', proficient: true, value: 4 },
    { name: 'Intelligence', proficient: true, value: 7 },
    { name: 'Wisdom', proficient: false, value: 1 },
    { name: 'Charisma', proficient: false, value: 0 },
  ],
  skills: [
    {
      name: 'acrobatics',
      label: 'Acrobatics (Dex)',
      proficient: false,
      expertise: false,
      value: 2,
    },
    {
      name: 'animalHandling',
      label: 'Animal Handling (Wis)',
      proficient: false,
      expertise: false,
      value: 1,
    },
    {
      name: 'arcana',
      label: 'Arcana (Int)',
      proficient: true,
      expertise: true,
      value: 10,
      manualModifier: 2,
    },
    {
      name: 'athletics',
      label: 'Athletics (Str)',
      proficient: false,
      expertise: false,
      value: -1,
    },
    {
      name: 'deception',
      label: 'Deception (Cha)',
      proficient: false,
      expertise: false,
      value: 0,
    },
    {
      name: 'history',
      label: 'History (Int)',
      proficient: true,
      expertise: false,
      value: 7,
      manualModifier: 1,
    },
    {
      name: 'insight',
      label: 'Insight (Wis)',
      proficient: false,
      expertise: false,
      value: 1,
    },
    {
      name: 'intimidation',
      label: 'Intimidation (Cha)',
      proficient: false,
      expertise: false,
      value: 0,
    },
    {
      name: 'investigation',
      label: 'Investigation (Int)',
      proficient: true,
      expertise: false,
      value: 7,
    },
    {
      name: 'medicine',
      label: 'Medicine (Wis)',
      proficient: false,
      expertise: false,
      value: 1,
    },
    {
      name: 'nature',
      label: 'Nature (Int)',
      proficient: false,
      expertise: false,
      value: 4,
    },
    {
      name: 'perception',
      label: 'Perception (Wis)',
      proficient: true,
      expertise: false,
      value: 4,
    },
    {
      name: 'performance',
      label: 'Performance (Cha)',
      proficient: false,
      expertise: false,
      value: 0,
    },
    {
      name: 'persuasion',
      label: 'Persuasion (Cha)',
      proficient: false,
      expertise: false,
      value: 0,
    },
    {
      name: 'religion',
      label: 'Religion (Int)',
      proficient: false,
      expertise: false,
      value: 4,
    },
    {
      name: 'sleightOfHand',
      label: 'Sleight of Hand (Dex)',
      proficient: false,
      expertise: false,
      value: 2,
    },
    {
      name: 'stealth',
      label: 'Stealth (Dex)',
      proficient: false,
      expertise: false,
      value: 2,
    },
    {
      name: 'survival',
      label: 'Survival (Wis)',
      proficient: false,
      expertise: false,
      value: 1,
    },
  ],
  armorClass: 15,
  speed: 30,
  hitPoints: { current: 38, max: 45 },
  hpTracking: '45 → 38 after the ambush',
  hitPointsNotes: 'Concentration: Haste',
  temporaryHitPoints: 5,
  hitDice: '7d6',
  hitDiceUsed: { '1': 0 },
  deathSaves: { successes: 0, failures: 0 },
  exhaustion: 0,
  otherProficienciesAndLanguages: [
    'Common',
    'Elvish',
    'Draconic',
    'Cartographer’s tools',
    'Herbalism kit',
  ],
  attacks: [
    {
      id: 'atk-visual-1',
      name: 'Fire Bolt',
      ability: 'intelligence',
      useProficiencyBonus: true,
      damageDice: '2d10',
      damageModifier: '0',
      attackBonus: 1,
      damageType: 'fire',
      notes: '120 ft, ignores cover from magical light',
    },
    {
      id: 'atk-visual-2',
      name: 'Dagger',
      ability: 'dexterity',
      useProficiencyBonus: true,
      damageDice: '1d4',
      damageModifier: '+2',
      damageType: 'piercing',
      notes: 'Finesse, light, thrown (20/60)',
    },
  ],
  combatResources: [
    {
      id: 'res-visual-1',
      description: 'Arcane Recovery',
      current: 1,
      max: 1,
      notes: 'Recover 4 spell levels on a short rest',
    },
    {
      id: 'res-visual-2',
      description: 'Portent',
      current: 2,
      max: 2,
      notes: 'Rolled 14 and 3 at dawn',
    },
  ],
  spellcastingAbility: 'intelligence',
  spellAttackBonus: '+7',
  spellSaveDifficulty: 15,
  spellcastingEntries: [
    {
      id: 'spellcast-visual-1',
      class: 'Wizard',
      ability: 'intelligence',
      attackBonus: '+7',
      saveDC: 15,
      notes: 'Spellbook in the satchel',
    },
  ],
  personalityTraits: [
    'I quote obscure texts at every opportunity.',
    'I am always taking notes, even in the middle of a fight.',
  ],
  ideals: ['Knowledge. The truth must be preserved, whatever the cost.'],
  bonds: ['The Emerald Spire is my home, and I will defend its archive.'],
  flaws: ['I am convinced I can reason with anything that can talk.'],
  featuresAndTraits: [
    'Arcane Recovery',
    'Portent',
    'Expert Divination',
    'Fey Ancestry',
    'Observant',
  ],
  equipment: [
    { id: 'eq-visual-1', name: 'Spellbook', status: 'default' },
    { id: 'eq-visual-2', name: 'Component pouch', status: 'default' },
    { id: 'eq-visual-3', name: 'Scholar’s pack', status: 'default' },
    { id: 'eq-visual-4', name: 'Disguise kit', status: 'lost' },
  ],
  attunementItems: [
    {
      id: 'att-visual-1',
      description: 'Cloak of Protection',
      attuned: true,
      notes: '+1 AC and saving throws',
    },
    {
      id: 'att-visual-2',
      description: 'Ring of Mind Shielding',
      attuned: false,
      notes: 'Found in the observatory vault',
    },
  ],
  currency: { cp: 12, sp: 8, ep: 0, gp: 245, pp: 3 },
  inventory: [
    {
      id: 'inv-visual-1',
      name: 'Potion of Healing',
      status: 'default',
      notes: '2d4+2',
    },
    {
      id: 'inv-visual-2',
      name: 'Scroll of Detect Magic',
      status: 'default',
      notes: '',
    },
    { id: 'inv-visual-3', name: 'Ink and quill', status: 'default', notes: '' },
    {
      id: 'inv-visual-4',
      name: 'Silver key',
      status: 'lost',
      notes: 'Lost in the undercroft',
    },
  ],
  spells: [
    {
      id: 'spell-visual-1',
      name: 'Fireball',
      level: 3,
      prepared: true,
      notes: '8d6 fire, 20 ft radius',
    },
    { id: 'spell-visual-2', name: 'Counterspell', level: 3, notes: 'Reaction' },
    {
      id: 'spell-visual-3',
      name: 'Shield',
      level: 1,
      prepared: true,
      notes: '+5 AC until next turn',
    },
    { id: 'spell-visual-4', name: 'Mage Armor', level: 1, notes: '8 hours' },
    { id: 'spell-visual-5', name: 'Detect Magic', level: 1, notes: 'Ritual' },
    {
      id: 'spell-visual-6',
      name: 'Misty Step',
      level: 2,
      notes: 'Bonus action',
    },
  ],
  spellSlots: {
    1: { max: 4, current: 3 },
    2: { max: 3, current: 2 },
    3: { max: 3, current: 1 },
    4: { max: 1, current: 1 },
  },
  companions: [
    {
      id: 'comp-visual-1',
      name: 'Ember',
      type: 'Owl familiar',
      size: 'Tiny',
      armorClass: 11,
      initiative: 2,
      speed: '5 ft, fly 60 ft',
      proficiencyBonus: '+3',
      stats: {
        strength: 3,
        dexterity: 13,
        constitution: 8,
        intelligence: 2,
        wisdom: 12,
        charisma: 7,
      },
      skills: [
        {
          name: 'perception',
          label: 'Perception (Wis)',
          proficient: true,
          expertise: false,
          value: 5,
        },
        {
          name: 'stealth',
          label: 'Stealth (Dex)',
          proficient: true,
          expertise: true,
          value: 5,
        },
      ],
      hitPoints: { current: 1, max: 1 },
      actions: [
        {
          id: 'comp-action-1',
          name: 'Talons',
          notes: 'Melee: +3 to hit, 1 slashing damage.',
        },
      ],
      features: [
        {
          id: 'comp-feature-1',
          name: 'Keen Sight',
          notes: 'Advantage on Perception checks that rely on sight.',
        },
        {
          id: 'comp-feature-2',
          name: 'Flyby',
          notes: 'Does not provoke opportunity attacks while flying.',
        },
      ],
      otherProficienciesAndLanguages: ['Understands Common and Elvish'],
      featuresAndTraits: ['Keen Sight', 'Flyby'],
      personalityTraits: ['Hoots softly when a secret is nearby.'],
      showStats: true,
      showCombat: true,
      showAttacks: true,
      showInventory: false,
      showSpells: false,
      showNarrative: false,
      showInfo: false,
      showProgression: false,
      showDivineBoons: false,
      showHitDice: true,
    },
  ],
};

/**
 * Контракт discovery: default-экспорт — шаблон персонажа, который
 * global-setup сеет в каждый визуальный аккаунт.
 */
export default dndCharacter;
