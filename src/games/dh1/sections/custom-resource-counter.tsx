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
import type { DH1Character } from '../types';

type CustomResource = {
  id: string;
  description: string;
  current: number;
  max: number;
  notes?: string;
};

/** Стабильный пустой список: без него `source` менял бы ссылку каждый рендер. */
const NO_RESOURCES: CustomResource[] = [];

/** Одинаковые ли элементы по ссылкам — признак того, что патч ничего не меняет. */
function sameRefs(
  a: readonly CustomResource[],
  b: readonly CustomResource[],
): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

export function CustomResourceCounter({
  character,
  isCompactView,
}: {
  character: DH1Character;
  isCompactView: boolean;
}) {
  const { updateCharacter, editMode, setEditMode, hideNotes, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();
  const source = character.customResources ?? NO_RESOURCES;
  const [newDesc, setNewDesc] = React.useState('');
  const [newMax, setNewMax] = React.useState(1);

  const draft = useSectionDraft<CustomResource[]>({
    source,
    syncKey: character.id,
    save: (value) => {
      // Пустое имя — нетронутый Add: не уходит в файл. Если кроме него
      // ничего не изменилось, save успешен и без записи.
      const next = value.filter(
        (resource) => resource.description.trim() !== '',
      );
      if (sameRefs(next, source)) return;
      updateCharacter(character.id, { customResources: next });
    },
  });
  const resources = draft.draft;

  /**
   * Просмотр: быстрое действие уходит на сервер сразу (через flush, чтобы
   * не ждать паузы автосохранения). Правка: копится в черновике.
   */
  const commit = (updater: (prev: CustomResource[]) => CustomResource[]) => {
    draft.setDraft(updater);
    if (!editMode) draft.flush();
  };

  const handleChangeCurrent = (id: string, delta: number) => {
    if (readOnly) return;
    commit((prev) =>
      prev.map((r) =>
        r.id === id
          ? { ...r, current: Math.max(0, Math.min(r.max, r.current + delta)) }
          : r,
      ),
    );
  };

  const handleFieldChange = (
    id: string,
    field: 'description' | 'max' | 'notes',
    value: string | number,
  ) => {
    draft.setDraft((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        if (field === 'max') {
          const newMaxVal = Math.max(0, parseInt(String(value), 10) || 0);
          return {
            ...r,
            max: newMaxVal,
            current: Math.min(r.current, newMaxVal),
          };
        }
        return { ...r, [field]: value };
      }),
    );
  };

  /** Форма добавления в правке: пишет в черновик, пустое имя игнорирует. */
  const addResource = () => {
    if (newDesc.trim()) {
      const next = {
        id: `res-${Date.now()}`,
        description: newDesc.trim(),
        current: newMax,
        max: newMax,
        notes: '',
      };
      draft.setDraft((prev) => [...prev, next]);
      setNewDesc('');
      setNewMax(1);
    }
  };

  /**
   * Add в просмотре: кнопка включает общую правку и кладёт в черновик
   * пустую строку; она уйдёт в файл только после заполнения имени.
   */
  const addEmptyResource = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    draft.setDraft((prev) => [
      ...prev,
      {
        id: `res-${Date.now()}`,
        description: '',
        current: 1,
        max: 1,
        notes: '',
      },
    ]);
    // Пустую строку save отфильтрует и сразу очистит dirty; при выходе её
    // уберёт reset, так что быстрый «Готово» не поднимет диалог.
    draft.flush();
  };

  const removeResource = (id: string) => {
    if (readOnly) return;
    commit((prev) => prev.filter((r) => r.id !== id));
  };

  /**
   * Порядок ресурсов меняется только в правке: он копится в черновике, а
   * ручку в просмотре ядро не показывает.
   */
  const reorderResources = (from: number, to: number) => {
    if (readOnly) return;
    commit((prev) => moveItem(prev, from, to));
  };

  const resourceIds = resources.map((resource) => resource.id);
  const resourceLabels = Object.fromEntries(
    resources.map((resource) => [resource.id, resource.description]),
  );

  // Кнопка добавления в просмотре: форма с полями показывается только в правке.
  const addButton = !readOnly && !editMode && (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={addEmptyResource}
      aria-label={t('dh1.addResource')}
    >
      <Plus className="mr-2 h-4 w-4" />
      {t('dh1.addResource')}
    </Button>
  );

  // ─── DESKTOP / TABLET UI ───
  if (!isCompactView) {
    return (
      <div className="border-t pt-2" data-testid="custom-resources">
        <div className="mb-2 flex flex-row items-center justify-between">
          <h4 className="text-sm font-semibold">{t('dh1.customResources')}</h4>
        </div>
        <div className="space-y-2">
          {resources.length === 0 && !editMode && (
            <p className="text-muted-foreground rounded-lg border border-dashed py-2 text-center text-xs italic">
              {t('dh1.noCustomResourcesAdded')}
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
                                onBlur={(e) => {
                                  if (readOnly) return;
                                  commit((prev) =>
                                    prev.map((r) =>
                                      r.id === res.id
                                        ? { ...r, notes: e.target.value }
                                        : r,
                                    ),
                                  );
                                }}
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
                      {!readOnly && (
                        <Button
                          size="icon-xs-touch"
                          variant="outline"
                          aria-label={`${res.description || t('common.resourceName')}: ${t('common.decrease')}`}
                          onClick={() => handleChangeCurrent(res.id, -1)}
                          disabled={res.current <= 0}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                      )}
                      <span className="w-12 text-center text-sm font-black">
                        {res.current} / {res.max}
                      </span>
                      {!readOnly && (
                        <Button
                          size="icon-xs-touch"
                          variant="outline"
                          aria-label={`${res.description || t('common.resourceName')}: ${t('common.increase')}`}
                          onClick={() => handleChangeCurrent(res.id, 1)}
                          disabled={res.current >= res.max}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                      )}
                      {!readOnly && (
                        <Button
                          variant="ghost"
                          size="icon-xs-touch"
                          className="text-destructive-soft-foreground"
                          onClick={() => removeResource(res.id)}
                          aria-label={t('dh1.removeResource')}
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
          {addButton && <div className="border-t pt-2">{addButton}</div>}
          {!readOnly && editMode && (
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
                aria-label={t('dh1.addResource')}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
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
            {t('dh1.customResources')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 p-3 pt-0">
          {resources.length === 0 && !editMode && (
            <p className="text-muted-foreground text-10px rounded border border-dashed py-1 text-center italic">
              {t('dh1.noCustomResources')}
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
                                onBlur={(e) => {
                                  if (readOnly) return;
                                  commit((prev) =>
                                    prev.map((r) =>
                                      r.id === res.id
                                        ? { ...r, notes: e.target.value }
                                        : r,
                                    ),
                                  );
                                }}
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
                      {!readOnly && (
                        <MicroButton
                          variant="outline"
                          aria-label={`${res.description || t('common.resourceName')}: ${t('common.decrease')}`}
                          onClick={() => handleChangeCurrent(res.id, -1)}
                          disabled={res.current <= 0}
                        >
                          <Minus className="h-2.5 w-2.5" />
                        </MicroButton>
                      )}
                      <span className="w-8 text-center text-xs font-black">
                        {res.current}/{res.max}
                      </span>
                      {!readOnly && (
                        <MicroButton
                          variant="outline"
                          aria-label={`${res.description || t('common.resourceName')}: ${t('common.increase')}`}
                          onClick={() => handleChangeCurrent(res.id, 1)}
                          disabled={res.current >= res.max}
                        >
                          <Plus className="h-2.5 w-2.5" />
                        </MicroButton>
                      )}
                      {!readOnly && (
                        <MicroButton
                          variant="ghost"
                          className="text-destructive-soft-foreground"
                          onClick={() => removeResource(res.id)}
                          aria-label={t('dh1.removeResource')}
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
          {addButton && <div className="border-t pt-1">{addButton}</div>}
          {!readOnly && editMode && (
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
                aria-label={t('dh1.addResource')}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
