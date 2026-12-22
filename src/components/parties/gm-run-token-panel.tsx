'use client';

import { useState } from 'react';
import Link from 'next/link';

import { UserPlus } from 'lucide-react';

import { TokenVitalsFields } from '@/components/scene/properties/token-vitals';
import { SceneTurnsPanel } from '@/components/scene/properties/turns-panel';
import type { SceneSelection } from '@/components/scene/scene-editor-types';
import {
  runTokenHp,
  useSceneMemberVitals,
} from '@/components/scene/scene-member-vitals';
import { selectedTokenGroup } from '@/components/scene/scene-token-group-selection';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import type { TranslationKey } from '@/lib/i18n';
import {
  moveToken,
  SCENE_LIMITS,
  tokenIdsOf,
  updateToken,
  type SceneRecord,
  type SceneTokenKind,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import { clampTokenPosition, tokenDotColor } from './gm-run-tokens';

/**
 * ─── LANDMARK: GM RUN TOKEN PANEL ─────────────────────────────────────────
 * Правая панель ведения: список токенов сцены, редактор выбранного токена
 * (видимость, показ HP, ручные виталии, позиция X/Y) и трекер инициативы
 * (`SceneTurnsPanel` — тот же, что в редакторе). Авторские поля — вид, размер,
 * подпись, привязка, слои и удаление — сюда не переезжают: их место в
 * редакторе. Враги и НПС только выбираются и двигаются; добавить можно лишь
 * PC-токен из ростера.
 */
const KIND_LABEL: Record<
  SceneTokenKind,
  'scenes.kindPc' | 'scenes.kindNpc' | 'scenes.kindEnemy'
> = {
  pc: 'scenes.kindPc',
  npc: 'scenes.kindNpc',
  enemy: 'scenes.kindEnemy',
};

type RunPanelTab = 'tokens' | 'initiative';

const PANEL_TABS: ReadonlyArray<readonly [RunPanelTab, TranslationKey]> = [
  ['tokens', 'scenes.runTokensTitle'],
  ['initiative', 'scenes.initiative'],
];

export function GmRunTokenPanel({
  partyId,
  scene,
  selection,
  memberColors,
  readOnly,
  active,
  onSelectToken,
  onSceneChange,
  onShowActive,
  onAddPlayer,
  panelOpen = true,
}: {
  partyId: string;
  scene: SceneRecord;
  selection: SceneSelection;
  memberColors: Record<string, string>;
  readOnly: boolean;
  /** Сцена сейчас на экране игроков: инициатива видна только у неё. */
  active: boolean;
  onSelectToken: (tokenId: string | null) => void;
  onSceneChange: (scene: SceneRecord) => void;
  onShowActive: () => void;
  onAddPlayer: () => void;
  /** На планшете панель можно свернуть; на десктопе всегда открыта. */
  panelOpen?: boolean;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<RunPanelTab>('tokens');
  const memberVitals = useSceneMemberVitals();
  const selectedIds = tokenIdsOf(selection);
  const selectedToken =
    selectedIds.length === 1
      ? (scene.tokens.find((token) => token.id === selectedIds[0]) ?? null)
      : null;
  const selectedHp = selectedToken
    ? runTokenHp(selectedToken, memberVitals)
    : null;
  // Группа только подсказывается: в ведении нет группировки/разгруппировки,
  // но выбранная группа и одиночный участник показывают свой состав.
  const tokenGroup = selectedTokenGroup(scene, selection);
  const turnTokenId = scene.initiative?.turnTokenId ?? null;
  const currentTurn = (tokenId: string) =>
    Boolean(scene.initiative?.enabled) && turnTokenId === tokenId;
  const characterHref =
    selectedToken?.characterId && selectedToken.memberId
      ? `/tables/${partyId}/character/${selectedToken.memberId}/${selectedToken.characterId}`
      : null;

  return (
    <aside
      id="gm-run-token-panel"
      data-testid="gm-run-token-panel"
      aria-label={t('scenes.runTokenPanel')}
      className={cn(
        'border-border bg-background flex w-[340px] flex-none flex-col overflow-hidden border-l',
        !panelOpen && 'hidden',
      )}
    >
      <div
        role="tablist"
        aria-label={t('scenes.panelTabs')}
        className="border-border flex flex-none gap-1 border-b p-2"
      >
        {PANEL_TABS.map(([value, label], index) => (
          <Button
            key={value}
            id={`gm-run-panel-tab-${value}`}
            data-testid={`gm-run-panel-tab-${value}`}
            type="button"
            role="tab"
            aria-selected={tab === value}
            aria-controls={`gm-run-panel-${value}`}
            tabIndex={tab === value ? 0 : -1}
            variant={tab === value ? 'secondary' : 'ghost'}
            size="sm"
            className="flex-1 text-xs"
            onClick={() => setTab(value)}
            onKeyDown={(event) => {
              let nextIndex = index;
              if (event.key === 'ArrowRight') {
                nextIndex = (index + 1) % PANEL_TABS.length;
              } else if (event.key === 'ArrowLeft') {
                nextIndex = (index - 1 + PANEL_TABS.length) % PANEL_TABS.length;
              } else if (event.key === 'Home') {
                nextIndex = 0;
              } else if (event.key === 'End') {
                nextIndex = PANEL_TABS.length - 1;
              } else {
                return;
              }
              event.preventDefault();
              const nextValue = PANEL_TABS[nextIndex][0];
              setTab(nextValue);
              document.getElementById(`gm-run-panel-tab-${nextValue}`)?.focus();
            }}
          >
            {t(label)}
          </Button>
        ))}
      </div>
      <div
        id={`gm-run-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`gm-run-panel-tab-${tab}`}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
      >
        {tab === 'tokens' ? (
          <>
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold">
                  {t('scenes.runTokensTitle')}
                </h2>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {scene.tokens.length} / {SCENE_LIMITS.tokensPerScene}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="ml-auto"
                  disabled={readOnly}
                  onClick={onAddPlayer}
                  data-testid="gm-run-add-player"
                >
                  <UserPlus aria-hidden className="h-3.5 w-3.5" />
                  {t('scenes.runAddPlayer')}
                </Button>
              </div>

              {scene.tokens.length === 0 ? (
                <p
                  className="text-muted-foreground text-xs"
                  data-testid="gm-run-tokens-empty"
                >
                  {t('scenes.runNoTokens')}
                </p>
              ) : (
                <ul
                  className="max-h-56 space-y-1 overflow-y-auto pr-1"
                  data-testid="gm-run-token-list"
                >
                  {scene.tokens.map((token) => {
                    const selected = selectedIds.includes(token.id);
                    const hp = runTokenHp(token, memberVitals);
                    return (
                      <li key={token.id}>
                        <button
                          type="button"
                          data-testid="gm-run-token-row"
                          data-run-token-id={token.id}
                          data-selected={selected ? 'true' : 'false'}
                          aria-pressed={selected}
                          onClick={() => onSelectToken(token.id)}
                          className={cn(
                            'focus-visible:ring-ring flex min-h-10 w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none',
                            selected
                              ? 'border-primary bg-primary-soft/50'
                              : 'border-border bg-card hover:bg-muted',
                          )}
                        >
                          <span
                            aria-hidden
                            className="h-5 w-5 shrink-0 rounded-full border border-black/10"
                            style={{
                              backgroundColor: tokenDotColor(
                                token,
                                memberColors,
                              ),
                            }}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">
                              {token.label}
                            </span>
                            <span className="text-muted-foreground text-10px block truncate">
                              {t(KIND_LABEL[token.kind])}
                              {hp ? ` · ${hp.current}/${hp.max}` : ''}
                            </span>
                          </span>
                          {currentTurn(token.id) ? (
                            <span className="bg-info-soft text-info-soft-foreground text-10px shrink-0 rounded-full px-1.5 py-0.5 font-semibold">
                              {t('scenes.runCurrentTurn')}
                            </span>
                          ) : null}
                          {!token.visible ? (
                            <span className="bg-secondary text-secondary-foreground text-10px shrink-0 rounded-full px-1.5 py-0.5 font-semibold">
                              {t('scenes.hiddenToken')}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section
              data-testid="gm-run-token-editor"
              className="border-border bg-background rounded-lg border p-3"
            >
              {selectedToken ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">
                      {selectedToken.label}
                    </h3>
                    <Badge variant="secondary" className="shrink-0">
                      {t(KIND_LABEL[selectedToken.kind])}
                    </Badge>
                    {currentTurn(selectedToken.id) ? (
                      <Badge variant="info" className="shrink-0">
                        {t('scenes.runCurrentTurn')}
                      </Badge>
                    ) : null}
                  </div>

                  {tokenGroup ? (
                    <p
                      data-testid="gm-run-token-group-hint"
                      className="text-muted-foreground text-xs"
                    >
                      {t('scenes.tokenGroupLabel', {
                        count: tokenGroup.members.length,
                      })}
                    </p>
                  ) : null}

                  <div className="space-y-1">
                    <Label>{t('scenes.runPosition')}</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label
                          htmlFor="run-token-x"
                          className="text-muted-foreground text-11px"
                        >
                          {t('scenes.geometry.x')}
                        </Label>
                        <Input
                          id="run-token-x"
                          type="number"
                          min={0}
                          max={Math.max(
                            0,
                            scene.grid.cols - selectedToken.size,
                          )}
                          step={0.5}
                          value={selectedToken.x}
                          disabled={readOnly}
                          aria-label={t('scenes.runPositionX')}
                          data-testid="gm-run-pos-x"
                          onChange={(event) => {
                            const next = clampTokenPosition(
                              scene.grid,
                              selectedToken.size,
                              Number(event.target.value),
                              selectedToken.y,
                            );
                            onSceneChange(
                              moveToken(scene, selectedToken.id, next),
                            );
                          }}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label
                          htmlFor="run-token-y"
                          className="text-muted-foreground text-11px"
                        >
                          {t('scenes.geometry.y')}
                        </Label>
                        <Input
                          id="run-token-y"
                          type="number"
                          min={0}
                          max={Math.max(
                            0,
                            scene.grid.rows - selectedToken.size,
                          )}
                          step={0.5}
                          value={selectedToken.y}
                          disabled={readOnly}
                          aria-label={t('scenes.runPositionY')}
                          data-testid="gm-run-pos-y"
                          onChange={(event) => {
                            const next = clampTokenPosition(
                              scene.grid,
                              selectedToken.size,
                              selectedToken.x,
                              Number(event.target.value),
                            );
                            onSceneChange(
                              moveToken(scene, selectedToken.id, next),
                            );
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <Label htmlFor="run-token-visible">
                        {t('scenes.visible')}
                      </Label>
                      <p className="text-muted-foreground text-xs">
                        {t('scenes.visibleHint')}
                      </p>
                    </div>
                    <Switch
                      id="run-token-visible"
                      checked={selectedToken.visible}
                      disabled={readOnly}
                      data-testid="gm-run-visible"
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
                      <Label htmlFor="run-token-hp">{t('scenes.showHp')}</Label>
                      <p className="text-muted-foreground text-xs">
                        {t('scenes.showHpHint')}
                      </p>
                    </div>
                    <Switch
                      id="run-token-hp"
                      checked={selectedToken.showHp}
                      disabled={readOnly}
                      data-testid="gm-run-show-hp"
                      onCheckedChange={(checked) =>
                        onSceneChange(
                          updateToken(scene, selectedToken.id, {
                            showHp: checked,
                          }),
                        )
                      }
                    />
                  </div>

                  {selectedToken.characterId ? (
                    <div className="space-y-1">
                      <p className="text-muted-foreground text-xs">
                        {t('scenes.linkedVitalsHint')}
                      </p>
                      {selectedHp ? (
                        <p
                          data-testid="gm-run-linked-hp"
                          className="text-xs font-medium tabular-nums"
                        >
                          {t('scenes.vitalsLabel')}: {selectedHp.current}/
                          {selectedHp.max}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <TokenVitalsFields
                      scene={scene}
                      token={selectedToken}
                      readOnly={readOnly}
                      idPrefix="run-vitals"
                      testIdPrefix="run-vitals"
                      onSceneChange={onSceneChange}
                    />
                  )}

                  {characterHref ? (
                    <Button asChild size="sm" variant="outline">
                      <Link
                        href={characterHref}
                        target="_blank"
                        rel="noreferrer"
                        data-testid="gm-run-open-sheet"
                      >
                        {t('scenes.openSheet')}
                      </Link>
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-1">
                  {tokenGroup ? (
                    <p
                      data-testid="gm-run-token-group-hint"
                      className="text-xs font-medium"
                    >
                      {t('scenes.tokenGroupLabel', {
                        count: tokenGroup.members.length,
                      })}
                    </p>
                  ) : null}
                  <p
                    className="text-muted-foreground text-xs"
                    data-testid="gm-run-token-editor-hint"
                  >
                    {selectedIds.length > 1
                      ? t('scenes.multiSelection', {
                          count: selectedIds.length,
                        })
                      : t('scenes.runSelectTokenHint')}
                  </p>
                </div>
              )}
            </section>
          </>
        ) : (
          <div data-testid="gm-run-initiative">
            <SceneTurnsPanel
              scene={scene}
              readOnly={readOnly}
              active={active}
              dirty={false}
              onSceneChange={onSceneChange}
              onShowActive={onShowActive}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
