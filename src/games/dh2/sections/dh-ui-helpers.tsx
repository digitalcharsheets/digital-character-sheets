// src/games/dh2/sections/dh-ui-helpers.tsx
'use client';

import * as React from 'react';

import { Label } from '@/components/ui/label';
import { NoteButton } from '@/components/ui/note-button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/games/plugin-host';
import { cn } from '@/lib/utils';

export const MetricBox = ({
  title,
  notes,
  onNoteChange,
  isCompactView,
  hideNotes,
  children,
}: {
  title: string;
  notes?: string;
  onNoteChange: (val: string) => void;
  isCompactView: boolean;
  hideNotes: boolean;
  children: React.ReactNode;
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between px-1 max-md:h-10">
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
                <NoteButton
                  hasNote={Boolean(notes)}
                  label={`${t('common.notesFor')} ${title}`}
                  size="row"
                  className="shrink-0"
                />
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
