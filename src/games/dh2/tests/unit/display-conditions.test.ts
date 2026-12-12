import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newGrantId } from '@/lib/parties/ids';
import { createPartyScene, updatePartyScene } from '@/lib/parties/scenes';
import { readPartyRecord, updateParty } from '@/lib/parties/store';
import { saveCharacterToServer } from '@/lib/server-storage';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import {
  issueDisplayToken,
  requestDisplay,
} from '@tests/support/party-display-grants';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';

/**
 * ─── LANDMARK: DH2 DISPLAY CONDITIONS ─────────────────────────────────────
 * Критические раны DH2 не помещаются в пять бейджей: лишние уходят за «+N»,
 * а их имена — в `title` условия по контракту `partySummary`. Проверяется
 * весь путь до публичного payload: одна сессия D&D-стола здесь не нужна,
 * поэтому сценарий живёт в тестах редакции.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('DH2 на экране стола: title критических ран', () => {
  it('передаёт «+N» и полный перечень в title', async () => {
    const gm = await register('dh2-display-gm');
    const player = await register('dh2-display-player');
    const party = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
      systemId: 'dh2',
    });
    const names = [
      'Оглушение',
      'Кровотечение',
      'Ожог',
      'Перелом',
      'Шок',
      'Контузия',
    ];
    await saveCharacterToServer(
      gm.uid,
      makeCharacter('dh2', {
        id: 'char-dh-npc',
        name: 'Раненый',
        criticalConditions: names.map((name, index) => ({
          id: `critical-${index}`,
          name,
        })),
      }),
    );

    // Мастер добавляет своего NPC видимым игрокам: только так сводка раненого
    // попадает на экран.
    const fresh = (await readPartyRecord(party.id))!;
    const memberGm = fresh.members.find((member) => member.uid === gm.uid)!;
    await updateParty(party.id, (current) => ({
      ...current,
      grants: [
        ...current.grants,
        {
          id: newGrantId(),
          memberId: memberGm.id,
          characterId: 'char-dh-npc',
          mode: 'sheet' as const,
          permissions: { ...DEFAULT_SHARE_PERMISSIONS },
          kind: 'npc' as const,
          active: false,
          visibleToPlayers: true,
          updatedAt: new Date().toISOString(),
        },
      ],
      grantsRev: current.grantsRev + 1,
    }));

    const withGrants = (await readPartyRecord(party.id))!;
    const scene = await createPartyScene(withGrants, gm.uid, { name: 'Бой' });
    // `createPartyScene` двигает `scenesRev`: обновление сцены читает свежий
    // снимок, иначе PATCH упадёт на `rev_mismatch`.
    const afterScene = (await readPartyRecord(party.id))!;
    await updatePartyScene(
      afterScene,
      gm.uid,
      scene.id,
      {
        primitives: [],
        tokens: [
          {
            id: 'tk_AAAAAAAAAA',
            kind: 'enemy',
            label: 'Раненый',
            characterId: 'char-dh-npc',
            x: 2,
            y: 2,
            size: 1,
            visible: true,
            showHp: true,
          },
        ],
      },
      scene.rev,
    );

    const token = await issueDisplayToken(party.id, cookieFor(gm.uid).cookie);
    const response = await requestDisplay(token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      display: {
        scene: {
          tokens: Array<{
            id: string;
            conditions?: Array<{ id: string; title?: string }>;
          }>;
        } | null;
      };
    };
    const stageToken = body.display.scene!.tokens.find(
      (item) => item.id === 'tk_AAAAAAAAAA',
    )!;
    // Первые четыре раны видны бейджами, остальные — в title «+2».
    const overflow = stageToken.conditions?.find(
      (condition) => condition.id === 'critical-overflow',
    );
    expect(overflow?.title).toContain('Шок');
    expect(overflow?.title).toContain('Контузия');
  });
});
