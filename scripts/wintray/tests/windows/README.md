# Windows-smoke трея на фейковом kit (Win11)

Автоматизированная проверка `dcs-tray.exe` на живой Windows 11 через
`win11-stand` (`../DigitalCharsheets-workspace/tools/win11-stand/`). Настоящий
Next/агент не нужны: в фейковом kit вместо агента — `fake-agent.mjs` (копия
`launcher.mjs`), который говорит по `PROTOCOL.md` и пишет маркеры вместо
браузера/сервера.

Что проверяется:

- CLI: `--version`, `--help` (включая `--uninstall-data`), неизвестный
  аргумент (`64`), относительный `--app-dir` (`64`), `--shutdown` при
  незапущенном трее (`0`); `--remove-lan` при отсутствии правила — `0` без
  UAC (быстро; проверяется на базовой линии, когда правила ещё нет);
- `--shutdown` при чужом «старом консольном» `runtime\node.exe` в папке kit
  → `2` (процесс не убивается, в stderr — причина);
- отсутствие `runtime\node.exe`: `--allow-lan` → `3` (без UAC), а
  `--background`-трей не падает: остаётся жив, пишет `agent_missing` в
  `tray.log`, штатно закрывается по `--shutdown`;
- обычный запуск: агент поднят скрыто, `running`, `open` с `target=app`,
  у трея нет видимого главного окна, в дереве 1 трей + 2 `node.exe`
  (агент + «сервер»), `desktop-agent.log` получает stderr агента;
- второй обычный экземпляр: код `0`, второго дерева нет, добавлен `open`;
  второй с `--background`: код `0`, `open` не добавляется;
- `stop`/`restart`/`exit` через тестовый хук меню (тот же `OnMenuCommand`,
  что у кликов): `stop` → `stopped`, дочерний «сервер» завершён, трей жив;
  `restart` → новый PID сервера, `open` не добавляется; `exit` → `stop` →
  `quit`, трей выходит с `0`, процессов из kit нет;
- `--background`: `start` без `open`; `--shutdown` → `0`, `stop` + `quit`,
  процессов из kit нет; повторный `--shutdown` → `0`;
- повторный запуск при остановленном сервере: поднимает сервер и открывает
  браузер (`open`), трей остаётся один;
- `--shutdown --report-running`: `0` (не запущено), `2` (старый консольный
  процесс), `4` (трей был запущен и штатно остановлен); `--report-running`
  без `--shutdown` → `64`;
- `--shutdown` из `runtime\node.exe` внутри kit (node — предок helper'а):
  `0`, а с `--report-running` → `4` (предок не считается старым процессом);
  отдельный старый `runtime\node.exe` (не предок) по-прежнему → `2`;
- автозапуск через пункт меню (хук `1014`): создаёт Startup-ярлык
  `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\
Digital Character Sheets.lnk` → `dcs-tray.exe --background`, повторный
  вызов удаляет;
- `win11-firstrun.ps1`: авто-диалог первого входа в `--background`, пароль в
  буфере обмена по кнопке, чекбокс автозапуска/ярлык, `open` из диалога,
  `setFirstRunSeen` после закрытия, повторный показ из меню (хук `1012`),
  `--shutdown --report-running` → `4`;
- `win11-language.ps1` (rc.2): старт без `desktop.json` → auto (RU Windows),
  селектор языка в окне параметров (System/English/Русский), выбор English →
  `setLanguage` → немедленная перерисовка окна/статуса, `desktop.json=en`,
  сервер не перезапускается (childPid/порт те же, нет start/stop/restart);
  Русский → ru; Системный → auto; persist English после рестарта трея;
  ошибка `setLanguage` (`DCS_FAKE_SET_LANGUAGE_ERROR=1`) → откат селектора,
  окно на прежнем языке, локализованный MessageBox/статус, `desktop.json` не
  изменён; CLI `--version`/`--help` с `--lang en/ru/auto`, без `--lang` из
  `desktop.json` (en/ru), битый/неизвестный `desktop.json` → auto, `--lang de`/
  без значения/повтор → 64, `--lang` для GUI/`--background` → 64 (+ сообщение),
  `--shutdown --report-running --lang en` → 4. `--uninstall-data --lang` в
  реальном app — installer-smoke l2 + ручная приёмка;
- `win11-uninstall.ps1` (этап 10, **реальный установленный kit**, не
  фейковый): helper `--inspect` напрямую и `--uninstall-data` с test-hook
  env: `inspect`, `keep`, `cancel` (код 2), `delete-data,no-backup` (бэкапы и
  соседний `.before-restore-*` целы), `delete-backups`, `delete-data,backup,
delete-backups` с финальным архивом в выбранной папке, нет данных/бэкапов
  (код 0 без диалогов), `--remove-lan` без правила (0 без UAC). LOCALAPPDATA
  подменяется на изолированный WorkRoot, установленный app не меняется;
- `win11-settings.ps1` (этапы 7–9): окно параметров (хук `1009` →
  `getSettings`), автозапуск из окна, фиксированный порт `31111` через
  `setPort`, занятый `31113` (`DCS_FAKE_BUSY_PORT`) → сообщение об ошибке и
  старый порт жив, `moveData` (цель из `DCS_TRAY_TEST_MOVE_TARGET`,
  подтверждение, фазы, `cleanupPending`/`remainingOldPaths`), `backup`
  (подтверждение → progress → путь архива и файл), `restore`
  (`DCS_TRAY_TEST_RESTORE_PATH`, предупреждение → progress → `beforeRestore`),
  recovery-событие `moveData` (`DCS_FAKE_RECOVERY=cleanup`) на старте.

Что **не** проверяется этим сценарием (ручная приёмка/реальный kit):

- реальный `launcher.mjs --desktop-agent` и Next-сервер (этапы 2–3, отдельный
  прогон с настоящим kit от lead);
- визуальный вид иконки/tooltip/balloon и клики по реальному меню — хук
  заменяет клики, чтобы сценарий был детерминированным; иконки/меню
  проверяются вручную (скриншоты в `reports/wintray/`);
- `WM_QUERYENDSESSION`/`WM_ENDSESSION` (реальный logoff стенда);
- интерактивные MessageBox/folder picker `--uninstall-data` (реальные клики
  «Да/Нет/Отмена», выбор папки) — ручной GUI-прогон на установленном app
  (keep по умолчанию; удаление данных + финальный бэкап; удаление бэкапов;
  отмена), см. ниже; автоматизированы test-hook ветки и helper;
- реальный деинсталлятор (`uninstall.exe`: вызов `--uninstall-data` до
  удаления app, `/S` сохраняет данные, `--remove-lan` из `$PLUGINSDIR`) —
  зона l2-installer (`installer-smoke.ps1`).

## Файлы

| Файл                      | Назначение                                                                                                                                                                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fake-agent.mjs`          | Фейковый NDJSON-агент; в kit копируется как `launcher.mjs`.                                                                                                                                                                                                                      |
| `prepare-fake-kit.mjs`    | Собирает `scripts/wintray/build/win11-smoke/fake-kit/` и `fake-kit.zip` (dcs-tray.exe, fake launcher, `runtime/node.exe` из кэша, package.json).                                                                                                                                 |
| `win11-common.ps1`        | Общие функции сценариев (Pass/Check/Wait-Until/JSON-чтение/сброс состояния/P-вызовы); оркестратор push-ит его в `%TEMP%\dcs-win11-stand`, сценарии подключают dot-source.                                                                                                        |
| `win11-smoke.ps1`         | Основной сценарий (CLI/запуск/stop/restart/exit/background/shutdown/`--report-running`/старый процесс/нет node/автозапуск из меню).                                                                                                                                              |
| `win11-firstrun.ps1`      | Первый вход и автозапуск: диалог, буфер обмена, чекбокс/Startup-ярлык, `open`, `setFirstRunSeen`, повторный показ из меню, `--report-running` → 4.                                                                                                                               |
| `win11-settings.ps1`      | Этапы 7–9: окно параметров, порт/port_busy, автозапуск, `moveData`/`cleanupPending`, `backup`, `restore`, recovery-событие.                                                                                                                                                      |
| `win11-lan.ps1`           | LAN/UAC фазы: `prepare` → клик UAC с хоста → `finish` → `cleanup`.                                                                                                                                                                                                               |
| `win11-uninstall.ps1`     | Этап 10 на реальном установленном app: helper `--inspect`, test-hook ветки `--uninstall-data` (inspect/keep/cancel/delete-data/delete-backups/финальный бэкап/нет данных), `--remove-lan` без правила; изолированный LOCALAPPDATA.                                               |
| `win11-language.ps1`      | rc.2: выбор языка в окне параметров (COMBOBOX 3019), `setLanguage` без перезапуска сервера, persist после рестарта, откат при ошибке, CLI `--lang`/desktop.json/битый файл/64; fake-kit.                                                                                         |
| `win11-language-real.ps1` | То же на **реальном установленном app** (настоящий агент): стартовый язык из seeded `desktop.json`, переключение EN/RU/auto, `setLanguage` без перезапуска сервера (health/порт/`tray.log`), persist после рестарта, CLI `--lang`; запускается после l2, опционально `-Cleanup`. |
| `run-win11-smoke.sh`      | Оркестратор: push zip, smoke, first-run, клики UAC, cleanup; сохраняет лог и скриншоты UAC.                                                                                                                                                                                      |

## Подготовка

```bash
# из корня DigitalCharsheets
node scripts/wintray/build-wintray.mjs                 # если ещё не собран PE
node scripts/wintray/tests/windows/prepare-fake-kit.mjs
```

`prepare-fake-kit.mjs` берёт `runtime/node.exe`:

1. `--node /path/to/node.exe` или `WIN_NODE_EXE`;
2. иначе — из кэша win-x64 комплектов
   (`../DigitalCharsheets-workspace/.temp/rel-*/dcs-*-win-x64.zip`, через
   `unzip`; на машине владельца это `rel-0.58.0`).

Для zip нужен `python3` (или `zip`); `--no-zip` оставит только каталог.
Выход: `scripts/wintray/build/win11-smoke/fake-kit.zip` (~35 МБ; каталог
`build/` в git не входит).

Проверить фейкового агента локально (без Windows) можно обычным Node:
он говорит по протоколу с любым NDJSON-клиентом (`status/start/open/stop/
restart/quit`), маркеры пишет в `DCS_FAKE_STATE_DIR`.

## Запуск через win11-stand

Сессия RDP должна быть поднята (`win11-stand.sh up`), либо добавьте
`--with-session` (тогда оркестратор сам сделает `up`/`down`). Сам RDP
оркестратор не открывает, если сессия уже есть.

```bash
# одной командой: prepare (если zip нет) + push + smoke + LAN/UAC + cleanup
bash scripts/wintray/tests/windows/run-win11-smoke.sh

# если сессия ещё не поднята
bash scripts/wintray/tests/windows/run-win11-smoke.sh --with-session

# один раз перед ручными exec-запусками: положить общие функции рядом с zip
$W push scripts/wintray/tests/windows/win11-common.ps1 '%TEMP%\dcs-win11-stand\win11-common.ps1'

# только основной сценарий, без первого входа/параметров/языка и LAN/UAC
bash scripts/wintray/tests/windows/run-win11-smoke.sh --skip-lan --skip-firstrun --skip-settings --skip-language

# без LAN/UAC, но с первым входом/автозапуском, этапами 7–9 и языком
bash scripts/wintray/tests/windows/run-win11-smoke.sh --skip-lan

# пересобрать kit и прогнать заново
bash scripts/wintray/tests/windows/run-win11-smoke.sh --rebuild

# этап 10 на уже установленном app (после installer-smoke l2; стенд поднят):
# helper + test-hook ветки --uninstall-data, изолированный LOCALAPPDATA
$W push scripts/wintray/tests/windows/win11-common.ps1 '%TEMP%\dcs-win11-stand\win11-common.ps1'
$W push scripts/wintray/tests/windows/win11-uninstall.ps1 '%TEMP%\dcs-win11-stand\win11-uninstall.ps1'
$W exec -t 300 --file scripts/wintray/tests/windows/win11-uninstall.ps1

# если UAC-диалог на стенде появляется дольше 4 с
bash scripts/wintray/tests/windows/run-win11-smoke.sh --uac-delay 7
```

Оркестратор:

1. пушит `fake-kit.zip` в `%TEMP%\dcs-win11-stand\fake-kit.zip`;
2. push-ит `win11-common.ps1` в `%TEMP%\dcs-win11-stand\win11-common.ps1`
   (сценарии запускаются одним `payload.ps1` и подключают его dot-source);
3. запускает `win11-smoke.ps1` (`win11-stand exec -t 240 --file ... -KitZip ...`);
4. запускает `win11-firstrun.ps1` (если не `--skip-firstrun`);
5. запускает `win11-settings.ps1` (если не `--skip-settings`);
6. запускает `win11-language.ps1` (если не `--skip-language`);
7. для LAN: `win11-lan.ps1 -Phase prepare`, ждёт `UAC_DELAY` секунд, снимает
   скриншот UAC, кликает «Да»/«Нет» по координатам харнесса
   (`WIN11_UAC_YES_X`/`WIN11_UAC_NO_X`/`WIN11_UAC_Y`, по умолчанию для
   1440×900: Да = `629,596`, Нет = `824,596`), затем `-Phase finish`;
   сценарии: cancel (`allow`, ожидается `2`), allow (`0`, правило есть),
   remove (`0`, правила нет);
8. удаляет `%TEMP%\dcs-win11-stand` (если не `--no-cleanup`).

Лог и скриншоты UAC: `scripts/wintray/build/win11-smoke/evidence/`.

### Вручную (без оркестратора)

```bash
W=../DigitalCharsheets-workspace/tools/win11-stand/win11-stand.sh
$W push scripts/wintray/build/win11-smoke/fake-kit.zip '%TEMP%\dcs-win11-stand\fake-kit.zip'
$W exec -t 240 --file scripts/wintray/tests/windows/win11-smoke.ps1 -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'

# первый вход/автозапуск (UAC не нужен):
$W exec -t 240 --file scripts/wintray/tests/windows/win11-firstrun.ps1 -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'

# параметры/порт/backup/restore/moveData (UAC не нужен):
$W exec -t 300 --file scripts/wintray/tests/windows/win11-settings.ps1 -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'

# выбор языка трея/CLI (rc.2, UAC не нужен):
$W exec -t 300 --file scripts/wintray/tests/windows/win11-language.ps1 -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'

# rc.2 на реальном установленном app (после installer-smoke l2; app установлен):
$W push scripts/wintray/tests/windows/win11-language-real.ps1 '%TEMP%\dcs-win11-stand\win11-language-real.ps1'
$W exec -t 300 --file scripts/wintray/tests/windows/win11-language-real.ps1

# LAN cancel (UAC «Нет»):
$W exec -t 90 --file scripts/wintray/tests/windows/win11-lan.ps1 -Action allow -Phase prepare -ExpectedExit 2 -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'
sleep 4; $W shot scripts/wintray/build/win11-smoke/evidence/lan-cancel-uac.png
$W click 824 596
$W exec -t 120 --file scripts/wintray/tests/windows/win11-lan.ps1 -Action allow -Phase finish -ExpectedExit 2

# LAN allow (UAC «Да»), ожидается 0 и правило:
$W exec -t 90 --file scripts/wintray/tests/windows/win11-lan.ps1 -Action allow -Phase prepare -ExpectedExit 0 -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'
sleep 4; $W click 629 596
$W exec -t 120 --file scripts/wintray/tests/windows/win11-lan.ps1 -Action allow -Phase finish -ExpectedExit 0

# LAN remove (UAC «Да»), ожидается 0 и правило отсутствует:
$W exec -t 90 --file scripts/wintray/tests/windows/win11-lan.ps1 -Action remove -Phase prepare -ExpectedExit 0 -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'
sleep 4; $W click 629 596
$W exec -t 120 --file scripts/wintray/tests/windows/win11-lan.ps1 -Action remove -Phase finish -ExpectedExit 0

$W exec -t 60 --file scripts/wintray/tests/windows/win11-lan.ps1 -Phase cleanup
$W cleanup
```

Координаты UAC зависят от `WIN11_SIZE` (по умолчанию 1440×900) и раскладки
диалога; при первом прогоне сверьтесь со скриншотом. Если клик не попал,
`finish` подождёт 70 с и упадёт с `-999`; повторите фазу.

## Изоляция и безопасность

- `win11-smoke.ps1` уводит `LOCALAPPDATA` в `%TEMP%\dcs-win11-stand\wintray-smoke\localappdata`
  (там `tray.log`/`desktop-agent.log`), `APPDATA` — в `...\wintray-smoke\appdata`
  (там Startup-ярлык), а `DCS_FAKE_STATE_DIR` — в `...\wintray-smoke\state`.
  `win11-lan.ps1` изолирует `LOCALAPPDATA`/`APPDATA` в
  `...\wintray-lan\localappdata`/`appdata`, `win11-firstrun.ps1` — в
  `...\wintray-firstrun`. Важно: UAC-elevated helper не наследует
  переопределённый `LOCALAPPDATA`, поэтому outer в LAN-режиме передаёт ему
  внутренний `--tray-log "<изолированный tray.log>"`; elevated-ветка пишет в
  тот же изолированный журнал. Реальные `%LOCALAPPDATA%\DigitalCharsheets` и
  Startup пользователя не читаются и не меняются.
- Убиваются только процессы, чей image path лежит в тестовой папке
  `fake-kit`; чужие `node.exe`/`cmd.exe` не трогаются.
- `win11-smoke.ps1` не меняет firewall. LAN-сценарий создаёт/удаляет только
  правило `Digital Character Sheets (LAN)`; после remove оно отсутствует.
  Если на стенде правило уже было до теста, remove его удалит — проверьте
  `netsh advfirewall firewall show rule name="Digital Character Sheets (LAN)"`
  до прогона (на тестовом стенде правила быть не должно).
- `run-win11-smoke.sh` удаляет `%TEMP%\dcs-win11-stand` (каталог харнесса) по
  завершении, если не указан `--no-cleanup`.

## Тестовый хук меню

`DCS_TRAY_TEST_HOOK=1` включает приём зарегистрированного сообщения
`DigitalCharsheets.Tray.TestCommand`: `wParam` — ID пункта меню
(`1004` stop, `1005` restart, `1013` exit, `1001` open app, `1002` open
connect, `1003` start, `1008` allow LAN, `1010`/`1011` папка/журнал,
`1012` данные первого входа, `1014` автозапуск), и трей выполняет тот же
`OnMenuCommand`, что и при клике. Без переменной окружения сообщение
игнорируется; в обычной поставке переменная не выставляется.

Диалог первого входа (`IDD_FIRST_RUN`) ищется по классу `#32770` и PID трея;
контролы: `IDC_FR_COPY=2006`, `IDC_FR_OPEN=2007`, `IDC_FR_AUTOSTART=2008`,
`IDC_FR_CLOSE=2009`; `win11-firstrun.ps1` шлёт `WM_COMMAND` с этими ID.
Фейковый агент в базовом сценарии отдаёт `hasCredentials=true`,
`firstRunSeen=true` (авто-диалог не блокирует прогон); `win11-firstrun.ps1`
выставляет `DCS_FAKE_HAS_CREDENTIALS=1`, `DCS_FAKE_FIRST_RUN_UNSEEN=1`.
`win11-language.ps1` использует fake-agent (`DCS_FAKE_PORT=31103`,
`DCS_FAKE_HAS_CREDENTIALS=1`) и `DCS_FAKE_SET_LANGUAGE_ERROR=1` для проверки
отката выбора при ошибке `setLanguage`; `desktop.json` пишется/читается в
изолированном `LOCALAPPDATA`. Реальный инсталлятор/деинсталлятор (`seeding`
`desktop.json`, диалог языка NSIS, `--lang` в `--uninstall-data`) проверяются
в `installer-smoke.ps1` l2 и ручной приёмке.
`win11-settings.ps1` использует только тестовые env при `DCS_TRAY_TEST_HOOK=1`:
`DCS_TRAY_TEST_MOVE_TARGET` (вместо folder picker), `DCS_TRAY_TEST_RESTORE_PATH`
(вместо file picker), `DCS_FAKE_BUSY_PORT=31113` (port_busy),
`DCS_FAKE_CLEANUP_PENDING=1` (cleanupPending), `DCS_FAKE_RECOVERY=cleanup`
(recovery-событие на старте); подтверждения и progress-диалоги проходятся
реальными кликами по кнопкам `IDYES`/`IDOK`/`BM_CLICK` (у MB_OK кнопка «ОК»
имеет control id 2, а не 1 — проверено на Win11).

`win11-uninstall.ps1` использует test-only env `--uninstall-data` (только при
`DCS_TRAY_TEST_HOOK=1`): `DCS_TRAY_TEST_UNINSTALL_CHOICES` (`inspect`, `keep`,
`cancel`, `delete-data`, `delete-backups`, `backup`, `no-backup`) и
`DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR`; без `CHOICES`/`AUTO` трей показывает
интерактивные диалоги. Скрипт не трогает реальный `%LOCALAPPDATA%` и
установленный app: для дочерних процессов LOCALAPPDATA/APPDATA указывают на
`%TEMP%\dcs-win11-stand\wintray-uninstall\...`; helper берёт цели оттуда.
Это позволяет детерминированно проверить stop/restart/exit без кликов по
трею/меню. Хук описан в основном `scripts/wintray/README.md`.

Маркеры фейкового агента (в `DCS_FAKE_STATE_DIR`): `agent.pid`, `child.pid`,
`state.json`, `commands.log`, `events.log`, `open.log`,
`data/logs/server.log`. `open.log` — замена браузеру: одна строка JSON на
`open` (`target`, `url`).

## Ожидаемый вывод

Основной сценарий печатает `PASS …`/`FAIL …` и заканчивается
`SMOKE RESULT: PASSED (N checks)`; первый вход — `FIRST-RUN RESULT: PASSED
(N checks)`; LAN-фазы — `LAN RESULT: PASSED (N checks)`; оркестратор —
`RESULT: PASSED` и пути лога/скриншотов. Оркестратор требует и код `0`, и
соответствующий маркер (`SMOKE RESULT`/`FIRST-RUN RESULT`/`LAN RESULT`/
`PREPARE_OK`), чтобы parse error или ненулевой код не дали ложный PASS.
`win11-settings.ps1` печатает `PASS …`/`FAIL …` и заканчивается
`SETTINGS RESULT: PASSED (N checks)`; при падении — диагностика
(`state.json`, `commands.log`, `tray.log`, `desktop-agent.log`, процессы kit).
Оркестратор требует и код `0`, и маркер `SETTINGS RESULT: PASSED`.
`win11-language.ps1` печатает `PASS …`/`FAIL …` и заканчивается
`LANGUAGE RESULT: PASSED (N checks)`; при падении — `state.json`,
`desktop.json`, `commands.log`, `tray.log`. Оркестратор требует код `0` и
маркер `LANGUAGE RESULT: PASSED`.
`win11-uninstall.ps1` печатает `PASS …`/`FAIL …` и заканчивается
`UNINSTALL RESULT: PASSED (N checks)`; при падении — `tray.log`, stderr
helper'а и дерево изолированного WorkRoot.
При падении `win11-smoke.ps1` печатает диагностику: `state.json`,
`commands.log`, `open.log`, `tray.log`, `desktop-agent.log`, список процессов
из kit.

## Ограничения и подводные камни

- Хук проверяет логику меню, но не реальные клики и не отрисовку иконки/
  tooltip/balloon; для них — ручной сценарий/скриншоты (win11-stand `shot`,
  `click`, `key`).
- `win11-lan.ps1` кликает UAC по координатам харнесса; при другом разрешении/
  масштабе/локали измените `WIN11_UAC_*` или `--uac-delay`.
- `--remove-lan` при наличии правила запрашивает UAC (отмена UAC на remove не
  входит в автоматический сценарий); при отсутствии правила UAC не нужен —
  это проверяет `win11-smoke.ps1` на базовой линии и `win11-uninstall.ps1`.
- `--shutdown` ищет окно только в текущей сессии/рабочем столе; сценарий
  запускает всё в одной RDP-сессии.
- Скорость: push ~35 МБ zip по drive redirection может занять десятки секунд;
  `win11-stand push` имеет таймаут 90 с. Если не укладывается — используйте
  уже распакованный kit на Windows (`-KitDir`) или увеличьте таймаут харнесса.
- Фейковый «сервер» — это `runtime\node.exe -e setInterval(...)`, а не
  HTTP-сервер; health/порт не проверяются (это делает реальный kit/этап 2).
- Первый вход: `win11-firstrun.ps1` проверяет пароль по буферу обмена (текст
  read-only полей в чужом процессе надёжно не читается), а также отсутствие
  пароля в файлах состояния/логах. Реальный вид диалога/DPI/EN-RU — вручную
  (скриншот через `win11-stand shot`).
- Автозапуск: ярлык создаётся в изолированном `%APPDATA%`; на реальном
  профиле проверяется вручную/после установки. `--background` из ярлыка не
  запускается сценарием (проверяются target/args ярлыка).
- `win11-smoke.ps1` не должен запускаться одновременно с другими тестами,
  использующими RDP-сессию; `run-win11-smoke.sh` предполагает одну сессию.
- `win11-language.ps1`: `auto` проверяется на RU Windows (язык стенда);
  переключение языка Windows/EN-локаль не выполняются. Tooltip/меню трая
  через `Shell_NotifyIcon` не читаются — проверяются окно параметров, статус,
  `desktop.json`, `commands.log` и отсутствие рестарта сервера; общий `lang_`
  для меню/tooltip покрыт контрактными тестами. Ошибка `setLanguage` —
  fake-env; реальный `invalid_language`/`settings_corrupt` — unit-тесты
  data-ops/реальный app по согласованию с l2.
- `win11-language-real.ps1` требует установленный app с rc.2 PE и новыми
  `desktop-agent.mjs`/`desktop-settings.mjs` (иначе `setLanguage` вернёт
  `unknown_command` — это старый kit, не баг C++). Меняет реальный
  `desktop.json`/данные; запускается после `installer-smoke` l2; `-Cleanup`
  делает `uninstall.exe /S` + удаление appdata. Стартовый язык проверяется по
  seeded `desktop.json` (en/ru/auto), `auto` — на RU Windows; ошибка/откат
  `setLanguage` — на fake-kit (`win11-language.ps1`), т.к. реальный агент
  валиден.
- `win11-uninstall.ps1` требует **установленный** app с `desktop-uninstall.mjs`
  (`runtime\node.exe`, `desktop-ops.mjs`, `desktop-settings.mjs`,
  `launcher.mjs`); на фейковом kit он не запускается. Скрипт изолирует
  LOCALAPPDATA/APPDATA на `%TEMP%\dcs-win11-stand\wintray-uninstall` и не
  трогает установленный app/реальный профиль; portable `app\data` в app
  должен отсутствовать (иначе helper включит его в цели — скрипт откажется
  запускаться). Нативные MessageBox/folder picker интерактивного
  `--uninstall-data` автоматизируются только test-hook env; ручной GUI-прогон
  — ниже.
- `win11-settings.ps1`: нативные `IFileOpenDialog` (выбор папки/архива)
  заменены тестовыми env-переменными (см. выше); сам выбор папки/файла —
  стандартный диалог ОС, проверяется вручную/на реальном kit. Текст
  MessageBox/статиков читается через `WM_GETTEXT`/`WM_SETTEXT`; при другой
  локали Windows проверки текста (`Перенос`, `бэкап`, `Восстановление`)
  ориентируются на русскую UI-локаль стенда.

## Ручной GUI-прогон `--uninstall-data` (этап 10)

Автоматический `win11-uninstall.ps1` проверяет helper и test-hook ветки; сами
диалоги (MessageBox + folder picker) проверяются вручную на установленном app
(после `installer-smoke` l2 или установки setup):

1. Убедиться, что трей остановлен (`dcs-tray.exe --shutdown --report-running`),
   а в данных/бэкапах есть тестовые файлы (можно создать вручную в
   `%LOCALAPPDATA%\DigitalCharsheets\data` и `...\backups`; секреты не
   нужны). Запустить `%LOCALAPPDATA%\DigitalCharsheets\app\dcs-tray.exe
--uninstall-data --app-dir "%LOCALAPPDATA%\DigitalCharsheets\app"`.
2. **Keep по умолчанию**: «Удалить данные?» → «Нет»; «Удалить резервные
   копии?» → «Нет»; итогового MessageBox нет, код `0`, файлы на месте.
   Скриншот первого вопроса — в `reports/wintray/`.
3. **Удаление данных + финальный бэкап**: «Да» → «Создать финальную
   резервную копию?» → «Да» → folder picker (старт в
   `Documents\Digital Character Sheets Backups`; можно согласиться с папкой
   по умолчанию или выбрать свою) → «Удалить резервные копии?» → «Нет»;
   итоговый MessageBox: путь(и) финального архива, удалённые данные,
   сохранённые бэкапы; проверить, что архив `.tar.gz` существует, а data
   удалена. Скриншоты: вопрос о бэкапе, picker, итог.
4. **Удаление бэкапов при сохранении данных**: «Удалить данные?» → «Нет» →
   «Удалить резервные копии?» → «Да»; итог: удалённые бэкапы, сохранённые
   данные.
5. **Отмена**: в вопросе о данных или бэкапах нажать «Отмена» (или закрыть
   окно вопроса) → код `2`, ничего не удалено; `uninstall.exe` показывает
   «удаление отменено» и Abort.
6. **Без данных/бэкапов**: удалить оба каталога, запустить
   `--uninstall-data` — диалогов нет, код `0`.
7. **Отказ от финального бэкапа**: «Удалить данные?» → «Да» → «Создать
   финальную резервную копию?» → «Нет» → «Удалить данные без финальной
   резервной копии?» → «Да» (удаляет без архива) или «Нет» (данные
   сохраняются; default — «Нет»).
8. **Отмена picker'а**: «Создать финальную резервную копию?» → «Да» → в
   picker'е «Отмена» → вопрос «Удалить данные без финальной резервной
   копии?» default «Нет».

Для проверки кодов/вывода без кликов используйте test-hook env и
`win11-uninstall.ps1`; `/S`-удаление и вызов `--uninstall-data` из
`uninstall.exe` проверяются в `installer-smoke.ps1` l2.
