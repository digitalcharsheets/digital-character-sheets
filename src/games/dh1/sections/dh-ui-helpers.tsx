// src/games/dh1/sections/dh-ui-helpers.tsx
'use client';

import * as React from 'react';

import { Info } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { EditSaveBar, useTranslation } from '@/games/plugin-host';
import { cn } from '@/lib/utils';

// Кнопка «править/сохранить» — общая из SDK секций; имя сохранено для
// существующих вызовов внутри редакций.
export { EditSaveBar as EditSaveButton } from '@/games/plugin-host';

export const MetricBox = ({
  title,
  notes,
  onNoteChange,
  isCompactView,
  editing,
  onEdit,
  onSave,
  hideNotes,
  showEditButtons,
  children,
}: {
  title: string;
  notes?: string;
  onNoteChange: (val: string) => void;
  isCompactView: boolean;
  editing: boolean;
  onEdit: () => void;
  onSave: () => void;
  hideNotes: boolean;
  showEditButtons: boolean;
  children: React.ReactNode;
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between px-1">
        <div className="flex items-center gap-1 overflow-hidden">
          <h4
            className="text-muted-foreground text-10px truncate font-semibold uppercase sm:text-xs"
            title={title}
          >
            {title}
          </h4>
          {!hideNotes && (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant={notes ? 'secondary' : 'ghost'}
                  size="icon-xs"
                  className="shrink-0"
                >
                  <Info className="h-3 w-3" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64">
                <Label className="mb-2 block text-xs">
                  {t('common.notesFor')} {title}
                </Label>
                <Textarea
                  defaultValue={notes || ''}
                  onBlur={(e) => onNoteChange(e.target.value)}
                  placeholder={`${t('common.addNotes')}...`}
                  className="min-h-[100px] text-sm"
                />
              </PopoverContent>
            </Popover>
          )}
        </div>
        <div className="ml-1 shrink-0">
          {(showEditButtons || editing) && (
            <EditSaveBar editing={editing} onEdit={onEdit} onSave={onSave} />
          )}
        </div>
      </div>
      <div
        className={cn(
          'bg-background flex items-center justify-center overflow-hidden rounded-lg border',
          isCompactView ? 'h-14' : 'h-20',
        )}
      >
        {children}
      </div>
    </div>
  );
};
