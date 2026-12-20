# L2 Windows installer

`scripts/l2/build-windows-installer.mjs` собирает per-user NSIS-установщик
`dcs-<version>-win-x64-setup.exe` из L1-комплекта `win-x64` (L0-stage + Node.js
runtime). Пользователь скачивает один `setup.exe`, запускает его и получает
приложение в `%LOCALAPPDATA%\DigitalCharsheets\app` с ярлыками, автозапуском
(по желанию) и деинсталлятором в «Параметры → Приложения». Права
администратора и UAC при установке и удалении не нужны.

Данные лаунчер держит отдельно — в `%LOCALAPPDATA%\DigitalCharsheets\data`; ни
установщик, ни обновление, ни деинсталлятор не создают, не меняют и не удаляют
этот каталог. `data/` не входит в payload: его создаёт приложение при первом
старте.

## Состав

- **`installer.nsi`** — шаблон NSIS (MUI2, `Unicode true`,
  `RequestExecutionLevel user`). Сборщик подставляет в него версию, издателя,
  пути, манифест и аварийный список; вручную шаблон не компилируется.
- **`lan-access.cmd`** — LAN-помощник (ASCII-исходник, сборщик переводит в
  CRLF). Кладётся в каталог установки и получает ярлык в «Пуск». Добавляет
  входящее правило брандмауэра только для частной сети:
  `netsh advfirewall firewall add rule name="Digital Character Sheets (LAN)"
  dir=in action=allow program="%~dp0runtime\node.exe" profile=private
  enable=yes`; перед этим удаляет одноимённое старое правило, чтобы повторный
  запуск был идемпотентным. Запущенный без прав помощник сам перезапускается
  через `powershell Start-Process -Verb RunAs` — UAC появляется только в этот
  момент. Без помощника Windows спросит про сеть при первом запуске сервера.
- **`build-windows-installer.mjs`** — сборщик: проверяет комплект, строит
  манифест и аварийный список, рендерит `installer.nsi`, запускает `makensis`
  (NSIS 3), при необходимости подписывает setup.exe и печатает размер/SHA-256.
  Запускается из `release.mjs --kits --installer` или вручную:

  ```bash
  node scripts/l2/build-windows-installer.mjs \
    --kit-dir dist/dcs-0.57.0-win-x64 \
    --out dist/dcs-0.57.0-win-x64-setup.exe
  ```

  Нужен `makensis`: на Linux — пакет `nsis` (`sudo apt-get install -y nsis`), на
  Windows — установленный NSIS 3. `DCS_MAKENSIS=/path/to/makensis` важнее
  `PATH`; `7z`/`p7zip-full` для сборки больше не нужен. Флаги `--keep` и
  `--verbose` оставляют временный каталог с манифестом и печатают лог
  `makensis`.

## Что делает установщик

Страницы: приветствие → выбор каталога → компоненты → установка → финиш
(«Запустить Digital Character Sheets», включено по умолчанию). На странице
компонентов:

| Компонент | По умолчанию | Что делает |
| --- | --- | --- |
| `Digital Character Sheets` | включён, только для чтения | payload, `lan-access.cmd`, скрытый манифест установки, `uninstall.exe`, записи HKCU, ярлыки «Пуск» |
| `Ярлык на рабочем столе` | **включён** | `%USERPROFILE%\Desktop\Digital Character Sheets.lnk` → `start.cmd` |
| `Запускать при входе в Windows` | **выключен** | ярлык в `Startup` → `start.cmd --headless`, окно свёрнуто (`SW_SHOWMINIMIZED`) |
| `Разрешить доступ из локальной сети` | **выключен** | `ExecShell "runas" "$INSTDIR\lan-access.cmd"`: один UAC, затем правило private для `runtime\node.exe` |

- **Пуск:** всегда создаётся папка `Digital Character Sheets` с ярлыком
  приложения (`start.cmd`) и ярлыком «Разрешить доступ из локальной сети»
  (`lan-access.cmd`). Название LAN-ярлыка локализовано (EN/RU).
- **Автозапуск** запускает `start.cmd --headless` свёрнутым: сервер работает в
  фоне без меню и браузера. Повторный запуск из «Пуск» обычный: лаунчер находит
  уже работающий сервер (`/api/health` на сохранённом порту), открывает его
  адрес в браузере и выходит — второй экземпляр не стартует (штатное поведение
  лаунчера).
- **Снятая галочка** «Рабочий стол» или «Автозапуск» удаляет старый ярлык,
  поставленный прошлой установкой, — состояние галочки совпадает с
  результатом.
- **Каталог установки:** по умолчанию
  `%LOCALAPPDATA%\DigitalCharsheets\app`; на странице выбора его можно
  изменить. Путь запоминается в `HKCU\Software\DigitalCharsheets\InstallDir`,
  и следующее обновление предлагает его же. `%LOCALAPPDATA%\DigitalCharsheets\data`
  остаётся каталогом данных при любом выборе.
- **Отмена UAC** для LAN-помощника не отменяет установку: показывается
  сообщение, а ярлык в «Пуск» остаётся, чтобы запустить помощник позже.
- **Финиш:** приложение запускается через `ExecShell "open" "$INSTDIR\start.cmd"`
  (обычный ярлык, с меню и браузером). В тихом режиме `/S` страницы нет, и
  приложение не запускается.

### Обновление

Закройте запущенное приложение и запустите новый `setup.exe` (проверив
`SHA256SUMS`/подпись) — каталог установки выбирается тот же, что в реестре.

- **Дефолтная папка** (`...\DigitalCharsheets\app`): старый app удаляется
  целиком (включая установку поверх SFX и прошлую версию) и заменяется новым
  payload; `data/` внутри папки (режим `--portable`) сохраняется. Соседний
  `...\DigitalCharsheets\data` не затрагивается.
- **Кастомная папка**: сначала удаляются только файлы из манифеста прошлой
  установки (`.dcs-installed-files.txt`, скрытый), затем копируется новый
  payload. Чужие файлы и `data/` не трогаются; без манифеста (первая установка
  в чужую папку) ничего не удаляется.
- Если приложение было запущено, Windows не даст перезаписать
  `runtime\node.exe`; NSIS покажет «повторить/отмена» — закройте приложение и
  нажмите «Повторить». Данные при этом не меняются.

## Деинсталлятор

Запись в «Параметры → Приложения» (HKCU, без прав администратора):
`DisplayName`, `DisplayVersion`, `Publisher`, `DisplayIcon`,
`InstallLocation`, `UninstallString` (`"$INSTDIR\uninstall.exe"`),
`QuietUninstallString` (`"$INSTDIR\uninstall.exe" /S`), `NoModify=1`,
`NoRepair=1`, `EstimatedSize`. `uninstall.exe` лежит в каталоге установки.

- Удаляет каталог приложения (дефолтный — всё, кроме `data/`; кастомный — файлы
  из манифеста, а без манифеста — известные имена payload; чужие файлы и
  `data/` остаются), ярлыки «Пуск»/рабочий стол/автозапуск, папку «Пуск» (если
  пуста), `HKCU\...\Uninstall\DigitalCharsheets` и
  `HKCU\Software\DigitalCharsheets`.
- **Правило брандмауэра** удаляется best-effort через
  `nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Digital
  Character Sheets (LAN)"'` — без UAC. Если деинсталлятор запущен без прав,
  `netsh` не сработает; правило (если оно есть) остаётся, и его можно удалить в
  «Безопасность Windows → Брандмауэр». Ошибка не валит удаление.
- **`data/` не трогается** и в интерактивном, и в тихом режиме.
  Интерактивное удаление не спрашивает про данные: на странице подтверждения
  написано, что данные остаются, и как удалить их вручную (сначала бэкап).
- **Тихий режим:** `uninstall.exe /S`; установщик — `setup.exe /S`. NSIS
  поддерживает `/D=путь` для выбора каталога при тихой установке (последний
  параметр, без кавычек).
- Деинсталлятор запускается непривилегированно; если удалять app при
  запущенном приложении, часть файлов может остаться — закройте приложение и
  повторите (запись в «Приложениях» и ярлыки удаляются в конце, поэтому повтор
  доступен).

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
30 минут). Job скачивает `portable-kits` и:

1. **Тихая установка:** чистит прошлые `%LOCALAPPDATA%\DigitalCharsheets`,
   ярлыки и записи реестра, запускает `setup.exe /S` через `Start-Process` +
   `WaitForExit` с дедлайном 10 минут (при зависании — `taskkill /T /F`), пишет
   `smoke-logs/installer-install.log` (имя setup, SHA-256, код выхода, время).
2. **Проверка установки:** в `%LOCALAPPDATA%\DigitalCharsheets\app` есть
   `server.js`, `start.js`, `launcher.mjs`, `runtime\node.exe`, `start.cmd`,
   `package.json` (версия совпадает с именем setup.exe), `lan-access.cmd` и
   `uninstall.exe`; `data/` нет (установщик не запускает лаунчер). Ярлыки
   читаются через `WScript.Shell`: в папке «Пуск» есть ярлыки на `start.cmd` и
   `lan-access.cmd`, на рабочем столе — ярлык на `start.cmd`, автозапуска по
   умолчанию нет. Запись
   `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\DigitalCharsheets`
   содержит `DisplayName`, `DisplayVersion`, `Publisher`, `DisplayIcon`,
   `InstallLocation`, `UninstallString`, `NoModify=1`, `NoRepair=1`.
3. **kit-smoke** из checkout запускается через
   `app\runtime\node.exe` с `--app-dir <installed>` и `--node <installed>`;
   `kit-smoke` поднимает лаунчер с `--headless --no-open`, поэтому GUI и
   браузер не открываются.
4. **Обновление поверх установки:** создаётся `data\smoke-keep.txt`, затем
   `setup.exe /S` запускается ещё раз; проверяются код выхода, сохранность
   метки `data/`, `launcher.mjs` и `uninstall.exe`.
5. **Тихая деинсталляция:** создаётся `data\smoke-keep.txt` (если ещё нет),
   запускается `uninstall.exe /S`. NSIS-деинсталлятор копирует себя в `%TEMP%`
   и запускается оттуда, поэтому job ждёт (до 5 минут) исчезновения `app/`,
   ярлыков и записи реестра, а не только кода выхода; проверяет, что ничего не
   осталось, а `data\smoke-keep.txt` на месте.
6. **Логи/очистка:** при failure выгружается `smoke-logs/` артефактом
   `l2-installer-smoke`; в `if: always()` удаляются
   `%LOCALAPPDATA%\DigitalCharsheets`, ярлыки, записи реестра и (best-effort)
   зависшие процессы установленного runtime.

Таймауты: job — 30 минут; установка — 10, проверка — 5, kit-smoke — 20,
обновление — 10, удаление — 10. Проверить без релиза: `portable.yml` через
`workflow_dispatch` после merge (job `smoke-installer`) или вручную на Windows:

```powershell
# Установка и проверка файлов
.\dcs-0.57.0-win-x64-setup.exe /S
$app = "$env:LOCALAPPDATA\DigitalCharsheets\app"
Get-ChildItem $app -Force | Select-Object Name
& "$app\runtime\node.exe" scripts\kit-smoke.mjs --app-dir $app --node "$app\runtime\node.exe"
# Метка данных, тихое удаление и проверка, что data остался
New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\DigitalCharsheets\data" | Out-Null
'keep me' | Set-Content "$env:LOCALAPPDATA\DigitalCharsheets\data\smoke-keep.txt"
& "$app\uninstall.exe" /S
Start-Sleep -Seconds 10
Test-Path $app                                       # False
Test-Path "$env:LOCALAPPDATA\DigitalCharsheets\data\smoke-keep.txt"  # True
Remove-Item -Recurse -Force "$env:LOCALAPPDATA\DigitalCharsheets"
```

## Точечные проверки

- `tests/unit/l2-installer.test.ts` — контракт `installer.nsi` и
  `lan-access.cmd`: per-user/UAC, каталог и данные, ярлыки/автозапуск/LAN,
  HKCU Uninstall, тихий `/S`, удаление без вопроса про данные, best-effort
  правило брандмауэра, двуязычный UI.
- `tests/unit/l2-installer-build.test.ts` — сборщик: `validateKitDir`, манифест
  `F|`/`D|` и аварийный список, подстановка шаблона, `findMakensis`,
  `signInstaller` (без команды и с командой), интеграционная сборка PE-setup с
  `makensis` (и 7z-листинг состава, если `7z` есть; иначе условный skip
  makensis-теста в окружении без NSIS).
- `tests/unit/l2-release.test.ts` — `portable.yml`/`release.yml`/`release.mjs`,
  job `smoke-installer`, `SHA256SUMS` и документация.
- `tests/unit/ci-portable.test.ts` и `ci-portable-mac-retry.test.ts` —
  L1-матрица, артефакты и macOS retry.

Реальный `setup.exe` собирается в `dist/` и проверяется структурно (PE-заголовок,
`7z l` видит payload, `lan-access.cmd`, `.dcs-installed-files.txt`,
`uninstall.exe` и не видит `data/`). Запуск на Windows — job `smoke-installer`
или ручная проверка выше.

## Ограничения

- **Проверено на Linux только структурно:** `makensis` компилирует скрипт и
  собирает PE, но сам запуск установщика/деинсталлятора, страницы MUI,
  `runas`, `start.cmd --headless` и ярлыки проверяются на Windows (job
  `smoke-installer` и ручные проверки L2).
- **Не подписан:** первое подтверждение SmartScreen для скачанного setup.exe
  остаётся ручным; CI его не проверяет. UAC для установки не появляется.
- **Автозапуск, LAN-помощник и кастомный каталог** в CI не переключаются:
  job проверяет дефолты (рабочий стол вкл, автозапуск и LAN выкл). Включение
  автозапуска/LAN, `runas`-UAC, установка в кастомную папку с чужими файлами,
  обновление поверх SFX и удаление в кастомной папке — ручные проверки на
  Windows; обновление поверх установки и сохранность `data/` покрыты
  `smoke-installer`.
- **Запущенное приложение:** обновление/удаление при работающем сервере может
  не перезаписать `runtime\node.exe` или оставить часть файлов — закройте
  приложение; данные не пострадают.
- **Правило брандмауэра при удалении** без прав администратора не удаляется
  (UAC на удалении не показываем); его можно удалить вручную.
- L2 есть только для Windows x64 (0.57.0+); macOS/Linux остаются на
  L1-комплектах. SFX/7zSD удалены: установщик один — NSIS `setup.exe`.
