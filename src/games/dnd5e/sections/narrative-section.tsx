'use client';

import * as React from 'react';

import { Edit, Plus, Save, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';

import type { DnDAlly } from '../types';

const EditSaveButton = ({
  editing,
  onEdit,
  onSave,
}: {
  editing: boolean;
  onEdit: () => void;
  onSave: () => void;
}) => {
  const { t } = useTranslation();
  return editing ? (
    <Button
      data-testid="save-button"
      aria-label={t('common.save')}
      size="icon-sm"
      variant="ghost"
      onClick={onSave}
    >
      <Save className="h-4 w-4" />
    </Button>
  ) : (
    <Button
      data-testid="edit-button"
      aria-label={t('common.edit')}
      size="icon-sm"
      variant="outline"
      onClick={onEdit}
    >
      <Edit className="h-4 w-4" />
    </Button>
  );
};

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

interface NarrativeListCardProps {
  titleKey: string;
  items: string[];
  isEditing: boolean;
  newItem: string;
  onEdit: () => void;
  onSave: () => void;
  onItemsChange: (items: string[]) => void;
  onNewItemChange: (val: string) => void;
}

const NarrativeListCard = ({
  titleKey,
  items,
  isEditing,
  newItem,
  onEdit,
  onSave,
  onItemsChange,
  onNewItemChange,
}: NarrativeListCardProps) => {
  const { showEditButtons } = useCharacterContext();
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
        <CardTitle className="text-muted-foreground text-10px font-bold uppercase">
          {t(titleKey)}
        </CardTitle>
        {(showEditButtons || isEditing) && (
          <EditSaveButton editing={isEditing} onEdit={onEdit} onSave={onSave} />
        )}
      </CardHeader>
      <CardContent className="space-y-2 p-4 pt-0">
        {items.map((it, i) => (
          <div
            key={i}
            className="bg-muted/10 text-10px flex justify-between rounded p-1.5"
          >
            {isEditing ? (
              <Input
                value={it}
                onChange={(e) => {
                  const n = [...items];
                  n[i] = e.target.value;
                  onItemsChange(n);
                }}
                className="text-10px mr-2 h-6 flex-1"
              />
            ) : (
              <span className="font-medium break-words">&bull; {it}</span>
            )}
            {isEditing && (
              <Button
                variant="ghost"
                size="icon"
                className="text-destructive-soft-foreground h-5 w-5"
                onClick={() =>
                  onItemsChange(items.filter((_, idx) => idx !== i))
                }
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            )}
          </div>
        ))}
        {isEditing && (
          <div className="flex gap-2 border-t pt-2">
            <Input
              placeholder={t('dnd.newItemPlaceholder')}
              value={newItem}
              onChange={(e) => onNewItemChange(e.target.value)}
              className="text-10px h-7"
            />
            <Button
              size="sm"
              className="h-7"
              onClick={() => {
                if (newItem.trim()) {
                  onItemsChange([...items, newItem.trim()]);
                  onNewItemChange('');
                }
              }}
            >
              <Plus className="h-3 w-3" />
            </Button>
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
}

export const DndNarrativeSection = React.forwardRef<
  { saveAll: () => void },
  NarrativeSectionProps
>(({ characterId, initialData, idPrefix }, ref) => {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, showEditButtons } = useCharacterContext();
  const { t } = useTranslation();
  const [narrativeData, setNarrativeData] =
    React.useState<NarrativeData>(initialData);
  const [isTraitEditing, setIsTraitEditing] = React.useState(false);
  const [isIdealEditing, setIsIdealEditing] = React.useState(false);
  const [isBondEditing, setIsBondEditing] = React.useState(false);
  const [isFlawEditing, setIsFlawEditing] = React.useState(false);
  const [isFeaturesEditing, setIsFeaturesEditing] = React.useState(false);
  const [isTreasureEditing, setIsTreasureEditing] = React.useState(false);
  const [newTraitItem, setNewTraitItem] = React.useState('');
  const [newIdealItem, setNewIdealItem] = React.useState('');
  const [newBondItem, setNewBondItem] = React.useState('');
  const [newFlawItem, setNewFlawItem] = React.useState('');
  const [newFeatureItem, setNewFeatureItem] = React.useState('');

  React.useEffect(() => {
    setNarrativeData(initialData);
  }, [characterId]);

  const handleSaveTraits = React.useCallback(() => {
    updateCharacter(characterId, {
      personalityTraits: narrativeData.personalityTraits,
    });
    setIsTraitEditing(false);
  }, [characterId, narrativeData.personalityTraits, updateCharacter]);
  const handleSaveIdeals = React.useCallback(() => {
    updateCharacter(characterId, { ideals: narrativeData.ideals });
    setIsIdealEditing(false);
  }, [characterId, narrativeData.ideals, updateCharacter]);
  const handleSaveBonds = React.useCallback(() => {
    updateCharacter(characterId, { bonds: narrativeData.bonds });
    setIsBondEditing(false);
  }, [characterId, narrativeData.bonds, updateCharacter]);
  const handleSaveFlaws = React.useCallback(() => {
    updateCharacter(characterId, { flaws: narrativeData.flaws });
    setIsFlawEditing(false);
  }, [characterId, narrativeData.flaws, updateCharacter]);
  const handleSaveFeatures = React.useCallback(() => {
    updateCharacter(characterId, {
      featuresAndTraits: narrativeData.featuresAndTraits,
    });
    setIsFeaturesEditing(false);
  }, [characterId, narrativeData.featuresAndTraits, updateCharacter]);

  const handleSaveTreasure = React.useCallback(() => {
    updateCharacter(characterId, {
      treasure: narrativeData.treasure ?? '',
      symbol: narrativeData.symbol ?? '',
      allies: narrativeData.allies ?? [],
    });
    setIsTreasureEditing(false);
  }, [
    characterId,
    narrativeData.treasure,
    narrativeData.symbol,
    narrativeData.allies,
    updateCharacter,
  ]);

  React.useImperativeHandle(
    ref,
    () => ({
      saveAll: () => {
        if (isTraitEditing) handleSaveTraits();
        if (isIdealEditing) handleSaveIdeals();
        if (isBondEditing) handleSaveBonds();
        if (isFlawEditing) handleSaveFlaws();
        if (isFeaturesEditing) handleSaveFeatures();
        if (isTreasureEditing) handleSaveTreasure();
      },
    }),
    [
      isTraitEditing,
      isIdealEditing,
      isBondEditing,
      isFlawEditing,
      isFeaturesEditing,
      isTreasureEditing,
      handleSaveTraits,
      handleSaveIdeals,
      handleSaveBonds,
      handleSaveFlaws,
      handleSaveFeatures,
      handleSaveTreasure,
    ],
  );

  return (
    <div id={`${idp}narrative-section`} className="space-y-6">
      <NarrativeListCard
        titleKey="dnd.personalityTraits"
        items={narrativeData.personalityTraits}
        isEditing={isTraitEditing}
        newItem={newTraitItem}
        onEdit={() => setIsTraitEditing(true)}
        onSave={handleSaveTraits}
        onItemsChange={(items) =>
          setNarrativeData({ ...narrativeData, personalityTraits: items })
        }
        onNewItemChange={setNewTraitItem}
      />
      <NarrativeListCard
        titleKey="dnd.ideals"
        items={narrativeData.ideals}
        isEditing={isIdealEditing}
        newItem={newIdealItem}
        onEdit={() => setIsIdealEditing(true)}
        onSave={handleSaveIdeals}
        onItemsChange={(items) =>
          setNarrativeData({ ...narrativeData, ideals: items })
        }
        onNewItemChange={setNewIdealItem}
      />
      <NarrativeListCard
        titleKey="dnd.bonds"
        items={narrativeData.bonds}
        isEditing={isBondEditing}
        newItem={newBondItem}
        onEdit={() => setIsBondEditing(true)}
        onSave={handleSaveBonds}
        onItemsChange={(items) =>
          setNarrativeData({ ...narrativeData, bonds: items })
        }
        onNewItemChange={setNewBondItem}
      />
      <NarrativeListCard
        titleKey="dnd.flaws"
        items={narrativeData.flaws}
        isEditing={isFlawEditing}
        newItem={newFlawItem}
        onEdit={() => setIsFlawEditing(true)}
        onSave={handleSaveFlaws}
        onItemsChange={(items) =>
          setNarrativeData({ ...narrativeData, flaws: items })
        }
        onNewItemChange={setNewFlawItem}
      />
      <NarrativeListCard
        titleKey="dnd.featuresAndTraits"
        items={narrativeData.featuresAndTraits}
        isEditing={isFeaturesEditing}
        newItem={newFeatureItem}
        onEdit={() => setIsFeaturesEditing(true)}
        onSave={handleSaveFeatures}
        onItemsChange={(items) =>
          setNarrativeData({ ...narrativeData, featuresAndTraits: items })
        }
        onNewItemChange={setNewFeatureItem}
      />

      <Card id={`${idp}narrative-treasure-card`}>
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
            {t('dnd.treasureAndAllies')}
          </CardTitle>
          {(showEditButtons || isTreasureEditing) && (
            <EditSaveButton
              editing={isTreasureEditing}
              onEdit={() => setIsTreasureEditing(true)}
              onSave={handleSaveTreasure}
            />
          )}
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-0">
          <div className="flex flex-col gap-1">
            <Label className="text-muted-foreground text-10px font-bold uppercase">
              {t('dnd.treasure')}
            </Label>
            {isTreasureEditing ? (
              <Textarea
                value={narrativeData.treasure ?? ''}
                onChange={(e) =>
                  setNarrativeData({
                    ...narrativeData,
                    treasure: e.target.value,
                  })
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
            <Label className="text-muted-foreground text-10px font-bold uppercase">
              {t('dnd.symbol')}
            </Label>
            {isTreasureEditing ? (
              <Input
                value={narrativeData.symbol ?? ''}
                onChange={(e) =>
                  setNarrativeData({
                    ...narrativeData,
                    symbol: e.target.value,
                  })
                }
                className="h-7 text-xs"
                placeholder={t('dnd.symbol')}
              />
            ) : (
              <span className="text-sm font-semibold">
                {narrativeData.symbol || '-'}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-muted-foreground text-10px font-bold uppercase">
              {t('dnd.allies')}
            </Label>
            {isTreasureEditing ? (
              <div className="space-y-2">
                {(narrativeData.allies ?? []).map((ally, index) => (
                  <div key={ally.id} className="flex items-start gap-1">
                    <Input
                      value={ally.name}
                      aria-label={t('common.name')}
                      onChange={(e) =>
                        setNarrativeData({
                          ...narrativeData,
                          allies: (narrativeData.allies ?? []).map((item) =>
                            item.id === ally.id
                              ? { ...item, name: e.target.value }
                              : item,
                          ),
                        })
                      }
                      className="h-7 flex-1 text-xs"
                      placeholder={t('common.name')}
                    />
                    <Input
                      value={ally.notes ?? ''}
                      aria-label={t('common.notes')}
                      onChange={(e) =>
                        setNarrativeData({
                          ...narrativeData,
                          allies: (narrativeData.allies ?? []).map((item) =>
                            item.id === ally.id
                              ? { ...item, notes: e.target.value }
                              : item,
                          ),
                        })
                      }
                      className="h-7 flex-1 text-xs"
                      placeholder={t('common.notes')}
                    />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${t('common.delete')}: ${ally.name || index + 1}`}
                      className="text-destructive-soft-foreground"
                      onClick={() =>
                        setNarrativeData({
                          ...narrativeData,
                          allies: (narrativeData.allies ?? []).filter(
                            (item) => item.id !== ally.id,
                          ),
                        })
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  className="text-10px h-7 w-full"
                  onClick={() =>
                    setNarrativeData({
                      ...narrativeData,
                      allies: [
                        ...(narrativeData.allies ?? []),
                        {
                          id: `ally-${Date.now()}`,
                          name: '',
                          notes: '',
                        },
                      ],
                    })
                  }
                >
                  <Plus className="mr-1 h-3 w-3" /> {t('common.add')}
                </Button>
              </div>
            ) : (narrativeData.allies ?? []).length > 0 ? (
              <ul className="space-y-1">
                {(narrativeData.allies ?? []).map((ally) => (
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
          </div>
        </CardContent>
      </Card>
    </div>
  );
});

DndNarrativeSection.displayName = 'DndNarrativeSection';
