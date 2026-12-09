// src/components/import-character-dialog.tsx
'use client';

import React, { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import { AlertCircle, CheckCircle2, FileUp } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { startCreationReview } from '@/games/shared/creation-review';
import { characterPath } from '@/lib/routes';
import { Character } from '@/lib/types';
import { cn } from '@/lib/utils';

interface ImportCharacterDialogProps {
  isPhoneView: boolean;
}

/** Перетаскивание несёт файлы, а не текст/ссылку. */
function hasFilePayload(event: React.DragEvent<HTMLElement>): boolean {
  return Array.from(event.dataTransfer.types).includes('Files');
}

/** Импорт принимает только JSON: проверяем и расширение, и MIME. */
function isJsonFile(file: File): boolean {
  return (
    file.name.toLowerCase().endsWith('.json') ||
    file.type === 'application/json'
  );
}

export function ImportCharacterDialog({
  isPhoneView,
}: ImportCharacterDialogProps) {
  const { t, tUnsafe } = useTranslation();
  const { addCharacter } = useCharacterContext();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [fileName, setFileName] = useState('');
  // Подсветка зон перетаскивания: плитка на дашборде и область в диалоге.
  const [isTileDragging, setIsTileDragging] = useState(false);
  const [isZoneDragging, setIsZoneDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /**
   * Общий путь импорта для выбора файла и перетаскивания: оба входа должны
   * давать одинаковые ошибки и одинаковое поведение после успеха.
   */
  const importFile = async (file: File) => {
    if (isImporting) return;

    setFileName(file.name);
    setImportError(null);
    setImportSuccess(false);

    if (!isJsonFile(file)) {
      setImportError(t('io.importErrorBadFormat'));
      return;
    }

    setIsImporting(true);

    const { IMPORT_ERROR_I18N_KEYS, importCharacterFromJSON } =
      await import('@/lib/export-utils');
    const result = await importCharacterFromJSON(file);

    if (!result.success) {
      const key = result.reason
        ? IMPORT_ERROR_I18N_KEYS[result.reason]
        : undefined;
      setImportError(key ? tUnsafe(key) : result.error || t('io.unknownError'));
      setIsImporting(false);
      return;
    }

    if (result.warnings && result.warnings.length > 0) {
      console.warn('[import]', ...result.warnings);
    }

    try {
      let lastCreatedCharId: string | undefined;
      let importedCount = 0;

      // LANDMARK: BATCH_IMPORT
      // Бэкап содержит много листов: каждый создаётся отдельным запросом,
      // иначе сервер отказал бы на частично невалидном наборе.
      if (result.batchData && result.batchData.length > 0) {
        for (const charData of result.batchData) {
          // Ядро не додумывает поля редакции: единственное, что оно вправе
          // поправить, — пустое имя (иначе лист не отличить в списке).
          const safeCharacterData = {
            ...charData,
            name: charData.name || t('io.importedCharacterName'),
          };
          const newChar = await addCharacter(
            safeCharacterData as Omit<Character, 'id' | 'userId'>,
          );
          if (newChar) {
            // Импортированные листы открываются в режиме проверки выборов:
            // замки снимаются до явной фиксации.
            startCreationReview(newChar.id);
            lastCreatedCharId = newChar.id;
            importedCount++;
          }
        }
      }
      // LANDMARK: SINGLE_IMPORT
      // Одиночный экспорт: один лист, без пакетной ветки.
      else if (result.data) {
        const { id: _id, ...characterData } = result.data.character;
        const safeCharacterData = {
          ...characterData,
          name: characterData.name || t('io.importedCharacterName'),
        };
        const newChar = await addCharacter(
          safeCharacterData as Omit<Character, 'id' | 'userId'>,
        );
        if (newChar) {
          startCreationReview(newChar.id);
          lastCreatedCharId = newChar.id;
          importedCount++;
        }
      }

      if (importedCount > 0) {
        setImportSuccess(true);
        setTimeout(() => {
          setOpen(false);
          setImportSuccess(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
          setFileName('');
          if (lastCreatedCharId) {
            router.push(characterPath(lastCreatedCharId));
          }
        }, 1500);
      } else {
        setImportError(t('io.failedToCreateCharacter'));
      }
    } catch (err) {
      console.error(err);
      setImportError(t('io.failedToCreateCharacter'));
    } finally {
      setIsImporting(false);
    }
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Сброс значения: после ошибки тот же файл должен выбираться повторно.
    event.target.value = '';
    if (file) void importFile(file);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setImportError(null);
      setImportSuccess(false);
      setFileName('');
      setIsTileDragging(false);
      setIsZoneDragging(false);
    }
    setOpen(next);
  };

  const handleTileDragOver = (event: React.DragEvent<HTMLElement>) => {
    if (!hasFilePayload(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setIsTileDragging(true);
  };

  const handleTileDragLeave = (event: React.DragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null))
      return;
    setIsTileDragging(false);
  };

  // Файл, брошенный на плитку дашборда, сразу открывает диалог импорта: он же
  // показывает прогресс и ошибки, иначе перетаскивание выглядело бы немым.
  const handleTileDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsTileDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    setOpen(true);
    void importFile(file);
  };

  const handleZoneDragOver = (event: React.DragEvent<HTMLElement>) => {
    if (!hasFilePayload(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setIsZoneDragging(true);
  };

  const handleZoneDragLeave = (event: React.DragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null))
      return;
    setIsZoneDragging(false);
  };

  const handleZoneDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsZoneDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void importFile(file);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {isPhoneView ? (
          <Button
            variant="outline"
            data-testid="import-tile"
            onDragOver={handleTileDragOver}
            onDragLeave={handleTileDragLeave}
            onDrop={handleTileDrop}
            className={cn(
              'border-muted-foreground/30 text-muted-foreground hover:border-accent hover:bg-accent/10 hover:text-accent-foreground flex h-20 w-full items-center justify-center rounded-lg border-2 border-dashed bg-transparent p-0 transition-colors duration-200',
              isTileDragging && 'border-primary bg-primary-soft/30',
            )}
          >
            <FileUp className="mr-4 h-8 w-8" />
            <span className="font-semibold">{t('io.importCharacter')}</span>
          </Button>
        ) : (
          <Button
            variant="outline"
            data-testid="import-tile"
            onDragOver={handleTileDragOver}
            onDragLeave={handleTileDragLeave}
            onDrop={handleTileDrop}
            className={cn(
              'border-muted-foreground/30 text-muted-foreground hover:border-accent hover:bg-accent/10 hover:text-accent-foreground flex h-full min-h-[200px] w-full flex-col items-center justify-center rounded-lg border-2 border-dashed bg-transparent p-0 transition-colors duration-200',
              isTileDragging && 'border-primary bg-primary-soft/30',
            )}
          >
            <FileUp className="mb-2 h-12 w-12" />
            <span className="font-semibold">{t('io.importCharacter')}</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{t('io.importCharacter')}</DialogTitle>
          <DialogDescription>{t('io.importDashboardDesc')}</DialogDescription>
        </DialogHeader>

        <div
          className="space-y-4 py-4"
          onDragOver={handleZoneDragOver}
          onDragLeave={handleZoneDragLeave}
          onDrop={handleZoneDrop}
        >
          <input
            id="import-character-file"
            type="file"
            accept=".json,application/json"
            ref={fileInputRef}
            onChange={handleFileSelect}
            disabled={isImporting}
            className="sr-only"
            data-testid="import-file-input"
          />
          <label
            htmlFor="import-character-file"
            data-testid="import-file-label"
            className={cn(
              'hover:border-primary hover:bg-accent/30 flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors',
              isZoneDragging && 'border-primary bg-primary-soft/40',
              isImporting && 'pointer-events-none opacity-60',
            )}
          >
            <FileUp className="text-muted-foreground h-8 w-8" />
            <span className="text-sm font-medium">
              {t('io.chooseJsonFile')}
            </span>
            <span className="text-muted-foreground text-xs">
              {t('io.chooseJsonFileHint')}
            </span>
            {fileName && (
              <span className="text-muted-foreground max-w-full truncate text-xs">
                {t('io.selectedFile')}: {fileName}
              </span>
            )}
          </label>

          {importError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{importError}</AlertDescription>
            </Alert>
          )}

          {importSuccess && (
            <Alert variant="success">
              <CheckCircle2 className="h-4 w-4" />
              <AlertDescription>
                {t('io.importSuccessDashboard')}
              </AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={isImporting}
          >
            {t('common.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
