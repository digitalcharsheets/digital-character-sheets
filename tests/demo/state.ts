import fs from 'node:fs';
import path from 'node:path';

import type { LocalUser } from '@/lib/local-storage';

/**
 * Состояние демо-прогона: аккаунты, созданные сущности и записанные клипы.
 *
 * Файл живёт в игнорируемом `.temp/demo/` (или в каталоге из
 * `DCS_DEMO_STATE`), поэтому пароли демо-аккаунтов не попадают в git. Это не
 * секреты пользователей: аккаунты создаются только на временном сервере.
 *
 * Тесты идут последовательно (`workers: 1`) и передают состояние через файл:
 * так его можно перечитать после падения и продолжить с нужного клипа без
 * ручной подготовки.
 */

export type DemoRole = 'gm' | 'p1' | 'p2' | 'p3' | 'tv' | 'tv-flat' | 'card';

export interface DemoAccount {
  username: string;
  password: string;
  displayName: string;
  uid: string;
  /** Снимок профиля для `localStorage`: UI без него считает пользователя гостем. */
  user: LocalUser;
}

export interface DemoMark {
  label: string;
  /** Момент по часам процесса, миллисекунды epoch. */
  at: number;
}

export interface DemoVideo {
  role: DemoRole;
  path: string;
  /** Момент создания браузерного контекста (начало записи). */
  contextStartedAt: number;
  /** Момент создания страницы. */
  pageStartedAt: number;
  /** Момент закрытия контекста (конец записи). */
  closedAt: number;
  marks: DemoMark[];
}

export interface DemoClip {
  id: string;
  title: string;
  videos: DemoVideo[];
}

export interface DemoState {
  baseURL: string;
  accounts: Record<'gm' | 'p1' | 'p2' | 'p3', DemoAccount>;
  characters: {
    p1?: string;
    p2: string;
    p3: string;
  };
  tableId?: string;
  inviteCode?: string;
  chapterId?: string;
  locationId?: string;
  sceneId?: string;
  corridorSceneId?: string;
  eastSceneId?: string;
  displayToken?: string;
  p1MemberId?: string;
  clips?: Record<string, DemoClip>;
}

export function demoArtifactsDir(): string {
  return (
    process.env.DCS_DEMO_ARTIFACTS || path.resolve(process.cwd(), '.temp/demo')
  );
}

export function demoStatePath(): string {
  return (
    process.env.DCS_DEMO_STATE || path.join(demoArtifactsDir(), 'state.json')
  );
}

export function readDemoState(): DemoState {
  return JSON.parse(fs.readFileSync(demoStatePath(), 'utf8')) as DemoState;
}

export function writeDemoState(state: DemoState): void {
  const file = demoStatePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
}

export function updateDemoState(
  mutator: (state: DemoState) => void,
): DemoState {
  const state = readDemoState();
  mutator(state);
  writeDemoState(state);
  return state;
}
