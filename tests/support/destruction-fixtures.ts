import fs from 'node:fs';
import path from 'node:path';

/**
 * Общие типы и чтение артефактов акта об уничтожении для тестов корзины
 * (`tests/unit/destruction-act.test.ts` и `tests/unit/scripts-trash-purge.test.ts`).
 * Формат — тот же, что пишут `src/lib/trash.ts` и `scripts/trash.mjs`:
 * `<data-dir>/destruction/acts/<id>.json` и `journal.jsonl`.
 */

export interface DestructionActRecord {
  version: number;
  id: string;
  destroyedAt: string;
  retainUntil: string;
  operator: {
    name: string;
    postalAddress: string;
    contactEmail: string;
    registryNumber: string;
  };
  processor: null;
  informationSystem: string;
  subject: { kind: string; uid: string | null; objectId: string | null };
  categories: string[];
  method: string;
  methodText: string;
  reason: string;
  reasonText: string;
  performedBy: string;
  responsible: string | null;
  signature: null;
}

export interface DestructionJournalEntry {
  event: string;
  actId: string;
  destroyedAt: string;
  retainUntil: string;
  subject: DestructionActRecord['subject'];
  categories: string[];
  informationSystem: string;
  reason: string;
  reasonText: string;
}

export interface TestOperatorConfig {
  publicName: string;
  name: string;
  postalAddress: string;
  contactEmail: string;
  registryNumber: string;
}

/** Конфиг инстанса с реквизитами оператора — в форме `DCS_CONFIG`. */
export function testOperatorConfig(input: TestOperatorConfig) {
  return {
    instance: { publicName: input.publicName },
    legal: {
      operator: {
        name: input.name,
        postalAddress: input.postalAddress,
        contactEmail: input.contactEmail,
        registryNumber: input.registryNumber,
      },
    },
  };
}

export function readDestructionActs(dataDir: string): DestructionActRecord[] {
  const dir = path.join(dataDir, 'destruction', 'acts');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map(
      (name) =>
        JSON.parse(
          fs.readFileSync(path.join(dir, name), 'utf8'),
        ) as DestructionActRecord,
    );
}

export function readDestructionJournal(
  dataDir: string,
): DestructionJournalEntry[] {
  const file = path.join(dataDir, 'destruction', 'journal.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as DestructionJournalEntry);
}
