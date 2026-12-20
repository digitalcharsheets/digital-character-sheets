'use client';

import { useState } from 'react';

import { Check, Copy, FileJson } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';
import { copyTextToClipboard } from '@/lib/clipboard';
import { type Character } from '@/lib/types';

/**
 * ─── LANDMARK: UNKNOWN SHEET VIEW ─────────────────────────────────────────
 * Плагин листа удалён из сборки: рендерить нечем. Показываем данные как
 * JSON и даём экспорт — лист не теряется и остаётся выгружаемым.
 */
export function UnknownSheetView({
  character,
  hideActions = false,
  onExport,
}: {
  character: Character;
  /** Гостю оставляем только просмотр: без копирования и экспорта файла. */
  hideActions?: boolean;
  /**
   * Выгрузка файла приходит снаружи: формат экспорта принадлежит системе
   * переноса, и листу не нужно тянуть её в свой бандл ради одной кнопки.
   */
  onExport?: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const json = JSON.stringify(character, null, 2);

  const copyJson = async () => {
    // Если не сработал ни Clipboard API, ни legacy-fallback, остаётся экспорт
    // файла: JSON и так виден на странице.
    if (!(await copyTextToClipboard(json))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Card data-testid="unknown-sheet">
      <CardHeader>
        <CardTitle>{t('common.pluginNotInstalled')}</CardTitle>
        <CardDescription>{t('common.pluginNotInstalledHint')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <pre className="bg-muted max-h-[60vh] overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap">
          {json}
        </pre>
        <div className="flex flex-wrap gap-2">
          {!hideActions && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copyJson()}
              >
                {copied ? (
                  <Check className="mr-2 h-4 w-4" />
                ) : (
                  <Copy className="mr-2 h-4 w-4" />
                )}
                {copied ? t('common.jsonCopied') : t('common.copyJson')}
              </Button>
              {onExport && (
                <Button size="sm" onClick={onExport}>
                  <FileJson className="mr-2 h-4 w-4" />
                  {t('io.exportJSON')}
                </Button>
              )}
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
