import { getPartyJournalFile, getPartySharedFile } from '@/lib/storage';

import {
  assertJournalReadable,
  assertSharedReadable,
  docFileSignature,
} from './docs';
import type { PartyMemberRecord, PartyRecordV1 } from './record';

/**
 * Дешёвые подписи входов списков документов для раннего 304. Права
 * проверяются здесь до тяжёлого чтения файла: игрок с выключенными
 * раздатками/журналом получает прежний 403, а не 304 по чужому ETag.
 * Роль и memberId входят в подпись, потому что gmNotes/visibility зависят от
 * зрителя; подпись файла меняется при внешней правке и после записи.
 */
export async function sharedListSignature(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): Promise<string> {
  assertSharedReadable(party, member);
  return [
    'shared',
    party.id,
    member.role,
    member.id,
    party.settings.playersSeeHandouts ? '1' : '0',
    await docFileSignature(getPartySharedFile(party.id)),
  ].join('\u0000');
}

export async function journalListSignature(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): Promise<string> {
  assertJournalReadable(party, member);
  return [
    'journal',
    party.id,
    member.role,
    member.id,
    party.settings.playersSeeJournal ? '1' : '0',
    await docFileSignature(getPartyJournalFile(party.id)),
  ].join('\u0000');
}
