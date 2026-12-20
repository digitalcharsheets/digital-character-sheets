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
import {
  IMPORT_ERROR_I18N_KEYS,
  type ExportParseErrorReason,
} from '@/lib/export-error-keys';
import { IMPORT_WARNING_I18N_KEYS } from '@/lib/import-warnings';
import { logConsole } from '@/lib/log';
import { characterPath } from '@/lib/routes';
import { cn } from '@/lib/utils';

interface ImportCharacterDialogProps {
  isPhoneView: boolean;
}

interface ImportApiResponse {
  success?: boolean;
  characters?: Array<{ id: string; name: string }>;
  tables?: Array<{ id: string; name: string }>;
  warnings?: Array<{ code: string; params?: Record<string, string | number> }>;
  reason?: string;
  error?: string;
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

/**
 * ─── LANDMARK: IMPORT DIALOG ───────────────────────────────────────────────
 * Импорт экспорта 5.x идёт через серверный `POST /api/import`: только он
 * умеет сначала создать листы, собрать карту id → новые, а затем
 * восстановить owner-столы с грантами и документами. Старые конверты 2.0–4.1
 * отклоняются с просьбой переэкспортировать данные; клиент не разбирает
 * конверт сам.
 *
 * Ответ перечисляет созданное и предупреждения кодами: текст берётся из
 * словаря (`io.importWarning*`), поэтому en-интерфейс не показывает русские
 * строки сервера. Пустой результат — ошибка, а не «успех без данных».
 */
export function ImportCharacterDialog({
  isPhoneView,
}: ImportCharacterDialogProps) {
  const { t, tUnsafe } = useTranslation();
  const { refreshCharacters } = useCharacterContext();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [fileName, setFileName] = useState('');
  const [summary, setSummary] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  // Подсветка зон перетаскивания: плитка на дашборде и область в диалоге.
  const [isTileDragging, setIsTileDragging] = useState(false);
  const [isZoneDragging, setIsZoneDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const resetResult = () => {
    setImportError(null);
    setImportSuccess(false);
    setSummary('');
    setWarnings([]);
  };

  const warningText = (warning: {
    code: string;
    params?: Record<string, string | number>;
  }): string => {
    const key =
      IMPORT_WARNING_I18N_KEYS[
        warning.code as keyof typeof IMPORT_WARNING_I18N_KEYS
      ];
    return key ? tUnsafe(key, warning.params) : warning.code;
  };

  /**
   * Общий путь импорта для выбора файла и перетаскивания: оба входа должны
   * давать одинаковые ошибки и одинаковое поведение после успеха.
   */
  const importFile = async (file: File) => {
    if (isImporting) return;

    setFileName(file.name);
    resetResult();

    if (!isJsonFile(file)) {
      setImportError(t('io.importErrorBadFormat'));
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(await file.text());
    } catch {
      setImportError(t('io.importErrorBadJson'));
      return;
    }

    setIsImporting(true);
    try {
      const response = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await response
        .json()
        .catch(() => null)) as ImportApiResponse | null;

      if (!response.ok) {
        if (response.status === 401) {
          setImportError(t('common.sessionExpired'));
          return;
        }
        if (response.status === 413) {
          setImportError(t('io.importTooLarge'));
          return;
        }
        const reason = body?.reason as ExportParseErrorReason | undefined;
        const key = reason ? IMPORT_ERROR_I18N_KEYS[reason] : undefined;
        setImportError(
          key ? tUnsafe(key) : body?.error || t('io.unknownError'),
        );
        return;
      }

      const characters = body?.characters ?? [];
      const tables = body?.tables ?? [];
      setWarnings((body?.warnings ?? []).map(warningText));
      setSummary(
        t('io.importResultSummary', {
          characters: characters.length,
          tables: tables.length,
        }),
      );

      if (characters.length === 0 && tables.length === 0) {
        setImportError(t('io.importNothingCreated'));
        return;
      }

      // Сервер создал листы мимо клиентского кэша: без перечитывания списка
      // переход на новый id дал бы «Character not found».
      await refreshCharacters('import');

      // Импортированные листы открываются в режиме проверки выборов: замки
      // снимаются до явной фиксации (как и раньше для одиночного импорта).
      for (const character of characters) {
        startCreationReview(character.id);
      }

      setImportSuccess(true);
      setTimeout(() => {
        setOpen(false);
        resetResult();
        if (fileInputRef.current) fileInputRef.current.value = '';
        setFileName('');
        if (tables.length > 0) {
          router.push('/tables');
        } else if (characters.length > 0) {
          router.push(characterPath(characters[characters.length - 1].id));
        }
      }, 2500);
    } catch (error) {
      logConsole('error', 'client.import.failed', 'Import failed:', error);
      setImportError(t('io.unknownError'));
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
      resetResult();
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

        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{t('io.importGmNotesWarning')}</AlertDescription>
        </Alert>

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
            <>
              <Alert variant="success">
                <CheckCircle2 className="h-4 w-4" />
                <AlertDescription>{summary}</AlertDescription>
              </Alert>
              {warnings.length > 0 && (
                <Alert>
                  <AlertDescription>
                    <p className="font-medium">{t('io.importWarningsTitle')}</p>
                    <ul
                      data-testid="import-warnings"
                      className="mt-1 list-disc space-y-1 pl-4 text-xs"
                    >
                      {warnings.slice(0, 6).map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                      {warnings.length > 6 && <li>+{warnings.length - 6}</li>}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}
            </>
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
