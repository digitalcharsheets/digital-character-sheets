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
      },
      icon: {
        icon: ['h-10'],
        'icon-xs': ['h-6'],
        'icon-sm': ['h-7'],
        'icon-md': ['h-8'],
      },
    },
    // Единственная пара, которая есть в `cva` сегодня. `dense`/`dense-icon`
    // появятся в этапе 2 плана UIKIT и добавятся сюда же.
    pairs: [{ text: 'default', icon: 'icon' }],
    textOnly: ['sm', 'lg'],
  },
  { id: 'card', file: 'card.tsx' },
  { id: 'checkbox', file: 'checkbox.tsx' },
  { id: 'choice-dialog', file: 'choice-dialog.tsx' },
  { id: 'collapsible', file: 'collapsible.tsx' },
  { id: 'dialog', file: 'dialog.tsx' },
  { id: 'dropdown-menu', file: 'dropdown-menu.tsx' },
  { id: 'form', file: 'form.tsx' },
  // Поля не имеют вариантов размера: высота живёт в базовых классах, поэтому
  // сверяем её наличие, а не `cva`.
  { id: 'input', file: 'input.tsx', base: ['h-10'] },
  { id: 'label', file: 'label.tsx' },
  { id: 'password-input', file: 'password-input.tsx' },
  { id: 'popover', file: 'popover.tsx' },
  { id: 'scroll-area', file: 'scroll-area.tsx' },
  { id: 'select', file: 'select.tsx', base: ['h-10'] },
  { id: 'separator', file: 'separator.tsx' },
  { id: 'sheet', file: 'sheet.tsx' },
  { id: 'skeleton', file: 'skeleton.tsx' },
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
      file: 'src/components/characters/character-card.tsx',
      count: 7,
      reason: 'плотная карточка задаёт высоту классами на каждой кнопке',
      until: 'размеры dense/dense-icon (этап 2 UIKIT)',
    },
    {
      file: 'src/components/header.tsx',
      count: 6,
      reason: 'действия шапки переопределяют иконочную высоту на md',
      until: 'вариант размера для шапки или правило контракта',
    },
    {
      file: 'src/app/login/page.tsx',
      count: 5,
      reason: 'кнопки формы задают h-10, совпадающий с дефолтом',
      until: 'снос избыточного класса (этап 3 UIKIT)',
    },
    {
      file: 'src/components/sheets/quest-journal-dialog.tsx',
      count: 5,
      reason: 'плотные фильтры и кнопки диалога журнала',
      until: 'вариант xs/dense (этап 3 UIKIT)',
    },
    {
      file: 'src/app/stats-editor/page.tsx',
      count: 2,
      reason: 'кнопки сохранения строки в массовом редакторе',
      until: 'вариант dense (этап 3 UIKIT)',
    },
    {
      file: 'src/components/sheets/conditions-list.tsx',
      count: 2,
      reason: 'плотный список состояний листа',
      until: 'вариант xs (этап 3 UIKIT)',
    },
    {
      file: 'src/app/admin/page.tsx',
      count: 1,
      reason: 'плотная кнопка списка листов в админке',
      until: 'вариант dense (этап 3 UIKIT)',
    },
    {
      file: 'src/app/page.tsx',
      count: 1,
      reason: 'кнопка пустого состояния на дашборде',
      until: 'вариант dense (этап 3 UIKIT)',
    },
    {
      file: 'src/components/characters/delete-character-dialog.tsx',
      count: 1,
      reason: 'иконка удаления в плотной карточке',
      until: 'размер dense-icon (этап 2 UIKIT)',
    },
    {
      file: 'src/components/import-character-dialog.tsx',
      count: 1,
      reason: 'кнопка выбора файла в диалоге импорта',
      until: 'вариант dense (этап 3 UIKIT)',
    },
    {
      file: 'src/components/sheets/shared-quest-journal.tsx',
      count: 1,
      reason: 'фильтры гостевого журнала заданий',
      until: 'вариант xs (этап 3 UIKIT)',
    },
  ] satisfies readonly Allowance[],

  /** Сырые `button/input/select/textarea` в ядре вне `components/ui`. */
  rawControls: [
    {
      file: 'src/app/global-error.tsx',
      count: 2,
      reason: 'standalone-страница вне темы, инлайновые стили',
      until: 'не снимается: тема недоступна',
    },
    {
      file: 'src/app/new/page.tsx',
      count: 2,
      reason: 'плитки выбора игры и редакции',
      until: 'компонент ChoiceTile (этап 4 UIKIT)',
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
      file: 'src/components/sheets/narrative-markdown.tsx',
      count: 1,
      reason: 'GFM-чекбокс рендерит react-markdown',
      until: 'не снимается: часть markdown-рендера',
    },
    {
      file: 'src/app/admin/mail/page.tsx',
      count: 1,
      reason: 'сырой чекбокс подтверждения отправки',
      until: 'компонент Checkbox (этап 4 UIKIT)',
    },
  ] satisfies readonly Allowance[],
};
