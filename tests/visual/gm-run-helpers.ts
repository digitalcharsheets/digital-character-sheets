import { expect, type BrowserContext, type Page } from '@playwright/test';

import { openApp, prepare } from './helpers';

/**
 * Общие шаги сценариев экрана ведения: вход, чтение сцены через API, жест
 * перетаскивания токена и ожидание автосохранения. Живут отдельно, чтобы desktop-,
 * tablet- и mobile-спеки не расходились в способе найти токен или дождаться
 * PATCH: ведение сохраняет без кнопки Save, и проверка идёт по серверу.
 */

export interface RunSceneToken {
  id: string;
  kind: 'pc' | 'npc' | 'enemy';
  label: string;
  x: number;
  y: number;
  size: 1 | 2 | 3;
  visible: boolean;
  showHp: boolean;
  memberId?: string;
  characterId?: string;
  manualVitals?: { current: number; max: number };
}

export interface RunPortal {
  id: string;
  targetSceneId: string;
  x: number;
  y: number;
  label?: string;
}

export interface RunPrimitive {
  id: string;
  kind: string;
  role?: string;
  [key: string]: unknown;
}

export interface RunSceneRecord {
  id: string;
  name: string;
  rev: number;
  tokens: RunSceneToken[];
  portals?: RunPortal[];
  primitives: RunPrimitive[];
  initiative?: {
    enabled: boolean;
    round: number;
    turnTokenId: string | null;
    entries: Array<{ tokenId: string; value: number }>;
  };
}

export interface RunSceneSummary {
  id: string;
  name: string;
  locationId?: string;
  chapterId?: string;
}

/** Войти мастером ведения и открыть `/tables/<id>/run`. */
export async function openGmRun(
  page: Page,
  context: BrowserContext,
  partyId: string,
  options: { language?: 'en' | 'ru'; account?: 'run' | 'runPlayer' } = {},
): Promise<void> {
  await prepare(context, {
    account: options.account ?? 'run',
    language: options.language ?? 'en',
  });
  await openApp(page, `/tables/${partyId}/run`);
}

/** Список сцен и активная сцена — через API, чтобы не зависеть от DOM. */
export async function runSceneList(
  page: Page,
  partyId: string,
): Promise<{ activeSceneId: string | null; scenes: RunSceneSummary[] }> {
  const response = await page.request.get(`/api/parties/${partyId}/scenes`);
  expect(response.ok(), 'список сцен ведения').toBe(true);
  const body = (await response.json()) as {
    activeSceneId: string | null;
    scenes: RunSceneSummary[];
  };
  return { activeSceneId: body.activeSceneId, scenes: body.scenes };
}

/** Сцена целиком: по ней проверяем, что автосохранение реально ушло. */
export async function fetchRunScene(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<RunSceneRecord> {
  const response = await page.request.get(
    `/api/parties/${partyId}/scenes/${sceneId}`,
  );
  expect(response.ok(), `сцена ${sceneId}`).toBe(true);
  const body = (await response.json()) as { scene: RunSceneRecord };
  return body.scene;
}

/** Дождаться, пока серверная сцена удовлетворит условию (дебаунс + PATCH). */
export async function expectSceneState(
  page: Page,
  partyId: string,
  sceneId: string,
  check: (scene: RunSceneRecord) => boolean,
  message: string,
): Promise<void> {
  await expect
    .poll(
      async () => {
        try {
          const scene = await fetchRunScene(page, partyId, sceneId);
          return check(scene);
        } catch {
          return false;
        }
      },
      { message, timeout: 15_000 },
    )
    .toBe(true);
}

/** Токен на карте (SVG-группа по подписи), а не строка списка в панели. */
export function canvasToken(page: Page, label: string) {
  // Подпись токена живёт в верхнем слое, а не внутри группы токена:
  // ищем по data-token-label, а не по тексту внутри [data-token-id].
  return page
    .locator(
      `[data-testid="scene-canvas"] [data-token-label=${JSON.stringify(label)}]`,
    )
    .first();
}

/** Кружок токена на карте: его центр — точка захвата для клика и drag-а. */
export async function tokenCircleBox(page: Page, label: string) {
  const box = await canvasToken(page, label)
    .locator('circle')
    .first()
    .boundingBox();
  if (!box) throw new Error(`токен «${label}» не найден на карте`);
  return box;
}

/** Клик по токену на карте (выбор). */
export async function clickCanvasToken(
  page: Page,
  label: string,
  options: { shift?: boolean } = {},
): Promise<void> {
  const box = await tokenCircleBox(page, label);
  if (options.shift) await page.keyboard.down('Shift');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  if (options.shift) await page.keyboard.up('Shift');
}

/**
 * Перетащить токен на `dx`/`dy` клеток. Масштаб карты неизвестен тесту, но
 * диаметр кружка токена размера 1 равен 0.8 клетки (`SCENE_CELL_PX * 0.4 * 2`),
 * поэтому размер кружка на экране и есть линейка.
 */
export async function dragCanvasTokenByCells(
  page: Page,
  label: string,
  dx: number,
  dy: number,
): Promise<void> {
  const box = await tokenCircleBox(page, label);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const cellPx = box.width / 0.8;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx * cellPx, cy + dy * cellPx, { steps: 10 });
  await page.mouse.up();
}

/** Кнопка-маркер перехода на карте по подписи. */
export function portalMarker(page: Page, label: string) {
  return page
    .locator('[data-testid="scene-portal-marker"]')
    .filter({ hasText: label })
    .first();
}

/** Открыть правую панель ведения, если она свёрнута (планшет). */
export async function openRunPanel(page: Page): Promise<void> {
  const panel = page.getByTestId('gm-run-token-panel');
  if (await panel.isVisible()) return;
  await page.getByTestId('gm-run-panel-toggle').click();
  await expect(panel).toBeVisible();
}

/** Перейти на вкладку правой панели ведения: «Токены» или «Инициатива». */
export async function openRunTab(
  page: Page,
  tab: 'tokens' | 'initiative',
): Promise<void> {
  await openRunPanel(page);
  await page.getByTestId(`gm-run-panel-tab-${tab}`).click();
  await expect(page.getByTestId(`gm-run-panel-tab-${tab}`)).toHaveAttribute(
    'aria-selected',
    'true',
  );
}

/** Дождаться состояния «Сохранено» в шапке (только не телефон). */
export async function expectRunSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('gm-run-save-state')).toHaveAttribute(
    'data-state',
    'saved',
    { timeout: 10_000 },
  );
}
