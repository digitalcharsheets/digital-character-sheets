// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import {
  buildStandaloneSvg,
  SCENE_EXPORT_FONT_FAMILY,
  type SceneExportView,
} from '@/lib/scene';

import {
  EXPORT_IDS,
  EXPORT_TOKEN_LABELS,
  exportRenderModel,
  renderExportMarkup,
} from '@tests/support/scene-export-fixtures';

/**
 * Экспорт SVG (G5.2): standalone-сериализация отрендеренных
 * `SceneSvg`/`DioramaSvg` (flat/skew/diorama). Проверяем валидный XML,
 * размеры/title/aria/шрифт, скрытые GM-токены, HP при showHp и чистку
 * редакторских артефактов; безопасность/отказы — в
 * `scene-export-safety.test.ts`, план/имена — в `scene-export-plan.test.ts`.
 */

function parseSvg(markup: string): Document {
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml');
  expect(parsed.querySelector('parsererror')?.textContent ?? null).toBeNull();
  return parsed;
}

function renderSvg(
  view: SceneExportView,
  options: Parameters<typeof renderExportMarkup>[2] = {},
) {
  const model = exportRenderModel();
  return buildStandaloneSvg({
    scene: model,
    view,
    svg: renderExportMarkup(model, view, options),
  });
}

describe('buildStandaloneSvg: flat', () => {
  it('даёт самостоятельный XML: xmlns, размеры, title/aria, системный шрифт', () => {
    const result = renderSvg('flat');
    expect(
      result.markup.startsWith('<?xml version="1.0" encoding="UTF-8"?>'),
    ).toBe(true);
    expect(result.markup).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(result.markup).not.toContain('class="pointer-events-none');
    expect(result.title).toBe('Затопленный зал');
    expect(result.hiddenTokenIds).toEqual([EXPORT_IDS.hidden]);

    const doc = parseSvg(result.markup);
    const root = doc.documentElement;
    expect(root.localName).toBe('svg');
    expect(root.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(root.getAttribute('role')).toBe('img');
    expect(root.getAttribute('aria-label')).toBe('Затопленный зал');
    expect(root.getAttribute('font-family')).toBe(SCENE_EXPORT_FONT_FAMILY);
    expect(root.getAttribute('font-family')).toContain('system-ui');
    expect(root.getAttribute('data-view')).toBe('flat');
    expect(root.getAttribute('viewBox')).toBe('0 0 960 640');
    expect(root.getAttribute('width')).toBe('960');
    expect(root.getAttribute('height')).toBe('640');

    const title = Array.from(root.childNodes).find(
      (node) => node.nodeType === 1 && (node as Element).localName === 'title',
    ) as Element | undefined;
    expect(title?.textContent).toBe('Затопленный зал');
    // Первый элемент документа — title (для скринридеров/вьюеров).
    expect(root.firstElementChild?.localName).toBe('title');
    // Фон, сетка, фактура и подпись с HTML-символами сохранены и экранированы.
    expect(result.markup).toContain('Вход &amp; &lt;юг&gt;');
    expect(
      doc
        .querySelector('[data-testid="diorama-base"], rect')
        ?.getAttribute('fill'),
    ).toBeDefined();
    expect(doc.querySelector('pattern')).not.toBeNull();
    expect(doc.querySelector('[data-label-kind="label"]')?.textContent).toBe(
      'Вход & <юг>',
    );
    expect(
      doc.querySelector('[data-primitive-id="sp_0000000001"]'),
    ).not.toBeNull();
  });

  it('оставляет только видимые токены; скрытый GM-токен и его подпись удалены', () => {
    const result = renderSvg('flat');
    const doc = parseSvg(result.markup);
    for (const id of [EXPORT_IDS.pc, EXPORT_IDS.npc, EXPORT_IDS.noHp]) {
      expect(doc.querySelectorAll(`[data-token-id="${id}"]`)).toHaveLength(1);
    }
    expect(
      doc.querySelector(`[data-token-id="${EXPORT_IDS.hidden}"]`),
    ).toBeNull();
    expect(
      doc.querySelector(`[data-token-label-for="${EXPORT_IDS.hidden}"]`),
    ).toBeNull();
    expect(result.markup).not.toContain(EXPORT_TOKEN_LABELS.hidden);
    expect(doc.querySelector('[data-testid="token-hidden-marker"]')).toBeNull();
    for (const label of [
      EXPORT_TOKEN_LABELS.pc,
      EXPORT_TOKEN_LABELS.npc,
      EXPORT_TOKEN_LABELS.noHp,
    ]) {
      expect(result.markup).toContain(label);
    }
    // Подписи/выноски видимых токенов остаются.
    expect(
      doc.querySelectorAll(`[data-token-label-for="${EXPORT_IDS.npc}"]`).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('HP — только при showHp: у PC/NPC кольцо есть, у врага с showHp=false нет', () => {
    const result = renderSvg('flat');
    const doc = parseSvg(result.markup);
    const hasHp = (id: string) =>
      doc
        .querySelector(`[data-token-id="${id}"]`)
        ?.querySelector('[data-testid="token-hp-ring"]') !== null;
    expect(hasHp(EXPORT_IDS.pc)).toBe(true);
    expect(hasHp(EXPORT_IDS.npc)).toBe(true);
    expect(hasHp(EXPORT_IDS.noHp)).toBe(false);
    // Скрытый токен не экспортируется даже с showHp: HP не утекает.
    expect(result.markup).not.toContain(EXPORT_IDS.hidden);
  });

  it('вырезает редакторские артефакты выделения/фокуса и нормализует opacity', () => {
    const model = exportRenderModel();
    const raw = renderExportMarkup(model, 'flat', {
      selectedPrimitiveIds: ['sp_0000000001'],
      selectedTokenIds: [EXPORT_IDS.pc],
      hoveredTokenId: EXPORT_IDS.pc,
      turnTokenId: EXPORT_IDS.pc,
    });
    expect(raw).toContain('data-testid="primitive-selection"');
    expect(raw).toContain('data-testid="token-selection"');
    const result = buildStandaloneSvg({ scene: model, view: 'flat', svg: raw });
    const doc = parseSvg(result.markup);
    expect(doc.querySelector('[data-testid="primitive-selection"]')).toBeNull();
    expect(doc.querySelector('[data-testid="token-selection"]')).toBeNull();
    expect(
      doc.querySelector('[data-testid="scene-transform-overlay"]'),
    ).toBeNull();
    expect(doc.querySelector('[data-focused]')).toBeNull();
    expect(doc.querySelector('[data-dimmed]')).toBeNull();
    expect(doc.querySelector('[data-overlap]')).toBeNull();
    expect(doc.querySelector('[data-focused-token-ids]')).toBeNull();
    expect(doc.querySelector('[data-occlusion-mode]')).toBeNull();
    expect(
      doc.querySelector(`[data-token-id="${EXPORT_IDS.pc}"]`),
    ).not.toBeNull();
    expect(
      doc
        .querySelector(`[data-token-id="${EXPORT_IDS.pc}"]`)
        ?.getAttribute('opacity'),
    ).toBe('1');
  });

  it('принимает DOM-элемент, не мутирует его и даёт тот же результат', () => {
    const model = exportRenderModel();
    const raw = renderExportMarkup(model, 'flat', {
      selectedTokenIds: [EXPORT_IDS.pc],
    });
    const holder = document.createElement('div');
    holder.innerHTML = raw;
    const element = holder.querySelector('svg');
    if (!element) throw new Error('svg не найден');
    expect(
      element.querySelector('[data-testid="token-selection"]'),
    ).not.toBeNull();
    const fromElement = buildStandaloneSvg({
      scene: model,
      view: 'flat',
      svg: element,
    });
    const fromString = buildStandaloneSvg({
      scene: model,
      view: 'flat',
      svg: raw,
    });
    expect(fromElement.markup).toBe(fromString.markup);
    // Исходный DOM не тронут: рамка выделения/класс на месте.
    expect(
      element.querySelector('[data-testid="token-selection"]'),
    ).not.toBeNull();
    expect(element.getAttribute('class')).toContain('pointer-events-none');
    expect(element.getAttribute('xmlns')).toBeNull();
  });
});

describe('buildStandaloneSvg: skew и diorama', () => {
  it('skew: размеры берутся из viewBox рендера, скрытые токены удалены', () => {
    const model = exportRenderModel();
    const raw = renderExportMarkup(model, 'skew');
    const result = buildStandaloneSvg({ scene: model, view: 'skew', svg: raw });
    const doc = parseSvg(result.markup);
    const root = doc.documentElement;
    expect(root.getAttribute('data-view')).toBe('skew');
    const [, , width, height] = root
      .getAttribute('viewBox')!
      .split(/\s+/)
      .map(Number);
    expect(Number(root.getAttribute('width'))).toBe(width);
    expect(Number(root.getAttribute('height'))).toBe(height);
    expect(result.width).toBe(width);
    expect(result.height).toBe(height);
    expect(
      doc.querySelector(`[data-token-id="${EXPORT_IDS.hidden}"]`),
    ).toBeNull();
    expect(
      doc.querySelector(`[data-token-id="${EXPORT_IDS.pc}"]`),
    ).not.toBeNull();
    expect(result.markup).toContain('skew'); // transform матрицы скоса сохранён
  });

  it('diorama: чистит аура-маску/срез/призраков и возвращает opacity стен и токенов', () => {
    const model = exportRenderModel();
    const raw = renderExportMarkup(model, 'diorama', {
      focusTokenIds: [EXPORT_IDS.pc],
      hoveredTokenId: EXPORT_IDS.pc,
    });
    // В исходном рендере фокус включает ауру/срез и/или призраков.
    expect(raw).toContain('data-aura-focus-ids');
    const result = buildStandaloneSvg({
      scene: model,
      view: 'diorama',
      svg: raw,
    });
    const doc = parseSvg(result.markup);
    expect(doc.documentElement.getAttribute('data-view')).toBe('diorama');
    expect(doc.querySelector('[data-testid="diorama-aura-mask"]')).toBeNull();
    expect(
      doc.querySelector('[data-testid="diorama-aura-gradient"]'),
    ).toBeNull();
    expect(doc.querySelector('[data-testid="diorama-token-ghost"]')).toBeNull();
    expect(doc.querySelector('[data-ghost-token-id]')).toBeNull();
    expect(doc.querySelector('[mask]')).toBeNull();
    for (const transient of [
      'data-cutaway',
      'data-cutaway-kind',
      'data-aura',
      'data-aura-for',
      'data-focused-token-ids',
      'data-aura-focus-ids',
      'data-occlusion-mode',
    ]) {
      expect(doc.querySelector(`[${transient}]`), transient).toBeNull();
    }
    // Стены (сегменты и кубики) — с базовой opacity примитива 0.9, без маски.
    const walls = Array.from(doc.querySelectorAll('[data-wall-id]'));
    expect(walls.length).toBeGreaterThan(0);
    expect(
      walls.some((wall) =>
        wall.getAttribute('data-wall-id')?.startsWith('sp_0000000003'),
      ),
    ).toBe(true);
    for (const wall of walls) {
      expect(wall.getAttribute('opacity')).toBe('0.9');
      expect(wall.getAttribute('mask')).toBeNull();
    }
    const pc = doc.querySelector(`[data-token-id="${EXPORT_IDS.pc}"]`);
    expect(pc?.getAttribute('opacity')).toBe('1');
    expect(
      doc.querySelector(`[data-token-id="${EXPORT_IDS.hidden}"]`),
    ).toBeNull();
    expect(result.markup).not.toContain(EXPORT_TOKEN_LABELS.hidden);
    expect(doc.querySelector('[data-testid="diorama-token-ghost"]')).toBeNull();
    expect(doc.querySelectorAll('[data-token-id]')).toHaveLength(3);
    expect(
      pc?.querySelector('[data-testid="diorama-token-hp-ring"]'),
    ).not.toBeNull();
    const noHp = doc.querySelector(`[data-token-id="${EXPORT_IDS.noHp}"]`);
    expect(
      noHp?.querySelector('[data-testid="diorama-token-hp-ring"]'),
    ).toBeNull();
  });
});
