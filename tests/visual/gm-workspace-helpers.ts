import { test, type BrowserContext, type Page } from '@playwright/test';

import { runSceneList } from './gm-run-helpers';
import { getRunParty, prepare } from './helpers';

export async function workspaceHall(page: Page, context: BrowserContext) {
  const run = getRunParty();
  test.skip(!run, 'нет посеянного стола ведения (нужен data-dir)');
  const partyId = run!.id;
  await prepare(context, { account: 'run', language: 'en' });
  const scenes = await runSceneList(page, partyId);
  const hall = scenes.scenes.find((s) => s.name === 'Hall of the drowned');
  test.skip(!hall, 'нет сцены зала');
  return { partyId, scenes, hall: hall! };
}

/** Удалить оставшиеся после сбоя главы вместе с их сценами и локациями. */
export async function cleanupChapters(
  page: Page,
  partyId: string,
  names: readonly string[],
): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await page.request.get(`/api/parties/${partyId}/scenes`);
    if (!response.ok()) return;
    const body = (await response.json()) as {
      chapters?: Array<{ id: string; name: string }>;
      locations?: Array<{ id: string; chapterId: string }>;
      scenes?: Array<{ id: string; chapterId?: string; locationId?: string }>;
      scenesRev?: number;
    };
    const chapter = body.chapters?.find((item) => names.includes(item.name));
    if (!chapter) return;
    const headers = { 'If-Match': `"${body.scenesRev ?? 0}"` };
    const location = body.locations?.find(
      (item) => item.chapterId === chapter.id,
    );
    if (location) {
      await page.request.delete(
        `/api/parties/${partyId}/locations/${location.id}`,
        { headers },
      );
      continue;
    }
    const scene = body.scenes?.find((item) => item.chapterId === chapter.id);
    if (scene) {
      await page.request.delete(`/api/parties/${partyId}/scenes/${scene.id}`);
      continue;
    }
    await page.request.delete(
      `/api/parties/${partyId}/chapters/${chapter.id}`,
      { headers },
    );
  }
}
