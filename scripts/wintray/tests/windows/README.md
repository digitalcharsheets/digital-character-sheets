# Windows-smoke трея на фейковом kit (Win11)

Автоматизированная проверка `dcs-tray.exe` на живой Windows 11 через
`win11-stand` (`../DigitalCharsheets-workspace/tools/win11-stand/`). Настоящий
Next/агент не нужны: в фейковом kit вместо агента — `fake-agent.mjs` (копия
`launcher.mjs`), который говорит по `PROTOCOL.md` и пишет маркеры вместо
браузера/сервера.

Что проверяется:

- CLI: `--version`, `--help`, неизвестный аргумент (`64`), относительный
  `--app-dir` (`64`), `--shutdown` при незапущенном трее (`0`);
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
  браузер (`open`), трей остаётся один.

Что **не** проверяется этим сценарием (ручная приёмка/реальный kit):

- реальный `launcher.mjs --desktop-agent` и Next-сервер (этапы 2–3, отдельный
  прогон с настоящим kit от lead);
- визуальный вид иконки/tooltip/balloon и клики по реальному меню — хук
  заменяет клики, чтобы сценарий был детерминированным; иконки/меню
  проверяются вручную (скриншоты в `reports/wintray/`);
- `WM_QUERYENDSESSION`/`WM_ENDSESSION` (реальный logoff стенда).

## Файлы

| Файл | Назначение |
| --- | --- |
| `fake-agent.mjs` | Фейковый NDJSON-агент; в kit копируется как `launcher.mjs`. |
| `prepare-fake-kit.mjs` | Собирает `scripts/wintray/build/win11-smoke/fake-kit/` и `fake-kit.zip` (dcs-tray.exe, fake launcher, `runtime/node.exe` из кэша, package.json). |
| `win11-common.ps1` | Общие функции сценариев (`Pass`/`Check`/`Wait-Until`/чтение JSON/сброс состояния/P-вызовы); оркестратор push-ит его в `%TEMP%\dcs-win11-stand`, сценарии подключают dot-source. |
| `win11-smoke.ps1` | Основной сценарий (CLI/запуск/stop/restart/exit/background/shutdown/старый процесс/нет node). |
| `win11-lan.ps1` | LAN/UAC фазы: `prepare` → клик UAC с хоста → `finish` → `cleanup`. |
| `run-win11-smoke.sh` | Оркестратор: push zip, `exec --file`, клики UAC, cleanup; сохраняет лог и скриншоты UAC. |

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

# только основной сценарий, без LAN/UAC
bash scripts/wintray/tests/windows/run-win11-smoke.sh --skip-lan

# пересобрать kit и прогнать заново
bash scripts/wintray/tests/windows/run-win11-smoke.sh --rebuild

# если UAC-диалог на стенде появляется дольше 4 с
bash scripts/wintray/tests/windows/run-win11-smoke.sh --uac-delay 7
```

Оркестратор:

1. пушит `fake-kit.zip` в `%TEMP%\dcs-win11-stand\fake-kit.zip`;
2. push-ит `win11-common.ps1` в `%TEMP%\dcs-win11-stand\win11-common.ps1`
   (сценарии запускаются одним `payload.ps1` и подключают его dot-source);
3. запускает `win11-smoke.ps1` (`win11-stand exec -t 240 --file ... -KitZip ...`);
4. для LAN: `win11-lan.ps1 -Phase prepare`, ждёт `UAC_DELAY` секунд, снимает
   скриншот UAC, кликает «Да»/«Нет» по координатам харнесса
   (`WIN11_UAC_YES_X`/`WIN11_UAC_NO_X`/`WIN11_UAC_Y`, по умолчанию для
   1440×900: Да = `629,596`, Нет = `824,596`), затем `-Phase finish`;
   сценарии: cancel (`allow`, ожидается `2`), allow (`0`, правило есть),
   remove (`0`, правила нет);
5. удаляет `%TEMP%\dcs-win11-stand` (если не `--no-cleanup`).

Лог и скриншоты UAC: `scripts/wintray/build/win11-smoke/evidence/`.

### Вручную (без оркестратора)

```bash
W=../DigitalCharsheets-workspace/tools/win11-stand/win11-stand.sh
$W push scripts/wintray/build/win11-smoke/fake-kit.zip '%TEMP%\dcs-win11-stand\fake-kit.zip'
$W exec -t 240 --file scripts/wintray/tests/windows/win11-smoke.ps1 -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'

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
  (там `tray.log`/`desktop-agent.log`), а `DCS_FAKE_STATE_DIR` — в
  `...\wintray-smoke\state`. Реальный `%LOCALAPPDATA%\DigitalCharsheets` не
  читается и не меняется.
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
connect, `1003` start, `1008` allow LAN, `1010`/`1011` папка/журнал), и трей
выполняет тот же `OnMenuCommand`, что и при клике. Без переменной окружения
сообщение игнорируется; в обычной поставке переменная не выставляется.
Это позволяет детерминированно проверить stop/restart/exit без кликов по
трею/меню. Хук описан в основном `scripts/wintray/README.md`.

Маркеры фейкового агента (в `DCS_FAKE_STATE_DIR`): `agent.pid`, `child.pid`,
`state.json`, `commands.log`, `events.log`, `open.log`,
`data/logs/server.log`. `open.log` — замена браузеру: одна строка JSON на
`open` (`target`, `url`).

## Ожидаемый вывод

Основной сценарий печатает `PASS …`/`FAIL …` и заканчивается
`SMOKE RESULT: PASSED (N checks)`; LAN-фазы — `PASS …` и
`LAN RESULT: PASSED (N checks)`; оркестратор — `RESULT: PASSED` и пути лога/
скриншотов. При падении `win11-smoke.ps1` печатает диагностику: `state.json`,
`commands.log`, `open.log`, `tray.log`, `desktop-agent.log`, список процессов
из kit.

## Ограничения и подводные камни

- Хук проверяет логику меню, но не реальные клики и не отрисовку иконки/
  tooltip/balloon; для них — ручной сценарий/скриншоты (win11-stand `shot`,
  `click`, `key`).
- `win11-lan.ps1` кликает UAC по координатам харнесса; при другом разрешении/
  масштабе/локали измените `WIN11_UAC_*` или `--uac-delay`.
- `--remove-lan` всегда запрашивает UAC (проверка правила идёт в elevated-
  процессе); отмена UAC на remove не входит в автоматический сценарий.
- `--shutdown` ищет окно только в текущей сессии/рабочем столе; сценарий
  запускает всё в одной RDP-сессии.
- Скорость: push ~35 МБ zip по drive redirection может занять десятки секунд;
  `win11-stand push` имеет таймаут 90 с. Если не укладывается — используйте
  уже распакованный kit на Windows (`-KitDir`) или увеличьте таймаут харнесса.
- Фейковый «сервер» — это `runtime\node.exe -e setInterval(...)`, а не
  HTTP-сервер; health/порт не проверяются (это делает реальный kit/этап 2).
