import type { SceneRecord } from './scene-types';
import type { DisplaySceneView, DisplayTokenView } from './types';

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
    primitives: scene.primitives.map((primitive) => ({ ...primitive })),
    tokens,
    rev: scene.rev,
  };
}
