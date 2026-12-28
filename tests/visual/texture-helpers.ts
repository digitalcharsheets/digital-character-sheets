import {
  expect,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

import type { ScenePatch, SceneRecord, SceneTexture } from '@/lib/scene';

import {
  TEXTURE_BACKGROUND,
  TEXTURE_CANVAS,
  TEXTURE_EXPECTED,
  TEXTURE_GRID,
  TEXTURE_IDS,
  TEXTURE_LAYOUT,
  TEXTURE_LOCATION_NAME,
  TEXTURE_NEIGHBOR_NAME,
  TEXTURE_NEIGHBOR_PATCH,
  TEXTURE_PORTAL_LABEL,
  TEXTURE_SCENE_NAME,
  TEXTURE_TOKEN_IDS,
  texturePatch,
} from '../support/scene-texture';
import {
  openLocationOverview,
  openScratchScenesTab,
  seedScratchParty,
} from './editor-helpers';
import { openApp, prepare } from './helpers';
import { expectDisplayLive } from './layout-helpers';

/**
 * ─── LANDMARK: SURFACE TEXTURE VISUAL HELPERS ─────────────────────────────
 * Сев showcase «Texture showcase» (16×12, 1 m, paper) в локации «Texture
 * gallery» 48×32, PATCH фактуры через API, ТВ/игрок/просмотрщик, редактор с
 * Select «Фактуры», а также проверки `data-texture`, паттернов и уникальности
 * `url(#…)`.
 *
 * Паттерны плоской карты и диорамы различаются набором поверхностей: у
 * диорамы вместо штриха стен (`wall`) три грани (`wall-top`/`wall-side-x`/
 * `wall-side-y`) с изометрическим `patternTransform`. Проверка сверяет и
 * объявленные `<pattern>`, и реальные заливки `url(#…)`, чтобы «мёртвый»
 * паттерн в `<defs>` не сошёл за работающую фактуру.
 *
 * Экран открывается без чистки cookie: мастеру нужен PATCH между кадрами
 * Off → Soft → Strong, а `/display/<token>` — публичная страница и с валидной
 * сессией рендерится как экран игроков (localStorage-снимок согласован с
 * cookie, поэтому клиентский bootstrap не уводит на `/login`).
 */

const FLAT_SURFACES = [
  'base',
  'floor',
  'water',
  'hazard',
  'decor',
  'wall',
] as const;

const DIORAMA_SURFACES = [
  'base',
  'floor',
  'water',
  'hazard',
  'decor',
  'wall-top',
  'wall-side-x',
  'wall-side-y',
] as const;

const WALL_FACE_TRANSFORMS: Record<string, string> = {
  'wall-top': 'matrix(0.866 0.5 -0.866 0.5 0 0)',
  'wall-side-x': 'matrix(1 0.577 0 1 0 0)',
  'wall-side-y': 'matrix(1 -0.577 0 1 0 0)',
};

const WALL_FACE_KIND: Record<string, string> = {
  'wall-top': 'top',
  'wall-side-x': 'side-x',
  'wall-side-y': 'side-y',
};

const TEXTURE_LABELS: Record<SceneTexture, string> = {
  off: 'Off',
  soft: 'Soft',
  strong: 'Strong',
};

/**
 * Активный канвас кадра: в просмотрщике поверх композитной карты локации в
 * DOM два `scene-canvas`, поэтому берём канвас `scene-viewer`, когда он открыт;
 * в редакторе/ТВ/на экране — единственный канвас страницы.
 */
async function activeCanvas(page: Page): Promise<Locator> {
  const viewer = page.getByTestId('scene-viewer');
  if ((await viewer.count()) > 0 && (await viewer.isVisible())) {
    const scoped = viewer.getByTestId('scene-canvas');
    if ((await scoped.count()) > 0) return scoped.first();
  }
  return page.getByTestId('scene-canvas').first();
}

export interface TextureScratch {
  partyId: string;
  locationId: string;
  showcaseId: string;
  neighborId: string;
  sceneIds: Record<string, string>;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function sceneUrl(partyId: string, sceneId: string): string {
  return `/api/parties/${partyId}/scenes/${sceneId}`;
}

async function patchScene(
  page: Page,
  partyId: string,
  sceneId: string,
  patch: ScenePatch,
  label: string,
): Promise<SceneRecord> {
  const response = await page.request.patch(sceneUrl(partyId, sceneId), {
    headers: { 'If-Match': '*' },
    data: patch,
  });
  expect(response.status(), `PATCH сцены «${label}»`).toBe(200);
  return ((await response.json()) as { scene: SceneRecord }).scene;
}

export async function activateTextureScene(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<void> {
  const response = await page.request.put(
    `/api/parties/${partyId}/active-scene`,
    { data: { sceneId } },
  );
  expect(response.status(), 'активная сцена').toBe(200);
}

/**
 * Свой временный стол с локацией «Texture gallery»: showcase и neighbor
 * PATCH-ятся сразу (showcase — с порталом на neighbor), showcase активна.
 */
export async function seedTextureScenes(
  page: Page,
  context: BrowserContext,
): Promise<TextureScratch> {
  const scratch = await seedScratchParty(page, context, {
    name: 'Texture gallery scratch',
    chapters: ['Chapter One'],
    locations: [
      {
        chapter: 0,
        name: TEXTURE_LOCATION_NAME,
        cols: TEXTURE_CANVAS.cols,
        rows: TEXTURE_CANVAS.rows,
        grid: TEXTURE_LAYOUT.grid,
        background: TEXTURE_BACKGROUND,
        scenes: [
          {
            name: TEXTURE_SCENE_NAME,
            grid: {
              cols: TEXTURE_GRID.cols,
              rows: TEXTURE_GRID.rows,
              unit: TEXTURE_GRID.unit,
              size: TEXTURE_GRID.size,
            },
            background: TEXTURE_BACKGROUND,
            x: TEXTURE_LAYOUT.scenes.showcase.x,
            y: TEXTURE_LAYOUT.scenes.showcase.y,
          },
          {
            name: TEXTURE_NEIGHBOR_NAME,
            grid: TEXTURE_GRID,
            background: TEXTURE_BACKGROUND,
            x: TEXTURE_LAYOUT.scenes.neighbor.x,
            y: TEXTURE_LAYOUT.scenes.neighbor.y,
          },
        ],
      },
    ],
  });
  const locationId = scratch.locationIds[0];
  const showcaseId = scratch.sceneIds[TEXTURE_SCENE_NAME];
  const neighborId = scratch.sceneIds[TEXTURE_NEIGHBOR_NAME];
  expect(locationId, 'локация фактур создана').toBeTruthy();
  expect(showcaseId, 'сцена showcase создана').toBeTruthy();
  expect(neighborId, 'сцена neighbor создана').toBeTruthy();

  await patchScene(
    page,
    scratch.partyId,
    showcaseId,
    texturePatch('soft', neighborId),
    TEXTURE_SCENE_NAME,
  );
  await patchScene(
    page,
    scratch.partyId,
    neighborId,
    TEXTURE_NEIGHBOR_PATCH,
    TEXTURE_NEIGHBOR_NAME,
  );
  await activateTextureScene(page, scratch.partyId, showcaseId);
  return {
    partyId: scratch.partyId,
    locationId,
    showcaseId,
    neighborId,
    sceneIds: scratch.sceneIds,
  };
}

export async function readTextureScene(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<SceneRecord> {
  const response = await page.request.get(sceneUrl(partyId, sceneId));
  expect(response.ok(), 'чтение сцены').toBe(true);
  return ((await response.json()) as { scene: SceneRecord }).scene;
}

/**
 * PATCH фактуры showcase (с порталом на neighbor, чтобы смена фактуры не
 * роняла переход) и проверка, что сервер принял именно её.
 */
export async function patchTexture(
  page: Page,
  partyId: string,
  sceneId: string,
  texture: SceneTexture,
  portalTargetSceneId?: string,
): Promise<SceneRecord> {
  const scene = await patchScene(
    page,
    partyId,
    sceneId,
    texturePatch(texture, portalTargetSceneId),
    `фактура ${texture}`,
  );
  expect(scene.texture, `фактура «${texture}» в ответе PATCH`).toBe(texture);
  return scene;
}

/** Открыть обзор локации «Texture gallery» с временного стола мастера. */
export async function openTextureOverview(
  page: Page,
  partyId: string,
): Promise<void> {
  await openScratchScenesTab(page, partyId);
  await openLocationOverview(page, TEXTURE_LOCATION_NAME);
}

/**
 * Открыть showcase в редакторе сцены локации: обзор → карандаш в строке
 * сцены. Сцена в локации, поэтому фон/сетка заблокированы, а фактура — нет.
 */
export async function openTextureEditor(
  page: Page,
  partyId: string,
  sceneName: string = TEXTURE_SCENE_NAME,
): Promise<void> {
  await openTextureOverview(page, partyId);
  const row = page
    .getByTestId('location-scene-row')
    .filter({ hasText: sceneName })
    .first();
  await expect(row, `строка сцены «${sceneName}»`).toBeVisible();
  await row.getByTestId('location-scene-edit').click();
  await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
  await expect(await activeCanvas(page)).toBeVisible();
}

/** Закрыть редактор кнопкой «Готово» и дождаться обзора локации. */
export async function closeTextureEditor(page: Page): Promise<void> {
  await page.getByTestId('scene-editor-done').click();
  await expect(page.getByTestId('scene-editor-overlay')).toHaveCount(0);
  await expect(page.getByTestId('location-overview')).toBeVisible();
}

/**
 * Открыть панель свойств и вкладку «Scene»: на планшете панель выезжает по
 * кнопке, на десктопе уже видна. Возвращает панель для проверок ширины/полей.
 */
export async function openTextureSettings(page: Page): Promise<Locator> {
  const panel = page.getByTestId('scene-properties-panel');
  if (!(await panel.isVisible())) {
    await page.getByTestId('scene-editor-properties-toggle').click();
  }
  await expect(panel).toBeVisible();
  await panel.getByRole('tab', { name: 'Scene', exact: true }).click();
  await expect(page.getByTestId('scene-texture-select')).toBeVisible();
  return panel;
}

/** Закрыть выезжающую панель свойств на планшете. */
export async function closeTextureSettings(page: Page): Promise<void> {
  await page.getByTestId('scene-editor-properties-toggle').click();
  await expect(page.getByTestId('scene-properties-panel')).toBeHidden();
}

/**
 * Выбрать фактуру в Select и дождаться сохранения: выбор помечает сцену
 * грязной, кнопка Save отправляет PATCH, бейдж становится «Saved».
 * `checkOptions` попутно требует все три пункта Off/Soft/Strong в списке.
 */
export async function setTextureViaSelect(
  page: Page,
  texture: SceneTexture,
  options: { checkOptions?: boolean } = {},
): Promise<void> {
  const trigger = page.getByTestId('scene-texture-select');
  await expect(trigger).toBeEnabled();
  await trigger.click();
  if (options.checkOptions) {
    for (const label of Object.values(TEXTURE_LABELS)) {
      await expect(
        page.getByRole('option', { name: label, exact: true }),
        `пункт «${label}»`,
      ).toBeVisible();
    }
  }
  const option = page.getByRole('option', {
    name: TEXTURE_LABELS[texture],
    exact: true,
  });
  await expect(option).toBeVisible();
  await option.click();
  await expect(trigger).toContainText(TEXTURE_LABELS[texture]);
  const state = page.getByTestId('scene-save-state');
  await expect(state).toHaveText('Unsaved changes');

  const overlay = page.getByTestId('scene-editor-overlay');
  const patched = page.waitForResponse(
    (response) =>
      response.url().includes('/api/parties/') &&
      response.request().method() === 'PATCH' &&
      response.status() === 200,
  );
  await overlay.getByRole('button', { name: 'Save', exact: true }).click();
  await patched;
  await expect(state).toHaveText('Saved', { timeout: 10_000 });
}

/**
 * Экран игроков/ТВ без чистки сессии мастера: сцена активна, ссылка
 * выпущена, `/display/<token>` открыт в тёмной теме. Возвращает токен —
 * им же перезагружают экран после PATCH.
 */
export async function openTextureDisplay(
  page: Page,
  context: BrowserContext,
  partyId: string,
  sceneId: string,
  options: { tv?: boolean } = {},
): Promise<{ token: string }> {
  if (options.tv) {
    await page.setViewportSize({ width: 1920, height: 1080 });
  }
  await activateTextureScene(page, partyId, sceneId);
  const issued = await page.request.post(`/api/parties/${partyId}/display`, {
    data: {},
  });
  expect(issued.ok(), 'выпуск ссылки экрана').toBe(true);
  const { token } = (await issued.json()) as { token: string };
  expect(token, 'токен экрана').toBeTruthy();
  await prepare(context, {
    authenticated: false,
    language: 'en',
    theme: 'dark',
  });
  await openApp(page, `/display/${token}`);
  await expect(page.getByTestId('display-screen')).toBeVisible();
  await expectDisplayLive(page);
  return { token };
}

/** Перезагрузить экран игроков после PATCH: сервер отдаёт свежий payload. */
export async function refreshTextureDisplay(
  page: Page,
  token: string,
): Promise<void> {
  await openApp(page, `/display/${token}`);
  await expect(page.getByTestId('display-screen')).toBeVisible();
  await expectDisplayLive(page);
}

/**
 * Read-only просмотрщик сцены локации: карточка локации → просмотр
 * локации → плитка showcase → SceneViewer поверх.
 */
export async function openTextureViewer(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<void> {
  // Сцена лежит в локации: глубокий deep link открывает обзор локации и
  // SceneViewer поверх него (тот же путь, что F5/ссылка из истории), без
  // клика по плитке: композитной карты плиток у обзора нет.
  const listResponse = await page.request.get(`/api/parties/${partyId}/scenes`);
  expect(listResponse.status(), 'список сцен и локаций').toBe(200);
  const list = (await listResponse.json()) as {
    locations: Array<{ id: string }>;
  };
  const locationId = list.locations[0]?.id;
  expect(locationId, 'локация сцены существует').toBeTruthy();
  await openApp(
    page,
    `/tables/${partyId}?tab=scenes&legacy=1&location=${locationId}&locationView=1&sceneView=${sceneId}`,
  );
  await expect(page.getByTestId('location-viewer')).toBeVisible();
  await expect(page.getByTestId('scene-viewer')).toBeVisible();
  await expect(await activeCanvas(page)).toBeVisible();
}

/**
 * Единственная активная карта кадра: диорама на ТВ, карта канваса в
 * редакторе/просмотрщике (за ними в DOM могут оставаться превью локации) или
 * плоская карта экрана игроков.
 */
async function mapRoot(page: Page): Promise<Locator> {
  const diorama = page.getByTestId('diorama-svg');
  if ((await diorama.count()) > 0 && (await diorama.isVisible())) {
    await expect(diorama).toHaveCount(1);
    return diorama;
  }
  const canvas = await activeCanvas(page);
  if ((await canvas.count()) > 0 && (await canvas.first().isVisible())) {
    const map = canvas.first().getByTestId('display-scene');
    await expect(map).toHaveCount(1);
    return map;
  }
  const map = page.getByTestId('display-scene');
  await expect(map).toHaveCount(1);
  return map;
}

/** Текущая карта (диорама или flat/skew) и её `data-texture`. */
export async function expectTextureAttr(
  page: Page,
  texture: SceneTexture,
): Promise<Locator> {
  const root = await mapRoot(page);
  await expect(root).toBeVisible();
  await expect(root).toHaveAttribute('data-texture', texture);
  const view = (await root.getAttribute('data-view')) ?? '';
  expect(['flat', 'skew', 'diorama']).toContain(view);
  return root;
}

/**
 * Проверка паттернов текущей карты: у `off` нет ни одного `-tex-` id/ссылки;
 * у `soft`/`strong` — ровно ожидаемый набор поверхностей, все `<pattern>` с
 * `userSpaceOnUse`, id уникальны и каждая заливка `url(#…)` ссылается на
 * объявленный в этой же карте элемент. У диорамы — изометрические
 * `patternTransform` граней и заливка граней стен.
 */
export async function expectTexturePatterns(
  page: Page,
  texture: SceneTexture,
): Promise<Locator> {
  const root = await expectTextureAttr(page, texture);
  const view = (await root.getAttribute('data-view')) ?? '';
  const renderer = view === 'diorama' ? 'diorama' : 'flat';

  if (texture === 'off') {
    await expect(
      root.locator('pattern[id*="-tex-"]'),
      'off: паттернов фактуры нет',
    ).toHaveCount(0);
    const markup = await root.innerHTML();
    expect(markup, 'off: никаких -tex- в разметке').not.toContain('-tex-');
    expect(markup, 'off: никаких url(#…-tex-…)').not.toContain(
      'url(#scene-tex-',
    );
    return root;
  }

  const surfaces: readonly string[] =
    renderer === 'diorama' ? DIORAMA_SURFACES : FLAT_SURFACES;
  const patterns = root.locator('pattern[id*="-tex-"]');
  await expect(patterns, `паттерны ${renderer}/${texture}`).toHaveCount(
    surfaces.length,
  );

  const ids = await patterns.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('id') ?? ''),
  );
  expect(new Set(ids).size, 'id паттернов уникальны').toBe(ids.length);
  // На странице может быть несколько экземпляров карты (превью локации под
  // просмотрщиком), но id паттернов не должны повторяться и между ними.
  const documentIds = await page
    .locator('pattern[id*="-tex-"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('id') ?? ''));
  expect(
    new Set(documentIds).size,
    'id паттернов уникальны во всём документе',
  ).toBe(documentIds.length);
  for (const id of ids) {
    await expect(
      root.locator(`pattern[id="${id}"]`),
      `pattern ${id}`,
    ).toHaveAttribute('patternUnits', 'userSpaceOnUse');
  }
  for (const surface of surfaces) {
    const matches = ids.filter((id) => id.endsWith(`-tex-${surface}`));
    expect(matches, `паттерн поверхности ${surface}`).toHaveLength(1);
  }

  // `url(#…)` в карте ссылается не только на паттерны фактур: сетка,
  // градиенты/маски ауры — тоже объявленные id этой карты. Ссылка на
  // несуществующий или чужой id — ошибка; каждая поверхность должна быть
  // реально залита своим паттерном.
  const allIds = await root
    .locator('[id]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('id') ?? ''));
  const fills = await root
    .locator('[fill^="url(#"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('fill')));
  const refs = fills
    .map((fill) => /^url\(#(.+)\)$/u.exec(fill ?? '')?.[1])
    .filter((ref): ref is string => ref !== undefined);
  for (const ref of refs) {
    expect(allIds, `заливка ссылается на объявленный id ${ref}`).toContain(ref);
  }
  for (const surface of surfaces) {
    expect(
      refs.some((ref) => ref.endsWith(`-tex-${surface}`)),
      `поверхность ${surface} реально залита паттерном`,
    ).toBe(true);
  }

  if (renderer === 'diorama') {
    for (const [surface, transform] of Object.entries(WALL_FACE_TRANSFORMS)) {
      const id = ids.find((item) => item.endsWith(`-tex-${surface}`))!;
      await expect(
        root.locator(`pattern[id="${id}"]`),
        `patternTransform ${surface}`,
      ).toHaveAttribute('patternTransform', transform);
      const face = WALL_FACE_KIND[surface];
      const faces = root.locator(`[data-wall-face="${face}"]`);
      const count = await faces.count();
      expect(count, `грани стены ${face}`).toBeGreaterThan(0);
      const faceFills = await faces.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('fill') ?? ''),
      );
      for (const fill of faceFills) {
        expect(fill, `заливка грани ${face}`).toBe(`url(#${id})`);
      }
    }
  }
  return root;
}

/** Видимая карта: диорама на ТВ или плоская/скос-карта в остальных кадрах. */
async function visibleTextureRoot(page: Page): Promise<Locator> {
  return mapRoot(page);
}

/** Разметка паттерна поверхности — для сравнения Soft/Strong. */
export async function patternMarkup(
  page: Page,
  surface: string,
): Promise<string> {
  const root = await visibleTextureRoot(page);
  const pattern = root.locator(`pattern[id$="-tex-${surface}"]`).first();
  await expect(pattern, `паттерн ${surface}`).toHaveCount(1);
  return pattern.innerHTML();
}

/** Видимые подписи токенов читаемы и не обрезаны краем карты. */
export async function expectTextureTokenLabelsReadable(
  page: Page,
  root?: Locator,
): Promise<void> {
  const map = root ?? (await visibleTextureRoot(page));
  const rootBox = await map.boundingBox();
  expect(rootBox, 'bbox карты').not.toBeNull();
  for (const label of TEXTURE_EXPECTED.visibleTokenLabels) {
    const tokenLabel = map
      .locator('[data-testid="token-label"]')
      .filter({ hasText: label })
      .first();
    await expect(tokenLabel, `подпись токена «${label}»`).toBeVisible();
    const box = await tokenLabel.boundingBox();
    expect(box, `bbox подписи «${label}»`).not.toBeNull();
    expect(
      box!.x,
      `подпись «${label}» не обрезана слева`,
    ).toBeGreaterThanOrEqual(rootBox!.x - 1);
    expect(
      box!.y,
      `подпись «${label}» не обрезана сверху`,
    ).toBeGreaterThanOrEqual(rootBox!.y - 1);
    expect(
      box!.x + box!.width,
      `подпись «${label}» не обрезана справа`,
    ).toBeLessThanOrEqual(rootBox!.x + rootBox!.width + 1);
    expect(
      box!.y + box!.height,
      `подпись «${label}» не обрезана снизу`,
    ).toBeLessThanOrEqual(rootBox!.y + rootBox!.height + 1);
  }
}

/** Прямоугольники пересекаются больше чем на `tolerance` px (субпиксели — нет). */
function boxesOverlap(a: Box, b: Box, tolerance = 1): boolean {
  return (
    a.x < b.x + b.width - tolerance &&
    b.x < a.x + a.width - tolerance &&
    a.y < b.y + b.height - tolerance &&
    b.y < a.y + a.height - tolerance
  );
}

/**
 * Подписи зон и меток на paper-фоне читаемы: у каждой тёмная обводка
 * `tokenLabelHalo` поверх заливки (`paint-order="stroke"`), рамка не выходит
 * за карту, а сама подпись не наезжает на токен (UI-14: «Gallery wall» на
 * токене GW и его кольце HP) и на подпись токена. Без обводки золото на
 * бумаге даёт 1.65–1.95:1; контраст самой пары «заливка/обводка» считает
 * unit-тест `scene-label-contrast`.
 */
export async function expectPaperLabelsReadable(
  page: Page,
  root: Locator,
  options: { skew?: boolean } = {},
): Promise<void> {
  const rootBox = await root.boundingBox();
  expect(rootBox, 'bbox карты').not.toBeNull();
  const labels = root.locator('text[data-label-kind]');
  const count = await labels.count();
  expect(count, 'подписи зон/меток на paper').toBeGreaterThan(0);
  const placed: Array<{ text: string; box: Box }> = [];
  for (let index = 0; index < count; index += 1) {
    const label = labels.nth(index);
    const text = (await label.getAttribute('aria-label')) ?? `#${index}`;
    await expect(label, `подпись «${text}»: тёмная обводка`).toHaveAttribute(
      'stroke',
      TEXTURE_EXPECTED.labelHalo,
    );
    await expect(label, `подпись «${text}»: толщина обводки`).toHaveAttribute(
      'stroke-width',
      TEXTURE_EXPECTED.labelHaloWidth,
    );
    await expect(
      label,
      `подпись «${text}»: обводка под заливкой`,
    ).toHaveAttribute('paint-order', 'stroke');
    const box = await label.boundingBox();
    expect(box, `bbox подписи «${text}»`).not.toBeNull();
    expect(
      box!.x,
      `подпись «${text}» не обрезана слева`,
    ).toBeGreaterThanOrEqual(rootBox!.x - 1);
    expect(
      box!.y,
      `подпись «${text}» не обрезана сверху`,
    ).toBeGreaterThanOrEqual(rootBox!.y - 1);
    expect(
      box!.x + box!.width,
      `подпись «${text}» не обрезана справа`,
    ).toBeLessThanOrEqual(rootBox!.x + rootBox!.width + 1);
    expect(
      box!.y + box!.height,
      `подпись «${text}» не обрезана снизу`,
    ).toBeLessThanOrEqual(rootBox!.y + rootBox!.height + 1);
    placed.push({ text, box: box! });
  }

  // UI-14: подписи зон/меток не наезжают на токены (база/карточка/кольца) и
  // их подписи. Габарит токена — bbox его группы (`[data-token-id]`: круги,
  // кольца, карточка, инициалы; подпись токена лежит отдельным слоем).
  const tokenGroups = root.locator('[data-token-id]');
  const tokenCount = await tokenGroups.count();
  expect(tokenCount, 'токены на paper-карте').toBeGreaterThan(0);
  const tokenBoxes: Array<{ text: string; box: Box }> = [];
  for (let index = 0; index < tokenCount; index += 1) {
    const group = tokenGroups.nth(index);
    const box = await group.boundingBox();
    expect(box, `bbox токена #${index}`).not.toBeNull();
    tokenBoxes.push({
      text: (await group.getAttribute('data-token-label')) ?? `#${index}`,
      box: box!,
    });
  }
  const tokenLabels = root.locator(
    '[data-testid="token-label"], [data-testid="diorama-token-label"]',
  );
  const tokenLabelCount = await tokenLabels.count();
  for (let index = 0; index < tokenLabelCount; index += 1) {
    const el = tokenLabels.nth(index);
    const box = await el.boundingBox();
    expect(box, `bbox подписи токена #${index}`).not.toBeNull();
    tokenBoxes.push({
      text: (await el.getAttribute('aria-label')) ?? `#${index}`,
      box: box!,
    });
  }
  // В skew-виде подписи раскладываются до наклона, а boundingBox() меряет уже
  // наклонённые AABB: непересекающиеся в раскладке прямоугольники после
  // сдвига дают пересечение AABB на десятки пикселей. Раскладку (UI-14)
  // проверяют flat- и diorama-кадры; в skew остаются читаемость (halo) и
  // рамка карты, а наклон — отдельные skew-проверки в спеке.
  if (!options.skew) {
    for (const label of placed) {
      for (const token of tokenBoxes) {
        expect(
          boxesOverlap(label.box, token.box),
          `UI-14: подпись «${label.text}» не наезжает на «${token.text}» (${JSON.stringify(label.box)} × ${JSON.stringify(token.box)})`,
        ).toBe(false);
      }
    }
  }
}

/**
 * ТВ/игрок: карта нужного вида и фактуры, видимые токены с HP-кольцами и
 * подписями, скрытый токен и портал не утекли, карточки/инициатива на месте.
 */
export async function expectDisplayTextureScene(
  page: Page,
  view: 'flat' | 'skew' | 'diorama',
  texture: SceneTexture,
): Promise<Locator> {
  const screen = page.getByTestId('display-screen');
  await expect(screen).toHaveAttribute('data-map-view', view);
  await expect(screen).toContainText(TEXTURE_EXPECTED.sceneName);
  const root = await expectTexturePatterns(page, texture);
  const visibleLabels = TEXTURE_EXPECTED.visibleTokenLabels;
  const hiddenLabel = TEXTURE_EXPECTED.hiddenTokenLabel;

  if (view === 'diorama') {
    const diorama = page.getByTestId('diorama-svg');
    await expect(diorama).toBeVisible();
    await expect(diorama).toHaveAttribute('data-view', 'diorama');
    await expect(diorama.locator('[data-testid="diorama-token"]')).toHaveCount(
      visibleLabels.length,
    );
    for (const id of TEXTURE_EXPECTED.visibleTokenIds) {
      await expect(
        diorama.locator(`[data-testid="diorama-token"][data-token-id="${id}"]`),
        `видимый токен ${id}`,
      ).toHaveCount(1);
    }
    await expect(
      diorama.locator(`[data-token-id="${TEXTURE_EXPECTED.hiddenTokenId}"]`),
      'скрытый токен не попал в диораму',
    ).toHaveCount(0);
    await expect(
      page.getByTestId('diorama-token-hp-ring'),
      'HP-кольца диорамы',
    ).toHaveCount(TEXTURE_EXPECTED.hpRingTokenIds.length);
    await expect(
      page.getByTestId('diorama-token-hp-arc'),
      'дуги HP диорамы',
    ).toHaveCount(TEXTURE_EXPECTED.hpRingTokenIds.length);
    await expect(
      page.getByTestId('diorama-token-label'),
      'подписи токенов диорамы',
    ).toHaveCount(visibleLabels.length);
    await expect(page.getByTestId('diorama-token-turn-ring')).toHaveCount(1);
    await expect(
      diorama.locator(
        `[data-testid="diorama-token"][data-token-id="${TEXTURE_EXPECTED.turnTokenId}"] [data-testid="diorama-token-turn-ring"]`,
      ),
      'кольцо хода у активного токена',
    ).toHaveCount(1);
    const markup = await diorama.innerHTML();
    expect(markup, 'скрытый токен не попал в разметку').not.toContain(
      hiddenLabel,
    );
    const text = (await diorama.textContent()) ?? '';
    for (const zone of TEXTURE_EXPECTED.zoneTexts) {
      expect(text, `подпись на карте «${zone}»`).toContain(zone);
    }
  } else {
    const map = page.getByTestId('display-scene');
    await expect(map).toBeVisible();
    await expect(map).toHaveAttribute('data-view', view);
    await expect(map.locator('[data-token-id]')).toHaveCount(
      visibleLabels.length,
    );
    for (const id of TEXTURE_EXPECTED.visibleTokenIds) {
      await expect(
        map.locator(`[data-token-id="${id}"]`),
        `видимый токен ${id}`,
      ).toHaveCount(1);
    }
    await expect(
      map.locator(`[data-token-id="${TEXTURE_EXPECTED.hiddenTokenId}"]`),
      'скрытый токен не попал в карту',
    ).toHaveCount(0);
    await expect(
      map.locator('[data-testid="token-hidden-marker"]'),
      'на экране игроков нет маркера скрытого токена',
    ).toHaveCount(0);
    await expect(
      map.locator('[data-testid="token-hp-ring"]'),
      'HP-кольца плоской карты',
    ).toHaveCount(TEXTURE_EXPECTED.hpRingTokenIds.length);
    await expect(
      map.locator('[data-testid="token-hp-arc"]'),
      'дуги HP плоской карты',
    ).toHaveCount(TEXTURE_EXPECTED.hpRingTokenIds.length);
    await expect(
      map.locator('[data-testid="token-label"]'),
      'подписи токенов плоской карты',
    ).toHaveCount(visibleLabels.length);
    for (const label of visibleLabels) {
      await expect(
        map.locator('[data-testid="token-label"]').filter({ hasText: label }),
        `подпись «${label}»`,
      ).toHaveCount(1);
    }
    await expect(map.locator('[data-testid="token-turn-ring"]')).toHaveCount(1);
    await expect(
      map.locator(
        `[data-token-id="${TEXTURE_EXPECTED.turnTokenId}"] [data-testid="token-turn-ring"]`,
      ),
      'кольцо хода у активного токена',
    ).toHaveCount(1);
    const markup = await map.innerHTML();
    expect(markup, 'скрытый токен не попал в разметку').not.toContain(
      hiddenLabel,
    );
    const text = (await map.textContent()) ?? '';
    for (const zone of TEXTURE_EXPECTED.zoneTexts) {
      expect(text, `подпись на карте «${zone}»`).toContain(zone);
    }
  }

  // Общие проверки экрана: скрытый враг и портал не утекают ни в DOM, ни в
  // карточки/инициативу; видимые HP и ход на месте.
  await expect(screen).not.toContainText(hiddenLabel);
  await expect(
    page.getByTestId('scene-portal-marker'),
    'портал не утёк на экран игроков',
  ).toHaveCount(0);
  await expect(screen).not.toContainText(TEXTURE_PORTAL_LABEL);

  const cards = page.getByTestId('display-stage-card');
  await expect(cards, 'карточки «На сцене»').toHaveCount(
    TEXTURE_EXPECTED.stageCardLabels.length,
  );
  for (const label of TEXTURE_EXPECTED.stageCardLabels) {
    await expect(
      cards.filter({ hasText: label }),
      `карточка «${label}»`,
    ).toHaveCount(1);
  }
  await expect(
    cards.filter({ hasText: 'Gallery Warden' }),
    'HP NPC в карточке',
  ).toContainText('12/18');

  const initiative = page.getByTestId('display-initiative');
  await expect(initiative).toContainText(`Round ${TEXTURE_EXPECTED.round}`);
  await expect(initiative.locator('li')).toHaveCount(
    TEXTURE_EXPECTED.visibleInitiativeTokenIds.length,
  );
  for (const label of visibleLabels) {
    await expect(initiative, `инициатива: «${label}»`).toContainText(label);
  }
  await expect(initiative).not.toContainText(hiddenLabel);
  await expect(screen).toContainText(
    `Turn: ${TEXTURE_EXPECTED.turnTokenLabel}`,
  );
  await expectPaperLabelsReadable(page, root, { skew: view === 'skew' });
  return root;
}

/**
 * Заливки фигур канваса: закрытые роли и стены получают паттерн, открытые
 * стены/дверь/трещина — нет; matrix-фигуры идут мировой веткой (`path`), а
 * подписи и токены не текстурируются. Для `off` проверяется отсутствие
 * `url(#…-tex-…)`.
 */
async function expectCanvasShapeFills(
  page: Page,
  texture: SceneTexture,
): Promise<void> {
  const canvas = await activeCanvas(page);
  const shape = (id: string) => canvas.locator(`[data-primitive-id="${id}"]`);

  if (texture === 'off') {
    await expect(canvas.locator('[fill*="-tex-"]')).toHaveCount(0);
    await expect(
      canvas.locator('[data-layer="tokens"] [fill^="url(#"]'),
    ).toHaveCount(0);
    return;
  }

  const fillOf = async (id: string): Promise<string> => {
    const target = shape(id).locator('[fill^="url(#"]').first();
    await expect(target, `фигура ${id} залита паттерном`).toHaveCount(1);
    return (await target.getAttribute('fill')) ?? '';
  };
  const expectSurface = async (id: string, surface: string) => {
    const fill = await fillOf(id);
    expect(fill, `${id}: поверхность ${surface}`).toMatch(
      new RegExp(`-tex-${surface}\\)$`, 'u'),
    );
  };

  // Роли и замкнутые стены: floor/water/hazard/decor/wall.
  await expectSurface(TEXTURE_IDS.floorCourt, 'floor');
  await expectSurface(TEXTURE_IDS.waterBasin, 'water');
  await expectSurface(TEXTURE_IDS.decorBoulder, 'decor');
  await expectSurface(TEXTURE_IDS.hazardCrescent, 'hazard');
  await expectSurface(TEXTURE_IDS.hazardMosaic, 'hazard');
  await expectSurface(TEXTURE_IDS.wallKeep, 'wall');
  await expectSurface(TEXTURE_IDS.pathFloor, 'floor');
  await expect(
    shape(TEXTURE_IDS.hazardMosaic).locator('[fill-rule="evenodd"]'),
  ).toHaveCount(1);
  expect(
    (await shape(TEXTURE_IDS.pathFloor)
      .locator('path')
      .getAttribute('fill-rule')) ?? '',
    'path-пол с дыркой: evenodd',
  ).toBe('evenodd');

  // matrix-фигуры — мировой `path` без transform, паттерн в мире.
  for (const [id, surface] of [
    [TEXTURE_IDS.matrixFloor, 'floor'],
    [TEXTURE_IDS.matrixWater, 'water'],
    [TEXTURE_IDS.matrixWall, 'wall'],
    [TEXTURE_IDS.groupRect, 'floor'],
  ] as const) {
    await expect(
      shape(id).locator('path'),
      `matrix-фигура ${id}: мировой path`,
    ).toHaveCount(1);
    await expect(shape(id).locator('rect')).toHaveCount(0);
    const fill = (await shape(id).locator('path').getAttribute('fill')) ?? '';
    expect(fill, `${id}: паттерн ${surface}`).toMatch(
      new RegExp(`-tex-${surface}\\)$`, 'u'),
    );
    await expect(shape(id).locator('path')).not.toHaveAttribute(
      'transform',
      /.+/u,
    );
  }
  // Открытая дуга группы — обводка без заливки; подпись группы не текстурится.
  await expect(
    shape(TEXTURE_IDS.groupArc).locator('[fill^="url(#"]'),
    'открытая дуга: без паттерна',
  ).toHaveCount(0);
  await expect(
    shape(TEXTURE_IDS.groupLabel).locator('text'),
    'подпись группы',
  ).toHaveCount(1);
  await expect(
    shape(TEXTURE_IDS.groupLabel).locator('[fill^="url(#"]'),
    'подпись группы не текстурируется',
  ).toHaveCount(0);

  // Открытые стены, дверь и hazard-полилиния не текстурируются.
  for (const id of [
    TEXTURE_IDS.wallGateWest,
    TEXTURE_IDS.wallGateEast,
    TEXTURE_IDS.doorGate,
    TEXTURE_IDS.hazardFissure,
  ]) {
    await expect(
      shape(id).locator('[fill^="url(#"]'),
      `${id}: без паттерна`,
    ).toHaveCount(0);
  }
  await expect(
    shape(TEXTURE_IDS.doorGate).locator('polyline[fill="none"]'),
    'дверь: прежний контур',
  ).toHaveCount(1);

  // Подписи и токены не получают фактуру.
  for (const layer of ['tokens', 'labels']) {
    const block = canvas.locator(`[data-layer="${layer}"]`);
    await expect(block, `слой ${layer}`).toHaveCount(1);
    const markup = await block.innerHTML();
    expect(markup, `слой ${layer} без паттернов`).not.toContain('-tex-');
    expect(markup, `слой ${layer} без url(`).not.toContain('url(');
  }
}

/**
 * Канвас редактора/просмотрщика: 20 примитивов, 3 токена (скрытый виден
 * мастеру), HP-кольца всех, подписи и портал (в редакторе), паттерны фактуры.
 */
export async function expectEditorTextureCanvas(
  page: Page,
  texture: SceneTexture,
  options: { readOnly?: boolean } = {},
): Promise<Locator> {
  const canvas = await activeCanvas(page);
  await expect(canvas).toHaveCount(1);
  const root = await expectTexturePatterns(page, texture);
  await expect(root).toHaveAttribute('data-view', 'flat');
  await expect(canvas.locator('[data-primitive-id]')).toHaveCount(20);
  await expect(
    canvas.locator('[data-primitive-kind="label"]'),
    'подписи зон/фигур',
  ).toHaveCount(3);
  await expect(
    canvas.locator('[data-token-id]'),
    'все токены, включая скрытого',
  ).toHaveCount(3);
  for (const id of [
    TEXTURE_TOKEN_IDS.pc,
    TEXTURE_TOKEN_IDS.npc,
    TEXTURE_TOKEN_IDS.hidden,
  ]) {
    await expect(
      canvas.locator(`[data-token-id="${id}"]`),
      `токен ${id}`,
    ).toHaveCount(1);
  }
  await expect(
    canvas.locator('[data-testid="token-hidden-marker"]'),
    'маркер скрытого токена',
  ).toHaveCount(1);
  await expect(
    canvas.locator('[data-testid="token-hp-ring"]'),
    'HP-кольца всех showHp-токенов',
  ).toHaveCount(TEXTURE_EXPECTED.editorHpRingTokenIds.length);
  await expect(
    canvas.locator('[data-testid="token-hp-arc"]'),
    'дуги HP',
  ).toHaveCount(TEXTURE_EXPECTED.editorHpRingTokenIds.length);
  await expect(canvas.locator('[data-testid="token-label"]')).toHaveCount(3);
  // Кольцо активного хода — атрибут экрана игроков/ТВ; канвас редактора и
  // просмотрщика его не рисует.
  for (const label of [
    ...TEXTURE_EXPECTED.visibleTokenLabels,
    'Hidden mimic',
  ]) {
    await expect(
      canvas.locator('[data-testid="token-label"]').filter({ hasText: label }),
      `подпись «${label}»`,
    ).toHaveCount(1);
  }
  const text = (await canvas.textContent()) ?? '';
  for (const zone of [...TEXTURE_EXPECTED.zoneTexts, 'Hidden mimic']) {
    expect(text, `подпись/метка «${zone}»`).toContain(zone);
  }

  if (options.readOnly) {
    // В просмотрщике поверх композитной карты порталы локации остаются под
    // слоем: у самой сцены маркеров нет, поэтому проверяем слой scene-viewer.
    const viewerScope = page.getByTestId('scene-viewer');
    const portalScope = (await viewerScope.count()) > 0 ? viewerScope : page;
    await expect(
      portalScope.getByTestId('scene-portal-marker'),
      'read-only просмотр не рисует порталы',
    ).toHaveCount(0);
    await expect(page.getByTestId('scene-resize-handle')).toHaveCount(0);
    await expect(page.getByTestId('scene-rotate-handle')).toHaveCount(0);
    await expect(page.getByTestId('scene-transform-overlay')).toHaveCount(0);
    await expect(page.getByTestId('scene-editor-overlay')).toHaveCount(0);
  } else {
    const portal = page.getByTestId('scene-portal-marker');
    await expect(portal, 'маркер портала в редакторе').toHaveCount(1);
    await expect(portal).toContainText(TEXTURE_PORTAL_LABEL);
    await expect(portal).toHaveAttribute(
      'data-portal-id',
      TEXTURE_EXPECTED.portalId,
    );
  }
  await expectCanvasShapeFills(page, texture);
  await expectPaperLabelsReadable(page, root);
  return root;
}

/**
 * Снимок геометрии редактора для проверки, что смена фактуры не трогает
 * токены, подписи и портал: bbox токенов/подписей/маркера портала и счётчики.
 */
export interface TextureEditorState {
  tokens: Record<string, Box>;
  tokenLabels: Array<{ text: string; box: Box }>;
  portal: { box: Box; target: string | null; label: string } | null;
  primitiveCount: number;
  hpRings: number;
  hpArcs: number;
  hiddenMarkers: number;
}

export async function captureTextureEditorState(
  page: Page,
): Promise<TextureEditorState> {
  const canvas = await activeCanvas(page);
  await expect(canvas).toBeVisible();
  const tokens: Record<string, Box> = {};
  for (const id of [
    TEXTURE_TOKEN_IDS.pc,
    TEXTURE_TOKEN_IDS.npc,
    TEXTURE_TOKEN_IDS.hidden,
  ]) {
    const locator = canvas.locator(`[data-token-id="${id}"]`);
    await expect(locator, `токен ${id}`).toHaveCount(1);
    const box = await locator.boundingBox();
    expect(box, `bbox токена ${id}`).not.toBeNull();
    tokens[id] = box!;
  }
  const tokenLabels = await canvas
    .locator('[data-testid="token-label"]')
    .evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          text: (node.textContent ?? '').trim(),
          box: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
        };
      }),
    );
  const portalLocator = page.getByTestId('scene-portal-marker');
  await expect(portalLocator).toHaveCount(1);
  const portalBox = await portalLocator.boundingBox();
  expect(portalBox, 'bbox маркера портала').not.toBeNull();
  const portal = {
    box: portalBox!,
    target: await portalLocator.getAttribute('data-target-scene-id'),
    label: (await portalLocator.textContent())?.trim() ?? '',
  };
  return {
    tokens,
    tokenLabels,
    portal,
    primitiveCount: await canvas.locator('[data-primitive-id]').count(),
    hpRings: await canvas.locator('[data-testid="token-hp-ring"]').count(),
    hpArcs: await canvas.locator('[data-testid="token-hp-arc"]').count(),
    hiddenMarkers: await canvas
      .locator('[data-testid="token-hidden-marker"]')
      .count(),
  };
}

function expectBoxClose(actual: Box, expected: Box, label: string): void {
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(
      Math.abs(actual[key] - expected[key]),
      `${label}.${key}`,
    ).toBeLessThanOrEqual(1);
  }
}

/** Смена фактуры не сдвинула токены/подписи/портал и не изменила счётчики. */
export function expectTextureEditorStateStable(
  before: TextureEditorState,
  after: TextureEditorState,
): void {
  expect(after.primitiveCount, 'число примитивов').toBe(before.primitiveCount);
  expect(after.hpRings, 'HP-кольца').toBe(before.hpRings);
  expect(after.hpArcs, 'дуги HP').toBe(before.hpArcs);
  expect(after.hiddenMarkers, 'маркер скрытого').toBe(before.hiddenMarkers);
  expect(Object.keys(after.tokens).sort(), 'токены').toEqual(
    Object.keys(before.tokens).sort(),
  );
  for (const id of Object.keys(before.tokens)) {
    expectBoxClose(after.tokens[id], before.tokens[id], `токен ${id}`);
  }
  expect(
    after.tokenLabels.map((item) => item.text),
    'подписи токенов',
  ).toEqual(before.tokenLabels.map((item) => item.text));
  for (let index = 0; index < before.tokenLabels.length; index += 1) {
    expectBoxClose(
      after.tokenLabels[index].box,
      before.tokenLabels[index].box,
      `подпись «${before.tokenLabels[index].text}»`,
    );
  }
  expect(after.portal, 'портал на месте').not.toBeNull();
  expect(before.portal).not.toBeNull();
  expect(after.portal!.target, 'цель портала').toBe(before.portal!.target);
  expect(after.portal!.label, 'подпись портала').toBe(before.portal!.label);
  expectBoxClose(after.portal!.box, before.portal!.box, 'маркер портала');
}

/**
 * Планшет: панель свойств 340 px прижата к правому краю, Select фактуры и
 * подсказка целиком внутри, фон заблокирован, тач-цель Select не меньше 32 px.
 */
export async function expectTexturePanelFits(page: Page): Promise<void> {
  const panel = page.getByTestId('scene-properties-panel');
  const box = await panel.boundingBox();
  expect(box, 'панель свойств видна').not.toBeNull();
  expect(box!.width, 'ширина панели 340 px').toBeCloseTo(340, 0);
  expect(
    Math.abs(box!.x + box!.width - page.viewportSize()!.width),
    'панель прижата к правому краю',
  ).toBeLessThanOrEqual(1);

  const select = page.getByTestId('scene-texture-select');
  await expect(select).toBeVisible();
  const selectBox = await select.boundingBox();
  expect(selectBox, 'bbox Select фактуры').not.toBeNull();
  expect(selectBox!.x, 'Select не вылезает влево').toBeGreaterThanOrEqual(
    box!.x,
  );
  expect(
    selectBox!.x + selectBox!.width,
    'Select не вылезает вправо',
  ).toBeLessThanOrEqual(box!.x + box!.width + 1);
  expect(selectBox!.height, 'высота Select').toBeGreaterThanOrEqual(32);

  const background = panel.getByRole('combobox', { name: 'Background' });
  await expect(background, 'фон в локации заблокирован').toBeDisabled();
  await expect(panel.getByRole('combobox', { name: 'Unit' })).toBeDisabled();
  await expect(
    panel.getByTestId('scene-location-grid-hint'),
    'подсказка о локации',
  ).toContainText('Texture gallery');

  const hint = page.getByTestId('scene-texture-hint');
  await expect(hint).toBeVisible();
  const hintBox = await hint.boundingBox();
  expect(hintBox, 'bbox подсказки').not.toBeNull();
  expect(hintBox!.x, 'подсказка не вылезает влево').toBeGreaterThanOrEqual(
    box!.x,
  );
  expect(
    hintBox!.x + hintBox!.width,
    'подсказка не вылезает вправо',
  ).toBeLessThanOrEqual(box!.x + box!.width + 1);
}
