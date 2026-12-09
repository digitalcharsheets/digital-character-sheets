// src/app/tables/[id]/character/[memberId]/[characterId]/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';

import { PageLoader } from '@/components/loader';
import { SharedSheetView } from '@/components/sheets/shared-sheet-view';
import { UnavailableState } from '@/components/unavailable-state';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { currentPathname, loginPath, tablePath } from '@/lib/routes';
import type { SharePermissions } from '@/lib/share-permissions';
import type { Character } from '@/lib/types';

type SheetState =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      character: Character;
      permissions: SharePermissions;
    }
  | { kind: 'summary' }
  | { kind: 'not-found' }
  | { kind: 'unavailable' }
  | { kind: 'error' };

/**
 * ─── LANDMARK: PARTY READ-ONLY SHEET ──────────────────────────────────────
 * Лист глазами участника стола. Данные приходят только через грант
 * (`GET /api/parties/<id>/characters/<memberId>/<characterId>`), уже
 * очищенные по permissions: закрытые разделы вырезаны на сервере, а не
 * спрятаны в разметке. `mode: summary` отвечает `403`, и мы показываем
 * «только сводка», а не пустой лист.
 *
 * Тот же `SharedSheetView`, что и у гостевой ссылки, в варианте `party`:
 * шапка с меню пользователя и стрелкой назад в стол, баннер «только чтение».
 */
export default function PartyCharacterPage() {
  const { t } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const router = useRouter();
  const params = useParams<{
    id: string;
    memberId: string;
    characterId: string;
  }>();
  const tableId = params?.id ?? '';
  const memberId = params?.memberId ?? '';
  const characterId = params?.characterId ?? '';

  const [state, setState] = useState<SheetState>({ kind: 'loading' });
  // См. стол: зависимость от uid, а не от объекта пользователя, иначе эффект
  // перезапускается на каждом рендере контекста и теряет ответ.
  const userId = user?.uid ?? null;

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, user, router]);

  useEffect(() => {
    if (!userId || !tableId || !memberId || !characterId) return;
    let active = true;
    void fetch(
      `/api/parties/${encodeURIComponent(tableId)}/characters/${encodeURIComponent(memberId)}/${encodeURIComponent(characterId)}`,
      { cache: 'no-store' },
    )
      .then(async (response) => {
        if (response.status === 403) {
          if (active) setState({ kind: 'summary' });
          return null;
        }
        if (response.status === 404) {
          if (active) setState({ kind: 'not-found' });
          return null;
        }
        if (response.status === 401) {
          if (active) setState({ kind: 'error' });
          return null;
        }
        if (!response.ok) throw new Error(`party_sheet_${response.status}`);
        return (await response.json()) as {
          success: boolean;
          character: Character;
          permissions: SharePermissions;
        };
      })
      .then((body) => {
        if (!active || !body) return;
        setState({
          kind: 'ready',
          character: body.character,
          permissions: body.permissions,
        });
      })
      .catch(() => {
        if (active) setState({ kind: 'error' });
      });
    return () => {
      active = false;
    };
  }, [userId, tableId, memberId, characterId]);

  if (isUserLoading || !user || state.kind === 'loading') {
    return <PageLoader />;
  }

  if (state.kind === 'ready') {
    return (
      <SharedSheetView
        variant="party"
        character={state.character}
        permissions={state.permissions}
        headerBackHref={tablePath(tableId)}
        bannerTestId="party-read-only-banner"
        bannerTitle={t('parties.readOnlySheetTitle')}
        bannerHint={t('parties.readOnlySheetHint')}
      />
    );
  }

  if (state.kind === 'summary') {
    return (
      <UnavailableState
        testId="party-sheet-summary"
        title={t('parties.summaryOnly')}
        description={t('parties.summaryOnlyHint')}
        backHref={tablePath(tableId)}
        backLabel={t('tables.backToTables')}
      />
    );
  }

  if (state.kind === 'not-found') {
    return (
      <UnavailableState
        testId="party-sheet-not-found"
        title={t('common.characterNotFound')}
        description={t('common.characterNotFoundDesc')}
        backHref={tablePath(tableId)}
        backLabel={t('tables.backToTables')}
      />
    );
  }

  return (
    <UnavailableState
      testId="party-sheet-error"
      title={t('common.loadErrorTitle')}
      description={t('parties.loadSectionFailed')}
      backHref={tablePath(tableId)}
      backLabel={t('tables.backToTables')}
    />
  );
}
