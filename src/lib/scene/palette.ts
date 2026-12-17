/**
 * Палитра векторной карты — контент сцены, а не статус интерфейса.
 *
 * Карта намеренно не следует теме: `display.md` фиксирует, что светлая и
 * тёплая темы меняют панели вокруг, а сам «стол» остаётся нарисованным
 * камнем. Поэтому здесь абсолютные значения с явной пометкой `ui-kit: allow`
 * — так же, как палитра аватаров; токены темы сюда не подставляются.
 */

export const SCENE_PALETTE = {
  mapBase: '#202531', // ui-kit: allow — карта: тёмный камень
  paperBase: '#efe9db', // ui-kit: allow — карта: бумага
  grid: '#ffffff', // ui-kit: allow — карта: линия сетки
  gridOnPaper: '#6b5f45', // ui-kit: allow — карта: линия сетки на бумаге
  floor: '#3a4250', // ui-kit: allow — карта: пол
  wall: '#394152', // ui-kit: allow — карта: стена
  wallEdge: '#4d566c', // ui-kit: allow — карта: контур стены
  door: '#7a5f37', // ui-kit: allow — карта: дверь
  doorEdge: '#d4b07a', // ui-kit: allow — карта: контур двери
  water: '#2f5a65', // ui-kit: allow — карта: вода
  hazard: '#6b4a2a', // ui-kit: allow — карта: опасная зона
  decor: '#454b5a', // ui-kit: allow — карта: декор без роли поверхности
  hazardEdge: '#b0834b', // ui-kit: allow — карта: контур опасной зоны
  zoneLabel: '#c9a26e', // ui-kit: allow — карта: подпись зоны
  markerLabel: '#d4b07a', // ui-kit: allow — карта: метка
  turnRing: '#f2c94c', // ui-kit: allow — карта: кольцо активного хода
  hiddenMarker: '#c4b5fd', // ui-kit: allow — карта: маркер скрытого токена
  npc: '#2f7d5c', // ui-kit: allow — карта: союзник
  enemy: '#a8453f', // ui-kit: allow — карта: враг
  tokenText: '#ffffff', // ui-kit: allow — карта: инициалы токена
  tokenLabel: '#f5f2ea', // ui-kit: allow — карта: подпись токена
  tokenLabelHalo: '#202531', // ui-kit: allow — карта: обводка подписи
  hpTrack: '#00000066', // ui-kit: allow — карта: фон полосы HP
  hpHigh: '#3f8f5f', // ui-kit: allow — карта: HP в порядке
  hpMid: '#c08b2e', // ui-kit: allow — карта: HP ниже половины
  hpLow: '#a8453f', // ui-kit: allow — карта: HP на нуле
  auraCore: '#000000', // ui-kit: allow — карта: ядро ауры фокуса
  auraMid: '#8a8a8a', // ui-kit: allow — карта: середина ауры фокуса
  auraEdge: '#ffffff', // ui-kit: allow — карта: край ауры фокуса
  dioramaMask: '#ffffff', // ui-kit: allow — карта: белое поле маски диорамы
  portalLinkShadow: 'rgba(0, 0, 0, 0.45)', // ui-kit: allow — карта: тень стрелки перехода
  portalLinkEdge: 'rgba(255, 255, 255, 0.9)', // ui-kit: allow — карта: светлый кант маркера перехода
  portalArrowEdge: 'rgba(0, 0, 0, 0.35)', // ui-kit: allow — карта: контур наконечника стрелки
} as const;

/** Сколько пикселей вьюбокса приходится на одну клетку сетки. */
export const SCENE_CELL_PX = 40;
