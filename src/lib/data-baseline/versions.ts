import { generatedPluginManifests } from '@/games/registry.generated';
import { PARTY_SCHEMA_VERSION } from '@/lib/parties';
import { SCENE_SCHEMA_VERSION } from '@/lib/scene';
import { USER_SCHEMA_VERSION } from '@/lib/user-schema';

/**
 * ─── LANDMARK: DATA BASELINE VERSIONS ──────────────────────────────────────
 * Версии, с которыми рантайм умеет работать: профиль, листы, сцены и столы.
 * Это одновременно и минимум, и потолок: старые файлы преобразует офлайн-
 * скрипт `data-upgrade` (`ops/data-upgrade.mjs` в архиве, `npm run data:upgrade`
 * в репозитории), а более новые не читает и не перезаписывает
 * ни один из слоёв. Отдельного корневого маркера у data-dir нет — версия
 * каждого объекта живёт в его файле, поэтому preflight обходит файлы.
 *
 * Значения не дублируются руками: листы берутся из манифестов плагинов,
 * остальное — из констант схем соответствующих систем. Так следующий подъём
 * версии не оставит preflight с устаревшим списком.
 */
export interface DataBaselineVersions {
  /** `users/<uid>/user.json#schemaVersion`. */
  readonly profile: number;
  /** `systemId` листа → `schemaVersion`; набор плагинов — из манифестов. */
  readonly characters: Readonly<Record<string, number>>;
  /** `parties/<id>/scenes/<id>.json#v`. */
  readonly scene: number;
  /** `parties/<id>/party.json#v`. */
  readonly party: number;
}

/** Команда, которую preflight печатает оператору: проверка без записи. */
export const DATA_UPGRADE_DRY_RUN = 'npm run data:upgrade -- --dry-run';

/** Применение преобразований после проверки отчёта dry-run. */
export const DATA_UPGRADE_APPLY = 'npm run data:upgrade -- --apply';

/**
 * Те же команды для распакованного архива: `npm run` и `scripts/` там
 * отсутствуют, а `ops/data-upgrade.mjs` лежит рядом с `start.js`. Preflight
 * печатает обе формы с явной пометкой, чтобы оператор не искал несуществующий
 * скрипт.
 */
export const DATA_UPGRADE_ARCHIVE_DRY_RUN =
  'node ops/data-upgrade.mjs --data-dir <data-dir> --dry-run';
export const DATA_UPGRADE_ARCHIVE_APPLY =
  'node ops/data-upgrade.mjs --data-dir <data-dir> --apply';

/**
 * Текущая точка данных. Новый объект на каждый вызов: вызывающий не должен
 * иметь возможности испортить карту версий для следующей проверки.
 */
export function getDataBaselineVersions(): DataBaselineVersions {
  return {
    profile: USER_SCHEMA_VERSION,
    characters: Object.fromEntries(
      generatedPluginManifests.map((manifest) => [
        manifest.id,
        manifest.schemaVersion,
      ]),
    ),
    scene: SCENE_SCHEMA_VERSION,
    party: PARTY_SCHEMA_VERSION,
  };
}
