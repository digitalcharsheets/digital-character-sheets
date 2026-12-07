// src/components/settings/game-theme-card.tsx

'use client';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import { useUISettings } from '@/hooks/use-ui-settings';

/**
 * Глобальное предпочтение игрока: применять ли палитру и шрифт игр.
 *
 * Админка по-прежнему решает, разрешено ли оформление конкретной игры
 * (`useHostTheme` в каталоге), поэтому переключатель ничего не обещает про
 * игры, где админ его выключил. Хранится вместе с остальными настройками
 * интерфейса в localStorage, а не в профиле: это внешний вид устройства,
 * как размер шрифта и масштаб.
 */
export function GameThemeCard() {
  const { t } = useTranslation();
  const { gameThemeEnabled, updateGameThemeEnabled } = useUISettings();

  return (
    <Card data-testid="game-theme-card">
      <CardHeader>
        <CardTitle>{t('settings.gameThemeTitle')}</CardTitle>
        <CardDescription>{t('settings.gameThemeDescription')}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-start justify-between gap-4 rounded-md border p-3">
          <div className="space-y-1">
            <Label htmlFor="game-theme-toggle">
              {t('settings.gameThemeToggle')}
            </Label>
            <p className="text-muted-foreground text-xs">
              {t('settings.gameThemeHint')}
            </p>
          </div>
          <Switch
            id="game-theme-toggle"
            data-testid="game-theme-toggle"
            checked={gameThemeEnabled}
            onCheckedChange={updateGameThemeEnabled}
            aria-label={t('settings.gameThemeToggle')}
          />
        </div>
      </CardContent>
    </Card>
  );
}
