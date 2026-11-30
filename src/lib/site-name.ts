import { getInstanceConfig } from '@/lib/config';
import { readGameCatalog } from '@/lib/game-catalog';

/** Имя продукта, если инстанс себя никак не назвал. */
export const DEFAULT_SITE_NAME = 'Digital Character Sheets';

/**
 * Как инстанс называет себя: переопределение из админки, затем
 * `instance.publicName` из `dcs.config.json`, затем имя продукта.
 *
 * Порядок именно такой: админка — это точечная правка на живой системе, и она
 * должна перекрывать конфиг. Обратный порядок сделал бы поле «Site title»
 * бесполезным, потому что `publicName` почти всегда задан.
 *
 * Имя собирается в одном месте, потому что видно оно сразу в трёх: шапка,
 * `<title>` вкладки и подпись превью ссылки. Манифест сюда не ходит — он
 * собирается на сборке (см. docs/brand.md).
 *
 * @param override переопределение из data-dir (`game-catalog.json`)
 * @param publicName имя инстанса из конфига
 * @returns непустое имя для показа
 */
export function pickSiteName(
  override: string | undefined,
  publicName: string,
): string {
  const title = override?.trim();
  if (title) return title;
  const name = publicName.trim();
  return name || DEFAULT_SITE_NAME;
}

/**
 * Имя инстанса с чтением data-dir. Для серверных мест, где каталог ещё не
 * прочитан: метаданные страницы.
 *
 * @returns непустое имя для показа
 */
export async function resolveSiteName(): Promise<string> {
  const catalog = await readGameCatalog();
  return pickSiteName(
    catalog.siteTitle,
    getInstanceConfig().instance.publicName,
  );
}
