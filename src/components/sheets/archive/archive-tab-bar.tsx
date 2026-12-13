'use client';

import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';

import type { CharacterTab, Tab } from './archive-model';

/**
 * Вкладки архива и кнопка очистки текущей вкладки. Счётчики приходят снаружи:
 * их складывают архив листов, архив столов и корзина столов, а компонент не
 * должен знать, откуда эти данные взялись.
 */
export function ArchiveTabBar({
  tab,
  archiveCount,
  tablesCount,
  trashCount,
  hasItems,
  onSelect,
  onClearRequest,
}: {
  tab: Tab;
  archiveCount: number;
  tablesCount: number;
  trashCount: number;
  /** На текущей вкладке есть что очищать. */
  hasItems: boolean;
  onSelect: (next: Tab) => void;
  onClearRequest: (next: CharacterTab) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex gap-2" role="tablist">
        <Button
          type="button"
          role="tab"
          aria-selected={tab === 'archive'}
          variant={tab === 'archive' ? 'default' : 'outline'}
          size="sm"
          onClick={() => onSelect('archive')}
          data-testid="archive-tab"
        >
          {t('common.archiveTabCharacters')} ({archiveCount})
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={tab === 'tables'}
          variant={tab === 'tables' ? 'default' : 'outline'}
          size="sm"
          onClick={() => onSelect('tables')}
          data-testid="tables-tab"
        >
          {t('common.archiveTabTables')} ({tablesCount})
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={tab === 'trash'}
          variant={tab === 'trash' ? 'default' : 'outline'}
          size="sm"
          onClick={() => onSelect('trash')}
          data-testid="trash-tab"
        >
          {t('common.trash')} ({trashCount})
        </Button>
      </div>

      {tab !== 'tables' && hasItems && (
        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={() => onClearRequest(tab)}
          data-testid={tab === 'archive' ? 'clear-archive' : 'clear-trash'}
        >
          <Trash2 className="mr-2 h-4 w-4" />
          {tab === 'archive'
            ? t('common.clearArchive')
            : t('common.clearTrash')}
        </Button>
      )}
    </div>
  );
}
