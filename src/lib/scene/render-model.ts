import { avatarColor } from '@/lib/avatar';
import {
  hpFromVitals,
  hpRatio,
  hpTone,
  tokenInitials,
  type HpValue,
  type VitalLike,
} from '@/lib/vitals';

import type {
  SceneBackground,
  SceneGrid,
  ScenePrimitive,
  SceneRecord,
  SceneTexture,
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

/**
 * HP связанных листов для GM-адаптеров: `characterId` → здоровье листа.
 * Источник — витрина ростера, а не запись сцены: значение живое и в сцену не
 * снапшотится. Без этой карты адаптер записи ведёт себя как раньше (редактор
 * и прочие вызовы без ростера HP связанного токена не угадывают).
 */
export type SceneMemberVitals = Readonly<Record<string, HpValue | undefined>>;

/** Минимальная форма документа, которую умеет превращать `toRenderModel`. */
export interface SceneDocumentInput {
  readonly id: string;
  readonly name: string;
  readonly grid: SceneGrid;
  readonly background: SceneBackground;
  /** Фактура поверхностей: рендер получает её из записи или allowlist-вида. */
  readonly texture: SceneTexture;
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
  readonly texture: SceneTexture;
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
    texture: doc.texture,
    primitives: doc.primitives.map((primitive) => ({ ...primitive })),
    rev: doc.rev,
    tokens,
  };
}

/**
 * Токен allowlist-вида экрана: presentation уже посчитана сервером.
 */
export type DisplaySceneTokenInput = SceneDocumentInput['tokens'][number] & {
  readonly color?: string;
  readonly memberId?: string;
  readonly vitals?: readonly VitalLike[];
};

/** Публичный allowlist-вид сцены, который экран получает от display-слоя. */
export type DisplaySceneInput = Omit<SceneDocumentInput, 'tokens'> & {
  readonly tokens: ReadonlyArray<DisplaySceneTokenInput>;
};

/**
 * Модель рендера из публичного allowlist-вида: `/display` и вкладка игрока.
 * Адаптер живёт в движке сцены, а не в display: иначе parties-галерея тянула
 * бы display-систему только ради превью. Presentation берётся из вида (цвет
 * PC, виталии), инициалы — из подписи токена. Виталии без `showHp` кольцом не
 * становятся: сервер их и не отдаёт, но граница рендера не должна полагаться
 * на то, что чужой адаптер уже отфильтровал HP.
 */
export function toRenderModelFromDisplayScene(
  view: DisplaySceneInput,
): SceneRenderModel {
  const presentation: Record<string, SceneTokenPresentation> = {};
  for (const token of view.tokens) {
    const hp = token.showHp ? hpFromVitals(token.vitals ?? []) : null;
    presentation[token.id] = {
      color:
        token.color ??
        (token.kind === 'enemy'
          ? SCENE_PALETTE.enemy
          : token.kind === 'npc'
            ? SCENE_PALETTE.npc
            : avatarColor(token.memberId ?? token.label)),
      initials: tokenInitials(token.label),
      ...(hp ? { hp: { ratio: hpRatio(hp), tone: hpTone(hp) } } : {}),
    };
  }
  return toRenderModel(view, presentation);
}

/**
 * Оценка ширины строки в пикселях viewBox. Точные метрики шрифта без DOM не
 * доступны, а подписи до 80 символов не должны вылезать за кадр или карту:
 * коэффициенты намеренно консервативные (шире реального sans-serif), чтобы
 * ошибка шла в сторону запаса, а не обрезки. Общая для flat и диорамы.
 */
const NARROW_GLYPHS = new Set([
  'i',
  'l',
  'I',
  'j',
  'J',
  '1',
  '!',
  '.',
  ',',
  ':',
  ';',
  "'",
  '|',
  '(',
  ')',
  '[',
  ']',
  '-',
  '/',
  '\\',
]);
const WIDE_GLYPHS = new Set([
  'M',
  'W',
  'm',
  'w',
  'Ш',
  'Щ',
  'Ж',
  'Ю',
  'Ф',
  'Ы',
  'М',
]);

/** Ширина строки в пикселях по эмпирической оценке символов. */
export function estimateLabelWidth(
  text: string,
  fontSize: number,
  letterSpacing = 0,
): number {
  const glyphs = [...text];
  let units = 0;
  for (const glyph of glyphs) {
    if (glyph === ' ') units += 0.32;
    else if (NARROW_GLYPHS.has(glyph)) units += 0.36;
    else if (WIDE_GLYPHS.has(glyph)) units += 1;
    else units += 0.75;
  }
  return units * fontSize + Math.max(0, glyphs.length - 1) * letterSpacing;
}

/**
 * HP из витрины листа: `healthVitalId` помечает здоровье редакции (`hp`,
 * `wounds`), дальше действуют общие правила `hpFromVitals`. Витрина ростера,
 * в отличие от display-payload, не несёт `isHealth`, поэтому пометка нужна
 * здесь, а не в плагине.
 */
export function hpFromSummaryVitals(
  vitals: readonly VitalLike[] | undefined,
  healthVitalId?: string,
): HpValue | null {
  if (!vitals || vitals.length === 0) return null;
  const marked =
    healthVitalId === undefined
      ? vitals
      : vitals.map((vital) =>
          vital.id === healthVitalId ? { ...vital, isHealth: true } : vital,
        );
  return hpFromVitals(marked);
}

/**
 * Presentation записи сцены для редактора, GM-превью и GM-RUN: цвет PC — из
 * карты участников или детерминированный цвет личности, NPC/враг — по виду.
 * HP-кольцо: у «несвязанного» токена — `manualVitals` при `showHp` (те же
 * данные, что сервер кладёт в display-payload, поэтому редактор и ТВ
 * показывают одинаковую долю); у связанного с листом (`characterId`) — живой
 * HP листа из `memberVitals` (GM-контекст), а если лист/значение недоступны —
 * `manualVitals`, как у несвязанного. Без `memberVitals` (редактор и прочие
 * вызовы без ростера) поведение прежнее: запись не угадывает HP связанного
 * токена по ручным виталиям. ТВ/игрок идут через `toRenderModelFromDisplayScene`
 * и этот адаптер не используют.
 */
export function toRenderModelFromRecord(
  scene: SceneRecord,
  memberColors?: Readonly<Record<string, string>>,
  memberVitals?: SceneMemberVitals,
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
    // Как в display-payload: здоровье раскрывается только при showHp. Без
    // контекста ростера связанный токен HP из записи не получает: ручные
    // виталии не должны подменять лист. С контекстом — живой HP листа, а при
    // недоступном значении fallback на ручные, чтобы мастер не потерял HP.
    let hp: HpValue | null = null;
    if (token.showHp) {
      if (!token.characterId) {
        hp = token.manualVitals ?? null;
      } else if (memberVitals) {
        hp = memberVitals[token.characterId] ?? token.manualVitals ?? null;
      }
    }
    presentation[token.id] = {
      color: presentationColor,
      initials: tokenInitials(token.label),
      ...(hp ? { hp: { ratio: hpRatio(hp), tone: hpTone(hp) } } : {}),
    };
  }
  return toRenderModel(scene, presentation);
}
