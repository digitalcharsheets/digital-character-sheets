import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  dioramaObjects,
  toRenderModelFromRecord,
  type SceneRenderModel,
} from '@/lib/scene';

import { ARENA_RECORD } from '@tests/support/scene-arena';
import { STRESS_RECORD } from '@tests/support/scene-lod-stress';

/**
 * ─── LANDMARK: LOD BUDGET ─────────────────────────────────────────────────
 * Замеры LOD до/после на двух стендах: постоянная арена 24×24 (не должна
 * стать хуже базы) и синтетический стресс из 240 фигур (180 стен-эллипсов,
 * 20 эллипсов пола, 20 стен-дуг, 20 стен-C). Считаются узлы SVG, объекты
 * стен, размер разметки и медианное время сборки; пороги — из фактического
 * замера «после», база зафиксирована константами ниже.
 *
 * Фактические замеры (2026-12-19, HEAD `e1592014` в /tmp-архиве против
 * рабочего дерева; медиана 3 прогонов, арена — 7):
 *
 *   стенд                 база                         после
 *   арена, диорама        356 узлов / 58 102 Б        356 узлов / 57 657 Б
 *   арена, flat           167 узлов / 21 276 Б        167 узлов / 21 618 Б*
 *   стресс, диорама       73 625 узлов / 18 394 стен  36 373 узлов / 9 096 стен
 *                         8 596 174 Б / 1309,8 мс      4 246 797 Б / 595,9–816,5 мс
 *   стресс, flat          491 узел / 56 645 Б         491 узел / 56 645 Б
 *
 * (*) +342 Б flat-арены — это `aria-label` подписей (R-14), не LOD; узлы
 * не изменились. Стресс не содержит подписей, поэтому его байты меняет
 * только LOD: −50,6 % узлов, −50,5 % объектов стен, −50,6 % разметки,
 * время рендера −38…−55 % (шумный замер при параллельной нагрузке).
 *
 * 2026-12-22 (VISUAL-FIX UI-14): арена, диорама — 357 узлов / 57 888 Б;
 * +1 узел и +231 Б — лидер-линия сдвинутой от токена подписи «Cursed
 * ground» (обход подписей токенами). Flat-арена не изменилась (167 узлов).
 */

const ARENA_MODEL: SceneRenderModel = toRenderModelFromRecord(ARENA_RECORD);
const STRESS_MODEL: SceneRenderModel = toRenderModelFromRecord(STRESS_RECORD);

/** База до LOD (HEAD `e1592014`, та же стресс-фикстура). */
const BASELINE = {
  arenaDioramaNodes: 356,
  arenaDioramaWalls: 44,
  arenaDioramaBytes: 58_102,
  arenaFlatNodes: 167,
  arenaFlatBytes: 21_276,
  stressDioramaNodes: 73_625,
  stressDioramaWalls: 18_394,
  stressDioramaBytes: 8_596_174,
  stressDioramaMs: 1309.85,
  stressFlatNodes: 491,
  stressFlatBytes: 56_645,
} as const;

/** Бюджеты «после»: узлы/байты/объекты — детерминированные. */
const BUDGET = {
  arenaDioramaNodes: 357,
  arenaDioramaBytes: 58_102,
  arenaFlatBytes: 21_800,
  stressDioramaNodes: 40_000,
  stressDioramaWalls: 10_000,
  stressDioramaBytes: 4_500_000,
  stressFlatNodes: 491,
  stressFlatBytes: 56_645,
  // Время — грубый потолок с запасом на шумную машину; фактически ~0,6–0,8 с.
  stressRenderMs: 1_100,
  arenaRenderMs: 80,
} as const;

function countNodes(markup: string): number {
  return (markup.match(/<[a-zA-Z][^>]*>/g) ?? []).length;
}

function countWalls(markup: string): number {
  return (markup.match(/data-testid="diorama-wall"/g) ?? []).length;
}

function renderDiorama(model: SceneRenderModel): string {
  return renderToStaticMarkup(createElement(DioramaSvg, { scene: model }));
}

function renderFlat(model: SceneRenderModel): string {
  return renderToStaticMarkup(createElement(SceneSvg, { scene: model }));
}

function medianMs(run: () => string, iterations: number): number {
  run();
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const started = performance.now();
    run();
    samples.push(performance.now() - started);
  }
  samples.sort((left, right) => left - right);
  return samples[Math.floor(samples.length / 2)];
}

interface Measure {
  nodes: number;
  walls: number;
  bytes: number;
  ms: number;
}

function measure(
  model: SceneRenderModel,
  render: (model: SceneRenderModel) => string,
  iterations: number,
): Measure {
  const markup = render(model);
  return {
    nodes: countNodes(markup),
    walls: countWalls(markup),
    bytes: markup.length,
    ms: medianMs(() => render(model), iterations),
  };
}

describe('LOD budget: стресс-фикстура', () => {
  const diorama = measure(STRESS_MODEL, renderDiorama, 3);
  const flat = measure(STRESS_MODEL, renderFlat, 3);
  const objects = dioramaObjects(STRESS_MODEL);

  it('узлы, стены, объекты и разметка — не меньше 40% ниже базы', () => {
    expect(diorama.nodes).toBeLessThanOrEqual(BUDGET.stressDioramaNodes);
    expect(diorama.walls).toBeLessThanOrEqual(BUDGET.stressDioramaWalls);
    expect(diorama.bytes).toBeLessThanOrEqual(BUDGET.stressDioramaBytes);
    expect(objects.length).toBe(diorama.walls);
    expect(objects.length).toBeLessThanOrEqual(BUDGET.stressDioramaWalls);
    expect(1 - diorama.nodes / BASELINE.stressDioramaNodes).toBeGreaterThan(
      0.4,
    );
    expect(1 - diorama.walls / BASELINE.stressDioramaWalls).toBeGreaterThan(
      0.4,
    );
    expect(1 - diorama.bytes / BASELINE.stressDioramaBytes).toBeGreaterThan(
      0.4,
    );
    expect(diorama.walls).toBeLessThan(BASELINE.stressDioramaWalls * 0.6);
  });

  it('время рендера диорамы ниже базы и в бюджете', () => {
    expect(diorama.ms).toBeLessThan(BUDGET.stressRenderMs);
    expect(diorama.ms).toBeLessThan(BASELINE.stressDioramaMs);
    // Фактическое снижение на свободной машине — 38–55%; при шумной нагрузке
    // проверяем хотя бы уверенное «не хуже» (≥ 10%).
    expect(1 - diorama.ms / BASELINE.stressDioramaMs).toBeGreaterThan(0.1);
  });

  it('flat-рендер стресса не изменился: LOD — только там, где геометрия флэттенится', () => {
    expect(flat.nodes).toBe(BUDGET.stressFlatNodes);
    expect(flat.nodes).toBe(BASELINE.stressFlatNodes);
    expect(flat.bytes).toBe(BUDGET.stressFlatBytes);
    expect(flat.bytes).toBe(BASELINE.stressFlatBytes);
    expect(flat.ms).toBeLessThan(BUDGET.arenaRenderMs);
  });
});

describe('LOD budget: арена не хуже базы', () => {
  const diorama = measure(ARENA_MODEL, renderDiorama, 7);
  const flat = measure(ARENA_MODEL, renderFlat, 7);

  it('диорама: 357 узлов (+1 лидер UI-14) и 44 стены, разметка не выросла', () => {
    expect(diorama.nodes).toBeLessThanOrEqual(BUDGET.arenaDioramaNodes);
    // +1 лидер-линия: подпись «Cursed ground» сдвинута от токена (UI-14).
    expect(diorama.nodes).toBe(BASELINE.arenaDioramaNodes + 1);
    expect(diorama.walls).toBe(BASELINE.arenaDioramaWalls);
    expect(diorama.bytes).toBeLessThanOrEqual(BUDGET.arenaDioramaBytes);
    expect(diorama.ms).toBeLessThan(BUDGET.arenaRenderMs);
  });

  it('flat: те же 167 узлов; LOD его не касается', () => {
    expect(flat.nodes).toBe(BASELINE.arenaFlatNodes);
    // +342 Б — `aria-label` подписей (R-14), не LOD; узлы прежние.
    expect(flat.bytes).toBeLessThanOrEqual(BUDGET.arenaFlatBytes);
    expect(flat.bytes).toBeGreaterThanOrEqual(BASELINE.arenaFlatBytes);
    expect(flat.ms).toBeLessThan(BUDGET.arenaRenderMs);
  });
});
