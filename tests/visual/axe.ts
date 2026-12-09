import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

/**
 * Минимальная форма результата axe: ядро не объявляет `axe-core` прямой
 * зависимость, поэтому типы описываем структурно (knip не пропустит
 * транзитивный пакет в импорте).
 */
interface AxeNode {
  target: unknown[];
}

interface AxeViolation {
  id: string;
  impact?: string | null;
  nodes: AxeNode[];
}

interface AxeResultsLike {
  violations: AxeViolation[];
}

/**
 * Блокирующие нарушения axe в формате отчёта: `serious`/`critical`, до пяти
 * узлов на правило. `ignoreId` нужен листу, где у `button-name` отдельный
 * потолок: остальные правила падают отдельно от него.
 */
export function seriousViolations(results: AxeResultsLike, ignoreId?: string) {
  return results.violations
    .filter((violation) => violation.id !== ignoreId)
    .filter(
      (violation) =>
        violation.impact === 'serious' || violation.impact === 'critical',
    )
    .map((violation) => ({
      id: violation.id,
      nodes: violation.nodes
        .map((node) => (node.target as string[]).join(' '))
        .slice(0, 5),
    }));
}

/** Прогон axe на текущей странице и список блокирующих нарушений. */
export async function blockingViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  return seriousViolations(results);
}
