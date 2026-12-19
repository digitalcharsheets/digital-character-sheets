'use client';

import { useCallback, useRef, type RefObject } from 'react';

import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { TranslationKey } from '@/lib/i18n';
import {
  copySceneSelectionToJson,
  parseSceneClipboard,
  pasteSceneClipboard,
  primitiveMoveBounds,
  SCENE_SNAP,
  selectionCount,
  selectionFromIds,
  type SceneClipboardPasteReason,
  type SceneClipboardPayload,
  type ScenePoint,
  type SceneRecord,
} from '@/lib/scene';

import type { SceneSelection as EditorSceneSelection } from './scene-editor-types';

/**
 * ─── LANDMARK: SCENE CLIPBOARD ────────────────────────────────────────────
 * Copy/paste выделения (G5.3) через системный буфер JSON и запасной
 * in-memory снимок. Формат и все проверки — в `@/lib/scene` (`clipboard`):
 * новые id, ремап плоских групп, снятие `memberId`/`characterId` у чужого
 * стола, клэмп, лимиты 300/64/600, один шаг undo на вставку.
 *
 * Стол запоминается вместе с последней копией: вставка считается «своим
 * столом» только если в системном буфере лежит ровно этот же снимок (или
 * чтение буфера недоступно и мы взяли in-memory копию) и стол совпадает.
 * Иначе источник неизвестен/чужой — ссылки на листы снимаются: безопаснее
 * потерять привязку, чем показать чужого персонажа в своей сцене.
 *
 * Сдвиг копий внутрь сетки назначения считается здесь (как раньше в
 * контроллере): `pasteSceneClipboard` клэмпит по краям, но объект, целиком
 * выехавший за правый край, «сплющился» бы; сдвиг сохраняет геометрию.
 * Копия шире/выше холста назначения не вставляется — тост о лимите.
 */

export interface SceneMemoryClipboard {
  json: string;
  partyId: string;
}

export interface UseSceneClipboardOptions {
  partyId: string;
  sceneRef: RefObject<SceneRecord | null>;
  selection: EditorSceneSelection;
  readOnly: boolean;
  mutate: (next: SceneRecord) => void;
  setSelection: (selection: EditorSceneSelection) => void;
}

/** Ключ тоста для отказа вставки. */
export function pasteFailureToastKey(
  reason: SceneClipboardPasteReason | 'too-large',
): TranslationKey {
  switch (reason) {
    case 'empty':
      return 'scenes.pasteEmpty';
    case 'invalid-json':
    case 'invalid-format':
      return 'scenes.pasteInvalid';
    case 'unsupported-version':
      return 'scenes.pasteUnsupported';
    case 'invalid-payload':
      return 'scenes.pasteInvalidPayload';
    case 'limit-primitives':
    case 'limit-tokens':
    case 'limit-points':
    case 'too-large':
      return 'scenes.actionLimit';
  }
}

interface PayloadBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function payloadBounds(payload: SceneClipboardPayload): PayloadBounds | null {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const primitive of payload.primitives) {
    const bounds = primitiveMoveBounds(primitive);
    left = Math.min(left, bounds.x);
    top = Math.min(top, bounds.y);
    right = Math.max(right, bounds.x + bounds.w);
    bottom = Math.max(bottom, bounds.y + bounds.h);
  }
  for (const token of payload.tokens) {
    left = Math.min(left, token.x);
    top = Math.min(top, token.y);
    right = Math.max(right, token.x + token.size);
    bottom = Math.max(bottom, token.y + token.size);
  }
  if (!Number.isFinite(left)) return null;
  return { left, top, right, bottom };
}

/**
 * Сдвиг копий до клэмпа, в клетках: целиком влезающий снимок сдвигается
 * внутрь сетки (как Shift-вставка), слишком большой — `'too-large'`.
 */
export function computePasteOffset(
  scene: SceneRecord,
  payload: SceneClipboardPayload,
): ScenePoint | 'too-large' {
  let bounds: PayloadBounds | null;
  try {
    bounds = payloadBounds(payload);
  } catch {
    // Битый примитив в payload: сдвиг не нужен, причину назовёт ядро.
    return { x: 0, y: 0 };
  }
  if (!bounds) return { x: 0, y: 0 };
  if (
    bounds.right - bounds.left > scene.grid.cols ||
    bounds.bottom - bounds.top > scene.grid.rows
  ) {
    return 'too-large';
  }
  let dx = 0;
  let dy = 0;
  if (bounds.right > scene.grid.cols) {
    dx = Math.floor((scene.grid.cols - bounds.right) / SCENE_SNAP) * SCENE_SNAP;
  } else if (bounds.left < 0) {
    dx = Math.ceil(-bounds.left / SCENE_SNAP) * SCENE_SNAP;
  }
  if (bounds.bottom > scene.grid.rows) {
    dy =
      Math.floor((scene.grid.rows - bounds.bottom) / SCENE_SNAP) * SCENE_SNAP;
  } else if (bounds.top < 0) {
    dy = Math.ceil(-bounds.top / SCENE_SNAP) * SCENE_SNAP;
  }
  return { x: dx, y: dy };
}

function getClipboard(): Clipboard | undefined {
  try {
    if (typeof navigator === 'undefined') return undefined;
    return navigator.clipboard;
  } catch {
    return undefined;
  }
}

export function useSceneClipboard({
  partyId,
  sceneRef,
  selection,
  readOnly,
  mutate,
  setSelection,
}: UseSceneClipboardOptions) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const memoryRef = useRef<SceneMemoryClipboard | null>(null);

  const copySelection = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene || readOnly || selectionCount(selection) === 0) return;
    const json = copySceneSelectionToJson(scene, selection);
    memoryRef.current = { json, partyId };
    const clipboard = getClipboard();
    if (clipboard && typeof clipboard.writeText === 'function') {
      void clipboard.writeText(json).catch(() => undefined);
    }
  }, [partyId, readOnly, sceneRef, selection]);

  const pasteClipboard = useCallback(async () => {
    const scene = sceneRef.current;
    if (!scene || readOnly) return;
    let json: string | null = null;
    let systemText: string | null = null;
    const clipboard = getClipboard();
    if (clipboard && typeof clipboard.readText === 'function') {
      try {
        const text = await clipboard.readText();
        if (typeof text === 'string' && text.trim() !== '') {
          systemText = text;
          json = text;
        }
      } catch {
        // Нет разрешения/API: остаётся in-memory копия этого экземпляра.
      }
    }
    const memory = memoryRef.current;
    if (json === null) {
      if (!memory) {
        toast({ variant: 'destructive', title: t('scenes.pasteEmpty') });
        return;
      }
      json = memory.json;
    }
    const sameTable =
      memory !== null &&
      memory.partyId === partyId &&
      (systemText === null || systemText === memory.json);
    let offset: ScenePoint = { x: 0, y: 0 };
    const parsed = parseSceneClipboard(json);
    if (parsed.ok) {
      const computed = computePasteOffset(scene, parsed.payload);
      if (computed === 'too-large') {
        toast({ variant: 'destructive', title: t('scenes.actionLimit') });
        return;
      }
      offset = computed;
    }
    const result = pasteSceneClipboard(scene, json, { sameTable, offset });
    if (!result.ok) {
      toast({
        variant: 'destructive',
        title: t(pasteFailureToastKey(result.reason)),
      });
      return;
    }
    if (result.scene === scene) return;
    mutate(result.scene);
    setSelection(selectionFromIds(result.primitiveIds, result.tokenIds));
    if (result.strippedLinks > 0) {
      toast({
        title: t('scenes.pasteLinksStripped', { count: result.strippedLinks }),
      });
    }
  }, [mutate, partyId, readOnly, sceneRef, setSelection, t, toast]);

  return { copySelection, pasteClipboard };
}
