import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { toRenderModelFromRecord, type SceneRenderModel } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: DIORAMA LABELS ─────────────────────────────────────────────
 * Подписи — отдельный верхний слой диорамы. Он не должен расходиться с
 * плоской картой: подпись есть у любой фигуры (включая стены и двери), а
 * прозрачность токена распространяется и на его подпись.
 */

function render(model: SceneRenderModel): string {
  return renderToStaticMarkup(createElement(DioramaSvg, { scene: model }));
}

describe('DioramaSvg: подписи и прозрачность', () => {
  it('подписи стен и дверей не теряются в диораме', () => {
    const model = toRenderModelFromRecord(
      makeTestScene({
        primitives: [
          {
            id: 'sp_wall',
            kind: 'polyline',
            role: 'wall',
            opacity: 1,
            label: 'North wall',
            points: [
              { x: 2, y: 2 },
              { x: 6, y: 2 },
            ],
          },
          {
            id: 'sp_door',
            kind: 'polyline',
            role: 'door',
            opacity: 1,
            label: 'Gate',
            points: [
              { x: 6, y: 2 },
              { x: 6, y: 4 },
            ],
          },
        ],
      }),
    );
    const markup = render(model);
    expect(markup).toContain('>North wall</text>');
    expect(markup).toContain('>Gate</text>');
    expect(markup.match(/data-label-kind="zone"/g)).toHaveLength(2);
    // Подписи — в верхнем слое поверх геометрии.
    expect(markup.indexOf('data-layer="labels"')).toBeGreaterThan(
      markup.indexOf('data-layer="objects"'),
    );
  });

  it('подпись токена наследует его прозрачность, как в плоской карте', () => {
    const model = toRenderModelFromRecord(
      makeTestScene({
        tokens: [
          {
            id: 'tk_ghost',
            kind: 'npc',
            label: 'Ghost',
            x: 6,
            y: 6,
            size: 1,
            visible: true,
            showHp: false,
            opacity: 0.4,
          },
        ],
      }),
    );
    const markup = render(model);
    expect(markup).toContain('opacity="0.4"');
    expect(markup).toMatch(
      /<text data-testid="diorama-token-label"[^>]*opacity="0\.4"/,
    );
  });

  it('обычный токен не получает лишний opacity у подписи', () => {
    const model = toRenderModelFromRecord(
      makeTestScene({
        tokens: [
          {
            id: 'tk_plain',
            kind: 'npc',
            label: 'Guard',
            x: 6,
            y: 6,
            size: 1,
            visible: true,
            showHp: false,
          },
        ],
      }),
    );
    const markup = render(model);
    expect(markup).toMatch(
      /<text data-testid="diorama-token-label"[^>]*>Guard<\/text>/,
    );
    expect(markup).not.toMatch(
      /<text data-testid="diorama-token-label"[^>]*opacity=/,
    );
  });
});
