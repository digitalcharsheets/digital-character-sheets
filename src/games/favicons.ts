import { generatedFavicons, generatedMarks } from './favicons.generated';
import type { SystemId } from './types';

/**
 * ─── LANDMARK: GAME FAVICON ────────────────────────────────────────────────
 * Иконка вкладки игры. Источник — `src/games/<id>/assets/favicon.svg`, растр
 * и реестр собирает `scripts/icons/build.mjs`; ядро только выбирает запись по
 * `systemId` и подставляет иконку ядра, если у плагина своей нет.
 *
 * `ui.favicon` больше не слот: слот — это React-компонент, а иконка — артефакт
 * сборки, и хранить её в двух местах (ui.ts и реестр) незачем.
 */

/** Иконка ядра: её же рендерит `src/app/favicon.ico`. */
export const DEFAULT_FAVICON = '/favicon-default.png';

/** Знак ядра для шапки: векторная копия `assets/brand/icon.svg`. */
export const DEFAULT_MARK = '/brand-mark.svg';

/**
 * Иконка вкладки для системы или иконка ядра.
 *
 * @param systemId id плагина (`dnd5e`, `dh1`, …) или `undefined`
 * @returns URL иконки, всегда непустой
 */
export function getGameFavicon(systemId: SystemId | null | undefined): string {
  return (systemId && generatedFavicons[systemId]) || DEFAULT_FAVICON;
}

/**
 * Знак игры для шапки — векторная копия мастера, а не favicon-растр: в шапке
 * он масштабируется под зум интерфейса и DPR. Вне листа игры — знак ядра.
 *
 * @param systemId id плагина (`dnd5e`, `dh1`, …) или `undefined`
 * @returns URL знака, всегда непустой
 */
export function getGameMark(systemId: SystemId | null | undefined): string {
  return (systemId && generatedMarks[systemId]) || DEFAULT_MARK;
}
