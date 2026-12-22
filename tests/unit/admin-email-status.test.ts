// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UserEmailStatus } from '@/components/admin/user-email-status';
import { LanguageProvider } from '@/context/language-context';
import {
  resolveAdminEmailStatus,
  type AdminEmailContact,
} from '@/lib/admin/email-status';
import { enTranslations } from '@/lib/i18n/translations.en';
import { ruTranslations } from '@/lib/i18n/translations.ru';

import { withChildren } from '@tests/support/sdk-dom';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
}));

const VERIFIED_AT = '2025-04-02T10:00:00.000Z';

function contact(patch: Partial<AdminEmailContact> = {}): AdminEmailContact {
  return {
    contactEmail: null,
    contactEmailVerifiedAt: null,
    contactEmailStatus: null,
    pendingContactEmail: null,
    ...patch,
  };
}

/**
 * ─── LANDMARK: ADMIN EMAIL STATUS ──────────────────────────────────────────
 * Значок почты в колонке User: четыре состояния (нет / не подтверждён /
 * подтверждён / bounced) и доступное описание с адресом. Ожидающий новый
 * адрес остаётся состоянием «не подтверждён», bounced важнее ожидания.
 */
describe('состояние почты для значка в списке пользователей', () => {
  it('нет адреса — none', () => {
    expect(resolveAdminEmailStatus(contact())).toEqual({
      state: 'none',
      email: null,
      pendingEmail: null,
    });
  });

  it('адрес есть, подтверждения нет — unverified', () => {
    expect(
      resolveAdminEmailStatus(contact({ contactEmail: 'user@example.test' })),
    ).toEqual({
      state: 'unverified',
      email: 'user@example.test',
      pendingEmail: null,
    });
  });

  it('адрес подтверждён — verified', () => {
    expect(
      resolveAdminEmailStatus(
        contact({
          contactEmail: 'user@example.test',
          contactEmailVerifiedAt: VERIFIED_AT,
          contactEmailStatus: 'ok',
        }),
      ),
    ).toEqual({
      state: 'verified',
      email: 'user@example.test',
      pendingEmail: null,
    });
  });

  it('bounced — отдельное состояние даже при подтверждённом адресе', () => {
    expect(
      resolveAdminEmailStatus(
        contact({
          contactEmail: 'bounced@example.test',
          contactEmailVerifiedAt: VERIFIED_AT,
          contactEmailStatus: 'bounced',
        }),
      ),
    ).toEqual({
      state: 'bounced',
      email: 'bounced@example.test',
      pendingEmail: null,
    });
  });

  it('новый адрес ждёт подтверждения — unverified и pendingEmail', () => {
    expect(
      resolveAdminEmailStatus(
        contact({
          contactEmail: 'old@example.test',
          contactEmailVerifiedAt: VERIFIED_AT,
          contactEmailStatus: 'ok',
          pendingContactEmail: 'new@example.test',
        }),
      ),
    ).toEqual({
      state: 'unverified',
      email: 'old@example.test',
      pendingEmail: 'new@example.test',
    });
  });

  it('ожидающий адрес без основного — тоже unverified', () => {
    expect(
      resolveAdminEmailStatus(
        contact({ pendingContactEmail: 'new@example.test' }),
      ),
    ).toEqual({
      state: 'unverified',
      email: null,
      pendingEmail: 'new@example.test',
    });
  });

  it('bounced важнее ожидающего адреса', () => {
    expect(
      resolveAdminEmailStatus(
        contact({
          contactEmail: 'bounced@example.test',
          contactEmailVerifiedAt: VERIFIED_AT,
          contactEmailStatus: 'bounced',
          pendingContactEmail: 'new@example.test',
        }),
      ),
    ).toEqual({
      state: 'bounced',
      email: 'bounced@example.test',
      pendingEmail: 'new@example.test',
    });
  });

  it('подтверждение без адреса и пустые строки не выдумывают состояние', () => {
    expect(
      resolveAdminEmailStatus(contact({ contactEmailVerifiedAt: VERIFIED_AT })),
    ).toEqual({ state: 'none', email: null, pendingEmail: null });
    expect(
      resolveAdminEmailStatus(
        contact({ contactEmail: '  ', pendingContactEmail: '' }),
      ),
    ).toEqual({ state: 'none', email: null, pendingEmail: null });
  });
});

describe('значок статуса почты', () => {
  afterEach(cleanup);

  function renderStatus(user: AdminEmailContact, language: 'en' | 'ru' = 'en') {
    return render(
      createElement(
        LanguageProvider,
        withChildren(
          {
            initialLanguage: language,
            initialMessages:
              language === 'ru' ? ruTranslations : enTranslations,
          },
          createElement(UserEmailStatus, { user }),
        ),
      ),
    );
  }

  function icon() {
    return screen.getByTestId('admin-user-email-status');
  }

  it('verified: галочка, success-токен и подпись с адресом', () => {
    renderStatus(
      contact({
        contactEmail: 'alice@example.test',
        contactEmailVerifiedAt: VERIFIED_AT,
        contactEmailStatus: 'ok',
      }),
    );
    expect(icon()).toHaveAttribute('data-email-state', 'verified');
    expect(icon()).toHaveAccessibleName('Email verified: alice@example.test');
    expect(icon()).toHaveAttribute(
      'title',
      'Email verified: alice@example.test',
    );
    expect(icon()).toHaveClass('text-success');
    expect(icon().querySelector('svg')).toHaveClass('lucide-mail-check');
  });

  it('unverified: вопросительный знак, warning-токен и статус', () => {
    renderStatus(contact({ contactEmail: 'user@example.test' }));
    expect(icon()).toHaveAttribute('data-email-state', 'unverified');
    expect(icon()).toHaveAccessibleName(
      'Email not verified: user@example.test',
    );
    expect(icon()).toHaveClass('text-warning');
    expect(icon().querySelector('svg')).toHaveClass('lucide-mail-question');
  });

  it('bounced: предупреждение, мягкий danger-токен и статус', () => {
    renderStatus(
      contact({
        contactEmail: 'bob@example.test',
        contactEmailVerifiedAt: VERIFIED_AT,
        contactEmailStatus: 'bounced',
      }),
    );
    expect(icon()).toHaveAttribute('data-email-state', 'bounced');
    expect(icon()).toHaveAccessibleName(
      'Email delivery failed: bob@example.test',
    );
    expect(icon()).toHaveClass('text-destructive-soft-foreground');
    expect(icon().querySelector('svg')).toHaveClass('lucide-mail-warning');
  });

  it('none: перечёркнутый конверт и явная подпись «нет адреса»', () => {
    renderStatus(contact());
    expect(icon()).toHaveAttribute('data-email-state', 'none');
    expect(icon()).toHaveAccessibleName('No email address');
    expect(icon()).toHaveClass('text-muted-foreground');
    expect(icon().querySelector('svg')).toHaveClass('lucide-mail-x');
  });

  it('ожидающий адрес: подпись про подтверждение нового адреса', () => {
    renderStatus(
      contact({
        contactEmail: 'old@example.test',
        contactEmailVerifiedAt: VERIFIED_AT,
        contactEmailStatus: 'ok',
        pendingContactEmail: 'new@example.test',
      }),
    );
    expect(icon()).toHaveAttribute('data-email-state', 'unverified');
    expect(icon()).toHaveAccessibleName(
      'New email awaiting confirmation: new@example.test (current: old@example.test)',
    );

    cleanup();
    renderStatus(contact({ pendingContactEmail: 'new@example.test' }));
    expect(icon()).toHaveAccessibleName(
      'New email awaiting confirmation: new@example.test',
    );
  });

  it('русские подписи: те же четыре состояния и адрес', () => {
    const cases: [AdminEmailContact, string, string][] = [
      [
        contact({
          contactEmail: 'alice@example.test',
          contactEmailVerifiedAt: VERIFIED_AT,
          contactEmailStatus: 'ok',
        }),
        'verified',
        'Почта подтверждена — alice@example.test',
      ],
      [
        contact({ contactEmail: 'user@example.test' }),
        'unverified',
        'Почта не подтверждена — user@example.test',
      ],
      [
        contact({
          contactEmail: 'bob@example.test',
          contactEmailVerifiedAt: VERIFIED_AT,
          contactEmailStatus: 'bounced',
        }),
        'bounced',
        'Письма не доставляются — bob@example.test',
      ],
      [contact(), 'none', 'Почты нет'],
    ];

    for (const [user, state, label] of cases) {
      renderStatus(user, 'ru');
      expect(icon()).toHaveAttribute('data-email-state', state);
      expect(icon()).toHaveAccessibleName(label);
      cleanup();
    }

    renderStatus(contact({ pendingContactEmail: 'new@example.test' }), 'ru');
    expect(icon()).toHaveAccessibleName(
      'Новая почта ждёт подтверждения: new@example.test',
    );
  });
});
