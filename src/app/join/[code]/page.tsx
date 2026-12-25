// src/app/join/[code]/page.tsx
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';

import { Link2, Loader2 } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { PageLoader } from '@/components/loader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { getGameDefinition } from '@/games/games';
import { pluginEditionLabel } from '@/games/plugin-api';
import { getPluginManifest } from '@/games/plugin-manifests';
import { useBackNavigation } from '@/hooks/use-smart-back';
import { isPlainLeftClick } from '@/lib/navigation-click';
import { formatInviteCode, normalizeInviteCode } from '@/lib/parties/shared';
import {
  currentPathname,
  loginPath,
  tablePath,
  tablesPath,
} from '@/lib/routes';

type JoinError = 'invalid' | 'rate' | 'failed' | null;

/**
 * ─── LANDMARK: JOIN CONFIRM (/join/<code>) ────────────────────────────────
 * Страница подтверждения ничего не меняет на GET: код виден в адресе, но
 * членство создаёт только `POST /api/parties/join` после нажатия кнопки.
 * Иначе клик по ссылке из чата молча вступал бы в чужой стол, а превью
 * мессенджера — создавало участника.
 *
 * Гостя сначала отправляем на вход и возвращаем сюда же: код в адресе. После
 * успеха — стол с `?welcome=1`, чтобы страница стола показала подтверждение.
 */
export default function JoinTablePage() {
  const { t, tUnsafe, language } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const userUid = user?.uid ?? null;
  const router = useRouter();
  const { navigateBackTo } = useBackNavigation();
  const params = useParams<{ code: string }>();
  const rawCode = params?.code ?? '';
  const code = normalizeInviteCode(rawCode);

  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<JoinError>(null);
  const [preview, setPreview] = useState<{
    name: string;
    description?: string;
    systemId: string;
    alreadyMember: boolean;
    defaultGrant: { mode: 'sheet' | 'summary' };
  } | null>(null);
  const [previewInvalid, setPreviewInvalid] = useState(false);

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, user, router]);

  // Превью стола — немутирующий GET: `uses` не растёт, членство не создаётся.
  useEffect(() => {
    if (!userUid || !code) return;
    let active = true;
    void fetch(`/api/parties/join?code=${encodeURIComponent(code)}`, {
      cache: 'no-store',
    })
      .then(async (response) => {
        if (response.status === 404) {
          if (active) setPreviewInvalid(true);
          return null;
        }
        if (!response.ok) return null;
        return (await response.json()) as typeof preview;
      })
      .then((body) => {
        if (active && body) setPreview(body);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userUid, code]);

  const previewManifest = preview
    ? getPluginManifest(preview.systemId)
    : undefined;
  const previewEdition = previewManifest
    ? pluginEditionLabel(previewManifest, language, tUnsafe)
    : undefined;
  const previewGame = previewManifest
    ? getGameDefinition(previewManifest.gameId)
    : undefined;
  const previewDescription = preview?.description?.trim();
  const previewSubtitle = [
    previewGame ? tUnsafe(previewGame.nameKey) : undefined,
    previewEdition,
  ]
    .filter(Boolean)
    .join(' · ');

  if (isUserLoading || !user) {
    return <PageLoader variant="tables" />;
  }

  const join = async () => {
    if (!code) {
      setError('invalid');
      return;
    }
    setJoining(true);
    setError(null);
    try {
      const response = await fetch('/api/parties/join', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      if (response.status === 200) {
        const body = (await response.json()) as { partyId?: string };
        if (!body.partyId) throw new Error('join_no_party');
        router.push(`${tablePath(body.partyId)}?welcome=1`);
        return;
      }
      if (response.status === 404) {
        setError('invalid');
      } else if (response.status === 429) {
        setError('rate');
      } else {
        setError('failed');
      }
    } catch {
      setError('failed');
    } finally {
      setJoining(false);
    }
  };

  return (
    // У приглашения своя явная кнопка «К списку столов»; стрелка шапки
    // скрыта, чтобы не дублировать её и не уводить в лист из попапа «Столы».
    <AppFrame width="auth" header={{ back: false }}>
      <PageHeader
        center
        title={t('tables.joinTitle')}
        description={t('tables.joinDescription')}
      />
      <Card data-testid="join-confirm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Link2 aria-hidden className="h-4 w-4" />
            {t('tables.joinCodeLabel')}
          </CardTitle>
          <CardDescription>{t('dashboard.joinDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {code ? (
            <div className="space-y-2">
              <Label htmlFor="join-code">{t('tables.joinCodeLabel')}</Label>
              <Input
                id="join-code"
                readOnly
                value={formatInviteCode(code)}
                data-testid="join-code-value"
                className="font-mono text-lg tracking-[0.2em]"
                onFocus={(event) => event.currentTarget.select()}
              />
            </div>
          ) : (
            <Alert variant="destructive" data-testid="join-invalid-code">
              <AlertDescription>{t('tables.joinNoCode')}</AlertDescription>
            </Alert>
          )}

          {preview && (
            <div
              className="border-border space-y-1 rounded-md border p-3 text-sm"
              data-testid="join-preview"
            >
              <p className="font-medium">{preview.name}</p>
              {previewDescription && (
                <p className="text-muted-foreground text-xs break-words">
                  {previewDescription}
                </p>
              )}
              {previewSubtitle && (
                <p
                  className="text-muted-foreground text-xs"
                  data-testid="join-preview-meta"
                >
                  {previewSubtitle}
                </p>
              )}
              <p className="text-muted-foreground text-xs">
                {t('tables.joinPreviewAccess')}:{' '}
                {preview.defaultGrant.mode === 'summary'
                  ? t('parties.accessModeSummary')
                  : t('parties.accessModeSheet')}
              </p>
              {preview.alreadyMember && (
                <Badge variant="secondary">
                  {t('tables.joinAlreadyMember')}
                </Badge>
              )}
            </div>
          )}

          {previewInvalid && (
            <Alert variant="destructive" data-testid="join-preview-invalid">
              <AlertDescription>
                {t('tables.joinPreviewInvalid')}
              </AlertDescription>
            </Alert>
          )}

          {error && (
            <Alert variant="destructive" data-testid="join-error">
              <AlertDescription>
                {error === 'invalid'
                  ? t('tables.joinInvalid')
                  : error === 'rate'
                    ? t('tables.joinRateLimited')
                    : t('tables.joinFailed')}
              </AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => void join()}
              disabled={!code || joining}
              data-testid="join-submit"
            >
              {joining && (
                <Loader2 aria-hidden className="mr-2 h-4 w-4 animate-spin" />
              )}
              {joining ? t('tables.joining') : t('tables.joinButton')}
            </Button>
            <Button variant="outline" asChild>
              <Link
                href={tablesPath()}
                onClick={(event) => {
                  // Back-like: если пришли со списка столов — шаг по истории;
                  // иначе (например, из попапа «Столы» на листе) заменяем
                  // запись приглашения на /tables, чтобы не было петли.
                  if (!isPlainLeftClick(event)) return;
                  event.preventDefault();
                  navigateBackTo(tablesPath());
                }}
              >
                {t('tables.backToTables')}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </AppFrame>
  );
}
