# L2 Windows SFX

`scripts/l2/build-windows-sfx.mjs` собирает один исполняемый файл
`dcs-<version>-win-x64-sfx.exe` из L1-комплекта `win-x64` (L0-stage + Node.js
runtime). Это L2 для Windows x64: пользователь скачивает один `.exe`, запускает
его двойным кликом, приложение распаковывается в
`%LOCALAPPDATA%\DigitalCharsheets\app` и запускается лаунчер; данные лежат в
`%LOCALAPPDATA%\DigitalCharsheets\data` и переживают обновление/удаление
приложения.

## Состав

- **`install.cmd`** — шаблон (LF в git; сборщик переводит в CRLF). SFX
  распаковывает архив во временный каталог, `install.cmd` копирует файлы в
  `%LOCALAPPDATA%\DigitalCharsheets\app` (`robocopy /MIR`) и запускает
  `start.cmd`; после выхода скрипта 7zSD удаляет временный каталог. При
  `DCS_SFX_NO_START=1` скрипт копирует файлы и выходит, не запуская
  `start.cmd` — это headless-режим для CI и автоматизированной установки;
  обычный запуск двойным кликом не меняется.
- **`build-windows-sfx.mjs`** — сборщик: проверяет комплект, упаковывает его в
  `.7z`, склеивает `7zSD.sfx + config + .7z` и печатает SHA-256. Config
  запускает `cmd.exe /c install.cmd`, показывает прогресс распаковки и не
  задаёт `BeginPrompt`. Запускается из `release.mjs --kits --sfx` или вручную:

  ```bash
  node scripts/l2/build-windows-sfx.mjs \
    --kit-dir dist/dcs-0.57.0-win-x64 \
    --out dist/dcs-0.57.0-win-x64-sfx.exe
  ```

  Для упаковки нужен `7z`/`7za` в `PATH` или `DCS_7ZA=/path/to/7za`
  (на GitHub `ubuntu-latest` `7z` предустановлен; локально подойдёт `7za` из
  пакета `7zip-bin`).
- **`vendor/7zSD.sfx`** — SFX-модуль установщика из 7-Zip Extra 9.20
  (`https://www.7-zip.org/a/7z920_extra.7z`, SHA-256 архива
  `d65a1d1a050e4fd7912c18468954f64db824a1e1b621235a153d010beae14757`,
  SHA-256 файла `d8849be5b6f5fbe1362a4f464ee10955ce4c58db8b1da84e7c9135e1afc68d78`).
  Лицензия — `vendor/License-7-Zip.txt` (GNU LGPL 2.1; 7-Zip Extra).
- **`vendor/License-7-Zip.txt`** — текст лицензии 7-Zip Extra.

## Подпись и предупреждения ОС

SFX не подписан Authenticode (платный сертификат не покупается): при первом
запуске Windows SmartScreen показывает «Unknown publisher»; инструкция —
«More info → Run anyway». Managed self-signed (GPO) в старт L2 не входит.
Это release-integrity через `SHA256SUMS`/SSH-подпись stable-релиза, а не
OS-подпись.

## Автоматический smoke на Windows

SFX собирается на Linux, а путь установки проверяется на `windows-latest` в
`portable.yml` (job `smoke-sfx`, `needs: build`). Job скачивает артефакт
`portable-kits` и:

1. удаляет прошлую `%LOCALAPPDATA%\DigitalCharsheets` и запускает
   `dcs-<version>-win-x64-sfx.exe -y` с `DCS_SFX_NO_START=1`;
2. ждёт выхода инсталлятора через `Start-Process` + `WaitForExit` с дедлайном
   10 минут; при зависании гасит дерево процессов `taskkill /PID ... /T /F`;
3. проверяет `%LOCALAPPDATA%\DigitalCharsheets\app`: `launcher.mjs`,
   `runtime\node.exe`, `start.cmd`, `package.json` (версия совпадает с именем
   `.exe`) и отсутствие `data/` — headless-хук не должен запускать лаунчер;
4. запускает `scripts/kit-smoke.mjs` из checkout через
   `app\runtime\node.exe` с `--app-dir <installed>` и `--node <installed>`;
   smoke поднимает лаунчер с `--headless --no-open`, поэтому GUI и браузер не
   открываются;
5. при failure выгружает `smoke-logs/` артефактом `l2-sfx-smoke`, а в
   `if: always()` удаляет `%LOCALAPPDATA%\DigitalCharsheets`.

Почему это не зависает:

- 7zSD — GUI-приложение: прямой вызов или `cmd /c` из PowerShell может не
  дождаться его завершения. `Start-Process -PassThru` + `WaitForExit(ms)` даёт
  явное ожидание и дедлайн, а `taskkill` — аварийный выход;
- `-y` — quiet mode установщика 7zSD: без `BeginPrompt` и без MessageBox при
  ошибке распаковки или запуска; ошибка возвращает код 1, а не ждёт клика.
  Прогресс-бар распаковки 7zSD при этом показывается и закрывается сам;
- 7zSD ждёт `cmd.exe /c install.cmd`, а `install.cmd` при opt-out не запускает
  `start.cmd`, поэтому `WaitForExit` возвращается после копирования;
- 7zSD не пробрасывает код выхода `install.cmd` (ошибка robocopy не изменит
  код `.exe`), поэтому job проверяет файлы и версию, а не только код процесса.

Таймауты: job — 30 минут, установка — 10, проверка файлов — 5, kit-smoke — 20.
Проверить без релиза: запустить `portable.yml` через `workflow_dispatch` после
merge (job `smoke-sfx`), либо вручную на Windows:

```powershell
$env:DCS_SFX_NO_START = '1'
.\dcs-0.57.0-win-x64-sfx.exe -y
$app = "$env:LOCALAPPDATA\DigitalCharsheets\app"
& "$app\runtime\node.exe" scripts\kit-smoke.mjs --app-dir $app --node "$app\runtime\node.exe"
Remove-Item -Recurse -Force "$env:LOCALAPPDATA\DigitalCharsheets"
```

## Точечные проверки

- `tests/unit/l2-sfx.test.ts` — контракт `install.cmd`/config/сборки
  (robocopy в `%LOCALAPPDATA%`, запуск `start.cmd`, opt-out
  `DCS_SFX_NO_START=1`, отсутствие temp-зависимости после выхода, порядок
  «stub + config + archive»).
- `tests/unit/l2-release.test.ts` — контракт сборки и CI: `.exe` в
  `portable-kits`, job `smoke-sfx` (headless-запуск, `-y`, ожидание с
  дедлайном, проверка файлов, kit-smoke, логи и очистка), `release.yml` `--sfx`
  для 0.57.0+, `SHA256SUMS` до подписи, документация smoke.
- `tests/unit/ci-portable.test.ts` и `ci-portable-mac-retry.test.ts` —
  L1-матрица, артефакты и macOS retry.

Реальный `.exe` собирается в `dist/` и проверяется структурно (PE-заголовок,
`7za l` видит `install.cmd` и комплект). Запуск на Windows — job `smoke-sfx`
или ручная проверка выше.

## Ограничения

- SFX не подписан: первое подтверждение SmartScreen остаётся ручным; CI его не
  проверяет.
- 7zSD показывает прогресс-бар распаковки (кликов не требует); скрыть его
  можно только `Progress="no"` в config, что ухудшит обычный запуск.
- Установщик не создаёт ярлыков, меню «Пуск» и деинсталлятора; удаление —
  вручную (см. `docs/lan.md`).
- L2 есть только для Windows x64 (0.57.0+); macOS/Linux остаются на L1-комплектах.
