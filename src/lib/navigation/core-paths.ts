/**
 * ─── LANDMARK: CORE ONLY PATHS ──────────────────────────────────────────────
 * Маршруты, которым хватает ядра (Q14): публичные и служебные страницы без
 * плагинов. Один список читают оба места, где выбирается срез словаря:
 * root layout (SSR, `resolvePluginScope`) и `LanguageProvider` (клиентская
 * навигация). Раньше списки дублировались и могли разойтись — например,
 * новая публичная страница попадала в один и не попадала в другой.
 *
 * `/connect` здесь обязателен: страница публичная, плагины ей не нужны, а
 * при maintenance она должна оставаться доступной (см. `src/proxy.ts`).
 * `/share/<token>` сюда не входит: ему нужен словарь одной редакции, поэтому
 * layout резолвит его отдельно.
 */
const CORE_ONLY_PATHS = [
  /^\/maintenance$/,
  /^\/terms$/,
  /^\/privacy$/,
  /^\/about$/,
  /^\/connect(?:\/|$)/,
  /^\/docs(?:\/|$)/,
];

export function isCoreOnlyPath(pathname: string): boolean {
  return CORE_ONLY_PATHS.some((pattern) => pattern.test(pathname));
}
