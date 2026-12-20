# Digital Character Sheets {{VERSION}} — RUNNING

> Версия: {{VERSION}} · коммит: `{{COMMIT}}` · сборка: `{{BUILD_DATE}}`

`RUNNING.md` — единственная точка входа оператора архива. Здесь описано, как
запустить сервер (L0 и L1), подключить игроков по локальной сети, обновить
версию, сделать и восстановить бэкап, перейти на новую схему данных и что
делать, если что-то не работает. Все команды ниже выполняются на файлах этого
архива; исходники и инструменты разработчика не нужны.

Короткая версия — [README.md](README.md). Публичный HTTPS-деплой —
[docs/deployment.md](docs/deployment.md). LAN-режим и его ограничения —
[docs/lan.md](docs/lan.md).

## 1. Что в архиве

Архив — собранное standalone-приложение Next.js: `server.js`, `start.js`,
`.next/`, `node_modules/`, `public/`, `lan-edge-shim.cjs`. Рядом лежат:

- `RUNNING.md`, `README.md`, `.env.example`, `dcs.config.example.json`,
  `dcs.config.private.example.json`;
- `docs/lan.md`, `docs/deployment.md`;
- `launcher.mjs` и обёртки `start.cmd` (Windows), `start.command` (macOS),
  `start.sh` (Linux) — запуск с выбором порта, LAN-адресом, кредами и меню;
- `ops/dcs-backup.mjs`, `ops/data-upgrade.mjs`, `ops/dcs-prod.service` —
  операторские скрипты и systemd unit;
- `CHANGELOG.md`, `LICENSE`, `NOTICE`, `THIRD-PARTY-NOTICES.md`, `keys/`,
  `licenses/`.

Комплекты L1 — `dcs-<version>-win-x64.zip`, `dcs-<version>-mac-arm64.zip`
(Apple Silicon; `mac-x64` — вторая волна) и `dcs-<version>-linux-x64.tar.gz` —
содержат тот же payload плюс `runtime/` (Node.js). Обёртки запуска есть уже в
L0-архиве: там они используют установленный Node.js, а в L1 предпочитают
`runtime/node` (Windows: `runtime\node.exe`). Без установленного Node L1
работает «из коробки», L0 требует Node.js >= 22.12.

`data/` в архив не входит. Каталог данных (`DCS_DATA_DIR`) — ваш, он лежит вне
архива, переживает обновление и не должен попадать в поставку.

В Windows 10/11 x64 для stable-релизов 0.57.0+ дополнительно публикуется
per-user установщик `dcs-<version>-win-x64-setup.exe`: он ставит тот же payload
в `%LOCALAPPDATA%\DigitalCharsheets\app`, создаёт ярлыки и деинсталлятор и не
трогает `%LOCALAPPDATA%\DigitalCharsheets\data`; подробности — §7.5 и
[docs/lan.md](docs/lan.md).

## 2. Требования

- **L0:** Node.js >= 22.12 (рекомендуется LTS 24). Проверка: `node --version`.
  `start.js` проверяет версию при старте и при Node ниже 22.12 завершается с
  понятной ошибкой до загрузки сервера. Менеджер пакетов, установка
  зависимостей и интернет не нужны. Можно запускать `node start.js` вручную
  или `node launcher.mjs` / обёртку `start.*` с установленным Node.
- **L1:** ничего устанавливать не нужно: `runtime/` уже внутри, запуск — через
  `start.cmd`, `start.command` или `start.sh` (лаунчер). Отдельный Node не
  требуется, но `runtime/node` (Windows: `runtime\node.exe`) можно вызывать
  вручную для команд из `ops/`.
- **ОС:** L0 работает на Linux, macOS и Windows с установленным Node.js;
  systemd-юнит `ops/dcs-prod.service` — только для Linux. Остальные команды
  требуют своих инструментов: `curl`, `tar` (нужен и для `data-upgrade
  --apply`), `unzip`; в Windows 10+ есть `tar`, контрольные суммы считает
  PowerShell `Get-FileHash`, в macOS — `shasum -a 256`.
- **Права:** пользователь сервиса должен читать каталог архива и писать в
  `DCS_DATA_DIR`. Для systemd это отдельный пользователь (например, `dcs`), не
  root. `.env.local` и файлы с секретами — `0600`.
- **Порты:** по умолчанию `3000`; в LAN-режиме порт должен быть доступен с
  телефонов в доверенной сети (firewall — в §9).

## 3. Быстрый старт в LAN (L0)

Типичный сценарий: ноутбук мастера и телефоны игроков в одной домашней Wi-Fi.
Сервер слушает все интерфейсы, работает по HTTP, данные — в отдельном каталоге.

```bash
# 1. Каталог данных вне архива, принадлежит пользователю сервиса.
#    Если пользователя dcs нет, замените его на своего.
sudo mkdir -p /var/lib/dcs
sudo chown dcs:dcs /var/lib/dcs
sudo chmod 700 /var/lib/dcs

# 2. Запуск из распакованного архива.
cd /opt/dcs/current
export DCS_DATA_DIR=/var/lib/dcs
export PORT=3000
export HOSTNAME=0.0.0.0
export DCS_LAN=1
export DCS_EDGE=local
export DCS_CONFIG_PATH=./dcs.config.private.example.json
node start.js
```

- `DCS_CONFIG_PATH=./dcs.config.private.example.json` — приватный пресет:
  политика и условия выключены, почта выключена. Для своего инстанса
  скопируйте пресет в `dcs.config.json` (лучше вне архива) и укажите путь к
  копии; см. §5 и §9.
- Первый запуск создаст администратора и напечатает логин и пароль; они также
  пишутся в `/var/lib/dcs/.initial-admin.txt` (0600) — см. §4.
- Проверка: `curl -fsS http://127.0.0.1:3000/api/health` → `"status":"ok"`.
- С телефона откройте `http://<LAN-IP>:3000` (IP ноутбука в Wi-Fi, не
  `localhost`). Как узнать IP, открыть firewall и что делать, если телефон не
  подключается, — §9 и §13.
- Не закрывайте терминал: `Ctrl+C` останавливает сервер штатно. Для постоянной
  работы используйте systemd (§7) или лаунчер.

L1: распакуйте свой комплект — `dcs-<version>-win-x64.zip` (Windows),
`dcs-<version>-mac-arm64.zip` (macOS Apple Silicon) или
`dcs-<version>-linux-x64.tar.gz` (Linux) — и запустите `start.cmd`,
`start.command` или `start.sh`. Лаунчер сам выставит `DCS_DATA_DIR`, `PORT`,
`HOSTNAME=0.0.0.0`, `DCS_LAN=1`, `DCS_EDGE=local`, подставит приватный пресет и
откроет LAN-адрес; подробности — в §7.

## 4. Первый запуск и администратор

На первом старте с пустым каталогом данных приложение создаёт служебного
администратора, если активных администраторов ещё нет:

- логин — `admin` (или `DCS_ADMIN_USERNAME`; если занят — `admin-2`, `admin-3`,
  …);
- пароль — случайные 16 символов; он печатается в консоль сервера и пишется в
  `<data-dir>/.initial-admin.txt` с правами `0600`;
- войдите в `/admin` (или на `/`), смените пароль в `/settings` и удалите
  `.initial-admin.txt`.

Пока активный администратор есть, повторный запуск новый пароль не создаёт.
Если все администраторы заблокированы или разжалованы, при следующем старте
создаётся новый служебный администратор, а `.initial-admin.txt` перезаписывается.
Если файл не записался (например, каталог данных только для чтения), пароль всё
равно напечатан в консоли — исправьте права и смените пароль.

Пароль первого администратора попадает в консоль и, при запуске через systemd,
в журнал. Ограничьте доступ к журналу, смените пароль и удалите файл. Бэкап
каталога данных содержит `.initial-admin.txt`, поэтому храните бэкапы так же
бережно, как сами данные.

Игроки регистрируются сами, если регистрация не ограничена в `/admin`. В
публичном режиме (политика включена) при регистрации требуется согласие; в
приватном LAN-пресете согласие не запрашивается и `consents.jsonl` не
создаётся. Регистрация, роли и вход только для персонала меняются в `/admin`
без перезапуска.

## 5. Переменные окружения, `.env.local` и конфиг

### 5.1. `.env.example` и `.env.local`

`.env.example` сам по себе не читается — это шаблон. Скопируйте его в
`.env.local` (права `0600`) или в отдельный env-файл для systemd:

```bash
cd /opt/dcs/current
cp .env.example .env.local
chmod 600 .env.local
```

Важно про то, когда переменные читаются:

- **`HOSTNAME` и `PORT`** standalone `server.js` читает до загрузки `.env*`,
  поэтому они должны быть в окружении процесса: `export` в оболочке (пример в
  §3) или `Environment=`/`EnvironmentFile=` в systemd. Одного `.env.local` для
  них недостаточно.
- **`DCS_DATA_DIR`, `DCS_AUTO_UPGRADE`, `DCS_BACKUP_DIR`** читает обёртка
  запуска (`start.js`/лаунчер) до Next и до загрузки `.env*`, в том числе когда
  она вызывает `ops/data-upgrade.mjs --auto`. Для ручного запуска их нужно
  `export`-ить (пример в §3), для systemd — задать в `Environment=` или
  `EnvironmentFile=`. Если положить только в `.env.local`, авто-обновление
  увидит `./data` и включённый режим по умолчанию.
- **Остальные `DCS_*`** Next подхватывает из `.env.local` рядом с `start.js`
  (а также `.env.production.local`, `.env.production`, `.env`). Уже заданные в
  окружении процесса переменные имеют приоритет: `.env.local` их не
  перетирает.
- В systemd `EnvironmentFile=` выставляет все переменные до старта процесса,
  поэтому файл, подключённый через него, работает и для `HOSTNAME`/`PORT`.
  Не дублируйте одни и те же значения в `Environment=` и `EnvironmentFile=` —
  держите их в одном месте.
- Для сервиса надёжнее держать env-файл и `dcs.config.json` вне папки версии
  (например, `/opt/dcs/etc/dcs.env` и `/opt/dcs/etc/dcs.config.json`) и
  подключать их по абсолютным путям: замена архива их не затронет.

Пример LAN-блока для `.env.local` / `dcs.env` (при ручном запуске
`HOSTNAME`/`PORT` продублируйте в `export`):

```dotenv
DCS_DATA_DIR=/var/lib/dcs
PORT=3000
HOSTNAME=0.0.0.0
DCS_LAN=1
DCS_EDGE=local
DCS_CONFIG_PATH=/opt/dcs/etc/dcs.config.json
```

### 5.2. Основные переменные

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `DCS_DATA_DIR` | `./data` | Каталог данных: пользователи, листы, история, `.session-secret`, `.totp-key`, `.initial-admin.txt`. Должен быть записываемым; относительный путь считается от рабочего каталога процесса. Держите его вне архива и используйте абсолютный путь. |
| `DCS_AUTO_UPGRADE` | включён | `0` отключает автоматический `ops/data-upgrade.mjs --auto` перед запуском (`start.js` и лаунчер); тогда preflight отказывает в старте на старых данных и печатает ручные команды. Ручные `--dry-run`/`--apply` этот флаг не отключает. |
| `DCS_BACKUP_DIR` | родитель `DCS_DATA_DIR` | Каталог полного tar-бэкапа, который `--apply`/`--auto` делает перед преобразованием, и каталог бэкапов меню лаунчера по умолчанию. Должен быть вне data-dir и доступен на запись процессу (для systemd — его `User=`); иначе автообновление откажет до записи. |
| `PORT` | `3000` | HTTP-порт сервера. |
| `HOSTNAME` | `0.0.0.0` у standalone `server.js` | Адрес привязки (bind). `127.0.0.1` — только loopback (за обратным прокси), `0.0.0.0` — все интерфейсы (LAN). В архиве это единственный способ задать bind; см. §6. |
| `DCS_LAN` | выключен (`0`/не задан) | `1` — явный LAN-режим: HTTP в доверенной сети, cookie без `Secure` и `__Host-`, предупреждение `lan_mode` в логе. Несовместим с `DCS_COOKIE_SECURE=1` (старт падает). Никогда не включайте в недоверенной сети и не открывайте порт в интернет. |
| `DCS_EDGE` | `proxy`; при `DCS_LAN=1` — `local` | `proxy` — доверять `X-Forwarded-For`/`X-Real-IP` от обратного прокси; `local` — доверять только адресу сокета (шим `lan-edge-shim.cjs` подставляет `x-real-ip` и убирает клиентский `X-Forwarded-For`). `proxy` для LAN за локальным TLS-прокси, `local` для прямого подключения. |
| `DCS_CONFIG_PATH` | `./dcs.config.json` | Путь к файлу настроек инстанса. Читается один раз при старте; после правки — перезапуск. Абсолютный путь вне архива переживает обновление. |
| `DCS_CONFIG` | не задан | JSON, накладываемый поверх файла конфигурации, например `{"instance":{"publicName":"Мой стол"}}`. Удобен для контейнеров; не для секретов — значение видно в окружении. Невалидный JSON останавливает старт. |
| `.env.example` | — | Шаблон всех переменных в корне архива: `DCS_SESSION_SECRET`, `DCS_TOTP_KEY`, `DCS_INVITE_KEY`, `DCS_COOKIE_SECURE`, `DCS_COOKIE_INSECURE`, `DCS_HISTORY_MAX_BYTES`, `DCS_MEMORY_WARN_BYTES`, `DCS_PUBLIC_URL`, `DCS_ADMIN_USERNAME`, `DCS_GIT_COMMIT`, `DCS_GIT_BRANCH`, `DCS_BUILD_DATE`, `DCS_AUTO_UPGRADE`, `DCS_BACKUP_DIR`. |

Дополнительно:

- `DCS_COOKIE_SECURE=1` явно включает `Secure`-cookie (в production они и так
  `Secure`); с `DCS_LAN=1` это ошибка конфигурации. `DCS_COOKIE_INSECURE=1` —
  только отладочный флаг для локального HTTP; в LAN используйте `DCS_LAN=1`, а
  не его.
- `DCS_SESSION_SECRET` можно не задавать: секрет создаётся в
  `<data-dir>/.session-secret` (0600). `DCS_TOTP_KEY` при отсутствии создаётся
  в `<data-dir>/.totp-key`, `DCS_INVITE_KEY` выводится из session secret; их
  явное задание помогает хранить ключи вне бэкапа данных. Подробности — в
  `.env.example`.
- `DCS_MEMORY_WARN_BYTES` (по умолчанию 640 МиБ) включает только запись
  события `memory.warning` в лог (в его `message` — прежний текст
  `[dcs] memory: ...`); он ничего не перезапускает и не ограничивает
  память. Порог выше рабочего набора soak-прогона (550–620 МиБ) и ниже
  `MemoryHigh=768M` шаблона юнита, поэтому предупреждение приходит до
  троттлинга cgroup. Жёсткий лимит задаёт systemd/Docker; бюджет памяти и
  калибровка — в [docs/deployment.md](docs/deployment.md).
- Форма значений `DCS_*` проверяется на старте: опечатка в числе, невалидный
  `DCS_CONFIG`/`DCS_PUBLIC_URL` или конфликт флагов останавливают запуск с
  понятной ошибкой. Неизвестные имена `DCS_*` не проверяются — следите за
  написанием.

### 5.3. Конфиг инстанса

`dcs.config.json` (или файл из `DCS_CONFIG_PATH`) задаёт имя инстанса, реквизиты
оператора, юридические страницы, почту и dev-origins. В архиве два шаблона:

- [dcs.config.example.json](dcs.config.example.json) — публичный: политика
  включена, условия выключены, почта выключена. Основа для HTTPS-деплоя.
- [dcs.config.private.example.json](dcs.config.private.example.json) —
  приватный LAN-пресет: `legal.privacy.enabled=false`,
  `legal.terms.enabled=false`, почта выключена, реквизиты пустые, `publicUrl`
  пуст. `/privacy` и `/terms` отключены, согласие не запрашивается.

Порядок разрешения: значения по умолчанию → файл из `DCS_CONFIG_PATH` →
`DCS_CONFIG` поверх файла. Конфиг читается один раз на процесс: после правки
перезапустите сервер. Скопируйте нужный шаблон в `dcs.config.json` (или
отдельный файл вне архива) и укажите путь в `DCS_CONFIG_PATH`; если в конфиге
будет SMTP-пароль, держите файл с правами `0600`.

- `privacy=false` вместе с `terms=true` несовместимы: конфигурация отклоняется
  на старте. Не включайте условия без политики.
- Почта в приватном LAN-пресете выключена: она требует HTTPS `publicUrl` в
  production. Не включайте SMTP в LAN-режиме; см. `docs/lan.md` и
  `docs/deployment.md`.
- Скрытие политики не отменяет обязанностей оператора по 152-ФЗ/GDPR: за
  данные отвечает оператор. См. §9.

## 6. `HOSTNAME` и `-H`

В архиве bind задаёт **переменная `HOSTNAME`**, а не аргументы командной строки:
`node start.js -H 127.0.0.1` не изменит адрес. `start.js` не разбирает `-H` и
`-p`; используйте `HOSTNAME=...` и `PORT=...`.

| Где | Что управляет bind | Как задать |
| --- | --- | --- |
| Архив, `node start.js` | `HOSTNAME` (по умолчанию `0.0.0.0`) | `HOSTNAME=127.0.0.1 node start.js`; для LAN — `HOSTNAME=0.0.0.0`. |
| Лаунчер | сам выставляет `HOSTNAME=0.0.0.0` | не задавайте вручную; при необходимости см. справку лаунчера. |
| Чекаут репозитория (не архив) | `next start` читает только `-H` | `-H 127.0.0.1` / `-H 0.0.0.0`; обёртка запуска сама добавляет `-H` по `HOSTNAME` (IP/`localhost`) и для LAN без IP. |

Практические правила:

- **LAN:** `HOSTNAME=0.0.0.0` (или конкретный LAN-IP). Если оставить
  `HOSTNAME=127.0.0.1`, сервер будет слушать только loopback и телефон не
  подключится — даже при `DCS_LAN=1`.
- **Публичный HTTPS за прокси:** `HOSTNAME=127.0.0.1`; наружу смотрит только
  reverse proxy.
- **Windows:** если в окружении уже есть `HOSTNAME` (имя машины), явно
  переопределите его: `set HOSTNAME=0.0.0.0` в `cmd` или
  `$env:HOSTNAME = '0.0.0.0'` в PowerShell перед `node start.js`.
- Меняете bind — перезапустите сервер и проверьте `curl` по нужному адресу.
  Смена `HOSTNAME` без перезапуска не действует.

## 7. Запуск, остановка, перезапуск

### 7.1. Вручную (L0, foreground)

```bash
cd /opt/dcs/current
node start.js
```

Остановка — `Ctrl+C` (SIGINT) или `kill -TERM <pid>` из другого терминала.
`start.js` перехватывает SIGINT/SIGTERM: перестаёт принимать соединения, ждёт
до 10 секунд завершения текущих ответов, затем закрывает соединения и выходит.
В лог пишутся события `shutdown.start`, `shutdown.done` (нормальный выход, код
0) или `shutdown.timeout` (код 1). `kill -9` — только в крайнем случае: он не
даёт дописать текущие записи.

При запуске без systemd сервер пишет логи в stdout/stderr; чтобы сохранить их,
перенаправьте вывод (`node start.js >> /var/log/dcs/server.log 2>&1`) и
настройте ротацию (пример `logrotate` — в §8). Для постоянной работы на Linux
используйте systemd.

Один процесс на каталог данных: при старте берётся
`<data-dir>/.instance.lock`. Второй сервер на том же `DCS_DATA_DIR` не
запустится (`Data directory is already in use by process <pid>`); для второго
инстанса нужен другой каталог данных и другой порт.

### 7.2. systemd (Linux)

В архиве лежит адаптированный unit [ops/dcs-prod.service](ops/dcs-prod.service):
`WorkingDirectory` — каталог архива, `ExecStart=/usr/bin/node start.js`,
`EnvironmentFile=` (необязательный файл с переменными), `Restart=always`.
Установка:

```bash
sudo cp ops/dcs-prod.service /etc/systemd/system/dcs-prod.service
sudo systemctl edit --full dcs-prod.service
# Проверьте User/Group, WorkingDirectory, DCS_DATA_DIR, PORT, HOSTNAME,
# EnvironmentFile и при необходимости пути к .env.local и конфигу.
sudo systemctl daemon-reload
sudo systemctl enable --now dcs-prod
systemctl status dcs-prod
```

Управление:

```bash
sudo systemctl stop dcs-prod
sudo systemctl restart dcs-prod
sudo systemctl start dcs-prod
journalctl -u dcs-prod -f
```

- `systemctl stop` посылает SIGTERM основному процессу `node start.js`; он
  завершается штатно (см. §7.1), поэтому текущие записи не обрываются.
- После правки unit-файла выполните `systemctl daemon-reload` и
  `systemctl restart dcs-prod`.
- Для LAN в unit (или в подключённом `EnvironmentFile`) должны быть как
  минимум `DCS_LAN=1`, `HOSTNAME=0.0.0.0`, `DCS_DATA_DIR=/var/lib/dcs`,
  `PORT=3000`:
  `Environment=DCS_LAN=1`, `Environment=HOSTNAME=0.0.0.0`,
  `Environment=DCS_DATA_DIR=/var/lib/dcs`, `Environment=PORT=3000`.
  Не ставьте `HOSTNAME=127.0.0.1` в LAN-юните — игроки не достучатся.
- Не дублируйте значения в `Environment=` и `EnvironmentFile=` — держите их в
  одном месте (в systemd файл `EnvironmentFile=` перекрывает `Environment=`).
  Удобно хранить env-файл и `dcs.config.json` вне каталога версии, например
  `/opt/dcs/etc/dcs.env` и `/opt/dcs/etc/dcs.config.json`, и указывать
  `EnvironmentFile=/opt/dcs/etc/dcs.env`,
  `DCS_CONFIG_PATH=/opt/dcs/etc/dcs.config.json`: тогда замена папки версии их
  не затрагивает.
- `Restart=always` перезапускает процесс после падения; при плановой остановке
  `systemctl stop` перезапуска не будет.

### 7.3. Лаунчер и обёртки запуска

В архиве (L0 и L1) запуск может делать лаунчер: `start.cmd` (Windows),
`start.command` (macOS), `start.sh` (Linux) или `node launcher.mjs` (в L0
нужен установленный Node.js; в L1 обёртки предпочитают `runtime/node`).
Лаунчер:

- задаёт `NODE_ENV=production`, `HOSTNAME=0.0.0.0`, `DCS_LAN=1`,
  `DCS_EDGE=local`, свободный `PORT` (3000 → 3001…3010, сохраняется в
  `<data-dir>/launcher.json`), `DCS_DATA_DIR` (профиль пользователя; `--portable`
  — `./data`) и подставляет `dcs.config.private.example.json`, если вы не
  задали `DCS_CONFIG_PATH`/`DCS_CONFIG`;
- проверяет, не запущен ли уже экземпляр (`/api/health` на сохранённом порту),
  ждёт `200` от health, показывает LAN-адрес(а) и первые креды из
  `<data-dir>/.initial-admin.txt`, открывает браузер на LAN-адресе (не
  `localhost`) и пишет лог в `<data-dir>/logs/server.log`. Пароль первого
  администратора в этот лог не пишется — он показывается в консоли/меню;
- даёт меню: `1) Запустить`, `2) Остановить`, `3) Перезапустить`, `4) Бэкап`,
  `5) Восстановить`, `6) Показать логи`, `7) Открыть папку данных`,
  `8) Выход`. «Выход» и `Ctrl+C`/`SIGTERM` останавливают сервер, а не оставляют
  его сиротой. `--headless` — без меню и браузера (процесс в переднем плане,
  `Ctrl+C`/`SIGTERM` останавливает сервер), `--no-open` — без браузера,
  `--open-connect` — открыть в браузере страницу подключения
  `http://<LAN-IP>:<port>/connect` вместо `/` (в т.ч. для уже запущенного
  экземпляра), `--connect` — только показать адреса и ссылку на `/connect` и
  выйти (сервер не запускает, браузер не открывает), `--port`, `--portable`,
  `--data-dir` — явные переопределения. В неинтерактивном stdin без
  `--headless` лаунчер работает как `--headless`. Полный список:
  `node launcher.mjs --help`;
- выбирает порт по приоритету: `--port` → `PORT` → сохранённый
  `<data-dir>/launcher.json` → первый свободный 3000…3010. В `launcher.json`
  только `port`, `version`, `updatedAt` и `backup: { launches, lastReminderAt?,
  lastBackupAt? }` — без кредов и секретов. Явные `DCS_*` сохраняются;
  `DCS_LAN=0` или `DCS_COOKIE_SECURE=1` — ошибка до старта, `DCS_EDGE=proxy`
  сохраняется с предупреждением;
- раз в 10 успешных запусков (и если бэкапа через меню не было или он старше
  14 дней) показывает одну строку-напоминание «пора сделать бэкап: меню →
  4) Бэкап» (в `--headless` — команду `ops/dcs-backup.mjs`); запуск не
  блокирует. «Бэкап» и «Восстановить» в меню обновляют `lastBackupAt` и
  сбрасывают счётчик; ручной запуск `ops/dcs-backup.mjs` счётчик не трогает;
- меню «Бэкап» вызывает `ops/dcs-backup.mjs` с `--out <data-dir>/../backups`
  (переопределяется
  `DCS_BACKUP_DIR`, `--keep` — `DCS_BACKUP_KEEP`, по умолчанию 7). Меню
  «Восстановить» останавливает сервер, проверяет `.sha256` и `tar -tzf`,
  переносит текущий data-dir в `<data-dir>.before-restore-<UTC>` (не удаляет
  его), распаковывает выбранный бэкап в чистый каталог и убирает из него
  `.instance.lock`; после этого сервер остаётся остановленным — запустите его
  и проверьте health/вход. Подробности — в §12;
- предупреждает, что LAN-режим — только для доверенной сети и что пароли,
  cookie и коды приглашений идут по HTTP открытым текстом; на Windows
  предупреждает про OneDrive/рабочий стол как каталог данных.

Если лаунчер сообщает, что сервер уже запущен, второй экземпляр не стартует:
откройте существующий адрес. `502`/`503`/`degraded` от health означают, что
процесс жив, но data-dir недоступен или на диске мало места (`checks.dataDir`/
`checks.disk`), — лаунчер покажет причину и не запустит второй сервер;
подробности — в §13. В L0 без лаунчера те же
переменные задаются вручную (см. §3).

### 7.4. Windows и macOS (L0)

`systemd` только для Linux; на Windows и macOS L0 запускается так же — те же
переменные и `node start.js` в консоли. PowerShell:

```powershell
$env:DCS_DATA_DIR = 'C:\dcs-data'
$env:HOSTNAME = '0.0.0.0'
$env:PORT = '3000'
$env:DCS_LAN = '1'
$env:DCS_CONFIG_PATH = '.\dcs.config.private.example.json'
node start.js
```

Остановка — `Ctrl+C` в том же окне. Для L1 используйте `start.cmd` /
`start.command`. Каталог данных выбирайте вне распакованного архива (например,
`C:\dcs-data` или `%LOCALAPPDATA%\DigitalCharsheets\data`), иначе обновление
папки затронет данные.

### 7.5. Windows installer (L2, 0.57.0+)

`dcs-<version>-win-x64-setup.exe` — per-user NSIS-установщик из того же
win-x64-комплекта. Права администратора при установке и удалении не нужны
(`RequestExecutionLevel user`), UAC при установке не появляется.

- **Каталог:** по умолчанию `%LOCALAPPDATA%\DigitalCharsheets\app`; на
  странице выбора его можно изменить (путь запоминается в
  `HKCU\Software\DigitalCharsheets\InstallDir`). Данные лаунчер по-прежнему
  держит в `%LOCALAPPDATA%\DigitalCharsheets\data`; установщик, обновление и
  деинсталлятор этот каталог не создают, не меняют и не удаляют.
- **Ярлыки:** в меню «Пуск» всегда появляется папка `Digital Character Sheets`
  с ярлыком приложения (`start.cmd`) и помощником «Разрешить доступ из
  локальной сети» (`lan-access.cmd`). Ярлык на рабочем столе — включён по
  умолчанию. Автозапуск («Запускать при входе в Windows») — выключен по
  умолчанию; он запускает `start.cmd --headless` свёрнутым, а обычный запуск
  из «Пуск» находит уже работающий сервер и открывает его в браузере.
- **Доступ из локальной сети:** отдельный чекбокс (выключен по умолчанию)
  запускает `lan-access.cmd` от администратора (один UAC) — добавляется
  правило брандмауэра для частной сети для `runtime\node.exe`. Отмена UAC
  установку не отменяет: ярлык в «Пуск» можно запустить позже. Windows также
  сам спросит про сеть при первом запуске сервера.
- **Запуск:** на финишной странице приложение запускается (галочка включена по
  умолчанию). Тихая установка: `setup.exe /S` — без страниц и без запуска
  приложения; `/D=<папка>` (последним параметром, без кавычек) задаёт каталог.
- **Обновление:** закройте приложение, скачайте и проверьте новый `setup.exe`
  и запустите его. Дефолтная папка `app` заменяется целиком (включая установку
  поверх прошлой версии); в кастомной папке удаляются только файлы из
  манифеста прошлой установки, чужие файлы и `data/` остаются. Данные не
  меняются.
- **Удаление:** «Параметры → Приложения → Установленные приложения → Digital
  Character Sheets» или `uninstall.exe` в папке установки; тихо —
  `uninstall.exe /S`. Удаляются app (кроме `data/`), ярлыки, автозапуск и
  записи HKCU; `data/` остаётся, интерактивное удаление про данные не
  спрашивает. Правило брандмауэра удаляется best-effort без UAC; если не
  удалилось — удалите правило `Digital Character Sheets (LAN)` в «Безопасность
  Windows → Брандмауэр».
- **Подпись:** Authenticode-подписи пока нет: скачанный `setup.exe` один раз
  проходит SmartScreen (**More info → Run anyway**). Хук `DCS_SIGN_CMD` для
  сборки описан в `docs/deployment.md`.

## 8. Health, версия, логи

```bash
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS http://127.0.0.1:3000/api/version
```

- `/api/health` — без авторизации. `200` и `"status":"ok"` — процесс работает,
  каталог данных доступен на запись, свободного места не меньше
  `DCS_MIN_FREE_BYTES` (64 МиБ по умолчанию; `checks.disk: "error"` — `statfs`
  недоступен, диск проверяйте снаружи). `503` и `"status":"degraded"` — процесс
  жив, но `checks.dataDir` равен `"error"` (каталог отсутствует или только для
  чтения) или `checks.disk` равен `"low"` (мало места). `curl -fsS` на `503`
  завершается ошибкой; тело ответа видно через
  `curl -sS -i http://127.0.0.1:3000/api/health`.
- `/api/version` — версия приложения, `commit`, `buildDate`, `buildId`, версия
  Node. `start.js` подставляет в процесс коммит и дату сборки, поэтому после
  обновления сверяйте `commit`/`version` с новым архивом.
- Если сервер слушает конкретный LAN-IP (`HOSTNAME=192.168.x.x`), замените
  `127.0.0.1` в `curl` на этот адрес. При `HOSTNAME=0.0.0.0` loopback работает.

Логи — JSON-строки в stdout/stderr (по одной на событие):

- **L0 вручную:** вывод в терминале; при перенаправлении — в вашем файле.
  Приложение само файл журнала не создаёт и не ротирует.
- **systemd:** `journalctl -u dcs-prod -f`, последние строки —
  `journalctl -u dcs-prod -n 200 --no-pager`.
- **Лаунчер (L0/L1):** `<data-dir>/logs/server.log`, например
  `/var/lib/dcs/logs/server.log`; смотрите `tail -f` или пункт меню «Показать
  логи».

Полезные события: `lan_mode` (`severity:"warn"`, один раз при старте LAN),
`shutdown.start`/`shutdown.done`/`shutdown.timeout`, `http.request` (метод,
путь, **фактический** статус ответа и requestId; строка пишется по завершении
ответа, `/api/health` и статика не попадают), `startup.*`
(`startup.profiles.checked`, `startup.characters.checked`,
`startup.admin.created`, `startup.preflight.blocked` — полный текст
`[dcs] preflight: ...` лежит в `error.message`), `maintenance.*`,
`memory.warning` (поля `rssMiB`/`heapUsedMiB`/`thresholdMiB`, в `message` —
прежний `[dcs] memory: ...`). Пароли, cookie и токены в запросах
редактируются; тела запросов не логируются. Исключение — баннер первого
администратора: он печатается один раз в stdout человекочитаемым текстом,
а не JSON, и пароль в JSON-события не попадает (см. §4); при
`DCS_QUIET_ADMIN_CREDS=1` и записанном `.initial-admin.txt` баннер не
печатается. Журнал запросов (пути, время, статусы) и остальные события всё
равно могут содержать персональные данные — ограничьте доступ и настройте
срок хранения.

**Ротация.** Приложение пишет в stdout/stderr и файлы не ротирует. В systemd
журнал ведёт journald — ограничьте его `SystemMaxUse=`/`MaxRetentionSec=` (не
дольше 14 дней, как обещает политика). При ручном запуске и на стенде с
перенаправлением в `server.log` (в том числе через лаунчер) настройте
`logrotate`, например:

```text
/var/lib/dcs/logs/server.log {
    daily
    rotate 14
    maxsize 50M
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}
```

`copytruncate` не требует перезапуска сервера, но может потерять строки между
копированием и обрезанием — для стенда это приемлемо, для аудита нет. Для
одноразового прогона просто сохраните или удалите файл после него. Полный
раздел про journald, nginx, Caddy и `server.log` —
в [docs/deployment.md](docs/deployment.md#log-rotation).

## 9. LAN, порт, firewall и приватный пресет

Подробный сценарий, ограничения и примеры — в [docs/lan.md](docs/lan.md).
Коротко:

1. **Только доверенная сеть.** `DCS_LAN=1` — явный отказ от TLS: пароли,
   recovery-фразы, cookie и коды приглашений идут по HTTP открытым текстом.
   Допустимы домашняя Wi-Fi с WPA2/3 или доверенный VPN/Tailscale. Гостевой
   Wi-Fi, публичные сети и port-forward с роутера — запрещены.
2. **Периметр — сеть, а не приложение.** Любой в LAN может открыть `/login` и
   `/admin`; роли, лимиты и блокировки остаются, но «сосед по Wi-Fi» — реальный
   актор. Смените первый пароль администратора, не используйте важные пароли
   повторно. Не публикуйте A-запись/случайное публичное имя на LAN-IP (DNS
   rebinding).
3. **Обязательные настройки:** `DCS_LAN=1`, `HOSTNAME=0.0.0.0`, `DCS_EDGE=local`
   (по умолчанию при LAN), приватный пресет через `DCS_CONFIG_PATH` или
   `DCS_CONFIG`. Не задавайте `DCS_COOKIE_SECURE=1` вместе с `DCS_LAN=1` —
   старт упадёт.
4. **Firewall:** откройте TCP-порт только для доверенной подсети и только на
   доверенном интерфейсе. Примеры (замените подсеть и порт):

   ```bash
   # ufw (Linux) — подсеть своей LAN, здесь 192.168.1.0/24
   sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp
   sudo ufw status

   # firewalld (Linux)
   sudo firewall-cmd --permanent --add-rich-rule='rule family="ipv4" source address="192.168.1.0/24" port port="3000" protocol="tcp" accept'
   sudo firewall-cmd --reload
   ```

   Windows (PowerShell от администратора):
   `New-NetFirewallRule -DisplayName "DCS LAN" -Direction Inbound -Protocol TCP -LocalPort 3000 -RemoteAddress LocalSubnet -Action Allow -Profile Private`.
   В установленном приложении (setup.exe, 0.57.0+) есть помощник: ярлык
   «Разрешить доступ из локальной сети» в «Пуск» или `lan-access.cmd` в папке
   установки — он сам запросит администратора и добавит правило
   `Digital Character Sheets (LAN)` для `runtime\node.exe` только на частном
   профиле.
   macOS: разрешите входящие подключения для `node` в настройках firewall.
   Не открывайте порт правилом «для всех» и не делайте port-forward на роутере.
5. **Порт:** меняется переменной `PORT` (`.env.local`, unit, export) и
   перезапуском. После смены порта обновите правило firewall и адрес в
   браузере. Лаунчер сам выбирает свободный порт (3000–3010) и хранит его
   в `<data-dir>/launcher.json`.
6. **IP и DHCP:** адрес ноутбука может смениться после перезагрузки роутера.
   Зарезервируйте IP за ноутбуком в DHCP роутера; узнайте адрес командой
   `ip -4 addr` (Linux), `ipconfig` (Windows), `ifconfig` (macOS) и откройте
   `http://<LAN-IP>:<port>`. mDNS/`dcs.local` не поддерживается. Если адрес
   сменился, игрокам нужен новый адрес; старые ссылки приглашений/display
   могут перестать открываться.
7. **Origin приглашений и display:** ссылки приглашений, экрана и шаринга
   строятся от серверного origin (`PublicInstanceConfig.links.origin`): в
   LAN/приватном режиме это `DCS_CONNECT_URL`, адрес запроса (если он не
   `localhost`) или первый LAN-адрес из интерфейсов; в публичном HTTPS —
   `instance.publicUrl`/`DCS_PUBLIC_URL` или хост запроса. Поэтому админка,
   открытая по `localhost`, больше не рассылает `http://localhost:...`, но
   открывать её по `http://<LAN-IP>:<port>` по-прежнему рекомендуется; после
   смены DHCP-адреса ссылки нужно перевыпустить. Для игроков есть страница
   `/connect` (только LAN/приватный режим; в публичном HTTPS — 404): она
   показывает LAN-адрес(а), QR на LAN-IP и три шага подключения; открыть её
   можно из `/admin` (карточка «Доступ по локальной сети», только в LAN или
   приватном пресете), по `http://<LAN-IP>:<port>/connect` или лаунчером с
   `--open-connect`. Страница не зависит от `window.location.origin`: QR ведёт
   на LAN-адрес, даже если саму страницу открыли по `localhost`. Если адрес
   нестандартный (NAT/несколько сетей), оператор может задать его через
   `DCS_CONNECT_URL=http://host:port` (см. §13).
8. **Приватный пресет:** [dcs.config.private.example.json](dcs.config.private.example.json)
   отключает `/privacy`, `/terms`, consent-гейт и запись `consents.jsonl`,
   почта выключена. Это режим «для своих», а не освобождение от 152-ФЗ/GDPR:
   оператор отвечает за данные и их защиту. `privacy=false` + `terms=true` —
   несовместимая комбинация. Публичный шаблон
   [dcs.config.example.json](dcs.config.example.json) оставляет политику
   включённой и подходит для HTTPS-деплоя.
9. **Почта:** в LAN-пресете выключена; включение требует HTTPS `publicUrl` в
   production. Не включайте SMTP в LAN-режиме — см. `docs/lan.md`.
10. **Аккаунты:** по умолчанию регистрация открыта; игроки создают аккаунты
    сами. Ограничить регистрацию или вход можно в `/admin` (настройки сайта),
    без перезапуска. Приглашения столов (`/join/<code>`) и display-ссылки
    (`/display/<token>`) работают по LAN-адресу; проверяйте их с телефона, а
    не с `localhost`.

## 10. Публичный HTTPS-режим (кратко)

Публичный инстанс не использует `DCS_LAN=1`: TLS терминирует обратный прокси,
приложение слушает loopback.

- `HOSTNAME=127.0.0.1`, `PORT=3000`, `DCS_LAN` не задан, `DCS_EDGE=proxy` (по
  умолчанию), `DCS_CONFIG_PATH` — публичный конфиг (основа —
  [dcs.config.example.json](dcs.config.example.json), политика включена,
  заполнены реквизиты оператора).
- Обратный прокси (nginx, Caddy, Traefik) терминирует HTTPS, передаёт `Host` и
  `X-Forwarded-Proto`, перезаписывает `X-Forwarded-For`/`X-Real-IP`; порт
  приложения не открыт в интернет.
- Cookie в production — `Secure` и `__Host-`; `DCS_COOKIE_INSECURE=1` — только
  для локальной отладки, не для публичного инстанса.
- Не ставьте `DCS_LAN=1` на публичном инстансе и не открывайте HTTP-порт в
  интернет.
- nginx, обновление, почта и остальные детали — в
  [docs/deployment.md](docs/deployment.md).

Если LAN-инстанс закрыт локальным TLS-прокси, укажите `DCS_EDGE=proxy` и
`HOSTNAME=127.0.0.1`; чтобы cookie были `Secure`, не включайте `DCS_LAN` и
работайте как публичный инстанс. Вариант с `DCS_LAN=1` за TLS-прокси оставляет
cookie без `Secure` — осознанный компромисс, описанный в `docs/lan.md`.

## 11. Обновление, откат, data-upgrade и preflight

Архив обновляется вручную: скачали новый архив → проверили целостность →
остановили сервер → сделали бэкап данных → распаковали рядом → переключили
папку → запустили и проверили. Перевод данных при смене baseline выполняет
сам `start.js` (и лаунчер) до старта сервера: он вызывает
`ops/data-upgrade.mjs --auto`, который при необходимости делает полный
tar-бэкап вне data-dir. `git`, автообновление кода и пересборка не нужны.
Каталог данных и конфиг остаются снаружи и при обновлении не перезаписываются.

### 11.1. Проверка архива

Скачайте в один каталог архив (`dcs-<version>-node.tar.gz` или `.zip`),
`SHA256SUMS` и, если он опубликован, `SHA256SUMS.sig`. Затем из этого каталога:

```bash
# Linux: оба архива на месте
sha256sum -c SHA256SUMS
# Если скачан только один архив:
grep 'dcs-<version>-node.tar.gz' SHA256SUMS | sha256sum -c -

# macOS:
shasum -a 256 -c SHA256SUMS
```

В Windows сверьте `Get-FileHash .\dcs-<version>-node.tar.gz -Algorithm SHA256`
с соответствующей строкой `SHA256SUMS`.

Подпись `SHA256SUMS.sig` опциональна: она есть только у релиза, собранного с
ключом подписи. Если файл рядом есть, проверьте его (нужен
`keys/allowed_signers` — из распакованного архива или доверенной копии):

```bash
ssh-keygen -Y verify -f /path/to/allowed_signers \
  -I release@digitalcharsheets -n file \
  -s SHA256SUMS.sig < SHA256SUMS
```

Если `SHA256SUMS.sig` нет, релиз не подписан: `SHA256SUMS` защищает от
повреждения файла, но не от подмены. `keys/allowed_signers` из самого нового
архива доверенен настолько, насколько доверенен скачанный архив; для строгой
проверки берите `allowed_signers` из доверенной копии. Подробности —
[keys/README.md](keys/README.md).

### 11.2. Порядок обновления

1. Остановите сервер: `sudo systemctl stop dcs-prod`, `Ctrl+C` в foreground или
   «Остановить» в лаунчере.
2. Сделайте бэкап данных (при остановленном сервере):
   `DCS_DATA_DIR=/var/lib/dcs node ops/dcs-backup.mjs --out /var/backups/dcs --keep 14`.
   Сохраните также копию `.env.local` и `dcs.config.json` (если они лежат внутри
   старой папки).
3. Распакуйте новый архив рядом со старым, не поверх него: например,
   `/opt/dcs/releases/dcs-X.Y.Z/`. Старую папку сохраните для отката.
4. Если данные от более старой схемы, отдельная команда не нужна: `start.js`
   и лаунчер нового архива сами вызовут `ops/data-upgrade.mjs --auto` до
   старта сервера и сделают tar-бэкап вне data-dir (см. §11.3). Для проверки
   до переключения можно выполнить только чтение:
   `node ops/data-upgrade.mjs --data-dir /var/lib/dcs --dry-run`. Каталог для
   бэкапа (`DCS_BACKUP_DIR` или `--backup-dir`) должен быть доступен на запись
   пользователю сервиса.
5. Переключите `/opt/dcs/current` на новую папку (или `WorkingDirectory` в
   unit-файле). Убедитесь, что `DCS_DATA_DIR`, `dcs.config.json`, `.env.local`
   доступны из новой папки: надёжнее держать их вне версии и ссылаться по
   абсолютным путям (см. §7.2).
6. Запустите сервер и проверьте:
   `curl -fsS http://127.0.0.1:3000/api/health` и `curl -fsS http://127.0.0.1:3000/api/version`
   (новая версия и коммит), затем лог, вход в `/admin` и вход игрока с
   телефона. Если автоматический режим выключен (`DCS_AUTO_UPGRADE=0`), не
   сработал или сервер запущен напрямую (`node server.js`), preflight
   откажет и напечатает ручные команды.
7. Старую папку и бэкап до обновления не удаляйте, пока новая версия не
   проверена.

`data/` (каталог данных) при замене папки не трогается: он не входит в архив и
не копируется из него. Если вы положили `DCS_DATA_DIR` внутрь старой папки
архива, вынесите его наружу до первого обновления.

### 11.3. `data-upgrade` и preflight

Приложение читает только текущую версию схемы данных и само данные не
преобразует. При старте preflight проверяет профили, листы, сцены и столы и,
если находит старые или более новые файлы, **не запускает сервер**, не изменяет
данные и печатает список несовместимых файлов и команды перехода. До этого
`start.js` и лаунчер вызывают `ops/data-upgrade.mjs --auto`: на старых данных
скрипт делает полный tar-бэкап вне data-dir и применяет те же преобразования,
что `--apply`, а на актуальных данных ничего не пишет. Автоматический режим
отключается `DCS_AUTO_UPGRADE=0`; при ошибке, более новой версии или живом
`.instance.lock` сервер не стартует, данные не меняются. Newer-данные (из более
новой версии) старым бинарником не читаются — используйте более новый архив
или восстанавливайте подходящий бэкап.

Ручной порядок при старых данных (сервер остановлен) остаётся для проверки и
восстановления:

```bash
cd /opt/dcs/releases/dcs-X.Y.Z

# 1. Проверка без записи. Коды: 0 — изменений нет, 2 — изменения найдены,
#    1 — отказ/ошибка.
node ops/data-upgrade.mjs --data-dir /var/lib/dcs --dry-run

# 2. Просмотрите отчёт и примените. Перед записью скрипт делает полный
#    tar-бэкап data-dir вне data-dir (по умолчанию рядом с ним; можно задать
#    --backup-dir /var/backups/dcs).
node ops/data-upgrade.mjs --data-dir /var/lib/dcs --apply
```

- `--apply` и `--auto` требуют `tar` и остановленный сервер: живой
  `.instance.lock` приводит к отказу. `--dry-run` безопасен и ничего не пишет.
- `--auto` — режим точек запуска: изменений нет — тихий код `0`; старые
  данные — тот же путь, что `--apply`; ошибки и более новые версии — отказ без
  записи. `DCS_AUTO_UPGRADE=0` отключает автоматический вызов.
- Для invite/display-записей нужен ключ: `--invite-key`, `DCS_INVITE_KEY`,
  `DCS_SESSION_SECRET` или читаемый `<data-dir>/.session-secret`. Если ключа
  нет, а записи есть, скрипт падает до записи.
- `--backup-dir DIR` или `DCS_BACKUP_DIR` задаёт каталог tar-бэкапа (не внутри
  `data-dir`; для сервиса он должен быть записываемым его пользователем);
  `--json` печатает машинный отчёт; `--help` — все флаги.
- Если `--dry-run` вернул `0` (изменений нет), `--apply` не нужен. После
  `--apply` запустите сервер; preflight должен пропустить данные.
- Preflight печатает команды перехода; в архиве используйте формы
  `node ops/data-upgrade.mjs ...`. Если в сообщении видна команда из
  репозитория, выполняйте архивный эквивалент из этого раздела.

### 11.4. Откат

1. Остановите новый сервер.
2. Верните `/opt/dcs/current` (или `WorkingDirectory`) на старую папку.
3. Если схема данных **не** менялась, запустите старую версию и проверьте
   `/api/health` и `/api/version`.
4. Если `data-upgrade --apply` выполнялся, старая версия не прочитает новые
   данные. Восстановите каталог данных из бэкапа, снятого до обновления (или из
   tar-бэкапа, который создал `--apply`), затем запустите старую версию.
   Откат «только бинарника» после смены baseline невозможен.
5. После отката проверьте health, версию и вход; данные, записанные после
   обновления, при восстановлении старого бэкапа теряются — если они нужны,
   сохраните их отдельно.

## 12. Бэкап и восстановление

Бэкап — это архив всего каталога данных: пользователи, листы, история, столы,
сцены, trash, shares, а также `.session-secret`, `.totp-key`,
`.initial-admin.txt`, настройки и `consents.jsonl`. Это **персональные данные и
секреты**. Храните бэкапы вне каталога данных и вне общего доступа, ограничьте
права (`chmod 700` на каталог бэкапов, `0600` на файлы), копируйте offsite и не
держите единственную копию на том же диске.

### 12.1. Создание

Каталог данных выбирается переменной `DCS_DATA_DIR`:

```bash
# Обычный бэкап; каталог --out не должен лежать внутри data-dir.
DCS_DATA_DIR=/var/lib/dcs node ops/dcs-backup.mjs --out /var/backups/dcs --keep 14

# Посмотреть, что будет сделано, без записи:
DCS_DATA_DIR=/var/lib/dcs node ops/dcs-backup.mjs --out /var/backups/dcs --dry-run

# Все флаги и значения по умолчанию:
node ops/dcs-backup.mjs --help
```

- `--out` — каталог бэкапов, `--keep` — сколько последних архивов хранить,
  `--dry-run` — только показать план. Скрипт создаёт архив данных; если рядом
  появляется файл контрольной суммы, используйте его при восстановлении.
  Ротация удаляет только свои старые архивы. Меню лаунчера по умолчанию пишет
  бэкапы в `<data-dir>/../backups` (или `DCS_BACKUP_DIR`), оставляя 7 последних
  (`DCS_BACKUP_KEEP`); при `--portable` это `<папка архива>/backups` — копируйте
  бэкапы наружу до обновления.
- В лаунчере бэкап доступен из меню; «Бэкап» обновляет `lastBackupAt` в
  `launcher.json`, сбрасывает счётчик напоминания и пишет архив в
  `<data-dir>/../backups`; лог — в `<data-dir>/logs/server.log`.
- Для регулярного бэкапа добавьте задание cron или systemd timer, например
  (пользователь сервиса, путь к `node` при необходимости укажите полный):

  ```cron
  15 3 * * * cd /opt/dcs/current && DCS_DATA_DIR=/var/lib/dcs node ops/dcs-backup.mjs --out /var/backups/dcs --keep 14
  ```

- Бэкап на работающем сервере допустим, но для гарантированно согласованной
  копии (и перед обновлением) останавливайте сервер. Остановленный сервер
  также гарантирует, что в архив не попадёт живой `.instance.lock`.
- Восстановление без `.session-secret` разлогинит пользователей, без
  `.totp-key` сломает существующий TOTP; `.initial-admin.txt` содержит пароль
  первого администратора. Не передавайте бэкапы третьим лицам и не кладите их
  в архив приложения.

### 12.2. Восстановление

1. Остановите сервер (`systemctl stop dcs-prod`, `Ctrl+C` или меню лаунчера).
2. Проверьте целостность выбранного бэкапа: по файлу контрольной суммы, если
   скрипт его создаёт, иначе посчитайте SHA-256 сами (`sha256sum`, `shasum -a
   256`, `Get-FileHash`) и сверьте с сохранённым значением.
3. Уберите текущий каталог данных в сторону, не удаляя его:
   `mv /var/lib/dcs /var/lib/dcs.before-restore`.
4. Создайте чистый каталог и распакуйте бэкап:
   `mkdir -p /var/lib/dcs && tar -xzf /var/backups/dcs/<архив>.tar.gz -C /var/lib/dcs`
   (для `.zip` — `unzip`; если внутри архива есть верхнеуровневая папка,
   перенесите её содержимое в `/var/lib/dcs`).
5. Проверьте, что на месте `users/`, `parties/`, `.session-secret`; выдайте
   права пользователю сервиса (`chown -R dcs:dcs /var/lib/dcs`,
   `chmod 700 /var/lib/dcs`). Брошенный `.instance.lock` с мёртвым PID
   снимается сам; удалите этот файл из восстановленной копии, только если
   уверены, что сервер остановлен (например, PID из лока переиспользован).
6. Запустите сервер, проверьте `/api/health`, `/api/version`, лог и вход.
   Если бэкап снят со старой схемы, сначала выполните `data-upgrade`
   (§11.3); если он снят с более новой версии, запускайте подходящий архив, а
   не старый.
7. Убедитесь, что данные и вход работают, и только потом удалите
   `/var/lib/dcs.before-restore`.

Меню лаунчера «Восстановить» выполняет шаги 1–5 автоматически: проверяет
SHA-256 и `tar -tzf`, переносит текущий каталог в
`<data-dir>.before-restore-<UTC>` (не удаляя его), распаковывает бэкап в чистый
`data-dir`, удаляет из восстановленной копии `.instance.lock` и оставляет
сервер остановленным. При ошибке распаковки старый каталог возвращается на
место. После восстановления запустите сервер и проверьте `/api/health`,
`/api/version` и вход.

## 13. Устранение неполадок

### Порт занят (`EADDRINUSE`)

Сервер не стартует, в логе `EADDRINUSE`/`address already in use`. Найдите
процесс на порту и либо остановите его, либо смените `PORT`:

```bash
ss -ltnp 'sport = :3000'                         # Linux
lsof -nP -iTCP:3000 -sTCP:LISTEN                 # Linux/macOS
netstat -ano | findstr :3000                     # Windows (cmd)
```

Смена порта: `PORT` в `.env.local`/unit/export → перезапуск → обновите
firewall и адрес. Лаунчер сам берёт свободный порт 3001–3010 и пишет его в
`<data-dir>/launcher.json`; `--port` задаёт порт явно. Не запускайте второй
экземпляр на том же `DCS_DATA_DIR` — он откажется стартовать из-за
`.instance.lock`.

### Права (`EACCES`, `permission denied`)

- Каталог данных должен принадлежать пользователю сервиса и быть записываемым:
  `chown -R dcs:dcs /var/lib/dcs`, `chmod 700 /var/lib/dcs`; в systemd проверьте
  `User=`/`Group=`.
- `.env.local` и файлы с секретами — `0600`; каталог архива — доступен на
  чтение. Не запускайте сервер от root без необходимости.
- Проверьте, что диск не заполнен (`df -h`) и каталог не на read-only-монтировании
  (`mount`); в SELinux/AppArmor смотрите audit-лог.
- Если сервер только что работал от другого пользователя, исправьте владельца
  всего `DCS_DATA_DIR`, включая скрытые файлы (`.session-secret`, `.totp-key`).

### `503`/`degraded`: data-dir или место на диске

`/api/health` отвечает `503` и `{"status":"degraded","checks":{"dataDir":"error"}}`
— процесс жив, но каталог данных отсутствует или недоступен на запись; при
`{"checks":{"disk":"low"}}` — свободного места меньше `DCS_MIN_FREE_BYTES`
(64 МиБ по умолчанию). Сервер при этом не перезапускайте и второй экземпляр не
поднимайте:

1. Проверьте фактическое значение `DCS_DATA_DIR` (`.env.local`, unit,
   окружение оболочки — что именно унаследовал процесс).
2. Проверьте путь, права, владельца, свободное место и read-only-монтирование.
3. Исправьте причину и перезапустите сервер; снова проверьте `/api/health`.
4. Если каталог был недоступен уже на старте, процесс мог завершиться раньше
   (ошибка lock/записи в логе) — смотрите лог, исправьте права и запустите
   заново.

### «Data directory is already in use»

В `<data-dir>/.instance.lock` записан PID живого процесса: уже запущен сервер
на этом каталоге. Остановите его (`systemctl stop`, `Ctrl+C`) или укажите
другой `DCS_DATA_DIR`/порт. Не удаляйте `.instance.lock` у работающего сервера.
Если процесс упал, лок с мёртвым PID снимается автоматически при следующем
старте. Лаунчер сам проверяет `/api/health` и не запускает второй
экземпляр.

### Старая схема, preflight и `data-upgrade`

- **Симптом:** сервер не стартует, в логе событие `startup.preflight.blocked`
  с текстом `[dcs] preflight: данные ... не соответствуют текущей версии
  схемы`, список файлов и команды. **Решение:**
  сначала проверьте, что автоматический режим не отключён
  (`DCS_AUTO_UPGRADE`), есть доступный на запись каталог бэкапа
  (`DCS_BACKUP_DIR`/`--backup-dir`) и сервер запущен через `start.js`/лаунчер,
  а не `node server.js`; затем остановите сервер, сделайте бэкап, выполните
  `node ops/data-upgrade.mjs --data-dir /var/lib/dcs --dry-run`, просмотрите
  отчёт, затем `--apply`, запустите сервер (§11.3).
- **`--dry-run` вернул `2`:** найдены изменения, ничего не записано; это
  нормальный результат проверки. **`0`:** изменений нет. **`1`:** отказ или
  ошибка — читайте сообщение (живой lock, старые/неизвестные версии, сбой
  бэкапа/записи, нет ключа invite/display).
- **Нет ключа invite/display:** задайте `--invite-key`, `DCS_INVITE_KEY`,
  `DCS_SESSION_SECRET` или убедитесь, что `<data-dir>/.session-secret` читается.
  Не меняйте ключ без необходимости: старые коды приглашений могут стать
  недействительными.
- **Ошибка `tar` при `--apply`:** установите `tar`; каталог `--backup-dir` не
  должен лежать внутри `data-dir`.
- **Данные новее сборки:** preflight откажет; запустите более новый архив или
  восстановите бэкап, совместимый с этой версией. Не правьте версии в JSON
  вручную.
- **Откат после `--apply`:** только вместе с восстановлением данных из бэкапа
  (§11.4); один старый бинарник новые данные не прочитает.

### Телефон не подключается

Проверяйте по порядку:

1. Телефон и ноутбук в одной сети (тот же SSID, не гостевая сеть); на роутере
   выключена изоляция клиентов (AP isolation).
2. Сервер запущен и на ноутбуке `curl -fsS http://127.0.0.1:3000/api/health`
   отвечает `ok`.
3. `HOSTNAME` не равен `127.0.0.1`: для LAN нужен `0.0.0.0` (или LAN-IP).
   Проверьте в логе строку `Network: http://0.0.0.0:3000` (или адрес, который
   вы задали).
4. `DCS_LAN=1` установлен; в логе есть одно событие `lan_mode`
   (`severity:"warn"`). Без `DCS_LAN=1` cookie будут `Secure`, и вход по HTTP
   не сохранится.
5. Firewall пропускает TCP-порт с подсети телефонов (§9); проверьте также
   firewall на роутере и что порт не занят другим сервисом.
6. Открывайте `http://<LAN-IP>:<port>`, а не `localhost`/`127.0.0.1`; IP мог
   смениться по DHCP — проверьте его заново. Адрес должен быть доступен с
   другого устройства: откройте `http://<LAN-IP>:<port>/api/health` в браузере
   телефона.
7. Браузер может принудительно переходить на HTTPS или помнить старую сессию:
   откройте адрес явно с `http://`, очистите данные сайта, отключите VPN/прокси
   на телефоне. После смены режима HTTPS→HTTP старые `Secure`/`__Host-` cookie
   не используются — войдите заново.
8. Если health с телефона открывается, а страницы нет — смотрите лог запросов
   (`http.request`): доходят ли запросы и с каким статусом. Проверьте, что не
   включён `DCS_EDGE=proxy` без прокси (в LAN по умолчанию `local`).
9. Ссылки приглашений/display, отправленные из админки, открытой по
   `localhost`, содержат `localhost`; откройте админку по LAN-IP и создайте
   ссылку заново. Адрес для игроков и QR — на странице `/connect` (или
   `--open-connect` у лаунчера); если `/connect` показывает не тот адрес,
   задайте `DCS_CONNECT_URL=http://<LAN-IP>:<port>`.

### Вход и cookie в LAN

- `DCS_LAN=1` + `DCS_COOKIE_SECURE=1` — ошибка старта; уберите
  `DCS_COOKIE_SECURE`. `DCS_COOKIE_INSECURE=1` — только для отладки, в LAN
  используйте `DCS_LAN=1`.
- После переключения режима очистите cookie сайта и войдите заново.
- Если вход не проходит у всех, проверьте лог: ошибки `EnvConfigError` или
  предупреждение `lan_mode`; убедитесь, что процесс перезапущен после правки
  `.env.local`/конфига.

### Почта

В LAN-пресете почта выключена; включение требует HTTPS `publicUrl` в
production и корректного блока `mail` в конфиге. Для LAN она не
предназначена — см. `docs/lan.md` и `docs/deployment.md`.

### После обновления не стартует

- Проверьте, что `.env.local` и `dcs.config.json` доступны из новой папки:
  относительные `DCS_CONFIG_PATH`/`EnvironmentFile` разрешаются от
  `WorkingDirectory`, поэтому при замене папки их нужно перенести или задать
  абсолютные пути вне версии.
- Проверьте, не отключён ли автоматический `data-upgrade` (`DCS_AUTO_UPGRADE`),
  доступен ли каталог бэкапа, не занят ли порт и доступен ли `DCS_DATA_DIR` на
  запись. Ошибка конвертера в логе запуска начинается с `start.data_upgrade`.
- Сверьте `/api/version`: `commit`/`version` должны соответствовать новому
  архиву; если сервер не отвечает, смотрите лог запуска.

### Память

При превышении `DCS_MEMORY_WARN_BYTES` (по умолчанию 640 МиБ) в лог пишется
событие `memory.warning` (в `message` — прежний текст `[dcs] memory: ...`);
это только сигнал, процесс не перезапускается. Жёсткий
лимит задаёт systemd (`MemoryHigh=768M`/`MemoryMax=1G` в шаблоне юнита) или
контейнер; подробности, бюджет памяти и калибровка — в
[docs/deployment.md](docs/deployment.md). Держите `--max-old-space-size` (640 в
шаблоне) ниже `MemoryHigh`/`MemoryMax`, а `DCS_MEMORY_WARN_BYTES` — ниже
`MemoryHigh`: тогда предупреждение приходит до троттлинга cgroup. Регулярные
предупреждения в штатной нагрузке — повод поднять порог и лимиты вместе или
уменьшить рабочий набор, а не игнорировать сигнал.

## 14. Справка по файлам

| Файл | Назначение |
| --- | --- |
| [README.md](README.md) | Короткая страница архива: что это, как запустить, куда смотреть. |
| [RUNNING.md](RUNNING.md) | Этот файл. |
| [docs/lan.md](docs/lan.md) | LAN-режим: подготовка, firewall, IP/DHCP, риски HTTP, приватный пресет, почта. |
| [docs/deployment.md](docs/deployment.md) | Публичный HTTPS-деплой: прокси, nginx, переменные, data-dir, обновления. |
| [.env.example](.env.example) | Шаблон переменных окружения; скопируйте в `.env.local`. |
| [dcs.config.example.json](dcs.config.example.json) | Публичный шаблон конфига. |
| [dcs.config.private.example.json](dcs.config.private.example.json) | Приватный LAN-пресет. |
| [CHANGELOG.md](CHANGELOG.md) | История версий. |
| [LICENSE](LICENSE), [NOTICE](NOTICE) | Лицензия MIT и границы использования. |
| [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) | Уведомления сторонних компонентов. |
| [keys/README.md](keys/README.md), [keys/allowed_signers](keys/allowed_signers) | Подпись релиза и проверка `SHA256SUMS.sig`. |
| [licenses/README.md](licenses/README.md) | Комплект лицензий поставки. |
| [ops/dcs-backup.mjs](ops/dcs-backup.mjs) | Бэкап каталога данных с ротацией. |
| [ops/data-upgrade.mjs](ops/data-upgrade.mjs) | Офлайн-переход данных на текущую схему. |
| [ops/dcs-prod.service](ops/dcs-prod.service) | systemd unit для архива (`node start.js`). |

Архив собран из коммита `{{COMMIT}}`, версия {{VERSION}}, дата сборки
`{{BUILD_DATE}}`. При расхождении поведения с этой инструкцией сверяйтесь с
`CHANGELOG.md` и [docs/deployment.md](docs/deployment.md) вашей версии.
