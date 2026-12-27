import fs from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import {
  openApp,
  openRoleContext,
  pause,
  saveClipVideo,
  showCaption,
  type RoleClip,
} from './actors';
import { introCardHtml, outroCardHtml } from './cards';
import { joinPlayerWithSheet, selfMemberId } from './party-data';
import {
  applyDemoLocationPreview,
  applyDemoSceneContent,
  ensureActiveScene,
  issueDisplayToken,
} from './scene-data';
import { demoArtifactsDir, readDemoState, updateDemoState } from './state';
import { CLIP_TITLES } from './storyboard';

/**
 * Сценарий демо-ролика по шагам. Один файл и последовательные тесты: каждый
 * клип опирается на состояние предыдущего (стол, сцена, лист, участники),
 * поэтому порядок здесь — часть контракта, а не случайность сортировки файлов.
 *
 * Тесты не входят в `npm test` и `npm run test:visual`.
 */
test.describe.configure({ mode: 'serial' });

function inviteCodeFromInput(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function required<T>(value: T | undefined | null, message: string): T {
  if (value === undefined || value === null) {
    throw new Error(message);
  }
  return value;
}

/** Титр — статичный кадр: не зависим от скорости записи/загрузки браузера. */
async function saveCardStill(page: Page, name: string): Promise<void> {
  const dir = path.join(demoArtifactsDir(), 'cards');
  fs.mkdirSync(dir, { recursive: true });
  await page.locator('img').first().waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(dir, name) });
}

function woundsCurrentInput(page: Page) {
  const heading = page
    .getByRole('heading', { name: 'Wounds', exact: true })
    .first();
  return heading
    .locator(
      'xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " h-full ")][1]',
    )
    .locator('input[type="number"]')
    .first();
}

test('00-intro — title card', async ({ browser }) => {
  const clip = await openRoleContext(browser, {
    clipId: '00-intro',
    role: 'card',
    theme: 'dark',
    cursor: false,
  });
  try {
    await clip.page.setContent(introCardHtml(), { waitUntil: 'load' });
    await clip.page.evaluate(() => document.fonts.ready);
    await saveCardStill(clip.page, 'intro.png');
    clip.mark('card');
    await pause(clip.page, 2800);
  } finally {
    const video = await clip.finish();
    saveClipVideo('00-intro', CLIP_TITLES['00-intro'], video);
  }
});

test('01-table — GM creates a Dark Heresy 2e table', async ({ browser }) => {
  const state = readDemoState();
  const clip = await openRoleContext(browser, {
    clipId: '01-table',
    role: 'gm',
    account: state.accounts.gm,
    theme: 'light',
    cursor: true,
  });
  const { page } = clip;

  try {
    await openApp(page, '/tables/new');
    await showCaption(page, {
      role: 'GM',
      text: 'Create a Dark Heresy 2e table',
    });
    await expect(
      page.getByRole('heading', { name: 'Create a table', level: 1 }),
    ).toBeVisible();
    clip.mark('wizard');
    await pause(page, 700);

    await page.getByTestId('tables-game-darkHeresy').click();
    await expect(page.getByTestId('tables-step-edition')).toBeVisible();
    await showCaption(page, { role: 'GM', text: 'Choose the edition' });
    await pause(page, 600);

    await page.getByTestId('tables-edition-dh2').click();
    await expect(page.getByTestId('tables-step-details')).toBeVisible();
    await showCaption(page, {
      role: 'GM',
      text: 'Name the table and choose what players can share',
    });

    await page.getByTestId('table-default-preset-full').click();
    await page.getByTestId('table-name-input').fill('Ashes of the Spire');
    await page
      .getByTestId('table-description-input')
      .fill('An Inquisition cell follows a cult into the underhive.');
    await pause(page, 800);

    clip.mark('submit');
    await page.getByTestId('table-create-submit').click();
    await expect(page.getByTestId('table-created')).toBeVisible();
    clip.mark('created');
    await showCaption(page, {
      role: 'GM',
      text: 'The table is ready — invite the party',
    });

    const inviteCode = inviteCodeFromInput(
      await page.getByTestId('invite-code').inputValue(),
    );
    expect(inviteCode, 'код приглашения').toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    await pause(page, 900);

    await page.getByTestId('table-created-open').click();
    await expect(
      page.getByRole('heading', { name: 'Ashes of the Spire', level: 1 }),
    ).toBeVisible();
    const tableId = new URL(page.url()).pathname.split('/').filter(Boolean)[1];
    expect(tableId, 'id созданного стола').toBeTruthy();
    await showCaption(page, { role: 'GM', text: 'The table is ready' });

    updateDemoState((draft) => {
      draft.tableId = tableId;
      draft.inviteCode = inviteCode;
    });
    clip.mark('table-open');
    await pause(page, 2600);
  } finally {
    const video = await clip.finish();
    saveClipVideo('01-table', CLIP_TITLES['01-table'], video);
  }
});
test('02-scene — GM builds a location and a scene', async ({ browser }) => {
  const state = readDemoState();
  const tableId = required(state.tableId, '02-scene: нет tableId');
  const clip = await openRoleContext(browser, {
    clipId: '02-scene',
    role: 'gm',
    account: state.accounts.gm,
    theme: 'light',
    cursor: true,
  });
  const { page } = clip;

  try {
    await openApp(page, `/tables/${tableId}?tab=scenes`);
    await showCaption(page, {
      role: 'GM',
      text: 'Build a location and a scene',
    });
    await expect(page.getByTestId('chapter-create')).toBeVisible();
    clip.mark('scene-page-ready');
    await pause(page, 600);

    await page.getByTestId('chapter-create').click();
    await expect(page.locator('#layout-name-input')).toBeVisible();
    await page.locator('#layout-name-input').fill('The Silent Spire');
    await page
      .getByRole('button', { name: 'Create chapter', exact: true })
      .click();
    await expect(page.getByTestId('chapter-title')).toHaveText(
      'The Silent Spire',
    );
    clip.mark('chapter-created');
    await pause(page, 700);

    await showCaption(page, { role: 'GM', text: 'Add a location' });
    await page.getByTestId('location-create-tile').click();
    await expect(page.getByTestId('location-dialog')).toBeVisible();
    await page.locator('#location-name').fill('The Flooded Crypt');
    await page.getByTestId('location-dialog-submit').click();
    await expect(
      page
        .getByTestId('location-card')
        .filter({ hasText: 'The Flooded Crypt' }),
    ).toBeVisible();
    clip.mark('location-created');
    await pause(page, 800);

    await showCaption(page, {
      role: 'GM',
      text: 'Create a scene inside the location',
    });
    await page
      .getByTestId('location-card')
      .filter({ hasText: 'The Flooded Crypt' })
      .getByTestId('location-open-button')
      .click();
    await expect(page.getByTestId('location-overview')).toBeVisible();
    await pause(page, 600);

    await page.getByTestId('location-new-scene').click();
    await expect(page.getByTestId('scene-create-dialog')).toBeVisible();
    await page.locator('#new-scene-name').fill('Hall of the Drowned');
    clip.mark('scene-dialog');
    await pause(page, 800);
    await page.getByTestId('scene-create-submit').click();
    await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
    await expect(page.getByTestId('scene-canvas')).toBeVisible();
    clip.mark('scene-created');
    await pause(page, 900);

    await page.getByTestId('scene-editor-done').click();
    await expect(page.getByTestId('location-overview')).toBeVisible();

    const createExtraScene = async (
      name: string,
      preset: '16x12' | '24x16',
    ): Promise<void> => {
      await page.getByTestId('location-new-scene').click();
      const dialog = page.getByTestId('scene-create-dialog');
      await expect(dialog).toBeVisible();
      await page.getByTestId(`scene-grid-preset-${preset}`).click();
      await page.locator('#new-scene-name').fill(name);
      await page.getByTestId('scene-create-submit').click();
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
      await page.getByTestId('scene-editor-done').click();
      await expect(page.getByTestId('location-overview')).toBeVisible();
    };
    await createExtraScene('Collapsed corridor', '16x12');
    await createExtraScene('East chamber', '24x16');

    await showCaption(page, {
      role: 'GM',
      text: 'Put the scene on the table TV',
    });
    // Первая сцена в локации уже может быть активной: кнопка Show тогда
    // скрыта. Активность всё равно подтверждаем через API ниже.
    const showButton = page.getByTestId('location-show').first();
    if ((await showButton.count()) > 0) {
      await showButton.click();
    }
    await pause(page, 700);

    const listResponse = await page.request.get(
      `${state.baseURL}/api/parties/${tableId}/scenes`,
    );
    if (!listResponse.ok()) {
      throw new Error(
        `Не удалось прочитать сцены: HTTP ${listResponse.status()}`,
      );
    }
    const list = (await listResponse.json()) as {
      scenes: Array<{
        id: string;
        name: string;
        locationId?: string;
        chapterId?: string;
      }>;
      chapters?: Array<{ id: string; name: string }>;
      locations?: Array<{ id: string; name: string }>;
      activeSceneId: string | null;
    };
    const scene = list.scenes.find(
      (item) => item.name === 'Hall of the Drowned',
    );
    const corridor = list.scenes.find(
      (item) => item.name === 'Collapsed corridor',
    );
    const east = list.scenes.find((item) => item.name === 'East chamber');
    const location = list.locations?.find(
      (item) => item.name === 'The Flooded Crypt',
    );
    const chapter = list.chapters?.find(
      (item) => item.name === 'The Silent Spire',
    );
    if (!scene || !corridor || !east || !location || !chapter) {
      throw new Error(
        '02-scene: созданная глава, локация или сцены не найдены',
      );
    }

    const activate = await page.request.put(
      `${state.baseURL}/api/parties/${tableId}/active-scene`,
      { data: { sceneId: scene.id } },
    );
    if (!activate.ok()) {
      throw new Error(
        `Не удалось показать сцену на ТВ: HTTP ${activate.status()}`,
      );
    }
    await expect
      .poll(
        async () => {
          const response = await page.request.get(
            `${state.baseURL}/api/parties/${tableId}/scenes`,
          );
          if (!response.ok()) return null;
          const body = (await response.json()) as {
            activeSceneId?: string | null;
          };
          return body.activeSceneId ?? null;
        },
        { message: 'сцена должна быть в эфире', timeout: 10_000 },
      )
      .toBe(scene.id);

    updateDemoState((draft) => {
      draft.chapterId = chapter.id;
      draft.locationId = location.id;
      draft.sceneId = scene.id;
      draft.corridorSceneId = corridor.id;
      draft.eastSceneId = east.id;
    });

    await applyDemoLocationPreview({
      baseURL: state.baseURL,
      tableId,
      locationId: location.id,
      hallSceneId: scene.id,
      corridorSceneId: corridor.id,
      eastSceneId: east.id,
      api: page.request,
    });
    // Сначала показываем собранную локацию: три сцены и переходы.
    await page.reload();
    await expect(page.getByTestId('location-overview')).toBeVisible();
    await expect(page.getByTestId('location-scene-row')).toHaveCount(3);
    await expect(page.getByTestId('location-map-tile')).toHaveCount(3);
    await expect(page.getByTestId('location-portal-link')).toHaveCount(6, {
      timeout: 15_000,
    });
    await showCaption(page, {
      role: 'GM',
      text: 'Assemble the location: three scenes, six transitions',
    });
    clip.mark('location-assembly');
    await pause(page, 3000);

    // Затем открываем готовую сцену крупно: обзор локации → карта → сцена.
    await openApp(page, `/tables/${tableId}?tab=scenes`);
    const locationCard = page
      .getByTestId('location-card')
      .filter({ hasText: 'The Flooded Crypt' })
      .first();
    await expect(locationCard).toBeVisible();
    await locationCard.getByTestId('location-preview').click();
    const viewer = page.getByTestId('location-viewer');
    await expect(viewer).toBeVisible();
    const viewerFrame = viewer.getByTestId('location-viewer-frame');
    await expect(viewerFrame).toBeVisible({ timeout: 15_000 });
    const frameBox = await viewerFrame.boundingBox();
    if (!frameBox) {
      throw new Error('02-scene: рамка карты локации не найдена');
    }
    // Композитная карта: Hall of the Drowned занимает область (0,0).
    await page.mouse.click(
      frameBox.x + frameBox.width * 0.25,
      frameBox.y + frameBox.height * 0.3,
    );
    const sceneViewer = page.getByTestId('scene-viewer');
    await expect(sceneViewer).toBeVisible();
    await expect(sceneViewer.getByText('Drowned guard').first()).toBeVisible({
      timeout: 15_000,
    });
    await showCaption(page, {
      role: 'GM',
      text: 'The finished scene is ready to run',
    });
    clip.mark('scene-preview');
    await pause(page, 3500);
  } finally {
    const video = await clip.finish();
    saveClipVideo('02-scene', CLIP_TITLES['02-scene'], video);
  }
});

test('03-sheet — player creates a Dark Heresy 2e character', async ({
  browser,
}) => {
  const state = readDemoState();
  const clip = await openRoleContext(browser, {
    clipId: '03-sheet',
    role: 'p1',
    account: state.accounts.p1,
    theme: 'light',
    cursor: true,
  });
  const { page } = clip;

  try {
    await openApp(page, '/new?game=darkHeresy&edition=dh2');
    await showCaption(page, {
      role: 'PLAYER',
      text: 'Create a Dark Heresy 2e character',
    });
    await expect(page.getByTestId('create-step-form')).toBeVisible();
    const nameInput = page.getByLabel('Character Name', { exact: true });
    await expect(nameInput).toBeVisible();
    clip.mark('form-ready');
    await nameInput.fill('Mira Voss');
    await pause(page, 400);

    await page.getByLabel('Home World', { exact: true }).click();
    await page.getByRole('option', { name: 'Hive World', exact: true }).click();
    await page.getByLabel('Background', { exact: true }).click();
    await page.getByRole('option', { name: /^Adeptus Arbites/ }).click();
    await page.getByLabel('Role', { exact: true }).click();
    await page.getByRole('option', { name: /^Assassin/ }).click();
    await page
      .getByLabel('Background aptitude: Adeptus Arbites', { exact: true })
      .click();
    await page.getByRole('option', { name: 'Offence', exact: true }).click();
    await page.getByLabel('Role aptitude 2', { exact: true }).click();
    await page
      .getByRole('option', { name: 'Weapon Skill', exact: true })
      .click();
    await page.getByLabel('Role talent: Assassin', { exact: true }).click();
    await page.getByRole('option', { name: 'Jaded', exact: true }).click();
    await page.getByLabel('Starting skills 1', { exact: true }).click();
    await page.getByRole('option', { name: 'Inquiry', exact: true }).click();
    await page
      .getByLabel('Duplicate replacement: Perception', { exact: true })
      .click();
    await page.getByRole('option', { name: 'Strength', exact: true }).click();
    await page.getByLabel('Gender', { exact: true }).click();
    await page.getByRole('option', { name: 'Female', exact: true }).click();
    await page.getByLabel('Insanity', { exact: true }).fill('4');
    await page.getByLabel('Corruption', { exact: true }).fill('2');
    await page.getByLabel('Experience', { exact: true }).fill('1200');
    await showCaption(page, {
      role: 'PLAYER',
      text: 'Fill in the character sheet',
    });
    await pause(page, 600);

    clip.mark('form-filled');
    await page.getByRole('button', { name: 'Create Character' }).click();
    await page.waitForURL(/\/character\//, { timeout: 30_000 });
    const characterId = new URL(page.url()).pathname
      .split('/')
      .filter(Boolean)[1];
    if (!characterId) {
      throw new Error('03-sheet: не удалось получить id созданного листа');
    }
    await expect(page.getByTestId('edit-mode-toggle')).toBeVisible({
      timeout: 30_000,
    });
    clip.mark('character-created');
    updateDemoState((draft) => {
      draft.characters.p1 = characterId;
    });

    // Шторка с Creation hints открывается сама после создания; не сбрасываем
    // её перезагрузкой, а показываем действие и закрываем осознанно.
    await expect(
      page.getByRole('heading', { name: 'Creation hints' }),
    ).toBeVisible();
    clip.mark('notes-open');
    await showCaption(page, {
      role: 'PLAYER',
      text: 'Creation hints open in Character Notes',
    });
    await pause(page, 3000);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    clip.mark('sheet-ready');
    await showCaption(page, { role: 'PLAYER', text: 'Mira Voss is ready' });
    await pause(page, 1700);
  } finally {
    const video = await clip.finish();
    saveClipVideo('03-sheet', CLIP_TITLES['03-sheet'], video);
  }
});

test('04-join — player joins by code and attaches a sheet', async ({
  browser,
}) => {
  const state = readDemoState();
  const tableId = required(state.tableId, '04-join: нет tableId');
  const inviteCode = required(state.inviteCode, '04-join: нет inviteCode');
  const p1CharacterId = required(state.characters.p1, '04-join: нет листа P1');
  const clip = await openRoleContext(browser, {
    clipId: '04-join',
    role: 'p1',
    account: state.accounts.p1,
    theme: 'light',
    cursor: true,
  });
  const { page } = clip;

  try {
    await openApp(page, `/join/${inviteCode}`);
    await showCaption(page, {
      role: 'PLAYER',
      text: 'Join the table with an invite code',
    });
    await expect(page.getByTestId('join-confirm')).toBeVisible();
    clip.mark('join-ready');
    await pause(page, 700);
    await page.getByTestId('join-submit').click();
    await page.waitForURL(new RegExp(`/tables/${tableId}.*welcome=1`), {
      timeout: 30_000,
    });
    await expect(page.getByTestId('table-welcome')).toBeVisible();
    clip.mark('joined');

    await showCaption(page, {
      role: 'PLAYER',
      text: "Attach Mira's sheet to the table",
    });
    await page.getByTestId('welcome-add-character').click();
    await expect(page.getByTestId('grants-dialog')).toBeVisible();
    await page
      .getByTestId('grants-dialog')
      .getByRole('checkbox')
      .first()
      .check();
    await page.getByTestId('grants-save').click();
    await expect(page.getByTestId('grants-dialog')).toHaveCount(0);
    await expect(
      page.getByTestId('roster-card').filter({ hasText: 'Mira Voss' }),
    ).toBeVisible();

    const memberId = await selfMemberId(page.request, state.baseURL, tableId);
    updateDemoState((draft) => {
      draft.p1MemberId = memberId;
      draft.characters.p1 = p1CharacterId;
    });
    clip.mark('sheet-attached');

    // P2/P3 вступают и подключают листы через API: в кадре остаётся
    // ключевой игрок, а состав для мастера и ТВ уже настоящий.
    for (const key of ['p2', 'p3'] as const) {
      await joinPlayerWithSheet({
        baseURL: state.baseURL,
        account: state.accounts[key],
        tableId,
        code: inviteCode,
        characterId: required(
          state.characters[key],
          `04-join: нет листа ${key}`,
        ),
      });
    }
    await showCaption(page, {
      role: 'PLAYER',
      text: 'The party is joining the table',
    });
    await pause(page, 1500);
  } finally {
    const video = await clip.finish();
    saveClipVideo('04-join', CLIP_TITLES['04-join'], video);
  }
});

test('05-roster — the GM sees three players at the table', async ({
  browser,
}) => {
  const state = readDemoState();
  const tableId = required(state.tableId, '05-roster: нет tableId');
  const clip = await openRoleContext(browser, {
    clipId: '05-roster',
    role: 'gm',
    account: state.accounts.gm,
    theme: 'light',
    cursor: true,
  });
  const { page } = clip;

  try {
    await openApp(page, `/tables/${tableId}`);
    await showCaption(page, {
      role: 'GM',
      text: 'The party is at the table',
    });
    await expect(
      page.getByRole('heading', { name: 'Ashes of the Spire', level: 1 }),
    ).toBeVisible();
    clip.mark('roster-ready');
    await page.getByTestId('tab-characters').click();
    await expect(page.getByTestId('roster-card')).toHaveCount(3);
    await pause(page, 1000);

    await page.getByTestId('tab-members').click();
    await expect(page.getByTestId('member-row')).toHaveCount(4);
    await page.getByTestId('tab-characters').click();
    await pause(page, 1500);
  } finally {
    const video = await clip.finish();
    saveClipVideo('05-roster', CLIP_TITLES['05-roster'], video);
  }
});

test('06-run — GM runs the scene, drops HP and triggers a transition', async ({
  browser,
}) => {
  const state = readDemoState();
  const tableId = required(state.tableId, '06-run: нет tableId');
  const sceneId = required(state.sceneId, '06-run: нет sceneId');
  const corridorSceneId = required(
    state.corridorSceneId,
    '06-run: нет сцены коридора',
  );
  const eastSceneId = required(
    state.eastSceneId,
    '06-run: нет восточной сцены',
  );
  const locationId = required(state.locationId, '06-run: нет locationId');
  const p1MemberId = required(state.p1MemberId, '06-run: нет p1MemberId');
  const p1CharacterId = required(state.characters.p1, '06-run: нет листа P1');

  const clip = await openRoleContext(browser, {
    clipId: '06-run',
    role: 'gm',
    account: state.accounts.gm,
    theme: 'light',
    cursor: true,
  });
  const { page } = clip;
  let tvClip: RoleClip | undefined;

  try {
    const api = clip.context.request;
    await applyDemoSceneContent({
      baseURL: state.baseURL,
      tableId,
      sceneId,
      locationId,
      memberId: p1MemberId,
      characterId: p1CharacterId,
      corridorSceneId,
      eastSceneId,
      api,
    });
    await ensureActiveScene({
      baseURL: state.baseURL,
      tableId,
      sceneId,
      api,
    });
    const displayToken = await issueDisplayToken({
      baseURL: state.baseURL,
      tableId,
      api,
    });
    updateDemoState((draft) => {
      draft.displayToken = displayToken;
    });

    const tvSession = await openRoleContext(browser, {
      clipId: '06-run',
      role: 'tv',
      theme: 'dark',
      cursor: false,
    });
    tvClip = tvSession;
    const tv = tvSession.page;
    await openApp(tv, `/display/${displayToken}`);
    await showCaption(tv, {
      role: 'TABLE TV',
      text: 'The table TV follows the GM',
    });
    await expect(tv.getByTestId('display-screen')).toBeVisible();
    await expect(tv.getByTestId('display-screen')).toContainText(
      'Hall of the Drowned',
    );
    tvSession.mark('tv-ready');

    await openApp(page, `/tables/${tableId}/run`);
    await showCaption(page, {
      role: 'GM',
      text: 'Run the game: live HP on the GM screen',
    });
    await expect(page.getByTestId('gm-run')).toBeVisible();
    await expect(page.getByTestId('scene-canvas')).toBeVisible();
    await expect(page.getByTestId('gm-run-token-row')).toHaveCount(5);
    clip.mark('run-ready');
    await pause(page, 900);

    await page
      .getByTestId('gm-run-token-row')
      .filter({ hasText: 'Mira Voss' })
      .click();
    await expect(page.getByTestId('gm-run-linked-hp')).toBeVisible();
    clip.mark('pc-linked');
    await pause(page, 700);

    await page
      .getByTestId('gm-run-token-row')
      .filter({ hasText: 'Drowned guard' })
      .click();
    await expect(page.getByTestId('gm-run-token-editor')).toContainText(
      'Drowned guard',
    );
    await page.getByTestId('run-vitals-current').fill('5');
    await expect(page.getByTestId('gm-run-save-state')).toHaveAttribute(
      'data-state',
      'saved',
      { timeout: 10_000 },
    );
    clip.mark('hp-changed');
    await showCaption(page, {
      role: 'GM',
      text: 'HP drops — the table TV follows',
    });
    await pause(page, 1400);

    await expect(page.getByTestId('scene-portal-marker')).toHaveCount(2);
    await showCaption(page, {
      role: 'GM',
      text: 'Trigger a transition to the corridor',
    });
    clip.mark('transition-gm');
    await pause(page, 800);
    await page
      .locator('[data-testid="scene-portal-marker"]')
      .filter({ hasText: 'To the corridor' })
      .first()
      .click();
    await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
      'Collapsed corridor',
    );
    await expect(tv.getByTestId('display-screen')).toContainText(
      'Collapsed corridor',
      { timeout: 20_000 },
    );
    await showCaption(tv, {
      role: 'TABLE TV',
      text: 'The TV follows: Collapsed corridor',
    });
    clip.mark('transition-corridor');
    tvSession.mark('transition-corridor');
    await pause(tv, 1200);

    await showCaption(page, { role: 'GM', text: 'Return to the hall' });
    clip.mark('transition-back');
    tvSession.mark('transition-back');
    await pause(page, 500);
    await page
      .locator('[data-testid="scene-portal-marker"]')
      .filter({ hasText: 'Back to the hall' })
      .first()
      .click();
    await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
      'Hall of the Drowned',
    );
    await expect(tv.getByTestId('display-screen')).toContainText(
      'Hall of the Drowned',
      { timeout: 20_000 },
    );
    await showCaption(tv, { role: 'TABLE TV', text: 'Back to the hall' });
    clip.mark('transition-hall');
    tvSession.mark('transition-hall');
    await pause(page, 1000);
  } finally {
    const results = await Promise.allSettled([
      clip.finish(),
      ...(tvClip ? [tvClip.finish()] : []),
    ]);
    for (const result of results) {
      if (result.status === 'fulfilled') {
        saveClipVideo('06-run', CLIP_TITLES['06-run'], result.value);
      }
    }
    const failed = results.find((result) => result.status === 'rejected');
    if (failed && failed.status === 'rejected') {
      throw failed.reason;
    }
  }
});

test('07-live — the sheet updates on the table TV', async ({ browser }) => {
  const state = readDemoState();
  const displayToken = required(state.displayToken, '07-live: нет токена ТВ');
  const p1CharacterId = required(state.characters.p1, '07-live: нет листа P1');

  const tv = await openRoleContext(browser, {
    clipId: '07-live',
    role: 'tv',
    theme: 'dark',
    cursor: false,
  });
  const tvFlat = await openRoleContext(browser, {
    clipId: '07-live',
    role: 'tv-flat',
    theme: 'dark',
    cursor: true,
  });
  const player = await openRoleContext(browser, {
    clipId: '07-live',
    role: 'p1',
    account: state.accounts.p1,
    theme: 'light',
    cursor: true,
  });

  try {
    await openApp(tv.page, `/display/${displayToken}`);
    await showCaption(tv.page, {
      role: 'TABLE TV',
      text: 'The table TV is live',
    });
    await expect(tv.page.getByTestId('display-screen')).toBeVisible();
    await expect(tv.page.getByTestId('display-party-card')).toHaveCount(3);
    await pause(tv.page, 1000);
    tv.mark('tv-ready');

    await openApp(tvFlat.page, `/display/${displayToken}`);
    await showCaption(tvFlat.page, {
      role: 'TABLE TV',
      text: 'The table TV is live',
    });
    await expect(tvFlat.page.getByTestId('display-screen')).toBeVisible();
    await expect(tvFlat.page.getByTestId('display-party-card')).toHaveCount(3);
    await tvFlat.page.getByTestId('display-view-flat').click();
    await expect(tvFlat.page.getByTestId('display-view-flat')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(tvFlat.page.getByTestId('display-screen')).toHaveAttribute(
      'data-map-view',
      'flat',
    );
    await pause(tvFlat.page, 1000);
    tvFlat.mark('tv-flat-ready');

    await openApp(player.page, `/character/${p1CharacterId}`);
    await showCaption(player.page, {
      role: 'PLAYER',
      text: 'Mira takes wounds on her sheet',
    });
    await expect(player.page.getByTestId('edit-mode-toggle')).toBeVisible();
    const characterResponse = await player.context.request.get(
      `${state.baseURL}/api/characters/${p1CharacterId}`,
    );
    if (!characterResponse.ok()) {
      throw new Error(
        `Не удалось прочитать лист P1: HTTP ${characterResponse.status()}`,
      );
    }
    const character = (await characterResponse.json()) as {
      wounds?: { current?: number; max?: number };
    };
    const maxWounds = character.wounds?.max ?? 0;
    if (maxWounds < 2) {
      throw new Error(`07-live: неожиданный максимум ран ${maxWounds}`);
    }
    const targetWounds = Math.max(0, Math.floor((maxWounds - 1) / 3));

    await player.page.getByTestId('edit-mode-toggle').click();
    await expect(player.page.getByTestId('edit-mode-toggle')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const woundsInput = woundsCurrentInput(player.page);
    await woundsInput.evaluate((element) => {
      element.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
    player.mark('wounds-visible');
    await pause(player.page, 600);

    await woundsInput.fill(String(targetWounds));
    await pause(player.page, 500);

    const toggle = player.page.getByTestId('edit-mode-toggle');
    await toggle.click();
    const dialog = player.page.getByRole('alertdialog');
    const dialogOpened = await dialog
      .waitFor({ state: 'visible', timeout: 600 })
      .then(() => true)
      .catch(() => false);
    if (dialogOpened) {
      await dialog.getByRole('button', { name: /Save & Continue/ }).click();
    }
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    player.mark('sheet-saved');

    const p1Card = tv.page
      .getByTestId('display-party-card')
      .filter({ hasText: 'Mira Voss' });
    await expect(p1Card).toContainText(`${targetWounds}/${maxWounds}`, {
      timeout: 20_000,
    });
    tv.mark('tv-updated');

    const p1CardFlat = tvFlat.page
      .getByTestId('display-party-card')
      .filter({ hasText: 'Mira Voss' });
    await expect(p1CardFlat).toContainText(`${targetWounds}/${maxWounds}`, {
      timeout: 20_000,
    });
    tvFlat.mark('tv-flat-updated');

    await showCaption(tv.page, {
      role: 'TABLE TV',
      text: 'The TV follows the sheet',
    });
    await showCaption(tvFlat.page, {
      role: 'TABLE TV',
      text: 'The TV follows the sheet',
    });
    await pause(tv.page, 5000);

    await showCaption(tvFlat.page, {
      role: 'TABLE TV',
      text: 'Switch the TV view: flat → diorama',
    });
    tvFlat.mark('tv-flat-switch');
    await pause(tvFlat.page, 700);
    await tvFlat.page.getByTestId('display-view-diorama').click();
    await expect(
      tvFlat.page.getByTestId('display-view-diorama'),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(tvFlat.page.getByTestId('display-screen')).toHaveAttribute(
      'data-map-view',
      'diorama',
    );
    tvFlat.mark('tv-flat-diorama');
    await pause(tvFlat.page, 1000);
  } finally {
    const results = await Promise.allSettled([
      tv.finish(),
      tvFlat.finish(),
      player.finish(),
    ]);
    for (const result of results) {
      if (result.status === 'fulfilled') {
        saveClipVideo('07-live', CLIP_TITLES['07-live'], result.value);
      }
    }
    const failed = results.find((result) => result.status === 'rejected');
    if (failed && failed.status === 'rejected') {
      throw failed.reason;
    }
  }
});

test('99-outro — closing card', async ({ browser }) => {
  const clip = await openRoleContext(browser, {
    clipId: '99-outro',
    role: 'card',
    theme: 'dark',
    cursor: false,
  });
  try {
    await clip.page.setContent(outroCardHtml(), { waitUntil: 'load' });
    await clip.page.evaluate(() => document.fonts.ready);
    await saveCardStill(clip.page, 'outro.png');
    clip.mark('card');
    await pause(clip.page, 3200);
  } finally {
    const video = await clip.finish();
    saveClipVideo('99-outro', CLIP_TITLES['99-outro'], video);
  }
});
