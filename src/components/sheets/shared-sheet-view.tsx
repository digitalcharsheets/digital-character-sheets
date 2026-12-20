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
import { resolveCharacterSystemId } from '@/games/character-system-meta';
import { getGameFavicon } from '@/games/favicons';
import { useCompactSectionScroll } from '@/hooks/use-compact-section-scroll';
import { useGameModule } from '@/hooks/use-game-module';
import { useGameUiSlots } from '@/hooks/use-game-ui-slots';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import type { SharedHistoryPage } from '@/lib/history-types';
import type { SharePermissions } from '@/lib/share-permissions';
import {
  isReadOnlySafeButton,
  READONLY_ALLOW_ATTR,
  READONLY_BLOCK_ATTR,
  READONLY_DISABLED_ATTR,
  READONLY_LOCKED_ATTR,
} from '@/lib/share-readonly';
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
  const uiSlots = useGameUiSlots(systemId);
  const { gameModule } = useGameModule(systemId);
  const historyConfig = gameModule?.history;
  const sheetRef = useRef<HTMLDivElement>(null);

  // Гостевая страница не должна давать ввод даже там, где секция показывает
  // поле вне режима правки (заметки в поповерах, прямые переключатели).
  // Контекст закрывает NarrativeSheet/ExperienceLog, а этот страж — остальные
  // контролы, включая порталы Radix: их DOM живёт вне листа.
  //
  // Быстрые действия («Damage», «Long rest», шаг очков DH2 и т.п.) секции
  // рисуют и в просмотре, поэтому одного `editMode: false`/`readOnly` на полях
  // мало. Читающая кнопка помечает себя `data-readonly-allow` (если у неё нет
  // ARIA-раскрытия/поповера); всё остальное внутри листа блокируется, а
  // `data-readonly-block` сильнее любого разрешения. Правило одно на все игры
  // и проверяется юнитом (`isReadOnlySafeButton`).
  useEffect(() => {
    const isReadOnlySafe = (button: HTMLButtonElement): boolean =>
      isReadOnlySafeButton({
        role: button.getAttribute('role'),
        isExpanded: button.hasAttribute('aria-expanded'),
        hasPopup: button.hasAttribute('aria-haspopup'),
        allow: button.hasAttribute(READONLY_ALLOW_ATTR),
        block: button.hasAttribute(READONLY_BLOCK_ATTR),
      });

    // Кнопки, которые страж выключил сам: их можно вернуть, если разметка
    // позже получила читающий маркер (например, после гидратации Radix).
    const disabledByGuard = new WeakSet<HTMLButtonElement>();

    const lock = () => {
      document
        .querySelectorAll<HTMLElement>('input, textarea, select')
        .forEach((element) => {
          if (
            element instanceof HTMLTextAreaElement ||
            (element instanceof HTMLInputElement &&
              element.type !== 'checkbox' &&
              element.type !== 'radio')
          ) {
            if (!element.readOnly) element.readOnly = true;
            if (!element.hasAttribute(READONLY_LOCKED_ATTR)) {
              element.setAttribute(READONLY_LOCKED_ATTR, '');
            }
            return;
          }
          if (!element.hasAttribute('disabled')) {
            element.setAttribute('disabled', '');
          }
        });

      // Переключатели значений блокируем и в порталах: диалог заметок гостя
      // живёт вне листа, но редактируемых чекбоксов/радио там быть не должно.
      document
        .querySelectorAll<HTMLButtonElement>(
          'button[role="checkbox"], button[role="switch"], button[role="radio"]',
        )
        .forEach((button) => {
          if (button.disabled) return;
          button.disabled = true;
          button.setAttribute(READONLY_DISABLED_ATTR, '');
        });

      // Остальные кнопки — только внутри листа: шапка, вкладки и диалоги
      // порталов остаются рабочими, закрыть гостевые заметки или историю
      // должно быть можно.
      const root = sheetRef.current;
      root?.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
        if (isReadOnlySafe(button)) {
          if (disabledByGuard.has(button)) {
            button.disabled = false;
            button.removeAttribute(READONLY_DISABLED_ATTR);
            disabledByGuard.delete(button);
          }
          return;
        }
        if (button.disabled && !disabledByGuard.has(button)) return;
        if (!button.disabled) button.disabled = true;
        if (!button.hasAttribute(READONLY_DISABLED_ATTR)) {
          button.setAttribute(READONLY_DISABLED_ATTR, '');
        }
        disabledByGuard.add(button);
      });
    };

    lock();
    const observer = new MutationObserver(lock);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'readonly',
        'disabled',
        'role',
        'aria-expanded',
        'aria-haspopup',
        READONLY_ALLOW_ATTR,
        READONLY_BLOCK_ATTR,
      ],
    });
    return () => observer.disconnect();
  }, []);

  return (
    <SharedCharacterProvider character={character} permissions={permissions}>
      <DynamicFavicon href={getGameFavicon(systemId)} />

      <AppFrame
        width="full"
        header={{
          uiSlots,
          characterOverride: character,
          readOnly: true,
          hideCompactToggle: true,
          ...(variant === 'public' ? { authAction: 'login' as const } : {}),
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
        ) : systemId ? (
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
