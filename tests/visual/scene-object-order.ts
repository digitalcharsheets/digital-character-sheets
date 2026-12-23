import type { Locator } from '@playwright/test';

/**
 * Порядок объектов диорамы в `data-layer="objects"`: токены (`data-token-id`)
 * и стены (`data-wall-id`) в порядке отрисовки. Нужен для проверки
 * «перед/за стеной» в cinematic (D94).
 */
export async function sceneObjectOrder(scope: Locator): Promise<string[]> {
  return scope
    .locator(
      '[data-layer="objects"] [data-token-id], [data-layer="objects"] [data-wall-id]',
    )
    .evaluateAll((nodes) =>
      nodes.map(
        (node) =>
          node.getAttribute('data-token-id') ??
          `wall:${node.getAttribute('data-wall-id')}`,
      ),
    );
}
