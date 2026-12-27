# Digital Character Sheets {{VERSION}}

Короткая страница архива: что это, как запустить и куда смотреть дальше.
Версия {{VERSION}}, коммит `{{COMMIT}}`, сборка `{{BUILD_DATE}}`.

## Что это

Digital Character Sheets — self-hosted хаб для настольных RPG: листы
персонажей, стол мастера с приглашениями и общим экраном, история изменений и
экспорт. Данные лежат JSON-файлами в каталоге данных на вашей машине: без базы
данных, без облака и без обязательного интернета. Исходный код — MIT, см.
[LICENSE](LICENSE) и [NOTICE](NOTICE).

В архиве — собранное приложение (standalone-сервер Next.js), а не исходники:
установка зависимостей и сборка не нужны. Рядом лежат `launcher.mjs` и обёртки
`start.cmd`, `start.command`, `start.sh`: они выбирают свободный порт и каталог
данных, показывают LAN-адрес и первые креды, открывают браузер и дают меню
(остановить/перезапустить, бэкап, логи). Для L0 нужен только Node.js >= 22.12;
в комплекте L1 Node уже лежит внутри (`runtime/`).

## Как запустить

L0 (Node.js >= 22.12 установлен), из распакованного каталога архива:
запустите `node launcher.mjs` (или обёртку `start.cmd` / `start.command` /
`start.sh` — она использует установленный Node). Лаунчер сам подберёт порт,
каталог данных и LAN-адрес, покажет первые креды и откроет браузер. Без
лаунчера можно запустить вручную:

```bash
export DCS_DATA_DIR=/var/lib/dcs
export HOSTNAME=0.0.0.0
export PORT=3000
export DCS_LAN=1
export DCS_CONFIG_PATH=./dcs.config.private.example.json
node start.js
```

Откройте `http://<LAN-IP>:3000` с телефона в той же доверенной сети. Логин и
пароль первого администратора напечатает консоль и сохранит в
`<DCS_DATA_DIR>/.initial-admin.txt`; смените пароль после первого входа.
Проверка: `curl -fsS http://127.0.0.1:3000/api/health`.

L1: распакуйте свой комплект — `dcs-<version>-win-x64.zip` (Windows),
`dcs-<version>-mac-arm64.zip` (macOS Apple Silicon; `mac-x64` — вторая волна)
или `dcs-<version>-linux-x64.tar.gz` (Linux) — и запустите `start.cmd`
(Windows), `start.command` (macOS) или `start.sh` (Linux); обёртки предпочтут
встроенный `runtime/node`. На Windows 10/11 x64 вместо zip можно взять
установщик `dcs-<version>-win-x64-setup.exe` (0.57.0+): он ставит то же
приложение в `%LOCALAPPDATA%\DigitalCharsheets\app`, создаёт ярлыки в «Пуск»
(и на рабочем столе) и деинсталлятор в «Параметры → Приложения», а данные
оставляет в `%LOCALAPPDATA%\DigitalCharsheets\data` — они переживают
обновление и удаление. Подробности, флаги (`--headless`, `--portable`,
`--connect`) и меню — в [RUNNING.md](RUNNING.md).

Для публичного HTTPS-деплоя за обратным прокси не используйте LAN-режим:
задайте `HOSTNAME=127.0.0.1`, не включайте `DCS_LAN` и следуйте
[docs/deployment.md](docs/deployment.md).

> LAN-режим — только для доверенной сети. Пароли, recovery-фразы и cookie идут
> по HTTP открытым текстом; не открывайте порт в интернет и не используйте
> гостевой Wi-Fi. Подробности и ограничения — в [docs/lan.md](docs/lan.md).

## Куда смотреть

| Файл                                                               | Зачем                                                                                                                                               |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| [RUNNING.md](RUNNING.md)                                           | Полный операторский гайд: запуск, остановка, systemd, здоровье и логи, обновление и откат, бэкап и восстановление, LAN и firewall, troubleshooting. |
| [docs/lan.md](docs/lan.md)                                         | LAN-режим: подготовка, порт и firewall, смена IP, ограничения HTTP, приватный пресет, почта.                                                        |
| [docs/deployment.md](docs/deployment.md)                           | Публичный HTTPS-деплой: обратный прокси, nginx, переменные окружения, data-dir, upgrades.                                                           |
| [dcs.config.example.json](dcs.config.example.json)                 | Публичный шаблон конфига: политика включена, условия выключены.                                                                                     |
| [dcs.config.private.example.json](dcs.config.private.example.json) | Приватный LAN-пресет: политика и условия выключены, почта выключена.                                                                                |
| [CHANGELOG.md](CHANGELOG.md)                                       | Что изменилось в версии.                                                                                                                            |
| [LICENSE](LICENSE), [NOTICE](NOTICE)                               | Лицензия MIT и границы использования; сторонние компоненты — в `THIRD-PARTY-NOTICES.md` и [licenses/README.md](licenses/README.md).                 |
| [keys/README.md](keys/README.md)                                   | Ключ подписи релиза и проверка `SHA256SUMS.sig`.                                                                                                    |
| [licenses/README.md](licenses/README.md)                           | Комплект лицензий поставленных пакетов, шрифтов и вендоренных ассетов.                                                                              |

Переменные окружения описаны в `RUNNING.md` и `.env.example` (это шаблон:
`HOSTNAME` и `PORT` задайте в окружении процесса, остальные `DCS_*` можно
держать в `.env.local` рядом с `start.js`). Операторские скрипты —
`ops/dcs-backup.mjs`, `ops/data-upgrade.mjs` и systemd unit
`ops/dcs-prod.service`; как ими пользоваться — в [RUNNING.md](RUNNING.md).

## Безопасность и данные

- Каталог данных (`DCS_DATA_DIR`) храните вне архива и делайте бэкапы: в нём
  аккаунты, листы, `.session-secret`, `.totp-key` и `.initial-admin.txt`.
  Бэкап — персональные данные; храните его вне общего доступа.
- Не открывайте LAN-инстанс в интернет и не делайте port-forward. Публичный
  инстанс требует HTTPS и обратного прокси.
- Скрытие политики приватным пресетом не снимает обязанностей оператора по
  152-ФЗ/GDPR: за данные отвечает оператор.
