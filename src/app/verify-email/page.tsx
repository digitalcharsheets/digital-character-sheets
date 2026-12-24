'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { CheckCircle2, MailQuestion, XCircle } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';

type VerifyState = 'idle' | 'working' | 'success' | 'error';

/**
 * ─── LANDMARK: VERIFY EMAIL PAGE ────────────────────────────────────────────
 * Ссылка ведёт сюда с токеном во fragment (`#token=...`): GET страницы ничего
 * не меняет и не расходует токен, подтверждение — только POST по кнопке.
 * Токен не уходит в Referer и не попадает в серверные access-логи.
 */
const REASON_KEYS = {
  invalid: 'auth.verifyEmail.invalid',
  expired: 'auth.verifyEmail.expired',
  used: 'auth.verifyEmail.used',
  changed: 'auth.verifyEmail.changed',
  unavailable: 'auth.verifyEmail.unavailable',
} as const;

export default function VerifyEmailPage() {
  const { t } = useTranslation();
  const [token, setToken] = useState('');
  const [state, setState] = useState<VerifyState>('idle');
  const [reason, setReason] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const value = params.get('token') ?? '';
    setToken(value);
    if (!value) {
      setState('error');
      setReason('invalid');
    }
  }, []);

  const confirm = async () => {
    setState('working');
    setReason('');
    try {
      const response = await fetch('/api/auth/email/verify/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        reason?: string;
      };
      if (response.ok && data.success) {
        setState('success');
        return;
      }
      setReason(
        response.status === 503
          ? 'unavailable'
          : data.reason === 'token_expired'
            ? 'expired'
            : data.reason === 'email_changed'
              ? 'changed'
              : data.reason === 'email_unavailable'
                ? 'changed'
                : 'invalid',
      );
      setState('error');
    } catch {
      setReason('invalid');
      setState('error');
    }
  };

  return (
    <AppFrame variant="compact" width="auth" header={{ authAction: 'none' }}>
      <div className="flex flex-1 items-center justify-center">
        <div className="w-full max-w-md py-6">
          <div className="mb-4 flex justify-center">
            <div className="border-primary/20 bg-primary/10 inline-flex h-12 w-12 items-center justify-center rounded-full border">
              {state === 'success' ? (
                <CheckCircle2 className="text-primary-soft-foreground h-6 w-6" />
              ) : state === 'error' ? (
                <XCircle className="text-destructive-soft-foreground h-6 w-6" />
              ) : (
                <MailQuestion className="text-primary-soft-foreground h-6 w-6" />
              )}
            </div>
          </div>
          <PageHeader
            center
            title={t('auth.verifyEmail.title')}
            description={
              state === 'success'
                ? t('auth.verifyEmail.success')
                : state === 'error'
                  ? t(
                      REASON_KEYS[reason as keyof typeof REASON_KEYS] ??
                        'auth.verifyEmail.invalid',
                    )
                  : t('auth.verifyEmail.ready')
            }
          />
          <Card className="border-primary/10 shadow-lg">
            <CardContent className="space-y-4">
              {state === 'idle' && (
                <Button onClick={confirm} disabled={!token} className="w-full">
                  {t('auth.verifyEmail.confirmButton')}
                </Button>
              )}
              {state === 'working' && (
                <Button disabled className="w-full">
                  {t('auth.verifyEmail.verifying')}
                </Button>
              )}
              {state === 'success' && (
                <Button asChild className="w-full">
                  <Link href="/settings">
                    {t('auth.verifyEmail.goToSettings')}
                  </Link>
                </Button>
              )}
              {state === 'error' && (
                <Button asChild variant="outline" className="w-full">
                  <Link href="/settings">
                    {t('auth.verifyEmail.goToSettings')}
                  </Link>
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppFrame>
  );
}
