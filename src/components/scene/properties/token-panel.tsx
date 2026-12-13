'use client';

import Link from 'next/link';

import { Trash2 } from 'lucide-react';

import type { SceneRosterEntry } from '@/components/scene/scene-roster';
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
  linkTokenToSheet,
  reorderToken,
  SCENE_LIMITS,
  updateToken,
  updateTokenManualVitals,
  type SceneRecord,
  type SceneToken,
  type SceneTokenKind,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TOKEN PROPERTIES ────────────────────────────────────
 * Свойства выбранного токена: подпись, вид, размер, прозрачность, привязка к
 * листу и ручные виталии. Вынесено из транзитного монолита инспектора, чтобы
 * вкладка Properties не росла снова.
 */

import { fieldsetKey, OpacityField, rosterOptions } from './fields';

/**

import type { SceneToken } from '@/lib/scene';

import { OpacityField, fieldsetKey, rosterOptions } from './fields';
import type { SceneRecord, SceneToken, SceneTokenKind } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TOKEN PROPERTIES ────────────────────────────────────
 * Свойства выбранного токена: подпись, вид, размер, прозрачность, привязка к
 * листу и ручные виталии. Вынесено из панели свойств, чтобы вкладка не
 * возвращалась к монолиту.
 */
export function SceneTokenPropertiesPanel({
  scene,
  partyId,
  token,
  readOnly,
  roster,
  onDeleteSelection,
  onSceneChange,
}: {
  scene: SceneRecord;
  partyId: string;
  token: SceneToken;
  readOnly: boolean;
  roster: SceneRosterEntry[];
  onDeleteSelection: () => void;
  onSceneChange: (scene: SceneRecord) => void;
}) {
  const { t } = useTranslation();
  const selectedToken = token;
  const characterHref =
    token.characterId && token.memberId
      ? `/tables/${partyId}/character/${token.memberId}/${token.characterId}`
      : null;

  return (
    <div className="mt-2 space-y-2">
      <div className="space-y-1">
        <Label htmlFor="token-label">{t('scenes.tokenLabel')}</Label>
        <Input
          id="token-label"
          value={selectedToken.label}
          maxLength={SCENE_LIMITS.labelChars}
          disabled={readOnly}
          onChange={(event) =>
            onSceneChange(
              updateToken(scene, selectedToken.id, {
                label: event.target.value,
              }),
            )
          }
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label>{t('scenes.tokenKind')}</Label>
          <Select
            value={selectedToken.kind}
            disabled={readOnly}
            onValueChange={(value) => {
              const kind = value as SceneTokenKind;
              onSceneChange(
                updateToken(scene, selectedToken.id, {
                  kind,
                  memberId: undefined,
                  characterId: undefined,
                  showHp: kind === 'pc',
                }),
              );
            }}
          >
            <SelectTrigger aria-label={t('scenes.tokenKind')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pc">{t('scenes.kindPc')}</SelectItem>
              <SelectItem value="npc">{t('scenes.kindNpc')}</SelectItem>
              <SelectItem value="enemy">{t('scenes.kindEnemy')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>{t('scenes.tokenSize')}</Label>
          <Select
            value={String(selectedToken.size)}
            disabled={readOnly}
            onValueChange={(value) =>
              onSceneChange(
                updateToken(scene, selectedToken.id, {
                  size: Number(value) as 1 | 2 | 3,
                }),
              )
            }
          >
            <SelectTrigger aria-label={t('scenes.tokenSize')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">{t('scenes.size1')}</SelectItem>
              <SelectItem value="2">{t('scenes.size2')}</SelectItem>
              <SelectItem value="3">{t('scenes.size3')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <OpacityField
        id="token-opacity"
        value={selectedToken.opacity ?? 1}
        disabled={readOnly}
        onChange={(value) =>
          onSceneChange(
            updateToken(scene, selectedToken.id, { opacity: value }),
          )
        }
      />

      {selectedToken.characterId ? null : (
        <div className="space-y-1">
          <Label htmlFor="token-vitals-current">
            {t('scenes.vitalsLabel')}
          </Label>
          <div className="grid grid-cols-2 gap-2">
            <Input
              id="token-vitals-current"
              type="number"
              min={0}
              max={9999}
              value={selectedToken.manualVitals?.current ?? 0}
              disabled={readOnly}
              aria-label={t('scenes.vitalsCurrent')}
              onChange={(event) =>
                onSceneChange(
                  updateTokenManualVitals(scene, selectedToken.id, {
                    current: Number(event.target.value),
                  }),
                )
              }
            />
            <Input
              type="number"
              min={1}
              max={9999}
              value={selectedToken.manualVitals?.max ?? 1}
              disabled={readOnly}
              aria-label={t('scenes.vitalsMax')}
              onChange={(event) =>
                onSceneChange(
                  updateTokenManualVitals(scene, selectedToken.id, {
                    max: Number(event.target.value),
                  }),
                )
              }
            />
          </div>
          <p className="text-muted-foreground text-xs">
            {t('scenes.manualVitalsHint')}
          </p>
          {(() => {
            const current = selectedToken.manualVitals?.current ?? 0;
            const max = Math.max(1, selectedToken.manualVitals?.max ?? 1);
            const percent = Math.max(
              0,
              Math.min(100, Math.round((current / max) * 100)),
            );
            return (
              <div
                className="bg-muted h-2 overflow-hidden rounded-full"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={max}
                aria-valuenow={current}
                aria-label={t('scenes.vitalsLabel')}
              >
                <span
                  className="bg-primary block h-full rounded-full transition-[width]"
                  style={{ width: `${percent}%` }}
                />
              </div>
            );
          })()}
        </div>
      )}

      {selectedToken.characterId ? (
        <p className="text-muted-foreground text-xs">
          {t('scenes.linkedVitalsHint')}
        </p>
      ) : null}

      <div className="space-y-1">
        <Label>{t('scenes.linkCharacter')}</Label>
        <Select
          value={
            selectedToken.characterId
              ? selectedToken.memberId
                ? fieldsetKey(selectedToken.memberId, selectedToken.characterId)
                : (() => {
                    const linked = rosterOptions(
                      roster,
                      selectedToken.kind,
                    ).find(
                      (item) => item.characterId === selectedToken.characterId,
                    );
                    return linked
                      ? fieldsetKey(linked.memberId, linked.characterId)
                      : 'none';
                  })()
              : 'none'
          }
          disabled={readOnly}
          onValueChange={(value) => {
            if (value === 'none') {
              onSceneChange(
                linkTokenToSheet(scene, selectedToken.id, {
                  kind: selectedToken.kind,
                }),
              );
              return;
            }
            const [memberId, characterId] = value.split(':');
            const entry = rosterOptions(roster, selectedToken.kind).find(
              (item) =>
                item.memberId === memberId && item.characterId === characterId,
            );
            onSceneChange(
              linkTokenToSheet(scene, selectedToken.id, {
                kind: selectedToken.kind,
                memberId,
                characterId,
                ...(entry?.characterName
                  ? { characterName: entry.characterName }
                  : {}),
              }),
            );
          }}
        >
          <SelectTrigger aria-label={t('scenes.linkCharacter')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{t('scenes.linkNone')}</SelectItem>
            {rosterOptions(roster, selectedToken.kind).map((entry) => (
              <SelectItem
                key={fieldsetKey(entry.memberId, entry.characterId)}
                value={fieldsetKey(entry.memberId, entry.characterId)}
              >
                {entry.characterName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {characterHref ? (
        <Button asChild size="sm" variant="outline">
          <Link href={characterHref}>{t('scenes.openSheet')}</Link>
        </Button>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={readOnly}
          onClick={() =>
            onSceneChange(reorderToken(scene, selectedToken.id, 'forward'))
          }
        >
          {t('scenes.layerForward')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={readOnly}
          onClick={() =>
            onSceneChange(reorderToken(scene, selectedToken.id, 'backward'))
          }
        >
          {t('scenes.layerBackward')}
        </Button>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <Label htmlFor="token-visible">{t('scenes.visible')}</Label>
          <p className="text-muted-foreground text-xs">
            {t('scenes.visibleHint')}
          </p>
        </div>
        <Switch
          id="token-visible"
          checked={selectedToken.visible}
          disabled={readOnly}
          onCheckedChange={(checked) =>
            onSceneChange(
              updateToken(scene, selectedToken.id, {
                visible: checked,
              }),
            )
          }
        />
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <Label htmlFor="token-hp">{t('scenes.showHp')}</Label>
          <p className="text-muted-foreground text-xs">
            {t('scenes.showHpHint')}
          </p>
        </div>
        <Switch
          id="token-hp"
          checked={selectedToken.showHp}
          disabled={readOnly}
          onCheckedChange={(checked) =>
            onSceneChange(
              updateToken(scene, selectedToken.id, { showHp: checked }),
            )
          }
        />
      </div>

      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={readOnly}
        onClick={onDeleteSelection}
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden />
        {t('scenes.deleteSelection')}
      </Button>
    </div>
  );
}
