import { expect, test } from '@playwright/test';

import {
  openApp,
  openRoleContext,
  pause,
  saveClipVideo,
  showCaption,
} from './actors';
import { joinPlayerWithSheet, selfMemberId } from './party-data';
import {
  applyDemoSceneContent,
  ensureActiveScene,
  issueDisplayToken,
} from './scene-data';
import { readDemoState, updateDemoState } from './state';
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
