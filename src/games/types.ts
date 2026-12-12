import type { ComponentType, ReactNode, Ref } from 'react';

import type { ZodType } from 'zod';

import type { Language } from '@/lib/language';

/**
 * ─── LANDMARK: GAME_MODULE_CONTRACT ────────────────────────────────────────
 * Контракт модуля игры/редакции: единственный способ, которым ядро
 * (создание персонажа, лист, дашборд, экспорт, админка) узнаёт о конкретной
 * системе. Всё специфичное для игры живёт в `src/games/<systemId>/`:
 * схема листа, дефолты, форма создания, лист, словари, адаптер экспорта и
 * цепочка миграций.
 *
 * Ядро не должно содержать `if (gameSystem === ...)`; список модулей —
 * `src/games/registry.ts`.
 *
 * Файл намеренно чистый (без fs/DOM/Next): его импортируют и серверные
 * маршруты (проверка видимости, миграции), и клиентские компоненты.
 */

/**
 * Машинные идентификаторы редакций и игр. Список не хардкодится: он целиком
 * приходит из `plugin.json` (этап 5). `SystemId`/`GameId` — строки, а
 * валидность проверяет генератор реестра (уникальные `id`, `gameId`).
 */
export type SystemId = string & Record<never, never>;
export type GameId = string & Record<never, never>;

/**
 * Статус видимости редакции. Дефолт задаётся модулем, runtime-переопределение
 * живёт в `<data-dir>/settings/game-catalog.json`.
 *
 *   • `published` — видна всем;
 *   • `test`      — видна tester и admin (выкладка «в разработке»);
 *   • `hidden`    — видна только admin.
 *
 * Скрытие влияет на создание и меню, но не блокирует открытие уже
 * существующих листов владельцем.
 */
export type ModuleStatus = 'published' | 'test' | 'hidden';

export const MODULE_STATUSES: readonly ModuleStatus[] = [
  'published',
  'test',
  'hidden',
];

/**
 * Описание игры (не редакции). Редакции группируются по `gameId` из
 * модулей; человекочитаемые названия берутся из i18n по ключам, а не
 * хранятся в листе.
 */
export interface GameDefinition {
  readonly id: GameId;
  readonly order: number;
  readonly nameKey: string;
  readonly descriptionKey: string;
}

/** Языки интерфейса сайта; локали плагина могут быть шире. */
export type SiteLanguage = Language;

/** Строгие словари слоя сайта: общий слой, метаданные семейств игр. */
export interface LocalizedMessages {
  readonly en: Readonly<Record<string, string>>;
  readonly ru: Readonly<Record<string, string>>;
}

/**
 * Словари плагина: объявленные локали могут быть неполными (хотя бы одна из
 * `en`/`ru`) и дополнительными (`de`, `pt-BR`, …). Сайт берёт `en`/`ru` и
 * подставляет второй язык при отсутствии первого.
 */
export type PluginLocalizedMessages = Partial<
  Record<SiteLanguage, Readonly<Record<string, string>>>
> &
  Readonly<Record<string, Readonly<Record<string, string>> | undefined>>;

/**
 * Минимальная структурная база листа для контракта. Конкретные типы
 * (`DnD5eCharacter`, `DH1Character`, `DH2Character`) расширяют её и
 * добавляют `systemId`.
 */
/**
 * Нарушение игрового инварианта: путь в форме `skills.3.name` и сообщение для
 * логов/`issues`. Текст не показывается пользователю напрямую: API отдаёт
 * машинный `reason` и путь, а перевод — дело клиента.
 */
export interface CharacterInvariantIssue {
  path: string;
  message: string;
}

export interface CharacterRecord {
  id: string;
  name: string;
  systemId?: SystemId;
  /** Версия формата файла листа; у legacy-файлов отсутствует. */
  schemaVersion?: number;
  /**
   * Серверный счётчик содержимого: растёт на 1 при каждой принятой записи,
   * у legacy-файлов читается как 0. Клиент его не присылает, в экспорт и
   * историю он не попадает.
   */
  rev?: number;
}

/**
 * Capability-конфиг для общих компонентов (в первую очередь DH): позволяет
 * dh1/dh2 использовать один параметризованный лист, не дублируя код и не
 * возвращая runtime-переключатель редакций.
 */
export type ModuleCapabilities = Readonly<
  Record<string, string | number | boolean>
>;

/**
 * Какие секции включать в экспорт листа. Живёт в контракте, чтобы адаптеры
 * модулей не импортировали клиентский `export-utils` (и не было цикла).
 */
export interface GameExportConfig {
  includeBasicInfo: boolean;
  includeStats: boolean;
  includeCombat: boolean;
  includeEquipment: boolean;
  includeInventory: boolean;
  includeSpells: boolean;
  includeNarrative: boolean;
  includeProgression: boolean;
  includeCompanions: boolean;
  includeQuestLog: boolean;
  includeCustomHouseRules: boolean;
}

/** Перевод подписи Excel (ключ → строка) для текущего языка сайта. */
export type ExportTranslate = (key: string) => string;

/** Ячейка Excel: строка/число/булево/пусто. */
export type ExcelCell = string | number | boolean | null | undefined;

/** Секция Excel-листа, которую модуль отдаёт ядру экспорта (уже переведённая). */
export interface ExcelSection {
  readonly title: string;
  readonly rows: readonly (readonly ExcelCell[])[];
}

/**
 * Режим нормализации листа.
 *
 *   • `applyDefaults: false` (по умолчанию) — старт/запись: только перенос
 *     legacy-полей и приведение типов, без добавления структур;
 *   • `applyDefaults: true` — импорт/создание: отсутствующие структуры
 *     заполняются дефолтами редакции.
 */
export interface NormalizeOptions {
  readonly applyDefaults?: boolean;
  /** Стартовая нормализация data-dir: плагин может добавить диагностику. */
  readonly startup?: boolean;
}

/**
 * Результат нормализации импортированного/legacy-листа.
 * `warnings` — что не удалось перенести; их показывают пользователю.
 */
export interface NormalizeResult<TCharacter extends CharacterRecord> {
  readonly character: TCharacter;
  readonly warnings?: readonly string[];
}

/** Контекст разового legacy-импорта (Firestore/2.x экспорт). */
export interface LegacyImportContext {
  readonly userId: string;
  readonly name: string;
  /** Генератор id листа (ядро не даёт плагину доступ к fs/crypto). */
  readonly createId: () => string;
}

/**
 * ─── LANDMARK: GAME_EXPORT_ADAPTER ─────────────────────────────────────────
 * Адаптер экспорта модуля. Ядро (`src/lib/export-utils.ts`) знает только
 * конверт `dcs-export`, переносимые поля и сборку файла; набор полей JSON и
 * секции Excel описывает модуль. Благодаря этому новая игра не требует
 * правок экспорта.
 *
 * Подписи Excel — i18n-ключи: язык выбирает ядро в момент выгрузки.
 */
export interface GameExportAdapter<TCharacter extends CharacterRecord> {
  /** Поля листа, которые попадают в переносимый JSON (без служебных). */
  toPortableJson(
    character: TCharacter,
    config: GameExportConfig,
  ): Record<string, unknown>;
  /** Секции Excel в порядке вывода; подписи — уже переведённые строки. */
  buildExcelSections(
    character: TCharacter,
    config: GameExportConfig,
    translate: ExportTranslate,
  ): readonly ExcelSection[];
}

/** Один шаг цепочки версий схемы листа; должен быть идемпотентным. */
export interface CharacterMigration {
  readonly from: number;
  readonly to: number;
  /**
   * Привести лист версии `from` к версии `to`. Возвращается документ целиком:
   * шаг вправе удалить поле, а не только добавить.
   *
   * `warnings` — канал отчёта: шаг сообщает, что именно он перенёс или не
   * распознал. Они попадают в `issues` нормализации, чтобы оператор и тесты
   * видели миграцию, а не молчаливое изменение.
   */
  migrate(
    raw: Readonly<Record<string, unknown>>,
    warnings: string[],
  ): Record<string, unknown>;
}

/**
 * Минимальный ref-контракт листа: сохранить всё, что сейчас в режиме
 * правки. Ядро не знает, какие секции есть у редакции, — оно лишь дергает
 * `saveAll()` перед переходом/выходом.
 */
export interface SheetHandle {
  saveAll(): void;
}

/**
 * Что хосту сделать после создания листа. Плагин сам решает, нужен ли игроку
 * экран сразу: например, DH кладёт подсказки создания в `notes` и просит
 * открыть их. Ядро не знает правил игры — оно лишь исполняет просьбу.
 */
export interface CreateFormCompletion {
  /** Один раз открыть «Заметки» нового листа (правый Sheet). */
  readonly openNotes?: boolean;
}

/**
 * Пропсы формы создания. Навигацию после создания делает хост: плагин только
 * сообщает id через `onCreated` (поэтому `next/navigation` ему не нужен).
 */
export interface CreateFormProps {
  readonly onCreated?: (
    characterId: string,
    completion?: CreateFormCompletion,
  ) => void;
  /**
   * Уйти из мастера без создания листа. Ядро передаёт переход на дашборд;
   * форма показывает «Отмена» рядом с основной кнопкой. Необязателен, чтобы
   * сторонний хост мог не давать отмену (создание в модалке и т.п.).
   */
  readonly onCancel?: () => void;
}

/** Форма создания персонажа модуля. */
export type CreateFormComponent = ComponentType<CreateFormProps>;

/**
 * Общие пропсы листа, которые передаёт ядро.
 *
 * Две оси разведены намеренно: `isPhoneView` отвечает за телефонную подачу
 * (рейл, одна секция, закреплённые полосы), `isCompactView` — за компактную
 * раскладку в одну колонку, которую пользователь включает кнопкой в шапке.
 * Плагин, которому нужно спрятать соседние секции, обязан смотреть на
 * `isPhoneView`: иначе кнопка «компактный вид» на планшете и десктопе снова
 * спрячет пол-листа.
 */
export interface GameSheetProps<TCharacter extends CharacterRecord> {
  character: TCharacter;
  /** Компактная раскладка: одна колонка по кнопке в шапке (и всегда на телефоне). */
  isCompactView: boolean;
  /** Телефонная подача: рейл и одна секция на экран. */
  isPhoneView: boolean;
  activeCompactSection: string;
  ref?: Ref<SheetHandle>;
}

export type SheetComponent<TCharacter extends CharacterRecord> = ComponentType<
  GameSheetProps<TCharacter>
>;

/** Пункт навигации мобильного сайдбара, который отдаёт плагин. */
export interface PluginNavItem {
  /** Идентификатор секции; совпадает с `id` секции листа. */
  readonly id: string;
  /** i18n-ключ подписи (полный, с namespace). */
  readonly labelKey: string;
  readonly icon?: ReactNode;
}

/** Вариант бейджа карточки персонажа — часть оформления игры. */
export type CardBadgeVariant =
  'default' | 'secondary' | 'outline' | 'destructive';

/**
 * Сводка персонажа для карточки на дашборде: подпись и вариант бейджа.
 * Раньше ядро знало «Wizard 5» / «Scholar Adept» и цвета бейджей; теперь
 * это отдаёт плагин (этап 3).
 */
export interface CardSummary {
  readonly text: string;
  readonly badgeVariant?: CardBadgeVariant;
}

/** Значение ячейки массового редактора. */
export type BulkEditorValue = number | string;

/** Колонка таблицы массового редактора (`/stats-editor`). */
export interface BulkEditorColumn<TCharacter extends CharacterRecord> {
  readonly key: string;
  /** Полный i18n-ключ подписи колонки. */
  readonly labelKey: string;
  readonly type?: 'number' | 'text';
  readonly min?: number;
  readonly max?: number;
  /** Текущее значение листа (для инициализации ячейки). */
  readonly value: (character: TCharacter) => BulkEditorValue;
}

/**
 * Вкладка массового редактора. Вкладка `stats` общая для всех плагинов
 * (карточки идут отдельными блоками), вкладки жизненных показателей —
 * свои у каждой игры/редакции.
 */
export interface BulkEditorTab {
  readonly id: string;
  readonly labelKey: string;
  readonly order: number;
  /** Показывать количество персонажей в подписи вкладки. */
  readonly showCount?: boolean;
  /** Ключ подписи кнопки Save All («Сохранить все …»). */
  readonly saveAllLabelKey: string;
  /** Ключ сообщения после Save All («Все … сохранены»). */
  readonly saveAllDoneKey: string;
  /** Ключ пустого состояния вкладки (если строк нет). */
  readonly emptyKey?: string;
}

/**
 * Таблица массового редактора, которую отдаёт плагин (слот `BulkEditor`).
 * Хост рисует разметку и хранит состояние, плагин — колонки, значения по
 * умолчанию и сборку патча для сохранения. Так в `/stats-editor` не остаётся
 * `if (gameSystem === …)`.
 */
export interface BulkEditorTable<TCharacter extends CharacterRecord> {
  readonly id: string;
  readonly tab: BulkEditorTab;
  /** Порядок карточек внутри вкладки (не совпадает с порядком вкладок). */
  readonly order: number;
  readonly titleKey: string;
  readonly descriptionKey: string;
  /** Добавить к заголовку имя редакции (`games.dh1.name`) через `·`. */
  readonly editionNameKey?: string;
  readonly minWidth: number;
  /** CSS grid-template-columns; по умолчанию гибкие колонки под count. */
  readonly gridTemplate?: string;
  readonly gap?: 1 | 2;
  /** Ключ сообщения «сохранены статы/показатели для …». */
  readonly saveOneKey: string;
  readonly columns: readonly BulkEditorColumn<TCharacter>[];
  /** Патч листа по значениям строки. */
  apply: (
    character: TCharacter,
    values: Readonly<Record<string, BulkEditorValue>>,
  ) => Partial<TCharacter>;
}

/** Пропсы слотов, которым нужен диалог домашних правил. */
export interface GameHouseRulesDialogProps {
  readonly characterId: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

/**
 * ─── LANDMARK: GAME_UI_SLOTS ───────────────────────────────────────────────
 * Необязательные UI-слоты плагина (этап 3). Хост рисует слот, если он
 * задан, и нейтральный вариант, если нет, — поэтому в ядре нет
 * `if (gameSystem === …)`.
 *
 *   • `HeaderActions`      — правая/левая часть шапки листа (вдохновение,
 *                            кнопка домашних правил);
 *   • `HeaderSubtitle`     — однострочная подпись под именем в шапке;
 *   • `CompactNav`         — пункты мобильного сайдбара;
 *   • `BulkEditor`         — таблицы массового редактора (этап 3b): плагин
 *                            описывает колонки и патч, хост рисует разметку;
 *   • `CardSummary`        — подпись и бейдж карточки на дашборде;
 *   • `HouseRulesDialog`   — содержимое диалога домашних правил: хост даёт
 *                            кнопку/пункт меню, плагин — тело диалога.
 *
 * Иконка вкладки слотом не является: она собирается из `assets/favicon.svg`
 * (`scripts/icons/build.mjs`) и живёт в `generatedFavicons`.
 */
export interface GameUiSlots<
  TCharacter extends CharacterRecord = CharacterRecord,
> {
  readonly HeaderActions?: ComponentType<{
    character: TCharacter;
    isCompactView: boolean;
    isPhoneView: boolean;
  }>;
  readonly HeaderSubtitle?: (
    character: TCharacter,
    t: (key: string) => string,
  ) => string;
  readonly CompactNav?: (character: TCharacter) => readonly PluginNavItem[];
  /** Таблицы массового редактора `/stats-editor` (слот `BulkEditor`). */
  readonly BulkEditor?: readonly BulkEditorTable<TCharacter>[];
  readonly CardSummary?: (
    character: TCharacter,
    t: (key: string) => string,
  ) => CardSummary;
  readonly HouseRulesDialog?: ComponentType<GameHouseRulesDialogProps>;
}

/**
 * ─── LANDMARK: GAME THEME TOKENS ──────────────────────────────────────────
 * Список токенов, которые игра вправе переопределить, — фиксированный и
 * принадлежит ядру: манифест не задаёт селекторы и не может повлиять на
 * страницы без своей игры. Значения — HSL-триплеты (`8 70% 45%`) как у
 * `globals.css`, кроме `radius` (длина). Неполный набор добирается
 * базовыми значениями хоста.
 */
export const GAME_THEME_TOKENS = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'primary',
  'primary-foreground',
  'accent',
  'accent-foreground',
  'muted',
  'border',
  'ring',
  'radius',
] as const;

export type GameThemeToken = (typeof GAME_THEME_TOKENS)[number];

/** Подмножество токенов для одного режима (light/dark). */
export type GameThemeTokenSet = Partial<Record<GameThemeToken, string>>;

/**
 * Результат загрузчика шрифта плагина: `next/font/local` возвращает
 * `{ className, variable, style }`. Хосту нужен класс, который он навесит на
 * обёртку темы; `variable` предпочтительнее — плагин сам решает, где применить
 * `font-family: var(--font-plugin)`.
 */
export interface PluginFont {
  readonly variable?: string;
  readonly className?: string;
}

/**
 * Скоупленная тема игры (`plugin.json#ui.theme`): токены для светлого и
 * тёмного режима сайта и опциональный шрифт плагина (`next/font/local`).
 */
export interface GameTheme {
  readonly tokens: {
    readonly light?: GameThemeTokenSet;
    readonly dark?: GameThemeTokenSet;
    /**
     * Тёплый режим сайта. Необязателен: без него игра рисует светлый набор,
     * как раньше — добавление warm не ломает старые манифесты.
     */
    readonly warm?: GameThemeTokenSet;
  };
  /** Точка входа `<файл>#плагинФонт`; применяется как класс на той же обёртке. */
  readonly font?: string;
}

/**
 * Необязательные подписи для экрана истории изменений. Ядро не знает игр:
 * путь поля → i18n-ключ отдаёт плагин, а при отсутствии записи UI показывает
 * человекочитаемый путь. Ключи обязаны существовать в словарях плагина.
 */
export type HistoryTranslate = (key: string) => string;

/**
 * Тексты общих механизмов истории. Ключи принадлежат словарю плагина; ядро
 * знает только, где токен нужен, и не хранит сами строки. Исключение —
 * `questStatus`/`questPriority`: это общие подписи ядра для журнала заданий,
 * которые плагин может переиспользовать.
 */
export interface HistoryTokens {
  /** Булево значение: true / false. */
  readonly yes?: string;
  readonly no?: string;
  /** Статус предмета инвентаря (`default` / `lost`). */
  readonly itemStatus?: Readonly<Record<'default' | 'lost', string>>;
  /** Статус квестовой записи (`active` / `completed`). */
  readonly questStatus?: Readonly<Record<'active' | 'completed', string>>;
  /** Приоритет квеста (`main` / `side` / `personal`). */
  readonly questPriority?: Readonly<
    Record<'main' | 'side' | 'personal', string>
  >;
}

/**
 * Локализовать значение поля для истории: `path` — полный путь после
 * `change.field`, `value` — значение до/после. `undefined` — показать
 * стандартное представление. Плагин сам решает, что считать кодом (пол,
 * мир, склонности) и как собрать массив или объект.
 */
export type HistoryValueFormatter = (
  path: string,
  value: unknown,
  t: HistoryTranslate,
) => string | undefined;

export interface GameHistoryConfig {
  /** Точный путь поля (`stats.strength`) → i18n-ключ. */
  readonly labels?: Readonly<Record<string, string>>;
  /** Путь коллекции (`inventory`) → i18n-ключ заголовка. */
  readonly collections?: Readonly<Record<string, string>>;
  /**
   * Кодовые значения поля (`identity.gender`) → i18n-ключ подписи. Нужны,
   * когда в данных лежит код (пол, ранг, тип), а игрок должен видеть текст:
   * history показывает «было/стало» значением, а не сырым кодом.
   */
  readonly valueLabels?: Readonly<
    Record<string, Readonly<Record<string, string>>>
  >;
  /** Поля, из которых брать подпись элемента; по умолчанию name/title/description. */
  readonly itemLabelFields?: readonly string[];
  /** Локализовать значение; вызывается до встроенных форматов. */
  readonly formatValue?: HistoryValueFormatter;
  /** Ключи общих токенов истории (да/нет, статусы). */
  readonly tokens?: HistoryTokens;
}

/**
 * ─── LANDMARK: PARTY SUMMARY ───────────────────────────────────────────────
 * Компактная витрина листа для стола: подпись, до трёх витальных значений и
 * до пяти состояний. Это не полный лист и не инициатива: столу нужен
 * быстрый взгляд на состав, а порядок ходов — задача экрана/сцены (P4).
 *
 * Подписи — ключи словаря плагина, а не готовые строки: ядро переводит их
 * через `tUnsafe`, поэтому новый плагин не требует правок в компонентах, а
 * сервер может собрать витрину без знания локали запроса.
 */
export interface PartySummaryVital {
  id: string;
  labelKey: string;
  value: string;
}

export interface PartySummaryCondition {
  id: string;
  labelKey: string;
  value?: string;
  tone?: 'success' | 'warning' | 'destructive' | 'info' | 'secondary';
  /**
   * Свободный текст для `title`: полный перечень или пояснение, которое не
   * помещается в бейдж. Сюда можно класть имена состояний как есть — ядро не
   * переводит это поле.
   */
  title?: string;
}

/**
 * Один переводимый факт подзаголовка визитки: подпись и значение — ключи
 * словаря плагина. Нужен там, где значение хранится как смысловой id
 * (`background: 'adeptus-mechanicus'`), а не как готовая строка: сервер
 * витрины не знает локаль, а карточка обязана показать «Адептус Механикус».
 */
export interface PartySummaryFact {
  /** Подпись («Бэкграунд»); необязательна, в видимом тексте не выводится. */
  labelKey?: string;
  /** Ключ словаря для значения. */
  valueKey?: string;
  /** Значение как есть, когда ключа нет (legacy/неизвестный id). */
  value?: string;
}

export interface PartySummaryData {
  subtitleKey?: string;
  subtitleValues?: Record<string, string | number>;
  /**
   * Подзаголовок из нескольких переводимых фактов; ядро соединяет значения
   * через « · » (например, «Адептус Механикус · Мудрец»). Приоритетнее
   * `subtitleKey`/`subtitleValues`; сами подписи уходят в `title`/`aria`.
   */
  subtitleParts?: readonly PartySummaryFact[];
  /**
   * `id` виталия, который редакция считает здоровьем: по нему экран стола
   * рисует полосу и кольцо HP. Плагин сам решает, что это (`hp` у D&D,
   * `wounds` у Dark Heresy); без поля экран покажет виталии только текстом.
   */
  healthVitalId?: string;
  /** Не больше трёх: витрина, а не лист. */
  vitals: readonly PartySummaryVital[];
  /** Не больше пяти: состояния/раны/эффекты. */
  conditions?: readonly PartySummaryCondition[];
}

/**
 * Ленивые точки входа в UI модуля. Функции возвращают `import()`-промис,
 * поэтому реестр можно импортировать на сервере, не втягивая клиентские
 * бандлы форм и листов.
 */
export interface GameModuleComponents<TCharacter extends CharacterRecord> {
  loadCreateForm: () => Promise<{ default: CreateFormComponent }>;
  loadSheet: () => Promise<{ default: SheetComponent<TCharacter> }>;
}

/**
 * Модуль игры/редакции. `TCharacter` — форма листа конкретной редакции.
 */
export interface GameModule<
  TCharacter extends CharacterRecord = CharacterRecord,
> {
  /** Машинный ID редакции; дискриминант листа (`systemId`). */
  readonly id: SystemId;
  /** Игра-семейство (`dnd`, `darkHeresy`, …). */
  readonly gameId: GameId;
  /** Порядок в списках (игра, затем редакция). */
  readonly order: number;
  /** Статус по умолчанию; runtime-переопределение — в game-catalog.json. */
  readonly defaultStatus: ModuleStatus;

  /** i18n-ключи названия и описания редакции. */
  readonly nameKey: string;
  readonly descriptionKey: string;

  /**
   * Короткий машинный код редакции для админки (`dnd5e`, `dh1e`, `dh2e`).
   * Не переводится и не зависит от локали: `nameKey` даёт только редакцию
   * («1st Edition»), а админу нужен компактный ярлык игры без потери
   * однозначности. Полное имя игры и редакция — в tooltip.
   */
  readonly shortCode: string;

  /** Версия схемы листа, которую пишет модуль. */
  readonly schemaVersion: number;
  /** Строгая zod-схема листа (сверяется с типом через tsc). */
  readonly schema: ZodType<TCharacter>;

  /** Словари модуля (неполные локали допустимы), сливаются общим слоем. */
  readonly i18n: PluginLocalizedMessages;

  /** Capability-конфиг общих компонентов (DH1/DH2 и т.п.). */
  readonly capabilities: ModuleCapabilities;

  /**
   * Фабрика персонажа с дефолтными значениями. `id` присваивает сервер при
   * создании, поэтому фабрика возвращает черновик без него.
   */
  createDefaults(
    input?: Readonly<Record<string, unknown>>,
  ): Omit<TCharacter, 'id'>;

  /** Демо-персонаж для `/demo` (без `id`). */
  createDemo(): Omit<TCharacter, 'id'>;

  /** Ленивые компоненты формы и листа. */
  readonly components: GameModuleComponents<TCharacter>;

  /** Адаптер экспорта (JSON-поля + секции Excel). */
  readonly export: GameExportAdapter<TCharacter>;

  /** Цепочка миграций схемы листа (в порядке применения). */
  readonly migrations: readonly CharacterMigration[];

  /** Необязательные UI-слоты плагина (этап 3). */
  readonly ui?: GameUiSlots<TCharacter>;

  /** Витрина листа для стола (P2); без неё карточка показывает только имя. */
  partySummary?(character: TCharacter): PartySummaryData;

  /** Необязательные подписи полей для экрана истории. */
  readonly history?: GameHistoryConfig;

  /**
   * Привести legacy/импортированный лист к типу редакции: дефолты
   * отсутствующих структур, канонизация значений, перенос полей между
   * редакциями. Идемпотентна — вызывается и при старте, и при импорте.
   *
   * Обязательна у каждого плагина (SDK v1): импорт и нормализация не
   * должны ветвиться по игре в ядре. Гейт — `plugins-registry.test.ts`.
   */
  normalize(
    raw: Readonly<Record<string, unknown>>,
    options?: NormalizeOptions,
  ): NormalizeResult<TCharacter>;

  /**
   * Диагностика листа при стартовой нормализации: плагин возвращает
   * предупреждения, ядро пишет их в лог. Ничего не меняет.
   */
  auditCharacter?(character: TCharacter): readonly string[];

  /**
   * Игровые инварианты, которые нельзя выразить zod-схемой (перекрёстные
   * правила). Сервер вызывает после `schema`/`normalize`/`derive` при создании
   * и сохранении: нарушение — `400 invalid_invariant` с путём. Старый лист,
   * уже нарушающий правило, можно сохранить без ухудшения: отклоняются только
   * новые нарушения.
   */
  validate?(character: TCharacter): readonly CharacterInvariantIssue[];

  /** Узнаёт ли плагин legacy-запись (по её `gameSystem`/полям). */
  matchesLegacyImport?(raw: Readonly<Record<string, unknown>>): boolean;

  /** Имя для legacy-записи без имени (у каждой игры своя эвристика). */
  legacyImportName?(
    raw: Readonly<Record<string, unknown>>,
    index: number,
  ): string;

  /**
   * Конвертер legacy-записи в лист: ядро только пишет файл и нормализует
   * результат, поэтому конвертеры D&D/DH живут в плагинах, а не в ядре.
   */
  convertLegacyImport?(
    raw: Readonly<Record<string, unknown>>,
    context: LegacyImportContext,
  ): Record<string, unknown> | undefined;

  /**
   * Найти вложенное в лист существо по его виртуальному id (например,
   * спутник D&D с id `companion-*`). Ядро хранит только формат id и не знает,
   * что там за сущность (этап 3).
   */
  findEmbedded?(
    character: TCharacter,
    id: string,
  ): Record<string, unknown> | undefined;

  /**
   * Обновить вложенное существо: вернуть новый лист и патч для сохранения.
   * Если id не принадлежит листу — `undefined`.
   */
  updateEmbedded?(
    character: TCharacter,
    id: string,
    data: Readonly<Record<string, unknown>>,
  ): { character: TCharacter; patch: Partial<TCharacter> } | undefined;

  /**
   * Слить импортированные данные в существующий лист.
   *
   * Обязательна у каждого плагина (SDK v1): ядро не знает полей
   * редакции, поэтому слияние описывает модуль. Гейт —
   * `plugins-registry.test.ts`.
   */
  merge(
    target: TCharacter,
    source: Readonly<Record<string, unknown>>,
    config: GameExportConfig,
  ): TCharacter;
}
