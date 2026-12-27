# Desktop agent protocol v1

Локальный контракт между `dcs-tray.exe` (native Win32) и скрытым
`runtime\node.exe launcher.mjs --desktop-agent` (Node). Транспорт — только
унаследованные pipe-дескрипторы дочернего процесса: трей пишет команды в
stdin агента, читает NDJSON из его stdout. Сетевых слушателей и HTTP-эндпоинтов
управления нет.

Формат: UTF-8 NDJSON, один плоский JSON-объект на строку, разделитель `\n`.
Все сообщения агента содержат `"protocol": 1`. В запросах `protocol` можно не
передавать; если передан и не равен `1` — ошибка `protocol_unsupported`.
Команда обязана иметь `id` (целое или строка); ответ повторяет `id` целиком.
Вложенные объекты и массивы в командах не поддерживаются (плоский объект:
строки, числа, булевы, null) — `bad_request`.

## Поток сообщений

Агент при старте (до чтения команд) пишет:

```json
{"protocol":1,"event":"hello","agent":"dcs-desktop","version":"0.60.0","pid":1234}
{"protocol":1,"event":"state","state":"stopped","port":0,"version":"0.60.0","effectiveDataDir":"C:\\Users\\u\\AppData\\Local\\DigitalCharsheets\\data","effectiveBackupDir":"C:\\Users\\u\\AppData\\Local\\DigitalCharsheets\\backups","settingsVersion":1,"firstRunSeen":false,"hasCredentials":true,"portSetting":0}
```

События (`event`) не имеют `id`; ответы на команды имеют `id` и `ok`.
События состояния и операций могут приходить до ответа на команду и после
него; трей обязан обрабатывать их независимо от ожидания ответа.

### Событие состояния (`event: "state"`)

Поля, общие для всех состояний: `protocol`, `event`, `state`, `version`
(версия приложения из `package.json`), `port` (0, если неизвестен),
`portSetting` (0 — авто, иначе фиксированный), `effectiveDataDir`,
`effectiveBackupDir`, `firstRunSeen`, `hasCredentials`.

| `state`    | Когда                                                        | Дополнительные поля                                             |
| ---------- | ------------------------------------------------------------ | --------------------------------------------------------------- |
| `stopped`  | сервер не запущен                                            | —                                                               |
| `starting` | идёт выбор порта/запуск/ожидание health                      | `port` (если уже выбран)                                        |
| `running`  | health 200 `status=ok`                                       | `port`, `url`, `connectUrl`, `loopbackUrl`                      |
| `degraded` | health 503 или health недоступен при живом процессе          | `port`, `reason`, `message`, `url`, `connectUrl`, `loopbackUrl` |
| `stopping` | остановка запрошена, ждём выхода                             | `port`                                                          |
| `error`    | запуск не удался, сервер упал или операция сломала состояние | `code`, `message`, опционально `port`, `exitCode`               |

`reason` для `degraded`: `data_dir` (health 503, `checks.dataDir=error`),
`disk` (`checks.disk=low`), `data_dir_and_disk`, `health_unreachable`
(процесс жив, но health не отвечает/не 200 дольше порога).
Повторное одинаковое состояние не эмитится (кроме смены полей).

Примеры:

```json
{"protocol":1,"event":"state","state":"starting","port":3000,"version":"0.60.0","portSetting":0,"effectiveDataDir":"C:\\...\\data","effectiveBackupDir":"C:\\...\\backups","firstRunSeen":false,"hasCredentials":true}
{"protocol":1,"event":"state","state":"running","port":3000,"version":"0.60.0","url":"http://192.168.1.20:3000","connectUrl":"http://192.168.1.20:3000/connect","loopbackUrl":"http://127.0.0.1:3000","portSetting":0,"effectiveDataDir":"C:\\...\\data","effectiveBackupDir":"C:\\...\\backups","firstRunSeen":false,"hasCredentials":true}
{"protocol":1,"event":"state","state":"degraded","port":3000,"reason":"data_dir","message":"Каталог данных недоступен (checks.dataDir=error)","url":"http://192.168.1.20:3000","connectUrl":"http://192.168.1.20:3000/connect","loopbackUrl":"http://127.0.0.1:3000",...}
{"protocol":1,"event":"state","state":"error","code":"server_exited","message":"Сервер завершился (код 1)","exitCode":1,...}
```

`url` — LAN-адрес (первый из `collectLanAddresses`), иначе loopback.
`connectUrl` — тот же хост с `/connect`.

### Событие операции (`event: "operation"`)

Для долгих операций (`backup`, `restore`, `moveData`) агент эмитит фазы:

```json
{"protocol":1,"event":"operation","operation":"backup","phase":"stopping","message":"Останавливаю сервер"}
{"protocol":1,"event":"operation","operation":"backup","phase":"archiving","message":"Создаю архив"}
{"protocol":1,"event":"operation","operation":"backup","phase":"starting","message":"Возвращаю сервер"}
{"protocol":1,"event":"operation","operation":"backup","phase":"done","path":"C:\\...\\dcs-backup-2026....tar.gz"}
```

Фазы: `preflight`, `stopping`, `stopped`, `archiving`, `backing_up`,
`restoring`, `copying`, `verifying`, `switching`, `starting`, `health`,
`deleting`, `done`, `failed`, `rollback`. Ошибка дублируется в ответе
команды (`ok:false`), `failed` содержит `code` и `message`. Трей не обязан
показывать каждую фазу, но может показывать прогресс/блокировать меню.

Уточнения для `moveData`:

- `rolled_back` сообщается как `phase:"rollback"` (поле `result:"rolled_back"`,
  `recovery`-события — см. ниже); `rollback_failed` — как `phase:"failed"` с
  `code:"rollback_failed"` и `rollback:true`; частичное удаление старого —
  `phase:"done"` с `cleanupPending:true` и `remainingOldPaths` (это успех:
  сервер уже работает на новом пути, старые остатки можно удалить вручную
  или повторить recovery при следующем старте);
- `backup`-фаза журнала транслируется как `backing_up`;
- при `wasRunning:false` сервер всё равно кратковременно поднимается для
  health на новом пути и затем останавливается (`restarted:false`,
  `state:"stopped"`).

На старте агент до запуска сервера читает `data-move.json` и завершает/
откатывает прерванный перенос (`recoverInterruptedMove`). Если операция
восстановления что-то изменила, агент эмитит `event:"operation"` с
`operation:"moveData"`, `recovery:true` и фазой `rollback` (откат на старые
пути) или `done` (новые пути активны); при `cleanupPending` в событии есть
`remainingOldPaths`, при `error` — `code`/`message`. Битый журнал или
`rollback_failed` переводят агента в `state:"error"` с тем же `code`, сервер
не стартует до ручного вмешательства. Если журнала нет или перенос уже
`done` (`reason:"already_done"`), событий нет.

### Ответ (`id`, `ok`)

Успех: `{"protocol":1,"id":1,"ok":true, ...}`.
Ошибка: `{"protocol":1,"id":1,"ok":false,"error":{"code":"port_busy","message":"Порт 3000 занят другим процессом"}}`.
`error.message` — человекочитаемая причина для лога/диагностики;
локализованный текст трей берёт по `code` (таблица кодов ниже).

## Команды

| `cmd`             | Поля запроса                                             | Успешный ответ (`ok:true`)                                                                                                                                                                                                                                                                   |
| ----------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`          | —                                                        | `state`, `code?`, `message?`, `reason?`, `port`, `version`, `url?`, `connectUrl?`, `loopbackUrl?`, `portSetting`, `effectiveDataDir`, `effectiveBackupDir`, `firstRunSeen`, `hasCredentials`, `operation?`                                                                                   |
| `start`           | —                                                        | `state` (`running` или `degraded`), `port`, `version`, `url`, `connectUrl`, `loopbackUrl`; если уже запущен — то же без повторного старта                                                                                                                                                    |
| `stop`            | —                                                        | `state:"stopped"`, `port:0`; если уже остановлен — `ok:true`                                                                                                                                                                                                                                 |
| `restart`         | —                                                        | как `start`                                                                                                                                                                                                                                                                                  |
| `getSettings`     | —                                                        | `version`, `port` (текущий эффективный или 0), `portSetting`, `portMode` (`"auto"`/`"fixed"`), `language` (`"auto"`/`"en"`/`"ru"`), `dataDir` (явная настройка или `""`), `backupDir` (явная настройка или `""`), `effectiveDataDir`, `effectiveBackupDir`, `firstRunSeen`, `hasCredentials` |
| `setPort`         | `port`: целое 0..65535 (0 — авто)                        | `portSetting`, `port` (эффективный после применения), `state`; при запущенном сервере — остановка/запуск на новом порту                                                                                                                                                                      |
| `setLanguage`     | `language`: `"auto"` \| `"en"` \| `"ru"`                 | поля `getSettings` + `state`; `desktop.json` обновлён (сервер не перезапускается); при том же значении — тот же ответ без записи; ошибка `invalid_language`                                                                                                                                  |
| `setFirstRunSeen` | —                                                        | `firstRunSeen:true`; идемпотентно                                                                                                                                                                                                                                                            |
| `credentials`     | —                                                        | `username`, `password`, `created` (ISO или null); ошибка `no_credentials`                                                                                                                                                                                                                    |
| `logTail`         | `lines`?: целое 1..500 (по умолчанию 60)                 | `path`, `lines` (фактически), `text` (пустой, если лога нет), `exists`                                                                                                                                                                                                                       |
| `open`            | `target`?: `"app"` \| `"connect"` (по умолчанию `"app"`) | `url`; ошибка `server_not_running`                                                                                                                                                                                                                                                           |
| `backup`          | —                                                        | `path` (полный путь архива), `restarted` (bool), `state`; при остановленном сервере не запускает его; после успеха обновляет `lastBackupAt`/напоминание в `launcher.json`                                                                                                                    |
| `restore`         | `path`: путь к `.tar.gz`                                 | `path`, `beforeRestore` (путь старого каталога `.before-restore-*`), `restarted`, `state`; старый каталог не удаляется, при ошибке данные и сервер возвращаются; после успеха обновляет `launcher.json`                                                                                      |
| `moveData`        | `path`: новый абсолютный каталог данных                  | `dataDir`, `backupDir`, `effectiveDataDir`, `effectiveBackupDir`, `previousDataDir`, `previousBackupDir`, `restarted`, `state`, `cleanupPending`, `remainingOldPaths?`, `preBackupPath?`, `journalFile?`                                                                                     |
| `quit`            | —                                                        | `ok:true`, затем агент штатно останавливает сервер (если запущен) и выходит с кодом 0                                                                                                                                                                                                        |

Порядок обработки: команды обрабатываются агентом последовательно. Если
команда пришла во время уже идущей долгой операции, она ждёт её завершения
(трей должен сам не слать `start`/`stop` поверх операции; `status` можно).
`quit` и закрытие stdin (EOF) останавливают сервер и завершают агента.

`setPort`: значение сохраняется в `desktop.json`; при запущенном сервере порт
сначала проверяется (занятый чужой порт → `port_busy`, старый сервер остаётся
работать на прежнем порту), затем сервер перезапускается. При ошибке запуска
настройка откатывается к прежней, сервер возвращается на старый порт, если
он работал.

`setLanguage`: язык интерфейса трея/установщика (`"auto"` — как в Windows,
`"en"`/`"ru"` — принудительно) сохраняется в `desktop.json` (`language`,
версия файла остаётся 1) и сразу отражается в ответе и последующих
`getSettings`. Сервер не перезапускается, `state` не меняется, отдельное
`event:"state"` не эмитится — трей берёт язык из ответа/`getSettings` (и
читает `language` из `desktop.json` при старте). При том же значении команда
идемпотентна: `ok:true`, файл не переписывается. Неизвестное значение, пустая
строка, `null` или не строка → `invalid_language` (в отличие от
`desktop.json`, где отсутствие/`null`/`""` означают `"auto"`, а иное
значение — `settings_corrupt`; установщик на чистой установке может записать
минимальный `{"version":1,"language":"ru"}`).

Пример: `{"protocol":1,"id":7,"cmd":"setLanguage","language":"ru"}` →
`{"protocol":1,"id":7,"ok":true,"version":"0.60.0","port":3000,"portSetting":0,"portMode":"auto","language":"ru","dataDir":"","backupDir":"","effectiveDataDir":"C:\\...\\data","effectiveBackupDir":"C:\\...\\backups","firstRunSeen":true,"hasCredentials":true,"state":"running"}`.

`credentials` — единственный источник пароля первого входа. Пароль не
появляется в событиях, `status`/`getSettings`, логах, `desktop.json`,
`launcher.json` и командной строке.

## Коды ошибок

| `code`                 | Значение                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `bad_json`             | строка stdin не JSON-объект                                                                            |
| `bad_request`          | нет `id`/`cmd`, вложенные поля, неверный тип                                                           |
| `protocol_unsupported` | `protocol` не равен 1                                                                                  |
| `unknown_command`      | неизвестная команда                                                                                    |
| `invalid_port`         | порт вне 1..65535 (для `setPort` допустим 0)                                                           |
| `invalid_language`     | `setLanguage`: язык не из `auto`/`en`/`ru` (пустое значение, `null`, число и т.п.)                     |
| `port_busy`            | фиксированный порт занят другим процессом                                                              |
| `port_unavailable`     | в авто-режиме не найден свободный порт 3000..3010                                                      |
| `data_dir_busy`        | `.instance.lock` держит живой чужой процесс                                                            |
| `data_dir_unwritable`  | каталог данных недоступен для записи                                                                   |
| `start_failed`         | не удалось запустить сервер                                                                            |
| `data_upgrade_failed`  | `data-upgrade --auto` завершился ошибкой                                                               |
| `state_write_failed`   | не удалось записать `launcher.json`                                                                    |
| `log_unwritable`       | не удалось открыть `logs/server.log` на запись                                                         |
| `health_timeout`       | сервер не ответил health 200 за отведённое время                                                       |
| `server_exited`        | сервер завершился неожиданно (после запуска)                                                           |
| `server_not_running`   | `open` при остановленном сервере                                                                       |
| `open_failed`          | не удалось запустить браузер                                                                           |
| `no_credentials`       | `.initial-admin.txt` отсутствует/не разобран                                                           |
| `busy`                 | агент занят операцией (не должен возникать при последовательной обработке)                             |
| `config_error`         | ошибка окружения/конфига (например, несовместимый `DCS_*`)                                             |
| `settings_corrupt`     | `desktop.json` не читается (переименован в `.corrupt-*`)                                               |
| `settings_unsupported` | `desktop.json` новее поддерживаемой версии                                                             |
| `invalid_path`         | путь переноса недопустим (относительный, корень, системный, внутри app, синхронизируемый, UNC/съёмный) |
| `unsupported_entry`    | в data-dir есть симлинк/особый файл, который перенос не поддерживает                                   |
| `target_not_empty`     | целевой каталог не пуст                                                                                |
| `not_enough_space`     | недостаточно места на целевом томе                                                                     |
| `move_failed`          | общая ошибка переноса (когда нет более точного кода)                                                   |
| `copy_failed`          | ошибка копирования файлов при переносе                                                                 |
| `verify_failed`        | манифест/SHA-256 новой копии не совпал с источником                                                    |
| `switch_failed`        | не удалось переключить `desktop.json`/запустить сервер на новом пути                                   |
| `health_failed`        | сервер не поднялся на новом каталоге                                                                   |
| `delete_failed`        | не удалось удалить старые каталоги (данные/конфиг согласованы, путь остался)                           |
| `backup_failed`        | `dcs-backup` завершился ошибкой                                                                        |
| `restore_failed`       | восстановление не удалось, старые данные возвращены                                                    |
| `stop_timeout`         | сервер не остановился за отведённое время                                                              |
| `rollback_failed`      | не удалось вернуть прежние настройки/сервер после сбоя                                                 |
| `port_not_released`    | после остановки порт остаётся занят                                                                    |
| `not_implemented`      | команда ещё не реализована (не должно быть в готовой версии)                                           |
| `internal_error`       | непредвиденная ошибка агента                                                                           |

Неизвестный трей `code` не должен ломать UI: показывается `error.message` как
есть (плюс общий локализованный заголовок).

## Правила состояний и жизненного цикла

- Агент не присоединяется к внешнему серверу и не ищет чужой health. Он
  запускает только свой дочерний процесс; живой `.instance.lock` в выбранном
  data-dir до старта → `data_dir_busy`.
- Агент остаётся жить после `stop`; `start` после `stop` поднимает сервер на
  тех же настройках (или обновлённых через `setPort`/`moveData`).
- После падения сервера агент не перезапускает его сам: состояние `error` с
  `code:"server_exited"`/`start_failed`, ручной `start`/`restart` разрешён.
- `stop`/`quit` ждут выхода сервера и освобождения порта; принудительный
  fallback возможен только как аварийный путь и пишется в `server.log`
  событием `shutdown.fallback`.
- При смерти трея (закрытие stdin/pipe) агент штатно останавливает сервер и
  выходит; сервер не остаётся сиротой.
- Пароль, токены и содержимое данных не пишутся в stdout/stderr, журнал и
  `desktop.json`.
- stdout агента — только NDJSON-протокол; диагностика агента идёт в stderr.
  Трей сам открывает `%LOCALAPPDATA%\DigitalCharsheets\desktop-agent.log` и
  передаёт его как stderr агента (append); агент этот файл не открывает и не
  пишет в него напрямую.

## Совместимость

Версия протокола — 1. Будущие поля добавляются как необязательные; трей
игнорирует неизвестные поля и неизвестные события, агент игнорирует
неизвестные поля команды. Неизвестный `event` не является ошибкой.
