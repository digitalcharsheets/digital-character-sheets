/**
 * Ошибки сервиса сцен: HTTP-статус и машинный `reason`. Живут отдельно,
 * чтобы валидатор и сервис не зависели друг от друга циклически.
 */

export type PartySceneReason =
  | 'invalid_payload'
  | 'invalid_id'
  | 'not_found'
  | 'gm_required'
  | 'party_archived'
  | 'quota_exceeded'
  | 'rev_mismatch'
  | 'layout_conflict'
  | 'broken_reference'
  | 'chapter_not_empty';

export class PartySceneError extends Error {
  readonly status: 400 | 403 | 404 | 409;
  readonly reason: PartySceneReason;
  readonly extra?: Record<string, unknown>;

  constructor(
    status: 400 | 403 | 404 | 409,
    reason: PartySceneReason,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PartySceneError';
    this.status = status;
    this.reason = reason;
    this.extra = extra;
  }
}
