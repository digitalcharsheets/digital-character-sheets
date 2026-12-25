// Трей dcs-tray.exe: скрытое окно-приёмник, иконка/меню, конечный автомат
// жизненного цикла агента и сервера. Вся работа с окном и агентом — в
// UI-потоке; поток-читатель stdout агента только складывает строки в очередь
// и шлёт WM_APP-сообщение (см. agent.h).
#pragma once

#include <windows.h>
#include <shellapi.h>

#include <string>
#include <vector>

#include "agent.h"
#include "language.h"
#include "protocol.h"
#include "strings.h"

namespace dcs {

class TrayApp {
 public:
  TrayApp(HINSTANCE instance, bool background);
  ~TrayApp();
  TrayApp(const TrayApp&) = delete;
  TrayApp& operator=(const TrayApp&) = delete;

  // Создать окно/иконку/таймер и запустить агента (или показать ошибку).
  bool Create();
  // Цикл сообщений; 0 — штатный выход.
  int Run();

 private:
  enum class IconKind { Neutral = 0, Running, Stopped, Degraded, Error, Count };
  enum class PendingKind {
    Start,
    Stop,
    Restart,
    Open,
    Quit,
    Status,
    Credentials,
    SetFirstRunSeen,
    GetSettings,
    SetPort,
    SetLanguage,
    Backup,
    Restore,
    MoveData,
  };
  static const wchar_t* KindName(PendingKind kind);
  enum class ReadyAction { None, StartServer, RestartServer, OpenOrStart };
  enum class OpenSource { None, Startup, User };
  struct Pending {
    long long id = 0;
    PendingKind kind = PendingKind::Start;
    ULONGLONG deadline = 0;
    bool autoStart = false;
    bool userInitiated = false;
  };

  static LRESULT CALLBACK WindowProc(HWND hwnd, UINT message, WPARAM wParam,
                                     LPARAM lParam);
  LRESULT HandleMessage(HWND hwnd, UINT message, WPARAM wParam, LPARAM lParam);

  // Инициализация.
  bool LoadIcons();
  bool RegisterWindowClass();
  bool CreateHiddenWindow();

  // Сообщения/таймер.
  void OnTick();
  void OnTrayCallback(LPARAM event);
  void OnMenuCommand(UINT id);
  void OnTaskbarCreated();
  void OnExternalShutdownRequest();
  void OnFirstRunMessage();
  LRESULT OnQueryEndSession();
  LRESULT OnEndSession(bool ending);
  void DrainAgentLines();
  void OnAgentEof();

  // Агент и жизненный цикл.
  bool LaunchAgentIfNeeded(bool userInitiated);
  void HandleLaunchFailure(const AgentLaunchError& error, bool userInitiated);
  void HandleLaunchTimeout();
  void HandleAgentExited();
  void ExecuteLaunchIntent();
  void ApplyIncomingState(const proto::StateInfo& incoming);
  void MergeState(const proto::StateInfo& incoming);
  void CheckPendingDeadlines(ULONGLONG now);
  void CheckExitDeadlines(ULONGLONG now);

  // Команды агенту.
  long long SendCommand(const std::string& cmd, PendingKind kind,
                        ULONGLONG timeoutMs, bool autoStart, bool userInitiated,
                        const std::vector<std::pair<std::string, JsonValue>>& fields = {});
  void SendStart(bool open, bool autoStart, bool userInitiated);
  void SendRestart(bool autoStart, bool userInitiated);
  void SendOpenTarget(const std::string& target, bool autoStart,
                      bool userInitiated);
  void SendStop(bool autoStart, bool userInitiated);
  void SendQuit();
  void SendStatus();
  void OnResponse(const proto::Message& message);
  void OnCommandTimeout(const Pending& pending);
  void OnCommandSendFailed(PendingKind kind, const std::string& cmd,
                           bool autoStart, bool userInitiated);

  // Выход.
  void BeginExit(bool userInitiated);
  void ExitSendStopIfNeeded();
  void OnStopResolved();
  void FinalizeExit();
  void RemoveTrayIcon();

  // Пользовательские действия.
  void RequestOpen();
  void UserStart();
  void UserRestart();
  void UserStop();
  void RequestCredentials(bool userInitiated);
  void MaybeScheduleFirstRun();
  void ToggleAutostart();
  void OpenDataFolder();
  void OpenServerLog();
  void OpenBackupFolder();
  void AllowLanFromMenu();

  // Этапы 7–9: параметры, backup/restore, moveData.
  void RequestSettings();
  void StartBackup();
  void StartRestore();
  void OnSettingsApplyPort();
  void OnSettingsLanguageChanged();
  void OnSettingsMoveData();
  void OnSettingsAutostartClicked();
  void OnSettingsLan();
  void CloseModalDialogs();
  void HandleOperationEvent(const proto::OperationInfo& op);
  void HandleRecoveryEvent(const proto::OperationInfo& op);
  std::wstring OperationPhaseText(const proto::OperationInfo& op) const;

  // Модель/UI.
  ULONGLONG Now() const;
  bool HasPending(PendingKind kind) const;
  bool HasAutoStartPending() const;
  bool HasUserPending() const;
  void MarkPendingUserInitiated();
  bool RemovePendingById(long long id, Pending* out);
  void RemovePendingByKind(PendingKind kind);
  bool AnyPending() const { return !pending_.empty(); }
  bool IsBusy() const { return !pending_.empty() || operationActive_ || exiting_; }
  bool CanOpen() const;
  bool CanStart() const;
  bool CanStop() const;
  bool CanRestart() const;
  bool CanFirstRun() const;
  bool CanRunDataOperation() const;
  bool CanBackup() const;
  bool CanRestore() const;
  bool CanOpenSettings() const;
  bool CanOpenBackup() const;
  std::wstring LogFilePath() const;
  std::wstring ErrorTextFromCode(const std::string& code,
                                 const std::string& agentMessage) const;
  std::wstring StateErrorText() const;
  std::wstring DegradedText() const;
  std::string StatusText() const;
  IconKind StatusIcon() const;
  void UpdateUi();
  bool TryAddTrayIcon();
  void ShowBalloon(const std::wstring& title, const std::wstring& text,
                   DWORD flags);
  void ShowErrorBox(const std::wstring& text);
  void ShowWarningBox(const std::wstring& text);
  void ShowInfoBox(const std::wstring& text);
  void ShowCommandError(const Pending& pending, const std::wstring& text);
  void ShowErrorTransition(const std::wstring& text);
  HMENU BuildMenu();
  void ShowMenu();

  // Диалог «Данные первого входа» (модальный, стандартные контролы).
  static INT_PTR CALLBACK CredentialsDialogProc(HWND hwnd, UINT message,
                                                WPARAM wParam, LPARAM lParam);
  INT_PTR HandleCredentialsDialog(HWND hwnd, UINT message, WPARAM wParam,
                                  LPARAM lParam);
  bool ShowCredentialsDialog();
  bool CopyPasswordToClipboard(HWND dialog);
  void WipeCredentials();

  // Окно параметров (модальное).
  static INT_PTR CALLBACK SettingsDialogProc(HWND hwnd, UINT message,
                                             WPARAM wParam, LPARAM lParam);
  INT_PTR HandleSettingsDialog(HWND hwnd, UINT message, WPARAM wParam,
                               LPARAM lParam);
  void ShowSettingsDialog();
  void FillSettingsControls();
  void UpdateSettingsDialog();
  void SetSettingsBusy(bool busy, const std::wstring& status);
  void ApplySettingsDialogLanguage();
  language::Choice CurrentLanguageChoice() const;

  // Диалог хода долгой операции backup/restore (модальный).
  static INT_PTR CALLBACK ProgressDialogProc(HWND hwnd, UINT message,
                                             WPARAM wParam, LPARAM lParam);
  INT_PTR HandleProgressDialog(HWND hwnd, UINT message, WPARAM wParam,
                               LPARAM lParam);
  void ShowProgressDialog(const std::wstring& title,
                          const std::wstring& initialText);
  void UpdateProgressDialog();

  // Поля.
  HINSTANCE instance_ = nullptr;
  HWND hwnd_ = nullptr;
  bool background_ = false;
  strings::Lang lang_ = strings::Lang::En;
  AgentProcess agent_;
  AgentPaths paths_;

  HICON icons_[static_cast<int>(IconKind::Count)] = {};
  NOTIFYICONDATAW nid_{};
  bool trayAdded_ = false;
  int trayAddAttempts_ = 0;
  bool trayModifyFailedLogged_ = false;

  UINT taskbarCreatedMessage_ = 0;
  UINT shutdownMessage_ = 0;
  UINT openRequestMessage_ = 0;
  UINT testCommandMessage_ = 0;
  bool testHookEnabled_ = false;

  // Состояние агента/сервера.
  bool agentAlive_ = false;
  bool agentLaunching_ = false;
  bool agentReady_ = false;
  proto::AgentState state_ = proto::AgentState::Unknown;
  proto::StateInfo stateInfo_;
  bool operationActive_ = false;
  proto::OperationInfo operation_;

  // Ошибки, показанные UI.
  bool localErrorActive_ = false;
  std::string localErrorCode_;
  std::wstring localErrorText_;
  bool cmdErrorActive_ = false;
  std::wstring cmdErrorText_;
  bool errorAlreadyShown_ = false;
  bool launchUserInitiated_ = false;
  bool startupNotFinished_ = false;

  // Первый вход (этап 4): пароль живёт только в памяти UI до закрытия диалога.
  bool firstRunAutoAttempted_ = false;
  bool dialogOpen_ = false;
  HWND dialogHwnd_ = nullptr;
  std::wstring credentialsUsername_;
  std::wstring credentialsPassword_;

  // Этапы 7–9: снимок getSettings, окно параметров и прогресс backup/restore.
  proto::SettingsInfo settingsInfo_;
  bool settingsHaveSnapshot_ = false;
  // Значение language для селектора ("auto"|"en"|"ru"): из desktop.json при
  // старте/getSettings и из ответа setLanguage; lang_ — разрешённый язык UI.
  std::string languageSetting_ = "auto";
  std::string languageRequested_;
  bool settingsBusy_ = false;
  HWND settingsHwnd_ = nullptr;
  HWND progressHwnd_ = nullptr;
  bool progressDone_ = false;
  bool progressFailed_ = false;
  std::wstring progressTitle_;
  std::wstring progressText_;

  // Запуск/готовность агента.
  ULONGLONG launchDeadline_ = 0;
  bool helloReceived_ = false;
  ULONGLONG helloAt_ = 0;
  bool statusSent_ = false;
  ReadyAction launchIntent_ = ReadyAction::None;
  bool wantOpen_ = false;
  OpenSource wantOpenSource_ = OpenSource::None;
  bool startAfterStop_ = false;

  // Команды и таймауты.
  long long nextId_ = 1;
  std::vector<Pending> pending_;

  // Выход.
  bool exiting_ = false;
  bool finalized_ = false;
  bool exitStopSent_ = false;
  bool exitQuitSent_ = false;
  bool exitEofSent_ = false;
  ULONGLONG exitDeadline_ = 0;
  ULONGLONG exitWaitDeadline_ = 0;
  bool exitUserInitiated_ = false;
};

}  // namespace dcs
