import {
  SCENE_SCHEMA_VERSION,
  type PlayerSceneSummaryView,
  type SceneList,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

import type { PartyChapterRecord, PartyLocationRecord } from './layout';
import type { DisplaySceneView, DisplayTokenView } from './types';

/** Список мастера с раскладкой: главы и локации приходят вместе со сценами. */
export interface PartySceneList extends SceneList {
  chapters: PartyChapterRecord[];
  locations: PartyLocationRecord[];
}

/**
 * ─── LANDMARK: SCENE VIEW MODEL ───────────────────────────────────────────
 * Представление сцены для SVG-рендера: превью галереи и read-only просмотр
 * показывают мастеру сцену целиком (включая скрытые токены), поэтому это не
 * публичный display-payload и не API-контракт — только форма для `SceneSvg`.
 */
export function toDisplaySceneView(scene: SceneRecord): DisplaySceneView {
  const tokens: DisplayTokenView[] = scene.tokens.map((token) => ({
    id: token.id,
    kind: token.kind,
    ...(token.memberId === undefined ? {} : { memberId: token.memberId }),
    label: token.label,
    x: token.x,
    y: token.y,
    size: token.size,
    showHp: token.showHp,
    ...(token.opacity === undefined ? {} : { opacity: token.opacity }),
  }));
  return {
    id: scene.id,
    name: scene.name,
    grid: { ...scene.grid },
    background: scene.background,
    texture: scene.texture,
    primitives: scene.primitives.map((primitive) => ({ ...primitive })),
    tokens,
    rev: scene.rev,
  };
}

/**
 * Обратная сборка для вкладки игрока: read-only просмотрщик типизирован
 * записью сцены (внутри та же `SceneCanvas`, что у мастера), а сервер отдаёт
 * игроку allowlist-вид без служебных полей записи. Запись здесь — только
 * оболочка для канваса (имя, геометрия, видимые токены), поэтому переносим
 * поля токена по allowlist, а не раскладываем весь display-вид: цвет, HP и
 * состояния приходят в рендер отдельно, через `toRenderModelFromDisplayScene`.
 * Скрытые токены к этому моменту уже вырезаны сервером, `visibleToPlayers`
 * здесь — факт доступа, а не флаг хранения.
 */
export function toPlayerSceneRecord(
  view: DisplaySceneView,
  summary: Pick<PlayerSceneSummaryView, 'createdAt' | 'updatedAt'>,
): SceneRecord {
  return {
    v: SCENE_SCHEMA_VERSION,
    id: view.id,
    name: view.name,
    grid: { ...view.grid },
    background: view.background,
    texture: view.texture,
    primitives: view.primitives.map((primitive) => ({ ...primitive })),
    tokens: view.tokens.map((token): SceneToken => ({
      id: token.id,
      kind: token.kind,
      ...(token.memberId === undefined ? {} : { memberId: token.memberId }),
      label: token.label,
      x: token.x,
      y: token.y,
      size: token.size,
      // `visible` обязателен в записи сцены; у allowlist-вида все токены уже
      // видимые, поэтому константа честная.
      visible: true,
      showHp: token.showHp,
      ...(token.opacity === undefined ? {} : { opacity: token.opacity }),
    })),
    visibleToPlayers: true,
    rev: view.rev,
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt,
  };
}
