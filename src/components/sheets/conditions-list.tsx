'use client';

import * as React from 'react';

import { Plus, Trash2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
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
import { Textarea } from '@/components/ui/textarea';
import { useCharacterContext } from '@/context/character-context';
import { cn } from '@/lib/utils';

import { useSheetSaveRegistryStore } from './sheet-save-registry';
import { SortableItem, SortableRows } from './sortable-rows';

/**
 * Форма записи состояния. Определения дублируются в типах редакций:
 * компонент общий, но правила и словари остаются у модуля; структурная
 * совместимость проверяется компилятором на месте использования.
 */
/**
 * Запись состояния в общем виде: конкретные значения `kind`/`source`
 * объявляет редакция (`kinds`/`sources` в пропсах), ядро их не перечисляет.
 */
export interface ConditionEntry {
  id: string;
  kind: string;
  name: string;
  severity?: string;
  effect?: string;
  notes?: string;
  source?: string;
}

/**
 * Уникальный id записи. `crypto.randomUUID` есть и в браузере, и в Node 18+;
 * фолбэк нужен только для очень старых движков.
 */
function createConditionId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return `condition-${cryptoApi.randomUUID()}`;
  }
  return `condition-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Подписи списка. Компонент общий, а строки — предметная область редакции,
 * поэтому их передаёт модуль из собственного словаря (`dh1.*`/`dh2.*`), как и
 * требует независимость плагинов.
 */
export interface ConditionsLabels {
  /** Заголовок блока; пустая строка — блок встраивается в чужую секцию. */
  title: string;
  add: string;
  empty: string;
  name: string;
  kind: string;
  severity: string;
  effect: string;
  notes: string;
  source: string;
  remove: string;
  kindLabels: Record<string, string>;
  sourceLabels: Record<string, string>;
}

export interface ConditionsListProps<
  TEntry extends ConditionEntry = ConditionEntry,
> {
  /** Состояния листа; `undefined` трактуется как пустой список. */
  conditions: TEntry[] | undefined;
  onChange: (next: TEntry[]) => void;
  /** Типы состояний и источники: их объявляет редакция, а не ядро. */
  kinds: readonly TEntry['kind'][];
  sources: readonly NonNullable<TEntry['source']>[];
  /**
   * Положительные типы (импланты, благословения): бейдж получает спокойный
   * зелёный акцент, чтобы список не читался как сплошной список проблем.
   * Какие именно типы положительные, решает редакция.
   */
  positiveKinds?: readonly string[];
  /**
   * Добавление и правка доступны только в режиме редактирования секции;
   * порядок строк владелец переставляет и в просмотре.
   */
  editing: boolean;
  isCompactView?: boolean;
  labels: ConditionsLabels;
}

const ConditionField = ({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) => (
  <div className={cn('space-y-1', className)}>
    <Label className="text-muted-foreground text-xs">{label}</Label>
    {children}
  </div>
);

/**
 * Строка состояния в режиме просмотра. Ручку перестановки передаёт
 * `SortableItem`; гостю она не приходит, и строка остаётся прежней.
 */
const ConditionViewEntry = ({
  condition,
  positive,
  labels,
  isCompactView,
  handle,
}: {
  condition: ConditionEntry;
  positive: boolean;
  labels: ConditionsLabels;
  isCompactView?: boolean;
  handle?: React.ReactNode;
}) => (
  <>
    <div className="flex flex-wrap items-center gap-2">
      {handle}
      <Badge variant={positive ? 'success' : 'secondary'} className="text-10px">
        {/* Незнакомый тип (лист новее нас) показываем кодом. */}
        {labels.kindLabels[condition.kind] ?? condition.kind}
      </Badge>
      <span
        className={cn(
          'text-sm font-medium break-words',
          isCompactView && 'text-xs',
        )}
      >
        {condition.name}
      </span>
      {condition.severity && (
        <span className="text-muted-foreground text-xs">
          {condition.severity}
        </span>
      )}
    </div>
    {(condition.effect || condition.notes) && (
      <p className="text-muted-foreground text-xs break-words">
        {[condition.effect, condition.notes].filter(Boolean).join(' · ')}
      </p>
    )}
  </>
);

/**
 * ─── LANDMARK: CONDITIONS LIST ─────────────────────────────────────────────
 * Единый список состояний Безумия/Порчи для DH1 и DH2: тип, название,
 * степень, эффект, заметки и источник. Счётчики остаются отдельно, никаких
 * автоматических порогов и бросков нет. Компонент общий — правила редакций
 * живут в их модулях, а структура записи (`ConditionEntry`) — в
 * `@/games/shared/types`.
 */
export function ConditionsList<TEntry extends ConditionEntry = ConditionEntry>({
  conditions,
  onChange,
  kinds,
  sources,
  positiveKinds,
  editing,
  isCompactView,
  labels,
}: ConditionsListProps<TEntry>) {
  // В гостевой ссылке порядок менять некому: ручки не показываем.
  const { readOnly, editMode, setEditMode } = useCharacterContext();
  const registry = useSheetSaveRegistryStore();
  const list = conditions ?? [];
  const visible = list.filter((condition) => condition.name.trim() !== '');

  const patch = (index: number, next: Partial<TEntry>) => {
    onChange(
      list.map((condition, position) =>
        position === index ? { ...condition, ...next } : condition,
      ),
    );
  };

  const remove = (index: number) => {
    onChange(list.filter((_, position) => position !== index));
  };

  const add = () => {
    // Add виден и в просмотре: клик включает общую правку листа, а новая
    // пустая строка уходит в черновик секции (и отбрасывается при выходе,
    // если её не заполнили).
    if (!editMode) setEditMode(true);
    onChange([
      ...list,
      {
        id: createConditionId(),
        kind: kinds[0] ?? '',
        name: '',
        source: sources[0],
      } as TEntry,
    ]);
    // Пустая строка не должна копить dirty: save секции её отфильтрует, а
    // при выходе из правки reset уберёт с экрана.
    registry.flushDirty();
  };

  const reorder = (from: number, to: number) => {
    if (from === to) return;
    const next = [...list];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    onChange(next);
  };

  /**
   * Перестановка в просмотре идёт по видимым строкам, а `onChange` ждёт
   * позиции в полном массиве: в редактировании там ещё живут пустые записи,
   * которые в просмотре скрыты. Индексы переводим через id, а не арифметикой.
   */
  const reorderVisible = (from: number, to: number) => {
    const fromId = visible[from]?.id;
    const toId = visible[to]?.id;
    if (!fromId || !toId) return;
    const fromIndex = list.findIndex((condition) => condition.id === fromId);
    const toIndex = list.findIndex((condition) => condition.id === toId);
    if (fromIndex < 0 || toIndex < 0) return;
    reorder(fromIndex, toIndex);
  };

  const visibleIds = visible.map((condition) => condition.id);
  const visibleLabels = Object.fromEntries(
    visible.map((condition) => [condition.id, condition.name || labels.name]),
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {labels.title ? (
          <h5
            className={cn(
              'text-muted-foreground text-xs font-medium tracking-wide uppercase',
              isCompactView && 'text-10px',
            )}
          >
            {labels.title}
          </h5>
        ) : (
          <span />
        )}
        {!readOnly && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="gap-1.5"
            onClick={add}
          >
            <Plus className="h-3.5 w-3.5" />
            {labels.add}
          </Button>
        )}
      </div>

      {!editing ? (
        visible.length === 0 ? (
          <p className="text-muted-foreground text-xs">{labels.empty}</p>
        ) : readOnly ? (
          <ul className="space-y-1.5">
            {visible.map((condition) => (
              <li key={condition.id} className="space-y-0.5">
                <ConditionViewEntry
                  condition={condition}
                  positive={positiveKinds?.includes(condition.kind) ?? false}
                  labels={labels}
                  isCompactView={isCompactView}
                />
              </li>
            ))}
          </ul>
        ) : (
          // Порядок — часть листа, и он не обязан ждать режима правки:
          // список состояний листают и во время игры.
          <SortableRows
            ids={visibleIds}
            labelById={visibleLabels}
            onReorder={reorderVisible}
          >
            <ul className="space-y-1.5">
              {visible.map((condition) => (
                <SortableItem
                  as="li"
                  key={condition.id}
                  id={condition.id}
                  label={condition.name || labels.name}
                  className="space-y-0.5"
                >
                  {(handle) => (
                    <ConditionViewEntry
                      condition={condition}
                      positive={
                        positiveKinds?.includes(condition.kind) ?? false
                      }
                      labels={labels}
                      isCompactView={isCompactView}
                      handle={handle}
                    />
                  )}
                </SortableItem>
              ))}
            </ul>
          </SortableRows>
        )
      ) : list.length === 0 ? (
        <p className="text-muted-foreground text-xs">{labels.empty}</p>
      ) : (
        <SortableRows
          ids={list.map((condition) => condition.id)}
          labelById={Object.fromEntries(
            list.map((condition) => [
              condition.id,
              condition.name || labels.name,
            ]),
          )}
          onReorder={reorder}
        >
          <div className="space-y-2">
            {list.map((condition, index) => (
              <SortableItem
                key={condition.id}
                id={condition.id}
                label={condition.name || labels.name}
                className="space-y-2 rounded-md border p-3"
              >
                {(handle) => (
                  <div className="space-y-2" data-testid="condition-entry">
                    <div className="flex items-center justify-between gap-2">
                      {handle}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm-touch"
                        aria-label={labels.remove}
                        onClick={() => remove(index)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-6">
                      <ConditionField
                        label={labels.kind}
                        className="sm:col-span-2"
                      >
                        <Select
                          value={condition.kind}
                          onValueChange={(value) =>
                            patch(index, { kind: value } as Partial<TEntry>)
                          }
                        >
                          <SelectTrigger
                            className="h-8"
                            aria-label={labels.kind}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {kinds.map((kind) => (
                              <SelectItem key={kind} value={kind}>
                                {labels.kindLabels[kind]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </ConditionField>
                      <ConditionField
                        label={labels.name}
                        className="sm:col-span-3"
                      >
                        <Input
                          value={condition.name}
                          aria-label={labels.name}
                          onChange={(event) =>
                            patch(index, {
                              name: event.target.value,
                            } as Partial<TEntry>)
                          }
                          className="h-8"
                        />
                      </ConditionField>
                      <ConditionField
                        label={labels.severity}
                        className="sm:col-span-1"
                      >
                        <Input
                          value={condition.severity ?? ''}
                          aria-label={labels.severity}
                          onChange={(event) =>
                            patch(index, {
                              severity: event.target.value,
                            } as Partial<TEntry>)
                          }
                          className="h-8"
                        />
                      </ConditionField>
                      <ConditionField
                        label={labels.effect}
                        className="sm:col-span-4"
                      >
                        <Input
                          value={condition.effect ?? ''}
                          aria-label={labels.effect}
                          onChange={(event) =>
                            patch(index, {
                              effect: event.target.value,
                            } as Partial<TEntry>)
                          }
                          className="h-8"
                        />
                      </ConditionField>
                      <ConditionField
                        label={labels.source}
                        className="sm:col-span-2"
                      >
                        <Select
                          value={condition.source ?? sources[0]}
                          onValueChange={(value) =>
                            patch(index, { source: value } as Partial<TEntry>)
                          }
                        >
                          <SelectTrigger
                            className="h-8"
                            aria-label={labels.source}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {sources.map((source) => (
                              <SelectItem key={source} value={source}>
                                {labels.sourceLabels[source]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </ConditionField>
                    </div>
                    <ConditionField label={labels.notes}>
                      <Textarea
                        value={condition.notes ?? ''}
                        aria-label={labels.notes}
                        onChange={(event) =>
                          patch(index, {
                            notes: event.target.value,
                          } as Partial<TEntry>)
                        }
                        className="min-h-[56px] text-sm"
                      />
                    </ConditionField>
                  </div>
                )}
              </SortableItem>
            ))}
          </div>
        </SortableRows>
      )}
    </div>
  );
}
