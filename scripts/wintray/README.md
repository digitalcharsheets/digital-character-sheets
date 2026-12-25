# dcs-tray.exe — нативный Win32-трей Digital Character Sheets

Тонкий C++17/Win32 helper для Windows: скрыто запускает Node-агента
`runtime\node.exe launcher.mjs --desktop-agent`, держит иконку и меню трея,
управляет базовым жизненным циклом сервера и умеет штатно остановить
приложение (`--shutdown`) и добавить/удалить правило брандмауэра для LAN.

Контракт протокола трей ↔ агент — [PROTOCOL.md](PROTOCOL.md); он источник
истины по NDJSON. Этот файл описывает сборку, поставку, CLI, окно/мутекс, коды
возврата, логи и ограничения **этапа 3**.

## Что уже есть (этапы 3–10)

- `dcs-tray.exe` (x64, GUI-subsystem, без окна в панели задач, без консоли):
  запуск агента без окна, Job Object с `KILL_ON_JOB_CLOSE`, pipe stdin/stdout,
  NDJSON-читатель в отдельном потоке, скрытое окно-приёмник, single-instance
  mutex, иконка/меню EN/RU, состояния `stopped`/`starting`/`running`/
  `degraded`/`stopping`/`error`.
- Меню: «Открыть Digital Character Sheets», «Открыть страницу подключения»,
  строка состояния, «Запустить»/«Остановить»/«Перезапустить», «Разрешить
  доступ из локальной сети», «Открыть папку данных», «Открыть журнал», «Выход».
  Структура полного меню уже собрана; пункты этапов 4/7/8 показаны disabled.
- Жизненный цикл: обычный запуск поднимает агента и сервер и открывает браузер
  после `running`; `--background` поднимает сервер без браузера; двойной клик
  по иконке открывает приложение; «Выход» штатно останавливает сервер
  (`stop` → `stopped`), затем `quit`, ждёт выхода агента и закрывает job;
  `WM_QUERYENDSESSION`/`WM_ENDSESSION` идут тем же путём.
- `--shutdown`: находит окно трея по классу, просит штатно выйти, ждёт выхода;
  при отсутствии окна адресно проверяет процессы из папки приложения.
- `--allow-lan` / `--remove-lan`: правило брандмауэра
  `Digital Character Sheets (LAN)` для `<appDir>\runtime\node.exe`,
  `profile=private`; self-elevation через `ShellExecuteExW` `runas`,
  внутренние флаги `--allow-lan-elevated`/`--remove-lan-elevated`.
  `--remove-lan` при отсутствии правила возвращает `0` без UAC.
- **Язык интерфейса (0.60.0-rc.2):** `desktop.json.language` =
  `"auto"|"en"|"ru"` (default `auto`); трей читает файл при старте и в
  CLI-режимах (битый/отсутствующий/неизвестный → `auto` → язык Windows).
  В окне параметров — селектор «Системный (по языку Windows) / English /
  Русский»: выбор применяется сразу командой `setLanguage`, без перезапуска
  сервера; при успехе немедленно перерисовываются окно, меню и tooltip, при
  ошибке выбор откатывается и показывается локализованная ошибка. CLI:
  `--lang auto|en|ru` для CLI-режимов (`--help`/`--version`/`--shutdown`/
  LAN/`--uninstall-data`); для GUI/`--background` — конфликт (64). Внешний
  LAN-шаг передаёт повышенному helper'у разрешённый `--lang en|ru`.
- **Этап 10:** `--uninstall-data` — интерактивное удаление данных для
  деинсталлятора: `--inspect` через `desktop-uninstall.mjs`, затем
  последовательные MessageBox-решения (данные? по умолчанию сохранить;
  финальный бэкап? по умолчанию да → folder picker; отказ/отмена picker'а →
  отдельное подтверждение «без бэкапа?» по умолчанию нет; бэкапы? по
  умолчанию сохранить), вызов helper'а и итоговый MessageBox. Коды: `0` —
  продолжать удаление (в т.ч. ничего не выбрано), `2` — отмена, `1` — ошибка.
- CLI: `--help`, `--version`, `--app-dir PATH` (для `--shutdown`, LAN и
  `--uninstall-data`),
  `--shutdown --report-running` (код `4`, если трей был запущен и штатно
  остановлен; для установщика).
- **Этап 4:** диалог «Данные первого входа» (`credentials` → логин/пароль,
  «Копировать пароль», «Открыть в браузере», чекбокс автозапуска, «Закрыть» →
  `setFirstRunSeen`), пункт меню «Данные первого входа»; автозапуск через
  Startup-ярлык `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\
  Digital Character Sheets.lnk` → `<appDir>\dcs-tray.exe --background`
  (checkable пункт меню и чекбокс в диалоге; источник истины — ярлык).
- **Этапы 7–9:** окно «Параметры…» (`getSettings`/`setPort`, автозапуск,
  эффективные папки данных/бэкапов, LAN, «Изменить папку данных…» → `moveData`
  с выбором папки, подтверждением, прогрессом фаз и `cleanupPending`);
  «Создать резервную копию» (`backup`, подтверждение, progress, путь архива);
  «Восстановить из копии…» (выбор `.tar.gz`, предупреждение о замене данных и
  `.before-restore-*`, progress, `path`/`beforeRestore`); «Открыть папку
  бэкапов»; уведомления о recovery-событиях `moveData` на старте.
- Сборка `build-wintray.mjs` (MinGW-w64, без npm-зависимостей) и проверка PE
  `verify-pe.mjs` (x64, GUI, импорты, ресурсы, версия/издатель, манифест DPI).

## Состав каталога

| Файл | Назначение |
| --- | --- |
| `build-wintray.mjs` | Сборка PE: версия/издатель из `package.json`, `windres`, компиляция, линковка, `verify-pe.mjs`. |
| `verify-pe.mjs` | Разбор PE без внешних утилит: machine/subsystem/импорты/ресурсы/`VERSIONINFO`/манифест. |
| `tray.rc`, `tray.manifest`, `resource.h` | Иконки, манифест (PerMonitorV2, `asInvoker`), `VERSIONINFO`. |
| `assets/app.ico` | Иконка приложения (копия `src/app/favicon.ico`). |
| `assets/tray-{neutral,running,stopped,degraded,error}.ico` | Иконки состояний трея (16/20/24/32/48/64/256). |
| `assets/badge-*.svg`, `assets/make-icons.mjs` | Мастера бейджей и dev-утилита их перерисовки (в сборку PE не входит). |
| `json.{h,cpp}` | Плоский JSON-парсер/сериализатор (UTF-8, экранирование, числа, вложенные объекты для `error`). |
| `protocol.{h,cpp}` | Разбор NDJSON-сообщений агента и сборка команд (protocol v1). |
| `strings.{h,cpp}` | Единая таблица строк EN/RU и текстов по кодам ошибок/причинам. |
| `agent.{h,cpp}` | Запуск агента, Job Object, pipe, поток-читатель, stderr в лог. |
| `autostart.{h,cpp}` | Startup-ярлык (`IShellLinkW`/`IPersistFile`): путь, наличие, создание/удаление. |
| `picker.{h,cpp}` | Стандартные `IFileOpenDialog` (папка/архив `*.tar.gz`), проверка локального фиксированного каталога. |
| `uninstall.{h,cpp}` | `--uninstall-data`: inspect/execute через `desktop-uninstall.mjs`, MessageBox-решения, folder picker, итог; test-hook env. |
| `language.{h,cpp}` | `desktop.json.language` (`auto`/`en`/`ru`), разрешение `--lang > desktop.json > Windows`, парсер значения (header-only для selftest). |
| `tray-app.{h,cpp}` | Скрытое окно, иконка/меню, конечный автомат жизненного цикла, первый вход, выход. |
| `cli.{h,cpp}` | `--shutdown`, LAN-правило и UAC, `--help`/`--version`. |
| `main.cpp` | Разбор аргументов, single-instance, диспетчер режимов. |
| `win-util.{h,cpp}` | Пути, UTF-8↔UTF-16, `tray.log`, адресный поиск процессов. |
| `tests/selftest.cpp` | Host-самопроверка `json`/`protocol`/`strings` (+ режимы сверки с Node). |
| `tests/windows/` | Фейковый kit, PS-сценарии Win11-smoke (основной, первый вход/автозапуск, LAN/UAC) и оркестратор через `win11-stand` (см. `tests/windows/README.md`). |
| `build/` | Артефакты сборки (`dcs-tray.exe`, `tray-version.h`, объекты). В git не входит: каталог `build/` в корневом `.gitignore`. |

## Сборка

Нужен MinGW-w64: `x86_64-w64-mingw32-g++` (GCC >= 12; проверено на
`GCC 12-win32`) и `x86_64-w64-mingw32-windres`. Node — только для скрипта
сборки; npm-зависимости не нужны.

```bash
# из корня репозитория
node scripts/wintray/build-wintray.mjs
```

Скрипт:

1. проверяет наличие исходников/ассетов, читает `package.json` (версия,
   `author` → издатель, ProductName `Digital Character Sheets`);
2. находит компилятор и `windres` (можно переопределить `MINGW_CXX`,
   `MINGW_WINDRES`), проверяет цель `x86_64-w64-mingw32` и GCC >= 12;
   **отсутствие компилятора — явная ошибка, не тихий пропуск**;
3. генерирует `build/tray-version.h` из `package.json` (его включают `tray.rc`
   и C++), собирает `tray.rc` через `windres` (иконки, манифест, `VERSIONINFO`);
4. параллельно компилирует `*.cpp` (`-std=c++17 -O2 -municode -mwindows
   -DUNICODE -finput-charset=UTF-8`, Win32-потоки, без `std::thread`/`std::mutex`);
5. линкует `-static -static-libgcc -static-libstdc++ -Wl,--subsystem,windows
   -Wl,--major-subsystem-version,6 -Wl,--minor-subsystem-version,1`, библиотеки
   только системные (`comctl32`, `shell32`, `user32`, `gdi32`, `advapi32`,
   `ole32`, `uuid` — последний нужен только линковщику для CLSID/IID);
6. запускает `verify-pe.mjs` и печатает размер, SHA-256, импорты, ресурсы.

Выход: `scripts/wintray/build/dcs-tray.exe`. Каталог `build/` игнорируется git:
в коммит попадают исходники, ассеты и скрипты, а PE собирает release/CI.

Проверка готового PE вручную:

```bash
node scripts/wintray/verify-pe.mjs scripts/wintray/build/dcs-tray.exe
node scripts/wintray/verify-pe.mjs scripts/wintray/build/dcs-tray.exe --json
```

`verify-pe.mjs` проверяет: PE32+ x86_64, `Subsystem = 2` (Windows GUI, без
консоли), версию subsystem >= 6.0, импорты (нет `libstdc++`/`libgcc`/
`libwinpthread`; есть `KERNEL32.dll`), ресурсы `RT_ICON`/`RT_GROUP_ICON`/
`RT_MANIFEST`/`RT_VERSION`, строки `VERSIONINFO` (`CompanyName` = `author`,
`ProductName`, `FileVersion`/`ProductVersion` = версия `package.json`,
`OriginalFilename`, `InternalName`), числовые `FILEVERSION`/`PRODUCTVERSION`,
манифест: `PerMonitorV2`, `dpiAware true/pm`, `asInvoker`, без
`requireAdministrator`/`highestAvailable`, Common-Controls 6.

Для CI: тот же шаг в `portable.yml`/release — установить MinGW-w64 (GCC 12,
`x86_64-w64-mingw32`) и вызвать `node scripts/wintray/build-wintray.mjs`.
Release-интеграция (вне этого каталога, делает lead): после сборки положить
`scripts/wintray/build/dcs-tray.exe` в корень `win-x64` kit рядом с
`launcher.mjs` и `runtime\node.exe`; L1 zip и L2 `setup.exe` содержат один и
тот же helper. Статический MinGW runtime требует строки в
`THIRD-PARTY-NOTICES.md` (по плану §5.7).

### Иконки

Сборка PE читает только закоммиченные `.ico`; ImageMagick, rsvg и sharp ей не
нужны. Мастера: `assets/brand/icon-16.svg` (16 px) и `assets/brand/icon.svg`
(остальные размеры) + `assets/badge-*.svg`; `app.ico` — копия
`src/app/favicon.ico`. Перерисовать иконки после смены бейджей/мастеров:

```bash
node scripts/wintray/assets/make-icons.mjs   # devDependency sharp, из корня репозитория
```

Смысл состояния передаётся формой бейджа и текстом (tooltip/меню/строка
состояния), а не только цветом:

| Состояние | Иконка | Бейдж |
| --- | --- | --- |
| `running` | `tray-running.ico` | зелёный круг с треугольником «play» |
| `stopped` | `tray-stopped.ico` | серый круг с квадратом «stop» |
| `degraded` | `tray-degraded.ico` | янтарный треугольник с «!» |
| `error` (и локальные ошибки агента) | `tray-error.ico` | красный круг с крестом |
| `starting`/`stopping`/запуск агента | `tray-neutral.ico` | базовый знак без бейджа |

## Что нужно в kit

В папке приложения (рядом с `dcs-tray.exe`) обязательны:

- `dcs-tray.exe` — в корне kit;
- `launcher.mjs` — в корне kit (рядом с `start.js`, `server.js`, `package.json`);
- `runtime\node.exe` — из `scripts/runtime.json` (win-x64);
- остальные файлы kit (`package.json`, `start.js`, `server.js`, `scripts/`,
  `data`-каталог создаётся агентом и т.д.) — как обычно.

Трей ищет агента **только** в своей папке: `runtime\node.exe` и
`launcher.mjs` рядом с `dcs-tray.exe`. При отсутствии любого из них он не
падает молча: иконка `error`, в меню/строке состояния — локализованная причина,
в интерактивном запуске — диалог с путём и подсказкой; «Запустить» повторяет
попытку. В `--background` диалог не показывается (только balloon).

Для CLI-режимов `--shutdown` и LAN папка приложения по умолчанию — папка
самого `dcs-tray.exe`; `--app-dir PATH` переопределяет её (установщик может
запустить helper из `$PLUGINSDIR`, а `$INSTDIR` передать аргументом).

## Процессы, job, pipe, логи

```text
dcs-tray.exe (GUI, per-user, без окна)
  ├─ Job Object: JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
  │    └─ runtime\node.exe launcher.mjs --desktop-agent
  │         └─ start.js (Next standalone) и ops/*.mjs — тоже в job
  ├─ stdin агента  ← NDJSON-команды (pipe, пишет UI-поток)
  ├─ stdout агента → NDJSON-события/ответы (pipe, читает отдельный поток)
  └─ stderr агента → %LOCALAPPDATA%\DigitalCharsheets\desktop-agent.log
```

- Агент стартует с `CREATE_NO_WINDOW | CREATE_SUSPENDED`, назначается в job и
  только потом возобновляется (`ResumeThread`): сервер и его дети рождаются уже
  внутри job. Дочерним передаются только три хэндла (`PROC_THREAD_ATTRIBUTE_
  HANDLE_LIST`): stdin-pipe, stdout-pipe и лог stderr.
- При закрытии job (выход трея, `--shutdown`, аварийное завершение) всё дерево
  процессов завершается. Перед закрытием job трей пытается штатно остановить
  сервер.
- Поток-читатель разбирает stdout по `\n` (терпит `\r\n`), режет строки длиннее
  1 МиБ (сообщает в `tray.log`, пропускает), складывает строки в очередь под
  `CRITICAL_SECTION` и будит UI-поток через `PostMessage`. UI-поток разбирает
  NDJSON и обновляет состояние; блокирующих чтений в UI-потоке нет.
- `desktop-agent.log`: append, перед запуском агента дописывается заголовок
  `=== <время> dcs-tray <версия>: запуск агента ... ===`; файл больше 2 МиБ
  ротируется в `desktop-agent.log.1`. Агент пишет туда только stderr; stdout —
  строго NDJSON (PROTOCOL.md).
- `tray.log`: диагностика самого трея (запуск/выход, PID агента, имена команд
  и id, коды ошибок, LAN, `--shutdown`); append, ротация в `tray.log.1` при
  размере больше 1 МиБ. Секреты и содержимое ответа `credentials` не пишутся;
  сырые строки от агента (в т.ч. битые) не логируются — только факт/причина.
- Сетевых слушателей и HTTP-эндпоинтов у трея нет; управление — только
  унаследованные pipe того же пользователя.

## Жизненный цикл и single instance

- **Обычный запуск** (`dcs-tray.exe`): создаётся mutex
  `Local\DigitalCharsheets.Tray`; трей запускает агента, ждёт `hello` и
  стартовое `state` (fallback — `status` через 3 с после `hello`, общий
  таймаут 10 с), затем шлёт `start`. Браузер открывается командой агента
  `open` (`target: "app"`) только после состояния `running`. При `degraded`
  браузер автоматически не открывается (пользователь видит предупреждение и
  может открыть вручную); при `error` — диалог с причиной.
- **`--background`** (автозапуск): то же самое, но браузер не открывается;
  ошибки авто-старта показываются balloon, без модальных диалогов.
- **Второй экземпляр**: mutex уже существует → второй процесс не создаёт
  дерево. Без `--background` он находит окно трея по классу
  `DigitalCharsheets.Tray.Window`, шлёт зарегистрированное сообщение
  `DigitalCharsheets.Tray.Open` и выходит с кодом 0; с `--background` просто
  выходит (браузер не открывает). Если окно ещё не создано, второй экземпляр
  ждёт его до 2 с.
- **Двойной клик по иконке**: если сервер `running`/`degraded` — открывает
  приложение (`open`); если `stopped`/`error` — поднимает сервер и открывает
  после `running`; если запуск уже идёт — откроет, когда станет `running`.
- **Меню**: правый клик по иконке. Строка состояния (disabled) показывает
  порт/версию, причину `degraded` или ошибку. «Пункты с недоступными данными
  disable»: например, «Открыть журнал» недоступен, пока файла
  `<effectiveDataDir>\logs\server.log` нет; «Открыть папку данных» — пока нет
  каталога; «Остановить» — пока сервер не запущен/останавливается.
- **«Остановить»** (`stop`): агент штатно гасит сервер, трей показывает
  `stopping` → `stopped`. «Остановить» доступна и во время долгого `start`:
  `stop` встанет в очередь агента после `start` (команды последовательны).
- **«Перезапустить»** (`restart`): при `running`/`degraded`/`error`; если агент
  не запущен — запускает агента и шлёт `restart`. Браузер при рестарте не
  открывается (если пользователь не запросил открытие).
- **«Выход»**: штатный путь `stop` (ожидание `stopped`/ответа, таймаут 30 с) →
  `quit` (таймаут 20 с; агент сам останавливает сервер и выходит) → ожидание
  выхода агента (до 40 с после `quit`) → закрытие job. Если агент ещё не готов
  (запуск), закрывается его stdin (EOF) — по контракту это штатная остановка и
  выход; ожидание до 30 с. Общий предел выхода — 90 с, после чего job
  закрывается принудительно. При `WM_QUERYENDSESSION` запускается тот же
  штатный путь (без UI), `WM_ENDSESSION` даёт ему до 6 с, затем job закрывается
  принудительно (KILL_ON_JOB_CLOSE гарантирует отсутствие сирот).
- **Завершение Windows**: `WM_QUERYENDSESSION` → `BeginExit` (stop → quit, без
  диалогов); `WM_ENDSESSION` → ограниченное по времени доведение выхода.
  Если Windows отменит завершение сеанса (`WM_ENDSESSION` с `wParam=FALSE`),
  уже начатый штатный выход продолжится (трей остановит сервер и завершится) —
  это осознанное упрощение этапа 3.
- **`explorer.exe` перезапустился**: трей обрабатывает широковещательное
  `TaskbarCreated` и заново добавляет иконку (до этого повторяет `NIM_ADD`).
- После выхода трея не остаётся дочерних процессов: job закрыт, агент
  завершён, поток-читатель джойнен, pipe-хэндлы закрыты.

### Меню (EN/RU)

Язык: русский, если основной язык Windows (`GetUserDefaultUILanguage()`)
русский (`LANG_RUSSIAN`), иначе английский. Все строки — в одной таблице
`strings.cpp` (EN + RU на каждый id; self-check проверяет полноту).

| Пункт (RU / EN) | Этап 3 |
| --- | --- |
| Открыть Digital Character Sheets / Open Digital Character Sheets | работает (`open target=app`), enabled при `running`/`degraded` |
| Открыть страницу подключения / Open connect page | работает (`open target=connect`) |
| Строка состояния (disabled) | порт/версия, причина `degraded`/`error`, операция |
| Запустить сервер / Start server | работает (`start`) |
| Остановить сервер / Stop server | работает (`stop`) |
| Перезапустить сервер / Restart server | работает (`restart`) |
| Создать резервную копию / Create backup | активен при `agentReady`, состоянии `stopped`/`running`/`degraded`, без pending/operation: подтверждение → `backup` → progress-диалог с путём архива/ошибкой |
| Восстановить из копии… / Restore from backup… | активен там же: выбор `.tar.gz` (стартуя из `effectiveBackupDir`) → предупреждение → `restore` → progress с `path`/`beforeRestore`/ошибкой |
| Разрешить доступ из локальной сети / Allow access from local network | работает: `--allow-lan` с UAC, сообщение о результате/отмене |
| Запускать при входе в Windows / Start when I sign in to Windows | checkable; создаёт/удаляет Startup-ярлык (`dcs-tray.exe --background`); ошибки — сообщением |
| Параметры… / Settings… | активен (кроме `starting`/`stopping`/operation/pending): `getSettings` → окно параметров (порт, автозапуск, папки, LAN, перенос данных, открыть папки) |
| Открыть папку данных / Open data folder | работает, если `effectiveDataDir` существует |
| Открыть папку бэкапов / Open backups folder | активен, если `effectiveBackupDir` существует |
| Открыть журнал / Open log | работает, если `<effectiveDataDir>\logs\server.log` существует |
| Данные первого входа / First-run credentials | показывается, пока `hasCredentials=true`; enabled, когда агент готов и нет незавершённых запросов; открывает диалог |
| Выход / Exit | штатный выход |

Уведомления (balloon) показываются только при переходе в `degraded`/`error`
(и при фоновых ошибках старта/агента), не на каждый старт; модальные диалоги —
только по действию пользователя и при ошибке интерактивного запуска.

## CLI-режимы и коды возврата

GUI-subsystem не имеет консоли. `--help`/`--version` подключаются к
родительской консоли (`AttachConsole`) и печатают текст; при запуске без
консоли они возвращают код без окна. Ошибки CLI пишутся в stderr (если он
есть/перенаправлен). Установщику/скриптам достаточно кодов возврата.

| Режим | Поведение | Коды возврата |
| --- | --- | --- |
| `dcs-tray.exe [--background]` | Обычный трей / трей без браузера | `0` — штатный выход; `1` — не удалось создать mutex/окно |
| `dcs-tray.exe --shutdown [--report-running] [--app-dir PATH]` | Найти окно трея по классу, попросить штатно выйти, дождаться выхода процесса (до 100 с), проверить остатки дерева | `0` — не запущено (или остановлено без `--report-running`); `4` — трей был запущен и штатно остановлен (только с `--report-running`, для установщика); `2` — найдены процессы из папки приложения (старая консольная версия), штатно остановить нельзя; `1` — таймаут/ошибка (в т.ч. трей завершился с ненулевым кодом) |
| `dcs-tray.exe --allow-lan [--app-dir PATH]` | Добавить/обновить правило брандмауэра; не elevated — self-elevation UAC | `0` — готово; `2` — UAC отменён; `3` — не найден `runtime\node.exe`; `1` — ошибка |
| `dcs-tray.exe --remove-lan [--app-dir PATH]` | Удалить правило; до elevation проверяет `netsh show`: если правила нет — сразу успех без UAC | `0` — готово (в т.ч. правила не было); `2` — UAC отменён; `1` — ошибка |
| `dcs-tray.exe --uninstall-data [--app-dir PATH]` | Интерактивное удаление данных через `desktop-uninstall.mjs` (см. «Удаление данных»); сам трей не запускает/не останавливает и не удаляет app/ярлыки | `0` — продолжать удаление (решения приняты/ничего не выбрано); `2` — отменено пользователем (Cancel); `1` — ошибка (helper/JSON/picker/удаление; при `invalid_path`/`backup_failed` ничего не удалено, при `delete_failed` — частичное удаление и details) |
| `dcs-tray.exe --allow-lan-elevated` / `--remove-lan-elevated` | Внутренние elevated-режимы (вызываются только из `RunLan` через `runas`); из CLI напрямую не документированы. Outer передаёт `--app-dir` и `--tray-log <path>` (явный журнал для elevated-ветки) | `0` — готово; `3` — не найден `runtime\node.exe`; `4` — процесс не elevated; `1` — ошибка |
| `dcs-tray.exe --lang auto|en|ru <CLI-режим>` | Язык сообщений/диалогов этого вызова: `auto` — язык Windows; без `--lang` — `desktop.json.language` (битый/нет → auto). Для GUI/`--background` запрещён; повтор/неизвестное значение/без значения → `64`. `--allow-lan`/`--remove-lan` передают повышенному helper'у конкретный `--lang en|ru`; elevated принимает `--lang` | `0` — режим выполнен; иначе коды режима; `64` — неверный/запрещённый `--lang` |
| `dcs-tray.exe --help`, `-h`, `/?` [--lang …] | Текст помощи (EN/RU: `--lang` или `desktop.json`/Windows) | `0` |
| `dcs-tray.exe --version` [--lang …] | `Digital Character Sheets tray <версия> (protocol 1)` / `… трей …` | `0` |
| неизвестный аргумент / конфликт режимов / неверный `--app-dir` | Сообщение в stderr + подсказка `--help` | `64` |

`--app-dir PATH` должен быть абсолютным (`C:\...` или UNC); применяется к
`--shutdown`, LAN-режимам (включая elevated-шаг: внешний процесс передаёт
его повышенному) и `--uninstall-data`. `--background` не сочетается с
CLI-режимами.
`--report-running` имеет смысл только с `--shutdown` (иначе `64`): установщик
по коду `4` понимает, что нужно вернуть сервер после обновления, а по `0` —
что приложение не было запущено.

### Первый вход и автозапуск (этап 4)

- **Диалог первого входа.** Показывается один раз за запуск трея, когда
  состояние `running`/`degraded`, `hasCredentials=true` и `firstRunSeen=false`
  (в обычном запуске и в `--background` — по плану; в фоне браузер при этом
  автоматически не открывается). Трей шлёт `credentials`, получает
  `username`/`password` (пароль не логируется), открывает модальный Win32-
  диалог: логин/пароль (read-only), «Копировать пароль» (буфер обмена,
  `CF_UNICODETEXT`), «Открыть в браузере» (`open target=app`), чекбокс
  «Запускать при входе в Windows», «Закрыть». После закрытия отправляется
  `setFirstRunSeen` (идемпотентно); пароль стирается из памяти UI
  (`WipeCredentials`), в `tray.log`/`desktop-agent.log`/`desktop.json`/
  реестр/командную строку не попадает. Буфер обмена после копирования
  сохраняет пароль до перезаписи — это действие пользователя.
- **Пункт меню «Данные первого входа»** доступен, пока `hasCredentials=true`
  (в т.ч. при остановленном сервере); открывает тот же диалог через
  `credentials`; повторное закрытие снова шлёт `setFirstRunSeen`.
- **Автозапуск.** Источник истины — наличие ярлыка
  `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\
  Digital Character Sheets.lnk`; ярлык указывает на текущий
  `<appDir>\dcs-tray.exe` с аргументом `--background`, рабочая папка — appDir.
  Создаётся/удаляется через COM `IShellLinkW`+`IPersistFile` (без реестра и
  планировщика); чекбокс в диалоге и checkable-пункт меню читают/меняют одно
  и то же состояние; при ошибке — сообщение, без падения. По умолчанию
  автозапуск выключен; `--background` браузер не открывает. При удалении
  приложения Startup-ярлык удаляет деинсталлятор/пользователь.
- **Уведомления.** Balloon — только при переходе в `error`/`degraded` и при
  фоновых ошибках старта/агента; первый вход — диалогом; на каждый старт
  уведомлений нет. Модальные сообщения — по действию пользователя (и при
  ошибке интерактивного запуска).

### Параметры, резервные копии и перенос данных (этапы 7–9)

**Окно параметров** (`Settings…` → `getSettings` → `IDD_SETTINGS`):
- автозапуск (чекбокс сразу создаёт/удаляет Startup-ярлык, как в first-run);
- порт: «Автоматически (3000–3010)» или «Фиксированный порт: N» (1–65535;
  неверное значение — предупреждение, запрос не уходит). `Apply` шлёт `setPort`;
  агент сам останавливает/запускает сервер и откатывает настройку при ошибке.
  При `port_busy` показывается сообщение об ошибке, старый порт/сервер остаются
  работать; окно перечитывает состояние (`getSettings`/state-события).
- эффективные папки данных и бэкапов (из `getSettings`/state), текущий порт;
- «Открыть папку данных», «Открыть папку бэкапов», «Разрешить доступ из
  локальной сети» (та же операция, что в меню), «Изменить папку данных…»;
- «Применить»/«Закрыть»; на время `setPort`/`moveData` элементы блокируются,
  «Закрыть» недоступна до завершения команды.

**Перенос данных** (`Изменить папку данных…` → `moveData`):
1. Стандартный folder picker (`IFileOpenDialog`, `FOS_PICKFOLDERS`), старт из
   родителя текущей папки данных (или `DCS_TRAY_TEST_MOVE_TARGET` при
   `DCS_TRAY_TEST_HOOK=1` — только для Windows-smoke).
2. Предварительная проверка: путь должен быть на локальном фиксированном
   диске, не UNC/съёмный/корень, не Рабочий стол и не OneDrive; тот же путь,
   что текущий, отклоняется. Агент проверяет строже (`invalid_path`,
   `target_not_empty`, `not_enough_space`, ...).
3. Подтверждение: сервер будет остановлен, данные и бэкапы перенесены; сначала
   создаётся резервная копия, старые каталоги удаляются только после успешной
   проверки.
4. `moveData {path}`: operation-фазы (`preflight`, `backing_up`, `copying`,
   `verifying`, `switching`, `starting`, `health`, `deleting`, `done`/`failed`/
   `rollback`) показываются в строке статуса окна; по ответу обновляются
   эффективные пути/состояние.
5. Успех: сообщение с новым путём, новой папкой бэкапов и `preBackupPath`;
   при `cleanupPending:true` — список `remainingOldPaths` и подсказка удалить
   вручную/повторным recovery (это успех: сервер уже на новом пути). Ошибка:
   сообщение «данные и сервер остались на прежнем пути» + локализованный код;
   агент откатывает `desktop.json`/сервер.

**Резервная копия** (`Создать резервную копию` → `backup`): подтверждение (при
работающем сервере он ненадолго останавливается и возвращается) → progress-
диалог (`IDD_PROGRESS`): фазы `preflight`/`stopping`/`stopped`/`archiving`/
`starting`; по завершении показывается путь архива и статус сервера
(`restarted`); ошибка — `backup_failed`/локализованный код. «Закрыть» активна
только после ответа; путь дублируется в `tray.log`.

**Восстановление** (`Восстановить из копии…` → `restore`): выбор `.tar.gz`
(`IFileOpenDialog` с фильтром; старт из `effectiveBackupDir`; в smoke —
`DCS_TRAY_TEST_RESTORE_PATH`), предупреждение о замене данных и сохранении
старого каталога как `.before-restore-*` → `restore {path}` → progress-диалог
(`preflight`/`stopping`/`stopped`/`restoring`/`starting`); успех показывает
`path`, `beforeRestore` и статус сервера; ошибка — локализованный код (старые
данные и сервер возвращаются, кроме случая, когда данные уже восстановлены, а
сервер не стартовал — это видно по коду/логу).

**Recovery при старте:** агент до запуска сервера завершает/откатывает
прерванный перенос и эмитит `event:"operation"` с `operation:"moveData"`,
`recovery:true` и фазой `rollback` (откат) / `done` (`cleanupPending` +
`remainingOldPaths`) / `failed` (`rollback_failed`). Трей пишет событие в
`tray.log` и показывает balloon: «прерванный перенос завершён/отменён», при
`cleanupPending` — список остатков; при `failed` — ошибку (MessageBox в
обычном запуске, balloon в `--background`). Состояние `error` от агента
показывается штатным путём; сервер не стартует до вмешательства.

### Язык интерфейса (0.60.0-rc.2)

Источник языка — `%LOCALAPPDATA%\DigitalCharsheets\desktop.json` поле
`language`: `"auto"` (default), `"en"`, `"ru"`. Трей читает файл **напрямую**
при старте GUI и в CLI-режимах: отсутствие файла, битый JSON, не-строка или
неизвестное значение → `auto`; `auto` → `DetectLang(GetUserDefaultUILanguage())`
(русский, если язык Windows русский, иначе английский). Остальные поля файла
трей игнорирует; агент (data-ops) валидирует `language` строже
(`settings_corrupt`/`invalid_language`).

- **Окно параметров**: `IDC_SET_LANGUAGE_LABEL`/`IDC_SET_LANGUAGE` —
  `COMBOBOX` (`CBS_DROPDOWNLIST`): «Системный (по языку Windows)», `English`,
  `Русский`. При `CBN_SELCHANGE` трей сразу шлёт `setLanguage`
  `{cmd:"setLanguage",language:"auto|en|ru"}` (без «Применить»). На время
  запроса контролы блокируются, окно не закрывается, сервер не
  перезапускается. Успех: `settingsInfo_`/`lang_` обновляются из ответа
  (`language` + settings payload), затем перерисовываются заголовок, все
  подписи/кнопки/пункты селектора, статус («Язык интерфейса изменён.»),
  меню и tooltip (`UpdateUi`). Ошибка (`invalid_language`, таймаут, обрыв):
  селектор откатывается на прежнее значение, подписи остаются на прежнем
  языке, статус + MessageBox показывают локализованную ошибку. `getSettings`
  теперь содержит `language`; его ответ тоже обновляет `lang_` до показа окна
  (на случай, если файл изменился/агент нормализовал значение).
- **CLI `--lang auto|en|ru`**: допустим для `--shutdown`, `--allow-lan`,
  `--remove-lan`, elevated-режимов, `--uninstall-data`, `--help`, `--version`
  (порядок аргументов любой). Для GUI и `--background` — ошибка 64
  (`--lang is only available for CLI modes...`); повтор/неизвестное
  значение/без значения — 64. Без `--lang` язык берётся из `desktop.json`
  (`auto` → Windows). `--allow-lan`/`--remove-lan` передают повышенному
  helper'у разрешённый `--lang en|ru`; elevated-режим `--lang` принимает (без
  него — `desktop.json`/Windows). `--uninstall-data` использует `--lang` >
  `desktop.json` > Windows для **всех** MessageBox/picker/итога; test-hook
  JSON не меняется. `--help`/`--version` печатаются на выбранном языке.
- **Меню/тултип/first-run**: используют `lang_`, поэтому после смены языка
  меню и подсказка иконки сразу на новом языке; первый вход после смены языка
  тоже откроется на нём.
- **Установщик (l2)**: при чистой установке и отсутствии `desktop.json`
  создаёт минимальный `{"version":1,"language":"en"|"ru"}` (по языку
  установщика); при обновлении/существующем файле не трогает; передаёт
  `--lang en|ru` в `--shutdown`, LAN и `--uninstall-data`.
- **Проверка**: `tests/windows/win11-language.ps1` (fake-kit: auto/en/ru,
  немедленная перерисовка, отсутствие перезапуска сервера, persist после
  рестарта, откат при `DCS_FAKE_SET_LANGUAGE_ERROR=1`, CLI `--lang`/
  `desktop.json`/битый файл/64); реальный app — `installer-smoke` l2 и ручная
  приёмка (диалог языка установщика, seeded `desktop.json`, окно параметров).

### Удаление данных (`--uninstall-data`, этап 10)

Вызывает деинсталлятор интерактивно **до** удаления файлов (сам трей при
этом уже остановлен через `--shutdown --report-running`); вручную тоже можно,
но тогда трей нужно закрыть заранее — иначе helper вернёт `delete_failed` на
занятых файлах. `--uninstall-data` не запускает и не останавливает трей, не
трогает Startup/ярлыки/app/`desktop.json`/`data-move.json` — это зона
установщика; данные/бэкапы удаляет только `desktop-uninstall.mjs`.

Порядок:
1. `runtime\node.exe <appDir>\desktop-uninstall.mjs --inspect --app-dir
   <appDir>` → `{ok, appDir, dataDirs:[{path,exists,bytes}], backupDirs,
   hasData, hasBackups}`. Если `hasData=false && hasBackups=false` — выход `0`
   **без диалогов**.
2. «Удалить данные приложения?» — `Yes/No/Cancel`, по умолчанию **No**
   (сохранить); показываются пути и размеры; `Cancel` → код `2`.
3. Если данные удаляются: «Создать финальную резервную копию?» — `Yes/No`,
   по умолчанию **Yes**. `Yes` → стандартный folder picker, старт в
   `Documents\Digital Character Sheets Backups` (папка создаётся при
   необходимости; helper создаёт её сам, если нет); отмена picker'а или `No`
   → отдельное подтверждение «Удалить данные без финальной резервной копии?»
   (`Yes/No`, по умолчанию **No**; `No` — данные сохраняем).
4. «Удалить резервные копии?» — отдельный `Yes/No/Cancel`, по умолчанию
   **No**; задаётся, только если `hasBackups`; можно удалить бэкапы, сохранив
   данные. `Cancel` → код `2`.
5. Execute: `--app-dir DIR [--delete-data] [--delete-backups]
   [--final-backup-dir DIR]` → `{ok, finalBackup, finalBackups, deletedData,
   deletedBackups, keptData, keptBackups, warnings}`; итоговый MessageBox с
   путями финальных копий, удалённым/сохранённым и предупреждениями. Ошибки
   helper'а: `invalid_path`/`backup_failed` — сообщение, ничего не удалено;
   `delete_failed` — `details.remaining*/errors` и код `1`.
6. Если пользователь всё сохранил (или declined удаление данных и бэкапов) —
   код `0` без итогового диалога (для деинсталлятора это «продолжать»).

Коды: `0` — продолжать удаление (в т.ч. ничего не выбрано), `2` — пользователь
отменил (`Cancel` в вопросах данных/бэкапов; uninstaller делает Abort, ничего
не удалено), `1` — ошибка (helper/JSON/picker/удаление), `64` — неверные
аргументы. При ошибках до execute helper не вызывается; при `delete_failed`
часть целей уже удалена — это видно в `details`.

Test-only автоматизация (только при `DCS_TRAY_TEST_HOOK=1`; без неё — только
UI): `DCS_TRAY_TEST_UNINSTALL_CHOICES` — токены через запятую: `keep`,
`delete-data`, `delete-backups`, `backup` (с `delete-data`: финальный бэкап),
`no-backup` (с `delete-data`: без бэкапа), `cancel` (сразу код `2`), `inspect`
(только inspect, JSON в stdout, код `0`). `DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR`
— абсолютный путь финального бэкапа (если не задан — папка по умолчанию).
`DCS_TRAY_TEST_UNINSTALL_AUTO=1` — автоматический режим без токенов (keep).
В test-режиме диалоги/picker пропускаются, а в stdout печатается JSON helper'а
(`inspect` или execute; при ошибке — `{ok:false,error}`; `cancel` — пусто).
В интерактивном режиме stdout не используется (диалоги + MessageBox).

### `--shutdown`: как ищется и что считается старой версией

1. `FindWindowW("DigitalCharsheets.Tray.Window", nullptr)` с повторами до 3 с
   (окно ищется **по классу**, а не по пути своего exe: установщик может
   запустить новый helper из `$PLUGINSDIR`, пока работает старый трей из
   `$INSTDIR`).
2. Окну шлётся зарегистрированное сообщение `DigitalCharsheets.Tray.Shutdown`;
   трей выполняет штатный `stop` → `quit` → закрытие job. `--shutdown` ждёт
   выхода процесса трея (до 100 с; штатный путь трея ограничен 90 с).
3. После выхода (или если окна нет) — адресный скан процессов, чей **image
   path** лежит внутри `appDir` (по умолчанию папка `dcs-tray.exe`, либо
   `--app-dir`): `runtime\node.exe` и т.п. Исключаются сам текущий процесс,
   `dcs-tray.exe`, `setup.exe`, `uninstall.exe` (они законно работают из
   папки приложения при обновлении/удалении), а также **цепочка предков
   helper'а** (`th32ParentProcessID` до первого не-appDir/корневого процесса).
   Это нужно, когда `--shutdown` запускается из `runtime\node.exe` внутри
   appDir (Windows-smoke/CI, `tray-smoke.mjs`): такой node — родитель helper'а,
   который ждёт его выхода, а не «старая консольная версия». Отдельный/чужой
   `runtime\node.exe` из appDir (не предок helper'а) по-прежнему даёт код `2`.
4. Найдены такие процессы → код `2` (в stderr — список image path и PID;
   ничего не убивается). Нет ни окна, ни процессов → `0`. Таймаут/ошибка → `1`.
   Если окно было найдено и трей штатно завершился с кодом `0`, возвращается
   `4` при `--report-running` (иначе `0`); ненулевой код выхода трея → `1`.

Ограничение: определяются процессы по пути исполняемого файла. `cmd.exe`,
запущенный из `start.cmd`, сам лежит в `System32` и по image path не
определяется; его дочерний `runtime\node.exe` (из комплекта) — определяется.
Чужие `node.exe`/`cmd.exe` по имени не ищутся и не убиваются.

### LAN-правило и UAC

Имя правила: `Digital Character Sheets (LAN)`. Программа:
`<appDir>\runtime\node.exe`. Профиль: `private` (только частные сети), входящее
разрешение. Порт не фиксируется (он может быть авто или выбранным в
настройках), поэтому правило привязано к `runtime\node.exe`, а не к порту.

- `--allow-lan`: если процесс не elevated — `ShellExecuteExW` с `lpVerb="runas"`
  запускает себя же с `--allow-lan-elevated --app-dir "<appDir>" --tray-log
  "<tray.log>"`, внешний процесс ждёт завершения (до 90 с) и возвращает код.
  `--tray-log` — внутренний аргумент elevated-шага: UAC-процесс не наследует
  переопределённый `LOCALAPPDATA` (Windows-smoke изолирует профиль через env),
  поэтому outer передаёт явный путь журнала, и обе ветки пишут в один файл. В
  проде это обычный `%LOCALAPPDATA%\DigitalCharsheets\tray.log`; в тестах —
  изолированный `%TEMP%\...\wintray-lan\...`, реальный профиль не создаётся.
  Отмена UAC
  (`ERROR_CANCELLED`) → код `2`, без падения. Elevated-шаг: `netsh advfirewall
  firewall delete rule name="Digital Character Sheets (LAN)"` (best-effort,
  чтобы обновить путь после переустановки), затем `add rule ... dir=in
  action=allow program="<node>" profile=private enable=yes`, затем проверка
  `show rule`: правило должно существовать. `netsh` запускается скрыто
  (`CREATE_NO_WINDOW`), exit code пишется в `tray.log`; итог определяется по
  `show`, а не только по коду `add`.
- `--remove-lan`: до elevation `show rule`; если правила нет — сразу успех
  (`0`) без UAC. Если есть — `delete rule name="Digital Character Sheets
  (LAN)"` → `show rule` подтверждает отсутствие. Elevated-шаг не требует
  `runtime\node.exe`. Это позволяет установщику вызывать `--remove-lan` из
  `$PLUGINSDIR` best-effort после удаления app: без правила UAC не появится.
- Если `--allow-lan` вызван из уже elevated процесса (установщик, консоль
  администратора) — UAC не запрашивается, правило применяется напрямую.
- Меню трея вызывает ту же операцию и показывает сообщение: успех, отмена UAC,
  отсутствие `node.exe` или ошибка `netsh`.

## Окно, мутекс и сообщения (контракт для тестов)

| Сущность | Значение |
| --- | --- |
| Класс окна | `DigitalCharsheets.Tray.Window` |
| Заголовок окна | `Digital Character Sheets Tray` (окно скрытое, не в панели задач) |
| Mutex одного экземпляра | `Local\DigitalCharsheets.Tray` (namespace `Local\` — сессия/пользователь) |
| Запрос штатного выхода (`--shutdown`) | `RegisterWindowMessageW("DigitalCharsheets.Tray.Shutdown")`, `PostMessage` |
| Запрос открытия (второй экземпляр / двойной клик) | `RegisterWindowMessageW("DigitalCharsheets.Tray.Open")` |
| `TaskbarCreated` | `RegisterWindowMessageW("TaskbarCreated")` — пересоздание иконки |
| Трей-колбэк | `WM_APP+1`; сообщения агента: `WM_APP+2` (строки), `WM_APP+3` (EOF stdout) |
| Иконка трея | `uID = 1`, `uCallbackMessage = WM_APP+1`, без `NIM_SETVERSION` (legacy-колбэк) |
| Тестовый хук меню (только Windows-smoke) | `RegisterWindowMessageW("DigitalCharsheets.Tray.TestCommand")`; активен только при `DCS_TRAY_TEST_HOOK=1`; `wParam` = ID пункта меню (`1001` open app, `1002` open connect, `1003` start, `1004` stop, `1005` restart, `1006` backup, `1007` restore, `1008` LAN, `1009` settings, `1010` папка данных, `1011` журнал, `1012` данные первого входа, `1013` exit, `1014` автозапуск, `1015` папка бэкапов), выполняется тот же `OnMenuCommand`. Без переменной окружения сообщение игнорируется. |
| Тестовые env-обходы picker'ов (только Windows-smoke) | При `DCS_TRAY_TEST_HOOK=1`: `DCS_TRAY_TEST_RESTORE_PATH` заменяет выбор `.tar.gz` в `restore`, `DCS_TRAY_TEST_MOVE_TARGET` — выбор папки в `moveData` (подтверждение/прогресс/ответы остаются реальными). Без хука переменные игнорируются. |
| Тестовые env `--uninstall-data` (только Windows-smoke) | При `DCS_TRAY_TEST_HOOK=1`: `DCS_TRAY_TEST_UNINSTALL_CHOICES` (токены `keep`, `delete-data`, `delete-backups`, `backup`, `no-backup`, `cancel`, `inspect`; см. «Удаление данных»), `DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR` (абсолютный путь финального бэкапа), `DCS_TRAY_TEST_UNINSTALL_AUTO=1` (авто-режим keep без токенов). Без хука/без CHOICES/AUTO — только интерактивный UI. |
| Окно параметров (`IDD_SETTINGS`) | `IDD_SETTINGS` (`202`), контролы `IDC_SET_*` (`3001..3019`): автозапуск, язык (`3018`/`3019`: System/English/Русский), порт auto/fixed+edit, текущий порт, папки, перенос, LAN, открыть папки, статус, Apply/Close. |
| Язык (rc.2) | `desktop.json.language`; `setLanguage`; `invalid_language`; `--lang auto|en|ru`; `win11-language.ps1`. Fake-agent: `DCS_FAKE_SET_LANGUAGE_ERROR=1` — `setLanguage` возвращает `invalid_language` (проверка отката). |
| Progress-диалог (`IDD_PROGRESS`) | `IDD_PROGRESS` (`203`), `IDC_PROGRESS_TEXT` (`3101`), `IDC_PROGRESS_CLOSE` (`3102`); «Закрыть» активна после терминального ответа. |
| Первый вход | `WM_APP+4` (`kMsgFirstRun`) — отложенный показ диалога из обработки `state`; `IDD_FIRST_RUN` (`201`), контролы `IDC_FR_*` (`2001..2010`), см. `resource.h`/`tray.rc`. |
| Startup-ярлык | `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Digital Character Sheets.lnk` → `<appDir>\dcs-tray.exe --background` |

`--shutdown` не требует mutex и не создаёт окно; второй экземпляр ищет окно
`FindWindowW(класс, nullptr)` в своей сессии. Другие пользователи/сессии
получают собственные трей, агента, сервер и порт.

## Протокол: что использует трей на этапе 3

- Команды: `start`, `stop`, `restart`, `open` (`target: "app"|"connect"`),
  `quit`, `status` (страховочный запрос стартового состояния). Все команды
  трея имеют целочисленный `id` и `protocol: 1`; ответы сопоставляются по `id`.
- События: `hello` (версия/PID), `state` (все поля контракта), `operation`
  (фазы; трей показывает `Операция: <name> (<phase>)` и блокирует
  start/stop/restart/open на время активной операции), `response` (`ok`/`error`).
  Неизвестные события и неизвестные поля игнорируются.
- Ошибки: `error.code` локализуется по таблице `strings.cpp` (все коды из
  PROTOCOL.md + локальные коды трея); неизвестный код → общий локализованный
  заголовок + `error.message` агента. `error.message` пишется в `tray.log`
  только как код/краткая причина; полный текст — у агента в stderr.
- `version: null` в событиях агента (если версия не прочитана) трактуется как
  отсутствие версии.
- `credentials`, `backup`, `restore`, `moveData`, `getSettings`, `setPort`,
  `setFirstRunSeen`, `logTail` на этапе 3 трей не вызывает (кроме `open`,
  `status`, `start`, `stop`, `restart`, `quit`). `getSettings` не нужен:
  `effectiveDataDir`/`effectiveBackupDir`/`hasCredentials` приходят в каждом
  `state`; при необходимости этапы 4/7/8 добавят вызовы.

Локальные коды ошибок трея (не из протокола, для строки состояния/лога):
`agent_missing`, `agent_launch_failed`, `agent_exited`, `agent_timeout`,
`agent_protocol`, `agent_pipe`.

### Таймауты трея (страховочные)

Агент сам возвращает ошибки (`health_timeout`, `stop_timeout` и т.д.);
таймауты трея — верхняя граница на случай зависшего агента/pipe.

| Что | Значение |
| --- | --- |
| `hello`/первое `state` после запуска агента | 10 с (`status` fallback через 3 с после `hello`, ответ до 5 с) |
| `start` | 90 с (агент: READY_TIMEOUT_MS 60 с + data-upgrade) |
| `restart` | 120 с |
| `stop` | 30 с (агент: SHUTDOWN_GRACE 10 + FALLBACK 2 + KILL 3 + порт 5 = 20 с) |
| `quit` (ответ) | 20 с |
| `open` | 10 с |
| ожидание выхода агента после `quit` | 40 с |
| выход до готовности агента (EOF) | 30 с |
| общий предел штатного выхода | 90 с |
| ожидание `--shutdown` | 100 с |
| бюджет `WM_ENDSESSION` на штатный путь | 6 с, затем принудительное закрытие job |
| период тика UI (таймауты/проверка процесса агента) | 250 мс |

## Проверки

```bash
# 1) сборка + PE-проверка
node scripts/wintray/build-wintray.mjs
node scripts/wintray/verify-pe.mjs scripts/wintray/build/dcs-tray.exe

# 2) host-самопроверка C++ (JSON/протокол/строки)
g++ -std=c++17 -O2 -Wall -Wextra -I scripts/wintray \
  scripts/wintray/json.cpp scripts/wintray/protocol.cpp \
  scripts/wintray/strings.cpp scripts/wintray/tests/selftest.cpp \
  -o /tmp/wintray-selftest && /tmp/wintray-selftest
/tmp/wintray-selftest --emit-commands
/tmp/wintray-selftest --parse-stdin < events.ndjson

# 3) unit-тесты (из корня; входят в общий vitest)
npx vitest run tests/unit/wintray-selftest.test.ts \
  tests/unit/wintray-pe.test.ts tests/unit/wintray-contract.test.ts
```

Unit-тесты:

- `tests/unit/wintray-selftest.test.ts` — собирает host-самопроверку
  (`g++` или `WINTRAY_HOST_CXX`, иначе условный skip с причиной), проверяет
  команды C++ Node-парсером `scripts/desktop-protocol.mjs` и события/ответы
  Node-форматтера — C++-парсером.
- `tests/unit/wintray-pe.test.ts` — ICO-ассеты (PNG-кадры, размеры, различие
  состояний), отсутствие ImageMagick/sharp в сборке, явная ошибка без
  компилятора, сборка PE + `verify-pe` (если установлен MinGW-w64; иначе
  условный skip с причиной).
- `tests/unit/wintray-contract.test.ts` — каждый код ошибки/состояние/причина
  `degraded` из `PROTOCOL.md` покрыт C++-таблицами; README фиксирует внешний
  контракт (окно/мутекс/CLI/коды/логи/ограничения); статические проверки
  этапа 4 (autostart/диалог первого входа/`--report-running`).

Полный `npm run verify` — на стороне lead/CI; локальный Windows-прогон UI
согласуется с lead (стенд Win11 ведёт `win11-stand`). Этапы 3–4 проверяются
на Linux (сборка PE, `verify-pe`, `file`/`objdump`, host-самопроверка,
unit-тесты) и на Win11 фейковым kit (`win11-smoke.ps1`, `win11-firstrun.ps1`,
`win11-settings.ps1`, `win11-language.ps1`, `win11-lan.ps1`).

### Windows-smoke (фейковый kit)

`tests/windows/` содержит компактный фейковый kit (трей + `launcher.mjs`-
заглушка NDJSON-агента + `runtime/node.exe` из кэша win-x64) и PS-сценарии
для `win11-stand`: CLI, обычный запуск с `open app`, второй экземпляр,
`stop`/`restart`/`exit` через тестовый хук, `--background`, `--shutdown` → 0,
`--shutdown --report-running` → 4, старый консольный `runtime\node.exe` → 2,
отсутствие `node.exe` → 3, `--remove-lan` при отсутствии правила → 0 без UAC,
автозапуск через пункт меню, LAN/UAC (отмена → 2,
allow → 0 + правило, remove → 0 без правила), `win11-firstrun.ps1`
(авто-диалог первого входа в `--background`, копирование пароля в буфер,
чекбокс/Startup-ярлык, `open`, `setFirstRunSeen`, повторный показ из меню,
`--shutdown --report-running` → 4), `win11-settings.ps1` (окно
параметров, порт 31111/занятый 31113, автозапуск, `moveData` с
`cleanupPending`, `backup`, `restore`, recovery-событие), а также
`win11-language.ps1` (auto/en/ru, немедленный `setLanguage` без перезапуска
сервера, persist после рестарта, откат при ошибке, CLI `--lang`/desktop.json/
битый файл/64), `win11-uninstall.ps1` на **реальном установленном kit** (helper `--inspect`/
execute и test-hook ветки `--uninstall-data`: inspect/keep/cancel/delete-data/
delete-backups/финальный бэкап/нет данных; `--remove-lan` без правила — 0 без
UAC; изолированный LOCALAPPDATA, установленный app не меняется). Подробности,
команды и ожидаемые результаты — в
[`tests/windows/README.md`](tests/windows/README.md). RDP-сессию открывает
`win11-stand`/lead; оркестратор
`bash scripts/wintray/tests/windows/run-win11-smoke.sh` лишь использует уже
поднятую сессию (или `--with-session`).

**Ручной запуск на реальном kit и визуальная приёмка** (иконка/tooltip/
balloon, клики по меню, `WM_QUERYENDSESSION`) — отдельный шаг приёмки; до
него визуальное поведение UI считается непроверенным на живой Windows.

## Ограничения этапов 3–4 и что осталось

- **Язык (rc.2)**: `auto` разрешается в язык Windows на момент старта/CLI;
  смена языка Windows при запущенном трее не подхватывается до рестарта или
  нового выбора `auto`/`setLanguage`. tooltip/меню проверяются через общий
  `lang_` и контрактные тесты; в `win11-language.ps1` проверяются окно
  параметров, статус, `desktop.json`, `commands.log` и отсутствие рестарта
  сервера (сам tooltip трая через Shell_NotifyIcon не читается). Ошибка
  `setLanguage` воспроизводится fake-env; реальный `invalid_language` от
  агента и `settings_corrupt` — unit-тестами data-ops. EN-локаль Windows на
  стенде не переключалась (auto проверен на RU Windows).
- **Удаление данных (`--uninstall-data`)**: интерактивный GUI-прогон
  (MessageBox + folder picker + итог) автоматизирован только через test-hook
  env; ручной сценарий (keep по умолчанию; удаление с финальным бэкапом;
  удаление бэкапов; отмена) и скриншоты — приёмка этапа. Test-hook ветки и
  helper проверяются `win11-uninstall.ps1` на реальном установленном app с
  изолированным LOCALAPPDATA; нативные MessageBox/folder picker кликами не
  автоматизированы. `--uninstall-data` не останавливает трей: при ручном
  запуске закройте трей заранее, иначе helper вернёт `delete_failed` на
  занятых файлах; деинсталлятор сначала делает `--shutdown --report-running`.
  `--uninstall-data` не удаляет app/ярлыки/Startup/`desktop.json`/`data-move.json`
  и не запускает трей — это зона uninstaller'а; `/S` helper не вызывает и
  данные/бэкапы сохраняет.
- `--remove-lan` при наличии правила по-прежнему требует UAC (отмена → 2);
  при отсутствии правила UAC не запрашивается (проверяется `win11-smoke.ps1`
  на базовой линии без правила). `show rule` при ошибке netsh трактуется как
  неизвестность → обычный путь с elevation.
- Нативные `IFileOpenDialog` (выбор папки для `moveData` и файла `.tar.gz` для
  `restore`) — стандартные диалоги ОС; автоматический Win11-сценарий обходит
  их test-only env-переменными, а сам выбор проверяется вручную/на реальном
  стенде. Сами подтверждения, progress-диалоги, команды и ошибки покрыты
  `win11-settings.ps1`.
- `moveData`: предварительная проверка в трее (локальный фиксированный диск,
  не UNC/съёмный/корень/Desktop/OneDrive, не тот же путь) дополняет проверки
  агента; окончательное решение — за агентом (`invalid_path`,
  `target_not_empty`, `not_enough_space`, ...). При `cleanupPending` старые
  каталоги не удаляются треем — только показываются; повторный recovery
  выполняет агент при следующем старте.
- `restore`: если данные уже восстановлены, а сервер не стартовал, агент
  возвращает ошибку с пояснением в `message`; трей показывает локализованный
  код (`start_failed` и т.п.), подробность — в `tray.log`/`desktop-agent.log`.
- Recovery-уведомления: при `failed` в `--background` — balloon, в обычном
  запуске — MessageBox; состояние `error` от агента показывается штатным
  путём (возможны два уведомления подряд).
- Порт: смена через `setPort` может занимать до остановки+запуска сервера
  (таймаут трея 150 с); при занятом порте показывается сообщение, старый
  сервер остаётся рабочим (проверено на фейковом агенте).
- Операции `backup`/`restore`/`moveData` блокируют меню и элементы окна
  параметров; отмена операции протоколом не предусмотрена. Во время
  подтверждающего MessageBox (`--shutdown`/выход) возможна задержка закрытия
  до нажатия кнопки — штатный путь завершения дождётся закрытия диалога.
- Первый вход: пароль показывается в read-only полях и копируется в буфер по
  кнопке; после закрытия диалога трей его не хранит (буфер обмена — до
  перезаписи пользователем). Кнопка «Открыть в браузере» при остановленном
  сервере не шлёт `open`, а пишет подсказку в строку статуса диалога.
- Автозапуск: ярлык создаётся в `%APPDATA%\...\Startup`; если `%APPDATA%`
  недоступен — ошибка сообщением. Удаление ярлыка при удалении приложения —
  задача деинсталлятора (этап 10).
- `--shutdown --report-running` возвращает `4` только если окно трея было
  найдено и процесс штатно завершился с кодом `0`; при старых процессах в
  appDir приоритет у кода `2`, при ненулевом коде трея/таймауте — `1`.
- LAN: меню не проверяет, существует ли правило, и не предлагает «удалить
  доступ»; `--remove-lan` доступен из CLI/установщика. Правило привязано к
  `runtime\node.exe` (не к порту).
- `--shutdown` не ловит сам `cmd.exe` из `start.cmd` (см. ограничение выше);
  для старой консольной версии из комплекта ловится её `runtime\node.exe`.
- При отмене завершения Windows после `WM_QUERYENDSESSION` трей всё равно
  завершает штатный выход (см. выше).
- Модальные диалоги (ошибки действий, LAN-сообщения) блокируют UI-поток на
  время показа; события агента в это время копятся в очереди и обрабатываются
  после закрытия диалога.
- `tray.log`/`desktop-agent.log` ротируются только в `.1` (одна старая копия);
  секреты не логируются, но полный текст ошибок агента может содержать пути.
- В бинарник включён env-gated тестовый хук меню (`DCS_TRAY_TEST_HOOK=1`,
  сообщение `DigitalCharsheets.Tray.TestCommand`) — только для Windows-smoke
  (`tests/windows/`); без переменной окружения он не активен. Это не
  сетевой/HTTP-канал: сообщение может послать только процесс того же
  пользователя/сессии, как и `Open`/`Shutdown`. Если хук не нужен в
  поставке — его можно исключить из релизной сборки отдельным флагом
  (обсудить с lead).
- Первый вход/автозапуск на реальном Windows проверяются сценарием
  `tests/windows/win11-firstrun.ps1` (фейковый kit) и ручной приёмкой на
  реальном kit; до прогона визуальный вид диалога/DPI/EN-RU на живой Windows
  не подтверждён.
- PE не подписан (подпись `setup.exe` и вложенных exe — отдельное решение
  владельца); SmartScreen для `dcs-tray.exe` возможен до подписи.
- `--help`/`--version` без родительской консоли ничего не показывают (код 0);
  это GUI-subsystem, а не консольная утилита.
- Иконки трея загружаются через `LoadIconMetric` (системный DPI); отдельная
  перерисовка под per-monitor DPI при перемещении между мониторами не делалась.
- Уведомления проверяются только по коду; на Windows нужно убедиться, что
  balloon не спамит и не показывается при каждом старте (он и не должен).
