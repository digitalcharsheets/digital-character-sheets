import type { PartyDocTag, PartyNoteView, PartySessionView } from './types';

/**
 * ─── LANDMARK: PARTY DOCS VIEWS ───────────────────────────────────────────
 * Представления документов стола (заметки/раздатки и сессии журнала) для
 * API-ответов. Вынесены из `docs.ts`, чтобы файл хранения и валидации не
 * разрастался сверх бюджета: здесь только сборка view-объектов и флаг
 * `includeVisibility`/`includeGmNotes` для allowlist игрока.
 */
export interface StoredNoteDoc {
  id: string;
  title: string;
  body: string;
  kind: 'note' | 'handout';
  tag?: PartyDocTag;
  visibility?: 'all' | string[];
  createdAt: string;
  updatedAt: string;
  rev: number;
}

export interface StoredSessionDoc {
  id: string;
  title: string;
  date: string;
  recap: string;
  gmNotes?: string;
  attendance: string[];
  xp?: number;
  loot?: string;
  updatedAt: string;
  rev: number;
}

export function noteView(
  doc: StoredNoteDoc,
  includeVisibility = true,
): PartyNoteView {
  return {
    id: doc.id,
    title: doc.title,
    body: doc.body,
    kind: doc.kind,
    ...(doc.tag === undefined ? {} : { tag: doc.tag }),
    ...(includeVisibility && doc.visibility !== undefined
      ? { visibility: doc.visibility }
      : {}),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    rev: doc.rev,
  };
}

export function sessionView(
  doc: StoredSessionDoc,
  includeGmNotes: boolean,
): PartySessionView {
  return {
    id: doc.id,
    title: doc.title,
    date: doc.date,
    recap: doc.recap,
    ...(includeGmNotes && doc.gmNotes !== undefined
      ? { gmNotes: doc.gmNotes }
      : {}),
    attendance: [...doc.attendance],
    ...(doc.xp === undefined ? {} : { xp: doc.xp }),
    ...(doc.loot === undefined ? {} : { loot: doc.loot }),
    updatedAt: doc.updatedAt,
    rev: doc.rev,
  };
}
