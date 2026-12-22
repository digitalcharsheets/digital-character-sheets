import { dioramaObjects } from './diorama';
import {
  parseSceneExportViewBox,
  resolveSceneExportTitle,
  SCENE_EXPORT_FONT_FAMILY,
  SceneExportError,
  type SceneExportView,
  type SceneExportViewBox,
} from './export-plan';
import { SCENE_CELL_PX } from './palette';
import type { SceneRenderModel } from './render-model';
import { skewViewBox } from './skew';

/**
 * ─── LANDMARK: SCENE EXPORT SVG ───────────────────────────────────────────
 * Standalone-SVG для экспорта сцены (G5.2): чистая DOM-операция без React,
 * Canvas и сети. На вход — уже отрендеренный `SceneSvg`/`DioramaSvg`
 * (элемент или разметка) и `SceneRenderModel`; на выход — самодостаточный
 * XML-документ. Так фон, сетка, фактуры, подписи, HP и стопка токенов
 * совпадают с экраном, а не собираются заново вторым рендерером.
 *
 * Что делает:
 *  - `xmlns`, `width`/`height` из `viewBox`, `viewBox`, `<title>`,
 *    `role="img"`/`aria-label`, системный `font-family` (Inter/Manrope,
 *    если установлены, иначе sans-serif);
 *  - вырезает скрытые GM-токены (`visible: false`) и их подписи/выноски,
 *    чужие/неизвестные id токенов; HP у `showHp: false` снимается
 *    принудительно (HP рисует рендер, `presentation.hp` даёт адаптер);
 *  - вырезает редакторские артефакты (рамки выделения, оверлей
 *    трансформации, призраки, маркеры скрытости, аура-маску) и
 *    нормализует перекрытия: возвращает базовую opacity токенов и стен
 *    диорамы, снимает `mask`/cutaway;
 *  - вычищает `script`/`foreignObject`/`image`/`use`/`a`, внешние
 *    `href`/`src`/`url(...)` и обработчики `on*`.
 *
 * DOM-элемент/строка не мутируются: работаем с XML-копией. Для одинакового
 * результата из строки и из элемента атрибуты корня ставятся в фиксированном
 * порядке, а `xmlns` выводит сам XMLSerializer (корень в SVG-namespace).
 * Рендер должен быть «чистым» (без hover/выделения): тогда экспорт совпадает
 * с экраном; артефакты выделения и фокус-аура чистятся и здесь.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

/** Теги, которых не может быть в standalone-экспорте (нижний регистр). */
const FORBIDDEN_TAGS = new Set([
  'a',
  'audio',
  'base',
  'button',
  'canvas',
  'embed',
  'foreignobject',
  'form',
  'iframe',
  'image',
  'input',
  'link',
  'meta',
  'object',
  'script',
  'select',
  'style',
  'textarea',
  'use',
  'video',
]);

/** Атрибуты-ссылки/действия: вычищаются целиком (внешних ссылок не нужно). */
const FORBIDDEN_ATTRS = new Set([
  'action',
  'background',
  'formaction',
  'href',
  'poster',
  'src',
  'srcset',
  'xlink:href',
  'xml:base',
]);

/** Опасные схемы в значениях; `url(#id)` при этом разрешён. */
const UNSAFE_URI_RE = /(?:javascript|vbscript|data)\s*:/i;
const EXTERNAL_URL_RE = /url\(\s*['"]?\s*(?!#)/i;
const EXPRESSION_RE = /expression\s*\(/i;

/** Элементы редакторского оверлея/призраков, которых нет в чистом экспорте. */
const EDITOR_ARTIFACT_SELECTORS = [
  '[data-testid="primitive-selection"]',
  '[data-testid="token-selection"]',
  '[data-testid="scene-transform-overlay"]',
  '[data-testid="scene-shape-editor"]',
  '[data-testid="token-hidden-marker"]',
  '[data-testid="token-ghost"]',
  '[data-testid="diorama-token-ghost"]',
  '[data-testid="diorama-aura-mask"]',
  '[data-testid="diorama-aura-gradient"]',
  '[data-ghost-token-id]',
  '[data-label-editor]',
  '[data-shape-editor]',
  'g[data-layer="ghosts"]',
];

/** Транзиентные атрибуты фокуса/перекрытий/среза стен — в файл не идут. */
const TRANSIENT_ATTRS = [
  'data-focused',
  'data-dimmed',
  'data-overlap',
  'data-occluded',
  'data-ghost-reason',
  'data-cutaway',
  'data-cutaway-kind',
  'data-aura',
  'data-aura-for',
  'data-fit',
  'data-occlusion-mode',
  'data-focused-token-ids',
  'data-aura-focus-ids',
  'data-label-moved',
];

/** Вход standalone-SVG: модель, вид и уже отрендеренный SVG. */
export interface StandaloneSvgInput {
  /** Модель, по которой отрендерен SVG: имя, токены, сетка, фон. */
  scene: SceneRenderModel;
  view: SceneExportView;
  /** Отрендеренный SVG: элемент из DOM или разметка (`renderToStaticMarkup`). */
  svg: SVGSVGElement | string;
  /** Явный заголовок вместо имени сцены. */
  title?: string;
}

export interface StandaloneSvgResult {
  /** Самодостаточный XML-документ с `<?xml …?>` и `xmlns`. */
  markup: string;
  width: number;
  height: number;
  viewBox: SceneExportViewBox;
  title: string;
  hiddenTokenIds: string[];
}

interface ResolvedDom {
  htmlDocument: Document | undefined;
  parser: DOMParser;
  serializer: XMLSerializer;
}

/** Глобальные DOM API браузера/jsdom; вне DOM — `dom-unavailable`. */
function resolveDom(): ResolvedDom {
  const htmlDocument =
    typeof document !== 'undefined' ? (document as Document) : undefined;
  const view = htmlDocument?.defaultView;
  const ParserCtor =
    view?.DOMParser ??
    (typeof DOMParser !== 'undefined' ? DOMParser : undefined);
  const SerializerCtor =
    view?.XMLSerializer ??
    (typeof XMLSerializer !== 'undefined' ? XMLSerializer : undefined);
  if (!ParserCtor || !SerializerCtor) {
    throw new SceneExportError(
      'dom-unavailable',
      'DOMParser/XMLSerializer недоступны: экспорт SVG возможен только в браузере',
    );
  }
  return {
    htmlDocument,
    parser: new ParserCtor(),
    serializer: new SerializerCtor(),
  };
}

function isParserError(doc: Document): boolean {
  if (doc.documentElement?.localName === 'parsererror') return true;
  return doc.querySelector('parsererror') !== null;
}

function removeElement(element: Element): void {
  element.parentNode?.removeChild(element);
}

/** Разобрать вход в XML-документ с корнем `<svg>` в SVG-пространстве имён. */
function parseSvgRoot(svg: SVGSVGElement | string, dom: ResolvedDom): Element {
  const { parser, serializer, htmlDocument } = dom;
  let xmlDocument: Document;
  if (typeof svg === 'string') {
    const markup = svg.trim();
    if (markup === '') {
      throw new SceneExportError('invalid-svg', 'передан пустой SVG');
    }
    xmlDocument = parser.parseFromString(markup, 'image/svg+xml');
    if (isParserError(xmlDocument) || !xmlDocument.documentElement) {
      // Разметка из HTML-сериализатора может содержать HTML-сущности или
      // не-XML-форму: пробуем HTML-разбор и повторный XML-разбор.
      if (!htmlDocument) {
        throw new SceneExportError(
          'invalid-svg',
          'SVG не является валидным XML',
        );
      }
      const holder = htmlDocument.createElement('div');
      holder.innerHTML = markup;
      const element = holder.querySelector('svg');
      if (!element) {
        throw new SceneExportError(
          'invalid-svg',
          'в переданной разметке нет <svg>',
        );
      }
      const serialized = serializer.serializeToString(element);
      xmlDocument = parser.parseFromString(serialized, 'image/svg+xml');
      if (isParserError(xmlDocument) || !xmlDocument.documentElement) {
        throw new SceneExportError(
          'invalid-svg',
          'SVG не является валидным XML',
        );
      }
    }
  } else if (
    svg !== null &&
    typeof svg === 'object' &&
    (svg as Node).nodeType === 1 &&
    (svg as Element).localName === 'svg'
  ) {
    const serialized = serializer.serializeToString(svg);
    xmlDocument = parser.parseFromString(serialized, 'image/svg+xml');
    if (isParserError(xmlDocument) || !xmlDocument.documentElement) {
      throw new SceneExportError(
        'invalid-svg',
        'SVG-элемент не сериализуется в XML',
      );
    }
  } else {
    throw new SceneExportError(
      'invalid-svg',
      'ожидается <svg> или его разметка',
    );
  }
  let root = xmlDocument.documentElement;
  if (!root || root.localName !== 'svg') {
    throw new SceneExportError('invalid-svg', 'корневой элемент не <svg>');
  }
  // Чужое пространство (XHTML и т.п.) — отказ. XML без xmlns парсер отдаёт
  // без namespace: добавляем xmlns и перечитываем, чтобы корень и потомки
  // получили SVG-ns, а XMLSerializer вывел xmlns один раз в начале (тогда
  // разметка из строки и из DOM-элемента совпадает байт-в-байт).
  if (root.namespaceURI && root.namespaceURI !== SVG_NS) {
    throw new SceneExportError(
      'invalid-svg',
      'корень SVG в чужом пространстве имён',
    );
  }
  if (root.namespaceURI !== SVG_NS) {
    root.setAttribute('xmlns', SVG_NS);
    const normalized = parser.parseFromString(
      serializer.serializeToString(root),
      'image/svg+xml',
    );
    if (
      isParserError(normalized) ||
      !normalized.documentElement ||
      normalized.documentElement.localName !== 'svg' ||
      normalized.documentElement.namespaceURI !== SVG_NS
    ) {
      throw new SceneExportError(
        'invalid-svg',
        'SVG не нормализуется в пространство имён',
      );
    }
    root = normalized.documentElement;
  }
  return root;
}

function attrNameTooDangerous(name: string, value: string): boolean {
  const lower = name.toLowerCase();
  if (lower === 'xmlns' || lower.startsWith('xmlns:')) return false;
  if (lower === 'class' || lower.startsWith('on')) return true;
  if (FORBIDDEN_ATTRS.has(lower)) return true;
  if (UNSAFE_URI_RE.test(value) || EXPRESSION_RE.test(value)) return true;
  if (EXTERNAL_URL_RE.test(value)) return true;
  return false;
}

/**
 * Вычистить дерево: запрещённые теги и атрибуты, обработчики, внешние URL,
 * классы приложения. Вызывается до добавления собственных атрибутов корня,
 * чтобы не задеть их.
 */
function sanitizeTree(root: Element): void {
  const all = [root, ...Array.from(root.querySelectorAll('*'))];
  for (const element of all) {
    if (
      element !== root &&
      FORBIDDEN_TAGS.has(element.localName.toLowerCase())
    ) {
      removeElement(element);
    }
  }
  for (const element of all) {
    if (!element.parentNode && element !== root) continue;
    for (const attribute of Array.from(element.attributes)) {
      if (attrNameTooDangerous(attribute.name, attribute.value)) {
        element.removeAttribute(attribute.name);
      }
    }
  }
}

function formatNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return String(normalized);
}

function numericDimension(value: string | null): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * `viewBox` из корня; если его нет — из числовых `width`/`height`, а для
 * flat/skew — из сетки сцены. Для диорамы без viewBox размер неизвестен:
 * `invalid-svg` (её проекция задаёт кадр, а не сетка).
 */
function resolveViewBox(
  root: Element,
  view: SceneExportView,
  scene: SceneRenderModel,
): SceneExportViewBox {
  const parsed = parseSceneExportViewBox(root.getAttribute('viewBox'));
  if (parsed) return parsed;
  const width = numericDimension(root.getAttribute('width'));
  const height = numericDimension(root.getAttribute('height'));
  if (width !== null && height !== null) {
    return { x: 0, y: 0, width, height };
  }
  if (view === 'diorama') {
    throw new SceneExportError(
      'invalid-svg',
      'у диорамы нет viewBox: передайте отрендеренный DioramaSvg',
    );
  }
  const mapWidth = scene.grid.cols * SCENE_CELL_PX;
  const mapHeight = scene.grid.rows * SCENE_CELL_PX;
  if (view === 'skew') {
    const skew = parseSceneExportViewBox(
      skewViewBox(mapWidth, mapHeight, SCENE_CELL_PX * 0.7),
    );
    if (skew) return skew;
  }
  return { x: 0, y: 0, width: mapWidth, height: mapHeight };
}

interface TokenRestore {
  showHp: boolean;
  opacity: number;
}

function tokenRestoreMap(scene: SceneRenderModel): Map<string, TokenRestore> {
  const map = new Map<string, TokenRestore>();
  for (const token of scene.tokens) {
    map.set(token.id, {
      showHp: token.showHp === true,
      opacity: token.opacity === undefined ? 1 : token.opacity,
    });
  }
  return map;
}

/**
 * Базовая opacity стен диорамы по id объектов (`sp_…:s0`, `cube:…`,
 * `join:…`): берём из той же проекции, что и рендер, — фокус/срез могли
 * притушить стены, а вершинные призмы не несут id примитива, поэтому по
 * `data-wall-id` из модели их не восстановить. Проекция считается только
 * если в дереве есть стены.
 */
function wallOpacityMap(
  scene: SceneRenderModel,
  wallIds: ReadonlySet<string>,
): Map<string, number> {
  const map = new Map<string, number>();
  if (wallIds.size === 0) return map;
  for (const object of dioramaObjects(scene)) {
    if (object.kind === 'wall' && wallIds.has(object.id)) {
      map.set(object.id, object.opacity);
    }
  }
  return map;
}

/**
 * Убрать редакторские артефакты, скрытые/неизвестные токены и их подписи,
 * принудительно снять HP у `showHp: false` и вернуть токенам/стенам их
 * базовую opacity (фокус/перекрытия могли её притушить).
 */
function pruneExportTree(
  root: Element,
  scene: SceneRenderModel,
  visibleTokens: ReadonlySet<string>,
): void {
  for (const selector of EDITOR_ARTIFACT_SELECTORS) {
    for (const element of Array.from(root.querySelectorAll(selector))) {
      removeElement(element);
    }
  }
  // Токены и их подписи/выноски: только видимые из модели. Всё, чего нет в
  // видимом наборе (скрытый GM-токен, призрак, чужой id), вырезается.
  for (const element of Array.from(root.querySelectorAll('[data-token-id]'))) {
    const id = element.getAttribute('data-token-id');
    if (id === null || !visibleTokens.has(id)) removeElement(element);
  }
  for (const element of Array.from(
    root.querySelectorAll('[data-token-label-for]'),
  )) {
    const id = element.getAttribute('data-token-label-for');
    if (id === null || !visibleTokens.has(id)) removeElement(element);
  }
  const tokens = tokenRestoreMap(scene);
  for (const element of Array.from(root.querySelectorAll('[data-token-id]'))) {
    const id = element.getAttribute('data-token-id');
    const token = id === null ? undefined : tokens.get(id);
    if (!token) continue;
    element.setAttribute('opacity', formatNumber(token.opacity));
    if (!token.showHp) {
      for (const hp of Array.from(
        element.querySelectorAll(
          '[data-testid="token-hp-ring"], [data-testid="diorama-token-hp-ring"]',
        ),
      )) {
        removeElement(hp);
      }
    }
  }
  const wallElements = Array.from(root.querySelectorAll('[data-wall-id]'));
  const walls = wallOpacityMap(
    scene,
    new Set(
      wallElements
        .map((element) => element.getAttribute('data-wall-id'))
        .filter((id): id is string => id !== null),
    ),
  );
  for (const element of wallElements) {
    const id = element.getAttribute('data-wall-id');
    const opacity = id === null ? undefined : walls.get(id);
    if (opacity !== undefined) {
      element.setAttribute('opacity', formatNumber(opacity));
    }
    element.removeAttribute('mask');
  }
  for (const element of Array.from(root.querySelectorAll('*'))) {
    for (const attribute of TRANSIENT_ATTRS) {
      if (element.hasAttribute(attribute)) {
        element.removeAttribute(attribute);
      }
    }
  }
  for (const attribute of TRANSIENT_ATTRS) {
    if (root.hasAttribute(attribute)) root.removeAttribute(attribute);
  }
}

function findDirectChild(root: Element, localName: string): Element | null {
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === 1 && (node as Element).localName === localName) {
      return node as Element;
    }
  }
  return null;
}

/**
 * Собрать standalone SVG из отрендеренного вида. Возвращает XML-строку и
 * геометрию кадра; DOM-элемент/строку не мутирует (работаем с копией).
 */
export function buildStandaloneSvg(
  input: StandaloneSvgInput,
): StandaloneSvgResult {
  const { scene, view, svg } = input;
  const dom = resolveDom();
  const root = parseSvgRoot(svg, dom);
  const viewBox = resolveViewBox(root, view, scene);
  const title = resolveSceneExportTitle(scene.name, input.title);
  const hiddenTokenIds: string[] = [];
  const visibleTokens = new Set<string>();
  for (const token of scene.tokens) {
    if (token.visible === false) hiddenTokenIds.push(token.id);
    else visibleTokens.add(token.id);
  }

  sanitizeTree(root);
  pruneExportTree(root, scene, visibleTokens);

  // Корень: самодостаточный документ. Атрибуты снимаем и ставим заново в
  // фиксированном порядке: разметка из строки и из DOM-элемента тогда
  // совпадает байт-в-байт, а не только по смыслу. `xmlns` не трогаем:
  // корень уже в SVG-ns, и XMLSerializer выводит его первым сам.
  const rootAttributes: Array<[string, string]> = [
    ['width', formatNumber(viewBox.width)],
    ['height', formatNumber(viewBox.height)],
    [
      'viewBox',
      `${formatNumber(viewBox.x)} ${formatNumber(viewBox.y)} ${formatNumber(viewBox.width)} ${formatNumber(viewBox.height)}`,
    ],
    ['role', 'img'],
    ['aria-label', title],
    ['font-family', SCENE_EXPORT_FONT_FAMILY],
    ['data-view', view],
  ];
  for (const [name, value] of rootAttributes) {
    root.removeAttribute(name);
    root.setAttribute(name, value);
  }
  root.removeAttribute('aria-labelledby');
  root.removeAttribute('aria-hidden');
  root.removeAttribute('tabindex');
  root.removeAttribute('focusable');

  const documentNode = root.ownerDocument;
  let titleElement = findDirectChild(root, 'title');
  if (titleElement) {
    for (const extra of Array.from(root.childNodes)) {
      if (
        extra !== titleElement &&
        extra.nodeType === 1 &&
        (extra as Element).localName === 'title'
      ) {
        removeElement(extra as Element);
      }
    }
    titleElement.textContent = title;
  } else {
    // Пространство имён — как у корня: XML-документ из разметки без xmlns
    // может быть без namespace, и title с SVG-ns получил бы лишний xmlns.
    const titleNamespace = root.namespaceURI;
    titleElement = titleNamespace
      ? documentNode.createElementNS(titleNamespace, 'title')
      : documentNode.createElement('title');
    titleElement.textContent = title;
    root.insertBefore(titleElement, root.firstChild);
  }

  // `xmlns` не держим атрибутом: для корня в SVG-namespace XMLSerializer
  // выводит его первым сам, а оставленный атрибут вставал бы в середину
  // списка и делал разметку из DOM-элемента отличной от разметки из строки.
  if (root.hasAttributeNS(XMLNS_NS, 'xmlns')) {
    root.removeAttributeNS(XMLNS_NS, 'xmlns');
  } else {
    root.removeAttribute('xmlns');
  }

  const serializer = dom.serializer;
  const body = serializer.serializeToString(root);
  const markup = `<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`;
  // Страховка: после чистки в файле не должно остаться исполняемого/внешнего.
  if (
    !markup.includes(`xmlns="${SVG_NS}"`) ||
    /<\s*script[\s>]/i.test(markup) ||
    /<\s*foreignObject[\s>]/i.test(markup) ||
    /<\s*iframe[\s>]/i.test(markup)
  ) {
    throw new SceneExportError(
      'unsafe-svg',
      'SVG не прошёл проверку безопасности',
    );
  }
  return {
    markup,
    width: viewBox.width,
    height: viewBox.height,
    viewBox,
    title,
    hiddenTokenIds,
  };
}
