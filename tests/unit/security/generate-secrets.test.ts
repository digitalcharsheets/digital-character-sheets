import { describe, expect, it } from 'vitest';

import {
  generateAdminPassword,
  generateAdminRecoveryPhrase,
} from '@/lib/security/generate-secrets';
import { passwordPolicyError } from '@/lib/security/password-policy';
import {
  normalizePhraseWords,
  phrasePolicyError,
} from '@/lib/security/phrase-policy';

describe('генераторы админских учётных данных', () => {
  it('пароль проходит политику и не содержит похожих символов', () => {
    const password = generateAdminPassword();
    expect(password).toHaveLength(20);
    expect(passwordPolicyError(password)).toBeNull();
    expect(password).not.toMatch(/[IO01l]/);
    expect(generateAdminPassword()).not.toBe(password);
  });

  it('фраза состоит из 8 слов встроенного списка и проходит политику', () => {
    const phrase = generateAdminRecoveryPhrase();
    const words = normalizePhraseWords(phrase);
    expect(words).toHaveLength(8);
    expect(phrasePolicyError(phrase)).toBeNull();
    for (const word of words) {
      expect(word).toMatch(/^[a-z]+$/);
    }
    expect(generateAdminRecoveryPhrase()).not.toBe(phrase);
  });

  it('защищает от недопустимой длины', () => {
    expect(() => generateAdminPassword(4)).toThrow();
    expect(() => generateAdminPassword(200)).toThrow();
    expect(() => generateAdminRecoveryPhrase(2)).toThrow();
    expect(() => generateAdminRecoveryPhrase(30)).toThrow();
  });
});
