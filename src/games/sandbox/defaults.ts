import { carryWeightOf, freeExperience, totalScore } from './rules';
import { SANDBOX_SCHEMA_VERSION } from './schema-version';
import {
  SANDBOX_SYSTEM_ID,
  type SandboxCharacter,
  type SandboxItem,
  type SandboxXp,
} from './types';

/** Черновик листа: `id` присваивает сервер. */
export type SandboxDraft = Omit<SandboxCharacter, 'id'>;

/**
 * Дефолтный лист новой игры. Производные поля считаются теми же формулами,
 * что и в `derive`: черновик не должен попадать на сервер с итогом, который
 * потом изменится сам.
 */
export function createSandboxDefaults(
  input: Readonly<Record<string, unknown>> = {},
): SandboxDraft {
  const name = typeof input.name === 'string' ? input.name : '';
  const rank = typeof input.rank === 'string' ? input.rank : 'Novice';
  const origin = typeof input.origin === 'string' ? input.origin : '';
  const role = typeof input.role === 'string' ? input.role : '';
  const stats = { might: 10, wits: 10 };
  const items: SandboxItem[] = [];
  const xp: SandboxXp = { earned: 0, spent: 0 };
  const manualTotal = 0;

  return {
    name,
    systemId: SANDBOX_SYSTEM_ID,
    gameSystem: 'Sandbox — Test Game',
    schemaVersion: SANDBOX_SCHEMA_VERSION,
    rank,
    origin,
    role,
    stats,
    manualTotal,
    total: totalScore(stats.might, stats.wits, manualTotal),
    items,
    carryWeight: carryWeightOf(items),
    xp,
    xpFree: freeExperience(xp),
    purchases: [],
    conditions: [],
    notes: '',
  };
}
