'use client';

import Link from 'next/link';

import {
  Archive,
  CalendarPlus,
  Crown,
  Pencil,
  Play,
  UserPlus,
  UserRound,
} from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { tableRunPath } from '@/components/parties/gm-run-routes';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { PartyView } from '@/lib/parties/shared';

/**
 * ─── LANDMARK: TABLE HEADER ──────────────────────────────────────────────
 * Шапка стола: название, роль, счётчики и действия мастера, а также плашки
 * «вы вступили» и «стол в архиве». Держим это одним блоком, чтобы обе плашки
 * оставались рядом с шапкой и не зависели от активной вкладки.
 */
export function TableHeader({
  joined,
  canAttach,
  onAddCharacter,
  party,
  isGm,
  canEdit,
  gameLabel,
  editionLabel,
  onRecordSession,
  onEdit,
  onInvite,
}: {
  joined: boolean;
  canAttach: boolean;
  onAddCharacter: () => void;
  party: PartyView;
  isGm: boolean;
  canEdit: boolean;
  gameLabel?: string;
  editionLabel?: string;
  onRecordSession: () => void;
  onEdit: () => void;
  onInvite: () => void;
}) {
  const { t, tPlural } = useTranslation();
  const RoleIcon = isGm ? Crown : UserRound;

  return (
    <>
      {joined && (
        <Alert variant="success" className="mb-4" data-testid="table-welcome">
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>{t('tables.joinSuccess')}</span>
            {canAttach && (
              <Button
                size="sm"
                variant="outline"
                onClick={onAddCharacter}
                data-testid="welcome-add-character"
              >
                <UserPlus aria-hidden className="mr-2 h-4 w-4" />
                {t('parties.addCharacter')}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      <PageHeader
        eyebrow={[gameLabel, editionLabel].filter(Boolean).join(' · ')}
        title={party.name}
        description={party.description || undefined}
        meta={
          <>
            <Badge variant={isGm ? 'default' : 'secondary'} className="gap-1">
              <RoleIcon aria-hidden className="h-3 w-3" />
              {isGm ? t('parties.roleGm') : t('parties.rolePlayer')}
            </Badge>
            {party.archivedAt && (
              <Badge variant="secondary">{t('parties.archived')}</Badge>
            )}
            <span className="text-muted-foreground text-xs">
              {tPlural('parties.memberCount', party.memberCount)} ·{' '}
              {tPlural('parties.characterCount', party.grantCount)}
            </span>
          </>
        }
        actions={
          canEdit ? (
            <div className="flex flex-wrap items-center gap-2">
              {/* Ведение — отдельный экран: геометрия там заблокирована, а
                  токены и инициатива live. Кнопка живёт в шапке, чтобы мастер
                  мог войти в бой с любой вкладки стола. */}
              <Button variant="outline" asChild>
                <Link href={tableRunPath(party.id)} data-testid="table-run">
                  <Play aria-hidden className="mr-2 h-4 w-4" />
                  {t('scenes.runTitle')}
                </Link>
              </Button>
              <Button
                variant="outline"
                onClick={onRecordSession}
                data-testid="table-record-session"
              >
                <CalendarPlus aria-hidden className="mr-2 h-4 w-4" />
                {t('parties.recordSession')}
              </Button>
              <Button
                variant="outline"
                onClick={onEdit}
                data-testid="table-edit"
              >
                <Pencil aria-hidden className="mr-2 h-4 w-4" />
                {t('parties.editTable')}
              </Button>
              <Button onClick={onInvite} data-testid="table-invite">
                <UserPlus aria-hidden className="mr-2 h-4 w-4" />
                {t('tables.inviteTitle')}
              </Button>
            </div>
          ) : undefined
        }
      />

      {/* Явный баннер, а не только бейдж: архивный стол не должен выглядеть
          как обычный, у которого «почему-то» пропали кнопки. */}
      {party.archivedAt && (
        <Alert
          variant="info"
          className="mb-4"
          data-testid="table-archived-banner"
        >
          <Archive aria-hidden className="h-4 w-4" />
          <AlertDescription>
            {isGm
              ? t('parties.archivedBannerOwner')
              : t('parties.archivedBannerPlayer')}
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
