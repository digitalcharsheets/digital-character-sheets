import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { primitiveClickSelection } from '@/components/scene/scene-group-selection';
import {
  reorderPrimitives,
  reorderToken,
  selectionFromIds,
  type ScenePrimitive,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE LAYERS MODEL ─────────────────────────────────────────
 * Чистая логика панели слоёв (G5.1): z-порядок — порядок массива `primitives`
 * (снизу вверх), токены — отдельным списком после примитивов. Панель
 * показывает список сверху вниз, поэтому блоки строятся с конца массива.
 *
 * Группа (плоский `groupId`, ≥2 участника) показывается одним сворачиваемым
 * блоком на месте самого верхнего участника; при перемещении панель
 * «собирает» её участников рядом — это операция панели, а не свойство модели
 * (модель допускает несмежные группы). Поэтому перемещение считается по
 * блокам: элемент перескакивает соседний блок целиком (группа — как один
 * слой), а не отдельного участника. `reorderPrimitives`/`reorderToken`
 * используются там, где групп нет (одиночный ±1), а блочный алгоритм —
 * надстройка над ними для групп и краёв списка.
 *
 * Функции чистые и проверяются отдельно от DOM
 * (`tests/unit/scene/scene-layer-*.test.ts`).
 */

export type LayerMoveDirection = 'forward' | 'backward' | 'front' | 'back';

export interface LayerPrimitiveBlock {
  kind: 'primitive';
  key: string;
  primitive: ScenePrimitive;
  /** id блока в порядке z снизу вверх (у одиночного — один). */
  ids: string[];
  topIndex: number;
}

export interface LayerGroupBlock {
  kind: 'group';
  key: string;
  groupId: string;
  /** Участники сверху вниз — для отрисовки вложенных строк. */
  members: ScenePrimitive[];
  /** Участники снизу вверх — внутренний порядок сохраняется при переносе. */
  ids: string[];
  topIndex: number;
}

export type LayerBlock = LayerPrimitiveBlock | LayerGroupBlock;

export interface LayerFocusRow {
  key: string;
  kind: 'group' | 'primitive' | 'token';
  /** Блок, к которому относится строка (у участника группы — блок группы). */
  blockKey: string;
  /** Что выбирает строка: у группы — всех участников, у участника — его id. */
  primitiveIds: string[];
  tokenIds: string[];
  primitive?: ScenePrimitive;
  token?: SceneToken;
  groupId?: string;
  block?: LayerBlock;
}

/** Ключ строки примитива в DOM и состоянии активной строки. */
export function primitiveLayerKey(id: string): string {
  return `sp:${id}`;
}

/** Ключ строки токена. */
export function tokenLayerKey(id: string): string {
  return `tk:${id}`;
}

/** Ключ заголовка группы. */
export function groupLayerKey(groupId: string): string {
  return `grp:${groupId}`;
}

/**
 * Блоки примитивов сверху вниз: одиночные фигуры и группы (≥2 участника).
 * Группа встаёт на место своего верхнего участника; участники внутри — в
 * порядке z сверху вниз. Одиночный `groupId` (остаток после ручной правки)
 * показывается обычной строкой.
 */
export function buildLayerBlocks(scene: SceneRecord): LayerBlock[] {
  const counts = new Map<string, number>();
  for (const primitive of scene.primitives) {
    if (primitive.groupId === undefined) continue;
    counts.set(primitive.groupId, (counts.get(primitive.groupId) ?? 0) + 1);
  }
  const grouped = new Map<string, ScenePrimitive[]>();
  for (const primitive of scene.primitives) {
    const groupId = primitive.groupId;
    if (groupId === undefined || (counts.get(groupId) ?? 0) < 2) continue;
    const list = grouped.get(groupId);
    if (list) list.push(primitive);
    else grouped.set(groupId, [primitive]);
  }
  const blocks: LayerBlock[] = [];
  const emitted = new Set<string>();
  for (let index = scene.primitives.length - 1; index >= 0; index -= 1) {
    const primitive = scene.primitives[index];
    const groupId = primitive.groupId;
    if (groupId !== undefined && (counts.get(groupId) ?? 0) >= 2) {
      if (emitted.has(groupId)) continue;
      emitted.add(groupId);
      const members = grouped.get(groupId) ?? [primitive];
      blocks.push({
        kind: 'group',
        key: groupLayerKey(groupId),
        groupId,
        members: [...members].reverse(),
        ids: members.map((member) => member.id),
        topIndex: index,
      });
      continue;
    }
    blocks.push({
      kind: 'primitive',
      key: primitiveLayerKey(primitive.id),
      primitive,
      ids: [primitive.id],
      topIndex: index,
    });
  }
  return blocks;
}

/**
 * Плоский порядок строк для навигации и диапазонов: блоки сверху вниз,
 * участники раскрытой группы внутри блока, затем токены (перевёрнутый
 * массив, как и блоки). Свёрнутая группа даёт только строку-заголовок.
 */
export function buildLayerFocusRows(
  scene: SceneRecord,
  blocks: readonly LayerBlock[],
  collapsed: ReadonlySet<string>,
): LayerFocusRow[] {
  const rows: LayerFocusRow[] = [];
  for (const block of blocks) {
    if (block.kind === 'group') {
      rows.push({
        key: block.key,
        kind: 'group',
        blockKey: block.key,
        primitiveIds: block.ids,
        tokenIds: [],
        groupId: block.groupId,
        block,
      });
      if (collapsed.has(block.groupId)) continue;
      for (const member of block.members) {
        rows.push({
          key: primitiveLayerKey(member.id),
          kind: 'primitive',
          blockKey: block.key,
          primitiveIds: [member.id],
          tokenIds: [],
          primitive: member,
          groupId: block.groupId,
          block,
        });
      }
      continue;
    }
    rows.push({
      key: block.key,
      kind: 'primitive',
      blockKey: block.key,
      primitiveIds: block.ids,
      tokenIds: [],
      primitive: block.primitive,
      block,
    });
  }
  for (const token of [...scene.tokens].reverse()) {
    rows.push({
      key: tokenLayerKey(token.id),
      kind: 'token',
      blockKey: tokenLayerKey(token.id),
      primitiveIds: [],
      tokenIds: [token.id],
      token,
    });
  }
  return rows;
}

/** Ключи блоков примитивов, задетых выбранными id (группа — любой участник). */
export function selectedLayerBlockKeys(
  blocks: readonly LayerBlock[],
  primitiveIds: readonly string[],
): Set<string> {
  const selected = new Set(primitiveIds);
  const keys = new Set<string>();
  for (const block of blocks) {
    if (block.ids.some((id) => selected.has(id))) keys.add(block.key);
  }
  return keys;
}

/** Диапазон строк (включительно) в наборе id для Shift-клика. */
export function rangeLayerSelection(
  rows: readonly LayerFocusRow[],
  fromKey: string,
  toKey: string,
): { primitiveIds: string[]; tokenIds: string[] } | null {
  const from = rows.findIndex((row) => row.key === fromKey);
  const to = rows.findIndex((row) => row.key === toKey);
  if (from < 0 || to < 0) return null;
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const primitiveIds: string[] = [];
  const tokenIds: string[] = [];
  for (let index = start; index <= end; index += 1) {
    primitiveIds.push(...rows[index].primitiveIds);
    tokenIds.push(...rows[index].tokenIds);
  }
  return {
    primitiveIds: [...new Set(primitiveIds)],
    tokenIds: [...new Set(tokenIds)],
  };
}

function isSameOrder(
  left: readonly string[],
  right: readonly string[],
): boolean {
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

/** Один шаг выбранных блоков навстречу соседнему невыбранному блоку. */
function stepBlocks<T>(
  display: readonly T[],
  selected: (item: T) => boolean,
  direction: 'forward' | 'backward',
): T[] {
  const result = [...display];
  if (direction === 'forward') {
    let index = 0;
    while (index < result.length) {
      if (!selected(result[index])) {
        index += 1;
        continue;
      }
      let end = index;
      while (end + 1 < result.length && selected(result[end + 1])) end += 1;
      if (index > 0 && !selected(result[index - 1])) {
        const above = result[index - 1];
        const run = result.slice(index, end + 1);
        result.splice(index - 1, end - index + 2, ...run, above);
        index = end + 1;
      } else {
        index = end + 1;
      }
    }
    return result;
  }
  let index = result.length - 1;
  while (index >= 0) {
    if (!selected(result[index])) {
      index -= 1;
      continue;
    }
    let start = index;
    while (start - 1 >= 0 && selected(result[start - 1])) start -= 1;
    if (index < result.length - 1 && !selected(result[index + 1])) {
      const below = result[index + 1];
      const run = result.slice(start, index + 1);
      result.splice(start, index - start + 2, below, ...run);
      index = start - 2;
    } else {
      index = start - 1;
    }
  }
  return result;
}

function moveBlocks<T>(
  display: readonly T[],
  selected: (item: T) => boolean,
  direction: LayerMoveDirection,
  keyOf: (item: T) => string,
): T[] | null {
  if (!display.some(selected)) return null;
  if (direction === 'forward' || direction === 'backward') {
    const stepped = stepBlocks(display, selected, direction);
    return isSameOrder(stepped.map(keyOf), display.map(keyOf)) ? null : stepped;
  }
  const picked = display.filter(selected);
  const rest = display.filter((item) => !selected(item));
  return direction === 'front' ? [...picked, ...rest] : [...rest, ...picked];
}

/**
 * Переместить выбранные примитивы как блоки. Без групп и для ±1 работает
 * ровно как `reorderPrimitives`; группы пересекаются целиком, чтобы строка
 * в панели реально меняла место в списке, а участники оставались рядом.
 */
export function movePrimitiveLayers(
  scene: SceneRecord,
  primitiveIds: readonly string[],
  direction: LayerMoveDirection,
): SceneRecord {
  const existing = new Set(scene.primitives.map((primitive) => primitive.id));
  const ids = [...new Set(primitiveIds)].filter((id) => existing.has(id));
  if (ids.length === 0) return scene;
  const blocks = buildLayerBlocks(scene);
  const hasGroups = blocks.some((block) => block.kind === 'group');
  if (!hasGroups && (direction === 'forward' || direction === 'backward')) {
    const next = reorderPrimitives(scene, ids, direction);
    return isSameOrder(
      next.primitives.map((primitive) => primitive.id),
      scene.primitives.map((primitive) => primitive.id),
    )
      ? scene
      : next;
  }
  const selected = new Set(ids);
  const nextBlocks = moveBlocks(
    blocks,
    (block) => block.ids.some((id) => selected.has(id)),
    direction,
    (block) => block.key,
  );
  if (!nextBlocks) return scene;
  const primitives: ScenePrimitive[] = [];
  for (const block of [...nextBlocks].reverse()) {
    if (block.kind === 'group') {
      primitives.push(...[...block.members].reverse());
    } else {
      primitives.push(block.primitive);
    }
  }
  return { ...scene, primitives };
}

/** Переместить выбранные токены: одиночный ±1 — `reorderToken`, остальное — блоками. */
export function moveTokenLayers(
  scene: SceneRecord,
  tokenIds: readonly string[],
  direction: LayerMoveDirection,
): SceneRecord {
  const existing = new Set(scene.tokens.map((token) => token.id));
  const ids = [...new Set(tokenIds)].filter((id) => existing.has(id));
  if (ids.length === 0) return scene;
  if (
    ids.length === 1 &&
    (direction === 'forward' || direction === 'backward')
  ) {
    return reorderToken(scene, ids[0], direction);
  }
  const display = [...scene.tokens].reverse();
  const selected = new Set(ids);
  const nextDisplay = moveBlocks(
    display,
    (token) => selected.has(token.id),
    direction,
    (token) => token.id,
  );
  if (!nextDisplay) return scene;
  const tokens = [...nextDisplay].reverse();
  return { ...scene, tokens };
}

/** Переместить и примитивы, и токены выбранного; без изменений — тот же объект. */
export function moveLayers(
  scene: SceneRecord,
  target: { primitiveIds: readonly string[]; tokenIds: readonly string[] },
  direction: LayerMoveDirection,
): SceneRecord {
  let next = scene;
  if (target.primitiveIds.length > 0) {
    next = movePrimitiveLayers(next, target.primitiveIds, direction);
  }
  if (target.tokenIds.length > 0) {
    next = moveTokenLayers(next, target.tokenIds, direction);
  }
  return next;
}

/** Можно ли сдвинуть строку в направлении: у края списка кнопка выключена. */
export function canMoveLayerRow(
  scene: SceneRecord,
  blocks: readonly LayerBlock[],
  row: LayerFocusRow,
  direction: LayerMoveDirection,
): boolean {
  let index: number;
  let size: number;
  if (row.kind === 'token') {
    const tokens = [...scene.tokens].reverse();
    index = tokens.findIndex((token) => token.id === row.token?.id);
    size = tokens.length;
  } else {
    index = blocks.findIndex((block) => block.key === row.blockKey);
    size = blocks.length;
  }
  if (index < 0) return false;
  if (direction === 'forward' || direction === 'front') return index > 0;
  return index < size - 1;
}

export function rowMatchesSelection(
  row: LayerFocusRow,
  selectedPrimitives: ReadonlySet<string>,
  selectedTokens: ReadonlySet<string>,
): boolean {
  if (row.kind === 'token') {
    return row.token !== undefined && selectedTokens.has(row.token.id);
  }
  if (row.kind === 'group') {
    return row.primitiveIds.some((id) => selectedPrimitives.has(id));
  }
  return (
    row.primitive !== undefined && selectedPrimitives.has(row.primitive.id)
  );
}

export function rowTarget(row: LayerFocusRow): {
  primitiveIds: string[];
  tokenIds: string[];
} {
  if (row.kind === 'token') return { primitiveIds: [], tokenIds: row.tokenIds };
  if (row.kind === 'group') {
    return { primitiveIds: row.block?.ids ?? row.primitiveIds, tokenIds: [] };
  }
  return {
    primitiveIds: row.primitive ? [row.primitive.id] : row.primitiveIds,
    tokenIds: [],
  };
}

export function rowPlainSelection(
  scene: SceneRecord,
  row: LayerFocusRow,
): SceneSelection {
  if (row.kind === 'token') {
    return selectionFromIds([], row.tokenIds);
  }
  if (row.kind === 'group') {
    return selectionFromIds(row.block?.ids ?? row.primitiveIds, []);
  }
  return row.primitive
    ? primitiveClickSelection(scene, row.primitive.id, false)
    : selectionFromIds(row.primitiveIds, []);
}

/** Блок, который выбирается и двигается кнопками строки. */
export function rowBlockSelection(row: LayerFocusRow): SceneSelection {
  if (row.kind === 'token') return selectionFromIds([], row.tokenIds);
  if (row.kind === 'group') {
    return selectionFromIds(row.block?.ids ?? row.primitiveIds, []);
  }
  if (row.groupId !== undefined && row.block?.kind === 'group') {
    return selectionFromIds(row.block.ids, []);
  }
  return selectionFromIds(row.primitiveIds, []);
}
