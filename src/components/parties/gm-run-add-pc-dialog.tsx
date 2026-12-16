'use client';

import { UserRound } from 'lucide-react';

import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useTranslation } from '@/context/language-context';
import type { SceneRecord } from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: GM RUN ADD PLAYER ──────────────────────────────────────────
 * Диалог «Добавить игрока»: PC-листы из ростера стола. Врагов и НПС в ведении
 * не создают — они приходят из редактора; здесь только игроки. Если у листа
 * уже есть токен на сцене, строка помечена «На сцене»: выбор подсветит
 * существующий токен, а не создаст дубль.
 */
export function GmRunAddPcDialog({
  open,
  onOpenChange,
  roster,
  scene,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roster: SceneRosterEntry[];
  scene: SceneRecord | null;
  onPick: (entry: SceneRosterEntry) => void;
}) {
  const { t } = useTranslation();
  const players = roster.filter(
    (entry) => entry.kind === 'pc' && entry.available && entry.characterName,
  );
  const onScene = new Set(
    (scene?.tokens ?? [])
      .map((token) => token.characterId)
      .filter((id): id is string => Boolean(id)),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="gm-run-add-player-dialog">
        <DialogHeader>
          <DialogTitle>{t('scenes.runAddPlayerTitle')}</DialogTitle>
          <DialogDescription>{t('scenes.runAddPlayerDesc')}</DialogDescription>
        </DialogHeader>
        {players.length === 0 ? (
          <p
            className="text-muted-foreground text-sm"
            data-testid="gm-run-add-player-empty"
          >
            {t('scenes.runAddPlayerEmpty')}
          </p>
        ) : (
          <ul className="max-h-[50vh] space-y-1.5 overflow-y-auto">
            {players.map((entry) => {
              const onSceneAlready = onScene.has(entry.characterId);
              return (
                <li key={`${entry.memberId}:${entry.characterId}`}>
                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      'h-auto w-full justify-start gap-2.5 px-3 py-2 text-left',
                      onSceneAlready && 'border-primary/60 bg-primary-soft/40',
                    )}
                    data-testid="gm-run-pc-option"
                    data-character-id={entry.characterId}
                    data-on-scene={onSceneAlready ? 'true' : 'false'}
                    onClick={() => {
                      onPick(entry);
                      onOpenChange(false);
                    }}
                  >
                    <span
                      aria-hidden
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white"
                      style={{ backgroundColor: entry.memberColor }}
                    >
                      <UserRound className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {entry.characterName}
                      </span>
                    </span>
                    {onSceneAlready ? (
                      <span className="bg-secondary text-secondary-foreground shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                        {t('scenes.runOnScene')}
                      </span>
                    ) : null}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
