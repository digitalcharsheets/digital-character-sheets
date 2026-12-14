# PATTERNS: каталог приёмов эталонной игры

Индекс рабочих примеров SDK и архитектурных приёмов, которые живут в этом
плагине. Одна строка — один паттерн: файл, какая возможность показана, чем
проверяется и как удалить. Копируя песочницу в новую игру, удаляйте строки,
которые не нужны: каждый паттерн изолирован файлом и флагом в
`capabilities.ts`.

Каталог ведётся вместе с кодом: `tests/unit/patterns.test.ts` сверяет
таблицу с файлами, поэтому строка «готов» без кода не пройдёт проверку.

| № | Паттерн | Файл | Что показывает | Тест | Статус |
| --- | --- | --- | --- | --- | --- |
| P01 | Коллекция и перетаскивание | `sections/collection-section.tsx` | `SortableRows`, `moveItem`, read-only | `collections.test.ts` | готов |
| P02 | Секционное сохранение | `kit/ui-helpers.tsx`, `sheet.tsx`, `sections/info-section.tsx` | `useSectionDraft` + `EditSaveBar`, `saveAll` через реестр, несохранённые правки | `section-sdk.test.ts`, `section-contract.test.ts` + visual | готов |
| P03 | Вложенная сущность | `sections/companion-section.tsx` | виртуальный id, `updateEmbedded` | `embedded.test.ts` | готов |
| P04 | Производные и ручная поправка | `derive.ts`, `sections/derived-section.tsx` | `derive`, `derived`, сброс к формуле | `derive.test.ts` | готов |
| P05 | Прогрессия и журнал | `sections/progression-section.tsx` | `ExperienceLogSheet`, покупка-патч, симметричное удаление | `progression.test.ts` | готов |
| P06 | Структурные состояния | `sections/conditions-section.tsx` | `ConditionsList`, `kind`/`source` | `conditions.test.ts` | готов |
| P07 | Заметки и вкладки | `sections/narrative-section.tsx` | `NarrativeSheet`, `noteTabs` | `narrative.test.ts` | готов |
| P08 | Форма создания | `create-form.tsx` | zod + RHF, `noValidate`, фокус на ошибке, `openNotes` | `creation.test.ts` + visual | готов |
| P09 | Замки создания и review | `field-policy.ts`, `creation-review-banner.tsx` | замки «выбрано при создании», review импорта | `field-policy.test.ts` | готов |
| P10 | История и подписи | `history.ts`, `labels.ts` | вложенные пути, `collections`, `formatValue` | `history.test.ts` | готов |
| P11 | Экспорт | `export.ts`, `excel.ts` | секции по `GameExportConfig`, Excel | `export.test.ts` | готов |
| P12 | Мобильный лист | `sheet.tsx`, `sheet.module.css`, `slots/index.tsx` | `isPhoneView` ≠ `isCompactView`, якоря, `@container` | `tests/visual/sheet.visual.spec.ts` | готов |

## Как читать строку

- **Файл** — то, что копируется в новую игру; у P02, P04, P10 и P12 ядро
  паттерна лежит в общем модуле, а секция только показывает его на листе.
- **Тест** — проверка поведения, а не наличия файла. Общие инварианты
  (идемпотентность `derive`, границы схемы) дополнительно сторожит
  `tests/unit/plugin-conformance.test.ts` ядра.
- **Как удалить** — убрать файл секции, строку в `ui.ts`/`sheet.tsx` (если
  паттерн там упомянут) и флаг в `capabilities.ts`. Соседние паттерны от
  этого не ломаются: секции не импортируют друг друга.
