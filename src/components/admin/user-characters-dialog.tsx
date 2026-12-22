'use client';

import { useEffect, useState } from 'react';

import { Loader2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useTranslation } from '@/context/language-context';
import type { CharacterRecord } from '@/games/types';
import { useGameUiSlots } from '@/hooks/use-game-ui-slots';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import type {
  AdminCharactersResponse,
  AdminCharacterSummary,
  AdminUserSummary,
} from '@/lib/admin-types';

import {
  adminDaysLeft,
  adminGameBadge,
  formatAdminDate,
} from './admin-helpers';

/**
 * Подпись листа: её собирает плагин слотом `CardSummary`. Ядро передаёт
 * только сырой лист и переводчик, поэтому не знает ни уровня, ни ранга.
 */
function AdminCharacterDetailsValue({
  character,
}: {
  character: AdminCharacterSummary;
}) {
  const { tUnsafe } = useTranslation();
  const slots = useGameUiSlots(character.systemId ?? undefined);
  const summary = slots?.CardSummary?.(
    character.sheet as unknown as CharacterRecord,
    tUnsafe,
  );
  return <>{summary?.text || '—'}</>;
}

function AdminCharacterDetails({
  character,
}: {
  character: AdminCharacterSummary;
}) {
  return (
    <TableCell data-testid="admin-sheet-details">
      <AdminCharacterDetailsValue character={character} />
    </TableCell>
  );
}

/**
 * Код игры с подсказкой полного названия: одна и та же плашка нужна и в
 * таблице на широком экране, и в карточке на телефоне.
 */
function AdminCharacterGameBadge({
  character,
}: {
  character: AdminCharacterSummary;
}) {
  const { tUnsafe } = useTranslation();
  const gameBadge = adminGameBadge(character, tUnsafe);
  if (!gameBadge.title) {
    return <Badge variant="secondary">{gameBadge.code}</Badge>;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="secondary" tabIndex={0}>
          {gameBadge.code}
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="top">{gameBadge.title}</TooltipContent>
    </Tooltip>
  );
}

interface UserCharactersDialogProps {
  user: AdminUserSummary | null;
  onOpenChange: (open: boolean) => void;
}

/**
 * ─── LANDMARK: ADMIN_USER_SHEETS ────────────────────────────────────────────
 * «Список чарлистов» по кнопке: только чтение и только сводка. Админ видит,
 * что есть у пользователя, но не открывает и не правит чужой лист.
 */
export function UserCharactersDialog({
  user,
  onOpenChange,
}: UserCharactersDialogProps) {
  const { t, language } = useTranslation();
  const { isSmallScreen } = useViewportFlags();

  const [characters, setCharacters] = useState<AdminCharacterSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    setCharacters([]);
    setError('');
    setIsLoading(true);

    void (async () => {
      try {
        const res = await fetch(`/api/admin/users/${user.uid}/characters`);
        const data = (await res
          .json()
          .catch(() => null)) as AdminCharactersResponse | null;
        if (cancelled) return;

        if (!res.ok || !data?.success) {
          setError(t('admin.sheetsLoadFailed'));
          return;
        }
        setCharacters(data.characters);
      } catch {
        if (!cancelled) setError(t('admin.sheetsLoadFailed'));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // t меняется каждый рендер LanguageProvider — зависимость не добавляем,
    // иначе эффект перезапускается бесконечно.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const statusBadge = (character: AdminCharacterSummary) => (
    <Badge
      variant={
        character.status === 'active'
          ? 'success'
          : character.status === 'archived'
            ? 'secondary'
            : 'warning'
      }
      data-testid="admin-sheet-status"
    >
      {character.status === 'active'
        ? t('admin.sheetStatusActive')
        : character.status === 'archived'
          ? t('admin.sheetStatusArchived')
          : t('admin.sheetStatusTrashed')}
    </Badge>
  );

  const trashedExpiry = (character: AdminCharacterSummary) =>
    character.status === 'trashed' ? (
      <span className="text-muted-foreground text-11px mt-1 block whitespace-nowrap">
        {t('admin.sheetExpiresIn', {
          days: adminDaysLeft(character.expiresAt),
        })}
      </span>
    ) : null;

  const activeCount = characters.filter(
    (item) => item.status === 'active',
  ).length;
  const archivedCount = characters.filter(
    (item) => item.status === 'archived',
  ).length;
  const trashedCount = characters.filter(
    (item) => item.status === 'trashed',
  ).length;

  return (
    <Dialog open={!!user} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" data-testid="admin-sheets-dialog">
        {/* На <sm крестик — тач-цель 40 px и занимает правый верхний угол;
            pr-12 резервирует под него место, чтобы длинный заголовок не
            заходил в зону закрытия. */}
        <DialogHeader className="pr-12 sm:pr-0">
          <DialogTitle>
            {t('admin.sheetsTitle', { name: user?.displayName ?? '' })}
          </DialogTitle>
          <DialogDescription>
            {user ? (
              /*
                Счётчики — отдельные nowrap-сегменты: строка переносится по
                разделителям и не рвёт «Trash 0» посреди пары.
              */
              <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 sm:justify-start">
                <span className="whitespace-nowrap">@{user.username}</span>
                <span aria-hidden="true">·</span>
                <span
                  className="whitespace-nowrap"
                  data-testid="admin-sheets-count-active"
                >
                  {t('admin.sheetsCountActive', { count: activeCount })}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className="whitespace-nowrap"
                  data-testid="admin-sheets-count-archived"
                >
                  {t('admin.sheetsCountArchived', { count: archivedCount })}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className="whitespace-nowrap"
                  data-testid="admin-sheets-count-trashed"
                >
                  {t('admin.sheetsCountTrashed', { count: trashedCount })}
                </span>
              </span>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
          </div>
        ) : error ? (
          <p className="text-destructive-soft-foreground text-sm" role="alert">
            {error}
          </p>
        ) : characters.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-sm">
            {t('admin.sheetsEmpty')}
          </p>
        ) : (
          <TooltipProvider delayDuration={150}>
            {isSmallScreen ? (
              /*
                Телефон: пять колонок в диалог 380 px не влезали — «Статус»
                обрезался, «Обновлено» уезжало за кадр. Карточка на лист
                держит имя, игру, детали, статус и дату в пределах экрана;
                таблица остаётся для md+.
              */
              <div className="max-h-[60vh] min-w-0 space-y-3 overflow-y-auto">
                {characters.map((character) => (
                  <div
                    key={character.id}
                    className="space-y-2 rounded-lg border p-3"
                    data-testid="admin-sheet-card"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 font-medium break-words">
                        {character.name}
                      </p>
                      <AdminCharacterGameBadge character={character} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="text-muted-foreground text-xs">
                        {t('admin.details')}:{' '}
                        <span
                          className="text-foreground"
                          data-testid="admin-sheet-details"
                        >
                          <AdminCharacterDetailsValue character={character} />
                        </span>
                      </span>
                      {statusBadge(character)}
                    </div>
                    {trashedExpiry(character)}
                    <p
                      className="text-muted-foreground text-xs"
                      data-testid="admin-sheet-updated"
                    >
                      {t('admin.updated')}:{' '}
                      {formatAdminDate(character.updatedAt, language)}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="max-h-[60vh] min-w-0 overflow-x-auto overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('admin.columnCharacter')}</TableHead>
                      <TableHead>{t('admin.gameSystem')}</TableHead>
                      <TableHead>{t('admin.details')}</TableHead>
                      <TableHead>{t('admin.sheetsStatus')}</TableHead>
                      <TableHead>{t('admin.updated')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {characters.map((character) => (
                      <TableRow key={character.id}>
                        <TableCell className="font-medium">
                          {character.name}
                        </TableCell>
                        <TableCell>
                          <AdminCharacterGameBadge character={character} />
                        </TableCell>
                        <AdminCharacterDetails character={character} />
                        <TableCell>
                          {statusBadge(character)}
                          {trashedExpiry(character)}
                        </TableCell>
                        <TableCell
                          className="text-muted-foreground text-xs whitespace-nowrap"
                          data-testid="admin-sheet-updated"
                        >
                          {formatAdminDate(character.updatedAt, language)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TooltipProvider>
        )}
      </DialogContent>
    </Dialog>
  );
}
