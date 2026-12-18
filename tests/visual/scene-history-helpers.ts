import {
  expect,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

import { seedScratchParty, type ScratchParty } from './editor-helpers';
import { openApp } from './helpers';

/**
 * Обвязка сценария истории вкладки «Сцены»: временный стол с длинной
 * библиотекой (несколько рядов локаций и одиночных сцен) и длинным обзором
 * «Flooded crypt» (шесть сцен), чтобы скролл `main#main-content` реально
 * возникал, а не проверялся на пустом месте. Все переходы — только через UI и
 * адрес; API используется лишь для сида, как в соседних спеках.
 */

export const PROLOGUE = 'Prologue';
export const AFTERWORD = 'Afterword';
export const CRYPT = 'Flooded crypt';
export const VAULT = 'Vault';
export const HALL = 'Hall';
export const BRIDGE = 'Bridge';

const HISTORY_SEED = {
  name: 'History scratch',
  chapters: [PROLOGUE, AFTERWORD],
  locations: [
    {
      chapter: 0,
      name: CRYPT,
      scenes: [
        { name: HALL, grid: { cols: 8, rows: 6 }, x: 0, y: 0 },
        { name: 'East chamber', grid: { cols: 8, rows: 6 }, x: 8, y: 0 },
        { name: 'West wing', grid: { cols: 8, rows: 6 }, x: 0, y: 6 },
        { name: 'North hall', grid: { cols: 8, rows: 6 }, x: 16, y: 0 },
        { name: 'Cellar', grid: { cols: 8, rows: 6 }, x: 8, y: 6 },
        { name: 'Crypt shrine', grid: { cols: 8, rows: 6 }, x: 0, y: 12 },
      ],
    },
    { chapter: 0, name: 'Upper hall', scenes: [] },
    {
      chapter: 0,
      name: 'Guard post',
      scenes: [{ name: 'Guard room', grid: { cols: 8, rows: 6 }, x: 0, y: 0 }],
    },
    { chapter: 0, name: 'Armory', scenes: [] },
    { chapter: 0, name: 'Library', scenes: [] },
    { chapter: 0, name: 'Chapel', scenes: [] },
    {
      chapter: 0,
      name: VAULT,
      scenes: [
        { name: 'Vault antechamber', grid: { cols: 8, rows: 6 }, x: 0, y: 0 },
      ],
    },
    { chapter: 1, name: 'Lower vault', scenes: [] },
  ],
  standalone: [
    { name: BRIDGE, chapter: 0, grid: { cols: 16, rows: 10 } },
    { name: 'Camp', chapter: 0, grid: { cols: 12, rows: 8 } },
    { name: 'Watchtower', chapter: 0, grid: { cols: 12, rows: 8 } },
    { name: 'Gate', chapter: 0, grid: { cols: 12, rows: 8 } },
    { name: 'Tower', chapter: 0, grid: { cols: 12, rows: 8 } },
    { name: 'Well', chapter: 0, grid: { cols: 12, rows: 8 } },
    { name: 'Mill', chapter: 0, grid: { cols: 12, rows: 8 } },
  ],
};

export async function seedHistoryParty(
  page: Page,
  context: BrowserContext,
): Promise<ScratchParty> {
  return seedScratchParty(page, context, HISTORY_SEED);
}

/** Открыть вкладку «Сцены» временного стола; по умолчанию с чужим параметром и hash. */
export async function openHistoryTab(
  page: Page,
  partyId: string,
  suffix = '&foo=bar#map',
): Promise<void> {
  await openApp(page, `/tables/${partyId}?tab=scenes${suffix}`);
  await expect(page.getByTestId('scene-editor')).toBeVisible();
  await expect(page.getByTestId('scenes-library')).toBeVisible();
}

export const urlParam = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);

export const urlHash = (page: Page): string => new URL(page.url()).hash;

export async function expectParam(
  page: Page,
  name: string,
  value: string | null,
): Promise<void> {
  await expect.poll(() => urlParam(page, name), `параметр ${name}`).toBe(value);
}

/** Адрес вкладки и чужие параметры, которые не должны теряться. */
export async function expectSceneUrl(
  page: Page,
  expected: {
    chapter?: string | null;
    location?: string | null;
    locationView?: string | null;
    sceneView?: string | null;
  },
): Promise<void> {
  await expectParam(page, 'tab', 'scenes');
  if ('chapter' in expected) {
    await expectParam(page, 'chapter', expected.chapter ?? null);
  }
  if ('location' in expected) {
    await expectParam(page, 'location', expected.location ?? null);
  }
  if ('locationView' in expected) {
    await expectParam(page, 'locationView', expected.locationView ?? null);
  }
  if ('sceneView' in expected) {
    await expectParam(page, 'sceneView', expected.sceneView ?? null);
  }
  // Чужие параметры и hash переживают каждую запись адреса.
  expect(urlParam(page, 'foo'), 'чужой параметр foo').toBe('bar');
  expect(urlHash(page), 'hash адреса').toBe('#map');
}

/**
 * Библиотека на нужной главе без обзора и просмотров: видимость, адрес и
 * метка записи одним вызовом — чтобы сценарии не повторяли один и тот же
 * блок проверок и не плодили клоны.
 */
export async function expectLibraryUrl(
  page: Page,
  chapterId: string,
): Promise<void> {
  await expect(page.getByTestId('scenes-library')).toBeVisible();
  await expectSceneUrl(page, {
    chapter: chapterId,
    location: null,
    locationView: null,
    sceneView: null,
  });
  await expectMarker(page, { role: 'library', depth: 0, base: 0 });
}

/**
 * Обзор локации в ожидаемом слое истории: видимость, заголовок, адрес и
 * метка. `depth` — глубина записи (0 у deep link, 1 у перехода из библиотеки).
 */
export async function expectOverview(
  page: Page,
  expected: {
    chapter: string;
    location: string;
    name: string;
    depth: number;
  },
): Promise<void> {
  await expect(page.getByTestId('location-overview')).toBeVisible();
  await expect(page.getByTestId('location-title')).toHaveText(expected.name);
  await expectSceneLayer(
    page,
    {
      chapter: expected.chapter,
      location: expected.location,
      locationView: null,
      sceneView: null,
    },
    { role: 'overview', depth: expected.depth, base: expected.depth },
  );
}

/**
 * Дождаться превью плиток в открытом просмотре локации. Считать по всей
 * странице нельзя: под просмотром остаётся библиотека со своими мини-картами
 * локаций, и `location-map` там не один.
 */
export async function expectViewerPreviewsReady(
  page: Page,
  count: number,
): Promise<void> {
  await expect(
    page
      .getByTestId('location-viewer')
      .getByTestId('location-map')
      .locator('[data-preview-state="ready"]'),
  ).toHaveCount(count, { timeout: 15_000 });
}

/**
 * Крестик просмотра сцены: закрывает только верхний слой, просмотр локации
 * остаётся (запись возвращается к locationView с той же глубиной/базой).
 */
export async function closeSceneViewerToLocation(
  page: Page,
  marker: { depth: number; base: number | null },
): Promise<void> {
  const sceneViewer = page.getByTestId('scene-viewer');
  await sceneViewer.getByTestId('scene-viewer-close').click();
  await expect(sceneViewer).toHaveCount(0);
  await expect(page.getByTestId('location-viewer')).toBeVisible();
  await expectSceneUrl(page, { locationView: '1', sceneView: null });
  await expectMarker(page, { role: 'locationView', ...marker });
}

/** Адрес и метка слоя одним вызовом: общая связка проверок сценария. */
export async function expectSceneLayer(
  page: Page,
  url: Parameters<typeof expectSceneUrl>[1],
  marker: Parameters<typeof expectMarker>[1],
): Promise<void> {
  await expectSceneUrl(page, url);
  await expectMarker(page, marker);
}

export async function mainScrollTop(page: Page): Promise<number> {
  return page.evaluate(
    () => document.getElementById('main-content')?.scrollTop ?? 0,
  );
}

export async function mainScrollMax(page: Page): Promise<number> {
  return page.evaluate(() => {
    const main = document.getElementById('main-content');
    return main ? main.scrollHeight - main.clientHeight : 0;
  });
}

/** Прокрутить `main#main-content` (не `window`) и дождаться позиции. */
export async function scrollMainTo(page: Page, top: number): Promise<void> {
  await page.evaluate((value) => {
    const main = document.getElementById('main-content');
    if (main) main.scrollTop = value;
  }, top);
  await expect
    .poll(() => mainScrollTop(page), `main.scrollTop → ${top}`)
    .toBe(top);
}

export async function expectMainScrollTop(
  page: Page,
  top: number,
  tolerance = 2,
): Promise<void> {
  await expect
    .poll(
      async () => Math.abs((await mainScrollTop(page)) - top),
      `main.scrollTop ≈ ${top}`,
    )
    .toBeLessThanOrEqual(tolerance);
}

/**
 * Прокрутить `main` к элементу так, чтобы он был виден целиком, и вернуть
 * фактическую позицию: клик Playwright'а тогда не дёргает скролл сам.
 */
export async function scrollMainToElement(
  page: Page,
  locator: Locator,
): Promise<number> {
  await locator.evaluate((element) =>
    element.scrollIntoView({ block: 'center' }),
  );
  const top = await mainScrollTop(page);
  return top;
}

export interface HistorySnapshot {
  hasNextState: boolean;
  hasNextTree: boolean;
  marker: {
    role: string;
    depth: number;
    base: number | null;
    scrollTop: number;
  } | null;
  historyLength: number;
}

/** Срез `history.state`: наша метка `dcsScenes`, поля Next.js и длина истории. */
export async function historySnapshot(page: Page): Promise<HistorySnapshot> {
  return page.evaluate(() => {
    const state = window.history.state as Record<string, unknown> | null;
    const raw = state?.dcsScenes;
    const marker =
      typeof raw === 'object' && raw !== null
        ? (raw as Record<string, unknown>)
        : null;
    return {
      hasNextState: state?.__NA === true,
      hasNextTree: state?.__PRIVATE_NEXTJS_INTERNALS_TREE != null,
      marker: marker
        ? {
            role: String(marker.role),
            depth: Number(marker.depth),
            base: marker.base === null ? null : Number(marker.base),
            scrollTop: Number(marker.scrollTop),
          }
        : null,
      historyLength: window.history.length,
    };
  });
}

export async function historyLength(page: Page): Promise<number> {
  return (await historySnapshot(page)).historyLength;
}

/** Метка `dcsScenes` текущей записи содержит ожидаемые роль/глубину/базу. */
export async function expectMarker(
  page: Page,
  expected: Partial<{
    role: string;
    depth: number;
    base: number | null;
  }>,
): Promise<void> {
  await expect
    .poll(async () => (await historySnapshot(page)).marker, 'метка dcsScenes')
    .toEqual(expect.objectContaining(expected));
}

/** Поля Next.js в `history.state` не затёрты нашими записями. */
export async function expectNextStatePreserved(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const snapshot = await historySnapshot(page);
      return { next: snapshot.hasNextState, tree: snapshot.hasNextTree };
    }, 'history.state Next.js сохранён')
    .toEqual({ next: true, tree: true });
}

/**
 * Открыть deep link и вернуть длину истории после загрузки. Переход по
 * `page.goto` обрезает forward-записи, поэтому сравнивать длину «до/после»
 * нельзя; отсутствие лишних шагов проверяется глубиной метки (0 у входа) и
 * тем, что закрытие/редактор не меняют длину.
 */
export async function openDeepLink(page: Page, path: string): Promise<number> {
  await openApp(page, path);
  return historyLength(page);
}

/** Карточка локации в библиотеке по названию. */
export function locationCard(page: Page, name: string): Locator {
  return page.getByTestId('location-card').filter({ hasText: name }).first();
}

/**
 * Плитка сцены на карте открытого просмотра локации. Ищем по `data-scene-id`,
 * а не по доступному имени: у активной сцены к имени добавляется «on TV».
 */
export function viewerTile(page: Page, sceneId: string): Locator {
  return page
    .getByTestId('location-viewer')
    .locator(`[data-testid="location-map-tile"][data-scene-id="${sceneId}"]`);
}

/** Карточка одиночной сцены в галерее по названию. */
export function sceneCard(page: Page, name: string): Locator {
  return page
    .getByTestId('scene-gallery-card')
    .filter({ hasText: name })
    .first();
}
