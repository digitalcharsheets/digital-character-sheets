import { rankStateForCharacter, type RankInput } from './rank-graph';
import { CAREER_RESTRICTIONS } from './rank-graph.generated';

export { CAREER_RESTRICTIONS, RANK_GRAPHS } from './rank-graph.generated';
export {
  careerRankGraph,
  rankNode,
  rankStateForCharacter,
  type CareerRankGraph,
  type RankFork,
  type RankInput,
  type RankNode,
  type RankNodeKind,
  type RankState,
} from './rank-graph';

/**
 * Книжный пол карьеры, если он зафиксирован (сейчас только «Адепта
 * Сороритас»). `undefined` — ограничения нет.
 */
export function requiredGenderForCareer(
  career?: string | null,
): 'male' | 'female' | undefined {
  return career ? CAREER_RESTRICTIONS[career]?.gender : undefined;
}

/**
 * ─── LANDMARK: DH1 RANKS ─────────────────────────────────────────────────
 * Точка входа рангов 1-й редакции. Данные — граф из контент-каталога
 * (`rank-graph.generated.ts`), обход — `rank-graph.ts`, а здесь только
 * хелперы для листа и экспорта.
 *
 * Узлы и переходы графа описывают развилки, сходимости и многотировые ветки,
 * которых не умеет плоская таблица «standard + alternates + advancedPaths».
 */

/**
 * Актуальный ранг по карьере, опыту и выбранным путям.
 *
 * Сохранённый `rank` — снимок момента создания листа: без пересчёта шапка,
 * карточка, экспорт и Excel отстают от потраченного опыта. Лист без известной
 * карьеры сохраняет своё значение: угадывать её нельзя, а сохранённый ранг —
 * единственное, что у него есть.
 */
export function rankForCharacter(
  character: RankInput | null | undefined,
): string {
  const state = rankStateForCharacter(character);
  return state.node?.name ?? character?.rank ?? '';
}

/**
 * Класс персонажа — это карьера. `characterClass` остаётся у листов без
 * карьеры, где он и есть единственный источник подписи.
 */
export function resolveCharacterClass(
  character: RankInput | null | undefined,
): string {
  const careerPath = character?.careerPath;
  return careerPath ? careerPath : (character?.characterClass ?? '');
}
