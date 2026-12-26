'use client';

import type { TranslationKey } from '@/lib/i18n';
import {
  isRecord,
  parseSceneValue,
  SCENE_SCHEMA_VERSION,
  upgradeSceneV5,
  upgradeSceneV6,
  upgradeSceneV7,
  upgradeSceneV8,
  upgradeSceneV9,
  upgradeSceneV10,
  upgradeSceneV11,
  type SceneRecord,
} from '@/lib/scene';

import { takeSceneDraft, type DraftStorage } from './scene-draft-storage';

/**
 * ─── LANDMARK: SCENE DRAFT UPGRADE ───────────────────────────────────────
 * Судьба несохранённого черновика сцены при загрузке: какая у него версия,
 * поднимается ли она до текущей схемы, совпадает ли черновик с серверной
 * ревизией и что показать пользователю. Хранилище отдаёт сырой JSON, цепочка
 * upgrade живёт в `@/lib/scene`; здесь — только диспетчер и правило «не
 * подмешивать чужое».
 *
 * Текущая схема — v11 (`width` у всех фигур): черновик v10 поднимается
 * тождественно (`upgradeSceneV10`), v5–v9 — цепочкой upgrade, v11
 * разбирается strict. Ширина у rect/ellipse/polygon/замкнутой дуги в
 * v10-черновике — ошибка старой схемы: такой черновик отбрасывается, а не
 * тихо теряет поле.
 *
 * Почему не поднимаем версии ниже v5 и не читаем из будущего: слишком старые
 * записи мигрирует `data:upgrade`, а более новые эта сборка не умеет
 * разбирать. Молча применить их нельзя — правки потерялись бы или исказились.
 */

export type SceneDraftUpgradeResult =
  | { status: 'restored'; scene: SceneRecord; upgradedFrom: number | null }
  | { status: 'future' }
  | { status: 'unsupported' }
  | { status: 'corrupt' };

export type SceneDraftOutcome =
  SceneDraftUpgradeResult | { status: 'empty' } | { status: 'outdated' };

/** Минимальная версия, которую ещё можно поднять до текущей схемы. */
const MIN_DRAFT_VERSION = 5;

/**
 * Черновик читается как запись с диска: legacy-геометрия (координаты вне
 * шага 0.5) сохраняется без снапа, а схема, матрица, лимиты и мировые
 * границы остаются строгими. Снапить чужие правки нельзя — пользователь
 * увидел бы другую форму, а не ту, что оставил.
 */
const DRAFT_PARSE_OPTIONS = { lenientGeometry: true } as const;

type SceneDraftBase = Pick<SceneRecord, 'id' | 'rev' | 'updatedAt'>;

/**
 * `memberId` токенов — ссылка на участника. С `strictMembership: false` она
 * не проверяется, но при пустом наборе `memberIds` `parseSceneValue` молча
 * отбрасывает связь. Собираем id из самого черновика, чтобы привязка PC-токена
 * к листу пережила восстановление; актуальный состав стола сверит сервер при
 * сохранении.
 */
function draftMemberIds(value: Record<string, unknown>): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(value.tokens)) return ids;
  for (const token of value.tokens) {
    if (isRecord(token) && typeof token.memberId === 'string') {
      ids.add(token.memberId);
    }
  }
  return ids;
}

function parseDraftVersion(
  value: Record<string, unknown>,
  version: number,
): SceneRecord | null {
  if (version === SCENE_SCHEMA_VERSION) {
    return parseSceneValue(value, null, false, DRAFT_PARSE_OPTIONS);
  }
  const members = draftMemberIds(value);
  const upgraded =
    version === 11
      ? upgradeSceneV11(value, members, DRAFT_PARSE_OPTIONS)
      : version === 10
        ? upgradeSceneV10(value, members, DRAFT_PARSE_OPTIONS)
        : version === 9
          ? upgradeSceneV9(value, members, DRAFT_PARSE_OPTIONS)
          : version === 8
            ? upgradeSceneV8(value, members, DRAFT_PARSE_OPTIONS)
            : version === 7
              ? upgradeSceneV7(value, members, DRAFT_PARSE_OPTIONS)
              : version === 6
                ? upgradeSceneV6(value, members)
                : upgradeSceneV5(value, members);
  if (!upgraded) return null;
  // Финальный разбор текущей схемы: шаг upgrade уже проверил старую форму,
  // но применимость черновика проверяем теми же правилами, что и запись с
  // диска.
  return parseSceneValue(upgraded, null, false, DRAFT_PARSE_OPTIONS);
}

/**
 * Классифицировать сырой черновик по версии и поднять его до текущей схемы.
 * Нет/нечисловая/дробная `v` и не-объект — `corrupt`; `v > SCENE_SCHEMA_VERSION`
 * — `future`; `v < 5` — `unsupported`; `5…9` — цепочка `upgradeSceneV5..V9`;
 * `10` — `upgradeSceneV10` (тождественно v10→v11); `11` — разбор текущей
 * схемы. Ошибка любого шага или валидации — `corrupt`; исключений наружу нет,
 * иначе одна запись в sessionStorage роняла бы загрузку сцены.
 */
function upgradeSceneDraft(value: unknown): SceneDraftUpgradeResult {
  try {
    if (!isRecord(value)) return { status: 'corrupt' };
    const version = value.v;
    if (typeof version !== 'number' || !Number.isInteger(version)) {
      return { status: 'corrupt' };
    }
    if (version > SCENE_SCHEMA_VERSION) return { status: 'future' };
    if (version < MIN_DRAFT_VERSION) return { status: 'unsupported' };
    const scene = parseDraftVersion(value, version);
    if (!scene) return { status: 'corrupt' };
    return {
      status: 'restored',
      scene,
      upgradedFrom: version === SCENE_SCHEMA_VERSION ? null : version,
    };
  } catch {
    return { status: 'corrupt' };
  }
}

/**
 * Решить судьбу уже поднятого черновика относительно серверной сцены.
 * `id`/`rev` — всегда серверные: черновик хранит правки, а не метаданные
 * записи. Другая сцена или другая базовая ревизия — `outdated`: правки
 * поверх изменившейся сцены потеряли бы чужие изменения, а подмена `id`
 * отдала бы чужой документ.
 */
function classifySceneDraft(
  value: unknown,
  record: SceneDraftBase,
): SceneDraftOutcome {
  const upgraded = upgradeSceneDraft(value);
  if (upgraded.status !== 'restored') return upgraded;
  if (upgraded.scene.id !== record.id || upgraded.scene.rev !== record.rev) {
    return { status: 'outdated' };
  }
  return {
    status: 'restored',
    scene: {
      ...upgraded.scene,
      id: record.id,
      rev: record.rev,
      updatedAt: record.updatedAt,
    },
    upgradedFrom: upgraded.upgradedFrom,
  };
}

/**
 * Забрать черновик из хранилища (с удалением) и классифицировать его.
 * Используется загрузкой сцены: запись расходуется в любом исходе, кроме
 * `empty`, чтобы несовместимый или устаревший черновик не всплывал снова.
 */
export function restoreSceneDraft(
  partyId: string,
  sceneId: string,
  record: SceneDraftBase,
  storage?: DraftStorage | null,
): SceneDraftOutcome {
  const read = takeSceneDraft(partyId, sceneId, storage);
  if (read.status !== 'ok') return read;
  return classifySceneDraft(read.draft, record);
}

/**
 * Ключ тоста для исхода восстановления; `null` — черновика не было, и
 * сообщать нечего. Будущая версия — «сохранён более новой версией»; слишком
 * старая (`unsupported`) и повреждённая делят «несовместим или повреждён»:
 * пользователю важно, что правки не подмешаны и черновик сброшен.
 */
export function sceneDraftToastKey(
  status: SceneDraftOutcome['status'],
): TranslationKey | null {
  switch (status) {
    case 'restored':
      return 'scenes.draftRestored';
    case 'outdated':
      return 'scenes.draftOutdated';
    case 'future':
      return 'scenes.draftUnsupported';
    case 'unsupported':
    case 'corrupt':
      return 'scenes.draftInvalid';
    case 'empty':
      return null;
  }
}
