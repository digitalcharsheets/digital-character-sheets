'use client';

import * as React from 'react';

import { Info, Minus, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import {
  SortableItem,
  SortableRows,
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';
import { moveItem } from '@/games/shared/collection';

import { MicroButton, TinyIcon } from '../kit';
import type { DH2Character } from '../types';

type CustomResource = {
  id: string;
  description: string;
  current: number;
  max: number;
  notes?: string;
};

export function CustomResourceCounter({
  character,
  isCompactView,
}: {
  character: DH2Character;
  isCompactView: boolean;
}) {
  const { updateCharacter, editMode, setEditMode, hideNotes, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();
  const source = React.useMemo(
    () => character.customResources ?? [],
    [character.customResources],
  );
  const [newDesc, setNewDesc] = React.useState('');
  const [newMax, setNewMax] = React.useState(1);

  const { draft, setDraft, flush } = useSectionDraft({
    source,
    syncKey: character.id,
    save: (value) => {
      // Пустое описание — нетронутый Add: в файл не попадает.
      const next = value.filter(
        (resource) => resource.description.trim() !== '',
      );
      if (JSON.stringify(next) === JSON.stringify(source)) return;
      updateCharacter(character.id, { customResources: next });
    },
  });

  /** В правке ресурсы меняются в черновике, в просмотре — сразу в листе. */
  const updateResources = (
    updater: (resources: CustomResource[]) => CustomResource[],
  ) => {
    if (readOnly) return;
    if (editMode) {
      setDraft(updater);
      return;
    }
    updateCharacter(character.id, {
      customResources: updater(draft),
    });
  };

  const handleChangeCurrent = (id: string, delta: number) => {
    updateResources((resources) =>
      resources.map((resource) =>
        resource.id === id
          ? {
              ...resource,
              current: Math.max(
                0,
                Math.min(resource.max, resource.current + delta),
              ),
            }
          : resource,
      ),
    );
  };

  const handleFieldChange = (
    id: string,
    field: 'description' | 'max' | 'notes',
    value: string | number,
  ) => {
    updateResources((resources) =>
      resources.map((resource) => {
        if (resource.id !== id) return resource;
        if (field === 'max') {
          const newMaxVal = Math.max(0, parseInt(String(value), 10) || 0);
          return {
            ...resource,
            max: newMaxVal,
            current: Math.min(resource.current, newMaxVal),
          };
        }
        return { ...resource, [field]: value };
      }),
    );
  };

  const addResource = () => {
    if (newDesc.trim() === '') return;
    setDraft((prev) => [
      ...prev,
      {
        id: `res-${Date.now()}`,
        description: newDesc.trim(),
        current: newMax,
        max: newMax,
        notes: '',
      },
    ]);
    setNewDesc('');
    setNewMax(1);
  };

  /** Add из просмотра: включает правку и добавляет пустую строку в черновик. */
  const addEmptyResource = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    setDraft((prev) => [
      ...prev,
      {
        id: `res-${Date.now()}`,
        description: '',
        current: 1,
        max: 1,
        notes: '',
      },
    ]);
    // Пустое описание не ждёт паузы: save отфильтрует строку и снимет dirty.
    flush();
  };

  const removeResource = (id: string) => {
    updateResources((resources) => resources.filter((r) => r.id !== id));
  };

  /**
   * Порядок ресурсов — часть листа, но ручка перетаскивания есть только в
   * правке: в просмотре строки статичны, поэтому перестановка копится в
   * черновике.
   */
  const reorderResources = (from: number, to: number) => {
    updateResources((resources) => moveItem(resources, from, to));
  };

  const resources = draft;
  const resourceIds = resources.map((resource) => resource.id);
  const resourceLabels = Object.fromEntries(
    resources.map((resource) => [resource.id, resource.description]),
  );

  // ─── DESKTOP / TABLET UI ───
  if (!isCompactView) {
    return (
      <div className="border-t pt-2" data-testid="custom-resources">
        <div className="mb-2 flex flex-row items-center justify-between">
          <h4 className="text-sm font-semibold">{t('dh2.customResources')}</h4>
        </div>
        <div className="space-y-2">
          {resources.length === 0 && !editMode && (
            <p className="text-muted-foreground rounded-lg border border-dashed py-2 text-center text-xs italic">
              {t('dh2.noCustomResourcesAdded')}
            </p>
          )}
          <SortableRows
            ids={resourceIds}
            labelById={resourceLabels}
            onReorder={reorderResources}
          >
            {resources.map((res) => (
              <SortableItem
                key={res.id}
                id={res.id}
                label={res.description}
                className="border-muted/20 bg-muted/10 flex items-center justify-between rounded border p-2"
              >
                {(handle) => (
                  <>
                    {handle}
                    {editMode ? (
                      <div className="mr-2 flex flex-1 flex-col gap-1">
                        <div className="flex items-center gap-1">
                          <Input
                            aria-label={t('common.resourceName')}
                            value={res.description}
                            onChange={(e) =>
                              handleFieldChange(
                                res.id,
                                'description',
                                e.target.value,
                              )
                            }
                            className="h-7 flex-1 text-xs"
                            placeholder={t('common.resourceName')}
                          />
                          {!hideNotes && (
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button
                                  variant={res.notes ? 'secondary' : 'ghost'}
                                  size="icon-xs-touch"
                                  aria-label={`${t('common.notesFor')} ${res.description}`}
                                  className="shrink-0"
                                >
                                  <Info className="h-3 w-3" />
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-64">
                                <Label className="mb-2 block text-xs">
                                  {t('common.notes')}: {res.description}
                                </Label>
                                <Textarea
                                  defaultValue={res.notes || ''}
                                  onChange={(e) =>
                                    handleFieldChange(
                                      res.id,
                                      'notes',
                                      e.target.value,
                                    )
                                  }
                                  placeholder={t('common.notes')}
                                  className="mt-2 min-h-[100px] text-sm"
                                />
                              </PopoverContent>
                            </Popover>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="text-muted-foreground text-9px shrink-0 font-bold uppercase">
                            {t('common.max')}
                          </span>
                          <Input
                            type="number"
                            aria-label={`${res.description || t('common.resourceName')}: ${t('common.max')}`}
                            value={res.max === 0 ? '' : res.max}
                            onChange={(e) =>
                              handleFieldChange(res.id, 'max', e.target.value)
                            }
                            className="text-10px h-7 w-16 text-center"
                            min={0}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        {!hideNotes && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <MicroButton
                                variant={res.notes ? 'secondary' : 'ghost'}
                                aria-label={`${t('common.notesFor')} ${res.description}`}
                              >
                                <Info className="h-3 w-3" />
                              </MicroButton>
                            </PopoverTrigger>
                            <PopoverContent className="w-64">
                              <Label className="mb-2 block text-xs">
                                {t('common.notes')}: {res.description}
                              </Label>
                              <Textarea
                                defaultValue={res.notes || ''}
                                onBlur={(e) =>
                                  handleFieldChange(
                                    res.id,
                                    'notes',
                                    e.target.value,
                                  )
                                }
                                placeholder={t('common.notes')}
                                className="mt-2 min-h-[100px] text-sm"
                              />
                            </PopoverContent>
                          </Popover>
                        )}
                        <span className="flex-1 text-xs font-bold break-words">
                          {res.description}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <Button
                        size="icon-xs-touch"
                        variant="outline"
                        aria-label={`${res.description || t('common.resourceName')}: ${t('common.decrease')}`}
                        onClick={() => handleChangeCurrent(res.id, -1)}
                        disabled={res.current <= 0}
                      >
                        <Minus className="h-3 w-3" />
                      </Button>
                      <span className="w-12 text-center text-sm font-black">
                        {res.current} / {res.max}
                      </span>
                      <Button
                        size="icon-xs-touch"
                        variant="outline"
                        aria-label={`${res.description || t('common.resourceName')}: ${t('common.increase')}`}
                        onClick={() => handleChangeCurrent(res.id, 1)}
                        disabled={res.current >= res.max}
                      >
                        <Plus className="h-3 w-3" />
                      </Button>
                      {editMode && (
                        <Button
                          variant="ghost"
                          size="icon-xs-touch"
                          className="text-destructive-soft-foreground"
                          onClick={() => removeResource(res.id)}
                          aria-label={t('dh2.removeResource')}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </>
                )}
              </SortableItem>
            ))}
          </SortableRows>
          {editMode ? (
            <div className="flex items-center gap-2 border-t pt-2">
              <Input
                aria-label={t('common.resourceName')}
                placeholder={t('common.resourceName')}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="h-8 flex-1 text-xs"
              />
              <Input
                type="number"
                aria-label={t('common.max')}
                value={newMax === 0 ? '' : newMax}
                onChange={(e) => setNewMax(parseInt(e.target.value) || 1)}
                className="h-8 w-16 text-center text-xs"
                min={1}
              />
              <Button
                size="icon-md"
                onClick={addResource}
                aria-label={t('dh2.addResource')}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            !readOnly && (
              <div className="border-t pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={addEmptyResource}
                  aria-label={t('dh2.addResource')}
                >
                  <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                </Button>
              </div>
            )
          )}
        </div>
      </div>
    );
  }

  // ─── COMPACT / MOBILE UI ───
  return (
    <div className="col-span-2 mt-2">
      <Card className="mt-2" data-testid="custom-resources">
        <CardHeader className="flex flex-row items-center justify-between px-3 py-2">
          <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
            {t('dh2.customResources')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 p-3 pt-0">
          {resources.length === 0 && !editMode && (
            <p className="text-muted-foreground text-10px rounded border border-dashed py-1 text-center italic">
              {t('dh2.noCustomResources')}
            </p>
          )}
          <SortableRows
            ids={resourceIds}
            labelById={resourceLabels}
            onReorder={reorderResources}
          >
            {resources.map((res) => (
              <SortableItem
                key={res.id}
                id={res.id}
                label={res.description}
                className="border-muted/20 bg-muted/10 flex flex-wrap items-center justify-between gap-1 rounded border p-1.5"
              >
                {(handle) => (
                  <>
                    {handle}
                    {editMode ? (
                      <div className="flex min-w-[7rem] flex-1 flex-col gap-1">
                        <div className="flex items-center gap-1">
                          <Input
                            aria-label={t('common.resourceName')}
                            value={res.description}
                            onChange={(e) =>
                              handleFieldChange(
                                res.id,
                                'description',
                                e.target.value,
                              )
                            }
                            className="text-10px h-7 flex-1 max-md:h-10"
                            placeholder={t('common.resourceName')}
                          />
                          {!hideNotes && (
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon-xs-touch"
                                  className="shrink-0"
                                  aria-label={`${t('common.notes')}: ${res.description}`}
                                >
                                  <Info className="h-3 w-3" />
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-56">
                                <Label className="mb-2 block text-xs">
                                  {t('common.notes')}: {res.description}
                                </Label>
                                <Textarea
                                  defaultValue={res.notes || ''}
                                  onChange={(e) =>
                                    handleFieldChange(
                                      res.id,
                                      'notes',
                                      e.target.value,
                                    )
                                  }
                                  placeholder={t('common.notes')}
                                  className="mt-2 min-h-[80px] text-xs"
                                />
                              </PopoverContent>
                            </Popover>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="text-muted-foreground text-9px shrink-0 font-bold uppercase">
                            {t('common.max')}
                          </span>
                          <Input
                            type="number"
                            aria-label={`${res.description || t('common.resourceName')}: ${t('common.max')}`}
                            value={res.max === 0 ? '' : res.max}
                            onChange={(e) =>
                              handleFieldChange(res.id, 'max', e.target.value)
                            }
                            className="text-10px h-6 w-12 text-center max-md:h-10"
                            min={0}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="flex min-w-[7rem] flex-1 items-center gap-1">
                        {!hideNotes && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <TinyIcon
                                variant={res.notes ? 'secondary' : 'ghost'}
                                aria-label={`${t('common.notesFor')} ${res.description}`}
                              >
                                <Info className="h-2.5 w-2.5" />
                              </TinyIcon>
                            </PopoverTrigger>
                            <PopoverContent className="w-56">
                              <Label className="mb-2 block text-xs">
                                {t('common.notes')}: {res.description}
                              </Label>
                              <Textarea
                                defaultValue={res.notes || ''}
                                onBlur={(e) =>
                                  handleFieldChange(
                                    res.id,
                                    'notes',
                                    e.target.value,
                                  )
                                }
                                placeholder={t('common.notes')}
                                className="mt-2 min-h-[80px] text-xs"
                              />
                            </PopoverContent>
                          </Popover>
                        )}
                        <span className="text-10px flex-1 font-bold break-words">
                          {res.description}
                        </span>
                      </div>
                    )}
                    <div className="ml-auto flex items-center gap-1">
                      <MicroButton
                        variant="outline"
                        aria-label={`${res.description || t('common.resourceName')}: ${t('common.decrease')}`}
                        onClick={() => handleChangeCurrent(res.id, -1)}
                        disabled={res.current <= 0}
                      >
                        <Minus className="h-2.5 w-2.5" />
                      </MicroButton>
                      <span className="w-8 text-center text-xs font-black">
                        {res.current}/{res.max}
                      </span>
                      <MicroButton
                        variant="outline"
                        aria-label={`${res.description || t('common.resourceName')}: ${t('common.increase')}`}
                        onClick={() => handleChangeCurrent(res.id, 1)}
                        disabled={res.current >= res.max}
                      >
                        <Plus className="h-2.5 w-2.5" />
                      </MicroButton>
                      {editMode && (
                        <MicroButton
                          variant="ghost"
                          className="text-destructive-soft-foreground"
                          onClick={() => removeResource(res.id)}
                          aria-label={t('dh2.removeResource')}
                        >
                          <Trash2 className="h-3 w-3" />
                        </MicroButton>
                      )}
                    </div>
                  </>
                )}
              </SortableItem>
            ))}
          </SortableRows>
          {editMode ? (
            <div className="flex items-center gap-1 border-t pt-1">
              <Input
                aria-label={t('common.resourceName')}
                placeholder={t('common.name')}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="text-10px h-7 flex-1 max-md:h-10"
              />
              <Input
                type="number"
                aria-label={t('common.max')}
                value={newMax === 0 ? '' : newMax}
                onChange={(e) => setNewMax(parseInt(e.target.value) || 1)}
                className="text-10px h-7 w-12 text-center max-md:h-10"
                min={1}
              />
              <Button
                size="icon-sm-touch"
                onClick={addResource}
                aria-label={t('dh2.addResource')}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            !readOnly && (
              <div className="border-t pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={addEmptyResource}
                  aria-label={t('dh2.addResource')}
                >
                  <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                </Button>
              </div>
            )
          )}
        </CardContent>
      </Card>
    </div>
  );
}
