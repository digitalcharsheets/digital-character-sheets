// Единый источник строк трея EN/RU. Модуль переносимый (только C++17 и
// wchar_t), чтобы таблицу и детект языка можно было проверить host-тестом.
// Язык: русский, если основной язык Windows — русский, иначе английский.
#pragma once

#include <cstddef>
#include <string>

namespace dcs {
namespace strings {

enum class Lang { En, Ru };

// Идентификаторы строк. Порядок не важен: Get ищет по id в таблице.
enum class Str {
  AppName,

  // Меню трея.
  MenuOpenApp,
  MenuOpenConnect,
  MenuStart,
  MenuStop,
  MenuRestart,
  MenuBackup,
  MenuRestore,
  MenuAllowLan,
  MenuSettings,
  MenuOpenDataFolder,
  MenuOpenLog,
  MenuFirstRun,
  MenuExit,
  MenuAutostart,

  // Состояния и подписи.
  StatusStopped,
  StatusStarting,
  StatusRunning,
  StatusDegraded,
  StatusStopping,
  StatusError,
  StatusAgentLaunching,
  StatusAgentNotRunning,
  LabelPort,
  LabelVersion,
  LabelExitCode,
  LabelOperation,
  LabelSeconds,
  LabelCode,

  // Причины degraded.
  ReasonDataDir,
  ReasonDisk,
  ReasonDataDirAndDisk,
  ReasonHealthUnreachable,

  // Коды ошибок протокола (PROTOCOL.md) и локальные коды трея.
  ErrorBadJson,
  ErrorBadRequest,
  ErrorProtocolUnsupported,
  ErrorUnknownCommand,
  ErrorInvalidPort,
  ErrorPortBusy,
  ErrorPortUnavailable,
  ErrorDataDirBusy,
  ErrorDataDirUnwritable,
  ErrorStartFailed,
  ErrorDataUpgradeFailed,
  ErrorStateWriteFailed,
  ErrorLogUnwritable,
  ErrorHealthTimeout,
  ErrorServerExited,
  ErrorServerNotRunning,
  ErrorOpenFailed,
  ErrorNoCredentials,
  ErrorBusy,
  ErrorConfigError,
  ErrorSettingsCorrupt,
  ErrorSettingsUnsupported,
  ErrorInvalidPath,
  ErrorTargetNotEmpty,
  ErrorNotEnoughSpace,
  ErrorMoveFailed,
  ErrorUnsupportedEntry,
  ErrorCopyFailed,
  ErrorVerifyFailed,
  ErrorSwitchFailed,
  ErrorHealthFailed,
  ErrorDeleteFailed,
  ErrorBackupFailed,
  ErrorRestoreFailed,
  ErrorStopTimeout,
  ErrorRollbackFailed,
  ErrorPortNotReleased,
  ErrorNotImplemented,
  ErrorInternalError,
  ErrorAgentMissing,
  ErrorAgentLaunchFailed,
  ErrorAgentExited,
  ErrorAgentTimeout,
  ErrorAgentProtocol,
  ErrorAgentPipe,
  ErrorUnknown,

  // Уведомления и сообщения.
  NotifyErrorTitle,
  NotifyDegradedTitle,
  NotifyAgentTitle,
  AgentMissingNode,
  AgentMissingLauncher,
  AgentMissingHint,
  AgentExitedHint,
  DetailsInTrayLog,
  LanSuccessAllow,
  LanSuccessRemove,
  LanCancelled,
  LanFailed,
  LanNodeMissing,
  OpenDataFolderFailed,
  OpenLogFailed,

  // Первый вход и автозапуск (этап 4).
  FirstRunTitle,
  FirstRunIntro,
  FirstRunLoginLabel,
  FirstRunPasswordLabel,
  FirstRunCopy,
  FirstRunCopyDone,
  FirstRunCopyFailed,
  FirstRunOpen,
  FirstRunOpening,
  FirstRunServerStopped,
  FirstRunAutostartOn,
  FirstRunAutostartOff,
  FirstRunAutostartFailed,
  FirstRunClose,
  FirstRunDialogFailed,

  // Этапы 7–9: параметры, backup/restore, moveData, прогресс и фазы операций.
  MenuOpenBackup,
  SettingsTitle,
  SettingsPortGroup,
  SettingsPortAuto,
  SettingsPortFixed,
  SettingsCurrentPort,
  SettingsDataLabel,
  SettingsBackupLabel,
  SettingsMoveData,
  SettingsApply,
  SettingsStatusReady,
  SettingsPortInvalid,
  SettingsPortUnchanged,
  SettingsPortApplied,
  SettingsApplyingPort,
  SettingsLoading,
  SettingsBusy,
  SettingsDataDirMissing,
  MoveDataPickerTitle,
  MoveDataConfirmTitle,
  MoveDataConfirmPrefix,
  MoveDataConfirmSuffix,
  MoveDataInvalidFolder,
  MoveDataSameFolder,
  MoveDataProgressTitle,
  MoveDataDonePrefix,
  MoveDataDoneShort,
  MoveDataDoneBackup,
  MoveDataPreBackup,
  MoveDataCleanupPrefix,
  MoveDataCleanupHint,
  MoveDataFailed,
  BackupConfirmTitle,
  BackupConfirm,
  BackupProgressTitle,
  BackupStarting,
  BackupDonePrefix,
  BackupRestarted,
  BackupStopped,
  BackupFailedPrefix,
  BackupDirMissing,
  RestoreConfirmTitle,
  RestorePickerTitle,
  RestoreFilter,
  RestoreConfirmPrefix,
  RestoreConfirmSuffix,
  RestoreProgressTitle,
  RestoreStarting,
  RestoreDonePrefix,
  RestoreBeforePrefix,
  RestoreFailedPrefix,
  ProgressWorking,
  PhasePreflight,
  PhaseStopping,
  PhaseStopped,
  PhaseArchiving,
  PhaseBackingUp,
  PhaseRestoring,
  PhaseCopying,
  PhaseVerifying,
  PhaseSwitching,
  PhaseStarting,
  PhaseHealth,
  PhaseDeleting,
  PhaseDone,
  PhaseFailed,
  PhaseRollback,
  RecoveryTitle,
  RecoveryDone,
  RecoveryDonePrefix,
  RecoveryRollback,
  RecoveryCleanupPrefix,
  RecoveryCleanupHint,
  RecoveryFailedPrefix,
  OpenBackupFailed,
  PickerError,

  // CLI.
  CliHelp,
  CliErrorPrefix,
  CliUnknownArgument,
  CliTryHelp,
  CliShutdownTimeout,
  CliShutdownOldProcesses,
  CliShutdownOldHint,
  CliShutdownExitCode,
  CliUacCancelled,
  CliElevationFailed,
  CliShutdownAccessDenied,
  CliAppDirMissing,
  CliAppDirInvalid,
  CliTrayLogMissing,
  CliConflictingArguments,
  CliVersionSuffix,

  Count,
};

// Строка по id; для неизвестного id — L"" (таблица полная, это страховка).
const wchar_t* Get(Str id, Lang lang);

// Язык по LANGID Windows: только русский (0x19) → RU, остальные → EN.
Lang DetectLang(unsigned langId);

// Локализованный текст по машинному коду ошибки; nullptr для неизвестного.
const wchar_t* ErrorCodeText(const std::string& code, Lang lang);

// Локализованный текст причины degraded; nullptr для неизвестной.
const wchar_t* DegradedReasonText(const std::string& reason, Lang lang);

// Количество записей таблицы (для self-check полноты).
size_t TableSize();

}  // namespace strings
}  // namespace dcs
