import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { normalizeCharacterRecord } from '@/lib/character-version';
import { newUid } from '@/lib/ids';
import { normalizePartyRecord } from '@/lib/parties/record';
import { normalizeSceneRecord } from '@/lib/scene';

import {
  chapterIdForFolder,
  makeDocsFile,
  makeInvitesFile,
  makeLegacySheet,
  makePartyV1,
  makeSceneV1,
  makeSceneV2,
  makeSharesFile,
  PARTY_ID,
  PARTY_SCENE_ID,
  plainSystem,
  rankSystem,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  setupUpgradeWorkspace,
  SHADOW_SUFFIX,
  upgradeArgs,
  writeJsonFile,
} from '@tests/support/data-upgrade-fixtures';
import { sha256 } from '@tests/support/hash';

/**
 * `.trash`-тени и корзины: `.trash/users/*` (профиль, листы, history-каталог
 * тени, meta.json не трогается), `.trash/parties/*` (стол, сцены, docs),
 * `users/<uid>/{archive,trash}` с маркером в истории аккаунта.
 */

const { workspace } = setupUpgradeWorkspace();
const args = (mode: '--apply' | '--dry-run', key = true) =>
  upgradeArgs(workspace.dataDir, mode, { key });

describe('.trash/parties: теневые столы', () => {
  it('стол v1 (сцена v1+v2, docs) конвертируется; meta.json не трогается', () => {
    const ownerUid = newUid();
    const shadowParty = path.join(
      workspace.dataDir,
      '.trash',
      'parties',
      `${PARTY_ID}-${SHADOW_SUFFIX}`,
    );
    writeJsonFile(
      path.join(shadowParty, 'party.json'),
      makePartyV1({
        ownerUid,
        invite: 'derived',
        display: 'random',
      }),
    );
    writeJsonFile(
      path.join(shadowParty, 'scenes', `${PARTY_SCENE_ID}.json`),
      makeSceneV1(),
    );
    writeJsonFile(
      path.join(shadowParty, 'scenes', `${SECOND_SCENE_ID}.json`),
      makeSceneV2(),
    );
    for (const name of ['notes.json', 'shared.json', 'journal.json']) {
      writeJsonFile(path.join(shadowParty, name), makeDocsFile());
    }
    writeJsonFile(path.join(shadowParty, 'invites.json'), makeInvitesFile());
    const meta = path.join(shadowParty, 'meta.json');
    writeJsonFile(meta, {
      version: 1,
      kind: 'party',
      partyId: PARTY_ID,
      deletedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-01-15T00:00:00.000Z',
    });
    const metaBefore = fs.readFileSync(meta, 'utf8');
    const rel = `.trash/parties/${PARTY_ID}-${SHADOW_SUFFIX}`;

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    expect(run.json.counts).toMatchObject({
      parties: { scanned: 1, changed: 1 },
      scenes: { scanned: 2, changed: 2 },
      docs: { checked: 3, unchanged: 3 },
      invites: { checked: 1, unchanged: 1 },
      historyMarkers: 0,
    });

    const party = readJsonFile<Record<string, any>>(
      path.join(shadowParty, 'party.json'),
    );
    expect(party.v).toBe(4);
    expect(party.rev).toBe(8);
    expect(party.initiative).toBeUndefined();
    expect(party.invite.hash).toBeTruthy();
    expect(party.display).toBeUndefined();
    expect(party.chapters).toHaveLength(1);
    expect(party.chapters[0]).toMatchObject({
      name: 'Подземелье',
      order: 0,
      id: chapterIdForFolder(PARTY_ID, 'Подземелье'),
    });
    expect(party.locations).toEqual([]);
    expect(normalizePartyRecord(party)).not.toBeNull();
    expect(fs.existsSync(path.join(shadowParty, 'party.json.bak'))).toBe(true);

    const sceneV1 = readJsonFile<Record<string, any>>(
      path.join(shadowParty, 'scenes', `${PARTY_SCENE_ID}.json`),
    );
    const sceneV2 = readJsonFile<Record<string, any>>(
      path.join(shadowParty, 'scenes', `${SECOND_SCENE_ID}.json`),
    );
    expect(sceneV1.v).toBe(11);
    expect(sceneV1.rev).toBe(4);
    expect(sceneV1.primitives[0].kind).toBe('polygon');
    expect(sceneV1.folder).toBeUndefined();
    expect(sceneV1.chapterId).toBeUndefined();
    expect(normalizeSceneRecord(sceneV1)?.v).toBe(11);
    expect(sceneV2.v).toBe(11);
    expect(sceneV2.rev).toBe(4);
    expect(sceneV2.initiative).toBeTruthy();
    expect(sceneV2.folder).toBeUndefined();
    expect(sceneV2.chapterId).toBe(chapterIdForFolder(PARTY_ID, 'Подземелье'));
    expect(normalizeSceneRecord(sceneV2)?.v).toBe(11);
    expect(
      fs.existsSync(
        path.join(shadowParty, 'scenes', `${PARTY_SCENE_ID}.json.bak`),
      ),
    ).toBe(true);

    // docs/invites не переписаны и не получили .bak; meta.json не тронут.
    for (const name of [
      'notes.json',
      'shared.json',
      'journal.json',
      'invites.json',
      'meta.json',
    ]) {
      expect(fs.existsSync(path.join(shadowParty, `${name}.bak`))).toBe(false);
    }
    expect(fs.readFileSync(meta, 'utf8')).toBe(metaBefore);
    expect(run.json.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: `${rel}/meta.json` }),
      ]),
    );
  });
});

describe('users/<uid>/{archive,trash}: корзина и архив аккаунта', () => {
  it('листы archive/trash конвертируются, .meta.json не трогается, маркер — в history аккаунта', () => {
    const uid = newUid();
    const system = plainSystem();
    writeJsonFile(path.join(workspace.dataDir, 'users', uid, 'user.json'), {
      schemaVersion: 9,
      uid,
      username: 'keeper',
      displayName: 'Keeper',
      passwordHash: sha256('pass'),
      role: 'user',
      isBlocked: false,
      emailOtpEnabled: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    writeJsonFile(
      path.join(workspace.dataDir, 'users', uid, 'archive', 'char-arch.json'),
      makeLegacySheet(system, { id: 'char-arch' }),
    );
    writeJsonFile(
      path.join(workspace.dataDir, 'users', uid, 'trash', 'char-trash.json'),
      makeLegacySheet(system, { id: 'char-trash' }),
    );
    const meta = path.join(
      workspace.dataDir,
      'users',
      uid,
      'trash',
      'char-trash.meta.json',
    );
    writeJsonFile(meta, {
      version: 1,
      kind: 'character',
      characterId: 'char-trash',
      deletedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-01-15T00:00:00.000Z',
    });
    const metaBefore = fs.readFileSync(meta, 'utf8');

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    expect(run.json.counts.characters).toMatchObject({
      scanned: 2,
      changed: 2,
    });
    expect(run.json.counts.historyMarkers).toBe(2);
    expect(run.json.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: `users/${uid}/trash/char-trash.meta.json`,
          reason: expect.stringContaining('метаданные'),
        }),
      ]),
    );

    for (const [bucket, id] of [
      ['archive', 'char-arch'],
      ['trash', 'char-trash'],
    ] as const) {
      const file = path.join(
        workspace.dataDir,
        'users',
        uid,
        bucket,
        `${id}.json`,
      );
      const stored = readJsonFile<Record<string, unknown>>(file);
      expect(stored.schemaVersion).toBe(system.targetVersion);
      expect(stored.gameSystem).toBeUndefined();
      expect(fs.existsSync(`${file}.bak`)).toBe(true);
      expect(
        fs.existsSync(
          path.join(workspace.dataDir, 'users', uid, 'history', `${id}.jsonl`),
        ),
      ).toBe(true);
    }
    expect(fs.readFileSync(meta, 'utf8')).toBe(metaBefore);
    expect(fs.existsSync(`${meta}.bak`)).toBe(false);
    expect(
      fs.existsSync(
        path.join(
          workspace.dataDir,
          'users',
          uid,
          'trash',
          'char-trash.json.bak',
        ),
      ),
    ).toBe(true);
  });

  it('аккаунт рангового листа и shares.json рядом: проходит сквозной обход', () => {
    const uid = newUid();
    const system = rankSystem();
    writeJsonFile(path.join(workspace.dataDir, 'users', uid, 'user.json'), {
      schemaVersion: 9,
      uid,
      username: 'keeper2',
      displayName: 'Keeper',
      passwordHash: sha256('pass'),
      role: 'user',
      isBlocked: false,
      emailOtpEnabled: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    writeJsonFile(
      path.join(
        workspace.dataDir,
        'users',
        uid,
        'characters',
        'char-rank.json',
      ),
      makeLegacySheet(system, { id: 'char-rank' }),
    );
    writeJsonFile(
      path.join(workspace.dataDir, 'shares.json'),
      makeSharesFile(uid, 'char-rank'),
    );
    const beforeShares = fs.readFileSync(
      path.join(workspace.dataDir, 'shares.json'),
      'utf8',
    );

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    expect(run.json.counts.shares).toMatchObject({ checked: 1, unchanged: 1 });
    expect(
      fs.readFileSync(path.join(workspace.dataDir, 'shares.json'), 'utf8'),
    ).toBe(beforeShares);
    const stored = readJsonFile<Record<string, unknown>>(
      path.join(
        workspace.dataDir,
        'users',
        uid,
        'characters',
        'char-rank.json',
      ),
    );
    expect(stored.schemaVersion).toBe(system.targetVersion);
    expect(normalizeCharacterRecord(stored).supported).toBe(true);
  });
});
