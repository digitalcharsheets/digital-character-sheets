/**
 * ─── LANDMARK: GM WORKSPACE QUERY ─────────────────────────────────────────
 * Внутренние переходы мастерской меняют только нужные параметры адреса через
 * `history.replaceState`: режим, сцена и узел дерева живут в URL, но каждый
 * клик по дереву не должен забивать историю браузера. Остальные параметры,
 * hash и `history.state` (Next/индекс истории) сохраняются как есть.
 */
export interface GmQueryUpdates {
  mode?: 'run' | 'edit' | null;
  scene?: string | null;
  chapter?: string | null;
  location?: string | null;
}

export function replaceGmQuery(updates: GmQueryUpdates): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  let changed = false;
  for (const [key, value] of Object.entries(updates)) {
    const current = url.searchParams.get(key);
    if (value === null || value === undefined || value === '') {
      if (current !== null) {
        url.searchParams.delete(key);
        changed = true;
      }
    } else if (current !== value) {
      url.searchParams.set(key, value);
      changed = true;
    }
  }
  if (!changed) return;
  window.history.replaceState(
    window.history.state,
    '',
    `${url.pathname}${url.search}${url.hash}`,
  );
}
