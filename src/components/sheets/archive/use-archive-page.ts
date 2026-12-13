'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { useToast } from '@/hooks/use-toast';
import { currentPathname, loginPath } from '@/lib/routes';

import {
  parseTab,
  tabUrl,
  type ArchiveEntry,
  type ArchiveResponse,
  type CharacterTab,
  type Tab,
} from './archive-model';

/**
 * ─── LANDMARK: ARCHIVE PAGE STATE ───────────────────────────────────────────
 * Состояние листов на странице архива: загрузка архива и корзины, действия
 * восстановления/удаления и подтверждения. Вынесено из страницы целиком,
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
  busyId: string | null;
  confirm: CharacterTab | null;
  selectTab: (next: Tab) => void;
  requestClear: (next: CharacterTab) => void;
  closeClear: () => void;
  restore: (entry: ArchiveEntry) => Promise<void>;
  trash: (entry: ArchiveEntry) => Promise<void>;
  purge: (entry: ArchiveEntry) => Promise<void>;
  clear: (which: CharacterTab) => Promise<void>;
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
  const [confirm, setConfirm] = useState<CharacterTab | null>(null);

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

  const clear = async (which: CharacterTab) => {
    try {
      const response = await fetch(
        which === 'archive'
          ? '/api/characters/archive'
          : '/api/characters/trash',
        { method: 'DELETE' },
      );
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
        previous
          ? {
              ...previous,
              archive: which === 'archive' ? [] : previous.archive,
              trash: which === 'trash' ? [] : previous.trash,
            }
          : previous,
      );
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description:
          which === 'archive'
            ? t('common.clearArchiveFailed')
            : t('common.clearTrashFailed'),
      });
    } finally {
      setConfirm(null);
    }
  };

  return {
    tab,
    data,
    loading,
    error,
    items,
    busyId,
    confirm,
    selectTab,
    requestClear: (next) => setConfirm(next),
    closeClear: () => setConfirm(null),
    restore,
    trash,
    purge,
    clear,
  };
}
