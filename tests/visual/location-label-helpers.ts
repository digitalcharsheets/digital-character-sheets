import { expect, type Page } from '@playwright/test';

/**
 * Подписи переходов на карте локации: каждый чип читается целиком, лежит
 * внутри карты, не накрывает другой чип и подписи сцен. Позиции считает
 * `layoutPortalLabels`; здесь проверяется результат в реальном DOM, включая
 * измеренные шрифтом размеры.
 */

interface VisualRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PortalLabelRect extends VisualRect {
  text: string;
  portalId: string;
  hidden: boolean;
  truncated: boolean;
}

/** Допуск на субпиксели и рамки: касание краями не считается наложением. */
const OVERLAP_EPS = 1;

function intersects(a: VisualRect, b: VisualRect): boolean {
  const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapY =
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return overlapX > OVERLAP_EPS && overlapY > OVERLAP_EPS;
}

/** Переключить вкладку боковой панели обзора локации: «Сцены»/«Переходы». */
export async function openLocationPanel(
  page: Page,
  panel: 'scenes' | 'portals',
): Promise<void> {
  const tab = page.getByTestId(`location-tab-${panel}`);
  await expect(tab, `вкладка ${panel}`).toBeVisible();
  if ((await tab.getAttribute('aria-selected')) !== 'true') {
    await tab.click();
  }
  await expect(tab, `вкладка ${panel} активна`).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByTestId(`location-panel-${panel}`)).toBeVisible();
}

export async function expectPortalLabelsReadable(
  page: Page,
  { expected }: { expected: number },
): Promise<void> {
  // Ждём загрузку шрифтов и раскладку: до неё чипы стоят по середине кривой.
  await page.evaluate(async () => {
    await document.fonts?.ready;
  });
  await expect(
    page.locator(
      '[data-testid="location-portal-label"][data-layout-ready="true"]',
    ),
    'подписи переходов ещё не разложены',
  ).toHaveCount(expected, { timeout: 10_000 });

  const map = page.getByTestId('location-map');
  const mapBox = await map.boundingBox();
  expect(mapBox, 'карта локации не видна').not.toBeNull();

  const labels = await page
    .locator('[data-testid="location-portal-label"]')
    .evaluateAll((elements): PortalLabelRect[] =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          text: (element.textContent ?? '').trim(),
          portalId: element.getAttribute('data-portal-id') ?? '',
          hidden:
            element.getAttribute('data-hidden') === 'true' ||
            getComputedStyle(element).visibility === 'hidden',
          truncated: element.scrollWidth > element.clientWidth + 1,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        };
      }),
    );
  expect(labels).toHaveLength(expected);

  const visible = labels.filter((label) => !label.hidden);
  expect(
    visible.map((label) => `${label.portalId}:${label.text}`),
    'часть подписей переходов скрыта, хотя должна быть читаема',
  ).toHaveLength(expected);

  const sceneLabels = await page
    .locator('[data-testid="location-map-scene-label"]')
    .evaluateAll((elements): VisualRect[] =>
      elements
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          };
        })
        .filter((rect) => rect.width > 0 && rect.height > 0),
    );

  for (const label of visible) {
    expect(label.text, 'пустая подпись перехода').not.toBe('');
    expect(
      label.truncated,
      `чип «${label.text}» обрезан: текст не читается целиком`,
    ).toBe(false);
    expect(label.x, `чип «${label.text}» левее карты`).toBeGreaterThanOrEqual(
      mapBox!.x - 1,
    );
    expect(label.y, `чип «${label.text}» выше карты`).toBeGreaterThanOrEqual(
      mapBox!.y - 1,
    );
    expect(
      label.x + label.width,
      `чип «${label.text}» правее карты`,
    ).toBeLessThanOrEqual(mapBox!.x + mapBox!.width + 1);
    expect(
      label.y + label.height,
      `чип «${label.text}» ниже карты`,
    ).toBeLessThanOrEqual(mapBox!.y + mapBox!.height + 1);
  }

  for (let first = 0; first < visible.length; first += 1) {
    for (let second = first + 1; second < visible.length; second += 1) {
      expect(
        intersects(visible[first], visible[second]),
        `чипы «${visible[first].text}» и «${visible[second].text}» перекрываются`,
      ).toBe(false);
    }
  }

  for (const label of visible) {
    for (const sceneLabel of sceneLabels) {
      expect(
        intersects(label, sceneLabel),
        `чип «${label.text}» накрывает подпись сцены`,
      ).toBe(false);
    }
  }
}

interface TextClipState {
  text: string;
  clippedX: boolean;
  clippedY: boolean;
}

async function readTextClipState(
  page: Page,
  selector: string,
): Promise<TextClipState[]> {
  return page.locator(selector).evaluateAll((elements) =>
    elements.map((element) => ({
      text: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
      clippedX: element.scrollWidth > element.clientWidth + 1,
      clippedY: element.scrollHeight > element.clientHeight + 1,
    })),
  );
}

/**
 * Узкие списки обзора локации и библиотеки: имена сцен, маршруты переходов и
 * мета главы читаются целиком — либо помещаются в строку, либо переносятся,
 * но не обрезаются многоточием и не прячутся под `line-clamp`.
 */
export async function expectLocationListsReadable(
  page: Page,
  {
    scenes,
    transitions,
    chapterMeta,
  }: {
    scenes?: number;
    transitions?: number;
    chapterMeta?: string;
  },
): Promise<void> {
  if (scenes !== undefined) {
    await openLocationPanel(page, 'scenes');
    const items = await readTextClipState(
      page,
      '[data-testid="location-scene-row"] [data-testid="location-scene-select"]',
    );
    expect(items, 'имена сцен в списке').toHaveLength(scenes);
    for (const item of items) {
      expect(item.text, 'пустое имя сцены').not.toBe('');
      expect(item.clippedX, `имя сцены «${item.text}» обрезано по ширине`).toBe(
        false,
      );
      expect(item.clippedY, `имя сцены «${item.text}» обрезано по высоте`).toBe(
        false,
      );
    }
  }

  if (transitions !== undefined) {
    await openLocationPanel(page, 'portals');
    const routes = await readTextClipState(
      page,
      '[data-testid="location-portal-route"]',
    );
    expect(routes, 'маршруты переходов в списке').toHaveLength(transitions);
    for (const route of routes) {
      expect(route.text, 'пустой маршрут перехода').not.toBe('');
      expect(route.clippedX, `маршрут «${route.text}» обрезан по ширине`).toBe(
        false,
      );
      expect(route.clippedY, `маршрут «${route.text}» обрезан по высоте`).toBe(
        false,
      );
    }
    const captions = await readTextClipState(
      page,
      '[data-testid="location-portal-caption"]',
    );
    expect(captions, 'подписи переходов в списке').toHaveLength(transitions);
    for (const caption of captions) {
      expect(
        caption.clippedX,
        `подпись «${caption.text}» обрезана по ширине`,
      ).toBe(false);
      expect(
        caption.clippedY,
        `подпись «${caption.text}» обрезана по высоте`,
      ).toBe(false);
    }
  }

  if (chapterMeta !== undefined) {
    const metas = await readTextClipState(page, '[data-testid="chapter-meta"]');
    expect(metas.length, 'мета главы в списке').toBeGreaterThan(0);
    expect(
      metas.map((meta) => meta.text),
      'мета главы не найдена',
    ).toContain(chapterMeta);
    for (const meta of metas) {
      expect(
        meta.clippedX,
        `мета главы «${meta.text}» обрезана по ширине`,
      ).toBe(false);
      expect(
        meta.clippedY,
        `мета главы «${meta.text}» обрезана по высоте`,
      ).toBe(false);
    }
  }

  if (transitions !== undefined && scenes !== undefined) {
    // После проверки обеих вкладок возвращаем обзор к «Сценам в локации»:
    // вызывающие сценарии дальше работают со списком сцен и снимают кадр.
    await openLocationPanel(page, 'scenes');
  }
}

/**
 * Одна primary-кнопка в полосе действий обзора локации: в обычном режиме
 * главная — «Done», в расстановке — «Finish layout»; вторая остаётся outline.
 * Включает режим расстановки и возвращает управление.
 */
export async function expectLayoutTogglePrimary(page: Page): Promise<void> {
  const done = page.getByTestId('location-done');
  const layout = page.getByTestId('location-edit-layout');
  await expect(done).toHaveClass(/bg-primary/);
  await expect(layout).not.toHaveClass(/bg-primary/);
  await layout.click();
  await expect(layout).toHaveClass(/bg-primary/);
  await expect(done).not.toHaveClass(/bg-primary/);
  await expect(done).toHaveClass(/bg-background/);
}
