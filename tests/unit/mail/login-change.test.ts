import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import type { EmailIndex } from '@/lib/mail/email-index';
import { applyLoginChangeToContact } from '@/lib/mail/login-change';
import type { StoredUser } from '@/lib/user-schema';

function user(overrides: Partial<StoredUser> = {}): StoredUser {
  const uid = newUid();
  return {
    schemaVersion: 7,
    uid,
    username: 'hero',
    displayName: 'Hero',
    passwordHash: 'x',
    ...overrides,
  };
}

function index(emails: Record<string, string> = {}): EmailIndex {
  return { version: 1, emails };
}

const NOW = '2026-12-01T12:00:00.000Z';

describe('applyLoginChangeToContact', () => {
  it('включённая почта: email → email уходит в pending, контакт не меняется', () => {
    const target = user({
      username: 'old@example.com',
      contactEmail: 'old@example.com',
      contactEmailVerifiedAt: NOW,
    });
    const outcome = applyLoginChangeToContact({
      user: target,
      oldLogin: 'old@example.com',
      newLogin: 'new@example.com',
      mailEnabled: true,
      emailIndex: index({ 'old@example.com': target.uid }),
      nowIso: NOW,
    });

    expect(outcome).toEqual({ kind: 'pending', email: 'new@example.com' });
    expect(target.contactEmail).toBe('old@example.com');
    expect(target.pendingContactEmail).toBe('new@example.com');
    expect(target.pendingContactEmailRequestedAt).toBe(NOW);
  });

  it('включённая почта: email → обычный сохраняет подтверждённый контакт', () => {
    const target = user({
      username: 'old@example.com',
      contactEmail: 'old@example.com',
      contactEmailVerifiedAt: NOW,
    });
    const outcome = applyLoginChangeToContact({
      user: target,
      oldLogin: 'old@example.com',
      newLogin: 'plain',
      mailEnabled: true,
      emailIndex: index(),
      nowIso: NOW,
    });

    expect(outcome).toEqual({ kind: 'preserved' });
    expect(target.contactEmail).toBe('old@example.com');
    expect(target.contactEmailVerifiedAt).toBe(NOW);
    expect(target.pendingContactEmail).toBeUndefined();
  });

  it('включённая почта: неподтверждённая копия старого email снимается', () => {
    const target = user({
      username: 'old@example.com',
      contactEmail: 'old@example.com',
      contactEmailSource: 'login-registration',
    });
    applyLoginChangeToContact({
      user: target,
      oldLogin: 'old@example.com',
      newLogin: 'plain',
      mailEnabled: true,
      emailIndex: index(),
      nowIso: NOW,
    });

    expect(target.contactEmail).toBeUndefined();
    expect(target.contactEmailSource).toBeUndefined();
  });

  it('включённая почта: обычный → email создаёт pending', () => {
    const target = user({ username: 'plain' });
    const outcome = applyLoginChangeToContact({
      user: target,
      oldLogin: 'plain',
      newLogin: 'new@example.com',
      mailEnabled: true,
      emailIndex: index(),
      nowIso: NOW,
    });

    expect(outcome).toEqual({ kind: 'pending', email: 'new@example.com' });
    expect(target.contactEmail).toBeUndefined();
  });

  it('выключенная почта: новый email сразу в контакте, verified сброшен', () => {
    const target = user({
      username: 'old@example.com',
      contactEmail: 'old@example.com',
      contactEmailVerifiedAt: NOW,
      contactEmailStatus: 'ok',
    });
    const emails = index({ 'old@example.com': target.uid });
    const outcome = applyLoginChangeToContact({
      user: target,
      oldLogin: 'old@example.com',
      newLogin: 'new@example.com',
      mailEnabled: false,
      emailIndex: emails,
      nowIso: NOW,
    });

    expect(outcome).toEqual({ kind: 'copied', email: 'new@example.com' });
    expect(target.contactEmail).toBe('new@example.com');
    expect(target.contactEmailVerifiedAt).toBeUndefined();
    expect(target.contactEmailStatus).toBeUndefined();
    expect(target.contactEmailSource).toBe('login-change');
    expect(emails.emails['old@example.com']).toBeUndefined();
  });

  it('выключенная почта: смена на обычный логин контакт сохраняет', () => {
    const target = user({
      username: 'old@example.com',
      contactEmail: 'old@example.com',
      contactEmailVerifiedAt: NOW,
    });
    const outcome = applyLoginChangeToContact({
      user: target,
      oldLogin: 'old@example.com',
      newLogin: 'plain',
      mailEnabled: false,
      emailIndex: index(),
      nowIso: NOW,
    });

    expect(outcome).toEqual({ kind: 'preserved' });
    expect(target.contactEmail).toBe('old@example.com');
  });

  it('занятый подтверждённый адрес — conflict', () => {
    const target = user({ username: 'plain' });
    const outcome = applyLoginChangeToContact({
      user: target,
      oldLogin: 'plain',
      newLogin: 'taken@example.com',
      mailEnabled: true,
      emailIndex: index({ 'taken@example.com': newUid() }),
      nowIso: NOW,
    });
    expect(outcome.kind).toBe('conflict');
    expect(target.pendingContactEmail).toBeUndefined();
  });

  it('обычный → обычный почту не трогает', () => {
    const target = user({
      username: 'plain',
      contactEmail: 'kept@example.com',
      contactEmailVerifiedAt: NOW,
    });
    const outcome = applyLoginChangeToContact({
      user: target,
      oldLogin: 'plain',
      newLogin: 'other',
      mailEnabled: true,
      emailIndex: index(),
      nowIso: NOW,
    });
    expect(outcome).toEqual({ kind: 'preserved' });
    expect(target.contactEmail).toBe('kept@example.com');
  });
});
