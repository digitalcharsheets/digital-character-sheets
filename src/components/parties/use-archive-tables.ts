'use client';

import { useEffect, useMemo, useState } from 'react';

import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { usePartyAccent } from '@/hooks/use-party-accent';
import { usePartyList, type PartyListState } from '@/hooks/use-party-list';
import { useToast } from '@/hooks/use-toast';
import type { PartyView } from '@/lib/parties/shared';

/** Стол в корзине: срок хранения тот же, что у листов. */
export interface PartyTrashEntry {
  partyId: string;
  name: string;
  deletedAt: string;
  expiresAt: string;
  /** Данные для той же `PartyCard`, что на главной. */
  systemId: string | null;
  memberCount: number;
  grantCount: number;
}

export interface ArchiveTablesState {
  parties: PartyListState;
  archivedParties: PartyView[];
  accentedSystems: ReadonlySet<string>;
  accentCss: string;
  partyTrash: PartyTrashEntry[];
  busyPartyId: string | null;
  busyTrashPartyId: string | null;
  trashTarget: PartyView | null;
  requestTrashParty: (party: PartyView) => void;
  closeTrashParty: () => void;
  restoreParty: (party: PartyView) => Promise<void>;
  trashParty: (party: PartyView) => Promise<void>;
  restoreTrashParty: (entry: PartyTrashEntry) => Promise<void>;
  purgeTrashParty: (entry: PartyTrashEntry) => Promise<void>;
  clearArchive: () => Promise<void>;
  clearTrash: () => Promise<void>;
  refreshTrash: () => Promise<void>;
}

/**
 * ─── LANDMARK: ARCHIVE TABLES ───────────────────────────────────────────────
 * Вкладка «Столы» и корзина столов: список архивных столов, перенос в корзину
 * и восстановление. Живёт в системе столов, потому что работает с
 * `/api/parties/**`; страница архива только складывает её с листами.
 *
 * Восстановленный/удалённый стол убираем локально: повторный fetch
 * перезагрузил бы обе вкладки и сбросил позицию, а нужно убрать карточку.
 */
export function useArchiveTables(): ArchiveTablesState {
  const { t } = useTranslation();
  const { user } = useLocalAuth();
  const { toast } = useToast();

  const parties = usePartyList(Boolean(user), true);
  const [busyPartyId, setBusyPartyId] = useState<string | null>(null);
  const [trashTarget, setTrashTarget] = useState<PartyView | null>(null);
  const [removedPartyIds, setRemovedPartyIds] = useState<string[]>([]);
  const [partyTrash, setPartyTrash] = useState<PartyTrashEntry[]>([]);
  const [busyTrashPartyId, setBusyTrashPartyId] = useState<string | null>(null);

  const archivedParties = useMemo(
    () =>
      parties.parties.filter((party) => !removedPartyIds.includes(party.id)),
    [parties.parties, removedPartyIds],
  );
  const accentEntries = useMemo(
    () => [...archivedParties, ...partyTrash],
    [archivedParties, partyTrash],
  );
  const { accentedSystems, accentCss } = usePartyAccent(accentEntries);

  const removeParty = (id: string) => {
    setRemovedPartyIds((previous) =>
      previous.includes(id) ? previous : [...previous, id],
    );
  };

  const readTrash = async () => {
    const response = await fetch('/api/parties/trash', { cache: 'no-store' });
    if (!response.ok) throw new Error(`party_trash_load_${response.status}`);
    const body = (await response.json()) as { parties?: PartyTrashEntry[] };
    setPartyTrash(body.parties ?? []);
  };

  const restoreParty = async (party: PartyView) => {
    if (busyPartyId) return;
    setBusyPartyId(party.id);
    try {
      const response = await fetch(
        `/api/parties/${encodeURIComponent(party.id)}/restore`,
        { method: 'POST' },
      );
      if (!response.ok) throw new Error(`party_restore_${response.status}`);
      removeParty(party.id);
      toast({
        title: t('common.archiveTableRestored'),
        description: party.name,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.archiveTableRestoreFailed'),
      });
    } finally {
      setBusyPartyId(null);
    }
  };

  const trashParty = async (party: PartyView) => {
    if (busyPartyId) return;
    setBusyPartyId(party.id);
    try {
      const response = await fetch(
        `/api/parties/${encodeURIComponent(party.id)}`,
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(`party_trash_${response.status}`);
      removeParty(party.id);
      await readTrash();
      toast({
        title: t('common.archiveTableDeleted'),
        description: party.name,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.archiveTableDeleteFailed'),
      });
    } finally {
      setBusyPartyId(null);
      setTrashTarget(null);
    }
  };

  const restoreTrashParty = async (entry: PartyTrashEntry) => {
    if (busyTrashPartyId) return;
    setBusyTrashPartyId(entry.partyId);
    try {
      const response = await fetch(
        `/api/parties/trash/${encodeURIComponent(entry.partyId)}/restore`,
        { method: 'POST' },
      );
      if (!response.ok)
        throw new Error(`party_trash_restore_${response.status}`);
      setPartyTrash((previous) =>
        previous.filter((item) => item.partyId !== entry.partyId),
      );
      toast({
        title: t('common.archiveTableRestored'),
        description: entry.name,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.archiveTableRestoreFailed'),
      });
    } finally {
      setBusyTrashPartyId(null);
    }
  };

  const purgeTrashParty = async (entry: PartyTrashEntry) => {
    if (busyTrashPartyId) return;
    setBusyTrashPartyId(entry.partyId);
    try {
      const response = await fetch(
        `/api/parties/trash/${encodeURIComponent(entry.partyId)}`,
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(`party_purge_${response.status}`);
      setPartyTrash((previous) =>
        previous.filter((item) => item.partyId !== entry.partyId),
      );
      toast({ title: t('common.tablePurged'), description: entry.name });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.clearTrashFailed'),
      });
    } finally {
      setBusyTrashPartyId(null);
    }
  };

  const clearArchive = async () => {
    // Убираем только свои архивные столы: вкладка показывает и чужие, но
    // сервер очистит лишь те, где человек владелец.
    const ownedIds = archivedParties
      .filter((party) => party.role === 'gm')
      .map((party) => party.id);
    try {
      const response = await fetch('/api/parties/archive', {
        method: 'DELETE',
      });
      if (!response.ok)
        throw new Error(`party_archive_clear_${response.status}`);
      setRemovedPartyIds((previous) => [
        ...new Set([...previous, ...ownedIds]),
      ]);
      await readTrash();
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
      const response = await fetch('/api/parties/trash', { method: 'DELETE' });
      if (!response.ok) throw new Error(`party_trash_clear_${response.status}`);
      setPartyTrash([]);
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.clearTrashFailed'),
      });
    }
  };

  // Корзина грузится параллельно с листами: вкладки не должны ждать друг
  // друга, а сбой столов не ломает вкладку листов.
  useEffect(() => {
    if (!user) return;
    let active = true;
    void fetch('/api/parties/trash', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(`party_trash_load_${response.status}`);
        return (await response.json()) as { parties?: PartyTrashEntry[] };
      })
      .then((body) => {
        if (active) setPartyTrash(body.parties ?? []);
      })
      .catch(() => {
        if (active) setPartyTrash([]);
      });
    return () => {
      active = false;
    };
  }, [user]);

  return {
    parties,
    archivedParties,
    accentedSystems,
    accentCss,
    partyTrash,
    busyPartyId,
    busyTrashPartyId,
    trashTarget,
    requestTrashParty: (party) => setTrashTarget(party),
    closeTrashParty: () => setTrashTarget(null),
    restoreParty,
    trashParty,
    restoreTrashParty,
    purgeTrashParty,
    clearArchive,
    clearTrash,
    refreshTrash: readTrash,
  };
}
