# PATTERNS: каталог приёмов эталонной игры

Индекс рабочих примеров SDK 2.0 и архитектурных приёмов, которые живут в этом
плагине. Одна строка — один паттерн: файл, какая возможность показана, чем
проверяется и как удалить. Копируя песочницу в новую игру, удаляйте строки,
которые не нужны: каждый паттерн изолирован файлом и флагом в
`capabilities.ts`. Общий контракт правки один: `editMode` из контекста,
черновики на `useSectionDraft`/реестре, `SectionCard` без собственных кнопок
Edit/Save, Add в просмотре и отбрасывание пустых Add.

Собственные поля и кнопки песочницы — примитивы ядра по
[`docs/ui-contract.md`](../../../docs/ui-contract.md) и доске `theme-palette`:
поля ввода и селекты 40px, кнопки 40/36/32, иконочные `icon`/`icon-sm`/`icon-md`,
плотные строки `dense` 44→32; ручных `h-*` в `className` у контролов нет — это
сторожит `section-sdk.test.ts` (общий `ConditionsList` живёт по своим плотным
правилам). Свой CSS и токены темы отвечают только за раскладку, шрифт и палитру
игры.

Каталог ведётся вместе с кодом: `tests/unit/patterns.test.ts` сверяет
таблицу с файлами, поэтому строка «готов» без кода не пройдёт проверку.

| №   | Паттерн                              | Файл                                                                                                        | Что показывает                                                                                                                                                                                  | Тест                                                                             | Статус |
| --- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------ |
| P01 | Коллекция и перетаскивание           | `sections/collection-section.tsx`                                                                           | `SortableRows`, `moveItem`, read-only                                                                                                                                                           | `collections.test.ts`                                                            | готов  |
| P02 | Единый режим правки и автосохранение | `sections/info-section.tsx`, `sections/collection-section.tsx`, `sheet.tsx`, `kit/ui-helpers.tsx`           | `editMode` из контекста, `useSectionDraft` с автосохранением/`flush`, `useSheetSaveRegistry` (`saveAll`/`discardAll`/`hasDirty`), `SectionCard` без карандашей, Add в просмотре и пустые строки | `section-sdk.test.ts`, `sdk-render.test.ts`, `section-contract.test.ts` + visual | готов  |
| P03 | Вложенная сущность                   | `sections/companion-section.tsx`                                                                            | виртуальный id, `updateEmbedded`, пустой спутник не уходит в лист                                                                                                                               | `embedded.test.ts`, `sdk-render.test.ts`                                         | готов  |
| P04 | Производные и ручная поправка        | `derive.ts`, `sections/derived-section.tsx`                                                                 | `derive`, `derived`, сброс к формуле                                                                                                                                                            | `derive.test.ts`                                                                 | готов  |
| P05 | Прогрессия и журнал                  | `sections/progression-section.tsx`                                                                          | `ExperienceLogSheet`, покупка-патч, симметричное удаление                                                                                                                                       | `progression.test.ts`                                                            | готов  |
| P06 | Структурные состояния                | `sections/conditions-section.tsx`                                                                           | `ConditionsList`, `kind`/`source`, Add в просмотре                                                                                                                                              | `conditions.test.ts`, `sdk-render.test.ts`                                       | готов  |
| P07 | Заметки и вкладки                    | `sections/narrative-section.tsx`                                                                            | `NarrativeSheet`, `noteTabs`                                                                                                                                                                    | `narrative.test.ts`                                                              | готов  |
| P08 | Форма создания                       | `create-form.tsx`                                                                                           | zod + RHF, `noValidate`, фокус на ошибке, `openNotes`                                                                                                                                           | `creation.test.ts` + visual                                                      | готов  |
| P09 | Замки создания и review              | `field-policy.ts`, `creation-review-banner.tsx`                                                             | замки «выбрано при создании», review импорта                                                                                                                                                    | `field-policy.test.ts`                                                           | готов  |
| P10 | История и подписи                    | `history.ts`, `labels.ts`                                                                                   | вложенные пути, `collections`, `formatValue`                                                                                                                                                    | `history.test.ts`                                                                | готов  |
| P11 | Экспорт                              | `export.ts`, `excel.ts`                                                                                     | поля экспорта 5.0 по `GameExportConfig`, Excel                                                                                                                                                  | `export.test.ts`                                                                 | готов  |
| P12 | Мобильный лист                       | `sheet.tsx`, `sheet.module.css`, `slots/index.tsx`                                                          | `isPhoneView` ≠ `isCompactView`, якоря, `@container`                                                                                                                                            | `tests/visual/sheet.visual.spec.ts`                                              | готов  |
| P13 | UI-слоты и действия игры             | `ui.ts`, `slots/index.tsx`, `slots/header-actions.tsx`, `sections/house-rules-dialog.tsx`, `bulk-editor.ts` | все шесть слотов: `HeaderActions` пишет в лист через host API и тост, `HouseRulesDialog` — своё тело модального окна вне `editMode`, `BulkEditor` — таблицы массовой правки                     | `contract.test.ts`                                                               | готов  |

## Как читать строку

- **Файл** — то, что копируется в новую игру; у P02, P04, P10 и P12 ядро
  паттерна лежит в общем модуле, а секция только показывает его на листе.
- **Тест** — проверка поведения, а не наличия файла; у P02 поведенческий
  `sdk-render.test.ts` монтирует секции под `CharacterContext` и
  `SheetSaveRegistryProvider`. Общие инварианты (идемпотентность `derive`,
  границы схемы) дополнительно сторожит `tests/unit/plugin-conformance.test.ts`
  ядра.
- **Как удалить** — убрать файл секции, строку в `ui.ts`/`sheet.tsx` (если
  паттерн там упомянут) и флаг в `capabilities.ts`. Соседние паттерны от
  этого не ломаются: секции не импортируют друг друга.
- **Чего в паттернах 2.0 нет** — `EditSaveBar`/`EditSaveButton`, локальных
  `is*Editing`, `showEditButtons`, `onEditingChange`, `setHasUnsavedChanges`,
  `useSheetSave` и `SectionHandle`: статический скан
  `section-sdk.test.ts` валит строку с ними. Модальные редакторы
  (`house-rules-dialog.tsx`) живут вне `editMode` и сохраняют свои Save/Cancel.
