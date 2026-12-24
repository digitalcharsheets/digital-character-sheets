'use client';

import * as React from 'react';

import { Plus, Trash2 } from 'lucide-react';

import { AddButton } from '@/components/ui/add-button';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';

import { MicroButton, MicroTitle } from '../kit';
import type { DnDAlly } from '../types';

export interface NarrativeData {
  personalityTraits: string[];
  ideals: string[];
  bonds: string[];
  flaws: string[];
  featuresAndTraits: string[];
  divineBoons: string[];
  treasure?: string;
  symbol?: string;
  allies?: DnDAlly[];
}

/** Поля, которыми владеет секция: `divineBoons` живёт в своей секции. */
type NarrativeFields = {
  personalityTraits: string[];
  ideals: string[];
  bonds: string[];
  flaws: string[];
  featuresAndTraits: string[];
  treasure: string;
  symbol: string;
  allies: DnDAlly[];
};

function normalizeNarrative(data: NarrativeData): NarrativeFields {
  return {
    personalityTraits: (data.personalityTraits ?? []).filter(
      (item) => item.trim() !== '',
    ),
    ideals: (data.ideals ?? []).filter((item) => item.trim() !== ''),
    bonds: (data.bonds ?? []).filter((item) => item.trim() !== ''),
    flaws: (data.flaws ?? []).filter((item) => item.trim() !== ''),
    featuresAndTraits: (data.featuresAndTraits ?? []).filter(
      (item) => item.trim() !== '',
    ),
    treasure: data.treasure ?? '',
    symbol: data.symbol ?? '',
    allies: (data.allies ?? []).filter((ally) => ally.name.trim() !== ''),
  };
}

function sameStringArray(
  next: readonly string[],
  current: readonly string[],
): boolean {
  return (
    next.length === current.length &&
    next.every((item, index) => item === current[index])
  );
}

function sameAllies(next: readonly DnDAlly[], current: readonly DnDAlly[]) {
  return (
    next.length === current.length &&
    next.every((ally, index) => {
      const other = current[index];
      return (
        other !== undefined &&
        ally.id === other.id &&
        ally.name === other.name &&
        (ally.notes ?? '') === (other.notes ?? '')
      );
    })
  );
}

/**
 * Патч только по полям, которые пользователь изменил относительно снимка на
 * входе в правку: чужая правка (например, заметок) не затирается, а пустые
 * строки и союзники без имени в лист не уходят.
 */
function narrativePatch(
  current: NarrativeFields,
  baseline: NarrativeFields,
): Partial<NarrativeFields> {
  const patch: Partial<NarrativeFields> = {};
  if (!sameStringArray(current.personalityTraits, baseline.personalityTraits))
    patch.personalityTraits = current.personalityTraits;
  if (!sameStringArray(current.ideals, baseline.ideals))
    patch.ideals = current.ideals;
  if (!sameStringArray(current.bonds, baseline.bonds))
    patch.bonds = current.bonds;
  if (!sameStringArray(current.flaws, baseline.flaws))
    patch.flaws = current.flaws;
  if (!sameStringArray(current.featuresAndTraits, baseline.featuresAndTraits))
    patch.featuresAndTraits = current.featuresAndTraits;
  if (current.treasure !== baseline.treasure) patch.treasure = current.treasure;
  if (current.symbol !== baseline.symbol) patch.symbol = current.symbol;
  if (!sameAllies(current.allies, baseline.allies))
    patch.allies = current.allies;
  return patch;
}

interface NarrativeListCardProps {
  titleKey: string;
  items: string[];
  newItem: string;
  onItemsChange: (items: string[]) => void;
  onNewItemChange: (val: string) => void;
  onFlush: () => void;
}

const NarrativeListCard = ({
  titleKey,
  items,
  newItem,
  onItemsChange,
  onNewItemChange,
  onFlush,
}: NarrativeListCardProps) => {
  const { editMode, setEditMode, readOnly } = useCharacterContext();
  const { t } = useTranslation();
  const visibleItems = editMode
    ? items
    : items.filter((item) => item.trim() !== '');

  const handleAdd = () => {
    if (readOnly) return;
    if (editMode) {
      if (!newItem.trim()) return;
      onItemsChange([...items, newItem.trim()]);
      onNewItemChange('');
      return;
    }
    // Просмотр: Add включает правку и добавляет пустую строку в черновик.
    setEditMode(true);
    onItemsChange([...items, '']);
    // Пустой Add не ждёт паузы: save отфильтрует его и сразу очистит dirty.
    onFlush();
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
        <MicroTitle>{t(titleKey)}</MicroTitle>
      </CardHeader>
      <CardContent className="space-y-2 p-4 pt-0">
        {visibleItems.map((it, i) => (
          <div
            key={i}
            className="bg-muted/10 text-10px flex justify-between rounded p-1.5"
          >
            {editMode ? (
              <Input
                aria-label={t(titleKey)}
                value={it}
                onChange={(e) => {
                  const n = [...items];
                  n[i] = e.target.value;
                  onItemsChange(n);
                }}
                className="text-10px mr-2 h-6 flex-1 max-md:h-10"
              />
            ) : (
              <span className="font-medium break-words">&bull; {it}</span>
            )}
            {editMode && !readOnly && (
              <MicroButton
                variant="ghost"
                className="text-destructive-soft-foreground"
                aria-label={`${t('common.delete')}: ${it}`}
                onClick={() =>
                  onItemsChange(items.filter((_, idx) => idx !== i))
                }
              >
                <Trash2 className="h-3 w-3" />
              </MicroButton>
            )}
          </div>
        ))}
        {!readOnly && (
          <div className="flex gap-2 border-t pt-2">
            {editMode && (
              <Input
                placeholder={t('dnd.newItemPlaceholder')}
                value={newItem}
                onChange={(e) => onNewItemChange(e.target.value)}
                className="text-10px h-7 min-w-0 flex-1 max-md:h-10"
              />
            )}
            <AddButton
              editing={editMode}
              size="icon-sm-touch"
              className="shrink-0"
              aria-label={t('common.add')}
              title={t('common.add')}
              onClick={handleAdd}
            >
              <Plus className="h-4 w-4" />
            </AddButton>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

interface NarrativeSectionProps {
  /**
   * Префикс для `id`: нужен, когда секция рендерится ещё и в листе
   * компаньона — иначе на странице появляются дубли `id`, а на них
   * держатся `htmlFor`, `aria-*`, якоря и селекторы `#...` в тестах.
   */
  idPrefix?: string;
  characterId: string;
  initialData: NarrativeData;
  /**
   * Маршрут патча для листа компаньона: массив `companions` пишет общий
   * черновик списка, а вложенная секция отдаёт ему только свои поля.
   */
  onPersist?: (patch: Partial<NarrativeFields>) => void;
}

export function DndNarrativeSection({
  characterId,
  initialData,
  onPersist,
  idPrefix,
}: NarrativeSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, editMode, setEditMode, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();
  const [newTraitItem, setNewTraitItem] = React.useState('');
  const [newIdealItem, setNewIdealItem] = React.useState('');
  const [newBondItem, setNewBondItem] = React.useState('');
  const [newFlawItem, setNewFlawItem] = React.useState('');
  const [newFeatureItem, setNewFeatureItem] = React.useState('');

  const source = initialData;
  const baselineRef = React.useRef(normalizeNarrative(source));
  const {
    draft: narrativeData,
    setDraft: setNarrativeData,
    dirty,
    flush,
  } = useSectionDraft<NarrativeData>({
    source,
    syncKey: characterId,
    save: (value) => {
      const patch = narrativePatch(
        normalizeNarrative(value),
        baselineRef.current,
      );
      if (Object.keys(patch).length === 0) return;
      if (onPersist) {
        onPersist(patch);
        return;
      }
      updateCharacter(characterId, patch);
    },
  });

  // Снимок для diff обновляется только у чистого черновика: пока идёт
  // правка, чужие изменения выбранных пользователем полей не теряются.
  React.useEffect(() => {
    if (!dirty) baselineRef.current = normalizeNarrative(source);
  }, [dirty, source]);

  const allies = narrativeData.allies ?? [];
  const visibleAllies = editMode
    ? allies
    : allies.filter((ally) => ally.name.trim() !== '');

  const handleAddAlly = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    setNarrativeData((prev) => ({
      ...prev,
      allies: [
        ...(prev.allies ?? []),
        { id: `ally-${Date.now()}`, name: '', notes: '' },
      ],
    }));
    // Пустой союзник не ждёт паузы: save отфильтрует его и очистит dirty.
    flush();
  };

  return (
    <div id={`${idp}narrative-section`} className="space-y-6">
      <NarrativeListCard
        titleKey="dnd.personalityTraits"
        items={narrativeData.personalityTraits}
        newItem={newTraitItem}
        onItemsChange={(items) =>
          setNarrativeData((prev) => ({ ...prev, personalityTraits: items }))
        }
        onNewItemChange={setNewTraitItem}
        onFlush={flush}
      />
      <NarrativeListCard
        titleKey="dnd.ideals"
        items={narrativeData.ideals}
        newItem={newIdealItem}
        onItemsChange={(items) =>
          setNarrativeData((prev) => ({ ...prev, ideals: items }))
        }
        onNewItemChange={setNewIdealItem}
        onFlush={flush}
      />
      <NarrativeListCard
        titleKey="dnd.bonds"
        items={narrativeData.bonds}
        newItem={newBondItem}
        onItemsChange={(items) =>
          setNarrativeData((prev) => ({ ...prev, bonds: items }))
        }
        onNewItemChange={setNewBondItem}
        onFlush={flush}
      />
      <NarrativeListCard
        titleKey="dnd.flaws"
        items={narrativeData.flaws}
        newItem={newFlawItem}
        onItemsChange={(items) =>
          setNarrativeData((prev) => ({ ...prev, flaws: items }))
        }
        onNewItemChange={setNewFlawItem}
        onFlush={flush}
      />
      <NarrativeListCard
        titleKey="dnd.featuresAndTraits"
        items={narrativeData.featuresAndTraits}
        newItem={newFeatureItem}
        onItemsChange={(items) =>
          setNarrativeData((prev) => ({ ...prev, featuresAndTraits: items }))
        }
        onNewItemChange={setNewFeatureItem}
        onFlush={flush}
      />

      <Card id={`${idp}narrative-treasure-card`}>
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <MicroTitle>{t('dnd.treasureAndAllies')}</MicroTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-0">
          <div className="flex flex-col gap-1">
            <MicroTitle className="tracking-normal">
              {t('dnd.treasure')}
            </MicroTitle>
            {editMode ? (
              <Textarea
                value={narrativeData.treasure ?? ''}
                onChange={(e) =>
                  setNarrativeData((prev) => ({
                    ...prev,
                    treasure: e.target.value,
                  }))
                }
                className="min-h-[60px] text-xs"
                placeholder={t('dnd.treasure')}
              />
            ) : (
              <span className="text-sm font-semibold">
                {narrativeData.treasure || '-'}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <MicroTitle className="tracking-normal">
              {t('dnd.symbol')}
            </MicroTitle>
            {editMode ? (
              <Input
                value={narrativeData.symbol ?? ''}
                onChange={(e) =>
                  setNarrativeData((prev) => ({
                    ...prev,
                    symbol: e.target.value,
                  }))
                }
                className="h-7 text-xs max-md:h-10"
                placeholder={t('dnd.symbol')}
              />
            ) : (
              <span className="text-sm font-semibold">
                {narrativeData.symbol || '-'}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <MicroTitle className="tracking-normal">
              {t('dnd.allies')}
            </MicroTitle>
            {editMode ? (
              <div className="space-y-2">
                {visibleAllies.map((ally, index) => (
                  <div key={ally.id} className="flex items-start gap-1">
                    <Input
                      value={ally.name}
                      aria-label={t('common.name')}
                      onChange={(e) =>
                        setNarrativeData((prev) => ({
                          ...prev,
                          allies: (prev.allies ?? []).map((item) =>
                            item.id === ally.id
                              ? { ...item, name: e.target.value }
                              : item,
                          ),
                        }))
                      }
                      className="h-7 flex-1 text-xs max-md:h-10"
                      placeholder={t('common.name')}
                    />
                    <Input
                      value={ally.notes ?? ''}
                      aria-label={t('common.notes')}
                      onChange={(e) =>
                        setNarrativeData((prev) => ({
                          ...prev,
                          allies: (prev.allies ?? []).map((item) =>
                            item.id === ally.id
                              ? { ...item, notes: e.target.value }
                              : item,
                          ),
                        }))
                      }
                      className="h-7 flex-1 text-xs max-md:h-10"
                      placeholder={t('common.notes')}
                    />
                    {!readOnly && (
                      <Button
                        variant="ghost"
                        size="icon-sm-touch"
                        aria-label={`${t('common.delete')}: ${ally.name || index + 1}`}
                        className="text-destructive-soft-foreground"
                        onClick={() =>
                          setNarrativeData((prev) => ({
                            ...prev,
                            allies: (prev.allies ?? []).filter(
                              (item) => item.id !== ally.id,
                            ),
                          }))
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            ) : visibleAllies.length > 0 ? (
              <ul className="space-y-1">
                {visibleAllies.map((ally) => (
                  <li key={ally.id} className="text-xs">
                    <span className="font-semibold">{ally.name}</span>
                    {ally.notes ? (
                      <span className="text-muted-foreground">
                        {' '}
                        — {ally.notes}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-sm font-semibold">-</span>
            )}
            {!readOnly && (
              <AddButton
                editing={editMode}
                size="dense"
                className="text-10px w-full"
                onClick={handleAddAlly}
              >
                <Plus className="mr-1 h-3 w-3" /> {t('common.add')}
              </AddButton>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
