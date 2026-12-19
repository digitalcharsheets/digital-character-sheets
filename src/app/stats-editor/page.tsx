// src/app/stats-editor/page.tsx
'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import { Check, Save } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { resolveCharacterSystemId } from '@/games/character-system';
import type { AnyGameModule } from '@/games/registry-meta';
import type {
  BulkEditorTab,
  BulkEditorTable,
  BulkEditorValue,
} from '@/games/types';
import { useAllGameUiSlots } from '@/hooks/use-game-ui-slots';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import { normalizeBulkValues } from '@/lib/bulk-editor-values';
import { subscribeCharacterSaveResults } from '@/lib/character-save-events';
import { currentPathname, loginPath } from '@/lib/routes';
import { type Character } from '@/lib/types';

/**
 * ─── LANDMARK: BULK EDITOR HOST ────────────────────────────────────────────
 * Массовый редактор. Ядро рисует оболочку (шапку, вкладки, кнопку «сохранить
 * всё», состояние сохранения) и общую таблицу, а колонки, значения, подписи и
 * сборку патча отдают плагины слотом `BulkEditor` (`ui.BulkEditor`).
 * Поэтому здесь нет игровых констант и ветвлений по системе.
 *
 * Вкладки собираются из плагинов: `stats` — общая (карточки идут отдельными
 * блоками), вкладки жизненных показателей — свои у каждой игры/редакции.
 */

interface TableEdit {
  values: Record<string, BulkEditorValue>;
  saved: boolean;
}

/** tableKey → characterId → правка. */
type EditsState = Record<string, Record<string, TableEdit>>;

interface BulkTableEntry {
  module: AnyGameModule;
  table: BulkEditorTable<any>;
}

function tableKey(module: AnyGameModule, table: BulkEditorTable<any>): string {
  return `${module.id}:${table.id}`;
}

function charactersFor(
  moduleId: string,
  characters: readonly Character[],
): Character[] {
  return characters.filter(
    (character) => resolveCharacterSystemId(character) === moduleId,
  );
}

/**
 * «Сохранено» — это ответ сервера, а не клик. Отмечаем только те таблицы,
 * которые реально ждут подтверждения: у одного персонажа их несколько
 * (характеристики и статы), и сохранение одной не должно гасить кнопку другой.
 */
function setCharacterRowsSaved(
  edits: EditsState,
  charId: string,
  tables: ReadonlySet<string>,
  saved: boolean,
): EditsState {
  let changed = false;
  const next: EditsState = {};
  for (const [key, rows] of Object.entries(edits)) {
    const edit = rows[charId];
    if (!edit || !tables.has(key) || edit.saved === saved) {
      next[key] = rows;
      continue;
    }
    changed = true;
    next[key] = { ...rows, [charId]: { ...edit, saved } };
  }
  return changed ? next : edits;
}

/** Пачка «сохранить всё»: баннер показываем после подтверждения всех строк. */
interface SaveAllGroup {
  message: string;
  remaining: Set<string>;
}

function BulkTableCard({
  module,
  table,
  characters,
  edits,
  onChange,
  onSave,
}: {
  module: AnyGameModule;
  table: BulkEditorTable<any>;
  characters: readonly Character[];
  edits: Record<string, TableEdit>;
  onChange: (charId: string, columnKey: string, raw: string) => void;
  onSave: (charId: string) => void;
}) {
  const { t, tUnsafe } = useTranslation();
  const { isSmallScreen } = useViewportFlags();
  const editionName = table.editionNameKey
    ? tUnsafe(table.editionNameKey)
    : undefined;
  const count = `(${characters.length})`;
  const title = editionName
    ? `${tUnsafe(table.titleKey)} · ${editionName} ${count}`
    : `${tUnsafe(table.titleKey)} ${count}`;
  const gapClass = table.gap === 2 ? 'gap-2' : 'gap-1';
  const gridTemplate =
    table.gridTemplate ?? `180px repeat(${table.columns.length}, 1fr) 60px`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{tUnsafe(table.descriptionKey)}</CardDescription>
      </CardHeader>
      <CardContent>
        {/*
          Телефон: карточка на персонажа, поля в две колонки с подписями —
          таблица с min-width 700–900 px на 412 px показывала только левую
          половину и резала значения посреди слова.
        */}
        {isSmallScreen && (
          <div className="space-y-3">
            {characters.map((character) => {
              const edit = edits[character.id];
              if (!edit) return null;
              return (
                <div
                  key={character.id}
                  className="space-y-2 rounded-lg border p-3"
                  data-testid={`bulk-card-${module.id}-${table.id}`}
                >
                  <p className="truncate text-sm font-semibold">
                    {character.name}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {table.columns.map((column) => (
                      <label key={column.key} className="space-y-1">
                        <span className="text-muted-foreground text-10px block leading-tight font-semibold uppercase">
                          {tUnsafe(column.labelKey)}
                        </span>
                        <Input
                          type={column.type ?? 'number'}
                          value={edit.values[column.key] ?? ''}
                          min={column.min}
                          max={column.max}
                          aria-label={tUnsafe(column.labelKey)}
                          onChange={(event) =>
                            onChange(
                              character.id,
                              column.key,
                              event.target.value,
                            )
                          }
                          className="h-8 text-center text-sm"
                        />
                      </label>
                    ))}
                  </div>
                  <Button
                    size="sm"
                    variant={edit.saved ? 'outline' : 'default'}
                    onClick={() => onSave(character.id)}
                    className="w-full"
                  >
                    {edit.saved ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        )}

        {!isSmallScreen && (
          <div className="overflow-x-auto">
            <div className="space-y-2" style={{ minWidth: table.minWidth }}>
              <div
                className={`text-muted-foreground grid items-center ${gapClass} border-b pb-2 text-xs font-semibold`}
                style={{ gridTemplateColumns: gridTemplate }}
              >
                <span>{t('common.characterName')}</span>
                {table.columns.map((column) => (
                  <span key={column.key} className="text-center">
                    {tUnsafe(column.labelKey)}
                  </span>
                ))}
                <span></span>
              </div>

              {characters.map((character) => {
                const edit = edits[character.id];
                if (!edit) return null;
                return (
                  <div
                    key={character.id}
                    className={`grid items-center ${gapClass}`}
                    style={{ gridTemplateColumns: gridTemplate }}
                    data-testid={`bulk-row-${module.id}-${table.id}`}
                  >
                    <span
                      className="truncate text-sm font-medium"
                      title={character.name}
                    >
                      {character.name}
                    </span>
                    {table.columns.map((column) => (
                      <Input
                        key={column.key}
                        type={column.type ?? 'number'}
                        value={edit.values[column.key] ?? ''}
                        min={column.min}
                        max={column.max}
                        aria-label={tUnsafe(column.labelKey)}
                        onChange={(event) =>
                          onChange(character.id, column.key, event.target.value)
                        }
                        className="h-8 text-center text-sm"
                      />
                    ))}
                    <Button
                      size="sm"
                      variant={edit.saved ? 'outline' : 'default'}
                      onClick={() => onSave(character.id)}
                    >
                      {edit.saved ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function StatsEditorPage() {
  const { user, isUserLoading } = useLocalAuth();
  const { characters, updateCharacter, isLoaded, hasPendingSaves } =
    useCharacterContext();
  const { t, tUnsafe } = useTranslation();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState('stats');
  const [edits, setEdits] = useState<EditsState>({});
  const [saveStatus, setSaveStatus] = useState('');
  const [saveError, setSaveError] = useState(false);
  /**
   * Персонаж → таблицы, которые ждут подтверждения. Одна правка может уйти
   * в очередь вместе со следующей (coalescing), поэтому подтверждение ищем
   * по id, а не по факту клика.
   */
  const pendingRowTablesRef = useRef(new Map<string, Set<string>>());
  /** Персонаж → текст баннера, который покажем после подтверждения строки. */
  const pendingMessagesRef = useRef(new Map<string, string>());
  const pendingSaveAllRef = useRef<SaveAllGroup | null>(null);

  const flashStatus = useCallback((message: string) => {
    setSaveStatus(message);
    setTimeout(() => setSaveStatus(''), 3000);
  }, []);

  const rememberPendingSave = (
    charId: string,
    table: string,
    message: string,
  ) => {
    const tables = pendingRowTablesRef.current.get(charId) ?? new Set<string>();
    tables.add(table);
    pendingRowTablesRef.current.set(charId, tables);
    pendingMessagesRef.current.set(charId, message);
  };

  /**
   * «Сохранено» и успешный баннер — только по подтверждению сервера. Ошибка
   * снимает флаг, но ожидание оставляет: очередь повторит отправку, и поздний
   * успех всё равно должен закрыть строку.
   */
  useEffect(() => {
    return subscribeCharacterSaveResults((id, ok) => {
      if (!ok) {
        const tables = pendingRowTablesRef.current.get(id);
        if (tables) {
          setEdits((previous) =>
            setCharacterRowsSaved(previous, id, tables, false),
          );
        }
        setSaveError(true);
        // Старый зелёный баннер не должен висеть рядом с ошибкой.
        setSaveStatus('');
        return;
      }
      // Пока в очереди есть более новая правка, подтверждение промежуточное:
      // строка ещё не равна серверу.
      if (hasPendingSaves(id)) return;
      const tables = pendingRowTablesRef.current.get(id);
      if (!tables) return;
      setEdits((previous) => setCharacterRowsSaved(previous, id, tables, true));
      pendingRowTablesRef.current.delete(id);
      // Ошибку снимаем только когда очередь опустела полностью: у другой
      // строки может остаться окончательно неудачное сохранение.
      if (!hasPendingSaves()) setSaveError(false);
      const message = pendingMessagesRef.current.get(id);
      pendingMessagesRef.current.delete(id);
      const group = pendingSaveAllRef.current;
      if (group) {
        group.remaining.delete(id);
        if (group.remaining.size === 0) {
          pendingSaveAllRef.current = null;
          flashStatus(group.message);
        }
        return;
      }
      if (message) flashStatus(message);
    });
  }, [flashStatus, hasPendingSaves]);

  const [modules, setModules] = useState<AnyGameModule[]>([]);
  useEffect(() => {
    let active = true;
    void import('@/games/registry').then((registry) => {
      if (active) setModules([...registry.listGameModules()]);
    });
    return () => {
      active = false;
    };
  }, []);
  const slotsById = useAllGameUiSlots();
  const tables = useMemo<BulkTableEntry[]>(
    () =>
      modules.flatMap((module) =>
        (slotsById[module.id]?.BulkEditor ?? []).map((table) => ({
          module,
          table,
        })),
      ),
    [modules, slotsById],
  );

  const tabs = useMemo<BulkEditorTab[]>(() => {
    const merged = new Map<string, BulkEditorTab>();
    for (const { table } of tables) {
      if (!merged.has(table.tab.id)) merged.set(table.tab.id, table.tab);
    }
    return [...merged.values()].sort(
      (a, b) => a.order - b.order || a.id.localeCompare(b.id),
    );
  }, [tables]);

  useEffect(() => {
    if (!isLoaded) return;
    // Сохраняем уже введённые значения: контекст обновляет `characters` после
    // каждой правки, и полная переинициализация стирала бы ввод (в т.ч.
    // нормализованное значение сразу после Save).
    setEdits((previous) => {
      const next: EditsState = {};
      for (const { module, table } of tables) {
        const key = tableKey(module, table);
        const oldRows = previous[key] ?? {};
        const rows: Record<string, TableEdit> = {};
        for (const character of charactersFor(module.id, characters)) {
          const existing = oldRows[character.id];
          if (existing) {
            rows[character.id] = existing;
            continue;
          }
          const values: Record<string, BulkEditorValue> = {};
          for (const column of table.columns) {
            values[column.key] = column.value(character);
          }
          rows[character.id] = { values, saved: false };
        }
        next[key] = rows;
      }
      return next;
    });
  }, [isLoaded, characters, tables]);

  const tabCount = (tabId: string): number =>
    tables
      .filter(({ table }) => table.tab.id === tabId)
      .reduce(
        (total, { module }) =>
          total + charactersFor(module.id, characters).length,
        0,
      );

  const handleChange = (
    module: AnyGameModule,
    table: BulkEditorTable<any>,
    charId: string,
    columnKey: string,
    raw: string,
  ) => {
    const column = table.columns.find((item) => item.key === columnKey);
    const value: BulkEditorValue =
      column?.type === 'text' ? raw : parseInt(raw, 10) || 0;
    const key = tableKey(module, table);
    // Правка после клика «сохранить» делает подтверждение устаревшим: летящий
    // на сервер батч содержит прежние значения, а в строке уже новые. Галочку
    // по нему ставить нельзя — иначе «сохранено» врёт о том, что видно.
    const pendingTables = pendingRowTablesRef.current.get(charId);
    if (pendingTables?.delete(key)) {
      if (pendingTables.size === 0) {
        pendingRowTablesRef.current.delete(charId);
        pendingMessagesRef.current.delete(charId);
      }
      // «Сохранить всё» уже не может закончиться баннером «всё сохранено».
      pendingSaveAllRef.current = null;
    }
    setEdits((previous) => {
      const rows = previous[key];
      const edit = rows?.[charId];
      if (!rows || !edit) return previous;
      return {
        ...previous,
        [key]: {
          ...rows,
          [charId]: {
            values: { ...edit.values, [columnKey]: value },
            saved: false,
          },
        },
      };
    });
  };

  const patchFor = (
    table: BulkEditorTable<any>,
    character: Character,
    edit: TableEdit,
  ) =>
    table.apply(character, normalizeBulkValues(table, edit.values)) as Record<
      string,
      unknown
    >;

  const handleSaveRow = (
    module: AnyGameModule,
    table: BulkEditorTable<any>,
    charId: string,
  ) => {
    const key = tableKey(module, table);
    const edit = edits[key]?.[charId];
    const character = characters.find((item) => item.id === charId);
    if (!edit || !character) return;
    const values = normalizeBulkValues(table, edit.values);
    rememberPendingSave(
      charId,
      key,
      `${tUnsafe(table.saveOneKey)} "${character.name || 'Unnamed'}"`,
    );
    setSaveError(false);
    updateCharacter(charId, table.apply(character, values) as never);
    // `saved` не выставляем: зелёная галочка и баннер ждут ответа сервера.
    setEdits((previous) => ({
      ...previous,
      [key]: { ...previous[key], [charId]: { values, saved: false } },
    }));
  };

  const handleSaveAll = (tab: BulkEditorTab) => {
    const next: EditsState = { ...edits };
    const awaiting = new Set<string>();
    for (const { module, table } of tables) {
      if (table.tab.id !== tab.id) continue;
      const key = tableKey(module, table);
      const rows = edits[key] ?? {};
      for (const [charId, edit] of Object.entries(rows)) {
        const character = characters.find((item) => item.id === charId);
        if (!character) continue;
        const values = normalizeBulkValues(table, edit.values);
        rememberPendingSave(charId, key, '');
        updateCharacter(charId, table.apply(character, values) as never);
        next[key] = { ...next[key], [charId]: { values, saved: false } };
        awaiting.add(charId);
      }
    }
    setEdits(next);
    setSaveError(false);
    if (awaiting.size === 0) {
      // Сохранять нечего — ждать подтверждения не от чего.
      flashStatus(tUnsafe(tab.saveAllDoneKey));
      return;
    }
    pendingSaveAllRef.current = {
      message: tUnsafe(tab.saveAllDoneKey),
      remaining: awaiting,
    };
  };

  // isUserLoading: сессия читается из localStorage в useEffect, поэтому на
  // первом рендере user ещё null. Без этой проверки прямой заход на
  // /stats-editor (закладка, F5) всегда выкидывал на /login.
  if (!isUserLoading && !user) {
    router.push(loginPath(currentPathname()));
    return null;
  }

  if (isUserLoading || !isLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">{t('common.loadingCharacters')}</p>
      </div>
    );
  }

  const activeTabDescriptor =
    tabs.find((tab) => tab.id === activeTab) ?? tabs[0];
  const activeTables = tables
    .filter(({ table }) => table.tab.id === activeTabDescriptor?.id)
    .sort(
      (a, b) =>
        a.table.order - b.table.order ||
        a.table.id.localeCompare(b.table.id, 'en'),
    );

  return (
    <AppFrame variant="stats" width="standard" header={{}}>
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader
          title={t('common.bulkEditor')}
          description={t('common.bulkEditorDesc')}
        />
        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <Button
              key={tab.id}
              variant={
                activeTabDescriptor?.id === tab.id ? 'default' : 'outline'
              }
              size="sm"
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.showCount
                ? `${tUnsafe(tab.labelKey)} (${tabCount(tab.id)})`
                : tUnsafe(tab.labelKey)}
            </Button>
          ))}
        </div>

        {saveStatus && (
          <Alert variant="success">
            <AlertDescription className="flex items-center gap-2">
              <Check className="h-4 w-4" />
              {saveStatus}
            </AlertDescription>
          </Alert>
        )}

        {saveError && (
          <Alert
            variant="destructive"
            role="alert"
            data-testid="bulk-save-error"
          >
            <AlertDescription>
              <p className="font-medium">{t('common.saveFailed')}</p>
              <p className="mt-1">{t('common.saveFailedDesc')}</p>
            </AlertDescription>
          </Alert>
        )}

        {activeTabDescriptor && (
          <div className="space-y-6">
            <div className="flex justify-end">
              <Button onClick={() => handleSaveAll(activeTabDescriptor)}>
                <Save className="mr-2 h-4 w-4" />{' '}
                {tUnsafe(activeTabDescriptor.saveAllLabelKey)}
              </Button>
            </div>

            {tabCount(activeTabDescriptor.id) === 0 &&
            activeTabDescriptor.emptyKey ? (
              <Card>
                <CardContent className="text-muted-foreground py-12 text-center">
                  {tUnsafe(activeTabDescriptor.emptyKey)}
                </CardContent>
              </Card>
            ) : (
              activeTables.map(({ module, table }) => {
                const rows = charactersFor(module.id, characters);
                if (rows.length === 0) return null;
                return (
                  <BulkTableCard
                    key={tableKey(module, table)}
                    module={module}
                    table={table}
                    characters={rows}
                    edits={edits[tableKey(module, table)] ?? {}}
                    onChange={(charId, columnKey, raw) =>
                      handleChange(module, table, charId, columnKey, raw)
                    }
                    onSave={(charId) => handleSaveRow(module, table, charId)}
                  />
                );
              })
            )}
          </div>
        )}

        {characters.length === 0 && (
          <Card>
            <CardContent className="text-muted-foreground py-12 text-center">
              {t('common.noCharactersFound')}
            </CardContent>
          </Card>
        )}
      </div>
    </AppFrame>
  );
}
