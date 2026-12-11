'use client';

import { ChevronLeft, ChevronRight, Play, RotateCcw, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import {
  addInitiativeEntry,
  advanceInitiative,
  enableSceneInitiative,
  initiativeEntries,
  removeInitiativeEntry,
  resetInitiativeRound,
  setInitiativeRound,
  setInitiativeTurn,
  updateInitiativeEntry,
} from '@/lib/parties/scene-edit';
import type { SceneRecord } from '@/lib/parties/scene-types';

/**
 * ─── LANDMARK: SCENE INITIATIVE ───────────────────────────────────────────
 * Трекер инициативы сцены: у каждой локации свой список, раунд и текущий ход,
 * флаг `enabled` выключает показ на ТВ, не стирая значения. При включении в
 * список попадают все видимые токены (мастер вводит результаты броска), скрытых
 * можно добавить вручную. На ТВ уходят только строки видимых токенов — фильтр
 * делает payload, а не клиент.
 */
export function SceneInitiativePanel({
  scene,
  readOnly,
  active,
  dirty,
  onSceneChange,
  onShowActive,
  onSave,
}: {
  scene: SceneRecord;
  readOnly: boolean;
  /** Сцена сейчас на экране игроков: инициатива видна на ТВ только у неё. */
  active: boolean;
  /** Есть несохранённые правки: ТВ увидит изменения только после сохранения. */
  dirty: boolean;
  onSceneChange: (scene: SceneRecord) => void;
  onShowActive?: () => void;
  onSave?: () => void;
}) {
  const { t } = useTranslation();
  const initiative = scene.initiative;
  const enabled = initiative?.enabled ?? false;
  const entries = initiativeEntries(scene);
  const tokenById = new Map(scene.tokens.map((token) => [token.id, token]));
  const groups = (
    [
      { kind: 'pc' as const, label: t('scenes.kindPc') },
      { kind: 'enemy' as const, label: t('scenes.kindEnemy') },
      { kind: 'npc' as const, label: t('scenes.kindNpc') },
    ] as const
  )
    .map((group) => ({
      ...group,
      entries: entries.filter(
        (entry) => tokenById.get(entry.tokenId)?.kind === group.kind,
      ),
    }))
    .filter((group) => group.entries.length > 0);
  const available = scene.tokens.filter(
    (token) => !initiative?.entries.some((entry) => entry.tokenId === token.id),
  );

  return (
    <section className="border-border bg-background rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t('scenes.initiative')}</h3>
        <Switch
          checked={enabled}
          disabled={readOnly}
          aria-label={t('scenes.initiative')}
          onCheckedChange={(checked) =>
            onSceneChange(enableSceneInitiative(scene, checked))
          }
        />
      </div>
      <p className="text-muted-foreground mt-1 text-xs">
        {t('scenes.initiativeHint')}
      </p>

      {dirty ? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <p className="text-warning text-xs">
            {t('scenes.initiativeUnsaved')}
          </p>
          {onSave ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={readOnly}
              onClick={onSave}
            >
              {t('scenes.saveNow')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {!active ? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <p className="text-muted-foreground text-xs">
            {t('scenes.initiativeInactive')}
          </p>
          {onShowActive ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={readOnly}
              onClick={onShowActive}
            >
              {t('scenes.showOnScreen')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {enabled ? (
        <div className="mt-2 space-y-2">
          <div className="flex items-end gap-2">
            <div className="w-20 space-y-1">
              <Label htmlFor="initiative-round">
                {t('scenes.initiativeRound')}
              </Label>
              <Input
                id="initiative-round"
                type="number"
                min={1}
                max={999}
                value={initiative?.round ?? 1}
                disabled={readOnly}
                onChange={(event) =>
                  onSceneChange(
                    setInitiativeRound(scene, Number(event.target.value)),
                  )
                }
              />
            </div>
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              disabled={readOnly || entries.length === 0}
              aria-label={t('scenes.initiativePrevious')}
              title={t('scenes.initiativePrevious')}
              onClick={() => onSceneChange(advanceInitiative(scene, -1))}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={readOnly || entries.length === 0}
              aria-label={t('scenes.initiativeNext')}
              title={t('scenes.initiativeNext')}
              onClick={() => onSceneChange(advanceInitiative(scene, 1))}
            >
              <ChevronRight className="h-4 w-4" aria-hidden />
              {t('scenes.initiativeNext')}
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              disabled={readOnly}
              aria-label={t('scenes.initiativeResetRound')}
              title={t('scenes.initiativeResetRound')}
              onClick={() => onSceneChange(resetInitiativeRound(scene))}
            >
              <RotateCcw className="h-4 w-4" aria-hidden />
            </Button>
          </div>

          {entries.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              {t('scenes.initiativeEmpty')}
            </p>
          ) : (
            <div className="space-y-3" data-testid="initiative-list">
              {groups.map((group) => (
                <div key={group.kind} className="space-y-1">
                  <p className="text-muted-foreground text-[10px] font-semibold tracking-widest uppercase">
                    {group.label}
                  </p>
                  <ul className="space-y-1">
                    {group.entries.map((entry) => {
                      const token = tokenById.get(entry.tokenId);
                      const current = initiative?.turnTokenId === entry.tokenId;
                      return (
                        <li
                          key={entry.tokenId}
                          data-testid="initiative-row"
                          data-kind={group.kind}
                          className={
                            current
                              ? 'border-primary bg-primary-soft/40 flex min-h-9 items-center gap-1.5 rounded-md border px-1.5 py-1'
                              : 'border-border flex min-h-9 items-center gap-1.5 rounded-md border px-1.5 py-1'
                          }
                        >
                          <Button
                            type="button"
                            size="icon-xs"
                            variant={current ? 'secondary' : 'ghost'}
                            disabled={readOnly}
                            aria-label={t('scenes.initiativeMakeCurrent')}
                            title={t('scenes.initiativeMakeCurrent')}
                            onClick={() =>
                              onSceneChange(
                                setInitiativeTurn(scene, entry.tokenId),
                              )
                            }
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                          <span className="min-w-0 flex-1 truncate text-xs">
                            {token?.label ?? entry.tokenId}
                          </span>
                          <Input
                            type="number"
                            className="h-7 w-16 shrink-0 text-xs tabular-nums"
                            min={-999}
                            max={999}
                            value={entry.value}
                            disabled={readOnly}
                            aria-label={t('scenes.initiativeValue')}
                            onChange={(event) =>
                              onSceneChange(
                                updateInitiativeEntry(
                                  scene,
                                  entry.tokenId,
                                  Number(event.target.value),
                                ),
                              )
                            }
                          />
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            disabled={readOnly}
                            aria-label={t('scenes.initiativeRemove')}
                            title={t('scenes.initiativeRemove')}
                            onClick={() =>
                              onSceneChange(
                                removeInitiativeEntry(scene, entry.tokenId),
                              )
                            }
                          >
                            <X className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {available.length > 0 ? (
            <Select
              value=""
              disabled={readOnly}
              onValueChange={(value) =>
                onSceneChange(addInitiativeEntry(scene, value))
              }
            >
              <SelectTrigger
                aria-label={t('scenes.initiativeAdd')}
                className="h-8"
              >
                <SelectValue placeholder={t('scenes.initiativeAdd')} />
              </SelectTrigger>
              <SelectContent>
                {available.map((token) => (
                  <SelectItem key={token.id} value={token.id}>
                    {token.label}
                    {token.visible ? '' : ` · ${t('scenes.visible')}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
