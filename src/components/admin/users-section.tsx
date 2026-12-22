'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import type {
  AdminUsersResponse,
  AdminUsersStats,
  AdminUserStatus,
  AdminUserSummary,
} from '@/lib/admin-types';
import { currentPathname, loginPath } from '@/lib/routes';
import type { UserRole } from '@/lib/user-role';

import {
  adminDaysLeft,
  formatAdminDate,
  formatAdminDateTime,
} from './admin-helpers';
import { UserBlockDialog } from './user-block-dialog';
import { UserCharactersDialog } from './user-characters-dialog';
import { UserCreateDialog } from './user-create-dialog';
import { UserDeleteDialog } from './user-delete-dialog';
import { UserEditDialog } from './user-edit-dialog';
import { UserEmailStatus } from './user-email-status';
import { UserRestoreDialog } from './user-restore-dialog';

type SortKey = 'user' | 'role' | 'status' | 'sheets' | 'created' | 'login';
type RoleFilter = 'all' | UserRole;
type StatusFilter = 'all' | AdminUserStatus;

const EMPTY_STATS: AdminUsersStats = {
  totalUsers: 0,
  admins: 0,
  blocked: 0,
  deletedUsers: 0,
  totalCharacters: 0,
};

function SortHead({
  label,
  sortKey,
  sort,
  order,
  onSort,
  className,
}: {
  label: string;
  sortKey: SortKey;
  sort: SortKey;
  order: 'asc' | 'desc';
  onSort: (key: SortKey) => void;
  className?: string;
}) {
  return (
    <TableHead
      className={className}
      aria-sort={
        sort === sortKey
          ? order === 'asc'
            ? 'ascending'
            : 'descending'
          : 'none'
      }
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onSort(sortKey)}
        className="hover:text-foreground -ml-2 h-auto gap-1 px-1 py-0 text-xs font-semibold whitespace-nowrap"
      >
        {label}
        {sort !== sortKey ? (
          <ArrowUpDown className="h-3.5 w-3.5" />
        ) : order === 'asc' ? (
          <ArrowUp className="h-3.5 w-3.5" />
        ) : (
          <ArrowDown className="h-3.5 w-3.5" />
        )}
      </Button>
    </TableHead>
  );
}

/**
 * ─── LANDMARK: ADMIN_USERS_SECTION ──────────────────────────────────────────
 * Таблица пользователей: серверные поиск/фильтры/сортировка/страницы.
 * Удалённые аккаунты приходят из корзины той же строкой; для них доступно
 * только восстановление. Создание и restore идут через sudoFetch.
 */
export function UsersSection() {
  const { t, language } = useTranslation();
  const { user: currentUser } = useLocalAuth();
  const router = useRouter();

  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [stats, setStats] = useState<AdminUsersStats>(EMPTY_STATS);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<SortKey>('created');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<AdminUserSummary | null>(null);
  const [blockTarget, setBlockTarget] = useState<AdminUserSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminUserSummary | null>(
    null,
  );
  const [restoreTarget, setRestoreTarget] = useState<AdminUserSummary | null>(
    null,
  );
  const [sheetsTarget, setSheetsTarget] = useState<AdminUserSummary | null>(
    null,
  );

  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedQuery(query.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    // Не заменяем таблицу спиннером на каждый поиск/фильтр/сортировку:
    // исчезновение строк схлопывает высоту, и браузер сбрасывает скролл
    // вверх. Первая загрузка — отдельное состояние.
    setIsFetching(true);
    setError('');
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sort,
        order,
      });
      if (appliedQuery) params.set('q', appliedQuery);
      if (roleFilter !== 'all') params.set('role', roleFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);

      const response = await fetch(`/api/admin/users?${params.toString()}`, {
        cache: 'no-store',
      });
      if (response.status === 401) {
        router.replace(loginPath(currentPathname()));
        return;
      }
      if (response.status === 403) {
        router.replace('/error/403');
        return;
      }
      const data = (await response
        .json()
        .catch(() => null)) as AdminUsersResponse | null;
      if (!response.ok || !data?.success) {
        setError(data?.error || tRef.current('admin.usersLoadFailed'));
        return;
      }
      setUsers(data.users);
      setStats(data.stats);
      const nextTotal = data.total ?? data.users.length;
      setTotal(nextTotal);
      const lastPage = Math.max(1, Math.ceil(nextTotal / pageSize));
      if (page > lastPage) setPage(lastPage);
    } catch {
      setError(tRef.current('admin.usersLoadFailed'));
    } finally {
      setIsFetching(false);
      setIsInitialLoading(false);
    }
  }, [
    appliedQuery,
    order,
    page,
    pageSize,
    roleFilter,
    router,
    sort,
    statusFilter,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  const sortBy = (key: SortKey) => {
    // Сортировка не должна выбрасывать со страницы N на первую: сохраняем
    // позицию, а если после пересортировки страница стала последней —
    // load() поправит её по total.
    if (sort === key) {
      setOrder((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSort(key);
    setOrder(
      key === 'user' || key === 'role' || key === 'status' ? 'asc' : 'desc',
    );
  };

  const resetFilters = () => {
    setQuery('');
    setAppliedQuery('');
    setRoleFilter('all');
    setStatusFilter('all');
    setPage(1);
  };

  const hasFilters =
    query.trim() !== '' || roleFilter !== 'all' || statusFilter !== 'all';

  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col gap-3 space-y-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5" aria-hidden="true" />
                {t('admin.usersTableTitle')}
              </CardTitle>
              <CardDescription>
                {hasFilters
                  ? t('admin.filteredDescription')
                  : t('admin.usersPanelSubtitle')}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={() => setCreateOpen(true)}
                data-testid="admin-create-user"
              >
                <UserPlus className="mr-2 h-4 w-4" />
                {t('admin.createUser')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => void load()}
                disabled={isFetching}
                aria-label={t('admin.refresh')}
                title={t('admin.refresh')}
              >
                <RefreshCw
                  className={isFetching ? 'h-4 w-4 animate-spin' : 'h-4 w-4'}
                />
              </Button>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_10rem_10rem_auto]">
            <div className="relative">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-2 h-4 w-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('admin.searchPlaceholder')}
                aria-label={t('admin.searchPlaceholder')}
                className="pl-8"
                data-testid="admin-search"
              />
            </div>

            <Select
              value={roleFilter}
              onValueChange={(value) => {
                setRoleFilter(value as RoleFilter);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label={t('admin.filterRole')}>
                <SelectValue placeholder={t('admin.filterRole')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('admin.filterAll')}</SelectItem>
                <SelectItem value="user">{t('admin.roleUser')}</SelectItem>
                <SelectItem value="tester">{t('admin.roleTester')}</SelectItem>
                <SelectItem value="admin">{t('admin.roleAdmin')}</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter(value as StatusFilter);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label={t('admin.filterStatus')}>
                <SelectValue placeholder={t('admin.filterStatus')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('admin.filterAll')}</SelectItem>
                <SelectItem value="active">
                  {t('admin.statusActive')}
                </SelectItem>
                <SelectItem value="blocked">
                  {t('admin.statusBlocked')}
                </SelectItem>
                <SelectItem value="deleted">
                  {t('admin.statusDeleted')}
                </SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="ghost"
              onClick={resetFilters}
              disabled={!hasFilters}
            >
              {t('admin.filterReset')}
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {error && (
            <p className="bg-destructive-soft text-destructive-soft-foreground mb-3 rounded-md p-3 text-sm">
              {error}
            </p>
          )}

          {isInitialLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
            </div>
          ) : users.length === 0 ? (
            <div className="text-muted-foreground flex flex-col items-center gap-2 py-10 text-sm">
              <Users className="h-8 w-8" aria-hidden="true" />
              <p>
                {stats.totalUsers === 0 && stats.deletedUsers === 0
                  ? t('admin.noUsers')
                  : t('admin.noSearchResults')}
              </p>
            </div>
          ) : (
            <div
              className={
                isFetching
                  ? 'pointer-events-none overflow-x-auto opacity-60 transition-opacity'
                  : 'overflow-x-auto transition-opacity'
              }
              aria-busy={isFetching}
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHead
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      label={t('admin.columnUser')}
                      sortKey="user"
                    />
                    <SortHead
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      label={t('admin.columnRole')}
                      sortKey="role"
                      className="hidden md:table-cell"
                    />
                    <SortHead
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      label={t('admin.columnStatus')}
                      sortKey="status"
                      className="hidden md:table-cell"
                    />
                    <SortHead
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      label={t('admin.columnSheets')}
                      sortKey="sheets"
                      className="hidden md:table-cell"
                    />
                    {/* Даты — второстепенные колонки: на планшете и в узком
                        десктопе они вытесняли Actions за край таблицы. */}
                    <SortHead
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      label={t('admin.columnCreated')}
                      sortKey="created"
                      className="hidden xl:table-cell"
                    />
                    <SortHead
                      sort={sort}
                      order={order}
                      onSort={sortBy}
                      label={t('admin.columnLastLogin')}
                      sortKey="login"
                      className="hidden xl:table-cell"
                    />
                    <TableHead className="text-right">
                      {t('admin.columnActions')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((item) => {
                    const isSelf = currentUser?.uid === item.uid;
                    const isDeleted = item.status === 'deleted';
                    const daysLeft = adminDaysLeft(item.expiresAt);

                    const roleBadge = (
                      <Badge
                        variant={
                          item.role === 'admin'
                            ? 'default'
                            : item.role === 'tester'
                              ? 'info'
                              : 'secondary'
                        }
                      >
                        {item.role === 'admin'
                          ? t('admin.roleAdmin')
                          : item.role === 'tester'
                            ? t('admin.roleTester')
                            : t('admin.roleUser')}
                      </Badge>
                    );

                    const statusBadge = isDeleted ? (
                      <div className="space-y-1">
                        <Badge variant="warning">
                          {t('admin.statusDeleted')}
                        </Badge>
                        <p className="text-muted-foreground text-11px whitespace-nowrap">
                          {t('admin.sheetExpiresIn', { days: daysLeft })}
                        </p>
                      </div>
                    ) : (
                      <Badge
                        variant={item.isBlocked ? 'destructive' : 'success'}
                      >
                        {item.isBlocked
                          ? t('admin.statusBlocked')
                          : t('admin.statusActive')}
                      </Badge>
                    );

                    const sheetsButton = (
                      <Button
                        type="button"
                        variant="ghost"
                        size="dense"
                        className="gap-1"
                        onClick={() => setSheetsTarget(item)}
                        aria-label={`${t('admin.viewSheets')}: ${item.displayName}`}
                        title={t('admin.viewSheets')}
                      >
                        <ScrollText
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        <span className="tabular-nums">
                          {item.characterCount}
                        </span>
                      </Button>
                    );

                    return (
                      <TableRow
                        key={item.uid}
                        data-uid={item.uid}
                        data-username={item.username}
                        data-status={item.status}
                        data-testid="admin-user-row"
                      >
                        <TableCell>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="flex min-w-0 items-center gap-1">
                                <span className="truncate font-medium">
                                  {item.displayName}
                                </span>
                                <UserEmailStatus user={item} />
                              </span>
                              {isSelf && (
                                <Badge variant="outline">
                                  {t('admin.you')}
                                </Badge>
                              )}
                            </div>
                            <p className="text-muted-foreground truncate text-xs">
                              @{item.username}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 md:hidden">
                              {roleBadge}
                              {statusBadge}
                              {sheetsButton}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          {roleBadge}
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          {statusBadge}
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          {sheetsButton}
                        </TableCell>
                        <TableCell className="text-muted-foreground hidden text-xs whitespace-nowrap xl:table-cell">
                          {formatAdminDate(item.createdAt, language)}
                        </TableCell>
                        <TableCell className="text-muted-foreground hidden text-xs whitespace-nowrap xl:table-cell">
                          {formatAdminDateTime(item.lastLoginAt, language)}
                        </TableCell>
                        <TableCell>
                          {/* dense-icon: 44 px на телефоне и 32 px с sm —
                              действия строки не уплотняем на тач-экране и
                              сохраняем десктопную таблицу. */}
                          <div className="flex items-center justify-end gap-1">
                            {isDeleted ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="dense-icon"
                                onClick={() => setRestoreTarget(item)}
                                aria-label={`${t('admin.restore')}: ${item.displayName}`}
                                title={t('admin.restore')}
                              >
                                <RotateCcw
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                />
                              </Button>
                            ) : (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="dense-icon"
                                  onClick={() => setEditTarget(item)}
                                  aria-label={`${t('admin.editUser')}: ${item.displayName}`}
                                  title={t('admin.editUser')}
                                >
                                  <Pencil
                                    className="h-4 w-4"
                                    aria-hidden="true"
                                  />
                                </Button>
                                {!isSelf && (
                                  <>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="dense-icon"
                                      onClick={() => setBlockTarget(item)}
                                      aria-label={`${item.isBlocked ? t('admin.unblock') : t('admin.block')}: ${item.displayName}`}
                                      title={
                                        item.isBlocked
                                          ? t('admin.unblock')
                                          : t('admin.block')
                                      }
                                    >
                                      {item.isBlocked ? (
                                        <ShieldCheck
                                          className="h-4 w-4"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <Ban
                                          className="h-4 w-4"
                                          aria-hidden="true"
                                        />
                                      )}
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="dense-icon"
                                      className="text-destructive-soft-foreground"
                                      onClick={() => setDeleteTarget(item)}
                                      aria-label={`${t('common.delete')}: ${item.displayName}`}
                                      title={t('common.delete')}
                                    >
                                      <Trash2
                                        className="h-4 w-4"
                                        aria-hidden="true"
                                      />
                                    </Button>
                                  </>
                                )}
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {!isInitialLoading && total > 0 && (
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-muted-foreground text-xs">
                {t('admin.showingRange', { from, to, total })}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={String(pageSize)}
                  onValueChange={(value) => {
                    setPageSize(Number(value));
                    setPage(1);
                  }}
                >
                  <SelectTrigger
                    className="w-32"
                    aria-label={t('admin.pageSize')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="25">25</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={page <= 1}
                  aria-label={t('admin.pagePrev')}
                >
                  {t('admin.pagePrev')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((current) => current + 1)}
                  disabled={to >= total}
                  aria-label={t('admin.pageNext')}
                >
                  {t('admin.pageNext')}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <UserCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={() => void load()}
      />
      <UserEditDialog
        user={editTarget}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null);
        }}
        onSaved={() => {
          setEditTarget(null);
          void load();
        }}
      />
      <UserBlockDialog
        user={blockTarget}
        onOpenChange={(open) => {
          if (!open) setBlockTarget(null);
        }}
        onDone={() => {
          setBlockTarget(null);
          void load();
        }}
      />
      <UserDeleteDialog
        user={deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        onDone={() => {
          setDeleteTarget(null);
          void load();
        }}
      />
      <UserRestoreDialog
        user={restoreTarget}
        onOpenChange={(open) => {
          if (!open) setRestoreTarget(null);
        }}
        onDone={() => {
          setRestoreTarget(null);
          void load();
        }}
      />
      <UserCharactersDialog
        user={sheetsTarget}
        onOpenChange={(open) => {
          if (!open) setSheetsTarget(null);
        }}
      />
    </>
  );
}
