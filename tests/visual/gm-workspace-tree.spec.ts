import { expect, test } from '@playwright/test';

import { cleanupChapters, workspaceHall } from './gm-workspace-helpers';
import { openApp } from './helpers';

test.describe('мастерская: дерево', () => {
  test(
    'desktop: глава и локация создаются, переименовываются и удаляются из дерева',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await workspaceHall(page, context);
      const name = `Workspace QA ${Date.now()}`;
      const renamed = `${name} renamed`;
      await openApp(page, `/tables/${partyId}/gm?mode=edit`);
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      try {
        await page.getByTestId('gm-run-scene-create-chapter').click();
        await page.locator('#layout-name-input').fill(name);
        await page.getByRole('button', { name: 'Create chapter' }).click();
        await expect(
          page
            .getByTestId('gm-run-scene-chapter-toggle')
            .filter({ hasText: name }),
        ).toBeVisible();

        await page
          .getByTestId('gm-run-scene-chapter-toggle')
          .filter({ hasText: name })
          .click({ button: 'right' });
        await expect(page.getByTestId('gm-workspace-tree-menu')).toBeVisible();
        await page.getByTestId('gm-workspace-tree-menu-rename-chapter').click();
        await page.locator('#layout-name-input').fill(renamed);
        await page.getByRole('button', { name: 'Save' }).click();
        await expect(
          page
            .getByTestId('gm-run-scene-chapter-toggle')
            .filter({ hasText: renamed }),
        ).toBeVisible();

        await page
          .getByTestId('gm-run-scene-chapter-toggle')
          .filter({ hasText: renamed })
          .click({ button: 'right' });
        await page.getByTestId('gm-workspace-tree-menu-new-location').click();
        await page.locator('#location-name').fill(`${name} location`);
        await page.getByTestId('location-dialog-submit').click();
        await page
          .getByTestId('gm-run-scene-chapter-toggle')
          .filter({ hasText: renamed })
          .click();
        await expect(
          page
            .getByTestId('gm-run-scene-group-toggle')
            .filter({ hasText: `${name} location` }),
        ).toBeVisible();

        await page
          .getByTestId('gm-run-scene-group-toggle')
          .filter({ hasText: `${name} location` })
          .click({ button: 'right' });
        await page.getByTestId('gm-workspace-tree-menu-edit-location').click();
        await page.locator('#location-name').fill(`${name} location 2`);
        await page.getByTestId('location-dialog-submit').click();
        await expect(
          page
            .getByTestId('gm-run-scene-group-toggle')
            .filter({ hasText: `${name} location 2` }),
        ).toBeVisible();

        await page
          .getByTestId('gm-run-scene-group-toggle')
          .filter({ hasText: `${name} location 2` })
          .click({ button: 'right' });
        await page
          .getByTestId('gm-workspace-tree-menu-delete-location')
          .click();
        await expect(page.getByTestId('delete-location-dialog')).toBeVisible();
        await page.getByRole('button', { name: 'Delete' }).click();
        await expect(
          page
            .getByTestId('gm-run-scene-group-toggle')
            .filter({ hasText: `${name} location 2` }),
        ).toHaveCount(0);

        await page
          .getByTestId('gm-run-scene-chapter-toggle')
          .filter({ hasText: renamed })
          .click({ button: 'right' });
        await page.getByTestId('gm-workspace-tree-menu-delete-chapter').click();
        await expect(page.getByTestId('delete-chapter-dialog')).toBeVisible();
        await page.getByRole('button', { name: 'Delete' }).click();
        await expect(
          page
            .getByTestId('gm-run-scene-chapter-toggle')
            .filter({ hasText: renamed }),
        ).toHaveCount(0);
      } finally {
        await cleanupChapters(page, partyId, [name, renamed]);
      }
    },
  );

  test(
    'desktop: сцена создаётся из шаблона, переименовывается, дублируется и удаляется',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await workspaceHall(page, context);
      const chapterName = `Workspace QA scene chapter ${Date.now()}`;
      const sceneName = `${chapterName} scene`;
      const renamed = `${sceneName} 2`;
      const copyName = `${renamed} (copy)`;
      await openApp(page, `/tables/${partyId}/gm?mode=edit`);
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      try {
        await page.getByTestId('gm-run-scene-create-chapter').click();
        await page.locator('#layout-name-input').fill(chapterName);
        await page.getByRole('button', { name: 'Create chapter' }).click();
        const chapterToggle = page
          .getByTestId('gm-run-scene-chapter-toggle')
          .filter({ hasText: chapterName });
        await expect(chapterToggle).toBeVisible();

        await chapterToggle.click({ button: 'right' });
        await page.getByTestId('gm-workspace-tree-menu-new-scene').click();
        await expect(page.getByTestId('scene-create-dialog')).toBeVisible();
        await page.getByTestId('scene-template-room').click();
        await page.locator('#new-scene-name').fill(sceneName);
        await page.getByTestId('scene-create-submit').click();
        const sceneItem = page
          .getByTestId('gm-run-scene-item')
          .filter({ hasText: sceneName });
        await expect(sceneItem).toBeVisible();

        await sceneItem.click({ button: 'right' });
        await page.getByTestId('gm-workspace-tree-menu-rename-scene').click();
        await page.locator('#layout-name-input').fill(renamed);
        await page.getByRole('button', { name: 'Save' }).click();
        const renamedItem = page
          .getByTestId('gm-run-scene-item')
          .filter({ hasText: renamed });
        await expect(renamedItem).toBeVisible();

        await renamedItem.click({ button: 'right' });
        await page
          .getByTestId('gm-workspace-tree-menu-duplicate-scene')
          .click();
        const copyItem = page
          .getByTestId('gm-run-scene-item')
          .filter({ hasText: copyName });
        await expect(copyItem).toBeVisible();

        const labels = async () =>
          (await page.getByTestId('gm-run-scene-item').allTextContents()).map(
            (value) => value.trim(),
          );
        const before = await labels();
        const originalAt = before.indexOf(renamed);
        const copyAt = before.indexOf(copyName);
        const moveUp = copyAt > originalAt;
        await copyItem.click({ button: 'right' });
        await page
          .getByTestId(
            moveUp
              ? 'gm-workspace-tree-menu-scene-up'
              : 'gm-workspace-tree-menu-scene-down',
          )
          .click();
        await expect
          .poll(async () => {
            const after = await labels();
            return moveUp
              ? after.indexOf(copyName) < after.indexOf(renamed)
              : after.indexOf(copyName) > after.indexOf(renamed);
          })
          .toBe(true);

        await copyItem.click({ button: 'right' });
        await page.getByTestId('gm-workspace-tree-menu-delete-scene').click();
        await expect(page.getByTestId('delete-scene-dialog')).toBeVisible();
        await page.getByRole('button', { name: 'Delete' }).click();
        await expect(copyItem).toHaveCount(0);

        await renamedItem.click({ button: 'right' });
        await page.getByTestId('gm-workspace-tree-menu-delete-scene').click();
        await expect(page.getByTestId('delete-scene-dialog')).toBeVisible();
        await page.getByRole('button', { name: 'Delete' }).click();
        await expect(renamedItem).toHaveCount(0);

        await chapterToggle.click({ button: 'right' });
        await page.getByTestId('gm-workspace-tree-menu-delete-chapter').click();
        await expect(page.getByTestId('delete-chapter-dialog')).toBeVisible();
        await page.getByRole('button', { name: 'Delete' }).click();
        await expect(chapterToggle).toHaveCount(0);
      } finally {
        await cleanupChapters(page, partyId, [chapterName]);
      }
    },
  );
});
