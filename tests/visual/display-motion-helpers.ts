import {
  expect,
  type Browser,
  type BrowserContext,
  type Page,
  type ViewportSize,
} from '@playwright/test';

import { isoProject, SCENE_CELL_PX } from '@/lib/scene';

import { fetchRunScene, type RunSceneToken } from './gm-run-helpers';
import { openApp, prepare, servedUrl } from './helpers';
import { expectDisplayLive } from './layout-helpers';
import { seedScratchScene } from './scene-scratch-helpers';

/**
 * ─── LANDMARK: DISPLAY MOTION VISUAL HELPERS ──────────────────────────────
 * Подсматривает вызовы WAAPI на ТВ: `__dcsMotion` заполняется init-скриптом
 * до загрузки приложения и хранит только смещения/тайминги, а не состояние
 * сцены. Это позволяет проверить переезд токена без ожидания конкретного
 * кадра и без эталонных PNG.
 */

export const MOTION_MOVER = {
  id: 'tk_MVTN000001',
  label: 'Mover',
} as const;

export const MOTION_BUNDLE = {
  id: 'tk_MVTN000002',
  label: 'Bundle',
} as const;

export interface MotionRecord {
  readonly attrs: Record<string, string>;
  readonly tag: string;
  readonly start: { readonly x: number; readonly y: number } | null;
  readonly end: { readonly x: number; readonly y: number } | null;
  readonly duration: number | null;
  readonly easing: string | null;
  readonly fill: string | null;
}

export interface MotionTvOptions {
  readonly viewport: ViewportSize;
  readonly deviceScaleFactor?: number;
  readonly isMobile?: boolean;
  readonly hasTouch?: boolean;
  readonly reducedMotion?: 'reduce' | 'no-preference';
  readonly theme?: 'dark' | 'light';
}

function installMotionCapture(): void {
  const win = window as unknown as { __dcsMotion: MotionRecord[] };
  win.__dcsMotion = [];

  const attributeNames = [
    'data-token-id',
    'data-ghost-token-id',
    'data-token-label-for',
    'data-leader-for',
  ];

  const parseTranslate = (value: unknown): { x: number; y: number } | null => {
    if (typeof value !== 'string') return null;
    const match =
      /^translate\(([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)px,\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)px\)$/iu.exec(
        value,
      );
    if (!match) return null;
    return { x: Number(match[1]), y: Number(match[2]) };
  };

  const original = Element.prototype.animate;
  if (typeof original !== 'function') return;
  Element.prototype.animate = function (
    this: Element,
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
    options?: number | KeyframeAnimationOptions,
  ) {
    const frames = Array.isArray(keyframes) ? (keyframes as Keyframe[]) : [];
    const attrs: Record<string, string> = {};
    for (const name of attributeNames) {
      const value = this.getAttribute(name);
      if (value !== null) attrs[name] = value;
    }
    const normalizedOptions =
      typeof options === 'number' ? { duration: options } : (options ?? {});
    win.__dcsMotion.push({
      attrs,
      tag: this.tagName,
      start: parseTranslate(frames[0]?.transform),
      end: parseTranslate(frames[frames.length - 1]?.transform),
      duration:
        typeof normalizedOptions.duration === 'number'
          ? normalizedOptions.duration
          : null,
      easing:
        typeof normalizedOptions.easing === 'string'
          ? normalizedOptions.easing
          : null,
      fill:
        typeof normalizedOptions.fill === 'string'
          ? normalizedOptions.fill
          : null,
    });
    return original.call(this, keyframes, options);
  };
}

export async function installMotionLog(context: BrowserContext): Promise<void> {
  await context.addInitScript(installMotionCapture);
}

export async function openMotionTv(
  browser: Browser,
  token: string,
  options: MotionTvOptions,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: servedUrl('/'),
    viewport: options.viewport,
    deviceScaleFactor: options.deviceScaleFactor ?? 1,
    isMobile: options.isMobile ?? false,
    hasTouch: options.hasTouch ?? false,
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'light',
    reducedMotion: options.reducedMotion ?? 'no-preference',
  });
  try {
    await prepare(context, {
      authenticated: false,
      language: 'en',
      theme: options.theme ?? 'dark',
    });
    await installMotionLog(context);
    const page = await context.newPage();
    await openDisplayWithFirstPoll(page, token);
    return { context, page };
  } catch (error) {
    await context.close();
    throw error;
  }
}

export async function openDisplayWithFirstPoll(
  page: Page,
  token: string,
): Promise<void> {
  const firstPoll = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname ===
        `/api/display/${encodeURIComponent(token)}`,
  );
  await openApp(page, `/display/${token}`);
  await expect(page.getByTestId('display-screen')).toBeVisible();
  await firstPoll;
  // Ждём живой SSE: жест сразу после открытия не должен потеряться между
  // первым GET и подключением потока (иначе сработал бы fallback-снапшот).
  await expectDisplayLive(page);
  // Даём React применить снапшот первого опроса до следующего жеста.
  await page.waitForTimeout(100);
}

export async function readMotionRecords(page: Page): Promise<MotionRecord[]> {
  return page.evaluate(() => {
    const win = window as unknown as { __dcsMotion?: MotionRecord[] };
    return win.__dcsMotion ?? [];
  });
}

export async function clearMotionRecords(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as unknown as { __dcsMotion?: MotionRecord[] };
    win.__dcsMotion = [];
  });
}

function bodyRecords(
  records: readonly MotionRecord[],
  tokenId: string,
): MotionRecord[] {
  return records.filter(
    (record) =>
      record.attrs['data-token-id'] === tokenId ||
      record.attrs['data-ghost-token-id'] === tokenId,
  );
}

function labelRecords(
  records: readonly MotionRecord[],
  tokenId: string,
): MotionRecord[] {
  return records.filter(
    (record) =>
      record.attrs['data-token-label-for'] === tokenId ||
      record.attrs['data-leader-for'] === tokenId,
  );
}

export function tokenMotionRecords(
  records: readonly MotionRecord[],
  tokenId: string,
): {
  bodies: MotionRecord[];
  labels: MotionRecord[];
} {
  return {
    bodies: bodyRecords(records, tokenId),
    labels: labelRecords(records, tokenId),
  };
}

export async function waitForMotionForToken(
  page: Page,
  tokenId: string,
  timeout = 12_000,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const records = await readMotionRecords(page);
        const found = tokenMotionRecords(records, tokenId);
        return found.bodies.length > 0 && found.labels.length > 0;
      },
      { timeout, message: `движение токена ${tokenId} на ТВ` },
    )
    .toBe(true);
}

export async function waitForTransformsGone(
  page: Page,
  tokenId: string,
  timeout = 3_000,
): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate((id) => {
          const selectors = [
            `[data-token-id="${id}"]`,
            `[data-ghost-token-id="${id}"]`,
            `[data-token-label-for="${id}"]`,
            `[data-leader-for="${id}"]`,
          ];
          const elements = selectors.flatMap((selector) =>
            Array.from(document.querySelectorAll(selector)),
          );
          return (
            elements.length > 0 &&
            elements.every((element) => {
              const transform = window.getComputedStyle(element).transform;
              return transform === 'none' || transform === '';
            })
          );
        }, tokenId),
      { timeout, message: `transform снят с токена ${tokenId}` },
    )
    .toBe(true);
}

export function expectedMotionOffset(
  view: 'flat' | 'skew' | 'diorama',
  before: Pick<RunSceneToken, 'x' | 'y' | 'size'>,
  after: Pick<RunSceneToken, 'x' | 'y' | 'size'>,
): { x: number; y: number } {
  const from = {
    x: before.x + before.size / 2,
    y: before.y + before.size / 2,
  };
  const to = {
    x: after.x + after.size / 2,
    y: after.y + after.size / 2,
  };
  if (view === 'diorama') {
    const oldPoint = isoProject(from.x, from.y);
    const newPoint = isoProject(to.x, to.y);
    return { x: oldPoint.x - newPoint.x, y: oldPoint.y - newPoint.y };
  }
  return {
    x: (from.x - to.x) * SCENE_CELL_PX,
    y: (from.y - to.y) * SCENE_CELL_PX,
  };
}

export function expectedMotionDuration(
  before: Pick<RunSceneToken, 'x' | 'y' | 'size'>,
  after: Pick<RunSceneToken, 'x' | 'y' | 'size'>,
): number {
  const distance = Math.hypot(
    after.x + after.size / 2 - (before.x + before.size / 2),
    after.y + after.size / 2 - (before.y + before.size / 2),
  );
  return Math.round(Math.min(320, 180 + distance * 35));
}

export function assertMotionRecords(
  records: {
    bodies: readonly MotionRecord[];
    labels: readonly MotionRecord[];
  },
  expected: { offset: { x: number; y: number }; duration: number },
): void {
  expect(records.bodies.length, 'анимирован токен').toBeGreaterThan(0);
  expect(records.labels.length, 'анимирована подпись/выноска').toBeGreaterThan(
    0,
  );
  for (const record of [...records.bodies, ...records.labels]) {
    const start = record.start;
    expect(start, `${record.tag}: старт переезда`).not.toBeNull();
    if (!start) continue;
    expect(start.x, `${record.tag}: старт по x`).toBeCloseTo(
      expected.offset.x,
      1,
    );
    expect(start.y, `${record.tag}: старт по y`).toBeCloseTo(
      expected.offset.y,
      1,
    );
    expect(record.end, `${record.tag}: конечная transform`).toEqual({
      x: 0,
      y: 0,
    });
    expect(record.duration, `${record.tag}: длительность`).toBe(
      expected.duration,
    );
    expect(record.easing, `${record.tag}: easing`).toBe('ease-out');
    expect(record.fill, `${record.tag}: fill`).toBe('none');
  }
}

export async function readTokenBaseCenter(
  page: Page,
  tokenId: string,
  view: 'flat' | 'skew' | 'diorama',
): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    ({ id, currentView }) => {
      const selector =
        currentView === 'diorama'
          ? `[data-token-id="${id}"] [data-testid="diorama-token-base"]`
          : `[data-token-id="${id}"] [data-testid="token-base"]`;
      const element = document.querySelector(selector);
      if (!element) return null;
      const cx = Number(element.getAttribute('cx'));
      const cy = Number(element.getAttribute('cy'));
      return Number.isFinite(cx) && Number.isFinite(cy)
        ? { x: cx, y: cy }
        : null;
    },
    { id: tokenId, currentView: view },
  );
}

export function expectedTokenBaseCenter(
  view: 'flat' | 'skew' | 'diorama',
  token: Pick<RunSceneToken, 'x' | 'y' | 'size'>,
): { x: number; y: number } {
  const centerX = token.x + token.size / 2;
  const centerY = token.y + token.size / 2;
  if (view === 'diorama') {
    const point = isoProject(centerX, centerY);
    return { x: point.x, y: point.y };
  }
  return {
    x: centerX * SCENE_CELL_PX,
    y: centerY * SCENE_CELL_PX,
  };
}

export async function seedMotionScratch(
  page: Page,
  context: BrowserContext,
): Promise<{ partyId: string; sceneId: string; token: string }> {
  return seedScratchScene(page, context, {
    scratchName: 'TV motion scratch',
    sceneName: 'TV motion',
    grid: { cols: 16, rows: 12, unit: 'ft', size: 5 },
    background: 'stone-dark',
    patch: {
      tokens: [
        {
          id: MOTION_MOVER.id,
          kind: 'enemy',
          label: MOTION_MOVER.label,
          x: 3,
          y: 3,
          size: 1,
          visible: true,
          showHp: false,
        },
        {
          id: MOTION_BUNDLE.id,
          kind: 'enemy',
          label: MOTION_BUNDLE.label,
          x: 8,
          y: 3,
          size: 1,
          visible: true,
          showHp: false,
        },
      ],
    },
  });
}

/**
 * Открыть ТВ на временной сцене с токенами: общий setup для motion- и
 * live-сценариев (1920×1080, тёмная тема; reduce по умолчанию).
 */
export async function openMotionScratchTv(
  browser: Browser,
  page: Page,
  context: BrowserContext,
  options: { reducedMotion?: MotionTvOptions['reducedMotion'] } = {},
) {
  const scratch = await seedMotionScratch(page, context);
  const tv = await openMotionTv(browser, scratch.token, {
    viewport: { width: 1920, height: 1080 },
    reducedMotion: options.reducedMotion ?? 'reduce',
    theme: 'dark',
  });
  return { scratch, tv };
}

export async function patchSceneTokens(
  page: Page,
  partyId: string,
  sceneId: string,
  update: (tokens: RunSceneToken[]) => RunSceneToken[],
): Promise<RunSceneToken[]> {
  const scene = await fetchRunScene(page, partyId, sceneId);
  const tokens = update(scene.tokens.map((token) => ({ ...token })));
  const response = await page.request.patch(
    `/api/parties/${partyId}/scenes/${sceneId}`,
    {
      headers: { 'If-Match': '*' },
      data: { tokens },
    },
  );
  expect(response.status(), 'PATCH токенов сцены').toBe(200);
  const body = (await response.json()) as {
    scene?: { tokens?: RunSceneToken[] };
  };
  return body.scene?.tokens ?? tokens;
}

export function moveTokens(
  tokens: readonly RunSceneToken[],
  moves: Readonly<Record<string, { readonly dx: number; readonly dy: number }>>,
): RunSceneToken[] {
  return tokens.map((token) => {
    const move = moves[token.id];
    return move
      ? { ...token, x: token.x + move.dx, y: token.y + move.dy }
      : { ...token };
  });
}

function findRunToken(
  tokens: readonly RunSceneToken[],
  tokenId: string,
): RunSceneToken | undefined {
  return tokens.find((token) => token.id === tokenId);
}

/**
 * Проверка одного переезда: WAAPI-старт от старой точки, тайминг, снятый
 * transform и конечная координата базы токена, совпадающая с payload.
 */
export async function expectSceneTokenMotion(
  tvPage: Page,
  tokenId: string,
  before: RunSceneToken,
  after: RunSceneToken,
  view: 'flat' | 'skew' | 'diorama',
): Promise<void> {
  await waitForMotionForToken(tvPage, tokenId);
  const records = await readMotionRecords(tvPage);
  assertMotionRecords(tokenMotionRecords(records, tokenId), {
    offset: expectedMotionOffset(view, before, after),
    duration: expectedMotionDuration(before, after),
  });
  await waitForTransformsGone(tvPage, tokenId);
  const expected = expectedTokenBaseCenter(view, after);
  await expect
    .poll(
      async () => {
        const center = await readTokenBaseCenter(tvPage, tokenId, view);
        return (
          center !== null &&
          Math.abs(center.x - expected.x) < 0.05 &&
          Math.abs(center.y - expected.y) < 0.05
        );
      },
      { timeout: 5_000, message: `конечная позиция токена ${tokenId}` },
    )
    .toBe(true);
}

/**
 * Сдвинуть токены через PATCH сцены и проверить каждый на ТВ. Несколько
 * токенов в одной операции едут синхронно: старт и длительность у всех
 * обязаны совпасть, это и проверяет `expectSceneTokenMotion`.
 */
export async function expectTokenMoves(
  gmPage: Page,
  tvPage: Page,
  partyId: string,
  sceneId: string,
  moves: Readonly<Record<string, { readonly dx: number; readonly dy: number }>>,
  view: 'flat' | 'skew' | 'diorama',
): Promise<RunSceneToken[]> {
  const beforeScene = await fetchRunScene(gmPage, partyId, sceneId);
  await clearMotionRecords(tvPage);
  const afterTokens = await patchSceneTokens(
    gmPage,
    partyId,
    sceneId,
    (tokens) => moveTokens(tokens, moves),
  );
  for (const tokenId of Object.keys(moves)) {
    const before = findRunToken(beforeScene.tokens, tokenId);
    const after = findRunToken(afterTokens, tokenId);
    if (!before || !after) {
      throw new Error(`токен ${tokenId} не найден в сцене до/после PATCH`);
    }
    await expectSceneTokenMotion(tvPage, tokenId, before, after, view);
  }
  return afterTokens;
}

/**
 * Полный плоский сценарий для планшета/телефона: временный стол, ТВ в том же
 * контексте (сессия мастера остаётся для PATCH), первый снапшот без движения,
 * затем один сдвиг и проверка токена с подписью и конечной координаты.
 */
export async function runFlatDisplayMotionScenario(
  page: Page,
  context: BrowserContext,
): Promise<{ partyId: string; sceneId: string; token: string }> {
  const scratch = await seedMotionScratch(page, context);
  await installMotionLog(context);
  await openDisplayWithFirstPoll(page, scratch.token);
  await expect(page.getByTestId('display-scene')).toBeVisible();
  await expect(page.getByTestId('display-scene')).toHaveAttribute(
    'data-view',
    'flat',
  );
  const initial = await readMotionRecords(page);
  for (const token of [MOTION_MOVER, MOTION_BUNDLE]) {
    expect(
      tokenMotionRecords(initial, token.id),
      `первый кадр без движения: ${token.id}`,
    ).toEqual({ bodies: [], labels: [] });
  }
  await expectTokenMoves(
    page,
    page,
    scratch.partyId,
    scratch.sceneId,
    { [MOTION_MOVER.id]: { dx: 2, dy: 0 } },
    'flat',
  );
  return scratch;
}
