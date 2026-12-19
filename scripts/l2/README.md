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
  `start.cmd`; после выхода скрипта 7zSD удаляет временный каталог.
- **`build-windows-sfx.mjs`** — сборщик: проверяет комплект, упаковывает его в
  `.7z`, склеивает `7zSD.sfx + config + .7z` и печатает SHA-256. Запускается
  из `release.mjs --kits --sfx` или вручную:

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

## Проверки

- `tests/unit/l2-sfx.test.ts` — контракт `install.cmd`/config/сборки
  (robocopy в `%LOCALAPPDATA%`, запуск `start.cmd`, отсутствие temp-зависимости
  после выхода, порядок «stub + config + archive»).
- Реальный `.exe` собирается в `dist/` и проверяется структурно: PE-заголовок,
  `7za l` видит `install.cmd` и комплект; запуск на Windows — ручная/CI-проверка
  (Linux-раннер не исполняет Windows GUI).
