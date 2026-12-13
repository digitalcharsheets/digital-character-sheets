import { avatarColor } from '@/lib/avatar';
import { tokenInitials } from '@/lib/vitals';

import type {
  SceneBackground,
  SceneGrid,
  ScenePrimitive,
  SceneRecord,
  SceneTokenKind,
  SceneTokenSize,
} from './model';
import { SCENE_PALETTE } from './palette';

/**
 * ─── LANDMARK: SCENE RENDER MODEL ─────────────────────────────────────────
 * Граница рендера: `SceneSvg` рисует только эту модель и ничего не знает о
 * записи сцены, партии, грантах или display-токенах. Геометрия приходит из
 * документа, а presentation (цвет личности, инициалы, кольцо HP) собирают
 * адаптеры parties/display — движок не вычисляет её из аватара или виталиев
 * листа. Один рендер на редактор, галерею, вкладку игрока и ТВ.
 */

/** Тон кольца HP: та же шкала, что у полосы виталиев. */
export type SceneHpTone = 'high' | 'mid' | 'low';

/** Готовое кольцо HP: доля уже зажата, тон посчитан адаптером. */
export interface SceneRenderHp {
  readonly ratio: number;
  readonly tone: SceneHpTone;
}

/** Presentation токена — то, что нельзя вывести из документа без партии. */
export interface SceneTokenPresentation {
  readonly color: string;
  readonly initials: string;
  readonly hp?: SceneRenderHp;
}

/** Presentation по id токена: адаптер заполняет тем, что видит его контекст. */
export type SceneRenderPresentation = Readonly<
  Record<string, SceneTokenPresentation | undefined>
>;

/** Минимальная форма документа, которую умеет превращать `toRenderModel`. */
export interface SceneDocumentInput {
  readonly id: string;
  readonly name: string;
  readonly grid: SceneGrid;
  readonly background: SceneBackground;
  readonly primitives: readonly ScenePrimitive[];
  readonly rev: number;
  readonly tokens: ReadonlyArray<{
    readonly id: string;
    readonly kind: SceneTokenKind;
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly size: SceneTokenSize;
    readonly opacity?: number;
    /** У записи сцены обязателен; у публичного вида токены уже отфильтрованы. */
    readonly visible?: boolean;
    readonly showHp?: boolean;
  }>;
}

/** Токен в форме, которую рисует `SceneSvg`: только данные, без запросов. */
export interface SceneRenderToken {
  readonly id: string;
  readonly kind: SceneTokenKind;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly size: SceneTokenSize;
  readonly opacity?: number;
  readonly visible: boolean;
  readonly showHp: boolean;
  readonly presentation: SceneTokenPresentation;
}

/** Полная модель рендера сцены: геометрия + presentation токенов. */
export interface SceneRenderModel {
  readonly id: string;
  readonly name: string;
  readonly grid: SceneGrid;
  readonly background: SceneBackground;
  readonly primitives: readonly ScenePrimitive[];
  readonly rev: number;
  readonly tokens: readonly SceneRenderToken[];
}

/**
 * Собирает модель рендера из документа. Presentation обязателен: без него
 * нельзя нарисовать ни цвет личности, ни кольцо HP, а придумывать их в
 * рендере значило бы снова смешать движок и адаптеры.
 */
export function toRenderModel(
  doc: SceneDocumentInput,
  presentation: SceneRenderPresentation,
): SceneRenderModel {
  const tokens: SceneRenderToken[] = doc.tokens.map((token) => {
    const prepared = presentation[token.id];
    if (!prepared) {
      throw new Error(
        `toRenderModel: нет presentation для токена ${token.id}; адаптер обязан заполнить цвет и инициалы`,
      );
    }
    return {
      id: token.id,
      kind: token.kind,
      label: token.label,
      x: token.x,
      y: token.y,
      size: token.size,
      ...(token.opacity === undefined ? {} : { opacity: token.opacity }),
      visible: token.visible ?? true,
      showHp: token.showHp ?? false,
      presentation: prepared,
    };
  });
  return {
    id: doc.id,
    name: doc.name,
    grid: { ...doc.grid },
    background: doc.background,
    primitives: doc.primitives.map((primitive) => ({ ...primitive })),
    rev: doc.rev,
    tokens,
  };
}

/**
 * Presentation записи сцены для редактора и галереи: цвет PC — из карты
 * участников или детерминированный цвет личности, NPC/враг — по виду.
 * Ручные виталии токена рендер, как и раньше, кольцом не рисует.
 */
export function toRenderModelFromRecord(
  scene: SceneRecord,
  memberColors?: Readonly<Record<string, string>>,
): SceneRenderModel {
  const presentation: Record<string, SceneTokenPresentation> = {};
  for (const token of scene.tokens) {
    const presentationColor =
      token.kind === 'pc'
        ? ((token.memberId ? memberColors?.[token.memberId] : undefined) ??
          avatarColor(token.memberId ?? token.label))
        : token.kind === 'enemy'
          ? SCENE_PALETTE.enemy
          : SCENE_PALETTE.npc;
    presentation[token.id] = {
      color: presentationColor,
      initials: tokenInitials(token.label),
    };
  }
  return toRenderModel(scene, presentation);
}
