/**
 * ─── LANDMARK: DH2 ELITE ADVANCES ─────────────────────────────────────────
 * Элитные продвижения 2e (с. 86): пререквизиты и разрешение ГМ показываем,
 * покупка пишется в журнал опыта и сразу ставит пси-рейтинг 1 («Псайкер»),
 * остальные изменения остаются памяткой. Удаление возвращает опыт и убирает
 * строку журнала, но не откатывает характеристики — это осознанно.
 */

import { DH2E_ELITES } from './dh2e-reference';
import type { Dh2eEliteAdvance, Dh2eEliteRequirement } from './dh2e-types';
import { statTotal, type DarkHeresyStatKey } from './stats';
import type { DH2Character, DH2ExperienceEntry, DH2PsyProfile } from './types';

export function eliteById(id: string): Dh2eEliteAdvance | undefined {
  return DH2E_ELITES.find((elite) => elite.id === id);
}

/**
 * Цена элитного для конкретного листа: роль «Мистик» начинает игру с
 * «Псайкером» (с. 74), поэтому он бесплатен, а не 300 ОП из каталога.
 */
export function eliteCostFor(
  character: Pick<DH2Character, 'role'>,
  elite: Dh2eEliteAdvance,
): number {
  return character.role === 'mystic' && elite.id === 'psyker' ? 0 : elite.cost;
}

/**
 * Памятки элитных сверены с книгами (DH2 core с. 104–110; дополнения — EW/EB)
 * и живут в i18n плагина, а не в `dh2.catalog.*`: каталог workspace не
 * санитизирован, и генератор вернул бы книжную прозу (J-02/L-03). Для
 * неизвестного id остаётся сгенерированный `changeKeys`.
 */
const ELITE_MEMO_KEYS: Readonly<Record<string, readonly string[]>> = {
  inquisitor: [
    'dh2.eliteMemo.inquisitor.0',
    'dh2.eliteMemo.inquisitor.1',
    'dh2.eliteMemo.inquisitor.2',
  ],
  psyker: [
    'dh2.eliteMemo.psyker.0',
    'dh2.eliteMemo.psyker.1',
    'dh2.eliteMemo.psyker.2',
  ],
  untouchable: [
    'dh2.eliteMemo.untouchable.0',
    'dh2.eliteMemo.untouchable.1',
    'dh2.eliteMemo.untouchable.2',
    'dh2.eliteMemo.untouchable.3',
    'dh2.eliteMemo.untouchable.4',
  ],
  'sister-of-battle': [
    'dh2.eliteMemo.sister-of-battle.0',
    'dh2.eliteMemo.sister-of-battle.1',
    'dh2.eliteMemo.sister-of-battle.2',
    'dh2.eliteMemo.sister-of-battle.3',
    'dh2.eliteMemo.sister-of-battle.4',
  ],
  astropath: ['dh2.eliteMemo.astropath.0', 'dh2.eliteMemo.astropath.1'],
};

/** Строки памятки элитного: рукописный список или сгенерированный fallback. */
export function eliteMemoKeys(elite: Dh2eEliteAdvance): readonly string[] {
  return ELITE_MEMO_KEYS[elite.id] ?? elite.changeKeys;
}

/** Элитные, которых у персонажа ещё нет. */
export function availableEliteAdvances(
  taken: readonly string[],
): readonly Dh2eEliteAdvance[] {
  return DH2E_ELITES.filter((elite) => !taken.includes(elite.id));
}

/**
 * Код причины, по которой персонаж не проходит требование. UI переводит
 * его в текст; покупка не блокируется — ГМ мог разрешить исключение.
 */
export type EliteRequirementCode =
  'background' | 'gender' | 'characteristic' | 'elite' | 'notElite' | 'trait';

export interface EliteRequirementIssue {
  readonly code: EliteRequirementCode;
  readonly requirement: Dh2eEliteRequirement;
}

type EliteRequirementSubject = Pick<
  DH2Character,
  'background' | 'gender' | 'stats' | 'statUpgrades' | 'eliteAdvances'
>;

/**
 * Требования, которые лист не выполняет. `trait` не проверяется: черты
 * хранятся свободным текстом, поэтому такая строка остаётся подсказкой в
 * `prereqText` (см. Dh2eEliteRequirement). Пустой массив — персонаж подходит.
 */
export function eliteRequirementIssues(
  character: EliteRequirementSubject,
  elite: Dh2eEliteAdvance,
): EliteRequirementIssue[] {
  const issues: EliteRequirementIssue[] = [];
  for (const requirement of elite.requirements ?? []) {
    if (
      requirement.kind === 'characteristic' &&
      statTotal(character, requirement.characteristic as DarkHeresyStatKey) <
        requirement.min
    ) {
      issues.push({ code: 'characteristic', requirement });
      continue;
    }
    if (
      requirement.kind === 'background' &&
      character.background !== requirement.backgroundId
    ) {
      issues.push({ code: 'background', requirement });
      continue;
    }
    if (
      requirement.kind === 'gender' &&
      character.gender !== requirement.gender
    ) {
      issues.push({ code: 'gender', requirement });
      continue;
    }
    if (
      requirement.kind === 'elite' &&
      !character.eliteAdvances.includes(requirement.eliteId)
    ) {
      issues.push({ code: 'elite', requirement });
      continue;
    }
    if (
      requirement.kind === 'notElite' &&
      character.eliteAdvances.includes(requirement.eliteId)
    ) {
      issues.push({ code: 'notElite', requirement });
    }
  }
  return issues;
}

export interface ElitePurchase {
  elite: Dh2eEliteAdvance;
  entry: DH2ExperienceEntry;
  patch: ElitePurchasePatch;
}

/**
 * Патч покупки. `psy` появляется только у «Псайкера»: рейтинг 1 — машинное
 * значение, от которого зависит блок «Психика», поэтому его применяем сразу,
 * в отличие от остальных памяток.
 */
export type ElitePurchasePatch = Pick<
  DH2Character,
  'eliteAdvances' | 'totalExpSpent' | 'experienceLog'
> & {
  psy?: DH2PsyProfile;
};

/**
 * Покупка элитного продвижения: id в `eliteAdvances`, цена в журнал.
 * Никаких правок характеристик/талантов — instant changes остаются памяткой.
 */
export function buyEliteAdvance(
  character: Pick<
    DH2Character,
    'eliteAdvances' | 'totalExpSpent' | 'experienceLog' | 'psy' | 'role'
  >,
  eliteId: string,
  label: string,
  now: string = new Date().toISOString(),
): ElitePurchase | undefined {
  const elite = eliteById(eliteId);
  if (!elite || character.eliteAdvances.includes(eliteId)) return undefined;

  const cost = eliteCostFor(character, elite);
  const entry: DH2ExperienceEntry = {
    id: `elite-advance:${now}:${eliteId}`,
    kind: 'elite-advance',
    ref: label,
    cost,
    createdAt: now,
  };
  const patch: ElitePurchasePatch = {
    eliteAdvances: [...character.eliteAdvances, eliteId],
    totalExpSpent: (character.totalExpSpent ?? 0) + cost,
    experienceLog: [...(character.experienceLog ?? []), entry],
  };
  if (eliteId === 'psyker') {
    patch.psy = { ...character.psy, rating: Math.max(1, character.psy.rating) };
  }
  return {
    elite,
    entry,
    patch,
  };
}

/** Патч удаления: профиль всегда, журнал и опыт — только если есть запись. */
export type EliteRemovalPatch = {
  eliteAdvances: string[];
  totalExpSpent?: number;
  experienceLog?: DH2ExperienceEntry[];
};

type EliteExperienceSubject = Pick<
  DH2Character,
  'eliteAdvances' | 'totalExpSpent' | 'experienceLog'
>;

const ELITE_ENTRY_PREFIX = 'elite-advance:';

/**
 * `eliteId` из строки журнала `elite-advance:<iso>:<eliteId>`. Разбираем по
 * последнему двоеточию: ISO-время само содержит `:`.
 */
export function eliteIdFromEntry(
  entry: Pick<DH2ExperienceEntry, 'id' | 'kind'>,
): string | undefined {
  if (entry.kind !== 'elite-advance') return undefined;
  if (!entry.id.startsWith(ELITE_ENTRY_PREFIX)) return undefined;
  const suffix = entry.id.slice(ELITE_ENTRY_PREFIX.length);
  const separator = suffix.lastIndexOf(':');
  if (separator === -1) return undefined;
  return suffix.slice(separator + 1) || undefined;
}

function eliteEntryFor(
  character: EliteExperienceSubject,
  eliteId: string,
): DH2ExperienceEntry | undefined {
  return (character.experienceLog ?? []).find(
    (entry) =>
      entry.kind === 'elite-advance' && eliteIdFromEntry(entry) === eliteId,
  );
}

/**
 * Удаление элитного из профиля: id уходит, связанная строка журнала — тоже,
 * её цена возвращается в свободный опыт. Legacy-лист без строки журнала
 * теряет только id: возвращать нечего, опыт не трогаем.
 */
export function removeEliteAdvance(
  character: EliteExperienceSubject,
  eliteId: string,
): EliteRemovalPatch {
  const eliteAdvances = character.eliteAdvances.filter((id) => id !== eliteId);
  const entry = eliteEntryFor(character, eliteId);
  if (!entry) return { eliteAdvances };

  return {
    eliteAdvances,
    totalExpSpent: Math.max(0, (character.totalExpSpent ?? 0) - entry.cost),
    experienceLog: (character.experienceLog ?? []).filter(
      (item) => item.id !== entry.id,
    ),
  };
}

/**
 * Удаление строки журнала элитного: симметрично снимает id из профиля и
 * возвращает цену. Остальные виды записей обрабатывает сам лист.
 * `undefined` — это не элитное или строка уже удалена.
 */
export function removeEliteJournalEntry(
  character: EliteExperienceSubject,
  entryId: string,
): EliteRemovalPatch | undefined {
  const entry = (character.experienceLog ?? []).find(
    (item) => item.id === entryId,
  );
  if (!entry || entry.kind !== 'elite-advance') return undefined;
  const eliteId = eliteIdFromEntry(entry);

  return {
    eliteAdvances: eliteId
      ? character.eliteAdvances.filter((id) => id !== eliteId)
      : character.eliteAdvances,
    totalExpSpent: Math.max(0, (character.totalExpSpent ?? 0) - entry.cost),
    experienceLog: (character.experienceLog ?? []).filter(
      (item) => item.id !== entryId,
    ),
  };
}
