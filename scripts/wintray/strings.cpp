#include "strings.h"

namespace dcs {
namespace strings {
namespace {

struct Entry {
  Str id;
  const wchar_t* en;
  const wchar_t* ru;
};

// Одна таблица на оба языка: добавил строку — добавил обе локали, иначе
// self-check падает на неполной записи.
const Entry kEntries[] = {
    {Str::AppName, L"Digital Character Sheets", L"Digital Character Sheets"},

    {Str::MenuOpenApp, L"Open Digital Character Sheets",
     L"Открыть Digital Character Sheets"},
    {Str::MenuOpenConnect, L"Open connect page",
     L"Открыть страницу подключения"},
    {Str::MenuStart, L"Start server", L"Запустить сервер"},
    {Str::MenuStop, L"Stop server", L"Остановить сервер"},
    {Str::MenuRestart, L"Restart server", L"Перезапустить сервер"},
    {Str::MenuBackup, L"Create backup", L"Создать резервную копию"},
    {Str::MenuRestore, L"Restore from backup…", L"Восстановить из копии…"},
    {Str::MenuAllowLan, L"Allow access from local network",
     L"Разрешить доступ из локальной сети"},
    {Str::MenuSettings, L"Settings…", L"Параметры…"},
    {Str::MenuOpenDataFolder, L"Open data folder", L"Открыть папку данных"},
    {Str::MenuOpenLog, L"Open log", L"Открыть журнал"},
    {Str::MenuFirstRun, L"First-run credentials", L"Данные первого входа"},
    {Str::MenuExit, L"Exit", L"Выход"},
    {Str::MenuAutostart, L"Start when I sign in to Windows",
     L"Запускать при входе в Windows"},

    {Str::StatusStopped, L"Server stopped", L"Сервер остановлен"},
    {Str::StatusStarting, L"Starting server…", L"Запуск сервера…"},
    {Str::StatusRunning, L"Server running", L"Сервер работает"},
    {Str::StatusDegraded, L"Server degraded",
     L"Сервер работает с ограничениями"},
    {Str::StatusStopping, L"Stopping server…", L"Остановка сервера…"},
    {Str::StatusError, L"Error", L"Ошибка"},
    {Str::StatusAgentLaunching, L"Starting agent…", L"Запуск агента…"},
    {Str::StatusAgentNotRunning, L"Agent is not running",
     L"Агент не запущен"},
    {Str::LabelPort, L"port", L"порт"},
    {Str::LabelVersion, L"version", L"версия"},
    {Str::LabelExitCode, L"exit code", L"код выхода"},
    {Str::LabelOperation, L"Operation", L"Операция"},
    {Str::LabelSeconds, L"s", L"с"},
    {Str::LabelCode, L"code", L"код"},

    {Str::ReasonDataDir, L"data folder is unavailable",
     L"каталог данных недоступен"},
    {Str::ReasonDisk, L"low disk space", L"мало свободного места на диске"},
    {Str::ReasonDataDirAndDisk,
     L"data folder is unavailable and disk space is low",
     L"каталог данных недоступен и мало свободного места на диске"},
    {Str::ReasonHealthUnreachable, L"server health check is not responding",
     L"сервер не отвечает на проверку состояния"},

    {Str::ErrorBadJson, L"Agent received an invalid JSON line",
     L"Агент получил некорректную строку JSON"},
    {Str::ErrorBadRequest, L"Agent rejected an invalid request",
     L"Агент отклонил некорректный запрос"},
    {Str::ErrorProtocolUnsupported, L"Protocol version is not supported",
     L"Версия протокола не поддерживается"},
    {Str::ErrorUnknownCommand, L"Unknown command", L"Неизвестная команда"},
    {Str::ErrorInvalidPort, L"Invalid port", L"Недопустимый порт"},
    {Str::ErrorPortBusy, L"Port is in use by another process",
     L"Порт занят другим процессом"},
    {Str::ErrorPortUnavailable,
     L"No free port available in the automatic range",
     L"В автоматическом диапазоне нет свободного порта"},
    {Str::ErrorDataDirBusy,
     L"Data folder is in use by another running instance",
     L"Каталог данных занят другим запущенным экземпляром"},
    {Str::ErrorDataDirUnwritable, L"Data folder is not writable",
     L"Каталог данных недоступен для записи"},
    {Str::ErrorStartFailed, L"Failed to start the server",
     L"Не удалось запустить сервер"},
    {Str::ErrorDataUpgradeFailed, L"Failed to upgrade application data",
     L"Не удалось обновить данные приложения"},
    {Str::ErrorStateWriteFailed, L"Failed to save the launch state",
     L"Не удалось сохранить состояние запуска"},
    {Str::ErrorLogUnwritable, L"Failed to open the server log for writing",
     L"Не удалось открыть журнал сервера на запись"},
    {Str::ErrorHealthTimeout, L"Server health check timed out",
     L"Сервер не ответил на проверку состояния за отведённое время"},
    {Str::ErrorServerExited, L"Server exited unexpectedly",
     L"Сервер неожиданно завершился"},
    {Str::ErrorServerNotRunning, L"Server is not running",
     L"Сервер не запущен"},
    {Str::ErrorOpenFailed, L"Failed to open the browser",
     L"Не удалось открыть браузер"},
    {Str::ErrorNoCredentials, L"First-run credentials are not available",
     L"Данные первого входа не найдены"},
    {Str::ErrorBusy, L"Agent is busy with another operation",
     L"Агент занят другой операцией"},
    {Str::ErrorConfigError, L"Configuration or environment error",
     L"Ошибка конфигурации или окружения"},
    {Str::ErrorSettingsCorrupt, L"Settings file is corrupt",
     L"Файл настроек повреждён"},
    {Str::ErrorSettingsUnsupported,
     L"Settings file was created by a newer version",
     L"Файл настроек создан более новой версией"},
    {Str::ErrorInvalidPath, L"Invalid path", L"Недопустимый путь"},
    {Str::ErrorTargetNotEmpty, L"Target folder is not empty",
     L"Целевая папка не пуста"},
    {Str::ErrorNotEnoughSpace, L"Not enough free space",
     L"Недостаточно свободного места"},
    {Str::ErrorMoveFailed, L"Failed to move the data",
     L"Не удалось перенести данные"},
    {Str::ErrorUnsupportedEntry,
     L"The data folder contains a symlink or special file that cannot be moved",
     L"В каталоге данных есть симлинк или особый файл, который нельзя перенести"},
    {Str::ErrorCopyFailed, L"Failed to copy the files",
     L"Не удалось скопировать файлы"},
    {Str::ErrorVerifyFailed,
     L"The new copy does not match the source (manifest/SHA-256 mismatch)",
     L"Новая копия не совпала с источником (манифест/SHA-256)"},
    {Str::ErrorSwitchFailed,
     L"Failed to switch settings or start the server on the new path",
     L"Не удалось переключить настройки или запустить сервер на новом пути"},
    {Str::ErrorHealthFailed,
     L"Server failed to start on the new data folder",
     L"Сервер не запустился на новом каталоге данных"},
    {Str::ErrorDeleteFailed, L"Failed to delete the old folders",
     L"Не удалось удалить старые каталоги"},
    {Str::ErrorBackupFailed, L"Failed to create a backup",
     L"Не удалось создать резервную копию"},
    {Str::ErrorRestoreFailed, L"Failed to restore from the backup",
     L"Не удалось восстановить из копии"},
    {Str::ErrorStopTimeout, L"Server did not stop within the timeout",
     L"Сервер не остановился за отведённое время"},
    {Str::ErrorRollbackFailed, L"Failed to restore the previous state",
     L"Не удалось вернуть прежнее состояние"},
    {Str::ErrorPortNotReleased,
     L"Port was not released after the server stopped",
     L"Порт не освободился после остановки сервера"},
    {Str::ErrorNotImplemented, L"Command is not implemented yet",
     L"Команда пока не реализована"},
    {Str::ErrorInternalError, L"Agent internal error",
     L"Внутренняя ошибка агента"},

    {Str::ErrorAgentMissing, L"Desktop agent was not found",
     L"Скрытый агент не найден"},
    {Str::ErrorAgentLaunchFailed, L"Failed to start the desktop agent",
     L"Не удалось запустить скрытого агента"},
    {Str::ErrorAgentExited, L"Desktop agent exited unexpectedly",
     L"Скрытый агент неожиданно завершился"},
    {Str::ErrorAgentTimeout, L"Desktop agent is not responding",
     L"Скрытый агент не отвечает"},
    {Str::ErrorAgentProtocol, L"Agent sent an invalid message",
     L"Агент прислал некорректное сообщение"},
    {Str::ErrorAgentPipe, L"Failed to send a command to the agent",
     L"Не удалось отправить команду агенту"},
    {Str::ErrorUnknown, L"Unknown agent error",
     L"Неизвестная ошибка агента"},
    {Str::ErrorInvalidLanguage,
     L"Unsupported interface language.",
     L"Недопустимый язык интерфейса."},
    {Str::ErrorUninstallHelperMissing,
     L"Data removal helper not found (desktop-uninstall.mjs or runtime\\node.exe).",
     L"Не найден помощник удаления данных (desktop-uninstall.mjs или runtime\\node.exe)."},
    {Str::ErrorUninstallHelperFailed,
     L"The data removal helper failed.",
     L"Помощник удаления данных завершился с ошибкой."},

    {Str::NotifyErrorTitle, L"Server error", L"Ошибка сервера"},
    {Str::NotifyDegradedTitle, L"Server degraded",
     L"Сервер работает с ограничениями"},
    {Str::NotifyAgentTitle, L"Desktop agent", L"Скрытый агент"},
    {Str::AgentMissingNode,
     L"runtime\\node.exe was not found next to dcs-tray.exe",
     L"Не найден runtime\\node.exe рядом с dcs-tray.exe"},
    {Str::AgentMissingLauncher,
     L"launcher.mjs was not found next to dcs-tray.exe",
     L"Не найден launcher.mjs рядом с dcs-tray.exe"},
    {Str::AgentMissingHint,
     L"The tray must run from the kit folder that contains dcs-tray.exe, "
     L"launcher.mjs and runtime\\node.exe.",
     L"Трей должен запускаться из папки комплекта, где лежат dcs-tray.exe, "
     L"launcher.mjs и runtime\\node.exe."},
    {Str::AgentExitedHint, L"Click Start to retry.",
     L"Нажмите «Запустить», чтобы повторить."},
    {Str::DetailsInTrayLog, L"See tray.log for details.",
     L"Подробности — в tray.log."},
    {Str::LanSuccessAllow,
     L"Access from the local network is allowed.\n\n"
     L"The firewall rule \"Digital Character Sheets (LAN)\" was added for "
     L"runtime\\node.exe (private profile).",
     L"Доступ из локальной сети разрешён.\n\n"
     L"Правило брандмауэра «Digital Character Sheets (LAN)» добавлено для "
     L"runtime\\node.exe (профиль «частная сеть»)."},
    {Str::LanSuccessRemove,
     L"The firewall rule \"Digital Character Sheets (LAN)\" was removed.",
     L"Правило брандмауэра «Digital Character Sheets (LAN)» удалено."},
    {Str::LanCancelled,
     L"Cancelled: elevation (UAC) was not confirmed. "
     L"The firewall rule was not changed.",
     L"Отменено: повышение прав (UAC) не подтверждено. "
     L"Правило брандмауэра не изменено."},
    {Str::LanFailed,
     L"Failed to change the firewall rule. Check administrator rights and "
     L"the Windows Firewall service.",
     L"Не удалось изменить правило брандмауэра. Проверьте права "
     L"администратора и службу брандмауэра Windows."},
    {Str::LanNodeMissing,
     L"runtime\\node.exe was not found next to dcs-tray.exe; "
     L"the firewall rule was not changed.",
     L"Не найден runtime\\node.exe рядом с dcs-tray.exe — правило "
     L"брандмауэра не изменено."},
    {Str::OpenDataFolderFailed, L"Failed to open the data folder.",
     L"Не удалось открыть папку данных."},
    {Str::OpenLogFailed, L"Failed to open the server log.",
     L"Не удалось открыть журнал сервера."},

    {Str::FirstRunTitle,
     L"Digital Character Sheets — first-run credentials",
     L"Digital Character Sheets — данные первого входа"},
    {Str::FirstRunIntro,
     L"Sign in to the application with these credentials. The password is "
     L"shown here only; save it in a safe place. The tray does not store it.",
     L"Войдите в приложение с этими данными. Пароль показывается только здесь; "
     L"сохраните его в надёжном месте. Трей его не сохраняет."},
    {Str::FirstRunLoginLabel, L"Login:", L"Логин:"},
    {Str::FirstRunPasswordLabel, L"Password:", L"Пароль:"},
    {Str::FirstRunCopy, L"Copy password", L"Копировать пароль"},
    {Str::FirstRunCopyDone, L"Password copied to the clipboard.",
     L"Пароль скопирован в буфер обмена."},
    {Str::FirstRunCopyFailed,
     L"Could not copy the password to the clipboard.",
     L"Не удалось скопировать пароль в буфер обмена."},
    {Str::FirstRunOpen, L"Open in browser", L"Открыть в браузере"},
    {Str::FirstRunOpening, L"Opening the browser…", L"Открываю браузер…"},
    {Str::FirstRunServerStopped,
     L"The server is not running. Start it from the tray menu first.",
     L"Сервер не запущен. Сначала запустите его из меню трея."},
    {Str::FirstRunAutostartOn, L"Autostart enabled.", L"Автозапуск включён."},
    {Str::FirstRunAutostartOff, L"Autostart disabled.",
     L"Автозапуск выключен."},
    {Str::FirstRunAutostartFailed, L"Failed to change autostart.",
     L"Не удалось изменить автозапуск."},
    {Str::FirstRunClose, L"Close", L"Закрыть"},
    {Str::FirstRunDialogFailed, L"Failed to open the first-run dialog.",
     L"Не удалось открыть окно данных первого входа."},
    {Str::MenuOpenBackup, L"Open backups folder", L"Открыть папку бэкапов"},

    {Str::SettingsTitle, L"Digital Character Sheets — settings",
     L"Digital Character Sheets — параметры"},
    {Str::SettingsPortGroup, L"Server port", L"Порт сервера"},
    {Str::SettingsPortAuto, L"Automatic (3000–3010)",
     L"Автоматически (3000–3010)"},
    {Str::SettingsPortFixed, L"Fixed port:", L"Фиксированный порт:"},
    {Str::SettingsCurrentPort, L"Current port:", L"Текущий порт:"},
    {Str::SettingsDataLabel, L"Data folder:", L"Папка данных:"},
    {Str::SettingsBackupLabel, L"Backups folder:", L"Папка резервных копий:"},
    {Str::SettingsMoveData, L"Change data folder…", L"Изменить папку данных…"},
    {Str::SettingsApply, L"Apply", L"Применить"},
    {Str::SettingsStatusReady,
     L"Autostart is saved immediately; port changes are applied with Apply.",
     L"Автозапуск сохраняется сразу; порт применяется кнопкой «Применить»."},
    {Str::SettingsPortInvalid,
     L"Enter a port from 1 to 65535, or choose automatic mode.",
     L"Укажите порт 1–65535 или выберите автоматический режим."},
    {Str::SettingsPortUnchanged, L"Port settings unchanged.",
     L"Настройки порта не изменились."},
    {Str::SettingsPortApplied, L"Port settings applied.",
     L"Настройки порта применены."},
    {Str::SettingsApplyingPort, L"Applying port…", L"Применяю порт…"},
    {Str::SettingsLanguageLabel, L"Interface language:", L"Язык интерфейса:"},
    {Str::SettingsLanguageAuto,
     L"System (Windows language)",
     L"Системный (по языку Windows)"},
    {Str::SettingsLanguageEnglish, L"English", L"English"},
    {Str::SettingsLanguageRussian, L"Russian", L"Русский"},
    {Str::SettingsLanguageApplying,
     L"Applying the interface language…",
     L"Применяю язык интерфейса…"},
    {Str::SettingsLanguageChanged,
     L"Interface language changed.",
     L"Язык интерфейса изменён."},
    {Str::SettingsLanguageFailed,
     L"Could not change the interface language.",
     L"Не удалось изменить язык интерфейса."},
    {Str::SettingsLoading, L"Loading settings…", L"Загрузка настроек…"},
    {Str::SettingsBusy, L"Operation in progress…", L"Выполняется операция…"},
    {Str::SettingsDataDirMissing, L"Data folder is not defined.",
     L"Папка данных не определена."},

    {Str::MoveDataPickerTitle, L"Select a new data folder",
     L"Выберите новую папку данных"},
    {Str::MoveDataConfirmTitle, L"Move data folder", L"Перенос папки данных"},
    {Str::MoveDataConfirmPrefix,
     L"The server will be stopped. Data and backups will be moved to:\n",
     L"Сервер будет остановлен. Данные и резервные копии будут перенесены в:\n"},
    {Str::MoveDataConfirmSuffix,
     L"\n\nA safety backup is created first; old folders are deleted only "
     L"after successful verification. Choose an empty folder or create a new "
     L"one. Continue?",
     L"\n\nСначала создаётся резервная копия; старые каталоги удаляются "
     L"только после успешной проверки. Выберите пустую папку или создайте "
     L"новую. Продолжить?"},
    {Str::MoveDataInvalidFolder,
     L"Choose a local fixed disk folder (not a network, removable, OneDrive "
     L"or Desktop folder).",
     L"Выберите папку на локальном фиксированном диске (не сетевую, не "
     L"съёмный, не OneDrive и не Рабочий стол)."},
    {Str::MoveDataSameFolder,
     L"The selected folder is already the current data folder.",
     L"Выбранная папка уже является текущей папкой данных."},
    {Str::MoveDataProgressTitle, L"Moving data folder",
     L"Перенос папки данных"},
    {Str::MoveDataDonePrefix, L"Data moved to:\n", L"Данные перенесены в:\n"},
    {Str::MoveDataDoneShort, L"Data moved.", L"Данные перенесены."},
    {Str::MoveDataDoneBackup, L"\nBackups folder: ",
     L"\nПапка резервных копий: "},
    {Str::MoveDataPreBackup, L"\nPre-move backup: ",
     L"\nРезервная копия перед переносом: "},
    {Str::MoveDataCleanupPrefix,
     L"\n\nThe server is running from the new folder, but some old folders "
     L"could not be deleted:\n",
     L"\n\nСервер работает на новом пути, но некоторые старые каталоги не "
     L"удалось удалить:\n"},
    {Str::MoveDataCleanupHint,
     L"\nDelete them manually or restart the app to retry cleanup.",
     L"\nУдалите их вручную или перезапустите приложение для повторной "
     L"очистки."},
    {Str::MoveDataFailed,
     L"Failed to move data. Data and server remain on the previous folder.",
     L"Не удалось перенести данные. Данные и сервер остались на прежнем "
     L"пути."},

    {Str::BackupConfirmTitle, L"Create backup", L"Создать резервную копию"},
    {Str::BackupConfirm,
     L"Create a backup of the data folder? If the server is running, it will "
     L"be stopped briefly and then restarted.",
     L"Создать резервную копию папки данных? Если сервер запущен, он будет "
     L"ненадолго остановлен и затем возвращён."},
    {Str::BackupProgressTitle, L"Creating backup",
     L"Создание резервной копии"},
    {Str::BackupStarting, L"Preparing backup…",
     L"Подготовка резервной копии…"},
    {Str::BackupDonePrefix, L"Backup created:\n", L"Резервная копия создана:\n"},
    {Str::BackupRestarted, L"\n\nThe server has been restarted.",
     L"\n\nСервер возвращён в работу."},
    {Str::BackupStopped,
     L"\n\nThe server was not running and remains stopped.",
     L"\n\nСервер не был запущен и остался остановлен."},
    {Str::BackupFailedPrefix, L"Failed to create a backup:\n",
     L"Не удалось создать резервную копию:\n"},
    {Str::BackupDirMissing, L"Backups folder is not defined.",
     L"Папка резервных копий не определена."},

    {Str::RestoreConfirmTitle, L"Restore from backup",
     L"Восстановление из копии"},
    {Str::RestorePickerTitle, L"Select a backup archive",
     L"Выберите архив резервной копии"},
    {Str::RestoreFilter, L"Backup archives (*.tar.gz)",
     L"Архивы резервных копий (*.tar.gz)"},
    {Str::RestoreConfirmPrefix, L"Restore data from:\n",
     L"Восстановить данные из:\n"},
    {Str::RestoreConfirmSuffix,
     L"\n\nThe current data will be replaced. The previous data folder is "
     L"kept as .before-restore-*; the server will be stopped and restarted "
     L"after restore. Continue?",
     L"\n\nТекущие данные будут заменены. Старый каталог сохранится как "
     L".before-restore-*; сервер будет остановлен и возвращён после "
     L"восстановления. Продолжить?"},
    {Str::RestoreProgressTitle, L"Restoring from backup",
     L"Восстановление из копии"},
    {Str::RestoreStarting, L"Preparing restore…",
     L"Подготовка восстановления…"},
    {Str::RestoreDonePrefix, L"Data restored from:\n",
     L"Данные восстановлены из:\n"},
    {Str::RestoreBeforePrefix, L"\n\nPrevious data kept in:\n",
     L"\n\nСтарые данные сохранены в:\n"},
    {Str::RestoreFailedPrefix, L"Failed to restore:\n",
     L"Не удалось восстановить:\n"},

    {Str::ProgressWorking, L"Operation in progress…",
     L"Операция выполняется…"},
    {Str::PhasePreflight, L"Preparing…", L"Подготовка…"},
    {Str::PhaseStopping, L"Stopping the server…",
     L"Останавливаю сервер…"},
    {Str::PhaseStopped, L"Server stopped.", L"Сервер остановлен."},
    {Str::PhaseArchiving, L"Creating the archive…", L"Создаю архив…"},
    {Str::PhaseBackingUp, L"Creating a safety backup…",
     L"Создаю резервную копию…"},
    {Str::PhaseRestoring, L"Restoring data…", L"Восстанавливаю данные…"},
    {Str::PhaseCopying, L"Copying data…", L"Копирую данные…"},
    {Str::PhaseVerifying, L"Verifying the copy…", L"Проверяю копию…"},
    {Str::PhaseSwitching, L"Switching paths…", L"Переключаю пути…"},
    {Str::PhaseStarting, L"Starting the server…", L"Запускаю сервер…"},
    {Str::PhaseHealth, L"Checking server health…", L"Проверяю сервер…"},
    {Str::PhaseDeleting, L"Removing old folders…",
     L"Удаляю старые каталоги…"},
    {Str::PhaseDone, L"Done.", L"Готово."},
    {Str::PhaseFailed, L"Failed.", L"Ошибка."},
    {Str::PhaseRollback, L"Rolling back…", L"Откат…"},

    {Str::RecoveryTitle, L"Data transfer recovery",
     L"Восстановление после переноса данных"},
    {Str::RecoveryDone,
     L"An interrupted data move has been completed.",
     L"Прерванный перенос данных завершён."},
    {Str::RecoveryDonePrefix,
     L"An interrupted data move has been completed. Active data folder:\n",
     L"Прерванный перенос данных завершён. Активная папка данных:\n"},
    {Str::RecoveryRollback,
     L"An interrupted data move has been rolled back. Previous folders are "
     L"active again.",
     L"Прерванный перенос данных отменён. Снова активны прежние пути."},
    {Str::RecoveryCleanupPrefix, L"Old folders remain:\n",
     L"Остались старые каталоги:\n"},
    {Str::RecoveryCleanupHint,
     L"Delete them manually or restart the app to retry cleanup.",
     L"Удалите их вручную или перезапустите приложение для повторной "
     L"очистки."},
    {Str::RecoveryFailedPrefix,
     L"Failed to recover an interrupted data move:\n",
     L"Не удалось восстановить состояние после прерванного переноса "
     L"данных:\n"},
    {Str::OpenBackupFailed, L"Failed to open the backups folder.",
     L"Не удалось открыть папку резервных копий."},
    {Str::PickerError, L"Could not open the selection dialog.",
     L"Не удалось открыть окно выбора."},

    // Удаление данных (--uninstall-data, этап 10).
    {Str::UninstallTitle,
     L"Digital Character Sheets — remove data",
     L"Digital Character Sheets — удаление данных"},
    {Str::UninstallDataQuestionPrefix,
     L"Delete the application data?\n\nThese folders will be removed:\n",
     L"Удалить данные приложения?\n\nБудут удалены:\n"},
    {Str::UninstallDataQuestionSuffix,
     L"\n\nThis cannot be undone.\n\nDelete the data?",
     L"\n\nЭто действие необратимо.\n\nУдалить данные?"},
    {Str::UninstallBackupsQuestionPrefix,
     L"Delete backup folders?\n\nThese folders will be removed:\n",
     L"Удалить резервные копии?\n\nБудут удалены:\n"},
    {Str::UninstallBackupsQuestionSuffix,
     L"\n\nThis cannot be undone.\n\nDelete the backups?",
     L"\n\nЭто действие необратимо.\n\nУдалить резервные копии?"},
    {Str::UninstallFinalBackupQuestion,
     L"Create a final backup of the data before deletion?\n\n"
     L"The archive will be saved to the selected folder (default: "
     L"Documents\\\\Digital Character Sheets Backups).",
     L"Создать финальную резервную копию данных перед удалением?\n\n"
     L"Архив будет сохранён в выбранную папку (по умолчанию: "
     L"Документы\\\\Digital Character Sheets Backups)."},
    {Str::UninstallFinalBackupTitle, L"Final backup", L"Финальная резервная копия"},
    {Str::UninstallPickBackupTitle,
     L"Choose the final backup folder",
     L"Выберите папку для финальной резервной копии"},
    {Str::UninstallNoBackupTitle,
     L"Delete without a backup",
     L"Удаление без резервной копии"},
    {Str::UninstallNoBackupQuestion,
     L"Delete the data without a final backup?\n\n"
     L"Deleted data cannot be restored.",
     L"Удалить данные без финальной резервной копии?\n\n"
     L"Восстановить данные после удаления будет невозможно."},
    {Str::UninstallDoneTitle,
     L"Data removal complete",
     L"Удаление данных завершено"},
    {Str::UninstallDonePrefix, L"Done.\n\n", L"Готово.\n\n"},
    {Str::UninstallFinalBackupLabel,
     L"Final backup:\n",
     L"Финальная резервная копия:\n"},
    {Str::UninstallFinalBackupsLabel,
     L"Final backups:\n",
     L"Финальные резервные копии:\n"},
    {Str::UninstallDeletedDataLabel, L"Deleted data:\n", L"Удалены данные:\n"},
    {Str::UninstallDeletedBackupsLabel,
     L"Deleted backups:\n",
     L"Удалены резервные копии:\n"},
    {Str::UninstallKeptDataLabel, L"Kept data:\n", L"Сохранены данные:\n"},
    {Str::UninstallKeptBackupsLabel,
     L"Kept backups:\n",
     L"Сохранены резервные копии:\n"},
    {Str::UninstallWarningsLabel, L"Warnings:\n", L"Предупреждения:\n"},
    {Str::UninstallErrorTitle, L"Data removal error", L"Ошибка удаления данных"},
    {Str::UninstallErrorPrefix,
     L"Data removal failed.\n\n",
     L"Не удалось выполнить удаление.\n\n"},
    {Str::UninstallErrorNoChanges,
     L"Data and backups were not changed.",
     L"Данные и резервные копии не изменены."},
    {Str::UninstallDeletePartial,
     L"Removal was only partially completed.",
     L"Удаление выполнено частично."},
    {Str::UninstallRemainingLabel, L"Remaining:\n", L"Осталось:\n"},
    {Str::UninstallErrorsLabel, L"Errors:\n", L"Ошибки:\n"},
    {Str::UninstallDeletedLabel, L"Deleted:\n", L"Удалено:\n"},
    {Str::UninstallBytesB, L" B", L" Б"},
    {Str::UninstallBytesKb, L" KB", L" КБ"},
    {Str::UninstallBytesMb, L" MB", L" МБ"},
    {Str::UninstallBytesGb, L" GB", L" ГБ"},
    {Str::UninstallNodeMissing,
     L"runtime\\\\node.exe was not found in the application folder.",
     L"Не найден runtime\\\\node.exe в папке приложения."},
    {Str::UninstallHelperMissing,
     L"desktop-uninstall.mjs was not found in the application folder.",
     L"Не найден desktop-uninstall.mjs в папке приложения."},
    {Str::UninstallHelperStartFailed,
     L"Failed to start the data removal helper.",
     L"Не удалось запустить помощник удаления данных."},
    {Str::UninstallHelperTimeout,
     L"The data removal helper did not finish in time.",
     L"Помощник удаления данных не завершился вовремя."},
    {Str::UninstallHelperBadOutput,
     L"The data removal helper returned an invalid response.",
     L"Помощник удаления данных вернул некорректный ответ."},
    {Str::UninstallBackupDirInvalid,
     L"The final backup folder must be an absolute path.",
     L"Папка финальной резервной копии должна быть абсолютным путём."},

    {Str::CliErrorPrefix, L"Error: ", L"Ошибка: "},
    {Str::CliUnknownArgument, L"Unknown argument", L"Неизвестный аргумент"},
    {Str::CliTryHelp, L"Run dcs-tray.exe --help for the list of modes.",
     L"Запустите dcs-tray.exe --help для списка режимов."},
    {Str::CliShutdownTimeout, L"The tray did not exit within the timeout.",
     L"Трей не завершился за отведённое время."},
    {Str::CliShutdownOldProcesses,
     L"Processes from the application folder were found (old console "
     L"version); they cannot be stopped gracefully.",
     L"Найдены процессы из папки приложения (старая консольная версия); "
     L"штатно остановить их нельзя."},
    {Str::CliShutdownOldHint, L"Stop them manually and try again.",
     L"Остановите их вручную и повторите."},
    {Str::CliShutdownExitCode, L"The tray exited with code",
     L"Трей завершился с кодом"},
    {Str::CliUacCancelled, L"Elevation (UAC) was cancelled.",
     L"Повышение прав (UAC) отменено."},
    {Str::CliElevationFailed, L"Failed to start the elevated process.",
     L"Не удалось запустить процесс с повышением прав."},
    {Str::CliShutdownAccessDenied, L"Failed to open the tray process.",
     L"Не удалось открыть процесс трея."},
    {Str::CliAppDirMissing, L"Missing value for --app-dir.",
     L"Не указано значение --app-dir."},
    {Str::CliAppDirInvalid, L"--app-dir must be an absolute path.",
     L"--app-dir должен быть абсолютным путём."},
    {Str::CliTrayLogMissing, L"Missing value for --tray-log.",
     L"Не указан путь для --tray-log."},
    {Str::CliConflictingArguments, L"Conflicting arguments.",
     L"Несовместимые аргументы."},
    {Str::CliLangMissing, L"Missing value for --lang.",
     L"Не указано значение для --lang."},
    {Str::CliLangInvalid,
     L"--lang expects auto, en or ru.",
     L"--lang принимает только auto, en или ru."},
    {Str::CliLangGuiConflict,
     L"--lang is only available for CLI modes, not for the GUI tray or --background.",
     L"--lang доступен только для CLI-режимов, а не для GUI-трея и --background."},
    {Str::CliVersionSuffix, L"tray", L"трей"},

    {Str::CliHelp,
     L"Digital Character Sheets tray helper (protocol 1)\n"
     L"\n"
     L"Usage:\n"
     L"  dcs-tray.exe [--background]\n"
     L"      Start the tray and the hidden desktop agent, start the server and\n"
     L"      open the browser after it is running. --background: no browser\n"
     L"      (used by autostart). On the first run the credentials dialog is\n"
     L"      shown; the tray can manage the Startup shortcut.\n"
     L"\n"
     L"  dcs-tray.exe --shutdown [--report-running] [--app-dir PATH]\n"
     L"      Ask the running tray to stop the server and exit gracefully, then\n"
     L"      wait for its exit. Exit codes: 0 - not running or stopped;\n"
     L"      4 - the tray was running and stopped gracefully (only with\n"
     L"      --report-running, used by the installer); 2 - old console\n"
     L"      processes from the app folder were found and cannot be stopped\n"
     L"      gracefully; 1 - timeout or error.\n"
     L"\n"
     L"  dcs-tray.exe --allow-lan [--app-dir PATH]\n"
     L"  dcs-tray.exe --remove-lan [--app-dir PATH]\n"
     L"      Add or remove the firewall rule \"Digital Character Sheets (LAN)\"\n"
     L"      for <app-dir>\\runtime\\node.exe (private profile). Requests\n"
     L"      elevation (UAC) when needed; --remove-lan does nothing (exit 0)\n"
     L"      when the rule is already absent. Exit codes: 0 - done;\n"
     L"      2 - UAC cancelled; 3 - runtime\\node.exe not found; 1 - error.\n"
     L"\n"
     L"  dcs-tray.exe --uninstall-data [--app-dir PATH]\n"
     L"      Interactive data removal for the uninstaller: inspects the data\n"
     L"      and backup folders with desktop-uninstall.mjs, asks whether to\n"
     L"      delete the data (default: keep) and whether to create a final\n"
     L"      backup, asks separately about backups, then runs the helper.\n"
     L"      Does not stop the tray or delete the app/shortcuts. Exit codes:\n"
     L"      0 - proceed with uninstall (also when nothing was selected);\n"
     L"      2 - cancelled by the user; 1 - error (nothing deleted on helper\n"
     L"      validation/backup errors).\n"
     L"\n"
     L"  dcs-tray.exe --lang auto|en|ru (any CLI mode above)\n"
     L"      Override the message/dialog language for this CLI invocation\n"
     L"      (auto = Windows UI language). Without --lang the tray reads\n"
     L"      desktop.json.language (missing/invalid = auto). Not allowed for\n"
     L"      the GUI tray or --background (exit 64). The GUI tray reads\n"
     L"      desktop.json at start; --allow-lan/--remove-lan pass the\n"
     L"      resolved en|ru to the elevated helper.\n"
     L"\n"
     L"  dcs-tray.exe --help [--lang auto|en|ru]\n"
     L"  dcs-tray.exe --version [--lang auto|en|ru]\n"
     L"\n"
     L"--app-dir PATH overrides the application folder for --shutdown, the\n"
     L"LAN modes and --uninstall-data (default: the folder of dcs-tray.exe).\n"
     L"The tray itself runs\n"
     L"from the kit folder with launcher.mjs and runtime\\node.exe next to it.\n"
     L"The tray window class is DigitalCharsheets.Tray.Window; the single\n"
     L"instance mutex is Local\\DigitalCharsheets.Tray.\n"
     L"\n"
     L"Logs: %LOCALAPPDATA%\\DigitalCharsheets\\tray.log (tray) and\n"
     L"desktop-agent.log (agent stderr). Secrets are never written there.\n"
     L"Exit code 64 means invalid arguments.\n",
     L"Нативный помощник трея Digital Character Sheets (протокол 1)\n"
     L"\n"
     L"Режимы:\n"
     L"  dcs-tray.exe [--background]\n"
     L"      Запустить трей и скрытого агента, поднять сервер и открыть\n"
     L"      браузер после состояния running. --background — без браузера\n"
     L"      (автозапуск). При первом запуске показывается диалог данных\n"
     L"      первого входа; трей управляет ярлыком автозапуска.\n"
     L"\n"
     L"  dcs-tray.exe --shutdown [--report-running] [--app-dir PATH]\n"
     L"      Попросить работающий трей штатно остановить сервер и выйти,\n"
     L"      дождаться выхода. Коды возврата: 0 — не запущено или\n"
     L"      остановлено; 4 — трей был запущен и штатно остановлен (только\n"
     L"      с --report-running, для установщика); 2 — найдены процессы из\n"
     L"      папки приложения (старая консольная версия), штатно\n"
     L"      остановить нельзя; 1 — таймаут или ошибка.\n"
     L"\n"
     L"  dcs-tray.exe --allow-lan [--app-dir PATH]\n"
     L"  dcs-tray.exe --remove-lan [--app-dir PATH]\n"
     L"      Добавить или удалить правило брандмауэра «Digital Character\n"
     L"      Sheets (LAN)» для <app-dir>\\runtime\\node.exe (профиль\n"
     L"      «частная сеть»). При необходимости запрашивает повышение прав\n"
     L"      (UAC); --remove-lan при отсутствии правила ничего не делает\n"
     L"      (код 0) и UAC не показывает. Коды возврата: 0 — готово;\n"
     L"      2 — UAC отменён; 3 — не найден runtime\\node.exe; 1 — ошибка.\n"
     L"\n"
     L"  dcs-tray.exe --uninstall-data [--app-dir PATH]\n"
     L"      Интерактивное удаление данных для деинсталлятора: опрашивает\n"
     L"      папки данных и бэкапов через desktop-uninstall.mjs, спрашивает,\n"
     L"      удалять ли данные (по умолчанию — сохранить) и нужен ли\n"
     L"      финальный бэкап, отдельно спрашивает про бэкапы, затем вызывает\n"
     L"      помощника. Трей не останавливает и app/ярлыки не удаляет.\n"
     L"      Коды возврата: 0 — продолжать удаление (в т.ч. если ничего не\n"
     L"      выбрано); 2 — отменено пользователем; 1 — ошибка (при ошибках\n"
     L"      проверки/бэкапа ничего не удалено).\n"
     L"\n"
     L"  dcs-tray.exe --lang auto|en|ru (для любого CLI-режима выше)\n"
     L"      Переопределить язык сообщений/диалогов для этого вызова\n"
     L"      (auto — язык Windows). Без --lang трей читает\n"
     L"      desktop.json.language (нет/битый — auto). Недоступно для\n"
     L"      GUI-трея и --background (код 64). GUI-трей читает\n"
     L"      desktop.json при старте; --allow-lan/--remove-lan передают\n"
     L"      повышенному helper'у разрешённый en|ru.\n"
     L"\n"
     L"  dcs-tray.exe --help [--lang auto|en|ru]\n"
     L"  dcs-tray.exe --version [--lang auto|en|ru]\n"
     L"\n"
     L"--app-dir PATH задаёт папку приложения для --shutdown, LAN-режимов и\n"
     L"--uninstall-data (по умолчанию — папка dcs-tray.exe). Сам трей\n"
     L"запускается из папки\n"
     L"комплекта, где рядом лежат launcher.mjs и runtime\\node.exe.\n"
     L"Класс окна трея — DigitalCharsheets.Tray.Window; mutex одного\n"
     L"экземпляра — Local\\DigitalCharsheets.Tray.\n"
     L"\n"
     L"Журналы: %LOCALAPPDATA%\\DigitalCharsheets\\tray.log (трей) и\n"
     L"desktop-agent.log (stderr агента). Секреты туда не пишутся.\n"
     L"Код возврата 64 — неверные аргументы.\n"},
};

struct ErrorEntry {
  const char* code;
  Str text;
};

const ErrorEntry kErrorCodes[] = {
    {"bad_json", Str::ErrorBadJson},
    {"bad_request", Str::ErrorBadRequest},
    {"protocol_unsupported", Str::ErrorProtocolUnsupported},
    {"unknown_command", Str::ErrorUnknownCommand},
    {"invalid_port", Str::ErrorInvalidPort},
    {"port_busy", Str::ErrorPortBusy},
    {"port_unavailable", Str::ErrorPortUnavailable},
    {"data_dir_busy", Str::ErrorDataDirBusy},
    {"data_dir_unwritable", Str::ErrorDataDirUnwritable},
    {"start_failed", Str::ErrorStartFailed},
    {"data_upgrade_failed", Str::ErrorDataUpgradeFailed},
    {"state_write_failed", Str::ErrorStateWriteFailed},
    {"log_unwritable", Str::ErrorLogUnwritable},
    {"health_timeout", Str::ErrorHealthTimeout},
    {"server_exited", Str::ErrorServerExited},
    {"server_not_running", Str::ErrorServerNotRunning},
    {"open_failed", Str::ErrorOpenFailed},
    {"no_credentials", Str::ErrorNoCredentials},
    {"busy", Str::ErrorBusy},
    {"config_error", Str::ErrorConfigError},
    {"settings_corrupt", Str::ErrorSettingsCorrupt},
    {"settings_unsupported", Str::ErrorSettingsUnsupported},
    {"invalid_path", Str::ErrorInvalidPath},
    {"target_not_empty", Str::ErrorTargetNotEmpty},
    {"not_enough_space", Str::ErrorNotEnoughSpace},
    {"move_failed", Str::ErrorMoveFailed},
    {"unsupported_entry", Str::ErrorUnsupportedEntry},
    {"copy_failed", Str::ErrorCopyFailed},
    {"verify_failed", Str::ErrorVerifyFailed},
    {"switch_failed", Str::ErrorSwitchFailed},
    {"health_failed", Str::ErrorHealthFailed},
    {"delete_failed", Str::ErrorDeleteFailed},
    {"backup_failed", Str::ErrorBackupFailed},
    {"restore_failed", Str::ErrorRestoreFailed},
    {"stop_timeout", Str::ErrorStopTimeout},
    {"rollback_failed", Str::ErrorRollbackFailed},
    {"port_not_released", Str::ErrorPortNotReleased},
    {"not_implemented", Str::ErrorNotImplemented},
    {"internal_error", Str::ErrorInternalError},
    {"invalid_language", Str::ErrorInvalidLanguage},
    {"uninstall_helper_missing", Str::ErrorUninstallHelperMissing},
    {"uninstall_helper_failed", Str::ErrorUninstallHelperFailed},

    // Локальные коды трея: агент их не присылает, но UI показывает их так же.
    {"agent_missing", Str::ErrorAgentMissing},
    {"agent_launch_failed", Str::ErrorAgentLaunchFailed},
    {"agent_exited", Str::ErrorAgentExited},
    {"agent_timeout", Str::ErrorAgentTimeout},
    {"agent_protocol", Str::ErrorAgentProtocol},
    {"agent_pipe", Str::ErrorAgentPipe},
};

struct ReasonEntry {
  const char* reason;
  Str text;
};

const ReasonEntry kReasons[] = {
    {"data_dir", Str::ReasonDataDir},
    {"disk", Str::ReasonDisk},
    {"data_dir_and_disk", Str::ReasonDataDirAndDisk},
    {"health_unreachable", Str::ReasonHealthUnreachable},
};

}  // namespace

const wchar_t* Get(Str id, Lang lang) {
  for (const Entry& entry : kEntries) {
    if (entry.id == id) return lang == Lang::Ru ? entry.ru : entry.en;
  }
  return L"";
}

Lang DetectLang(unsigned langId) {
  // PRIMARYLANGID(LANG_RUSSIAN) == 0x19; остальные языки, включая
  // украинский/белорусский, получают английский fallback по контракту.
  return (langId & 0x3FFu) == 0x19u ? Lang::Ru : Lang::En;
}

const wchar_t* ErrorCodeText(const std::string& code, Lang lang) {
  for (const ErrorEntry& entry : kErrorCodes) {
    if (code == entry.code) return Get(entry.text, lang);
  }
  return nullptr;
}

const wchar_t* DegradedReasonText(const std::string& reason, Lang lang) {
  for (const ReasonEntry& entry : kReasons) {
    if (reason == entry.reason) return Get(entry.text, lang);
  }
  return nullptr;
}

size_t TableSize() {
  return sizeof(kEntries) / sizeof(kEntries[0]);
}

}  // namespace strings
}  // namespace dcs
