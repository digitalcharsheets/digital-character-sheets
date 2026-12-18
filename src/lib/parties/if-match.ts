/**
 * ─── LANDMARK: PARTY IF-MATCH ─────────────────────────────────────────────
 * Ожидаемая ревизия документа/сцены из `If-Match`: одна версия, `any` (`*`)
 * или список тегов. Список значит «текущая ревизия входит в список», а не
 * «первый тег»: `"1", "2"` при текущей ревизии 2 — валидное ожидание, как у
 * листов и грантов.
 */

export type ExpectedRev = number | 'any' | readonly number[];

/** Совпадает ли текущая ревизия с ожиданием `If-Match`. */
export function revMatches(expected: ExpectedRev, current: number): boolean {
  if (expected === 'any') return true;
  if (typeof expected === 'number') return expected === current;
  return expected.includes(current);
}

/**
 * Свести ожидание к одной ревизии для сервисов, сверяющих равенство
 * (`expectedScenesRev`, `grantsRev`): если текущая входит в список — она,
 * иначе первый тег, чтобы сервис ответил `409 rev_mismatch`.
 */
export function collapseExpectedRev(
  expected: ExpectedRev,
  current: number,
): number | 'any' {
  if (expected === 'any') return 'any';
  if (typeof expected === 'number') return expected;
  return expected.includes(current) ? current : expected[0];
}
