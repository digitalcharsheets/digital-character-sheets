// src/app/tables/[id]/gm/page.tsx
import { GmRunScreen } from '@/components/parties/gm-run-screen';

/**
 * ─── LANDMARK: GM WORKSPACE PAGE (/tables/[id]/gm) ───────────────────────
 * Канонический адрес мастерской. Сцена из `?scene=` передаётся оболочке как
 * начальная, но эфир ею не переключается: `?scene=` задаёт место, а не
 * действие. Проверку ГМ/стола/архива/сеанса и сам экран пока держит оболочка
 * `GmRunScreen` (этап 2); режим редактирования подключается на этапе 3.
 */
export default async function TableGmPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ scene?: string | string[] }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const scene = Array.isArray(query.scene) ? query.scene[0] : query.scene;
  return <GmRunScreen tableId={id} initialSceneId={scene ?? null} />;
}
