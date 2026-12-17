/**
 * Лимиты сцен — чистый модуль: их читает и сервер, и клиентский редактор.
 * Числа ограничивают не «красоту», а размер JSON: сцена остаётся обозримой
 * для бэкапа, ТВ-опроса и валидации.
 */
export const SCENE_LIMITS = {
  /** Сцен на один стол. Активная — одна, остальные ждут переключения. */
  scenesPerParty: 200,
  /** Глав (объектов-контейнеров) на стол. */
  chaptersPerParty: 50,
  /** Локаций на стол. */
  locationsPerParty: 30,
  /** Сцен в одной локации: обзор не должен разрастаться. */
  scenesPerLocation: 20,
  /** Холст локации в клетках: 8…480; пресеты — 48×32 и 72×48. */
  locationCanvasMin: 8,
  locationCanvasMax: 480,
  /** Название главы/локации. */
  chapterNameChars: 80,
  locationNameChars: 80,
  /** Примитивов (фигуры и метки) в сцене. */
  primitivesPerScene: 300,
  /** Токенов (PC/NPC/враг) в сцене. */
  tokensPerScene: 64,
  /** Переходов (порталов) в сцене: больше — обзор переходов не помещается. */
  portalsPerScene: 20,
  /** Точек в контуре одного полигона/линии/кривой (опорных у path). */
  pointsPerPrimitive: 64,
  /** Меньше двух точек — не линия и не полигон. */
  minPointsPerPrimitive: 2,
  /** Замкнутый контур (полигон, дырка, closed path) — минимум три точки. */
  minPointsPerClosedPrimitive: 3,
  /** Сумма точек всех контуров: ограничивает файл и рендер. */
  totalPointsPerScene: 600,
  /** Название сцены, подпись зоны и метка токена. */
  nameChars: 80,
  labelChars: 80,
  /** Сетка: 4…24 колонок и 4…24 строк (по умолчанию сцена 24×16). */
  gridMinCols: 4,
  gridMaxCols: 24,
  gridMinRows: 4,
  gridMaxRows: 24,
  /** Размер клетки в единицах `unit` (5 футов, 2 метра). */
  cellSizeMin: 1,
  cellSizeMax: 100,
  /** Прозрачность: 0.05…1. */
  opacityMin: 0.05,
  opacityMax: 1,
  /** Размер текста метки: 0.5…3. */
  labelSizeMin: 0.5,
  labelSizeMax: 3,
  /** Интервал пунктира: 1…10 толщин линии. */
  dashSpacingMin: 1,
  dashSpacingMax: 10,
  /** Толщина линии в клетках: 0.1…2; редактор шагает по 0.05. */
  strokeWidthMin: 0.1,
  strokeWidthMax: 2,
  /** Ручные виталии токена: 0…9999, максимум ≥ 1. */
  manualVitalsMax: 9999,
  /** Байты файла одной сцены. */
  sceneFileBytes: 1024 * 1024,
} as const;
