'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { usePartyAccent } from '@/hooks/use-party-accent';
import { useToast } from '@/hooks/use-toast';
import { currentPathname, loginPath } from '@/lib/routes';

import {
  parseTab,
  tabUrl,
  type ArchiveEntry,
  type ArchiveResponse,
  type Tab,
} from './archive-model';

/**
 * ─── LANDMARK: ARCHIVE PAGE STATE ───────────────────────────────────────────
 * Состояние листов на странице архива: загрузка архива и корзины и действия
 * восстановления/удаления. Вынесено из страницы целиком,
 * чтобы разметка осталась в компонентах, а состояние было одно: иначе
 * счётчики вкладок и списки расходятся.
 *
 * Столы живут в `useArchiveTables` своей системы: страница складывает оба
 * состояния, а системы не знают друг о друге. Архив листов и корзина столов
 * грузятся параллельно — сбой столов не должен ломать вкладку персонажей.
 */
export interface ArchivePageState {
  tab: Tab;
  data: ArchiveResponse | null;
  loading: boolean;
  error: string;
  /** Листы текущей вкладки: архив или корзина. */
  items: ArchiveEntry[];
  /** Системы листов, которым разрешён акцент редакции. */
  accentedSystems: ReadonlySet<string>;
  accentCss: string;
  busyId: string | null;
  selectTab: (next: Tab) => void;
  restore: (entry: ArchiveEntry) => Promise<void>;
  trash: (entry: ArchiveEntry) => Promise<void>;
  purge: (entry: ArchiveEntry) => Promise<void>;
  clearArchive: () => Promise<void>;
  clearTrash: () => Promise<void>;
}

export function useArchivePage(): ArchivePageState {
  const { t } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const { toast } = useToast();
  const router = useRouter();

  const [data, setData] = useState<ArchiveResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('archive');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setTab(parseTab(new URLSearchParams(window.location.search).get('tab')));
  }, []);

  const selectTab = (next: Tab) => {
    setTab(next);
    window.history.replaceState(window.history.state, '', tabUrl(next));
  };

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void fetch('/api/characters/archive', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`archive_load_${res.status}`);
        return (await res.json()) as ArchiveResponse;
      })
      .then((body) => {
        if (!active) return;
        setData(body);
        setError('');
      })
      .catch(() => {
        if (active) setError(t('common.archiveLoadError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, t]);

  const items: ArchiveEntry[] =
    tab === 'trash' ? (data?.trash ?? []) : (data?.archive ?? []);
  const { accentedSystems, accentCss } = usePartyAccent(items);

  const removeFromList = (id: string) => {
    setData((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        archive: previous.archive.filter((item) => item.id !== id),
        trash: previous.trash.filter((item) => item.id !== id),
      };
    });
  };

  const restore = async (entry: ArchiveEntry) => {
    if (busyId) return;
    setBusyId(entry.id);
    try {
      const response = await fetch(
        tab === 'archive'
          ? `/api/characters/${encodeURIComponent(entry.id)}/archive`
          : `/api/characters/${encodeURIComponent(entry.id)}/restore`,
        { method: tab === 'archive' ? 'DELETE' : 'POST' },
      );
      if (!response.ok) throw new Error(`restore_failed_${response.status}`);
      removeFromList(entry.id);
      toast({ title: t('common.characterRestored') });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.restoreFailed'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const trash = async (entry: ArchiveEntry) => {
    if (busyId) return;
    setBusyId(entry.id);
    try {
      const response = await fetch(
        `/api/characters/${encodeURIComponent(entry.id)}`,
        { method: 'DELETE' },
      );
      const body = (await response.json().catch(() => null)) as {
        deletedAt?: string;
        expiresAt?: string;
      } | null;
      if (!response.ok) throw new Error(`trash_failed_${response.status}`);
      setData((previous) =>
        previous
          ? {
              ...previous,
              archive: previous.archive.filter((item) => item.id !== entry.id),
              trash: [
                {
                  ...entry,
                  deletedAt: body?.deletedAt,
                  expiresAt: body?.expiresAt,
                },
                ...previous.trash,
              ],
            }
          : previous,
      );
      toast({
        title: t('common.characterDeleted'),
        description: `${entry.name} ${t('common.characterDeletedDesc')}`,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.trashFailed'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const purge = async (entry: ArchiveEntry) => {
    if (busyId) return;
    setBusyId(entry.id);
    try {
      const response = await fetch(
        `/api/characters/trash/${encodeURIComponent(entry.id)}`,
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(`purge_failed_${response.status}`);
      removeFromList(entry.id);
      toast({ title: t('common.characterPurged') });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.clearTrashFailed'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const clearArchive = async () => {
    try {
      const response = await fetch('/api/characters/archive', {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error(`clear_failed_${response.status}`);
      // Архив переезжает в корзину, поэтому перечитываем обе вкладки:
      // счётчики и срок 14 дней должны появиться без перезагрузки.
      const fresh = await fetch('/api/characters/archive', {
        cache: 'no-store',
      });
      if (fresh.ok) {
        setData((await fresh.json()) as ArchiveResponse);
        return;
      }
      setData((previous) =>
        previous ? { ...previous, archive: [] } : previous,
      );
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.clearArchiveFailed'),
      });
    }
  };

  const clearTrash = async () => {
    try {
      const response = await fetch('/api/characters/trash', {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error(`clear_failed_${response.status}`);
      setData((previous) => (previous ? { ...previous, trash: [] } : previous));
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.clearTrashFailed'),
      });
    }
  };

  return {
    tab,
    data,
    loading,
    error,
    items,
    accentedSystems,
    accentCss,
    busyId,
    selectTab,
    restore,
    trash,
    purge,
    clearArchive,
    clearTrash,
  };
}
