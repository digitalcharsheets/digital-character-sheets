import { expect, type BrowserContext, type Page } from '@playwright/test';

import { CANVAS_PADDING } from '@/components/scene/scene-canvas-math';
import {
  SCENE_CELL_PX,
  type SceneBackground,
  type SceneGrid,
} from '@/lib/scene';

import {
  firstSystemId,
  holdsTableLiveStream,
  openApp,
  prepare,
  registerAccount,
  signInViaUI,
} from './helpers';

/** Редактируемый обзор локации в мастерской по имени (партия — из URL). */
export async function openWorkspaceLocationOverview(
  page: Page,
  partyId: string,
  name: string,
): Promise<void> {
  const response = await page.request.get(`/api/parties/${partyId}/scenes`);
  expect(response.ok(), `список локаций для «${name}»`).toBe(true);
  const body = (await response.json()) as {
    locations?: Array<{ id: string; name: string }>;
  };
  const location = body.locations?.find((item) => item.name === name);
  expect(location, `локация «${name}» в списке`).toBeTruthy();
  await openApp(
    page,
    `/tables/${partyId}/gm?mode=edit&location=${location!.id}`,
  );
  await expect(page.getByTestId('location-overview')).toBeVisible();
}

/** Вкладка Scenes мастера в новом лаунчере (read-only обзор стола). */
export async function openScenesLauncherTab(
  page: Page,
  context: BrowserContext,
  partyId: string,
): Promise<void> {
  await prepare(context, { account: 'display', language: 'en' });
  await openApp(page, `/tables/${partyId}?tab=scenes`);
  await expect(page.getByTestId('gm-scenes-launcher')).toBeVisible();
  await expect(page.getByTestId('scenes-library').first()).toBeVisible();
}

/** Лаунчер на временном scratch-столе мастера. */
export async function openScratchLauncherTab(
  page: Page,
  partyId: string,
): Promise<void> {
  await openApp(page, `/tables/${partyId}?tab=scenes`);
  await expect(page.getByTestId('gm-scenes-launcher')).toBeVisible();
  await expect(page.getByTestId('scenes-library').first()).toBeVisible();
}

/** Открыть полноэкранный редактор: исторический вход через галерею. Теперь
 * сцена открывается в /gm?mode=edit; выбор — первый id из списка API. */
/** Открыть сцену в мастерской по известному id (без подготовки аккаунта). */
export async function openSceneEditorById(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<void> {
  await openApp(page, `/tables/${partyId}/gm?mode=edit&scene=${sceneId}`);
  await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
}

/** Открыть первую сцену стола в мастерской (после своей подготовки). */
export async function openFirstSceneEditor(
  page: Page,
  partyId: string,
): Promise<void> {
  const response = await page.request.get(`/api/parties/${partyId}/scenes`);
  expect(response.ok(), 'список сцен для редактора').toBe(true);
  const body = (await response.json()) as {
    scenes?: Array<{ id: string }>;
  };
  const sceneId = body.scenes?.[0]?.id;
  expect(sceneId, 'в столе есть сцена для редактора').toBeTruthy();
  await openSceneEditorById(page, partyId, sceneId!);
}

export async function openSceneEditorTab(
  page: Page,
  context: BrowserContext,
  partyId: string,
): Promise<void> {
  await prepare(context, { account: 'display', language: 'en' });
  await openFirstSceneEditor(page, partyId);
}

/**
 * Открыть полноэкранный редактор сцены по её названию в галерее временного
 * стола: путь после F5 и для сцен, созданных в сиде. Ждёт загрузку сцены до
 * канваса; конкретные примитивы сценарий проверяет сам.
 */
export async function openSceneEditorFromGallery(
  page: Page,
  name: string,
): Promise<void> {
  const pathname = new URL(page.url()).pathname;
  const partyId = pathname.split('/').filter(Boolean)[1] ?? '';
  expect(partyId, 'текущий стол известен').toBeTruthy();
  const response = await page.request.get(`/api/parties/${partyId}/scenes`);
  expect(response.ok(), `список сцен для «${name}»`).toBe(true);
  const body = (await response.json()) as {
    scenes?: Array<{ id: string; name: string }>;
  };
  const scene = body.scenes?.find((item) => item.name === name);
  expect(scene, `сцена «${name}» в списке`).toBeTruthy();
  await openSceneEditorById(page, partyId, scene!.id);
}

/**
 * Явное сохранение открытого редактора кнопкой «Save»: ждёт подтверждения
 * сервера по бейджу `scene-save-state` («Saved»), а не по таймауту.
 */
export async function saveSceneEditor(page: Page): Promise<void> {
  await page
    .getByTestId('scene-editor-overlay')
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(page.getByTestId('scene-save-state')).toHaveText('Saved', {
    timeout: 10_000,
  });
}

/**
 * F5 на текущем адресе: перезагрузка с теми же ожиданиями, что у `openApp`
 * (сеть, загрузочный спиннер, шрифты, верх страницы). Адрес не меняем — в
 * сценариях он и есть проверяемое состояние (обзор/локация переживают F5).
 */
export async function reloadApp(page: Page): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' });
  if (!holdsTableLiveStream(page.url())) {
    await page.waitForLoadState('networkidle');
  }
  await page
    .locator('.animate-spin')
    .first()
    .waitFor({ state: 'detached', timeout: 10_000 })
    .catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(100);
}

/**
 * Открыть вкладку «Сцены» стола глазами игрока: та же партия `visual-display`,
 * но read-only и только с открытыми мастером сценами.
 */
export async function openPlayerScenesTab(
  page: Page,
  context: BrowserContext,
  partyId: string,
): Promise<void> {
  await prepare(context, { account: 'displayPlayer', language: 'en' });
  await openApp(page, `/tables/${partyId}?tab=scenes`);
  await expect(page.getByTestId('player-scenes')).toBeVisible();
}

/**
 * Геометрия канваса и счётчики фигур для сценариев рисования: точки задаются
 * долями канваса, поэтому тест не зависит от вьюпорта проекта. Общая
 * обвязка desktop- и touch-сценариев «Готово»/полигона.
 */
export async function sceneCanvasTools(page: Page) {
  const canvas = page.getByTestId('scene-canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('канвас сцены не найден');
  const point = (fx: number, fy: number) => ({
    x: box.x + box.width * fx,
    y: box.y + box.height * fy,
  });
  const count = (kind: string) =>
    page.locator(`[data-primitive-kind="${kind}"]`).count();
  return {
    canvas,
    box,
    point,
    done: page.getByTestId('scene-polygon-done'),
    polygonCount: () => count('polygon'),
    lineCount: () => count('polyline'),
  };
}

/**
 * Планшет: открытая панель свойств живёт в потоке второй колонкой и не
 * накрывает тулбар. Проверяем, что тулбар и канвас целиком левее панели, а
 * Knife, Label, Token и зум видны, лежат во вьюпорте и в их центре
 * действительно они (hit-test `elementFromPoint`), а не панель или скрим.
 */
export async function expectPanelOpenToolbarUsable(page: Page): Promise<void> {
  const panel = page.getByTestId('scene-properties-panel');
  await expect(panel).toBeVisible();
  const panelBox = await panel.boundingBox();
  expect(panelBox, 'bbox панели свойств').not.toBeNull();

  for (const testId of ['scene-toolbar', 'scene-toolbar-context']) {
    const row = page.getByTestId(testId);
    await expect(row, `${testId}: видим`).toBeVisible();
    const box = await row.boundingBox();
    expect(box, `bbox ${testId}`).not.toBeNull();
    expect(
      box!.x + box!.width,
      `${testId}: не заходит под панель`,
    ).toBeLessThanOrEqual(panelBox!.x + 1);
  }
  const canvasBox = await page.getByTestId('scene-canvas').boundingBox();
  expect(canvasBox, 'bbox канваса').not.toBeNull();
  expect(
    canvasBox!.x + canvasBox!.width,
    'канвас не заходит под панель',
  ).toBeLessThanOrEqual(panelBox!.x + 1);

  const viewport = page.viewportSize();
  expect(viewport, 'вьюпорт проекта').not.toBeNull();
  const controls = [
    'scene-tool-knife',
    'scene-tool-label',
    'scene-tool-token',
    'scene-zoom-out',
    'scene-zoom-value',
    'scene-zoom-in',
    'scene-zoom-fit',
  ];
  for (const testId of controls) {
    const control = page.getByTestId(testId);
    await expect(control, `${testId}: видим при открытой панели`).toBeVisible();
    const box = await control.boundingBox();
    expect(box, `${testId}: bbox`).not.toBeNull();
    expect(box!.x, `${testId}: не левее экрана`).toBeGreaterThanOrEqual(0);
    expect(box!.y, `${testId}: не выше экрана`).toBeGreaterThanOrEqual(0);
    expect(
      box!.x + box!.width,
      `${testId}: целиком во вьюпорте по x`,
    ).toBeLessThanOrEqual(viewport!.width + 1);
    expect(
      box!.y + box!.height,
      `${testId}: целиком во вьюпорте по y`,
    ).toBeLessThanOrEqual(viewport!.height + 1);
    expect(
      box!.x + box!.width,
      `${testId}: не под панелью`,
    ).toBeLessThanOrEqual(panelBox!.x + 1);
    const hit = await control.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const target = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      return (
        target !== null &&
        (target === element ||
          element.contains(target) ||
          target.contains(element))
      );
    });
    expect(hit, `${testId}: в центре кнопки не она (перекрыта)`).toBe(true);
  }
}

/**
 * Точка сетки сцены (клетки) → координаты окна. Повторяет `clientFromCellPoint`
 * и вписывание `canvasMetrics`: канвас вписывает карту с полями
 * `CANVAS_PADDING` и учитывает камеру (`data-zoom`/`data-pan`). Доля DOM-bbox
 * здесь не годится: из-за `preserveAspectRatio: meet` и полей клетка не равна
 * `ширина / cols`, а жесты ножа должны попадать в заданные мировые точки.
 */
export async function sceneWorldToClient(
  page: Page,
  grid: Pick<SceneGrid, 'cols' | 'rows'>,
  point: { x: number; y: number },
): Promise<{ x: number; y: number }> {
  const canvas = page.getByTestId('scene-canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('канвас сцены не найден');
  const pan = (await canvas.getAttribute('data-pan')) ?? '0,0';
  const zoom = Number((await canvas.getAttribute('data-zoom')) ?? '1');
  const [panX, panY] = pan.split(',').map(Number);
  const width = grid.cols * SCENE_CELL_PX;
  const height = grid.rows * SCENE_CELL_PX;
  const innerWidth = box.width - CANVAS_PADDING * 2;
  const innerHeight = box.height - CANVAS_PADDING * 2;
  const fit = Math.min(innerWidth / width, innerHeight / height);
  const offsetX = CANVAS_PADDING + (innerWidth - width * fit) / 2;
  const offsetY = CANVAS_PADDING + (innerHeight - height * fit) / 2;
  const cx = box.width / 2;
  const cy = box.height / 2;
  const localX = offsetX + point.x * SCENE_CELL_PX * fit;
  const localY = offsetY + point.y * SCENE_CELL_PX * fit;
  return {
    x: box.x + cx + (localX - cx) * zoom + panX,
    y: box.y + cy + (localY - cy) * zoom + panY,
  };
}

/**
 * Протяжка ножом между двумя мировыми точками. Указатель ведём с шагами,
 * чтобы `pointermove` обновлял линию разреза, а `pointerup` применил разрез
 * в конечной точке; отпускание вне канваса не нужно — обе точки внутри сетки.
 */
export async function dragSceneKnifeLine(
  page: Page,
  grid: Pick<SceneGrid, 'cols' | 'rows'>,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  const start = await sceneWorldToClient(page, grid, from);
  const end = await sceneWorldToClient(page, grid, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
}

/** Область уведомлений Radix Toast (все всплывающие тосты приложения). */
export function toastRegion(page: Page) {
  return page.getByRole('region', { name: /^Notifications/ });
}

/** В очереди нет ни одного тоста (успешное сохранение ничего не всплывает). */
export async function expectNoToasts(page: Page): Promise<void> {
  await expect(toastRegion(page).locator('li')).toHaveCount(0);
}

/** Дождаться тоста с заданным текстом (заголовок/описание). */
export async function expectToast(page: Page, text: string): Promise<void> {
  await expect(
    toastRegion(page).getByText(text, { exact: false }),
  ).toBeVisible();
}

/** Ошибки рантайма сценария: pageerror, `console.error` и ответы API ≥ 400. */
export interface RuntimeErrors {
  pageErrors: string[];
  consoleErrors: string[];
  apiErrors: string[];
}

/**
 * Собрать ошибки рантайма за сценарий. Подписки живут до конца теста; списки
 * проверяются явно, чтобы падение называло источник, а не просто «упало».
 */
export function trackRuntimeErrors(page: Page): RuntimeErrors {
  const errors: RuntimeErrors = {
    pageErrors: [],
    consoleErrors: [],
    apiErrors: [],
  };
  page.on('pageerror', (error) => errors.pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.consoleErrors.push(message.text());
  });
  page.on('response', (response) => {
    if (!response.url().includes('/api/') || response.status() < 400) return;
    const method = response.request().method();
    const path = new URL(response.url()).pathname;
    errors.apiErrors.push(`${response.status()} ${method} ${path}`);
  });
  return errors;
}

/** Сцена для сида временного стола: глава/локация задаются индексами. */
export interface ScratchSceneSeed {
  name: string;
  /** Индекс главы для одиночной сцены; не задан — сцена без главы. */
  chapter?: number | null;
  grid?: Partial<SceneGrid>;
  background?: SceneBackground;
}

/** Локация для сида временного стола с расставленными сценами. */
export interface ScratchLocationSeed {
  chapter: number;
  name: string;
  grid?: { unit: 'ft' | 'm'; size: number };
  background?: SceneBackground;
  /**
   * Холст локации в клетках: пресеты 48×32 (дефолт сервера) и 72×48.
   * Не задан — поле не отправляется, и `POST /locations` ставит 48×32.
   */
  cols?: number;
  rows?: number;
  scenes?: Array<{
    name: string;
    grid?: Partial<SceneGrid>;
    background?: SceneBackground;
    x: number;
    y: number;
  }>;
}

export interface ScratchParty {
  partyId: string;
  chapterIds: string[];
  locationIds: string[];
  /** id сцен по имени: сцены в локациях и одиночные — в одном словаре. */
  sceneIds: Record<string, string>;
}

/**
 * Временный стол мастера для сценариев библиотеки и обзора: свой аккаунт и
 * стол, поэтому создание/переименование/перенос не задевают демо-стол
 * `visual-display`, который параллельно читают другие спеки.
 *
 * Наполнение идёт через публичный API с `If-Match: *`: проверяется тот же
 * путь, которым пользуется UI, а точные ревизии в сиде не нужны.
 */
export async function seedScratchParty(
  page: Page,
  context: BrowserContext,
  options: {
    name?: string;
    chapters?: string[];
    locations?: ScratchLocationSeed[];
    standalone?: ScratchSceneSeed[];
  } = {},
): Promise<ScratchParty> {
  const {
    name = 'Locations scratch',
    chapters = ['Chapter One'],
    locations = [],
    standalone = [],
  } = options;
  await prepare(context, { authenticated: false, language: 'en' });
  const account = await registerAccount(page, 'loc-ui', 'Locations UI');
  await signInViaUI(page, account);
  const systemId = await firstSystemId(page);
  const created = await page.request.post('/api/parties', {
    data: { name, systemId },
  });
  expect(created.status(), 'создание временного стола').toBe(201);
  const { party } = (await created.json()) as { party: { id: string } };
  const partyId = party.id;
  const ifMatch = { 'If-Match': '*' };

  const chapterIds: string[] = [];
  for (const chapterName of chapters) {
    const response = await page.request.post(
      `/api/parties/${partyId}/chapters`,
      { data: { name: chapterName }, headers: ifMatch },
    );
    expect(response.status(), `создание главы «${chapterName}»`).toBe(201);
    const body = (await response.json()) as { chapter: { id: string } };
    chapterIds.push(body.chapter.id);
  }

  const locationIds: string[] = [];
  const sceneIds: Record<string, string> = {};
  const createScene = async (
    sceneName: string,
    grid: SceneGrid,
    background: SceneBackground,
  ): Promise<string> => {
    const response = await page.request.post(`/api/parties/${partyId}/scenes`, {
      data: { name: sceneName, grid, background },
    });
    expect(response.status(), `создание сцены «${sceneName}»`).toBe(201);
    const body = (await response.json()) as { scene: { id: string } };
    sceneIds[sceneName] = body.scene.id;
    return body.scene.id;
  };
  const place = async (
    sceneId: string,
    target:
      | { kind: 'chapter'; chapterId: string }
      | { kind: 'location'; locationId: string; x: number; y: number },
  ) => {
    const response = await page.request.put(
      `/api/parties/${partyId}/scenes/${sceneId}/placement`,
      { data: target, headers: ifMatch },
    );
    expect(response.status(), 'расстановка сцены').toBe(200);
  };

  for (const location of locations) {
    const grid = location.grid ?? { unit: 'ft' as const, size: 5 };
    const background = location.background ?? 'stone-dark';
    const chapterId = chapterIds[location.chapter];
    expect(chapterId, `глава ${location.chapter} для локации`).toBeTruthy();
    const response = await page.request.post(
      `/api/parties/${partyId}/locations`,
      {
        data: {
          chapterId,
          name: location.name,
          grid,
          background,
          ...(location.cols === undefined ? {} : { cols: location.cols }),
          ...(location.rows === undefined ? {} : { rows: location.rows }),
        },
        headers: ifMatch,
      },
    );
    expect(response.status(), `создание локации «${location.name}»`).toBe(201);
    const body = (await response.json()) as { location: { id: string } };
    const locationId = body.location.id;
    locationIds.push(locationId);
    for (const scene of location.scenes ?? []) {
      const sceneId = await createScene(
        scene.name,
        {
          cols: scene.grid?.cols ?? 24,
          rows: scene.grid?.rows ?? 16,
          unit: scene.grid?.unit ?? grid.unit,
          size: scene.grid?.size ?? grid.size,
        },
        scene.background ?? background,
      );
      await place(sceneId, {
        kind: 'location',
        locationId,
        x: scene.x,
        y: scene.y,
      });
    }
  }

  for (const scene of standalone) {
    const sceneId = await createScene(
      scene.name,
      {
        cols: scene.grid?.cols ?? 24,
        rows: scene.grid?.rows ?? 16,
        unit: scene.grid?.unit ?? 'ft',
        size: scene.grid?.size ?? 5,
      },
      scene.background ?? 'stone-dark',
    );
    if (scene.chapter !== undefined && scene.chapter !== null) {
      const chapterId = chapterIds[scene.chapter];
      expect(chapterId, `глава ${scene.chapter} для сцены`).toBeTruthy();
      await place(sceneId, { kind: 'chapter', chapterId });
    }
  }

  return { partyId, chapterIds, locationIds, sceneIds };
}

/** Открыть вкладку «Сцены» временного стола мастера. */
export async function openScratchScenesTab(
  page: Page,
  partyId: string,
): Promise<void> {
  await openApp(page, `/tables/${partyId}?tab=scenes`);
  await expect(page.getByTestId('gm-scenes-launcher')).toBeVisible();
  await expect(page.getByTestId('scenes-library').first()).toBeVisible();
}

/** Открыть обзор локации из библиотеки по её названию. */ /** Открыть обзор локации из библиотеки по её названию. */
export async function openLocationOverview(
  page: Page,
  name: string,
): Promise<void> {
  const card = page
    .getByTestId('location-card')
    .filter({ hasText: name })
    .first();
  await expect(card).toBeVisible();
  await card.getByTestId('location-open-button').click();
  await expect(page.getByTestId('location-overview')).toBeVisible();
  // Обзор открывается с шапки и карты: на телефоне библиотека могла быть
  // прокручена к карточке локации, и без сброса карта осталась бы за кадром
  // (а ленивые превью — незагруженными).
  await page.evaluate(() => {
    document.querySelector('main')?.scrollTo({ top: 0 });
    window.scrollTo(0, 0);
  });
}

/** Дождаться загрузки всех превью карты локации (для детерминированных снимков). */
export async function expectMapPreviewsReady(
  page: Page,
  count: number,
): Promise<void> {
  await expect(
    page.getByTestId('location-map').locator('[data-preview-state="ready"]'),
  ).toHaveCount(count, { timeout: 15_000 });
}

/**
 * Демо-библиотека мастера: одна глава с локацией из трёх превью, одиночная
 * активная сцена и сцена «Без главы». Общая проверка для спек редактора и
 * библиотеки, чтобы структура демо-стола не разъезжалась между ними.
 */
export async function expectDisplayLibrary(page: Page): Promise<void> {
  // Две карточки: одиночная сцена главы и сцена «Без главы».
  await expect(page.getByTestId('scene-gallery-card')).toHaveCount(2);
  await expect(page.getByTestId('location-card')).toHaveCount(1);
  await expect(page.getByTestId('location-card')).toContainText(
    'Flooded crypt',
  );
  await expect(
    page.getByTestId('location-card').getByTestId('location-map-tile'),
  ).toHaveCount(3);
  await expect(
    page
      .getByTestId('scene-gallery-card')
      .filter({ hasText: 'Bridge over the canyon' }),
  ).toHaveCount(1);
  await expect(page.getByTestId('no-chapter-section')).toContainText(
    'Camp by the river',
  );
  await expect(page.getByText('Folder')).toHaveCount(0);
  await expectMapPreviewsReady(page, 3);
}

/**
 * Временный стол для сценариев обзора: «Flooded crypt» из двух сцен в одной
 * главе. Дополнительно — пустая «Upper hall» для переноса между локациями и
 * несовместимая по фону одиночная сцена «Camp».
 */
export async function seedCryptParty(
  page: Page,
  context: BrowserContext,
  options: { withUpperHall?: boolean; withCamp?: boolean } = {},
): Promise<ScratchParty> {
  const { withUpperHall = false, withCamp = false } = options;
  return seedScratchParty(page, context, {
    chapters: ['Chapter One'],
    locations: [
      {
        chapter: 0,
        name: 'Flooded crypt',
        scenes: [
          { name: 'Hall', grid: { cols: 16, rows: 10 }, x: 0, y: 0 },
          { name: 'East chamber', grid: { cols: 12, rows: 8 }, x: 16, y: 0 },
        ],
      },
      ...(withUpperHall
        ? [{ chapter: 0, name: 'Upper hall', scenes: [] }]
        : []),
    ],
    standalone: [
      { name: 'Bridge', chapter: 0, grid: { cols: 16, rows: 10 } },
      ...(withCamp
        ? [
            {
              name: 'Camp',
              chapter: 0,
              grid: { cols: 12, rows: 8 },
              background: 'paper' as const,
            },
          ]
        : []),
    ],
  });
}
