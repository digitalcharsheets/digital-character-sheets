/**
 * Реестр UI-кита: единственные данные, по которым `ui-kit.test.ts` проверяет
 * состав папки, размеры и пары «текст ↔ иконка».
 *
 * Файл импортируют только тест и генератор `docs/ui-kit.md`; ни один
 * компонент его не тянет, поэтому в клиентский бандл он не попадает.
 * Добавление компонента — строка здесь, а не новый тест.
 */

export type SizeName = string;

/** Высотные классы одного размера: их обязано содержать имя варианта. */
export type SizeMap = Readonly<Record<SizeName, readonly string[]>>;

export type KitPrimitive = {
  /** Id = имя файла без `.tsx`. */
  id: string;
  file: `${string}.tsx`;
  /** Варианты для инвентаря; у компонентов без `cva` пусто. */
  variants?: readonly string[];
  sizes?: {
    /** Текстовые кнопки: могут стоять в строке рядом с иконками. */
    text?: SizeMap;
    /** Иконочные кнопки: высота квадрата. */
    icon?: SizeMap;
  };
  /** Легальные пары: текст и иконка одной высоты. */
  pairs?: readonly { text: SizeName; icon: SizeName }[];
  /** Размеры только для текста: иконочная пара им не положена. */
  textOnly?: readonly SizeName[];
  /** Контролы без вариантов размера: высота задана в базовых классах файла. */
  base?: readonly string[];
};

export const KIT: readonly KitPrimitive[] = [
  { id: 'accordion', file: 'accordion.tsx' },
  // Кнопка «Добавить»: просмотр — outline, правка — primary; единый тон для
  // всех игр и общих секций листа.
  { id: 'add-button', file: 'add-button.tsx' },
  { id: 'alert-dialog', file: 'alert-dialog.tsx' },
  {
    id: 'alert',
    file: 'alert.tsx',
    variants: ['default', 'destructive', 'success', 'warning', 'info'],
  },
  { id: 'avatar', file: 'avatar.tsx' },
  {
    id: 'badge',
    file: 'badge.tsx',
    variants: [
      'default',
      'secondary',
      'destructive',
      'success',
      'warning',
      'info',
      'outline',
    ],
  },
  {
    id: 'button',
    file: 'button.tsx',
    variants: [
      'default',
      'destructive',
      'outline',
      'secondary',
      'ghost',
      'link',
    ],
    sizes: {
      text: {
        default: ['h-10'],
        sm: ['h-9'],
        lg: ['h-11'],
        dense: ['h-11', 'sm:h-8'],
        touch: ['h-11', 'sm:h-10'],
        xs: ['h-7'],
      },
      icon: {
        icon: ['h-10'],
        'icon-xs': ['h-6'],
        'icon-sm': ['h-7'],
        'icon-md': ['h-8'],
        'dense-icon': ['h-11', 'sm:h-8'],
        'touch-icon': ['h-11', 'sm:h-10'],
        'icon-xs-touch': ['h-6', 'max-md:h-10'],
        'icon-header': ['h-8', 'md:h-9'],
        'icon-sm-touch': ['h-7', 'max-md:h-10'],
      },
    },
    pairs: [
      { text: 'default', icon: 'icon' },
      { text: 'dense', icon: 'dense-icon' },
      { text: 'touch', icon: 'touch-icon' },
      { text: 'xs', icon: 'icon-sm' },
    ],
    textOnly: ['sm', 'lg'],
  },
  { id: 'card', file: 'card.tsx' },
  { id: 'checkbox', file: 'checkbox.tsx' },
  { id: 'choice-dialog', file: 'choice-dialog.tsx' },
  { id: 'choice-tile', file: 'choice-tile.tsx' },
  { id: 'collapsible', file: 'collapsible.tsx' },
  { id: 'dialog', file: 'dialog.tsx' },
  { id: 'dropdown-menu', file: 'dropdown-menu.tsx' },
  { id: 'form', file: 'form.tsx' },
  // Поля не имеют вариантов размера: высота живёт в базовых классах, поэтому
  // сверяем её наличие, а не `cva`.
  { id: 'info-tip', file: 'info-tip.tsx' },
  { id: 'input', file: 'input.tsx', base: ['h-10'] },
  { id: 'label', file: 'label.tsx' },
  { id: 'password-input', file: 'password-input.tsx' },
  { id: 'popover', file: 'popover.tsx' },
  { id: 'scroll-area', file: 'scroll-area.tsx' },
  { id: 'select', file: 'select.tsx', base: ['h-10'] },
  { id: 'separator', file: 'separator.tsx' },
  { id: 'sheet', file: 'sheet.tsx' },
  { id: 'narrative-markdown', file: 'narrative-markdown.tsx' },
  // Иконка заметки: без фона, muted → primary при записи; row 24/40,
  // compact 16/32.
  { id: 'note-button', file: 'note-button.tsx' },
  { id: 'skeleton', file: 'skeleton.tsx' },
  // Счётчик «− значение +»: видимый квадрат 24 px, зона нажатия 40 px на
  // телефоне; анатомия — на доске и в docs/ui-contract.md.
  { id: 'stepper', file: 'stepper.tsx' },
  { id: 'summary-subtitle', file: 'summary-subtitle.tsx' },
  { id: 'switch', file: 'switch.tsx' },
  { id: 'table', file: 'table.tsx' },
  { id: 'tabs', file: 'tabs.tsx' },
  { id: 'textarea', file: 'textarea.tsx' },
  {
    id: 'toast',
    file: 'toast.tsx',
    variants: ['default', 'destructive', 'success', 'warning', 'info'],
  },
  { id: 'toaster', file: 'toaster.tsx' },
  { id: 'tooltip', file: 'tooltip.tsx' },
];

/**
 * Зафиксированный долг: где правила кита пока не выполнены и почему.
 *
 * `count` — храповик: тест требует точного совпадения, поэтому счётчик можно
 * только уменьшать (вместе с правкой файла), а рост невозможен. `reason`
 * объясняет, почему исключение существует, `until` — что должно измениться,
 * чтобы строка исчезла.
 */
export type Allowance = {
  file: string;
  count: number;
  reason: string;
  until: string;
};

export const ALLOWANCES = {
  /** Height-класс (`h-*`, `sm:h-*`, `md:h-*`) в открывающем теге `Button`. */
  buttonHeights: [
    {
      file: 'src/components/import-character-dialog.tsx',
      count: 1,
      reason: 'drop-зона 80 px в диалоге импорта, не размер контрола',
      until: 'не снимается: drop-зона, а не кнопка строки',
    },
    {
      file: 'src/components/parties/gm-run-header.tsx',
      count: 1,
      reason:
        'переключатель режима перекрытий в плотной шапке GM-RUN: h-8 вместо h-9 из size=sm, иначе шапка переносится на планшете',
      until:
        'пересмотреть, если в ките появится размер кнопки под плотную шапку',
    },
    {
      file: 'src/components/scene/scene-layers-panel.tsx',
      count: 2,
      reason:
        'кнопки перемещения слоя в плотной строке панели (h-6 w-6): строка слоя 28 px, size=sm выше и ломает список',
      until:
        'пересмотреть, если в ките появится icon-размер под плотные строки списков',
    },
    {
      file: 'src/components/scene/scene-template-picker.tsx',
      count: 1,
      reason:
        'кнопка удаления пользовательского шаблона в углу плитки (h-6 w-6), поверх превью',
      until: 'пересмотреть, если в ките появится icon-размер для угла плитки',
    },
  ] satisfies readonly Allowance[],

  /** Сырые `button/input/select/textarea` в ядре вне `components/ui`. */
  rawControls: [
    {
      file: 'src/components/parties/scene-card.tsx',
      count: 1,
      reason:
        'превью сцены — кликабельная область на всю карточку, не контрол кита',
      until:
        'пересмотреть, если в ките появится полноразмерная карточка-кнопка',
    },
    {
      file: 'src/components/parties/scenes-gallery.tsx',
      count: 1,
      reason: 'drag-хэндл сцены: нужны ref/listeners dnd-kit',
      until: 'не снимается: контракт dnd-kit',
    },
    {
      file: 'src/components/create-card-tile.tsx',
      count: 1,
      reason:
        'плитка создания как кнопка в той же сетке, где открывается диалог',
      until: 'пересмотреть, если у кита появится вариант плитки с onClick',
    },
    {
      file: 'src/app/global-error.tsx',
      count: 2,
      reason: 'standalone-страница вне темы, инлайновые стили',
      until: 'не снимается: тема недоступна',
    },
    {
      file: 'src/components/settings/totp-card.tsx',
      count: 2,
      reason: 'копируемое значение секрета и URI, а не действие',
      until: 'не снимается: семантика копирования',
    },
    {
      file: 'src/components/characters/sortable-character-card.tsx',
      count: 1,
      reason: 'drag-хэндл: нужны ref/listeners dnd-kit',
      until: 'не снимается: контракт dnd-kit',
    },
    {
      file: 'src/components/sheets/sortable-rows.tsx',
      count: 1,
      reason: 'drag-хэндл строки листа',
      until: 'не снимается: контракт dnd-kit',
    },
    {
      file: 'src/components/import-character-dialog.tsx',
      count: 1,
      reason: 'скрытый нативный file input',
      until: 'не снимается: input[type=file] нельзя заменить',
    },
    {
      file: 'src/components/boot/boot-screen.tsx',
      count: 1,
      reason:
        'экран запуска рисуется без CSS-чанков: Button живёт на Tailwind-классах',
      until: 'не снимается: требование к первому кадру',
    },
    {
      file: 'src/components/parties/gm-run-scenes.tsx',
      count: 7,
      reason:
        'строка/чип сцены и сворачиваемая группа навигации (глава, локация, одиночные, без главы): кнопка-строка с шевроном, точкой активной сцены, aria-expanded/controls и вложенными подписями; Button не даёт разметку строки списка навигации',
      until:
        'пересмотреть, если в ките появится вариант кнопки-строки списка навигации',
    },
    {
      file: 'src/components/parties/gm-run-token-panel.tsx',
      count: 1,
      reason:
        'строка токена в панели ведения: кнопка с цветной точкой, подписью и бейджами хода/скрытости',
      until:
        'пересмотреть, если в ките появится вариант кнопки-строки списка токенов',
    },
    {
      file: 'src/components/scene/scene-portal-markers.tsx',
      count: 1,
      reason:
        'маркер перехода позиционируется в клетках поверх карты и масштабируется вместе с ней; Button не несёт absolute-геометрию',
      until:
        'не снимается: маркер живёт в системе координат сцены, а не в сетке кита',
    },
    {
      file: 'src/components/parties/location-map-overlays.tsx',
      count: 1,
      reason:
        'ручка перетаскивания портала позиционируется в клетках холста и масштабируется с картой; Button не несёт absolute-геометрию и pointer-обработчики dnd-ручки',
      until:
        'не снимается: ручка живёт в системе координат карты, а не в сетке кита',
    },
    {
      file: 'src/components/parties/location-portals-section.tsx',
      count: 1,
      reason:
        'текстовая кнопка-строка выбора сцены в списке переходов с вложенными подписями и бейджем; Button не даёт разметку строки',
      until:
        'пересмотреть, если в ките появится вариант кнопки-строки списка навигации',
    },
    {
      file: 'src/components/parties/location-scene-row.tsx',
      count: 1,
      reason:
        'имя сцены как текстовая кнопка внутри строки списка сцены локации; Button не даёт строчную текстовую разметку в заголовке строки',
      until:
        'пересмотреть, если в ките появится вариант кнопки-строки списка навигации',
    },
    {
      file: 'src/components/scene/scene-vertex-overlay.tsx',
      count: 1,
      reason:
        'ручка вершины — абсолютно позиционированный хотспот поверх канваса с SVG-глифом; Button кита не подходит по геометрии и pointer-events родителя',
      until: 'пересмотреть, если в ките появится примитив handle для оверлеев',
    },
  ] satisfies readonly Allowance[],
};
