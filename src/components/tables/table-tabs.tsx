'use client';

import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTranslation } from '@/context/language-context';

/**
 * ─── LANDMARK: TABLE TABS ────────────────────────────────────────────────
 * Полоса вкладок стола. Состав зависит от роли и настроек: заметки и
 * настройки видит только мастер, раздатки и журнал — если партия их открыла.
 * Сами панели остаются в секциях, поэтому здесь только триггеры.
 */
export function TableTabsNav({
  partyName,
  isGm,
  showHandouts,
  showJournal,
}: {
  partyName: string;
  isGm: boolean;
  showHandouts: boolean;
  showJournal: boolean;
}) {
  const { t } = useTranslation();

  return (
    <TabsList
      aria-label={partyName}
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
  );
}
