'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

import {
  AlertCircle,
  CheckCircle2,
  Mail,
  Pause,
  Play,
  Send,
} from 'lucide-react';

import { AdminTabs } from '@/components/admin/admin-tabs';
import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';

interface MailStatus {
  enabled: boolean;
  available: boolean;
  paused: boolean;
  queue: { outbox: number; sending: number; sent: number; failed: number };
  audience: number;
  reason: string | null;
  lastError: string | null;
}

/**
 * ─── LANDMARK: ADMIN MAIL PAGE (/admin/mail) ────────────────────────────────
 * Статус очереди, пауза, тестовое письмо себе и сервисная рассылка. Все
 * действия идут через `/api/admin/mail/*`; сервер повторно проверяет роль и
 * готовность канала, клиент лишь показывает состояние.
 */
export default function AdminMailPage() {
  const { t } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const router = useRouter();

  const [status, setStatus] = useState<MailStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [subjectEn, setSubjectEn] = useState('');
  const [subjectRu, setSubjectRu] = useState('');
  const [textEn, setTextEn] = useState('');
  const [textRu, setTextRu] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (!isUserLoading && (!user || user.role !== 'admin')) {
      router.replace('/error/403');
    }
  }, [isUserLoading, user, router]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/mail/status', {
        cache: 'no-store',
      });
      const data = (await response.json()) as Partial<MailStatus> & {
        success?: boolean;
      };
      if (!response.ok || !data.success) {
        setError(t('admin.loadFailed'));
        return;
      }
      setStatus(data as MailStatus);
    } catch {
      setError(t('admin.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const togglePause = async () => {
    if (!status) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/admin/mail/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: !status.paused }),
      });
      if (!response.ok) {
        setError(t('admin.saveFailed'));
        return;
      }
      await load();
    } catch {
      setError(t('admin.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/admin/mail/test', { method: 'POST' });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(
          data.reason === 'no_verified_email'
            ? t('admin.mailNeedVerified')
            : t('admin.mailTestFailed'),
        );
        return;
      }
      setMessage(t('admin.mailTestSent'));
      await load();
    } catch {
      setError(t('admin.mailTestFailed'));
    } finally {
      setBusy(false);
    }
  };

  const clearMail = async (scope: 'queue' | 'failed' | 'stats') => {
    if (!window.confirm(t('admin.mailClearConfirm'))) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/admin/mail/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(t('admin.saveFailed'));
        return;
      }
      setMessage(
        t('admin.mailCleared').replace('{count}', String(data.removed ?? 0)),
      );
      await load();
    } catch {
      setError(t('admin.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const sendCampaign = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/admin/mail/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subjectEn, subjectRu, textEn, textRu }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(t('admin.mailSendFailed'));
        return;
      }
      setMessage(
        `${t('admin.mailResult')
          .replace('{recipients}', String(data.recipients ?? 0))
          .replace('{queued}', String(data.queued ?? 0))}`,
      );
      setConfirmed(false);
      await load();
    } catch {
      setError(t('admin.mailSendFailed'));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return null;

  const disabled = !status?.enabled || !status.available;

  return (
    <AppFrame variant="wide" width="standard" header={{ backHref: '/admin' }}>
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader
          title={t('admin.mailTitle')}
          description={t('admin.mailDesc')}
        />
        <AdminTabs active="mail" />
        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {message && (
          <Alert variant="success">
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mail className="h-5 w-5" />
              {t('admin.mail')}
            </CardTitle>
            <CardDescription>{t('admin.mailDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {status && disabled && (
              <Alert>
                <AlertDescription>
                  {status.enabled
                    ? t('admin.mailUnavailable')
                    : t('admin.mailDisabled')}
                </AlertDescription>
              </Alert>
            )}

            {status && !disabled && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">
                    {status.paused
                      ? t('admin.mailPaused')
                      : t('admin.mailActive')}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={togglePause}
                    disabled={busy}
                  >
                    {status.paused ? (
                      <Play className="mr-2 h-4 w-4" />
                    ) : (
                      <Pause className="mr-2 h-4 w-4" />
                    )}
                    {status.paused
                      ? t('admin.mailResume')
                      : t('admin.mailPause')}
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                  <div>
                    <p className="text-muted-foreground">
                      {t('admin.mailOutbox')}
                    </p>
                    <p className="text-lg font-semibold">
                      {status.queue.outbox}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">
                      {t('admin.mailSending')}
                    </p>
                    <p className="text-lg font-semibold">
                      {status.queue.sending}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">
                      {t('admin.mailSent')}
                    </p>
                    <p className="text-lg font-semibold">{status.queue.sent}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">
                      {t('admin.mailFailed')}
                    </p>
                    <p className="text-lg font-semibold">
                      {status.queue.failed}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">
                      {t('admin.mailAudience')}
                    </p>
                    <p className="text-lg font-semibold">{status.audience}</p>
                  </div>
                </div>

                {status.reason && (
                  <p className="text-destructive-soft-foreground text-xs break-all">
                    {t('admin.mailReason')}: {status.reason}
                  </p>
                )}
                {status.lastError && (
                  <p className="text-destructive-soft-foreground text-xs break-all">
                    {t('admin.mailLastError')}: {status.lastError}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={sendTest}
                    disabled={busy}
                  >
                    {t('admin.mailTest')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => clearMail('queue')}
                    disabled={
                      busy || status.queue.outbox + status.queue.sending === 0
                    }
                  >
                    {t('admin.mailClearQueue')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => clearMail('failed')}
                    disabled={busy || status.queue.failed === 0}
                  >
                    {t('admin.mailClearFailed')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => clearMail('stats')}
                    disabled={busy}
                  >
                    {t('admin.mailResetStats')}
                  </Button>
                </div>
                <p className="text-muted-foreground text-xs">
                  {t('admin.mailResetStatsHint')}
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {status && !disabled && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Send className="h-5 w-5" />
                {t('admin.mailCampaign')}
              </CardTitle>
              <CardDescription>{t('admin.mailCampaignHint')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="mail-subject-en">
                    {t('admin.mailSubjectEn')}
                  </Label>
                  <Input
                    id="mail-subject-en"
                    value={subjectEn}
                    onChange={(event) => setSubjectEn(event.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="mail-subject-ru">
                    {t('admin.mailSubjectRu')}
                  </Label>
                  <Input
                    id="mail-subject-ru"
                    value={subjectRu}
                    onChange={(event) => setSubjectRu(event.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="mail-text-en">{t('admin.mailTextEn')}</Label>
                  <Textarea
                    id="mail-text-en"
                    rows={5}
                    value={textEn}
                    onChange={(event) => setTextEn(event.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="mail-text-ru">{t('admin.mailTextRu')}</Label>
                  <Textarea
                    id="mail-text-ru"
                    rows={5}
                    value={textRu}
                    onChange={(event) => setTextRu(event.target.value)}
                  />
                </div>
              </div>

              <div className="bg-muted space-y-3 rounded-md p-3 text-sm">
                <p className="font-medium">{t('admin.mailPreview')}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <p className="text-muted-foreground text-xs">
                      {t('admin.mailSubjectEn')}
                    </p>
                    <p className="font-medium">{subjectEn || '—'}</p>
                    <p className="whitespace-pre-wrap">{textEn || '—'}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-muted-foreground text-xs">
                      {t('admin.mailSubjectRu')}
                    </p>
                    <p className="font-medium">{subjectRu || '—'}</p>
                    <p className="whitespace-pre-wrap">{textRu || '—'}</p>
                  </div>
                </div>
                <p className="text-muted-foreground text-xs">
                  {t('admin.mailFormatHint')}
                </p>
              </div>

              <p className="text-muted-foreground text-xs">
                {t('admin.mailAudience')}: {status.audience}
              </p>

              <label
                htmlFor="mail-confirm-send"
                className="flex items-start gap-2 text-sm"
              >
                <Checkbox
                  id="mail-confirm-send"
                  className="mt-1"
                  checked={confirmed}
                  onCheckedChange={(value) => setConfirmed(value === true)}
                />
                <span>{t('admin.mailConfirmSend')}</span>
              </label>

              <Button
                type="button"
                onClick={sendCampaign}
                disabled={
                  busy ||
                  !confirmed ||
                  status.audience === 0 ||
                  !subjectEn.trim() ||
                  !subjectRu.trim() ||
                  !textEn.trim() ||
                  !textRu.trim()
                }
              >
                <Send className="mr-2 h-4 w-4" />
                {t('admin.mailSend')}
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </AppFrame>
  );
}
