# L2 Windows installer

`scripts/l2/build-windows-installer.mjs` собирает per-user NSIS-установщик
`dcs-<version>-win-x64-setup.exe` из L1-комплекта `win-x64` (L0-stage + Node.js
runtime + `dcs-tray.exe`). Пользователь скачивает один `setup.exe`, запускает
его и получает приложение в `%LOCALAPPDATA%\DigitalCharsheets\app` с ярлыками
на `dcs-tray.exe`, автозапуском (по желанию), LAN-доступом через трей и
деинсталлятором в «Параметры → Приложения». Права администратора и UAC при
установке и удалении не нужны: UAC запрашивается только для правила
брандмауэра (`--allow-lan`), и его отмена установку не валит.

Данные лаунчер держит отдельно — в `%LOCALAPPDATA%\DigitalCharsheets\data`; ни
установщик, ни обновление, ни деинсталлятор не создают, не меняют и не удаляют
этот каталог. `desktop.json`, `data/` и `backups/` вне папки приложения
переживают обновление; `data/` не входит в payload и создаётся приложением при
первом старте.

## Состав

- **`installer.nsi`** — шаблон NSIS (MUI2, `Unicode true`,
  `RequestExecutionLevel user`). Сборщик подставляет в него версию, издателя,
  пути, helper трея, манифест и аварийный список; вручную шаблон не
  компилируется.
- **`lan-access.cmd`** — fallback-помощник LAN (ASCII-исходник, сборщик
  переводит в CRLF). Кладётся в каталог установки; основной путь — меню трея
  или `dcs-tray.exe --allow-lan`. Добавляет входящее правило брандмауэра
  только для частной сети:
  `netsh advfirewall firewall add rule name="Digital Character Sheets (LAN)"
dir=in action=allow program="%~dp0runtime\node.exe" profile=private
enable=yes`; перед этим удаляет одноимённое старое правило, чтобы повторный
  запуск был идемпотентным. Запущенный без прав помощник сам перезапускается
  через `powershell Start-Process -Verb RunAs` — UAC появляется только в этот
  момент. Без помощника Windows спросит про сеть при первом запуске сервера.
- **`build-windows-installer.mjs`** — сборщик: проверяет комплект, строит
  манифест и аварийный список, рендерит `installer.nsi` (включая `TRAY_HELPER`
  для `$PLUGINSDIR`), запускает `makensis` (NSIS 3), при необходимости
  подписывает setup.exe и печатает размер/SHA-256. Запускается из
  `release.mjs --kits --installer` или вручную:

  ```bash
  node scripts/l2/build-windows-installer.mjs \
    --kit-dir dist/dcs-0.60.0-win-x64 \
    --out dist/dcs-0.60.0-win-x64-setup.exe
  ```

  Нужен `makensis`: на Linux — пакет `nsis` (`sudo apt-get install -y nsis`), на
  Windows — установленный NSIS 3. `DCS_MAKENSIS=/path/to/makensis` важнее
  `PATH`; `7z`/`p7zip-full` для сборки не нужен. Флаги `--keep` и `--verbose`
  оставляют временный каталог с манифестом и печатают лог `makensis`.
  Helper трея берётся из комплекта (`<kit-dir>/dcs-tray.exe`); его можно
  переопределить `trayHelperPath` в API сборщика.

- **`installer-smoke.ps1`** — Windows-smoke установщика (только встроенный
  PowerShell, без npm): чистая установка `/S`, ярлыки и Startup, старая
  консольная версия, обновление поверх остановленного и запущенного трея,
  откат при занятых файлах/каталогах, восстановление после обрыва, удаление с
  сохранением `data/`, удаление данных/финальный бэкап, seeding языка
  (`desktop.json`) и `--lang`. Используется job'ом `smoke-installer` в
  `portable.yml`, ручным прогоном на Win11 и описан в `docs/testing.md`.

## Что делает установщик

Страницы: приветствие → выбор каталога → компоненты → установка → финиш
(«Запустить Digital Character Sheets», включено по умолчанию; запускает
`dcs-tray.exe` в обычном режиме — трей поднимает сервер и открывает браузер).
На странице компонентов:

| Компонент                  | По умолчанию               | Что делает                                                                                                                                                                         |
| -------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Digital Character Sheets` | включён, только для чтения | payload, `lan-access.cmd`, скрытый манифест установки, `uninstall.exe`, записи HKCU, ярлык «Пуск» → `dcs-tray.exe`; останавливает запущенное приложение и безопасно заменяет файлы |
| `Ярлык на рабочем столе`   | **включён**                | `%USERPROFILE%\Desktop\Digital Character Sheets.lnk` → `dcs-tray.exe`                                                                                                              |
| `Автозапуск при входе`     | **выключен**               | ярлык в `Startup` → `dcs-tray.exe --background` (трей в фоне, без браузера)                                                                                                        |
| `Доступ из локальной сети` | **выключен**               | `dcs-tray.exe --allow-lan --app-dir "$INSTDIR"`: один UAC, правило private для `runtime\node.exe`; отмена UAC/ошибка — сообщение, установка продолжается                           |

- **Пуск:** всегда создаётся папка `Digital Character Sheets` с одним ярлыком
  приложения (`dcs-tray.exe`). Старый LAN-ярлык («Allow LAN access» /
  «Разрешить доступ из локальной сети», обе локали) удаляется в main и в
  деинсталляторе; LAN включается из меню трея, опцией установщика или
  fallback-файлом `lan-access.cmd`. Ярлыки на `start.cmd` больше не создаются;
  сам `start.cmd` остаётся в папке как аварийный консольный запуск.
- **Автозапуск** — Startup-ярлык на `dcs-tray.exe --background`: при входе в
  Windows трей поднимает сервер в фоне без окна браузера. Источник истины для
  трея и установщика — наличие этого ярлыка; трей создаёт/удаляет его из меню
  и диалога первого входа. По умолчанию выключен.
- **Снятая галочка** «Рабочий стол» или «Автозапуск» удаляет старый ярлык,
  поставленный прошлой установкой, — состояние галочки совпадает с
  результатом.
- **Каталог установки:** по умолчанию
  `%LOCALAPPDATA%\DigitalCharsheets\app`; на странице выбора его можно
  изменить. Путь запоминается в `HKCU\Software\DigitalCharsheets\InstallDir`,
  и следующее обновление предлагает его же. Установка в корень диска
  отвергается: staging/откат рядом с ним небезопасны.
- **LAN:** отмена UAC (код 2) и отсутствие `runtime\node.exe` (код 3)
  показывают сообщение и не отменяют установку. Правило добавляет сам трей
  (UAC-подтверждение один раз); `lan-access.cmd` остаётся fallback-файлом.
  `ExecShell "runas" lan-access.cmd` из установщика убран.
- **Финиш:** `MUI_FINISHPAGE_RUN`/`RunApp` запускают `$INSTDIR\dcs-tray.exe` в
  обычном режиме (с браузером). В тихом режиме `/S` страницы нет, и свежая
  установка приложение не запускает.

### Обновление

Закрывать приложение перед обновлением не обязательно: установщик сам
останавливает трей и сервер. До изменения файлов helper, извлечённый из
`setup.exe` в `$PLUGINSDIR`, вызывает

```text
dcs-tray.exe --shutdown --report-running --app-dir "$INSTDIR"
```

и смотрит на код возврата (helper из старой установленной папки не
используется — у старой версии может не быть `--report-running` и даже самого
`dcs-tray.exe`):

| Код | Значение                                                                    | Что делает установщик                                                        |
| --- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `0` | приложение не запущено                                                      | заменяет файлы; в `/S` приложение не стартует                                |
| `4` | трей был запущен и штатно остановлен                                        | заменяет файлы и запускает трей в фоне (`--background`, без браузера в `/S`) |
| `2` | найдены процессы старой консольной версии из папки app (`runtime\node.exe`) | сообщение и **Abort до удаления/замены файлов**; процессы не убиваются       |
| `1` | таймаут/ошибка helper                                                       | сообщение и **Abort до изменения файлов**                                    |

Порядок и откат:

- **Дефолтная папка** (`...\DigitalCharsheets\app`): payload, `lan-access.cmd`,
  манифест и `uninstall.exe` распаковываются в `app.staging` рядом с app и
  проверяются (`dcs-tray.exe`, `launcher.mjs`, `desktop-agent.mjs`,
  `desktop-ops.mjs`, `desktop-protocol.mjs`, `desktop-settings.mjs`,
  `desktop-uninstall.mjs`, `start.js`, `runtime\node.exe`, `server.js`,
  `package.json`, `start.cmd`, `lan-access.cmd`, манифест, `uninstall.exe`). Затем старый app переименовывается в `app.old`,
  `app.staging` — в `app`; portable `app\data` переносится из `app.old` в новый
  app; обязательные файлы проверяются ещё раз; только после этого `app.old`
  удаляется (best-effort). Если не удался rename/проверка/перенос data,
  новый app убирается, `app.old` возвращается на место вместе с `data/`,
  установка завершается с ненулевым кодом и сообщением. Занятый файл
  (антивирус, чужой процесс) не оставляет «полуприложение».
- **Прерванное обновление:** если после сбоя остались `app.old` с `launcher.mjs`
  и/или portable `data/`, следующий запуск восстановит старый app (с данными)
  вместо удаления единственной копии данных. Запертые `app.staging`/`app.old`
  останавливают установку сообщением до касания текущего app.
- **Кастомная папка:** payload распаковывается в `$INSTDIR\.dcs-staging` и
  проверяется; старый манифест откладывается в `old-manifest.txt`, удаляются
  только перечисленные в нём файлы, затем staged-файлы, манифест и
  `uninstall.exe` переносятся на место. Чужие файлы и `data/` не трогаются;
  без манифеста (первая установка в чужую папку) ничего не удаляется. При
  сбое старый манифест возвращается (чтобы следующий запуск завершил
  очистку), установка прерывается; часть старых файлов в этом редком случае
  может быть уже заменена — это ограничение манифестной логики.
- **Выборы «Рабочий стол»/«Автозапуск»** при обновлении берутся из фактических
  `.lnk`-файлов: есть ярлык — галочка выбрана, нет — снята. Обновление не
  выключает и не включает их молча. Чистая установка (включая `/S`) сохраняет
  дефолты: рабочий стол вкл, автозапуск выкл. `/S`-обновление следует
  фактическим ярлыкам.
- **Старая консольная версия** (процесс `runtime\node.exe` из app): установщик
  не убивает его молча, показывает сообщение и прерывается до удаления
  файлов — одноразовый переход с `start.cmd` на трей.
- `desktop.json`, `%LOCALAPPDATA%\DigitalCharsheets\data` и `backups/` не
  перезаписываются и не удаляются.

### Тихий режим

- `setup.exe /S` на чистой машине: рабочий стол вкл, автозапуск и LAN выкл,
  приложение не запускается, браузер не открывается.
- `setup.exe /S` при существующей установке: выборы берутся из ярлыков; если
  трей работал (`--report-running` → 4), после замены он запускается в фоне
  (`dcs-tray.exe --background`) без браузера. Если приложение не работало,
  ничего не запускается.
- Для `/D=<folder>` (последний параметр, без кавычек) установка идёт в
  кастомную папку по манифестной логике.
- Все `MessageBox` имеют `/SD IDOK`: в `/S` они не блокируют установку, а
  ошибки приводят к `Abort` и коду выхода 2.
- Диалог языка в `/S` не показывается: `$LANGUAGE` берётся из сохранённого
  `HKCU\Software\DigitalCharsheets\InstallerLanguage` или из языка Windows;
  на чистой установке из него же сеется `desktop.json` (`ru` для 1049, иначе
  `en`), обновление `desktop.json` не трогает.
- `uninstall.exe /S` не показывает UI и не вызывает интерактивный
  `--uninstall-data`: `data/`, portable `app\data` и `backups/` сохраняются;
  удаляются app/ярлыки/Startup/`desktop.json`/`data-move.json`/HKCU; правило LAN
  не трогается helper'ом (UAC нет).

## Язык установщика и трея

- **Диалог языка установщика** — стандартный MUI `LangDLL`
  (`MUI_LANGDLL_REGISTRY_ROOT HKCU`, ключ `${APP_KEY}`,
  `MUI_LANGDLL_REGISTRY_VALUENAME "InstallerLanguage"`,
  `MUI_LANGDLL_ALWAYSSHOW`): показывается при **каждом** интерактивном запуске
  (English / Русский), сохранённый язык — предвыбранное значение; заголовок и
  подсказка двуязычны. `!insertmacro MUI_LANGDLL_DISPLAY` +
  `MUI_LANGDLL_SAVELANGUAGE` в `.onInit` (сохранение — до любых изменений);
  Cancel обрабатывает сам MUI (`Abort` до записи языка/файлов).
  `MUI_RESERVEFILE_LANGDLL` резервирует `LangDLL.dll`. В `/S` диалог
  пропускается, используется сохранённый/системный `$LANGUAGE`.
- **Деинсталлятор** помнит язык установщика: `un.onInit` с
  `!insertmacro MUI_UNGETLANGUAGE` — при сохранённом `InstallerLanguage` UI
  без диалога, без сохранённого — диалог (интерактивно) или язык Windows
  (`/S`). Cancel диалога — выход без изменений.
- **`$DCS_LANG`**: `$LANGUAGE == 1049` → `ru`, иначе `en` (задаётся в `.onInit`
  и `un.onInit`). Передаётся как `--lang $DCS_LANG` во все вызовы helper'а:
  `--shutdown --report-running`, `--allow-lan`, `--uninstall-data`,
  `--remove-lan` (C++ принимает `--lang en|ru` в CLI-режимах; для
  GUI/`--background` не передаётся — там конфликт, код 64).
- **Seeding `desktop.json`** (язык трея): до касания файлов в главной секции
  определяется `$DCS_IS_UPDATE` — манифест, `dcs-tray.exe` или `launcher.mjs`
  в `$INSTDIR` (реестр намеренно не используется: пустая папка со старым
  `InstallDir` — чистая установка). Только при `$DCS_IS_UPDATE == 0` и
  отсутствии `%LOCALAPPDATA%\DigitalCharsheets\desktop.json` создаётся
  каталог и атомарно (`desktop.json.dcs-setup.tmp` → `Rename`) пишется
  минимальный `{"version":1,"language":"en"|"ru"}`. Обновление и существующий
  `desktop.json` (например `language:"auto"`) не трогаются; обновление без
  `desktop.json` его не создаёт. Ошибка `FileOpen`/`Rename` — только
  `DetailPrint` (не фатальна), tmp удаляется. Seeding — после установки
  payload/проверки файлов/записей реестра, до `SectionEnd`.
- **Трей** читает `desktop.json.language` (`auto|en|ru`, по умолчанию `auto` =
  язык Windows) при старте и в CLI-режимах; `--lang` перекрывает файл на один
  вызов. Окно параметров трея меняет язык сразу (`setLanguage`), без
  перезапуска сервера; `auto` следует языку Windows. Детали — в
  `scripts/wintray/README.md` и `docs/lan.md`.
- **`/S` и seeding:** на чистой `/S` с `InstallerLanguage=1049` → `ru`,
  `1033` → `en`; без сохранённого языка — язык Windows. После `/S`-удаления
  `HKCU\Software\DigitalCharsheets` (включая `InstallerLanguage`) удаляется.

## Деинсталлятор

Запись в «Параметры → Приложения» (HKCU, без прав администратора):
`DisplayName`, `DisplayVersion`, `Publisher`, `DisplayIcon`,
`InstallLocation`, `UninstallString` (`"$INSTDIR\uninstall.exe"`),
`QuietUninstallString` (`"$INSTDIR\uninstall.exe" /S`), `NoModify=1`,
`NoRepair=1`, `EstimatedSize`. `uninstall.exe` лежит в каталоге установки.
В `REQUIRED_KIT_FILES` и проверке установленной папки с этапа 10 входит
`desktop-uninstall.mjs` (Node-помощник удаления данных/финального бэкапа; в kit
его кладёт `archive-docs`/`release`).

Язык деинсталлятора: `un.onInit` с `MUI_UNGETLANGUAGE` берёт сохранённый
`InstallerLanguage` (без диалога); если язык не сохранён — интерактивно
показывается диалог, в `/S` используется язык Windows. Отмена диалога — выход
без изменений. Выбранный язык (`$DCS_LANG`) передаётся как `--lang` во все
вызовы helper'а (`--shutdown`, `--uninstall-data`, `--remove-lan`), поэтому
диалоги данных/финального бэкапа и сообщения совпадают с UI деинсталлятора.

Порядок интерактивного удаления:

1. **Остановка.** Установленный `dcs-tray.exe --shutdown --report-running
--app-dir "$INSTDIR"` останавливает трей и сервер. Старая консольная версия
   (код 2) или неостановленный трей/таймаут (код 1) — сообщение и Abort **до**
   удаления файлов. Код 0 (не запущено) и 4 (трей остановлен) — продолжаем.
2. **Решение по данным** (до удаления файлов app; только интерактивно).
   Установленный `dcs-tray.exe --uninstall-data --app-dir "$INSTDIR"` показывает
   нативные диалоги: удалять ли данные (по умолчанию **Нет** — сохранить);
   если да — сделать ли финальный бэкап (по умолчанию **Да**; выбор папки
   стартует в «Документах», по умолчанию
   `Documents\Digital Character Sheets Backups`; отказ/отмена выбора — отдельное
   подтверждение «удалить без бэкапа?», по умолчанию **Нет**); отдельно —
   удалять ли бэкапы (по умолчанию **Нет**). Отмена в вопросах — код 2.
   Коды: `0` — решения применены (в т.ч. keep), продолжаем; `2` — пользователь
   отменил → сообщение и Abort (ничего не удалено); `1`/другое — ошибка →
   сообщение и Abort (файлы app не тронуты). Сам helper удаляет только
   подтверждённые `data/`, portable `app\data` и `backups/` через
   `desktop-uninstall.mjs` (безопасные пути, финальный бэкап `dcs-backup-*.tar.gz`
   - `.sha256` до удаления). Если данных/бэкапов нет — helper выходит 0 без
     диалогов. Старые установки без `desktop-uninstall.mjs` пропускают этот шаг
     (данные остаются).
3. **Удаление app и записей.** Удаляется каталог приложения (дефолтный — всё,
   кроме `data/`; кастомный — файлы из манифеста, а без манифеста — известные
   имена payload; чужие файлы и `data/` остаются), ярлыки «Пуск»/рабочий
   стол/автозапуск, старые LAN-ярлыки (обе локали), папка «Пуск» (если пуста),
   `HKCU\...\Uninstall\DigitalCharsheets`, `HKCU\Software\DigitalCharsheets`,
   `desktop.json` и `data-move.json`; пустой `%LOCALAPPDATA%\DigitalCharsheets`
   удаляется (`RMDir` без `/r`). `data/`, `backups/` и журналы остаются, если
   не удалены helper'ом по выбору.
4. **Правило брандмауэра** — best-effort, после удаления app. В интерактивном
   режиме helper из `$PLUGINSDIR` (`dcs-tray.exe --remove-lan --app-dir
"$INSTDIR"`): если правила нет — 0 без UAC; если есть — UAC-подтверждение;
   отмена UAC (2) или ошибка — сообщение, удаление продолжается. В `/S` helper
   не вызывается (UAC не показываем): выполняется только старый unelevated
   `netsh advfirewall firewall delete rule ...`; без прав правило может
   остаться — удалить вручную или `dcs-tray.exe --remove-lan`.
5. **Занятые файлы.** Если файлы приложения удалить не удалось, деинсталлятор
   останавливается **до** удаления ярлыков и реестра: запись в «Приложениях» и
   `uninstall.exe` остаются для повтора; уже принятое решение по данным
   применено. В `/S` это код 2.

Режим `/S`:

- `--uninstall-data` **не вызывается вообще** (даже если в окружении есть
  test-hook `DCS_TRAY_TEST_HOOK=1` и `DCS_TRAY_TEST_UNINSTALL_CHOICES`):
  `data/`, portable `app\data` и `backups/` всегда сохраняются, UI и UAC нет.
- Удаляются app, ярлыки, Startup, `desktop.json`, `data-move.json`, HKCU.
- Правило LAN не трогается helper'ом (только unelevated netsh best-effort).

Деинсталлятор запускается непривилегированно; NSIS копирует его в `%TEMP%` и
запускает оттуда, поэтому исходный процесс может выйти раньше работы — smoke и
CI ждут исчезновения файлов/ярлыков/реестра/`desktop.json`/`data-move.json`.

### Тестовый хук `--uninstall-data` (только для smoke)

C++-helper при `DCS_TRAY_TEST_HOOK=1` пропускает диалоги/пикер и применяет те же
решения по env:

- `DCS_TRAY_TEST_UNINSTALL_CHOICES` — токены через запятую: `keep` (ничего не
  удалять), `delete-data`, `delete-backups`, `backup` (с `delete-data` —
  финальный бэкап), `no-backup` (с `delete-data` — без бэкапа), `cancel`
  (сразу exit 2), `inspect` (JSON `--inspect`, exit 0); без токенов — keep.
- `DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR` — абсолютный путь финального бэкапа
  (только с `backup`).
- В test-режиме stdout — одна JSON-строка helper'а (`inspect`/`execute`), коды
  `0`/`2`/`1` те же; без env — только нативный UI. Этот хук использует
  `installer-smoke.ps1` (ветки keep/cancel/delete/backup/no-data) и ручные
  проверки; в продукте env не задаётся.

## Подпись и предупреждения ОС

OS-подпись (Authenticode) отложена: сертификата сейчас нет. Сборщик всё равно
поддерживает хук `DCS_SIGN_CMD`: если переменная задана, после `makensis`
выполняется команда с путём к setup.exe — вместо `{file}` или последним
аргументом; SHA-256 и размер считаются после подписи. Команда в лог не
печатается (в ней может быть пароль сертификата). Примеры:

```bash
# signtool (Windows) — путь к setup.exe добавится последним аргументом
DCS_SIGN_CMD='signtool sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 /f cert.pfx /p "$DCS_CERT_PASS"'

# osslsigncode (Linux) — {file} подставляется в команду
DCS_SIGN_CMD='osslsigncode sign -certs cert.pem -key key.pem -in {file} -out signed-setup.exe'
```

Без `DCS_SIGN_CMD` сборщик пишет в лог
`L2: подпись: DCS_SIGN_CMD не задан — setup.exe не подписан`; release-контур
передаёт необязательный секрет `DCS_SIGN_CMD` (пустой — не подписан). Пока
setup.exe не подписан, Windows SmartScreen при первом запуске скачанного файла
показывает «Unknown publisher»: **More info → Run anyway**. UAC при этом не
появляется: установщик per-user (`RequestExecutionLevel user`). Release
integrity — `SHA256SUMS` и SSH-подпись `SHA256SUMS.sig`, а не OS-подпись.

## Автоматический smoke на Windows

`setup.exe` собирается на Linux, а путь установки проверяется на
`windows-latest` в `portable.yml` (job `smoke-installer`, `needs: build`,
30 минут). Job скачивает `portable-kits` и запускает
`scripts/l2/installer-smoke.ps1 -LogDir smoke-logs`; сценарий сам находит
`portable-kits\**\dcs-*-win-x64-setup.exe`, пишет логи в `smoke-logs/` и в
`finally` останавливает процессы и убирает app/ярлыки/реестр. Job только
чекаутит репозиторий, скачивает артефакт, вызывает сценарий и на failure
выгружает `smoke-logs/` артефактом `l2-installer-smoke`; страховочный шаг
`if: always()` чистит следы установки, если скрипт упал до своего `finally`.

Что проверяет `installer-smoke.ps1` (подробно — `docs/testing.md`):

1. **Чистая установка `/S`**: файлы/версия/HKCU Uninstall, `data/` и `app\data`
   отсутствуют, приложение не запущено; старые ярлыки (`start.cmd`, оба
   LAN-ярлыка, Startup) заменены/удалены; «Пуск» (ровно один ярлык) и рабочий
   стол ведут в `dcs-tray.exe`, Startup по умолчанию отсутствует; `kit-smoke`
   из установленного app.
2. **Старая консольная версия**: `runtime\node.exe` из app → установщик
   возвращает 2, не убивает процесс, файлы и `data/` целы.
3. **Обновление поверх установки (не запущено)**: `data\smoke-keep.txt`,
   portable `app\data\portable-keep.txt`, версия и ярлыки сохраняются.
4. **Обновление поверх запущенного трея**: `--shutdown --report-running` → 4 и
   чистый останов; затем `setup.exe /S` при живом трее — код 0, health 200,
   `/api/version`, `desktop.json` (порт и `firstRunSeen`), оба sentinel'а,
   desktop и Startup (`--background`) сохранены, дерево перезапущено.
5. **Удаление при работающем трее**: `uninstall.exe /S` останавливает
   трей/сервер, удаляет файлы приложения, ярлыки, реестр, `desktop.json` и
   `data-move.json`; `data/`, portable `app\data` и `backups\` остаются;
   процессы завершены.
6. **Переустановка, сбои и восстановление**: занятый `app\server.js`
   (rename не удался) → код 2, app/data/ярлыки целы, временных папок нет;
   занятый `app.staging` → код 2 до касания app; имитация обрыва (`app.old` с
   portable data + неполный `app`) → старый app восстановлен и обновлён.
7. **Удаление данных (`--uninstall-data`, test-hook env)**: `desktop-uninstall.mjs
--inspect` (per-user + portable data), затем напрямую
   `dcs-tray.exe --uninstall-data` с `DCS_TRAY_TEST_HOOK=1` и
   `DCS_TRAY_TEST_UNINSTALL_CHOICES`: `cancel` (2, ничего не удалено), `keep`
   (0, всё цело), `delete-backups` (бэкапы удалены, data цел), `delete-data`
   (data+portable удалены, бэкапы целы), `delete-data,no-backup,delete-backups`
   (всё удалено, без финального бэкапа), `delete-data,backup,delete-backups` с
   `DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR` (архив(ы) `dcs-backup-*.tar.gz` +
   `.sha256` в папке, SHA-256 сверен, `tar -tzf`, data/portable/backups удалены),
   нет данных/бэкапов → 0 и `hasData=false`/`hasBackups=false`; копия helper'а
   (как `$PLUGINSDIR`) с `--remove-lan` без правила → 0 без UAC.
8. **Тихая деинсталляция без запущенного трея**: перед `/S` создаются
   sentinel'ы data/portable/backups и `data-move.json`, выставляются
   `DCS_TRAY_TEST_HOOK=1` и `DCS_TRAY_TEST_UNINSTALL_CHOICES=delete-data,delete-backups`
   — `/S` не должен вызывать helper: data/portable/backups целы,
   `desktop.json`/`data-move.json`/app/ярлыки/реестр удалены.
9. **Язык установщика (seeding и `--lang`)**: чистая `/S` с
   `InstallerLanguage=1049` → `desktop.json` ровно
   `{"version":1,"language":"ru"}`; `/S`-обновление с `1033` не меняет seeded
   `ru` (и сохраняет `InstallerLanguage=1033`); существующий
   `desktop.json` `{"version":1,"language":"auto"}` при чистой установке не
   перезаписывается; чистая `/S` с `1033` → `en`; обновление без
   `desktop.json` его не создаёт; `/S`-удаление сохраняет data/portable/backups
   и чистит HKCU (включая `InstallerLanguage`). Плюс `--lang`: `--shutdown
--report-running --lang en` в D, `--uninstall-data ... --lang en|ru` в H,
   `--remove-lan ... --lang en` в H8.
10. **Уборка** в `finally`: остановка процессов из app, удаление
    `%LOCALAPPDATA%\DigitalCharsheets`, ярлыков и HKCU-записей. Флаги
    `-KeepInstall`/`-KeepOnFailure` оставляют следы для разбора,
    `-SkipKitSmoke` пропускает kit-smoke (ручной прогон).

Таймауты: job — 30 минут, шаг сценария — 25; установка/обновление — до 10
минут каждое, деинсталляция — до 5, health — до 90 с. Проверить без релиза:
`portable.yml` через `workflow_dispatch` после merge (job `smoke-installer`) или
вручную на Windows:

```powershell
# Из checkout (нужен установленный Node? нет: только PowerShell и собранный setup.exe)
pwsh -NoProfile -File scripts\l2\installer-smoke.ps1 -SetupPath C:\path\dcs-0.60.0-win-x64-setup.exe -LogDir smoke-logs
# На стенде Win11 без checkout: kit-smoke пропускаем
powershell -NoProfile -ExecutionPolicy Bypass -File C:\Temp\dcs-win11-stand\installer-smoke.ps1 `
  -SetupPath C:\Temp\dcs-win11-stand\dcs-0.60.0-win-x64-setup.exe -SkipKitSmoke -LogDir C:\Temp\dcs-win11-stand\logs
```

Ручной сценарий на Win11 (интерактивные страницы, LAN UAC cancel/allow,
обновление с реальной сменой версии, кастомная папка, старый консольный
запуск, откат, удаление) описан в `docs/testing.md`; для трея остаётся
полезен `scripts/wintray/tests/windows/run-win11-smoke.sh`.

## Точечные проверки

- `tests/unit/l2-installer.test.ts` — контракт `installer.nsi`:
  per-user/UAC, каталог и данные, ярлыки «Пуск»/рабочего стола → трей,
  Startup `--background`, финиш → трей, LAN через `--allow-lan` (без
  `runas lan-access.cmd`), `lan-access.cmd` fallback, HKCU Uninstall,
  деинсталлятор (остановка трея, занятые файлы, `data/`), двуязычный UI.
- `tests/unit/l2-installer-update.test.ts` — обновление: helper из
  `$PLUGINSDIR`, `--shutdown --report-running` и коды 0/4/2/1, staging
  `app.staging`/`app.old`, перенос portable `data/`, проверка обязательных
  файлов, откат и восстановление после обрыва, кастомная папка (манифест,
  чужие файлы), сохранение выборов по ярлыкам, `/S` и `/SD IDOK`.
- `tests/unit/l2-installer-uninstall.test.ts` — этап 10: `--shutdown
--report-running` (0/4/2/1), интерактивный `--uninstall-data` (0/2/1,
  только не в `/S`, до удаления файлов), LAN через `$PLUGINSDIR --remove-lan`
  (best-effort, UAC cancel/ошибка не Abort), `/S` без helper'а и UAC,
  удаление `desktop.json`/`data-move.json`, сохранность `data/`/`backups/`/
  журналов, строки EN/RU.
- `tests/unit/l2-installer-language.test.ts` — язык 0.60.0-rc.2: `MUI_LANGDLL_*`
  (HKCU, `InstallerLanguage`, `ALWAYSSHOW`, `RESERVEFILE`), `DISPLAY` +
  `SAVELANGUAGE` в `.onInit` до изменений, `un.onInit` с `MUI_UNGETLANGUAGE`
  без побочных действий, `$DCS_LANG` (1049→ru, иначе en), `--lang $DCS_LANG`
  во всех 5 вызовах helper'а, `DCS_IS_UPDATE` по маркерам до касания файлов,
  seeding только на clean install/без `desktop.json`, атомарный tmp+rename,
  минимальный JSON, нефатальные ошибки, отсутствие seeding в обновлении/
  деинсталляторе.
- `tests/unit/l2-installer-build.test.ts` — сборщик: `validateKitDir` (включая
  `dcs-tray.exe` и `desktop-uninstall.mjs`), манифест `F|`/`D|` и аварийный список, подстановка
  `TRAY_HELPER`, `findMakensis`, `signInstaller`, интеграционная сборка
  PE-setup с `makensis` (7z-листинг: payload + `$PLUGINSDIR/dcs-tray.exe`;
  `uninstall.exe` проверяется по `WriteUninstaller` в шаблоне — 7-Zip < 26 его
  в листинге не показывает).
- `tests/unit/l2-installer-smoke.test.ts` — job `smoke-installer` и сценарий
  `installer-smoke.ps1`: установка `/S`, ярлыки/Startup, старая консоль,
  обновление поверх трея, откат/восстановление, удаление, уборка; ручной
  Win11-раздел `docs/testing.md`.
- `tests/unit/l2-release.test.ts` — `portable.yml`/`release.yml`/`release.mjs`,
  `SHA256SUMS`, документация.
- `tests/unit/ci-portable.test.ts` — L1-матрица, артефакты, `docs/lan.md`.
- `tests/unit/wintray-*.test.ts` — нативный трей и его контракт.

Реальный `setup.exe` собирается в `dist/` и проверяется структурно (PE-заголовок,
`7z l` видит payload, `$PLUGINSDIR/dcs-tray.exe`, `lan-access.cmd`,
`.dcs-installed-files.txt` и не видит `data/`; `uninstall.exe` виден в 7-Zip
26+, а в старых версиях проверяется по `WriteUninstaller`/установочному smoke).
Запуск на Windows — job `smoke-installer`, `installer-smoke.ps1` или ручной
сценарий.

## Ограничения

- **Проверено на Linux только структурно:** `makensis` компилирует скрипт и
  собирает PE; сам запуск установщика/деинсталлятора, страницы MUI, UAC для
  `--allow-lan`, ярлыки, обновление поверх трея, откат и удаление проверяются
  на Windows (`smoke-installer` и ручные проверки Win11).
- **Не подписан:** первое подтверждение SmartScreen для скачанного setup.exe
  остаётся ручным; CI его не проверяет. UAC для установки не появляется.
- **Кастомная папка:** манифестная логика не даёт полного отката, если сбой
  случился уже после удаления старых файлов; чужие файлы и `data/` при этом не
  трогаются, а старый манифест возвращается для повтора.
- **Диалог языка в CI не кликается:** `smoke-installer` проверяет seeding
  (`ru`/`en`/`auto`/обновление/`/S`) и `--lang`, но сам диалог MUI
  (English/Русский/Cancel), запоминание деинсталлятора и отсутствие диалога
  при сохранённом языке проверяются вручную на Win11 (`docs/testing.md`).
- **Seeding — только чистая установка:** обновление никогда не создаёт и не
  меняет `desktop.json`; если пользователь удалил файл, язык трея станет
  `auto` (язык Windows). Существующий `desktop.json` всегда приоритетнее
  выбранного в установщике языка. Ошибка записи seeding не валит установку.
- **`--lang` только `en|ru`:** установщик/деинсталлятор передают выбранный
  язык (`auto` не передаётся); `auto` доступен только через
  `desktop.json.language`/окно параметров трея. Для GUI/`--background` `--lang`
  не передаётся (C++ считает его конфликтом).
- **LAN и автозапуск в интерактивном UI** (чекбоксы, UAC cancel/allow,
  Startup при входе) в CI не переключаются: `smoke-installer` проверяет
  дефолты `/S`, `--allow-lan`/`--background` напрямую (через установленный
  helper) и сохранение уже созданных ярлыков; интерактивные сценарии — ручные
  на Win11.
- **Интерактивный деинсталлятор в CI не кликается:** `smoke-installer`
  проверяет `/S`-удаление и ветки `--uninstall-data` через test-hook env
  напрямую; нативный поток диалогов (keep/delete/финальный бэкап/отмена/
  выбор папки) и UAC для `--remove-lan` проверяются вручную на Win11
  (сценарий — `docs/testing.md`). `desktop-uninstall.mjs` и C++-helper
  покрыты своими unit-тестами.
- **Правило брандмауэра при удалении:** в интерактивном режиме helper из
  `$PLUGINSDIR` снимает правило best-effort (нет правила — без UAC; есть —
  UAC; отмена/ошибка — сообщение, удаление продолжается). В `/S` helper не
  вызывается, работает только unelevated `netsh`; без прав правило может
  остаться — удалить вручную или `dcs-tray.exe --remove-lan`.
- **Журналы** (`tray.log`, `desktop-agent.log`) и `backups/`/`data/` при keep
  остаются в `%LOCALAPPDATA%\DigitalCharsheets`; каталог удаляется только
  если пуст. `desktop.json` и `data-move.json` удаляются всегда при успешном
  удалении.
- **Кастомная папка:** при удалении в кастомной папке `data/` внутри неё
  (portable) и чужие файлы не трогаются; `desktop-uninstall.mjs` удаляет
  только подтверждённые цели (per-user data/backups и portable `appDir\data`),
  если они не пересекаются с запрещёнными путями.
- L2 есть только для Windows x64 (0.57.0+); macOS/Linux остаются на
  L1-комплектах. SFX/7zSD удалены: установщик один — NSIS `setup.exe`.
