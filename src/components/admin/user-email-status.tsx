'use client';

import {
  MailCheck,
  MailQuestion,
  MailWarning,
  MailX,
  type LucideIcon,
} from 'lucide-react';

import { useTranslation } from '@/context/language-context';
import {
  resolveAdminEmailStatus,
  type AdminEmailContact,
  type AdminEmailState,
} from '@/lib/admin/email-status';

const STATE_ICON: Record<AdminEmailState, LucideIcon> = {
  none: MailX,
  unverified: MailQuestion,
  verified: MailCheck,
  bounced: MailWarning,
};

/*
  Цвет — только подкрепление: состояние различается формой иконки, а адрес и
  статус всегда озвучены в aria-label/title. Bounced — мягкий danger-токен,
  потому что на тёмной карточке сильный destructive не читается.
*/
const STATE_CLASS: Record<AdminEmailState, string> = {
  none: 'text-muted-foreground',
  unverified: 'text-warning',
  verified: 'text-success',
  bounced: 'text-destructive-soft-foreground',
};

/**
 * Значок статуса почты в колонке User: нет адреса / не подтверждён /
 * подтверждён / bounced. Находится рядом с именем, поэтому у него есть
 * `aria-label` и `title` с адресом и статусом — одной иконкой состояние не
 * передаётся.
 */
export function UserEmailStatus({ user }: { user: AdminEmailContact }) {
  const { t } = useTranslation();
  const { state, email, pendingEmail } = resolveAdminEmailStatus(user);

  let label: string;
  if (state === 'none') {
    label = t('admin.emailStatusNone');
  } else if (pendingEmail) {
    label =
      email && email !== pendingEmail
        ? t('admin.emailStatusPendingWithCurrent', {
            pending: pendingEmail,
            current: email,
          })
        : t('admin.emailStatusPending', { email: pendingEmail });
  } else {
    label = t('admin.emailStatusWithAddress', {
      status: t(
        state === 'verified'
          ? 'admin.emailStatusVerified'
          : state === 'bounced'
            ? 'admin.emailStatusBounced'
            : 'admin.emailStatusUnverified',
      ),
      email: email ?? '',
    });
  }

  const Icon = STATE_ICON[state];

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-testid="admin-user-email-status"
      data-email-state={state}
      className={`inline-flex shrink-0 items-center ${STATE_CLASS[state]}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  );
}
