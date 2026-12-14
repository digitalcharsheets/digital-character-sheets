/**
 * RECOVERY (SEC-1, SEC-4): фраза хранится хэшем и сравнивается целиком,
 * пароль меняет только одноразовый токен, слова из листов — не фактор.
 */

import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  authenticateUser,
  resetCredentialsWithToken,
  setRecoveryPhrase,
  verifyRecovery,
} from '@/lib/identity';
import { newUid } from '@/lib/ids';
import {
  isRecoveryPhraseHash,
  recoveryPhraseMatches,
} from '@/lib/security/phrase';
import { issueRecoveryToken } from '@/lib/security/tokens';

import { readJson, removeDir, userPaths, useTempDataDir } from '@tests/support';
import {
  setupRecoveryAccount,
  storedRecoveryPhrase,
} from '@tests/support/recovery-helpers';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

/**
 * RECOVERY (SEC-1, SEC-4): восстановление доступа.
 *
 * Инварианты, которые здесь закреплены:
 *   • фраза хранится хэшем и сравнивается целиком (состав и порядок слов);
 *   • слова из листов персонажей — не фактор: лист видел кто угодно;
 *   • пароль и фразу меняет только одноразовый токен, а не логин;
 *   • фраза работает для аккаунта без листов и на кириллице.
 */
describe('recovery: проверка фразы и сброс по токену', () => {
  const setupAccount = (
    username = 'recoverer',
    password = 'pass-one-1234',
    phrase = 'alpha beta gamma',
  ) => setupRecoveryAccount(dataDir, username, password, phrase);

  const storedPhrase = (uid: string) => storedRecoveryPhrase(dataDir, uid);

  it('setRecoveryPhrase хранит хэш, а не открытый текст', async () => {
    const uid = await setupAccount();
    const stored = storedPhrase(uid);

    expect(typeof stored).toBe('string');
    expect(stored).not.toContain('alpha');
    expect(isRecoveryPhraseHash(stored)).toBe(true);
    expect(recoveryPhraseMatches(stored, 'Alpha Beta Gamma')).toBe(true);
    expect(
      (await authenticateUser('recoverer', 'pass-one-1234')).user
        ?.hasRecoveryPhrase,
    ).toBe(true);
  });

  it('setRecoveryPhrase возвращает false для пустой фразы и чужого uid', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await setRecoveryPhrase(newUid(), 'alpha beta')).toBe(false);
    const uid = await setupAccount('empty-phrase');
    expect(await setRecoveryPhrase(uid, '   ')).toBe(false);
    errorSpy.mockRestore();
  });

  it('verifyRecovery принимает полную фразу и не зависит от регистра', async () => {
    const uid = await setupAccount();
    const result = await verifyRecovery('Recoverer', '  ALPHA   beta Gamma ');

    expect(result.success).toBe(true);
    expect(result.user?.uid).toBe(uid);
  });

  it('verifyRecovery отклоняет одно слово и частичную фразу', async () => {
    await setupAccount();

    // Раньше совпадало «хотя бы одно слово» — это и был захват.
    for (const partial of ['alpha', 'gamma', 'alpha beta', 'beta alpha']) {
      const result = await verifyRecovery('recoverer', partial);
      expect({ partial, success: result.success }).toEqual({
        partial,
        success: false,
      });
      expect(result.reason).toBe('mismatch');
    }
  });

  it('verifyRecovery не падает на пунктуации и спецсимволах', async () => {
    await setupAccount();
    for (const input of ['.', '(', ')', '[', '$&', '*']) {
      const result = await verifyRecovery('recoverer', input);
      expect({ input, success: result.success }).toEqual({
        input,
        success: false,
      });
    }
  });

  it('verifyRecovery работает на кириллице', async () => {
    const uid = await setupAccount(
      'cyrillic',
      'pass-one-1234',
      '  Синий Кит Фонарь ',
    );
    const result = await verifyRecovery('cyrillic', 'синий кит фонарь');

    expect(result.success).toBe(true);
    expect(result.user?.uid).toBe(uid);
  });

  it('verifyRecovery не требует листов персонажей', async () => {
    // Автор персонажа — не обязательно владелец аккаунта, поэтому листы
    // фактором владения не считаются вовсе.
    await setupAccount('nosheets');
    expect((await verifyRecovery('nosheets', 'alpha beta gamma')).success).toBe(
      true,
    );
  });

  it('verifyRecovery сообщает причины отказа', async () => {
    expect((await verifyRecovery('nobody', 'alpha')).reason).toBe('no_account');
    await authenticateUser('nophrase-level', 'pass-one-1234');
    expect((await verifyRecovery('nophrase-level', 'alpha')).reason).toBe(
      'no_phrase',
    );
  });

  it('заблокированный не проходит recovery и не меняет пароль', async () => {
    const uid = await setupAccount('blocked-recovery', 'pass-one-1234');
    const file = userPaths(dataDir, uid).userFile;
    const stored = readJson(file) as Record<string, unknown>;
    stored.isBlocked = true;
    fs.writeFileSync(file, JSON.stringify(stored), 'utf8');

    const verified = await verifyRecovery(
      'blocked-recovery',
      'alpha beta gamma',
    );
    expect(verified.success).toBe(false);
    expect(verified.reason).toBe('blocked');

    const { token } = await issueRecoveryToken(uid);
    const reset = await resetCredentialsWithToken(token, 'new-pass-1234');
    expect(reset.success).toBe(false);
    expect(reset.reason).toBe('invalid_token');

    // Пароль не изменился: вход с новым паролем не проходит, со старым —
    // блокировка (пароль верный).
    expect(
      (await authenticateUser('blocked-recovery', 'new-pass-1234')).success,
    ).toBe(false);
    expect(
      (await authenticateUser('blocked-recovery', 'pass-one-1234')).reason,
    ).toBe('blocked');
  });

  it('resetCredentialsWithToken меняет пароль и фразу, старый пароль не работает', async () => {
    const uid = await setupAccount('resetme', 'old-pass-1234');
    const { token } = await issueRecoveryToken(uid);

    const reset = await resetCredentialsWithToken(
      token,
      'fresh-pass-1234',
      '  New Phrase Here Silver Ember Frost ',
    );
    expect(reset.success).toBe(true);
    expect(reset.uid).toBe(uid);

    expect((await authenticateUser('resetme', 'fresh-pass-1234')).success).toBe(
      true,
    );
    expect((await authenticateUser('resetme', 'old-pass-1234')).success).toBe(
      false,
    );
    // Новая фраза сравнивается целиком и хранится хэшем.
    expect(
      (await verifyRecovery('resetme', 'new phrase here silver ember frost'))
        .success,
    ).toBe(true);
    expect(isRecoveryPhraseHash(storedPhrase(uid))).toBe(true);
  });

  it('сброс по логину без токена невозможен', async () => {
    await setupAccount('victim', 'old-pass-1234');

    expect(
      (
        await resetCredentialsWithToken(
          '',
          'pwned-pass-1234',
          'x y z silver ember frost',
        )
      ).success,
    ).toBe(false);
    expect(
      (
        await resetCredentialsWithToken(
          'not-a-token',
          'pwned-pass-1234',
          'x y z silver ember frost',
        )
      ).reason,
    ).toBe('invalid_token');
    // Пароль не изменился.
    expect((await authenticateUser('victim', 'old-pass-1234')).success).toBe(
      true,
    );
    expect((await authenticateUser('victim', 'pwned-pass-1234')).success).toBe(
      false,
    );
  });

  it('токен одноразовый и не переживает лимит времени', async () => {
    const uid = await setupAccount('once', 'old-pass-1234');
    const { token } = await issueRecoveryToken(uid);

    expect(
      (await resetCredentialsWithToken(token, 'first-pass-1234')).success,
    ).toBe(true);
    expect(
      (await resetCredentialsWithToken(token, 'second-pass-1234')).reason,
    ).toBe('invalid_token');

    const expired = await issueRecoveryToken(uid, {
      ttlMs: 1000,
      nowMs: Date.now() - 5000,
    });
    expect(
      (await resetCredentialsWithToken(expired.token, 'third-pass-1234'))
        .success,
    ).toBe(false);
  });

  it('чужой токен не даёт сменить пароль другому аккаунту', async () => {
    await setupAccount('attacker', 'pass-one-1234');
    const victimUid = await setupAccount('victim2', 'old-pass-1234');
    const { token } = await issueRecoveryToken(victimUid);

    // Токен принадлежит жертве; логин атакующего не участвует вовсе.
    expect(
      (await resetCredentialsWithToken(token, 'hijacked-pass-1234')).success,
    ).toBe(true);
    expect(
      (await authenticateUser('victim2', 'hijacked-pass-1234')).success,
    ).toBe(true);
    // Пароль второго (атакующего) аккаунта не изменился.
    expect((await authenticateUser('attacker', 'pass-one-1234')).success).toBe(
      true,
    );
    expect(
      (await authenticateUser('attacker', 'hijacked-pass-1234')).success,
    ).toBe(false);
  });

  it('успешный сброс гасит остальные выданные токены', async () => {
    const uid = await setupAccount('multi-token', 'old-pass-1234');
    const first = await issueRecoveryToken(uid);
    const second = await issueRecoveryToken(uid);

    expect(
      (await resetCredentialsWithToken(first.token, 'new-pass-one-1234'))
        .success,
    ).toBe(true);
    expect(
      (await resetCredentialsWithToken(second.token, 'new-pass-two-1234'))
        .success,
    ).toBe(false);
  });
});
