'use client';

import { useEffect, useRef, useState } from 'react';

import { DynamicFavicon } from '@/components/dynamic-favicon';
import { SharedHistoryView } from '@/components/history/shared-history-view';
import { AppFrame } from '@/components/layout/app-frame';
import { CharacterSheet } from '@/components/sheets/character-sheet';
import { CompactSidebar } from '@/components/sheets/compact-sidebar';
import { NotesSheet } from '@/components/sheets/notes-sheet';
import { SharedQuestJournal } from '@/components/sheets/shared-quest-journal';
import { SheetStateBanner } from '@/components/sheets/sheet-state-banner';
import { UnknownSheetView } from '@/components/sheets/unknown-sheet-view';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { SharedCharacterProvider } from '@/context/shared-character-context';
import {
  getCharacterModule,
  resolveCharacterSystemId,
} from '@/games/character-system';
import { getGameFavicon } from '@/games/favicons';
import { useCompactSectionScroll } from '@/hooks/use-compact-section-scroll';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import type { SharedHistoryPage } from '@/lib/history-types';
import type { SharePermissions } from '@/lib/share-permissions';
import type { Character } from '@/lib/types';

/**
 * ─── LANDMARK: SHARED SHEET VIEW ───────────────────────────────────────────
 * Клиентская часть гостевой страницы: тот же диспетчер листов, что и на
 * `/character/<id>`, но без аккаунта, без сайдбара и диалогов. Провайдер
 * отдаёт один лист и no-op мутации; `readOnly` в контексте закрывает ввод,
 * но оставляет рабочими свёртки, поповеры и вкладку истории.
 *
 * Это UX-защита: запись всё равно невозможна, потому что у гостя нет cookie,
 * а owner-API отвечает 401.
 */
export function SharedSheetView({
  character,
  history,
  ownerName,
  permissions,
  variant = 'public',
  bannerTitle,
  bannerHint,
  bannerTestId = 'shared-read-only-banner',
  ownerLabel,
  headerBackHref,
}: {
  character: Character;
  history?: SharedHistoryPage | null;
  ownerName?: string;
  permissions: SharePermissions;
  /**
   * `public` — гостевая ссылка `/share/<token>`: шапка без меню профиля и
   * кнопка входа. `party` — read-only лист внутри стола: пользователь вошёл,
   * стрелка ведёт обратно в стол, кнопки входа нет.
   */
  variant?: 'public' | 'party';
  bannerTitle?: string;
  bannerHint?: string;
  bannerTestId?: string;
  ownerLabel?: string;
  headerBackHref?: string;
}) {
  const { t } = useTranslation();
  const { isSmallScreen: isPhoneView } = useViewportFlags();
  const [tab, setTab] = useState<'sheet' | 'history'>('sheet');
  const [activeCompactSection, setActiveCompactSection] =
    useState('info-section');
  const [notesOpen, setNotesOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);

  useCompactSectionScroll(activeCompactSection, isPhoneView);
  const systemId = resolveCharacterSystemId(character);
  const gameModule = getCharacterModule(character);
  const historyConfig = gameModule?.history;
  const sheetRef = useRef<HTMLDivElement>(null);

  // Гостевая страница не должна давать ввод даже там, где секция показывает
  // поле вне режима правки (заметки в поповерах, прямые переключатели).
  // Контекст закрывает NarrativeSheet/ExperienceLog, а этот страж — остальные
  // контролы, включая порталы Radix: их DOM живёт вне листа.
  useEffect(() => {
    const lock = () => {
      document
        .querySelectorAll<HTMLElement>(
          'input, textarea, select, button[role="checkbox"], button[role="switch"]',
        )
        .forEach((element) => {
          if (
            element instanceof HTMLTextAreaElement ||
            (element instanceof HTMLInputElement &&
              element.type !== 'checkbox' &&
              element.type !== 'radio')
          ) {
            if (!element.readOnly) element.readOnly = true;
            return;
          }
          if (!element.hasAttribute('disabled')) {
            element.setAttribute('disabled', '');
          }
        });
    };
    lock();
    const observer = new MutationObserver(lock);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['readonly', 'disabled'],
    });
    return () => observer.disconnect();
  }, []);

  return (
    <SharedCharacterProvider character={character} permissions={permissions}>
      <DynamicFavicon href={getGameFavicon(systemId)} />

      <AppFrame
        width="full"
        header={{
          characterOverride: character,
          readOnly: true,
          hideCompactToggle: true,
          ...(variant === 'public' ? { authAction: 'login' as const } : {}),
          ...(headerBackHref ? { backHref: headerBackHref } : {}),
          onNotesClick: permissions.notes
            ? () => setNotesOpen(true)
            : undefined,
          onJournalClick: permissions.quests
            ? () => setJournalOpen(true)
            : undefined,
        }}
        sidebar={
          isPhoneView ? (
            <CompactSidebar
              character={character}
              activeSection={activeCompactSection}
              onSectionChange={setActiveCompactSection}
              mode="shared"
              sharedNotes={permissions.notes}
              sharedJournal={permissions.quests}
              onNotesClick={() => setNotesOpen(true)}
              onJournalClick={() => setJournalOpen(true)}
            />
          ) : undefined
        }
        after={
          <>
            {permissions.notes && (
              <NotesSheet
                character={character}
                open={notesOpen}
                onOpenChange={setNotesOpen}
              />
            )}
            {permissions.quests && (
              <SharedQuestJournal
                character={character}
                open={journalOpen}
                onOpenChange={setJournalOpen}
              />
            )}
          </>
        }
      >
        <SheetStateBanner
          testId={bannerTestId}
          title={bannerTitle ?? t('share.readOnlyTitle')}
          hint={bannerHint ?? t('share.readOnlyHint')}
        />

        {ownerName && (
          <p
            className="text-muted-foreground mb-3 text-xs"
            data-testid="shared-owner"
          >
            {ownerLabel ?? t('share.ownerName')}: {ownerName}
          </p>
        )}

        {history && (
          <div
            role="tablist"
            aria-label={t('share.historyTab')}
            className="mb-3 flex flex-wrap gap-2"
          >
            <Button
              type="button"
              role="tab"
              aria-selected={tab === 'sheet'}
              variant={tab === 'sheet' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setTab('sheet')}
              data-testid="shared-tab-sheet"
            >
              {t('share.sheetTab')}
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={tab === 'history'}
              variant={tab === 'history' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setTab('history')}
              data-testid="shared-tab-history"
            >
              {t('share.historyTab')}
            </Button>
          </div>
        )}

        {tab === 'history' && history ? (
          <SharedHistoryView history={history} historyConfig={historyConfig} />
        ) : gameModule ? (
          <div ref={sheetRef} data-testid="shared-sheet">
            <CharacterSheet
              character={character}
              activeCompactSection={activeCompactSection}
            />
          </div>
        ) : (
          <UnknownSheetView character={character} hideActions />
        )}
      </AppFrame>
    </SharedCharacterProvider>
  );
}
