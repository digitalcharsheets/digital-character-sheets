'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import { PageLoader } from '@/components/loader';
import { useSceneSession } from '@/components/scene/use-scene-session';
import type { PartyDetailResponse } from '@/components/tables/data/use-table-data';
import { useTableResource } from '@/components/tables/data/use-table-resource';
import { UnavailableState } from '@/components/unavailable-state';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { useToast } from '@/hooks/use-toast';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import {
  PARTY_TOPICS,
  partyEventsPath,
  sceneTopic,
} from '@/lib/parties/shared';
import {
  currentPathname,
  loginPath,
  tablePath,
  tablesPath,
} from '@/lib/routes';

import { replaceGmQuery } from './gm-query';
import { GmRunWorkspaceWithSession } from './gm-run-screen';
import { GmWorkspaceEdit } from './gm-workspace-edit';

export type GmWorkspaceMode = 'run' | 'edit';

/**
 * ─── LANDMARK: GM WORKSPACE SCREEN ────────────────────────────────────────
 * Вход в мастерскую: проверка сессии, стола, роли и архива, затем один
 * `useSceneSession` на оба режима. Ведение и редактирование — тонкие
 * потребители этого сеанса; смена режима сначала ждёт PATCH, затем меняет
 * `mode` в state и URL, не перезагружая страницу.
 *
 * Проверка доступа и раньше жила в экране ведения; теперь это оболочка
 * мастерской, поэтому `/gm` и `/run` (редирект) ведут в один и тот же
 * защищённый вход.
 */
export function GmWorkspaceScreen({
  tableId,
  initialSceneId = null,
  initialMode = 'run',
  initialLocationId = null,
  initialChapterId = null,
  initialSceneViewId = null,
  initialLocationViewId = null,
}: {
  tableId: string;
  initialSceneId?: string | null;
  initialMode?: GmWorkspaceMode;
  initialLocationId?: string | null;
  initialChapterId?: string | null;
  initialSceneViewId?: string | null;
  initialLocationViewId?: string | null;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const { user, isUserLoading } = useLocalAuth();
  const userId = user?.uid ?? null;

  useEffect(() => {
    if (!isUserLoading && !userId) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, router, userId]);

  const detail = useTableResource<PartyDetailResponse>(
    `/api/parties/${encodeURIComponent(tableId)}`,
    Boolean(userId) && Boolean(tableId),
    0,
    {
      streamUrl: partyEventsPath(tableId),
      topics: [PARTY_TOPICS.meta, PARTY_TOPICS.journal],
    },
  );

  const loading =
    isUserLoading ||
    !userId ||
    (!detail.data &&
      detail.status !== 'not_found' &&
      detail.status !== 'failed' &&
      detail.status !== 'forbidden');

  if (loading) return <PageLoader variant="tables" />;

  if (detail.notFound) {
    return (
      <UnavailableState
        testId="gm-run-not-found"
        layout="shell"
        title={t('tables.notFoundTitle')}
        description={t('tables.notFoundDesc')}
        backHref={tablesPath()}
        backLabel={t('tables.backToTables')}
      />
    );
  }

  if (detail.status === 'forbidden' || detail.data?.party.role !== 'gm') {
    return (
      <UnavailableState
        testId="gm-run-forbidden"
        layout="shell"
        title={t('scenes.runForbiddenTitle')}
        description={t('scenes.runForbiddenDesc')}
        backHref={tablePath(tableId)}
        backLabel={t('scenes.runBackToTable')}
      />
    );
  }

  if (detail.status === 'failed' || !detail.data) {
    return (
      <UnavailableState
        testId="gm-run-load-error"
        layout="shell"
        title={t('common.loadErrorTitle')}
        description={t('tables.loadError')}
        actionLabel={t('common.retry')}
        onAction={detail.reload}
        backHref={tablePath(tableId)}
        backLabel={t('scenes.runBackToTable')}
      />
    );
  }

  if (detail.data.party.archivedAt) {
    return (
      <UnavailableState
        testId="gm-run-archived"
        layout="shell"
        title={t('scenes.runArchivedTitle')}
        description={t('scenes.runArchivedDesc')}
        backHref={tablePath(tableId)}
        backLabel={t('scenes.runBackToTable')}
      />
    );
  }

  return (
    <GmWorkspace
      partyId={detail.data.party.id}
      initialSceneId={initialSceneId}
      initialMode={initialMode}
      initialLocationId={initialLocationId}
      initialChapterId={initialChapterId}
      initialSceneViewId={initialSceneViewId}
      initialLocationViewId={initialLocationViewId}
    />
  );
}

function GmWorkspace({
  partyId,
  initialSceneId,
  initialMode,
  initialLocationId,
  initialChapterId,
  initialSceneViewId,
  initialLocationViewId,
}: {
  partyId: string;
  initialSceneId: string | null;
  initialMode: GmWorkspaceMode;
  initialLocationId: string | null;
  initialChapterId: string | null;
  initialSceneViewId: string | null;
  initialLocationViewId: string | null;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { isSmallScreen } = useViewportFlags();
  const readOnly = isSmallScreen;
  const [mode, setMode] = useState<GmWorkspaceMode>(() =>
    isSmallScreen ? 'run' : initialMode,
  );

  const phoneEditNoticeRef = useRef(false);
  useEffect(() => {
    if (!isSmallScreen || phoneEditNoticeRef.current) return;
    if (initialMode !== 'edit' && mode !== 'edit') return;
    phoneEditNoticeRef.current = true;
    setMode('run');
    replaceGmQuery({ mode: null });
    toast({ title: t('scenes.mobileReadOnly') });
  }, [initialMode, isSmallScreen, mode, t, toast]);

  const onActiveError = useCallback(() => {
    toast({
      variant: 'destructive',
      title: t(
        mode === 'edit' ? 'scenes.saveError' : 'scenes.runActivateError',
      ),
    });
  }, [mode, t, toast]);

  const session = useSceneSession({
    partyId,
    mode,
    readOnly,
    initialSceneId,
    onActiveError,
    live: {
      streamUrl: partyEventsPath(partyId),
      scenesTopic: PARTY_TOPICS.scenes,
      sceneTopic,
    },
  });

  // Сцена — часть адреса в обоих режимах: дерево редактирования меняет тот
  // же сеанс, что и ведение, поэтому URL обновляется здесь, а не в модели.
  useEffect(() => {
    if (!session.list) return;
    replaceGmQuery({ scene: session.sceneId });
  }, [session.list, session.sceneId]);

  const switchMode = useCallback(
    async (next: GmWorkspaceMode) => {
      if (next === mode || (isSmallScreen && next === 'edit')) return;
      if (!(await session.flushSave())) return;
      setMode(next);
      replaceGmQuery({ mode: next === 'edit' ? 'edit' : null });
    },
    [isSmallScreen, mode, session],
  );

  if (mode === 'edit') {
    return (
      <GmWorkspaceEdit
        session={session}
        partyId={partyId}
        initialLocationId={initialLocationId}
        initialChapterId={initialChapterId}
        initialSceneViewId={initialSceneViewId}
        initialLocationViewId={initialLocationViewId}
        onModeChange={switchMode}
      />
    );
  }

  return (
    <GmRunWorkspaceWithSession
      session={session}
      partyId={partyId}
      readOnly={readOnly}
      onModeChange={switchMode}
    />
  );
}
