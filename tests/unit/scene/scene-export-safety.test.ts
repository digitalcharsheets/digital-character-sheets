// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { buildStandaloneSvg, SceneExportError } from '@/lib/scene';

import {
  exportRenderModel,
  renderExportMarkup,
} from '@tests/support/scene-export-fixtures';

/**
 * Экспорт SVG (G5.2), безопасность и отказы: вычистка script/foreignObject/
 * image/use/a/href/on-атрибуты/внешние url, экранирование title, кадр без viewBox,
 * отказ на не-SVG/чужой namespace и детерминизм разметки.
 */

function parseSvg(markup: string): Document {
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml');
  expect(parsed.querySelector('parsererror')?.textContent ?? null).toBeNull();
  return parsed;
}

describe('buildStandaloneSvg: безопасность и отказы', () => {
  it('вычищает script/foreignObject/image/use/a/href/on*/внешние url, сохраняя текст', () => {
    const model = exportRenderModel({ primitives: [], tokens: [] });
    const malicious = [
      '<svg viewBox="0 0 100 50" onload="alert(1)" class="x" role="img">',
      '<script>alert("xss")</script>',
      '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">boom</div></foreignObject>',
      '<image href="https://evil.example/x.png" width="10" height="10"/>',
      '<use href="https://evil.example/s.svg#a"/>',
      '<a href="https://evil.example"><rect width="10" height="10" fill="url(https://evil.example/p)"/></a>',
      '<rect width="5" height="5" onclick="evil()" style="fill:url(http://evil.example/x)"/>',
      '<text x="1" y="2">javascript: alert(1) &amp; &lt;b&gt;</text>',
      '</svg>',
    ].join('');
    const result = buildStandaloneSvg({
      scene: model,
      view: 'flat',
      svg: malicious,
    });
    const doc = parseSvg(result.markup);
    for (const tag of [
      'script',
      'foreignObject',
      'foreignobject',
      'image',
      'use',
      'a',
      'iframe',
      'object',
      'embed',
      'style',
    ]) {
      expect(doc.querySelector(tag), tag).toBeNull();
    }
    expect(result.markup).not.toMatch(/<script/i);
    expect(result.markup).not.toMatch(/<foreignObject/i);
    expect(result.markup).not.toMatch(/\son\w+=/i);
    expect(result.markup).not.toContain('href');
    expect(result.markup).not.toContain('url(http');
    expect(result.markup).not.toContain('evil.example');
    // Текст с «javascript:» — это данные, а не ссылка: остаётся как текст.
    expect(doc.querySelector('text')?.textContent).toBe(
      'javascript: alert(1) & <b>',
    );
    expect(result.markup).toContain('xmlns="http://www.w3.org/2000/svg"');
    // Оставшаяся безопасная фигура на месте, размеры — из viewBox.
    expect(doc.querySelector('[fill="url(#"]')).toBeNull();
    expect(doc.querySelector('rect[width="5"]')).not.toBeNull();
    expect(doc.documentElement.getAttribute('width')).toBe('100');
  });

  it('экранирует title/aria с HTML-символами и не добавляет внешних ссылок', () => {
    const model = exportRenderModel({
      name: 'A & <B> "C"',
      primitives: [],
      tokens: [],
    });
    const result = buildStandaloneSvg({
      scene: model,
      view: 'flat',
      svg: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/><text>ok</text></svg>',
    });
    const doc = parseSvg(result.markup);
    expect(doc.querySelector('title')?.textContent).toBe('A & <B> "C"');
    expect(doc.documentElement.getAttribute('aria-label')).toBe('A & <B> "C"');
    expect(result.markup).toContain('A &amp; &lt;B&gt;');
    expect(result.markup).not.toContain('http://evil');
  });

  it('без viewBox: flat/skew берут кадр из сетки, диорама — отказ', () => {
    const model = exportRenderModel({ primitives: [], tokens: [] });
    const flat = buildStandaloneSvg({
      scene: model,
      view: 'flat',
      svg: '<svg><rect width="10" height="10"/></svg>',
    });
    expect(flat.viewBox).toEqual({ x: 0, y: 0, width: 960, height: 640 });
    expect(flat.markup).toContain('viewBox="0 0 960 640"');
    const skew = buildStandaloneSvg({
      scene: model,
      view: 'skew',
      svg: '<svg><rect width="10" height="10"/></svg>',
    });
    expect(skew.viewBox.width).toBeGreaterThan(960);
    expect(() =>
      buildStandaloneSvg({
        scene: model,
        view: 'diorama',
        svg: '<svg><rect width="10" height="10"/></svg>',
      }),
    ).toThrow(/viewBox/);
    const withSize = buildStandaloneSvg({
      scene: model,
      view: 'diorama',
      svg: '<svg width="320" height="200"><rect width="10" height="10"/></svg>',
    });
    expect(withSize.viewBox).toEqual({ x: 0, y: 0, width: 320, height: 200 });
    expect(withSize.markup).toContain('viewBox="0 0 320 200"');
  });

  it('отклоняет пустой/не-SVG/чужой namespace вход', () => {
    const model = exportRenderModel({ primitives: [], tokens: [] });
    const cases = [
      '',
      '   ',
      '<div>not svg</div>',
      '<svg xmlns="http://www.w3.org/1999/xhtml"><rect/></svg>',
    ];
    for (const svg of cases) {
      expect(() =>
        buildStandaloneSvg({ scene: model, view: 'flat', svg }),
      ).toThrow(SceneExportError);
    }
    expect(() =>
      buildStandaloneSvg({
        scene: model,
        view: 'flat',
        svg: {} as unknown as SVGSVGElement,
      }),
    ).toThrow(SceneExportError);
  });

  it('детерминирован: два вызова дают одинаковую разметку', () => {
    const model = exportRenderModel();
    const raw = renderExportMarkup(model, 'flat');
    const first = buildStandaloneSvg({ scene: model, view: 'flat', svg: raw });
    const second = buildStandaloneSvg({ scene: model, view: 'flat', svg: raw });
    expect(first.markup).toBe(second.markup);
  });
});
