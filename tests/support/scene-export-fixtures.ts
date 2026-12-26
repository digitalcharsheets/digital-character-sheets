import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  toRenderModelFromRecord,
  type SceneExportView,
  type SceneRecord,
  type SceneRenderModel,
} from '@/lib/scene';

import { makeTestScene } from './scene-fixtures';

/**
 * Общая сцена для тестов экспорта (G5.2): пол/вода/стена, подпись с HTML-
 * символами, видимые PC/NPC с HP, видимый враг без HP и скрытый GM-враг.
 * Токены «несвязанные» (ручные виталии) — HP рисуется рендером без ростера.
 */

export const EXPORT_IDS = {
  pc: 'tk_0000000001',
  npc: 'tk_0000000002',
  hidden: 'tk_0000000003',
  noHp: 'tk_0000000004',
} as const;

export const EXPORT_TOKEN_LABELS = {
  pc: 'Мира',
  npc: 'Страж',
  hidden: 'Скрытый убийца',
  noHp: 'Обычный враг',
} as const;

export function exportSceneRecord(
  overrides: Partial<SceneRecord> = {},
): SceneRecord {
  return makeTestScene({
    name: 'Затопленный зал',
    background: 'stone-dark',
    texture: 'soft',
    primitives: [
      {
        id: 'sp_0000000001',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 10,
        h: 8,
        label: 'Зал',
      },
      {
        id: 'sp_0000000002',
        kind: 'rect',
        role: 'water',
        opacity: 0.8,
        x: 2,
        y: 9,
        w: 8,
        h: 3,
      },
      {
        id: 'sp_0000000003',
        kind: 'rect',
        role: 'wall',
        opacity: 0.9,
        x: 2,
        y: 4,
        w: 8,
        h: 0.5,

        wallMode: 'line',
      },
      {
        id: 'sp_0000000004',
        kind: 'label',
        x: 12,
        y: 3,
        text: 'Вход & <юг>',
        opacity: 1,
        size: 1.5,
      },
    ],
    tokens: [
      {
        id: EXPORT_IDS.pc,
        kind: 'pc',
        label: EXPORT_TOKEN_LABELS.pc,
        x: 3,
        y: 3,
        size: 1,
        visible: true,
        showHp: true,
        manualVitals: { current: 7, max: 10 },
      },
      {
        id: EXPORT_IDS.npc,
        kind: 'npc',
        label: EXPORT_TOKEN_LABELS.npc,
        x: 8,
        y: 6,
        size: 2,
        visible: true,
        showHp: true,
        manualVitals: { current: 12, max: 12 },
      },
      {
        id: EXPORT_IDS.hidden,
        kind: 'enemy',
        label: EXPORT_TOKEN_LABELS.hidden,
        x: 14,
        y: 8,
        size: 1,
        visible: false,
        showHp: true,
        manualVitals: { current: 5, max: 5 },
      },
      {
        id: EXPORT_IDS.noHp,
        kind: 'enemy',
        label: EXPORT_TOKEN_LABELS.noHp,
        x: 14,
        y: 4,
        size: 1,
        visible: true,
        showHp: false,
        manualVitals: { current: 3, max: 8 },
      },
    ],
    ...overrides,
  });
}

export function exportRenderModel(
  overrides: Partial<SceneRecord> = {},
): SceneRenderModel {
  return toRenderModelFromRecord(exportSceneRecord(overrides));
}

export interface RenderExportOptions {
  selectedPrimitiveIds?: string[];
  selectedTokenIds?: string[];
  hoveredTokenId?: string | null;
  focusTokenIds?: string[];
  turnTokenId?: string | null;
}

/** Отрендерить текущий вид в разметку так же, как это делает приложение. */
export function renderExportMarkup(
  model: SceneRenderModel,
  view: SceneExportView,
  options: RenderExportOptions = {},
): string {
  if (view === 'diorama') {
    return renderToStaticMarkup(
      createElement(DioramaSvg, {
        scene: model,
        ...(options.focusTokenIds === undefined
          ? {}
          : { focusTokenIds: options.focusTokenIds }),
        ...(options.hoveredTokenId === undefined
          ? {}
          : { hoveredTokenId: options.hoveredTokenId }),
        ...(options.turnTokenId === undefined
          ? {}
          : { turnTokenId: options.turnTokenId }),
      }),
    );
  }
  return renderToStaticMarkup(
    createElement(SceneSvg, {
      scene: model,
      view,
      ...(options.selectedPrimitiveIds === undefined
        ? {}
        : { selectedPrimitiveIds: options.selectedPrimitiveIds }),
      ...(options.selectedTokenIds === undefined
        ? {}
        : { selectedTokenIds: options.selectedTokenIds }),
      ...(options.hoveredTokenId === undefined
        ? {}
        : { hoveredTokenId: options.hoveredTokenId }),
      ...(options.turnTokenId === undefined
        ? {}
        : { turnTokenId: options.turnTokenId }),
    }),
  );
}
