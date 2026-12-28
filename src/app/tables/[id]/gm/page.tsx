// src/app/tables/[id]/gm/page.tsx
import { GmWorkspaceScreen } from '@/components/parties/gm-workspace';

/**
 * ─── LANDMARK: GM WORKSPACE PAGE (/tables/[id]/gm) ───────────────────────
 * Канонический адрес мастерской. Сцена из `?scene=` и режим из `?mode=`
 * передаются оболочке как начальные: `?scene=` задаёт место, а не действие,
 * поэтому эфир не переключается. Проверка ГМ/стола/архива/сеанса — в
 * `GmWorkspaceScreen`; один сценный сеанс обслуживает ведение и
 * редактирование без перезагрузки.
 */
export default async function TableGmPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    scene?: string | string[];
    mode?: string | string[];
    location?: string | string[];
    chapter?: string | string[];
    sceneView?: string | string[];
    locationView?: string | string[];
  }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const scene = Array.isArray(query.scene) ? query.scene[0] : query.scene;
  const mode = Array.isArray(query.mode) ? query.mode[0] : query.mode;
  const location = Array.isArray(query.location)
    ? query.location[0]
    : query.location;
  const chapter = Array.isArray(query.chapter)
    ? query.chapter[0]
    : query.chapter;
  const sceneView = Array.isArray(query.sceneView)
    ? query.sceneView[0]
    : query.sceneView;
  const locationView = Array.isArray(query.locationView)
    ? query.locationView[0]
    : query.locationView;
  return (
    <GmWorkspaceScreen
      tableId={id}
      initialSceneId={scene ?? null}
      initialMode={
        mode === 'edit' || sceneView || locationView ? 'edit' : 'run'
      }
      initialLocationId={location ?? null}
      initialChapterId={chapter ?? null}
      initialSceneViewId={sceneView ?? null}
      initialLocationViewId={locationView ?? null}
    />
  );
}
