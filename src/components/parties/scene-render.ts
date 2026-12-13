import { avatarColor } from '@/lib/avatar';
import {
  hpFromVitals,
  hpRatio,
  hpTone,
  tokenInitials,
} from '@/lib/display-view';
import type { DisplaySceneView } from '@/lib/parties/types';
import {
  toRenderModel,
  type SceneRecord,
  type SceneRenderModel,
  type SceneTokenPresentation,
} from '@/lib/scene';

import { SCENE_PALETTE } from './scene-palette';

/**
 * ─── LANDMARK: SCENE RENDER ADAPTERS ──────────────────────────────────────
 * Presentation токенов собирается здесь, а не в `SceneSvg`: движок сцены не
 * знает про партию, аватар и HP листа. У редактора/галереи источник — запись
 * сцены и карта цветов участников; у публичного экрана — allowlist-вид с уже
 * посчитанным цветом и виталиями.
 */

function kindColor(kind: 'pc' | 'npc' | 'enemy'): string {
  return kind === 'enemy' ? SCENE_PALETTE.enemy : SCENE_PALETTE.npc;
}

function identityColor(
  kind: 'pc' | 'npc' | 'enemy',
  seed: string,
  color?: string,
): string {
  if (color) return color;
  if (kind !== 'pc') return kindColor(kind);
  return avatarColor(seed);
}

/** Модель рендера из записи сцены: GM-редактор, просмотр и превью галереи. */
export function renderModelFromRecord(
  scene: SceneRecord,
  memberColors?: Record<string, string>,
): SceneRenderModel {
  const presentation: Record<
    string,
    ReturnType<typeof recordPresentation>
  > = {};
  for (const token of scene.tokens) {
    presentation[token.id] = recordPresentation(token, memberColors);
  }
  return toRenderModel(scene, presentation);
}

function recordPresentation(
  token: SceneRecord['tokens'][number],
  memberColors?: Record<string, string>,
): { color: string; initials: string } {
  const artistColor =
    token.kind === 'pc' && token.memberId
      ? memberColors?.[token.memberId]
      : undefined;
  return {
    color: identityColor(
      token.kind,
      token.memberId ?? token.label,
      artistColor,
    ),
    initials: tokenInitials(token.label),
  };
}

/** Модель рендера из публичного allowlist-вида: `/display` и вкладка игрока. */
export function renderModelFromDisplayView(
  view: DisplaySceneView,
): SceneRenderModel {
  const presentation: Record<string, SceneTokenPresentation> = {};
  for (const token of view.tokens) {
    const hp = hpFromVitals(token.vitals);
    presentation[token.id] = {
      color: identityColor(
        token.kind,
        token.memberId ?? token.label,
        token.color,
      ),
      initials: tokenInitials(token.label),
      ...(hp ? { hp: { ratio: hpRatio(hp), tone: hpTone(hp) } } : {}),
    };
  }
  return toRenderModel(view, presentation);
}
