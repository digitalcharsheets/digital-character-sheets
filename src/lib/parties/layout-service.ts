/**
 * ─── LANDMARK: PARTY LAYOUT SERVICE ───────────────────────────────────────
 * Публичный вход сервиса глав, локаций и расстановки сцен. Реализация
 * разделена на `layout-service-core.ts` (инфраструктура) и
 * `layout-service-ops.ts` (операции), чтобы каждый файл оставался
 * обозримым; снаружи импортируют только этот модуль.
 */

export * from './layout-service-ops';
export type {
  ChapterMutationResult,
  ChaptersResult,
  DeleteChapterResult,
  DeleteLocationResult,
  LayoutMutationOptions,
  LocationMutationResult,
  LocationsResult,
  PartyLayoutView,
  PlaceSceneResult,
  PlaceSceneTarget,
} from './layout-service-core';
