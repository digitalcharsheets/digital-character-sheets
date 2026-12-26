import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { updateUserByAdmin } from '@/lib/admin';
import {
  archiveCharacterFromServer,
  deleteCharacterFromServer,
  getCharacterFromServer,
  restoreCharacterFromTrash,
  saveCharacterToServer,
  trashCharacterFromServer,
  unarchiveCharacterFromServer,
  updateCharacterOnServer,
} from '@/lib/characters';
import { updateUserProfile } from '@/lib/identity';

import { makeCharacter, useTempDataDir } from '@tests/support';
import { seedAdmin, seedUser } from '@tests/support/admin-flows';
import {
  activeSseConnections,
  expectDisplayGoneAndClosed,
  expectDisplayReady,
  expectSseChanged,
  nextEventWithin,
  setupDisplaySseWithGrants,
} from '@tests/support/display-sse';
import { requestDisplay } from '@tests/support/party-display-grants';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';

interface DisplayPayload {
  display: {
    partyCards: Array<{
      characterId: string;
      memberName: string;
      vitals: Array<{ id: string; value: string }>;
    }>;
  };
}

let fixture: Awaited<ReturnType<typeof setupDisplaySseWithGrants>>;

beforeEach(async () => {
  fixture = await setupDisplaySseWithGrants(
    'display-sse-sources',
    useTempDataDir(),
  );
});

afterEach(async () => {
  await fixture.cleanup();
});

async function readPayload(): Promise<DisplayPayload> {
  const response = await requestDisplay(fixture.token);
  expect(response.status).toBe(200);
  return (await response.json()) as DisplayPayload;
}

function card(payload: DisplayPayload, characterId: string) {
  return payload.display.partyCards.find(
    (candidate) => candidate.characterId === characterId,
  );
}

describe('SSE: лист и профиль', () => {
  it('изменение HP и имени участника дают changed и обновляют витрину', async () => {
    const stream = await fixture.open();
    await expectDisplayReady(stream.probe);
    const player = fixture.setup.playerA;

    const sheet = await getCharacterFromServer(player.uid, 'char-a');
    expect(sheet).not.toBeNull();
    const hitPoints = (
      sheet as { hitPoints?: { current: number; max: number } }
    ).hitPoints;
    expect(hitPoints).toBeDefined();

    const updated = await updateCharacterOnServer(player.uid, 'char-a', {
      hitPoints: { current: 1, max: hitPoints!.max },
    });
    expect(updated).not.toBeNull();
    await expectSseChanged(stream.probe);
    expect(
      card(await readPayload(), 'char-a')?.vitals.find(
        (vital) => vital.id === 'hp',
      )?.value,
    ).toBe(`1/${hitPoints!.max}`);

    const renamed = await updateUserProfile(
      player.uid,
      player.username,
      'Кай Новый',
    );
    expect(renamed.success).toBe(true);
    await expectSseChanged(stream.probe);
    expect(card(await readPayload(), 'char-a')?.memberName).toBe('Кай Новый');
  });

  it('чужой профиль и чужой лист не будят поток', async () => {
    const stream = await fixture.open();
    await expectDisplayReady(stream.probe);

    const outsider = await seedUser('sse-outsider');
    await saveCharacterToServer(
      outsider.uid,
      makeCharacter(PARTY_TEST_SYSTEM, {
        id: 'char-outsider',
        name: 'Чужой лист',
      }),
    );
    const renamed = await updateUserProfile(
      outsider.uid,
      outsider.username,
      'Чужой игрок',
    );
    expect(renamed.success).toBe(true);

    expect(await nextEventWithin(stream.probe!, 250)).toBeNull();
    expect(activeSseConnections()).toBe(0);
  });

  it('блокировка владельца закрывает поток с gone', async () => {
    const stream = await fixture.open();
    await expectDisplayReady(stream.probe);
    const admin = await seedAdmin('sse-admin');
    const blocked = await updateUserByAdmin(admin.uid, fixture.setup.gm.uid, {
      isBlocked: true,
    });
    expect(blocked.success).toBe(true);
    await expectDisplayGoneAndClosed(stream.probe);
  });

  it('создание, архив, возврат, корзина и восстановление листа дают changed', async () => {
    const stream = await fixture.open();
    await expectDisplayReady(stream.probe);
    const player = fixture.setup.playerA;

    await saveCharacterToServer(
      player.uid,
      makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-new', name: 'Новый лист' }),
    );
    await expectSseChanged(stream.probe);

    await archiveCharacterFromServer(player.uid, 'char-a');
    await expectSseChanged(stream.probe);
    await unarchiveCharacterFromServer(player.uid, 'char-a');
    await expectSseChanged(stream.probe);
    await trashCharacterFromServer(player.uid, 'char-a');
    await expectSseChanged(stream.probe);
    await restoreCharacterFromTrash(player.uid, 'char-a');
    await expectSseChanged(stream.probe);

    expect(await deleteCharacterFromServer(player.uid, 'char-a')).toBe(true);
    await expectSseChanged(stream.probe);
  });
});
