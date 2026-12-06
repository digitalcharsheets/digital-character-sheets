/**
 * URL иконки вкладки с ревизией кэша.
 *
 * Браузер держит `link[rel=icon]` по URL, поэтому ревизия меняет адрес, когда
 * меняются мастера в `assets/brand`. Версия статична, а не `Date.now()`: иначе
 * каждая установка узла создаёт новый URL и кэш иконок не работает вовсе.
 * Поднимать при заметной правке знака; имя файла при этом не меняется.
 */
const ICON_CACHE_VERSION = '1';
const DEFAULT_FAVICON = '/favicon-default.png';

export function faviconHref(href?: string): string {
  return `${href || DEFAULT_FAVICON}?v=${ICON_CACHE_VERSION}`;
}
