import fs from 'node:fs/promises';
import path from 'node:path';

import { publishChange } from '@/lib/events';
import { logFailure } from '@/lib/log';
import {
  afterDataLock,
  getPartyDir,
  getPartyFile,
  getPartyTrashDir,
  invalidateCachedFile,
  movePath,
  writeJsonAtomic,
} from '@/lib/storage';
import { readRevisionField } from '@/lib/storage/shared';
import { createPartyTrashMeta } from '@/lib/trash';

import type { PartyRecordV1 } from './record';
import { listPartyRecords, updateParty } from './store';

/**
 * ─── LANDMARK: ACCOUNT DELETION CASCADE ────────────────────────────────────
 * Аккаунт уезжает в тень вместе со своими листами, но столы живут вне
 * `users/<uid>` и пережили бы удаление: остались бы столы без владельца и
 * членства с uid, для которого больше нет профиля. Поэтому удаление аккаунта
 * доводит состояние столов до консистентного:
 *
 *   • столы, где удалённый uid — владелец, уезжают в `.trash/parties` с
 *     меткой `reason: 'account_deleted'` (вернуть может только оператор);
 *   • в чужих столах удаляются членство uid и его гранты;
 *   • чужие владения и чужие гранты не трогаются.
 *
 * Функция вызывается ПОД уже взятым `withDataLock` (из удаления своего и
 * чужого аккаунта); повторный захват лока дал бы deadlock, поэтому правки
 * идут через `updateParty(..., { locked: true })`. Ошибка по одному столу
 * логируется и не отменяет удаление аккаунта: частичный каскад лучше, чем
 * «профиль уже в тени, а операция упала».
 */
interface PartyCascadeReport {
  /** Столы, перенесённые в `.trash/parties`. */
  trashed: string[];
  /** Чужие столы, из которых убрано членство удалённого uid. */
  updated: string[];
  errors: string[];
}

async function movePartyDirToTrash(
  party: PartyRecordV1,
): Promise<string | null> {
  const source = getPartyDir(party.id);
  const file = getPartyFile(party.id);
  if (!source || !file) return null;

  const trashDir = getPartyTrashDir();
  await fs.mkdir(trashDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let target = path.join(trashDir, `${party.id}-${stamp}`);
  try {
    await movePath(source, target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code !== 'EEXIST' && code !== 'ENOTEMPTY') throw error;
    target = path.join(
      trashDir,
      `${party.id}-${stamp}-${Math.random().toString(36).slice(2, 6)}`,
    );
    await movePath(source, target);
  }
  invalidateCachedFile(file);
  afterDataLock(() =>
    publishChange({ type: 'party', partyId: party.id, topics: [] }),
  );

  const meta = createPartyTrashMeta(party.id, {
    name: party.name,
    ownerUid: party.ownerUid,
    reason: 'account_deleted',
  });
  try {
    await writeJsonAtomic(path.join(target, 'meta.json'), meta);
  } catch (error) {
    // Каталог уже в тени: без метки очистка его не удалит, а оператор
    // разберёт вручную. Терять из-за метки уже перенесённый стол нельзя.
    logFailure('parties.trash.metadata.failed', error);
  }
  return target;
}

async function removeMemberFromParty(
  partyId: string,
  uid: string,
): Promise<boolean> {
  const saved = await updateParty(
    partyId,
    (current) => {
      const member = current.members.find((item) => item.uid === uid);
      // Владелец сюда не попадает: его столы уходят в корзину целиком.
      if (!member || current.ownerUid === uid) return null;
      const grants = current.grants.filter(
        (grant) => grant.memberId !== member.id,
      );
      const grantsChanged = grants.length !== current.grants.length;
      return {
        ...current,
        members: current.members.filter((item) => item.id !== member.id),
        grants,
        grantsRev: grantsChanged
          ? readRevisionField(current, 'grantsRev') + 1
          : current.grantsRev,
      };
    },
    { locked: true },
  );
  return saved !== null;
}

/**
 * Привести столы к состоянию «uid удалён». Вызывать только под `withDataLock`
 * после успешного переноса каталога аккаунта в тень.
 */
export async function cascadeDeletedAccountParties(
  uid: string,
): Promise<PartyCascadeReport> {
  const report: PartyCascadeReport = {
    trashed: [],
    updated: [],
    errors: [],
  };

  let parties: PartyRecordV1[];
  try {
    parties = await listPartyRecords();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`party list: ${message}`);
    logFailure('parties.cascade.list.failed', error);
    return report;
  }

  for (const party of parties) {
    try {
      if (party.ownerUid === uid) {
        if (await movePartyDirToTrash(party)) report.trashed.push(party.id);
        continue;
      }
      if (!party.members.some((member) => member.uid === uid)) continue;
      if (await removeMemberFromParty(party.id, uid)) {
        report.updated.push(party.id);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      report.errors.push(`party ${party.id}: ${message}`);
      logFailure('parties.cascade.failed', error, { partyId: party.id });
    }
  }

  return report;
}
