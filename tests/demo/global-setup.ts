import {
  request,
  type APIRequestContext,
  type FullConfig,
} from '@playwright/test';

import { PRIVACY_VERSION } from '@/lib/legal/privacy';
import { TERMS_VERSION } from '@/lib/legal/terms';
import type { LocalUser } from '@/lib/local-storage';

import { dh2Character } from '../../src/games/dh2/tests/fixtures/visual';
import { demoStatePath, writeDemoState, type DemoAccount } from './state';

/**
 * Посев демо-прогона: GM и три игрока, P1 без листа, P2/P3 с готовыми
 * DH2-листами. Всё остальное (стол, сцена, лист P1) сценарий создаёт через
 * интерфейс — это и есть демонстрируемая часть.
 *
 * Идемпотентность: если аккаунт уже есть (повторный запуск на том же
 * сервере), он переиспользуется; активные листы демо-аккаунтов удаляются.
 * Пароли и recovery-фразы не печатаются и не попадают в медиа.
 */

const PASSWORD = 'demo-pass-9f2c7a4e';
const RECOVERY_PHRASE = 'amber cobalt lantern silver ember frost';

const ACCOUNTS: ReadonlyArray<{
  key: 'gm' | 'p1' | 'p2' | 'p3';
  username: string;
  displayName: string;
}> = [
  { key: 'gm', username: 'demo-gm', displayName: 'Mara Ash' },
  { key: 'p1', username: 'demo-p1', displayName: 'Mira Voss' },
  { key: 'p2', username: 'demo-p2', displayName: 'Rhea Sol' },
  { key: 'p3', username: 'demo-p3', displayName: 'Tomas Vey' },
];

function baseUrl(config: FullConfig): string {
  const fromEnv = process.env.DCS_DEMO_BASE_URL?.trim();
  const fromConfig = config.projects[0]?.use.baseURL;
  const resolved =
    fromEnv ||
    (typeof fromConfig === 'string' && fromConfig
      ? fromConfig
      : 'http://127.0.0.1:3000');
  return resolved.replace(/\/+$/, '');
}

async function waitForServer(url: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/login`, {
        signal: AbortSignal.timeout(5_000),
        redirect: 'manual',
      });
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Сервер ${url} не отвечает: ${lastError}`);
}

async function registerOrFindAccount(
  api: APIRequestContext,
  username: string,
  displayName: string,
): Promise<DemoAccount> {
  const registration = await api.post('/api/auth/register', {
    data: {
      username,
      password: PASSWORD,
      displayName,
      recoveryPhrase: RECOVERY_PHRASE,
      consent: true,
      privacyVersion: PRIVACY_VERSION,
      termsVersion: TERMS_VERSION,
    },
  });
  if (![200, 201, 409].includes(registration.status())) {
    throw new Error(
      `Не удалось зарегистрировать ${username}: HTTP ${registration.status()}`,
    );
  }

  const login = await api.post('/api/auth', {
    data: { username, password: PASSWORD },
  });
  if (!login.ok()) {
    throw new Error(`Не удалось войти ${username}: HTTP ${login.status()}`);
  }
  const body = (await login.json()) as { user?: LocalUser };
  const uid = body.user?.uid;
  if (!uid || !body.user) {
    throw new Error(`Вход ${username} не вернул профиль`);
  }

  if (body.user.hasRecoveryPhrase === false) {
    const phrase = await api.post('/api/auth/phrase', {
      data: { phrase: RECOVERY_PHRASE, currentPassword: PASSWORD },
    });
    if (!phrase.ok()) {
      throw new Error(
        `Не удалось сохранить recovery-фразу ${username}: HTTP ${phrase.status()}`,
      );
    }
  }

  return {
    username,
    password: PASSWORD,
    displayName,
    uid,
    user: { ...body.user, hasRecoveryPhrase: true },
  };
}

async function clearActiveCharacters(api: APIRequestContext): Promise<void> {
  const list = await api.get('/api/characters');
  if (!list.ok()) {
    throw new Error(`Не удалось прочитать листы: HTTP ${list.status()}`);
  }
  const characters = (await list.json()) as Array<{ id: string }>;
  for (const character of characters) {
    const removed = await api.delete(
      `/api/characters/${encodeURIComponent(character.id)}`,
    );
    if (!removed.ok()) {
      throw new Error(
        `Не удалось очистить лист ${character.id}: HTTP ${removed.status()}`,
      );
    }
  }
}

async function createDh2Sheet(
  api: APIRequestContext,
  name: string,
): Promise<string> {
  const created = await api.post('/api/characters', {
    data: { ...dh2Character, name },
  });
  if (created.status() !== 201) {
    throw new Error(
      `Не удалось создать DH2-лист ${name}: HTTP ${created.status()}`,
    );
  }
  const body = (await created.json()) as { id?: string };
  if (!body.id) {
    throw new Error(`Ответ создания листа ${name} не вернул id`);
  }
  return body.id;
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  const url = baseUrl(config);
  await waitForServer(url);

  const accounts = {} as Record<'gm' | 'p1' | 'p2' | 'p3', DemoAccount>;
  const characters: { p1?: string; p2: string; p3: string } = {
    p2: '',
    p3: '',
  };

  for (const account of ACCOUNTS) {
    const api = await request.newContext({ baseURL: url });
    try {
      accounts[account.key] = await registerOrFindAccount(
        api,
        account.username,
        account.displayName,
      );
      await clearActiveCharacters(api);
    } finally {
      await api.dispose();
    }
  }

  // P1 создаёт свой лист в кадре; у P2/P3 листы уже есть, чтобы в составе
  // была настоящая партия, а сценарий мог сосредоточиться на P1.
  for (const key of ['p2', 'p3'] as const) {
    const api = await request.newContext({ baseURL: url });
    try {
      await api.post('/api/auth', {
        data: { username: accounts[key].username, password: PASSWORD },
      });
      const characterId = await createDh2Sheet(api, accounts[key].displayName);
      characters[key] = characterId;
    } finally {
      await api.dispose();
    }
  }

  writeDemoState({
    baseURL: url,
    accounts,
    characters,
    clips: {},
  });
  console.log(
    `[demo] посев готов: ${Object.values(accounts)
      .map((account) => account.username)
      .join(', ')}; state: ${demoStatePath()}`,
  );
}
