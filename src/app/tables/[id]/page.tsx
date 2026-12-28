// src/app/tables/[id]/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';

import { AppFrame } from '@/components/layout/app-frame';
import { PageLoader } from '@/components/loader';
import { DisplayLinkBox } from '@/components/parties/display-link-box';
import { useTableData } from '@/components/tables/data/use-table-data';
import {
  HandoutsSection,
  NotesSection,
} from '@/components/tables/docs-section';
import { JournalSection } from '@/components/tables/journal-section';
import { MembersSection } from '@/components/tables/members-section';
import { OverviewSection } from '@/components/tables/overview-section';
import {
  RosterSection,
  type RosterPanelProps,
} from '@/components/tables/roster-section';
import { ScenesSection } from '@/components/tables/scenes-section';
import { SettingsSection } from '@/components/tables/settings-section';
import { TableDialogs } from '@/components/tables/table-dialogs';
import { TableHeader } from '@/components/tables/table-header';
import { TableTabsNav } from '@/components/tables/table-tabs';
import {
  deriveTableAccess,
  useActiveTabUrlSync,
  useTablePage,
} from '@/components/tables/use-table-page';
import { Tabs } from '@/components/ui/tabs';
import { UnavailableState } from '@/components/unavailable-state';
import { useTranslation } from '@/context/language-context';
import { getGameDefinition } from '@/games/games';
import { pluginEditionLabel } from '@/games/plugin-api';
import { getPluginManifest } from '@/games/plugin-manifests';
import { useToast } from '@/hooks/use-toast';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import { buildMemberGrantsPayload, type PartyView } from '@/lib/parties/shared';
import { tablesPath } from '@/lib/routes';

/**
 * ─── LANDMARK: TABLE PAGE (/tables/[id]) ──────────────────────────────────
 * Стол для мастера и игрока. Состав вкладок зависит от роли: игрок не видит
 * заметки мастера, а при `playersSeeRoster=false` API и так прячет чужие
 * визитки. Архивный стол открывается только для чтения: действия скрыты,
 * поля недоступны, но содержимое видно.
 *
 * Страница только собирает экран: навигация и права — в `useTablePage`,
 * данные — в `useTableData`, разметка вкладок — в секциях. Данные карточки,
 * состава и документов приходят разными запросами и обновляются независимо:
 * правка заметки не должна перезагружать ростер.
 *
 * «Экран стола» (`DisplayLinkBox`) стоит здесь, под полосой вкладок, и виден
 * на всех вкладках, а не только в «Сценах»: ссылка относится к столу
 * целиком. Мастер видит управление ссылкой (на архивном столе и телефоне —
 * read-only), игрок — только активную ссылку с копированием/открытием.
 */
export default function TablePage() {
  const { t, tUnsafe, language } = useTranslation();
  const { toast } = useToast();
  const params = useParams<{ id: string }>();
  const tableId = params?.id ?? '';
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [grantsOpen, setGrantsOpen] = useState(false);
  const [npcsOpen, setNpcsOpen] = useState(false);

  const page = useTablePage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isSmallScreen } = useViewportFlags();
  const { detail, journal, roster, activeTab, reloadTableData } = useTableData(
    tableId,
    page.tab,
    Boolean(page.userId),
  );
  useActiveTabUrlSync(page.tab, activeTab, Boolean(detail.data));
  const detailRole = detail.data?.party.role;
  // Старые глубокие ссылки вкладки «Сцены» переводятся в мастерскую. Явный
  // legacy-режим остаётся только переходным тестовым мостиком и в плане
  // удаляется вместе со старым редактором.
  useEffect(() => {
    if (detailRole !== 'gm' || searchParams.get('legacy') === '1') return;
    if (searchParams.get('tab') !== 'scenes') return;
    const scene = searchParams.get('scene');
    const chapter = searchParams.get('chapter');
    const location = searchParams.get('location');
    const sceneView = searchParams.get('sceneView');
    const locationView =
      searchParams.get('locationView') === '1' ? location : null;
    if (!scene && !chapter && !location && !sceneView && !locationView) return;
    const next = new URLSearchParams({ mode: 'edit' });
    if (sceneView) next.set('sceneView', sceneView);
    if (locationView) next.set('locationView', locationView);
    if (scene) next.set('scene', scene);
    if (chapter) next.set('chapter', chapter);
    if (location) next.set('location', location);
    router.replace(`/tables/${tableId}/gm?${next.toString()}`);
  }, [detailRole, router, searchParams, tableId]);

  const detailData = detail.data;
  // Загрузка — это не ошибка: без этого условия пустой ответ на первом тике
  // показал бы экран «не удалось загрузить» вместо загрузчика.
  const isLoading =
    !detailData && detail.status !== 'not_found' && detail.status !== 'failed';

  if (page.isUserLoading || !page.userId || isLoading) {
    return <PageLoader variant="tables" />;
  }

  // 404 — отдельный экран: «стол не найден» не должен выглядеть как ошибка
  // загрузки, а 401 уже уводит на вход внутри ресурса.
  if (detail.notFound) {
    return (
      <UnavailableState
        testId="table-not-found"
        layout="shell"
        title={t('tables.notFoundTitle')}
        description={t('tables.notFoundDesc')}
        backHref={tablesPath()}
        backLabel={t('tables.backToTables')}
      />
    );
  }

  if (detail.status === 'failed' || !detailData) {
    return (
      <UnavailableState
        testId="table-load-error"
        layout="shell"
        title={t('common.loadErrorTitle')}
        description={t('tables.loadError')}
        actionLabel={t('common.retry')}
        onAction={detail.reload}
        backHref={tablesPath()}
        backLabel={t('tables.backToTables')}
      />
    );
  }

  const { party, members, grants } = detailData;
  const access = deriveTableAccess(detailData);
  const { isGm, showHandouts, showJournal, canEdit, canAttach, npcGrants } =
    access;

  // Быстрое «показать/скрыть NPC»: тот же полный список, что у диалога,
  // с одним изменённым флагом. Игроки перестают видеть карточку сразу.
  const toggleNpcVisibility = async (
    characterId: string,
    visibleToPlayers: boolean,
  ) => {
    const payload = npcGrants.map((grant) => ({
      characterId: grant.characterId,
      mode: grant.mode,
      permissions: grant.permissions,
      visibleToPlayers:
        grant.characterId === characterId
          ? visibleToPlayers
          : grant.visibleToPlayers,
    }));
    const response = await fetch(`/api/parties/${party.id}/npcs`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'if-match': `"${party.grantsRev}"`,
      },
      body: JSON.stringify({ npcs: payload }),
    });
    if (!response.ok) {
      toast({
        title: t('common.error'),
        description: t('parties.npcFailed'),
        variant: 'destructive',
      });
      return;
    }
    reloadTableData();
  };

  // Снять свой лист со стола: `PUT /grants` принимает полный список, поэтому
  // отправляем все остальные гранты как есть, чтобы не сбросить доступ к ним.
  const removeOwnCharacter = async (characterId: string): Promise<boolean> => {
    const remaining = detailData.grants.filter(
      (grant) => grant.characterId !== characterId,
    );
    const payload = buildMemberGrantsPayload(
      remaining.map((grant) => grant.characterId),
      remaining.map((grant) => ({
        characterId: grant.characterId,
        mode: grant.mode,
        permissions: grant.permissions,
      })),
    );
    try {
      const response = await fetch(`/api/parties/${party.id}/grants`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'if-match': `"${party.grantsRev}"`,
        },
        body: JSON.stringify({ grants: payload }),
      });
      if (response.status === 409) {
        const body = (await response.json().catch(() => null)) as {
          reason?: string;
        } | null;
        toast({
          title: t('common.error'),
          description:
            body?.reason === 'grants_conflict'
              ? t('parties.detachConflict')
              : t('parties.detachFailed'),
          variant: 'destructive',
        });
        // Чужую правку не перезаписываем: перечитываем карточку, чтобы
        // пользователь увидел свежий grantsRev и смог повторить действие.
        reloadTableData();
        return false;
      }
      if (!response.ok) throw new Error(`detach_${response.status}`);
      toast({ title: t('parties.detachSuccess') });
      reloadTableData();
      return true;
    } catch {
      toast({
        title: t('common.error'),
        description: t('parties.detachFailed'),
        variant: 'destructive',
      });
      return false;
    }
  };

  const rosterProps: RosterPanelProps = {
    partyId: party.id,
    members,
    roster,
    canAttach,
    onAddCharacter: () => setGrantsOpen(true),
    canManageNpcs: canEdit,
    onManageNpcs: () => setNpcsOpen(true),
    npcGrants,
    onToggleNpcVisibility: (characterId: string, visible: boolean) =>
      void toggleNpcVisibility(characterId, visible),
    onRemoveCharacter: removeOwnCharacter,
  };

  const updateParty = (updated: PartyView) => {
    detail.setData((current) =>
      current ? { ...current, party: updated } : current,
    );
  };

  const manifest = getPluginManifest(party.systemId);
  const gameDefinition = manifest
    ? getGameDefinition(manifest.gameId)
    : undefined;
  const editionLabel = manifest
    ? pluginEditionLabel(manifest, language, tUnsafe)
    : undefined;
  const gameLabel = gameDefinition
    ? tUnsafe(gameDefinition.nameKey)
    : undefined;

  return (
    // Явную цель стрелки не задаём: в тёплом сценарии она ведёт по истории
    // (дашборд, архив, вкладка стола), а на холодном входе — к списку столов
    // по `parentRoute`.
    <AppFrame width="standard" header={{}}>
      <TableHeader
        joined={page.joined}
        canAttach={canAttach}
        onAddCharacter={() => setGrantsOpen(true)}
        party={party}
        isGm={isGm}
        canEdit={canEdit}
        gameLabel={gameLabel}
        editionLabel={editionLabel}
        onRecordSession={page.requestNewSession}
        onEdit={() => setEditOpen(true)}
        onInvite={() => setInviteOpen(true)}
      />

      <Tabs value={activeTab} onValueChange={page.changeTab} className="w-full">
        <TableTabsNav
          partyName={party.name}
          isGm={isGm}
          showHandouts={showHandouts}
          showJournal={showJournal}
        />

        <DisplayLinkBox
          partyId={party.id}
          audience={isGm ? 'gm' : 'player'}
          readOnly={!canEdit || isSmallScreen}
          className="mb-4"
        />

        <OverviewSection
          party={party}
          members={members}
          grants={grants}
          isGm={isGm}
          showJournal={showJournal}
          journal={journal}
          rosterProps={rosterProps}
          onChangeTab={page.changeTab}
        />

        <RosterSection rosterProps={rosterProps} />

        {isGm && (
          <NotesSection partyId={party.id} canEdit={canEdit} isGm={isGm} />
        )}

        <HandoutsSection
          partyId={party.id}
          canEdit={canEdit}
          members={members}
          isGm={isGm}
        />

        <JournalSection
          partyId={party.id}
          canEdit={canEdit}
          members={members}
          openNew={page.newSessionRequest > 0}
          onNewClosed={() => page.closeNewSession(activeTab)}
          onSaved={detail.reload}
        />

        <ScenesSection
          partyId={party.id}
          isGm={isGm}
          archived={Boolean(party.archivedAt)}
        />

        <MembersSection
          party={party}
          members={members}
          canEdit={canEdit}
          isGm={isGm}
          onPartyUpdated={updateParty}
          onMembersChanged={reloadTableData}
        />

        <SettingsSection
          party={party}
          isGm={isGm}
          onPartyUpdated={updateParty}
        />
      </Tabs>

      <TableDialogs
        party={party}
        members={members}
        grants={grants}
        canEdit={canEdit}
        canAttach={canAttach}
        editOpen={editOpen}
        onEditOpenChange={setEditOpen}
        inviteOpen={inviteOpen}
        onInviteOpenChange={setInviteOpen}
        npcsOpen={npcsOpen}
        onNpcsOpenChange={setNpcsOpen}
        grantsOpen={grantsOpen}
        onGrantsOpenChange={setGrantsOpen}
        onPartyUpdated={updateParty}
        onReload={reloadTableData}
      />
    </AppFrame>
  );
}
