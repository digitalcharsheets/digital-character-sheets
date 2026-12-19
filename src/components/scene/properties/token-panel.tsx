'use client';

import Link from 'next/link';

import { Trash2 } from 'lucide-react';

import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import type { SelectedTokenGroup } from '@/components/scene/scene-token-group-selection';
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
  type SceneRecord,
  type SceneToken,
  type SceneTokenKind,
} from '@/lib/scene';

import {
  fieldsetKey,
  linkableRosterOptions,
  occupiedPcSheetIds,
  OpacityField,
  rosterOptions,
} from './fields';
import { TokenVitalsFields } from './token-vitals';

/**
 * ─── LANDMARK: SCENE TOKEN PROPERTIES ────────────────────────────────────
 * Свойства выбранного токена: подпись, вид, размер, прозрачность, привязка к
 * листу и ручные виталии; у участника токен-группы — состав группы и
 * действия «Выбрать группу»/«Разгруппировать». HP/инициатива/видимость
 * остаются per-token: группа меняет только выделение и перенос. Вынесено из
 * панели свойств, чтобы вкладка не возвращалась к монолиту.
 */
export function SceneTokenPropertiesPanel({
  scene,
  partyId,
  token,
  readOnly,
  roster,
  onDeleteSelection,
  onSceneChange,
  group = null,
  onSelectGroup,
  onUngroup,
}: {
  scene: SceneRecord;
  partyId: string;
  token: SceneToken;
  readOnly: boolean;
  roster: SceneRosterEntry[];
  onDeleteSelection: () => void;
  onSceneChange: (scene: SceneRecord) => void;
  /** Токен-группа выбранного токена; `null` — токен вне группы. */
  group?: SelectedTokenGroup | null;
  /** «Выбрать группу»: расширить выделение до полного состава. */
  onSelectGroup?: () => void;
  /** «Разгруппировать»: снять группу со всех участников. */
  onUngroup?: () => void;
}) {
  const { t } = useTranslation();
  const selectedToken = token;
  const characterHref =
    token.characterId && token.memberId
      ? `/tables/${partyId}/character/${token.memberId}/${token.characterId}`
      : null;
  // Один лист — один связанный PC-токен: занятые другим PC листы скрыты из
  // вариантов, а текущая (унаследованная) привязка к занятому листу
  // показывается с подсказкой, чтобы её можно было снять или сменить.
  const linkOptions = linkableRosterOptions(
    roster,
    selectedToken.kind,
    scene,
    selectedToken.id,
  );
  const rosterLinkOptions = rosterOptions(roster, selectedToken.kind);
  const linkedEntry = selectedToken.characterId
    ? rosterLinkOptions.find(
        (item) => item.characterId === selectedToken.characterId,
      )
    : undefined;
  const linkedSheetBusy =
    selectedToken.kind === 'pc' &&
    selectedToken.characterId !== undefined &&
    occupiedPcSheetIds(scene, selectedToken.id).has(selectedToken.characterId);
  const linkedSheetName =
    linkedEntry?.characterName ?? selectedToken.characterId;
  const linkValue = selectedToken.characterId
    ? selectedToken.memberId
      ? fieldsetKey(selectedToken.memberId, selectedToken.characterId)
      : linkedEntry
        ? fieldsetKey(linkedEntry.memberId, linkedEntry.characterId)
        : 'none'
    : 'none';

  return (
    <div className="mt-2 space-y-2">
      {group ? (
        <div
          data-testid="token-group-info"
          role="group"
          aria-label={t('scenes.tokenGroupAria', {
            count: group.members.length,
          })}
          className="border-border bg-muted/30 space-y-1.5 rounded-md border p-2"
        >
          <div className="flex items-center justify-between gap-2">
            <Label>
              {t('scenes.tokenGroupLabel', { count: group.members.length })}
            </Label>
            <span className="text-muted-foreground text-[11px]">
              {t('scenes.groupActions')}
            </span>
          </div>
          <p
            data-testid="token-group-members"
            className="text-muted-foreground text-xs"
          >
            {group.members.map((member) => member.label).join(', ')}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {onSelectGroup && !group.complete ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly}
                data-testid="token-group-select"
                onClick={onSelectGroup}
              >
                {t('scenes.selectGroup')}
              </Button>
            ) : null}
            {onUngroup ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly}
                data-testid="token-group-ungroup"
                onClick={onUngroup}
              >
                {t('scenes.ungroup')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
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
        <TokenVitalsFields
          scene={scene}
          token={selectedToken}
          readOnly={readOnly}
          idPrefix="token-vitals"
          onSceneChange={onSceneChange}
        />
      )}

      {selectedToken.characterId ? (
        <p className="text-muted-foreground text-xs">
          {t('scenes.linkedVitalsHint')}
        </p>
      ) : null}

      <div className="space-y-1">
        <Label>{t('scenes.linkCharacter')}</Label>
        <Select
          value={linkValue}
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
            const entry = linkOptions.find(
              (item) =>
                item.memberId === memberId && item.characterId === characterId,
            );
            // Занятый другим PC лист не входит в linkOptions: даже если
            // значение пришло не из списка, дубль связи не создаём.
            if (!entry) return;
            onSceneChange(
              linkTokenToSheet(scene, selectedToken.id, {
                kind: selectedToken.kind,
                memberId,
                characterId,
                ...(entry.characterName
                  ? { characterName: entry.characterName }
                  : {}),
              }),
            );
          }}
        >
          <SelectTrigger
            aria-label={t('scenes.linkCharacter')}
            aria-describedby={linkedSheetBusy ? 'token-link-busy' : undefined}
          >
            <SelectValue>
              {linkedSheetBusy ? linkedSheetName : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{t('scenes.linkNone')}</SelectItem>
            {linkOptions.map((entry) => (
              <SelectItem
                key={fieldsetKey(entry.memberId, entry.characterId)}
                value={fieldsetKey(entry.memberId, entry.characterId)}
              >
                {entry.characterName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {linkedSheetBusy ? (
          <p
            id="token-link-busy"
            data-testid="token-link-busy"
            className="text-destructive-soft-foreground text-xs"
          >
            {t('scenes.linkSheetBusy')}
          </p>
        ) : null}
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
