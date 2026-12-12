// src/app/tables/[id]/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';

import {
  Archive,
  CalendarPlus,
  Crown,
  Pencil,
  UserPlus,
  UserRound,
} from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { PageLoader } from '@/components/loader';
import { CharacterAccessDialog } from '@/components/parties/character-access-dialog';
import { DocsPanel } from '@/components/parties/docs-panel';
import { EditTableDialog } from '@/components/parties/edit-table-dialog';
import {
  formatPartySessionDate,
  formatSessionDate,
} from '@/components/parties/format';
import { GRANT_PERMISSION_ROWS } from '@/components/parties/grant-access-fields';
import { InviteDialog } from '@/components/parties/invite-dialog';
import { JournalPanel } from '@/components/parties/journal-panel';
import { MembersPanel } from '@/components/parties/members-panel';
import { PlayerSceneView } from '@/components/parties/player-scene-view';
import { RosterPanel } from '@/components/parties/roster-panel';
import { SceneEditor } from '@/components/parties/scene-editor';
import { SettingsPanel } from '@/components/parties/settings-panel';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { UnavailableState } from '@/components/unavailable-state';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { getGameDefinition } from '@/games/games';
import { pluginEditionLabel } from '@/games/plugin-api';
import { getPluginManifest } from '@/games/plugin-manifests';
import { usePartyPolling } from '@/hooks/use-party-polling';
import { usePartyResource } from '@/hooks/use-party-resource';
import { useToast } from '@/hooks/use-toast';
import { buildMemberGrantsPayload } from '@/lib/parties/grant-selection';
import {
  DEFAULT_TABLE_TAB,
  parseTableTab,
  resolveTableTab,
  type TableTab,
} from '@/lib/parties/table-tab';
import type { PartyRosterView, PartySessionView } from '@/lib/parties/types';
import type { PartyDetailView } from '@/lib/parties/views';
import { currentPathname, loginPath, tablesPath } from '@/lib/routes';

/**
 * Адрес вкладки без шага истории: вкладки — состояние экрана, поэтому
 * `replaceState` (F5 и deep link сохраняют вкладку, «назад» ведёт на прошлую
 * страницу, а не на прошлую вкладку). `session=new` — одноразовый запрос
 * открыть форму сессии; он живёт в адресе только пока форма открыта.
 */
function replaceTableUrl(
  tab: TableTab,
  options: { newSession?: boolean } = {},
): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (tab === DEFAULT_TABLE_TAB) url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  if (options.newSession) url.searchParams.set('session', 'new');
  else url.searchParams.delete('session');
  window.history.replaceState(window.history.state, '', url);
}

/**
 * ─── LANDMARK: TABLE PAGE (/tables/[id]) ──────────────────────────────────
 * Стол для мастера и игрока. Состав вкладок зависит от роли: игрок не видит
 * заметки мастера, а при `playersSeeRoster=false` API и так прячет чужие
 * визитки. Архивный стол открывается только для чтения: действия скрыты,
 * поля недоступны, но содержимое видно.
 *
 * Данные карточки, состава и документов приходят разными запросами и
 * обновляются независимо: правка заметки не должна перезагружать ростер.
 */
export default function TablePage() {
  const { t, tUnsafe, tPlural, language } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const { toast } = useToast();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const tableId = params?.id ?? '';
  const joined = searchParams.get('welcome') === '1';

  const [retryToken, setRetryToken] = useState(0);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [grantsOpen, setGrantsOpen] = useState(false);
  const [npcsOpen, setNpcsOpen] = useState(false);
  // Вкладка адресуема: `?tab=`. После вступления игроку нужнее всего
  // «привязать свой лист», поэтому без явной вкладки открываем персонажей.
  const [tab, setTab] = useState<TableTab>(() => {
    const explicit = searchParams.get('tab');
    if (explicit) return parseTableTab(explicit);
    if (searchParams.get('session') === 'new') return 'journal';
    return searchParams.get('welcome') === '1' ? 'characters' : 'overview';
  });
  // Одноразовый запрос «открыть форму сессии»: deep link и кнопка в шапке.
  // Счётчик различает повторный клик по кнопке, когда панель уже открыта.
  const [newSessionRequest, setNewSessionRequest] = useState(() =>
    searchParams.get('session') === 'new' ? 1 : 0,
  );
  // Идентификатор, а не объект пользователя: контекст отдаёт новый объект на
  // каждом обновлении, и эффект с `[user]` перезапускался бы, отменяя уже
  // полученный ответ (страница навсегда оставалась в загрузке).
  const userId = user?.uid ?? null;

  // Стол опрашивается раз в 4 с с ETag и паузой в фоне: чужая правка видна
  // без F5, но скрытая вкладка не шлёт запросы. `retryToken` — перезагрузка
  // после мутации (сохранение участника, настроек, сессии).
  const partyPoll = usePartyPolling<PartyDetailView & { success: boolean }>(
    Boolean(userId && tableId)
      ? `/api/parties/${encodeURIComponent(tableId)}`
      : null,
    { intervalMs: 4000, refreshKey: retryToken },
  );
  const detail = partyPoll.data;
  const notFound = partyPoll.status === 'not_found';
  const loadFailed = partyPoll.status === 'failed';

  // Недоступная роли вкладка (например, `?tab=notes` у игрока) откатывается на
  // обзор — и в состоянии, и в адресе, иначе F5 снова показал бы пустоту.
  const activeTab: TableTab = resolveTableTab(
    tab,
    detail?.party.role === 'gm',
    detail?.party.settings,
  );
  const canSeeJournal =
    !detail ||
    detail.party.role === 'gm' ||
    detail.party.settings.playersSeeJournal;

  const journal = usePartyResource<{ sessions: PartySessionView[] }>(
    `/api/parties/${tableId}/journal`,
    Boolean(tableId) && activeTab === 'overview' && canSeeJournal,
    4000,
  );

  // Ростер — один ресурс на страницу: из него же берутся имена листов для
  // карточки «Что видит мастер». Отдельный запрос там был вторым GET тех же
  // данных раз в 4 с.
  const roster = usePartyResource<PartyRosterView & { success: boolean }>(
    `/api/parties/${tableId}/characters`,
    Boolean(tableId) &&
      (activeTab === 'overview' || activeTab === 'characters'),
    4000,
  );

  // Мутация меняет и карточку (grantsRev), и ростер: перезапрашиваем оба,
  // иначе снятая или скрытая карточка живёт на экране до следующего тика.
  const reloadTableData = () => {
    setRetryToken((token) => token + 1);
    roster.reload();
  };

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, user, router]);

  useEffect(() => {
    if (!detail || activeTab === tab) return;
    // Только адрес: Tabs уже показывает activeTab, а лишний setState в эффекте
    // дал бы каскадный рендер. Состояние догонит при следующем переключении.
    replaceTableUrl(activeTab);
  }, [detail, activeTab, tab]);

  // Вкладка из адреса — единственный источник при возврате: браузерная
  // «назад»/«вперёд» меняет URL, и экран должен показать то, что в нём.
  useEffect(() => {
    const onPopState = () => {
      setTab(
        parseTableTab(new URLSearchParams(window.location.search).get('tab')),
      );
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const changeTab = (value: string) => {
    const next = parseTableTab(value);
    setTab(next);
    setNewSessionRequest(0);
    replaceTableUrl(next);
  };

  /** «Записать сессию» из шапки: журнал + форма новой сессии. */
  const requestNewSession = () => {
    setTab('journal');
    setNewSessionRequest((token) => token + 1);
    replaceTableUrl('journal', { newSession: true });
  };

  /** Форму закрыли (сохранили или отменили) — запрос больше не нужен. */
  const closeNewSession = () => {
    setNewSessionRequest(0);
    replaceTableUrl(activeTab);
  };

  const isLoading = !detail && !notFound && !loadFailed;

  if (isUserLoading || !user || isLoading) {
    return <PageLoader variant="tables" />;
  }

  if (notFound) {
    return (
      <UnavailableState
        testId="table-not-found"
        title={t('tables.notFoundTitle')}
        description={t('tables.notFoundDesc')}
        backHref={tablesPath()}
        backLabel={t('tables.backToTables')}
      />
    );
  }

  if (loadFailed || !detail) {
    return (
      <UnavailableState
        testId="table-load-error"
        title={t('common.loadErrorTitle')}
        description={t('tables.loadError')}
        actionLabel={t('common.retry')}
        onAction={() => {
          partyPoll.reload();
        }}
        backHref={tablesPath()}
        backLabel={t('tables.backToTables')}
      />
    );
  }

  const { party, members } = detail;
  const isGm = party.role === 'gm';
  const showHandouts = isGm || party.settings.playersSeeHandouts;
  const showJournal = isGm || party.settings.playersSeeJournal;
  const canEdit = isGm && !party.archivedAt;
  const canAttach = !isGm && !party.archivedAt;
  // Быстрый переключатель — только для NPC, которые принадлежат самому
  // мастеру: чужие NPC-гранты (например, из импорта) ему не подчиняются.
  const selfMemberId = members.find((member) => member.self)?.id;
  const npcGrants = isGm
    ? detail.grants.filter(
        (grant) => grant.kind === 'npc' && grant.memberId === selfMemberId,
      )
    : [];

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
    const remaining = detail.grants.filter(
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

  const rosterProps = {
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

  const ownSheetNames = new Map(
    (roster.data?.characters ?? [])
      .filter((entry) => entry.characterName)
      .map((entry) => [entry.characterId, entry.characterName as string]),
  );
  const playerGrantCards = isGm
    ? []
    : detail.grants.map((grant) => ({
        grant,
        name: ownSheetNames.get(grant.characterId) ?? t('parties.untitled'),
        permissions:
          grant.mode === 'sheet'
            ? GRANT_PERMISSION_ROWS.filter(
                (row) => grant.permissions[row.key],
              ).map((row) => t(row.label))
            : [],
      }));

  const RoleIcon = isGm ? Crown : UserRound;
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
  const sessionLabel = party.lastSessionAt
    ? formatPartySessionDate(party.lastSessionAt, language)
    : t('parties.noSessions');

  const sessions = [...(journal.data?.sessions ?? [])].sort((left, right) =>
    right.date.localeCompare(left.date),
  );
  const latest = sessions[0];

  return (
    <AppFrame width="standard" header={{ backAllowHome: true }}>
      {joined && (
        <Alert variant="success" className="mb-4" data-testid="table-welcome">
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>{t('tables.joinSuccess')}</span>
            {canAttach && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setGrantsOpen(true)}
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
              <Button
                variant="outline"
                onClick={requestNewSession}
                data-testid="table-record-session"
              >
                <CalendarPlus aria-hidden className="mr-2 h-4 w-4" />
                {t('parties.recordSession')}
              </Button>
              <Button
                variant="outline"
                onClick={() => setEditOpen(true)}
                data-testid="table-edit"
              >
                <Pencil aria-hidden className="mr-2 h-4 w-4" />
                {t('parties.editTable')}
              </Button>
              <Button
                onClick={() => setInviteOpen(true)}
                data-testid="table-invite"
              >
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

      <Tabs value={activeTab} onValueChange={changeTab} className="w-full">
        <TabsList
          aria-label={party.name}
          className="bg-muted mb-4 h-auto w-full flex-wrap justify-start p-1"
        >
          <TabsTrigger value="overview" data-testid="tab-overview">
            {t('parties.tabsOverview')}
          </TabsTrigger>
          <TabsTrigger value="characters" data-testid="tab-characters">
            {t('parties.tabsCharacters')}
          </TabsTrigger>
          {isGm && (
            <TabsTrigger value="notes" data-testid="tab-notes">
              {t('parties.tabsNotes')}
            </TabsTrigger>
          )}
          {showHandouts && (
            <TabsTrigger value="handouts" data-testid="tab-handouts">
              {t('parties.tabsHandouts')}
            </TabsTrigger>
          )}
          {showJournal && (
            <TabsTrigger value="journal" data-testid="tab-journal">
              {t('parties.tabsJournal')}
            </TabsTrigger>
          )}
          <TabsTrigger value="scenes" data-testid="tab-scenes">
            {t('parties.tabsScenes')}
          </TabsTrigger>
          <TabsTrigger value="members" data-testid="tab-members">
            {t('parties.tabsMembers')}
          </TabsTrigger>
          {isGm && (
            <TabsTrigger value="settings" data-testid="tab-settings">
              {t('parties.tabsSettings')}
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="overview">
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle>{t('parties.tabsCharacters')}</CardTitle>
                  <CardDescription>
                    {tPlural('parties.characterCount', party.grantCount)}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <RosterPanel {...rosterProps} />
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              {!isGm && (
                <Card data-testid="what-gm-sees-card">
                  <CardHeader>
                    <CardTitle className="text-base">
                      {t('parties.whatGmSees')}
                    </CardTitle>
                    <CardDescription>
                      {t('parties.whatGmSeesHint')}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {playerGrantCards.length === 0 ? (
                      <p className="text-muted-foreground text-sm">
                        {t('parties.whatGmSeesEmpty')}
                      </p>
                    ) : (
                      playerGrantCards.map(({ grant, name, permissions }) => (
                        <div
                          key={grant.id}
                          className="border-border rounded-md border p-2 text-sm"
                          data-testid="what-gm-sees-grant"
                        >
                          <p className="font-medium">{name}</p>
                          <p className="text-muted-foreground text-xs">
                            {grant.mode === 'summary'
                              ? t('parties.accessModeSummary')
                              : t('parties.accessModeSheet')}
                          </p>
                          {permissions.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {permissions.map((label) => (
                                <Badge
                                  key={label}
                                  variant="outline"
                                  className="text-[11px]"
                                >
                                  {label}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              )}

              {showJournal && (
                <Card data-testid="latest-session-card">
                  <CardHeader>
                    <CardTitle className="text-base">
                      {t('parties.latestSession')}
                    </CardTitle>
                    <CardDescription>
                      {t('parties.lastSession')}: {sessionLabel}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {journal.loading ? (
                      <Skeleton className="h-16 w-full rounded-md" />
                    ) : latest ? (
                      <>
                        <p className="text-sm font-medium">{latest.title}</p>
                        <p className="text-muted-foreground text-xs">
                          {formatSessionDate(latest.date, language)}
                        </p>
                        {latest.recap && (
                          <p className="text-muted-foreground line-clamp-4 text-sm whitespace-pre-wrap">
                            {latest.recap}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-muted-foreground text-sm">
                        {t('parties.journalEmptyTitle')}
                      </p>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => changeTab('journal')}
                    >
                      {t('parties.tabsJournal')} →
                    </Button>
                  </CardContent>
                </Card>
              )}

              <Card data-testid="overview-members-card">
                <CardHeader>
                  <CardTitle className="text-base">
                    {t('parties.membersShort')}
                  </CardTitle>
                  <CardDescription>
                    {tPlural('parties.memberCount', party.memberCount)}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <ul className="space-y-1">
                    {members.slice(0, 6).map((member) => (
                      <li
                        key={member.id}
                        className="flex items-center gap-2 text-sm"
                      >
                        <span className="font-medium">
                          {member.displayName}
                        </span>
                        <Badge
                          variant={
                            member.role === 'gm' ? 'default' : 'secondary'
                          }
                        >
                          {member.role === 'gm'
                            ? t('parties.roleGm')
                            : t('parties.rolePlayer')}
                        </Badge>
                        {member.self && (
                          <Badge variant="outline">{t('parties.you')}</Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => changeTab('members')}
                  >
                    {t('parties.tabsMembers')} →
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="characters">
          <RosterPanel {...rosterProps} />
        </TabsContent>

        {isGm && (
          <TabsContent value="notes">
            <DocsPanel partyId={party.id} canEdit={canEdit} variant="notes" />
          </TabsContent>
        )}

        <TabsContent value="handouts">
          <DocsPanel
            partyId={party.id}
            canEdit={canEdit}
            variant="shared"
            members={members}
          />
        </TabsContent>

        <TabsContent value="journal">
          <JournalPanel
            partyId={party.id}
            canEdit={canEdit}
            members={members}
            openNew={newSessionRequest > 0}
            onNewClosed={closeNewSession}
            onSaved={() => setRetryToken((token) => token + 1)}
          />
        </TabsContent>

        <TabsContent value="scenes">
          {isGm ? (
            <SceneEditor
              partyId={party.id}
              archived={Boolean(party.archivedAt)}
            />
          ) : (
            <PlayerSceneView partyId={party.id} />
          )}
        </TabsContent>
        <TabsContent value="members">
          <MembersPanel
            party={party}
            members={members}
            canEdit={canEdit}
            canManageMembers={isGm}
            canLeave={!isGm}
            onPartyUpdated={(updated) =>
              partyPoll.setData((current) =>
                current ? { ...current, party: updated } : current,
              )
            }
            onMembersChanged={reloadTableData}
          />
        </TabsContent>

        <TabsContent value="settings">
          <SettingsPanel
            party={party}
            canEdit={isGm}
            onPartyUpdated={(updated) =>
              partyPoll.setData((current) =>
                current ? { ...current, party: updated } : current,
              )
            }
          />
        </TabsContent>
      </Tabs>

      {canEdit && editOpen && (
        <EditTableDialog
          party={party}
          open
          onOpenChange={setEditOpen}
          onSaved={(updated) =>
            partyPoll.setData((current) =>
              current ? { ...current, party: updated } : current,
            )
          }
        />
      )}

      {canEdit && (
        <InviteDialog
          party={party}
          members={members}
          open={inviteOpen}
          onOpenChange={setInviteOpen}
          onSettingsChanged={(updated) =>
            partyPoll.setData((current) =>
              current ? { ...current, party: updated } : current,
            )
          }
        />
      )}

      {canEdit && npcsOpen && (
        <CharacterAccessDialog
          audience="gm"
          party={party}
          grants={detail.grants}
          defaults={party.settings.defaultGrant}
          members={members}
          open
          onOpenChange={setNpcsOpen}
          onSaved={reloadTableData}
        />
      )}

      {canAttach && grantsOpen && (
        <CharacterAccessDialog
          audience="player"
          party={party}
          grants={detail.grants}
          defaults={party.settings.defaultGrant}
          members={members}
          open
          onOpenChange={setGrantsOpen}
          onSaved={reloadTableData}
        />
      )}
    </AppFrame>
  );
}
