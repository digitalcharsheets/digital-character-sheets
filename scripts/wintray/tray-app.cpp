#include "tray-app.h"

#include <commctrl.h>
#include <shellapi.h>

#include <algorithm>
#include <cstring>
#include <cwchar>
#include <cwctype>
#include <utility>

#include "autostart.h"
#include "cli.h"
#include "picker.h"
#include "resource.h"
#include "tray-constants.h"
#include "version-info.h"
#include "win-util.h"

namespace dcs {
namespace {

// Страховочные таймауты трея. Агент обрабатывает команды последовательно и
// сам возвращает ошибки (health_timeout/stop_timeout), поэтому это верхняя
// граница на случай зависшего агента, а не рабочий таймаут операции.
constexpr ULONGLONG kAgentHelloTimeoutMs = 10000;
constexpr ULONGLONG kStateAfterHelloMs = 3000;
constexpr ULONGLONG kStartTimeoutMs = 90000;
constexpr ULONGLONG kRestartTimeoutMs = 120000;
constexpr ULONGLONG kStopTimeoutMs = 30000;
constexpr ULONGLONG kQuitTimeoutMs = 20000;
constexpr ULONGLONG kOpenTimeoutMs = 10000;
// Этапы 7–9: настройки/бэкап/восстановление/перенос данных. Агент сам
// возвращает ошибки; это страховочные верхние границы.
constexpr ULONGLONG kSettingsTimeoutMs = 10000;
constexpr ULONGLONG kSetPortTimeoutMs = 150000;
constexpr ULONGLONG kSetLanguageTimeoutMs = 15000;
constexpr ULONGLONG kBackupTimeoutMs = 600000;
constexpr ULONGLONG kRestoreTimeoutMs = 600000;
constexpr ULONGLONG kMoveDataTimeoutMs = 900000;
constexpr ULONGLONG kQuitAgentExitMs = 40000;
constexpr ULONGLONG kExitEofAgentWaitMs = 30000;
constexpr ULONGLONG kExitOverallMs = 90000;
constexpr ULONGLONG kEndSessionBudgetMs = 6000;
constexpr UINT kTickIntervalMs = 250;

#ifndef NIN_SELECT
#define NIN_SELECT (WM_USER + 0)
#endif
#ifndef NIN_KEYSELECT
#define NIN_KEYSELECT (WM_USER + 1)
#endif
#ifndef NIIF_RESPECT_QUIET_TIME
#define NIIF_RESPECT_QUIET_TIME 0x80000000
#endif

void CopyWide(wchar_t* destination, size_t capacity, const std::wstring& source) {
  if (capacity == 0) return;
  const size_t length =
      source.size() < capacity - 1 ? source.size() : capacity - 1;
  if (length > 0) std::wmemcpy(destination, source.data(), length);
  destination[length] = L'\0';
}

// Строка "порт N, версия V" для running/degraded; пустые поля опускаются.
std::wstring PortVersionDetails(const proto::StateInfo& info,
                                strings::Lang lang) {
  std::wstring details;
  if (info.hasPort && info.port > 0) {
    details = strings::Get(strings::Str::LabelPort, lang);
    details += L" ";
    details += std::to_wstring(info.port);
  }
  if (info.hasVersion && !info.version.empty()) {
    if (!details.empty()) details += L", ";
    details += strings::Get(strings::Str::LabelVersion, lang);
    details += L" ";
    details += Widen(info.version);
  }
  return details;
}

// Строки путей (remainingOldPaths) для сообщений moveData/recovery.
std::wstring JoinPathLines(const std::vector<std::string>& paths) {
  std::wstring text;
  for (size_t i = 0; i < paths.size(); ++i) {
    if (i != 0) text += L"\n";
    text += L"  - " + Widen(paths[i]);
  }
  return text;
}

std::wstring NormalizePathForCompare(std::wstring path) {
  while (path.size() > 3 &&
         (path.back() == L'\\' || path.back() == L'/')) {
    path.pop_back();
  }
  std::transform(path.begin(), path.end(), path.begin(), [](wchar_t c) {
    return static_cast<wchar_t>(std::towlower(c));
  });
  return path;
}

std::wstring GetDlgText(HWND hwnd, int id) {
  wchar_t buffer[1024] = {0};
  GetDlgItemTextW(hwnd, id, buffer,
                  static_cast<int>(sizeof(buffer) / sizeof(buffer[0])));
  return std::wstring(buffer);
}

std::wstring ReadEnvValue(const wchar_t* name) {
  wchar_t buffer[32768];
  const DWORD length = GetEnvironmentVariableW(
      name, buffer, static_cast<DWORD>(sizeof(buffer) / sizeof(buffer[0])));
  if (length == 0 || length >= sizeof(buffer) / sizeof(buffer[0])) {
    return std::wstring();
  }
  return std::wstring(buffer, length);
}

void CenterDialogOnScreen(HWND hwnd) {
  RECT rect{};
  if (!GetWindowRect(hwnd, &rect)) return;
  const int width = rect.right - rect.left;
  const int height = rect.bottom - rect.top;
  const int screenWidth = GetSystemMetrics(SM_CXSCREEN);
  const int screenHeight = GetSystemMetrics(SM_CYSCREEN);
  SetWindowPos(hwnd, nullptr, (screenWidth - width) / 2,
               (screenHeight - height) / 2, 0, 0,
               SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
}

std::wstring EffectiveDataDirText(const proto::StateInfo& state,
                                  const proto::SettingsInfo& settings) {
  if (settings.hasEffectiveDataDir && !settings.effectiveDataDir.empty()) {
    return Widen(settings.effectiveDataDir);
  }
  if (state.hasEffectiveDataDir && !state.effectiveDataDir.empty()) {
    return Widen(state.effectiveDataDir);
  }
  return std::wstring(L"—");
}

std::wstring EffectiveBackupDirText(const proto::StateInfo& state,
                                    const proto::SettingsInfo& settings) {
  if (settings.hasEffectiveBackupDir && !settings.effectiveBackupDir.empty()) {
    return Widen(settings.effectiveBackupDir);
  }
  if (state.hasEffectiveBackupDir && !state.effectiveBackupDir.empty()) {
    return Widen(state.effectiveBackupDir);
  }
  return std::wstring(L"—");
}

}  // namespace

const wchar_t* TrayApp::KindName(PendingKind kind) {
  switch (kind) {
    case PendingKind::Start:
      return L"start";
    case PendingKind::Stop:
      return L"stop";
    case PendingKind::Restart:
      return L"restart";
    case PendingKind::Open:
      return L"open";
    case PendingKind::Quit:
      return L"quit";
    case PendingKind::Status:
      return L"status";
    case PendingKind::Credentials:
      return L"credentials";
    case PendingKind::SetFirstRunSeen:
      return L"setFirstRunSeen";
    case PendingKind::GetSettings:
      return L"getSettings";
    case PendingKind::SetPort:
      return L"setPort";
    case PendingKind::SetLanguage:
      return L"setLanguage";
    case PendingKind::Backup:
      return L"backup";
    case PendingKind::Restore:
      return L"restore";
    case PendingKind::MoveData:
      return L"moveData";
  }
  return L"?";
}

TrayApp::TrayApp(HINSTANCE instance, bool background)
    : instance_(instance), background_(background) {}

TrayApp::~TrayApp() {
  if (hwnd_ != nullptr) {
    KillTimer(hwnd_, tray::kTimerTick);
    RemoveTrayIcon();
  }
  agent_.Cleanup();
  if (hwnd_ != nullptr) {
    DestroyWindow(hwnd_);
    hwnd_ = nullptr;
  }
  if (instance_ != nullptr) {
    UnregisterClassW(tray::kWindowClass, instance_);
  }
  for (HICON& icon : icons_) {
    if (icon != nullptr) {
      DestroyIcon(icon);
      icon = nullptr;
    }
  }
}

ULONGLONG TrayApp::Now() const { return GetTickCount64(); }

bool TrayApp::LoadIcons() {
  const int resources[static_cast<int>(IconKind::Count)] = {
      IDI_TRAY_NEUTRAL, IDI_TRAY_RUNNING, IDI_TRAY_STOPPED, IDI_TRAY_DEGRADED,
      IDI_TRAY_ERROR};
  for (int i = 0; i < static_cast<int>(IconKind::Count); ++i) {
    HICON icon = nullptr;
    const HRESULT result =
        LoadIconMetric(instance_, MAKEINTRESOURCEW(resources[i]), LIM_SMALL,
                       &icon);
    if (FAILED(result) || icon == nullptr) {
      icon = LoadIconW(instance_, MAKEINTRESOURCEW(resources[i]));
    }
    if (icon == nullptr) {
      LogTray(L"не удалось загрузить иконку ресурса " +
              std::to_wstring(resources[i]));
      return false;
    }
    icons_[i] = icon;
  }
  return true;
}

bool TrayApp::RegisterWindowClass() {
  WNDCLASSEXW windowClass{};
  windowClass.cbSize = sizeof(windowClass);
  windowClass.style = CS_HREDRAW | CS_VREDRAW;
  windowClass.lpfnWndProc = &TrayApp::WindowProc;
  windowClass.hInstance = instance_;
  windowClass.hIcon =
      LoadIconW(instance_, MAKEINTRESOURCEW(IDI_APP));
  windowClass.hIconSm = icons_[static_cast<int>(IconKind::Neutral)];
  windowClass.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  windowClass.lpszClassName = tray::kWindowClass;
  if (RegisterClassExW(&windowClass) == 0) {
    if (GetLastError() == ERROR_CLASS_ALREADY_EXISTS) return true;
    LogTray(L"RegisterClassExW не удался: " +
            WinErrorText(GetLastError()));
    return false;
  }
  return true;
}

bool TrayApp::CreateHiddenWindow() {
  // Скрытое top-level окно, а не HWND_MESSAGE: ему нужны широковещательные
  // сообщения (TaskbarCreated) и поиск через FindWindowW для --shutdown.
  hwnd_ = CreateWindowExW(0, tray::kWindowClass, tray::kWindowTitle,
                          WS_OVERLAPPED, 0, 0, 0, 0, nullptr, nullptr,
                          instance_, this);
  if (hwnd_ == nullptr) {
    LogTray(L"CreateWindowExW не удался: " + WinErrorText(GetLastError()));
    return false;
  }
  return true;
}

bool TrayApp::Create() {
  // Язык читаем из desktop.json до старта агента: окно/меню/первый вход
  // должны сразу говорить на выбранном языке. Битый/отсутствующий файл или
  // неизвестное значение → auto (язык Windows).
  const language::Choice desktopChoice = language::ReadDesktopChoice();
  languageSetting_ = Narrow(language::ChoiceValue(desktopChoice));
  lang_ = language::ToLang(desktopChoice);
  languageRequested_ = languageSetting_;
  if (!LoadIcons()) {
    MessageBoxW(nullptr,
                L"Digital Character Sheets: не удалось загрузить иконки трея.",
                L"Digital Character Sheets", MB_OK | MB_ICONERROR);
    return false;
  }
  taskbarCreatedMessage_ = RegisterWindowMessageW(tray::kTaskbarCreatedMessageName);
  shutdownMessage_ = RegisterWindowMessageW(tray::kShutdownMessageName);
  openRequestMessage_ = RegisterWindowMessageW(tray::kOpenRequestMessageName);
  if (!RegisterWindowClass() || !CreateHiddenWindow()) {
    MessageBoxW(nullptr,
                L"Digital Character Sheets: не удалось создать окно трея.",
                L"Digital Character Sheets", MB_OK | MB_ICONERROR);
    return false;
  }
  paths_ = AgentPaths::Resolve(DirName(ExePath()));
  // Тестовый хук для Windows-smoke: включается только явной переменной
  // окружения и позволяет PS-сценарию дергать пункты меню без UI-кликов.
  // В обычном запуске сообщение DigitalCharsheets.Tray.TestCommand не
  // обрабатывается.
  {
    wchar_t hook[8] = {0};
    const DWORD length =
        GetEnvironmentVariableW(L"DCS_TRAY_TEST_HOOK", hook,
                                static_cast<DWORD>(sizeof(hook) / sizeof(hook[0])));
    if (length == 1 && hook[0] == L'1') {
      testHookEnabled_ = true;
      testCommandMessage_ =
          RegisterWindowMessageW(tray::kTestCommandMessageName);
      LogTray(L"включён тестовый хук DCS_TRAY_TEST_HOOK=1");
    }
  }
  SetTimer(hwnd_, tray::kTimerTick, kTickIntervalMs, nullptr);
  LogTray(std::wstring(L"трей запущен: версия ") + DCS_VERSION_WSTRING +
          (background_ ? L", режим --background" : L", обычный запуск") +
          L", язык=" + Widen(languageSetting_) + L" (" +
          (lang_ == strings::Lang::Ru ? L"ru" : L"en") + L"), appDir=" +
          paths_.appDir);

  // Обычный запуск: поднять агента и сервер, после running открыть браузер.
  // --background: поднять сервер без браузера (автозапуск).
  startupNotFinished_ = true;
  launchIntent_ = ReadyAction::StartServer;
  wantOpen_ = !background_;
  wantOpenSource_ = background_ ? OpenSource::None : OpenSource::Startup;
  LaunchAgentIfNeeded(false);
  return true;
}

int TrayApp::Run() {
  MSG message{};
  while (GetMessageW(&message, nullptr, 0, 0) > 0) {
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
  return 0;
}

LRESULT CALLBACK TrayApp::WindowProc(HWND hwnd, UINT message, WPARAM wParam,
                                     LPARAM lParam) {
  TrayApp* app = nullptr;
  if (message == WM_NCCREATE) {
    auto* create = reinterpret_cast<CREATESTRUCTW*>(lParam);
    app = static_cast<TrayApp*>(create->lpCreateParams);
    if (app != nullptr) {
      SetWindowLongPtrW(hwnd, GWLP_USERDATA,
                        reinterpret_cast<LONG_PTR>(app));
      app->hwnd_ = hwnd;
    }
  } else {
    app = reinterpret_cast<TrayApp*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
  }
  if (app != nullptr) return app->HandleMessage(hwnd, message, wParam, lParam);
  return DefWindowProcW(hwnd, message, wParam, lParam);
}

LRESULT TrayApp::HandleMessage(HWND hwnd, UINT message, WPARAM wParam,
                               LPARAM lParam) {
  if (taskbarCreatedMessage_ != 0 && message == taskbarCreatedMessage_) {
    OnTaskbarCreated();
    return 0;
  }
  if (shutdownMessage_ != 0 && message == shutdownMessage_) {
    OnExternalShutdownRequest();
    return 0;
  }
  if (openRequestMessage_ != 0 && message == openRequestMessage_) {
    RequestOpen();
    return 0;
  }
  if (testHookEnabled_ && testCommandMessage_ != 0 &&
      message == testCommandMessage_) {
    OnMenuCommand(static_cast<UINT>(wParam));
    return 0;
  }
  switch (message) {
    case tray::kMsgTray:
      OnTrayCallback(lParam);
      return 0;
    case tray::kMsgAgentLines:
      DrainAgentLines();
      return 0;
    case tray::kMsgAgentEof:
      OnAgentEof();
      return 0;
    case tray::kMsgFirstRun:
      OnFirstRunMessage();
      return 0;
    case WM_TIMER:
      if (wParam == tray::kTimerTick) OnTick();
      return 0;
    case WM_COMMAND:
      if (HIWORD(wParam) == 0 && lParam == 0) {
        OnMenuCommand(LOWORD(wParam));
        return 0;
      }
      break;
    case WM_QUERYENDSESSION:
      return OnQueryEndSession();
    case WM_ENDSESSION:
      return OnEndSession(wParam != 0);
    case WM_CLOSE:
      BeginExit(true);
      return 0;
    case WM_DESTROY:
      PostQuitMessage(0);
      return 0;
    default:
      break;
  }
  return DefWindowProcW(hwnd, message, wParam, lParam);
}

void TrayApp::OnExternalShutdownRequest() {
  LogTray(L"получен запрос --shutdown");
  BeginExit(false);
}

void TrayApp::OnFirstRunMessage() {
  if (exiting_ || dialogOpen_ || !agentReady_) return;
  if (state_ != proto::AgentState::Running &&
      state_ != proto::AgentState::Degraded) {
    return;
  }
  if (!stateInfo_.hasHasCredentials || !stateInfo_.hasCredentials ||
      stateInfo_.firstRunSeen) {
    return;
  }
  RequestCredentials(false);
}

void TrayApp::RequestCredentials(bool userInitiated) {
  if (exiting_ || dialogOpen_ || !agentReady_) return;
  if (!stateInfo_.hasHasCredentials || !stateInfo_.hasCredentials) return;
  if (HasPending(PendingKind::Credentials) ||
      HasPending(PendingKind::SetFirstRunSeen)) {
    return;
  }
  LogTray(userInitiated ? L"запрос данных первого входа (меню)"
                        : L"запрос данных первого входа (авто)");
  SendCommand("credentials", PendingKind::Credentials, 10000, !userInitiated,
              userInitiated);
}

void TrayApp::MaybeScheduleFirstRun() {
  if (exiting_ || firstRunAutoAttempted_ || dialogOpen_ || !agentReady_) return;
  if (!hwnd_) return;
  if (state_ != proto::AgentState::Running &&
      state_ != proto::AgentState::Degraded) {
    return;
  }
  if (!stateInfo_.hasHasCredentials || !stateInfo_.hasCredentials ||
      stateInfo_.firstRunSeen) {
    return;
  }
  if (HasPending(PendingKind::Credentials) ||
      HasPending(PendingKind::SetFirstRunSeen)) {
    return;
  }
  // Ставим флаг сразу: повторные события running/degraded не должны слать
  // несколько запросов credentials. Сам диалог открывается из отдельного
  // сообщения, чтобы не вкладывать модальный цикл в обработку state.
  firstRunAutoAttempted_ = true;
  PostMessageW(hwnd_, tray::kMsgFirstRun, 0, 0);
}

void TrayApp::ToggleAutostart() {
  if (exiting_ || dialogOpen_) return;
  const bool current = IsAutostartEnabled();
  std::wstring error;
  if (!SetAutostartEnabled(!current, &error)) {
    LogTray(L"автозапуск: ошибка: " + error);
    ShowErrorBox(
        std::wstring(strings::Get(strings::Str::FirstRunAutostartFailed, lang_)) +
        L"\n" + error);
    return;
  }
  LogTray(current ? L"автозапуск выключен" : L"автозапуск включён");
}

bool TrayApp::ShowCredentialsDialog() {
  if (hwnd_ == nullptr || dialogOpen_) return false;
  dialogOpen_ = true;
  const INT_PTR result =
      DialogBoxParamW(instance_, MAKEINTRESOURCEW(IDD_FIRST_RUN), hwnd_,
                      &TrayApp::CredentialsDialogProc,
                      reinterpret_cast<LPARAM>(this));
  dialogHwnd_ = nullptr;
  dialogOpen_ = false;
  if (result == -1) {
    LogTray(L"DialogBoxParamW(первый вход) не удался: " +
            WinErrorText(GetLastError()));
    return false;
  }
  return true;
}

INT_PTR CALLBACK TrayApp::CredentialsDialogProc(HWND hwnd, UINT message,
                                                WPARAM wParam, LPARAM lParam) {
  TrayApp* app = nullptr;
  if (message == WM_INITDIALOG) {
    app = reinterpret_cast<TrayApp*>(lParam);
    SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(app));
    if (app != nullptr) app->dialogHwnd_ = hwnd;
  } else {
    app = reinterpret_cast<TrayApp*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
  }
  if (app == nullptr) return FALSE;
  return app->HandleCredentialsDialog(hwnd, message, wParam, lParam);
}

INT_PTR TrayApp::HandleCredentialsDialog(HWND hwnd, UINT message, WPARAM wParam,
                                         LPARAM lParam) {
  (void)lParam;
  switch (message) {
    case WM_INITDIALOG: {
      SetWindowTextW(hwnd, strings::Get(strings::Str::FirstRunTitle, lang_));
      // Центрируем на основном экране: владелец скрыт и стоит в (0,0).
      RECT rect{};
      if (GetWindowRect(hwnd, &rect)) {
        const int width = rect.right - rect.left;
        const int height = rect.bottom - rect.top;
        const int screenWidth = GetSystemMetrics(SM_CXSCREEN);
        const int screenHeight = GetSystemMetrics(SM_CYSCREEN);
        SetWindowPos(hwnd, nullptr, (screenWidth - width) / 2,
                     (screenHeight - height) / 2, 0, 0,
                     SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
      }
      SetDlgItemTextW(hwnd, IDC_FR_INTRO,
                      strings::Get(strings::Str::FirstRunIntro, lang_));
      SetDlgItemTextW(hwnd, IDC_FR_LOGIN_LABEL,
                      strings::Get(strings::Str::FirstRunLoginLabel, lang_));
      SetDlgItemTextW(hwnd, IDC_FR_PASSWORD_LABEL,
                      strings::Get(strings::Str::FirstRunPasswordLabel, lang_));
      SetDlgItemTextW(hwnd, IDC_FR_LOGIN, credentialsUsername_.c_str());
      SetDlgItemTextW(hwnd, IDC_FR_PASSWORD, credentialsPassword_.c_str());
      SetDlgItemTextW(hwnd, IDC_FR_COPY,
                      strings::Get(strings::Str::FirstRunCopy, lang_));
      SetDlgItemTextW(hwnd, IDC_FR_OPEN,
                      strings::Get(strings::Str::FirstRunOpen, lang_));
      SetDlgItemTextW(hwnd, IDC_FR_AUTOSTART,
                      strings::Get(strings::Str::MenuAutostart, lang_));
      SetDlgItemTextW(hwnd, IDC_FR_CLOSE,
                      strings::Get(strings::Str::FirstRunClose, lang_));
      CheckDlgButton(hwnd, IDC_FR_AUTOSTART,
                     IsAutostartEnabled() ? BST_CHECKED : BST_UNCHECKED);
      SetDlgItemTextW(hwnd, IDC_FR_STATUS, L"");
      SetFocus(GetDlgItem(hwnd, IDC_FR_COPY));
      return FALSE;
    }
    case WM_COMMAND: {
      const UINT id = LOWORD(wParam);
      switch (id) {
        case IDC_FR_COPY: {
          const bool ok = CopyPasswordToClipboard(hwnd);
          SetDlgItemTextW(
              hwnd, IDC_FR_STATUS,
              strings::Get(ok ? strings::Str::FirstRunCopyDone
                              : strings::Str::FirstRunCopyFailed,
                           lang_));
          return TRUE;
        }
        case IDC_FR_OPEN: {
          if (exiting_ || !agentReady_ ||
              (state_ != proto::AgentState::Running &&
               state_ != proto::AgentState::Degraded)) {
            SetDlgItemTextW(
                hwnd, IDC_FR_STATUS,
                strings::Get(strings::Str::FirstRunServerStopped, lang_));
          } else {
            SendOpenTarget("app", false, true);
            SetDlgItemTextW(hwnd, IDC_FR_STATUS,
                            strings::Get(strings::Str::FirstRunOpening, lang_));
          }
          return TRUE;
        }
        case IDC_FR_AUTOSTART: {
          const bool desired =
              IsDlgButtonChecked(hwnd, IDC_FR_AUTOSTART) == BST_CHECKED;
          std::wstring error;
          if (!SetAutostartEnabled(desired, &error)) {
            LogTray(L"автозапуск из диалога: ошибка: " + error);
            const std::wstring text =
                std::wstring(strings::Get(strings::Str::FirstRunAutostartFailed,
                                          lang_)) +
                L"\n" + error;
            MessageBoxW(hwnd, text.c_str(),
                        strings::Get(strings::Str::AppName, lang_),
                        MB_OK | MB_ICONERROR);
            CheckDlgButton(hwnd, IDC_FR_AUTOSTART,
                           desired ? BST_UNCHECKED : BST_CHECKED);
            SetDlgItemTextW(
                hwnd, IDC_FR_STATUS,
                strings::Get(strings::Str::FirstRunAutostartFailed, lang_));
          } else {
            LogTray(desired ? L"автозапуск включён (диалог)"
                            : L"автозапуск выключен (диалог)");
            SetDlgItemTextW(
                hwnd, IDC_FR_STATUS,
                strings::Get(desired ? strings::Str::FirstRunAutostartOn
                                     : strings::Str::FirstRunAutostartOff,
                             lang_));
          }
          return TRUE;
        }
        case IDC_FR_CLOSE:
        case IDCANCEL:
          EndDialog(hwnd, IDOK);
          return TRUE;
        default:
          break;
      }
      break;
    }
    case WM_CLOSE:
      EndDialog(hwnd, IDCANCEL);
      return TRUE;
    case WM_DESTROY:
      if (dialogHwnd_ == hwnd) dialogHwnd_ = nullptr;
      return TRUE;
    default:
      break;
  }
  return FALSE;
}

bool TrayApp::CopyPasswordToClipboard(HWND dialog) {
  if (credentialsPassword_.empty()) return false;
  // Буфер обмена может быть кратковременно занят другим процессом —
  // пробуем несколько раз, прежде чем сообщить об ошибке.
  bool opened = false;
  for (int attempt = 0; attempt < 5 && !opened; ++attempt) {
    opened = OpenClipboard(dialog) != FALSE;
    if (!opened) Sleep(30);
  }
  if (!opened) return false;
  bool ok = false;
  if (EmptyClipboard()) {
    const size_t bytes =
        (credentialsPassword_.size() + 1) * sizeof(wchar_t);
    HGLOBAL memory = GlobalAlloc(GMEM_MOVEABLE, bytes);
    if (memory != nullptr) {
      void* target = GlobalLock(memory);
      if (target != nullptr) {
        std::memcpy(target, credentialsPassword_.c_str(), bytes);
        GlobalUnlock(memory);
        if (SetClipboardData(CF_UNICODETEXT, memory) != nullptr) {
          ok = true;
        } else {
          GlobalFree(memory);
        }
      } else {
        GlobalFree(memory);
      }
    }
  }
  CloseClipboard();
  return ok;
}

void TrayApp::WipeCredentials() {
  auto wipe = [](std::wstring& value) {
    if (!value.empty()) {
      volatile wchar_t* data = &value[0];
      for (size_t i = 0; i < value.size(); ++i) data[i] = L'\0';
    }
    value.clear();
    value.shrink_to_fit();
  };
  wipe(credentialsPassword_);
  wipe(credentialsUsername_);
}

LRESULT TrayApp::OnQueryEndSession() {
  LogTray(L"WM_QUERYENDSESSION: штатное завершение");
  BeginExit(false);
  return TRUE;
}

LRESULT TrayApp::OnEndSession(bool ending) {
  LogTray(ending ? L"WM_ENDSESSION: сеанс завершается"
                 : L"WM_ENDSESSION: завершение сеанса отменено");
  if (!ending) return 0;
  if (!exiting_) BeginExit(false);
  // Windows даёт приложению ограниченное время после WM_ENDSESSION; даём
  // штатному пути шанс завершиться, но не больше бюджета. Job Object с
  // KILL_ON_JOB_CLOSE гарантирует, что дерево не останется при обрыве.
  const ULONGLONG deadline = Now() + kEndSessionBudgetMs;
  bool quitSeen = false;
  while (!finalized_ && !quitSeen && Now() < deadline) {
    MSG message{};
    while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
      if (message.message == WM_QUIT) {
        quitSeen = true;
        PostQuitMessage(static_cast<int>(message.wParam));
        break;
      }
      TranslateMessage(&message);
      DispatchMessageW(&message);
    }
    if (finalized_ || quitSeen) break;
    MsgWaitForMultipleObjects(0, nullptr, FALSE, 50, QS_ALLINPUT);
  }
  if (!finalized_) {
    LogTray(L"WM_ENDSESSION: бюджет завершения истёк, закрываю job принудительно");
    FinalizeExit();
  }
  return 0;
}

void TrayApp::OnTaskbarCreated() {
  LogTray(L"TaskbarCreated: пересоздаю иконку трея");
  trayAdded_ = false;
  trayAddAttempts_ = 0;
  trayModifyFailedLogged_ = false;
  UpdateUi();
}

void TrayApp::OnTick() {
  if (finalized_) return;
  const ULONGLONG now = Now();
  if (!trayAdded_) UpdateUi();
  if (agentAlive_ && !agent_.IsRunning()) {
    HandleAgentExited();
    return;
  }
  if (agentAlive_ && agentLaunching_ && !agentReady_ && !exiting_) {
    if (!helloReceived_) {
      if (launchDeadline_ != 0 && now >= launchDeadline_) {
        HandleLaunchTimeout();
        return;
      }
    } else if (!statusSent_ && helloAt_ != 0 &&
               now >= helloAt_ + kStateAfterHelloMs) {
      // Агент поздоровался, но не прислал стартовое состояние — просим status.
      statusSent_ = true;
      SendStatus();
    }
  }
  CheckPendingDeadlines(now);
  if (finalized_) return;
  CheckExitDeadlines(now);
}

void TrayApp::OnTrayCallback(LPARAM event) {
  switch (event) {
    case WM_RBUTTONUP:
    case WM_CONTEXTMENU:
      ShowMenu();
      break;
    case WM_LBUTTONDBLCLK:
    case NIN_SELECT:
    case NIN_KEYSELECT:
      RequestOpen();
      break;
    default:
      break;
  }
}

bool TrayApp::CanOpen() const {
  return !exiting_ && !operationActive_ && agentReady_ && pending_.empty() &&
         (state_ == proto::AgentState::Running ||
          state_ == proto::AgentState::Degraded);
}

bool TrayApp::CanStart() const {
  if (exiting_ || operationActive_) return false;
  if (!agentAlive_) return !agentLaunching_;
  if (!agentReady_) return false;
  return pending_.empty() && (state_ == proto::AgentState::Stopped ||
                              state_ == proto::AgentState::Error);
}

bool TrayApp::CanStop() const {
  if (exiting_ || operationActive_) return false;
  if (!agentReady_) return false;
  if (HasPending(PendingKind::Stop) || HasPending(PendingKind::Quit)) {
    return false;
  }
  if (HasPending(PendingKind::Start) || HasPending(PendingKind::Restart)) {
    // Долгий запуск можно отменить: stop встанет в очередь агента после start.
    return true;
  }
  return state_ == proto::AgentState::Starting ||
         state_ == proto::AgentState::Running ||
         state_ == proto::AgentState::Degraded;
}

bool TrayApp::CanRestart() const {
  if (exiting_ || operationActive_) return false;
  if (!agentAlive_) return !agentLaunching_;
  if (!agentReady_) return false;
  // restart из stopped — то же, что start (агент умеет restart из stopped);
  // так пункт меню и тестовый хук работают одинаково.
  return pending_.empty() &&
         (state_ == proto::AgentState::Stopped ||
          state_ == proto::AgentState::Running ||
          state_ == proto::AgentState::Degraded ||
          state_ == proto::AgentState::Error);
}

bool TrayApp::CanFirstRun() const {
  if (exiting_ || dialogOpen_ || !agentReady_) return false;
  if (!stateInfo_.hasHasCredentials || !stateInfo_.hasCredentials) return false;
  if (HasPending(PendingKind::Credentials) ||
      HasPending(PendingKind::SetFirstRunSeen)) {
    return false;
  }
  return true;
}

bool TrayApp::CanRunDataOperation() const {
  if (exiting_ || dialogOpen_ || !agentReady_ || operationActive_) return false;
  if (!pending_.empty()) return false;
  return state_ == proto::AgentState::Running ||
         state_ == proto::AgentState::Degraded ||
         state_ == proto::AgentState::Stopped;
}

bool TrayApp::CanBackup() const { return CanRunDataOperation(); }
bool TrayApp::CanRestore() const { return CanRunDataOperation(); }

bool TrayApp::CanOpenSettings() const {
  if (exiting_ || dialogOpen_ || !agentReady_ || operationActive_) return false;
  if (!pending_.empty()) return false;
  return state_ == proto::AgentState::Running ||
         state_ == proto::AgentState::Degraded ||
         state_ == proto::AgentState::Stopped ||
         state_ == proto::AgentState::Error;
}

bool TrayApp::CanOpenBackup() const {
  if (exiting_ || !stateInfo_.hasEffectiveBackupDir) return false;
  if (stateInfo_.effectiveBackupDir.empty()) return false;
  return DirExists(Widen(stateInfo_.effectiveBackupDir));
}

HMENU TrayApp::BuildMenu() {
  HMENU menu = CreatePopupMenu();
  if (menu == nullptr) return nullptr;
  auto add = [&](UINT id, strings::Str text, bool enabled) {
    AppendMenuW(menu, MF_STRING | (enabled ? 0 : MF_GRAYED), id,
                strings::Get(text, lang_));
  };
  auto separator = [&]() { AppendMenuW(menu, MF_SEPARATOR, 0, nullptr); };

  const std::wstring status = TrimText(Widen(StatusText()), 110);
  AppendMenuW(menu, MF_STRING | MF_GRAYED, tray::kMenuStatus, status.c_str());
  separator();

  add(tray::kMenuOpenApp, strings::Str::MenuOpenApp, CanOpen());
  add(tray::kMenuOpenConnect, strings::Str::MenuOpenConnect, CanOpen());
  separator();

  add(tray::kMenuStart, strings::Str::MenuStart, CanStart());
  add(tray::kMenuStop, strings::Str::MenuStop, CanStop());
  add(tray::kMenuRestart, strings::Str::MenuRestart, CanRestart());
  separator();

  add(tray::kMenuBackup, strings::Str::MenuBackup, CanBackup());
  add(tray::kMenuRestore, strings::Str::MenuRestore, CanRestore());
  separator();

  add(tray::kMenuAllowLan, strings::Str::MenuAllowLan, !exiting_);
  // Автозапуск: checkable-пункт; состояние — наличие Startup-ярлыка.
  AppendMenuW(menu,
              MF_STRING | (exiting_ ? MF_GRAYED : 0) |
                  (IsAutostartEnabled() ? MF_CHECKED : 0),
              tray::kMenuAutostart,
              strings::Get(strings::Str::MenuAutostart, lang_));
  add(tray::kMenuSettings, strings::Str::MenuSettings, CanOpenSettings());
  separator();

  const std::wstring dataDir = Widen(stateInfo_.effectiveDataDir);
  const std::wstring logPath = LogFilePath();
  const bool dataFolderAvailable =
      !exiting_ && stateInfo_.hasEffectiveDataDir && !dataDir.empty() &&
      DirExists(dataDir);
  const bool logAvailable = !exiting_ && !logPath.empty() && FileExists(logPath);
  add(tray::kMenuOpenDataFolder, strings::Str::MenuOpenDataFolder,
      dataFolderAvailable);
  add(tray::kMenuOpenBackup, strings::Str::MenuOpenBackup, CanOpenBackup());
  add(tray::kMenuOpenLog, strings::Str::MenuOpenLog, logAvailable);

  if (stateInfo_.hasHasCredentials && stateInfo_.hasCredentials) {
    separator();
    add(tray::kMenuFirstRun, strings::Str::MenuFirstRun, CanFirstRun());
  }
  separator();
  add(tray::kMenuExit, strings::Str::MenuExit, !exiting_);

  UINT defaultItem = tray::kMenuExit;
  if (CanOpen()) {
    defaultItem = tray::kMenuOpenApp;
  } else if (CanStart()) {
    defaultItem = tray::kMenuStart;
  } else if (CanRestart()) {
    defaultItem = tray::kMenuRestart;
  }
  SetMenuDefaultItem(menu, defaultItem, FALSE);
  return menu;
}

void TrayApp::ShowMenu() {
  if (exiting_ || dialogOpen_ || hwnd_ == nullptr) return;
  HMENU menu = BuildMenu();
  if (menu == nullptr) return;
  SetForegroundWindow(hwnd_);
  POINT cursor{};
  GetCursorPos(&cursor);
  TrackPopupMenuEx(menu, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, cursor.x, cursor.y,
                   hwnd_, nullptr);
  // Документированный способ закрыть меню при клике вне него.
  PostMessageW(hwnd_, WM_NULL, 0, 0);
  DestroyMenu(menu);
}

void TrayApp::OnMenuCommand(UINT id) {
  if (exiting_ || dialogOpen_) return;
  switch (id) {
    case tray::kMenuOpenApp:
      RequestOpen();
      break;
    case tray::kMenuOpenConnect:
      if (CanOpen()) SendOpenTarget("connect", false, true);
      break;
    case tray::kMenuStart:
      UserStart();
      break;
    case tray::kMenuStop:
      UserStop();
      break;
    case tray::kMenuRestart:
      UserRestart();
      break;
    case tray::kMenuAllowLan:
      AllowLanFromMenu();
      break;
    case tray::kMenuOpenDataFolder:
      OpenDataFolder();
      break;
    case tray::kMenuOpenLog:
      OpenServerLog();
      break;
    case tray::kMenuOpenBackup:
      OpenBackupFolder();
      break;
    case tray::kMenuBackup:
      StartBackup();
      break;
    case tray::kMenuRestore:
      StartRestore();
      break;
    case tray::kMenuSettings:
      RequestSettings();
      break;
    case tray::kMenuFirstRun:
      RequestCredentials(true);
      break;
    case tray::kMenuAutostart:
      ToggleAutostart();
      break;
    case tray::kMenuExit:
      BeginExit(true);
      break;
    default:
      break;
  }
}

std::wstring TrayApp::LogFilePath() const {
  if (!stateInfo_.hasEffectiveDataDir || stateInfo_.effectiveDataDir.empty()) {
    return std::wstring();
  }
  return JoinPath(JoinPath(Widen(stateInfo_.effectiveDataDir), L"logs"),
                  L"server.log");
}

void TrayApp::OpenDataFolder() {
  if (stateInfo_.effectiveDataDir.empty()) return;
  const std::wstring dir = Widen(stateInfo_.effectiveDataDir);
  const HINSTANCE result =
      ShellExecuteW(nullptr, L"open", dir.c_str(), nullptr, nullptr,
                    SW_SHOWNORMAL);
  if (reinterpret_cast<INT_PTR>(result) <= 32) {
    ShowErrorBox(strings::Get(strings::Str::OpenDataFolderFailed, lang_));
  }
}

void TrayApp::OpenServerLog() {
  const std::wstring path = LogFilePath();
  if (path.empty() || !FileExists(path)) return;
  const HINSTANCE result =
      ShellExecuteW(nullptr, L"open", path.c_str(), nullptr, nullptr,
                    SW_SHOWNORMAL);
  if (reinterpret_cast<INT_PTR>(result) <= 32) {
    ShowErrorBox(strings::Get(strings::Str::OpenLogFailed, lang_));
  }
}

void TrayApp::OpenBackupFolder() {
  if (!CanOpenBackup()) return;
  const std::wstring dir = Widen(stateInfo_.effectiveBackupDir);
  const HINSTANCE result =
      ShellExecuteW(nullptr, L"open", dir.c_str(), nullptr, nullptr,
                    SW_SHOWNORMAL);
  if (reinterpret_cast<INT_PTR>(result) <= 32) {
    LogTray(L"не удалось открыть папку бэкапов: " + dir);
    ShowErrorBox(strings::Get(strings::Str::OpenBackupFailed, lang_));
  }
}

void TrayApp::RequestSettings() {
  if (!CanOpenSettings()) return;
  LogTray(L"запрос настроек (getSettings)");
  SendCommand("getSettings", PendingKind::GetSettings, kSettingsTimeoutMs,
              false, true);
}

void TrayApp::SetSettingsBusy(bool busy, const std::wstring& status) {
  settingsBusy_ = busy;
  if (settingsHwnd_ == nullptr) return;
  if (!status.empty()) {
    SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS, status.c_str());
  }
  UpdateSettingsDialog();
}

void TrayApp::FillSettingsControls() {
  if (settingsHwnd_ == nullptr) return;
  const int portSetting =
      settingsInfo_.hasPortSetting ? settingsInfo_.portSetting
                                   : stateInfo_.portSetting;
  const bool autoMode = portSetting == 0;
  CheckRadioButton(settingsHwnd_, IDC_SET_PORT_AUTO, IDC_SET_PORT_FIXED,
                   autoMode ? IDC_SET_PORT_AUTO : IDC_SET_PORT_FIXED);
  const int effectivePort =
      settingsInfo_.hasPort && settingsInfo_.port > 0
          ? settingsInfo_.port
          : (stateInfo_.hasPort && stateInfo_.port > 0 ? stateInfo_.port : 0);
  const std::wstring editText =
      autoMode ? (effectivePort > 0 ? std::to_wstring(effectivePort)
                                    : std::wstring(L"3000"))
               : std::to_wstring(portSetting);
  SetDlgItemTextW(settingsHwnd_, IDC_SET_PORT_EDIT, editText.c_str());
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_PORT_EDIT),
               (!autoMode && !settingsBusy_) ? TRUE : FALSE);
  // Селектор языка всегда отражает текущее сохранённое значение: так же
  // откатывается выбор при ошибке setLanguage.
  SendDlgItemMessageW(settingsHwnd_, IDC_SET_LANGUAGE, CB_SETCURSEL,
                      static_cast<WPARAM>(CurrentLanguageChoice()), 0);
  UpdateSettingsDialog();
}

void TrayApp::UpdateSettingsDialog() {
  if (settingsHwnd_ == nullptr) return;
  const int effectivePort =
      stateInfo_.hasPort && stateInfo_.port > 0
          ? stateInfo_.port
          : (settingsInfo_.hasPort ? settingsInfo_.port : 0);
  std::wstring current = strings::Get(strings::Str::SettingsCurrentPort, lang_);
  current += L" ";
  current += effectivePort > 0 ? std::to_wstring(effectivePort) : L"—";
  SetDlgItemTextW(settingsHwnd_, IDC_SET_CURRENT, current.c_str());

  const std::wstring dataDir =
      EffectiveDataDirText(stateInfo_, settingsInfo_);
  const std::wstring backupDir =
      EffectiveBackupDirText(stateInfo_, settingsInfo_);
  SetDlgItemTextW(settingsHwnd_, IDC_SET_DATA_DIR, dataDir.c_str());
  SetDlgItemTextW(settingsHwnd_, IDC_SET_BACKUP_DIR, backupDir.c_str());

  const bool editable = agentReady_ && !exiting_ && !settingsBusy_;
  const bool fixedMode =
      IsDlgButtonChecked(settingsHwnd_, IDC_SET_PORT_FIXED) == BST_CHECKED;
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_AUTOSTART),
               editable ? TRUE : FALSE);
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_PORT_AUTO),
               editable ? TRUE : FALSE);
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_PORT_FIXED),
               editable ? TRUE : FALSE);
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_PORT_EDIT),
               (editable && fixedMode) ? TRUE : FALSE);
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_APPLY),
               editable ? TRUE : FALSE);
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_LANGUAGE),
               editable ? TRUE : FALSE);
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_LAN),
               editable ? TRUE : FALSE);
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_MOVE),
               (editable && dataDir != L"—" && !dataDir.empty()) ? TRUE
                                                                : FALSE);
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_OPEN_DATA),
               (dataDir != L"—" && DirExists(dataDir)) ? TRUE : FALSE);
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_OPEN_BACKUP),
               (backupDir != L"—" && DirExists(backupDir)) ? TRUE : FALSE);
  EnableWindow(GetDlgItem(settingsHwnd_, IDC_SET_CLOSE),
               settingsBusy_ ? FALSE : TRUE);
}

language::Choice TrayApp::CurrentLanguageChoice() const {
  language::Choice choice = language::Choice::Auto;
  if (settingsInfo_.hasLanguage) {
    if (language::ParseChoice(Widen(settingsInfo_.language), &choice)) {
      return choice;
    }
  }
  if (!language::ParseChoice(Widen(languageSetting_), &choice)) {
    choice = language::Choice::Auto;
  }
  return choice;
}

void TrayApp::ApplySettingsDialogLanguage() {
  if (settingsHwnd_ == nullptr) return;
  const HWND hwnd = settingsHwnd_;
  SetWindowTextW(hwnd, strings::Get(strings::Str::SettingsTitle, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_AUTOSTART,
                  strings::Get(strings::Str::MenuAutostart, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_LANGUAGE_LABEL,
                  strings::Get(strings::Str::SettingsLanguageLabel, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_PORT_GROUP,
                  strings::Get(strings::Str::SettingsPortGroup, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_PORT_AUTO,
                  strings::Get(strings::Str::SettingsPortAuto, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_PORT_FIXED,
                  strings::Get(strings::Str::SettingsPortFixed, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_DATA_LABEL,
                  strings::Get(strings::Str::SettingsDataLabel, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_BACKUP_LABEL,
                  strings::Get(strings::Str::SettingsBackupLabel, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_MOVE,
                  strings::Get(strings::Str::SettingsMoveData, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_OPEN_DATA,
                  strings::Get(strings::Str::MenuOpenDataFolder, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_OPEN_BACKUP,
                  strings::Get(strings::Str::MenuOpenBackup, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_LAN,
                  strings::Get(strings::Str::MenuAllowLan, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_APPLY,
                  strings::Get(strings::Str::SettingsApply, lang_));
  SetDlgItemTextW(hwnd, IDC_SET_CLOSE,
                  strings::Get(strings::Str::FirstRunClose, lang_));
  // Пункты комбобокса зависят от языка («Системный…»/«System…»); English и
  // Русский — самоназвания. Выбор сохраняем по значению, а не по индексу.
  const HWND combo = GetDlgItem(hwnd, IDC_SET_LANGUAGE);
  if (combo != nullptr) {
    SendMessageW(combo, CB_RESETCONTENT, 0, 0);
    SendMessageW(combo, CB_ADDSTRING, 0,
                 reinterpret_cast<LPARAM>(
                     strings::Get(strings::Str::SettingsLanguageAuto, lang_)));
    SendMessageW(combo, CB_ADDSTRING, 0,
                 reinterpret_cast<LPARAM>(
                     strings::Get(strings::Str::SettingsLanguageEnglish, lang_)));
    SendMessageW(combo, CB_ADDSTRING, 0,
                 reinterpret_cast<LPARAM>(
                     strings::Get(strings::Str::SettingsLanguageRussian, lang_)));
    SendMessageW(combo, CB_SETCURSEL,
                 static_cast<WPARAM>(CurrentLanguageChoice()), 0);
  }
}

void TrayApp::OnSettingsLanguageChanged() {
  if (settingsHwnd_ == nullptr || settingsBusy_ || !agentReady_) return;
  const LRESULT selected =
      SendDlgItemMessageW(settingsHwnd_, IDC_SET_LANGUAGE, CB_GETCURSEL, 0, 0);
  language::Choice requested = language::Choice::Auto;
  if (selected == 1) {
    requested = language::Choice::En;
  } else if (selected == 2) {
    requested = language::Choice::Ru;
  }
  if (requested == CurrentLanguageChoice()) return;
  languageRequested_ = Narrow(language::ChoiceValue(requested));
  LogTray(L"язык: запрос setLanguage " + Widen(languageRequested_));
  SetSettingsBusy(true,
                  strings::Get(strings::Str::SettingsLanguageApplying, lang_));
  std::vector<std::pair<std::string, JsonValue>> fields;
  fields.emplace_back("language", JsonValue::MakeString(languageRequested_));
  SendCommand("setLanguage", PendingKind::SetLanguage, kSetLanguageTimeoutMs,
              false, true, fields);
}

void TrayApp::OnSettingsAutostartClicked() {
  if (settingsHwnd_ == nullptr || settingsBusy_) return;
  const bool desired =
      IsDlgButtonChecked(settingsHwnd_, IDC_SET_AUTOSTART) == BST_CHECKED;
  std::wstring error;
  if (!SetAutostartEnabled(desired, &error)) {
    LogTray(L"автозапуск из параметров: ошибка: " + error);
    const std::wstring text =
        std::wstring(strings::Get(strings::Str::FirstRunAutostartFailed,
                                  lang_)) +
        L"\n" + error;
    MessageBoxW(settingsHwnd_, text.c_str(),
                strings::Get(strings::Str::AppName, lang_),
                MB_OK | MB_ICONERROR);
    CheckDlgButton(settingsHwnd_, IDC_SET_AUTOSTART,
                   desired ? BST_UNCHECKED : BST_CHECKED);
    SetDlgItemTextW(
        settingsHwnd_, IDC_SET_STATUS,
        strings::Get(strings::Str::FirstRunAutostartFailed, lang_));
  } else {
    LogTray(desired ? L"автозапуск включён (параметры)"
                    : L"автозапуск выключен (параметры)");
    SetDlgItemTextW(
        settingsHwnd_, IDC_SET_STATUS,
        strings::Get(desired ? strings::Str::FirstRunAutostartOn
                             : strings::Str::FirstRunAutostartOff,
                     lang_));
  }
  UpdateSettingsDialog();
}

void TrayApp::OnSettingsApplyPort() {
  if (settingsHwnd_ == nullptr || settingsBusy_) return;
  const bool autoMode =
      IsDlgButtonChecked(settingsHwnd_, IDC_SET_PORT_AUTO) == BST_CHECKED;
  int port = 0;
  if (!autoMode) {
    const std::wstring raw = TrimText(GetDlgText(settingsHwnd_, IDC_SET_PORT_EDIT), 32);
    bool digits = !raw.empty() && raw.size() <= 5;
    for (wchar_t c : raw) {
      if (c < L'0' || c > L'9') {
        digits = false;
        break;
      }
    }
    if (digits) {
      for (wchar_t c : raw) port = port * 10 + static_cast<int>(c - L'0');
    }
    if (!digits || port < 1 || port > 65535) {
      SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS,
                      strings::Get(strings::Str::SettingsPortInvalid, lang_));
      MessageBoxW(settingsHwnd_,
                  strings::Get(strings::Str::SettingsPortInvalid, lang_),
                  strings::Get(strings::Str::SettingsTitle, lang_),
                  MB_OK | MB_ICONWARNING);
      SetFocus(GetDlgItem(settingsHwnd_, IDC_SET_PORT_EDIT));
      return;
    }
  }
  const int currentSetting =
      settingsInfo_.hasPortSetting ? settingsInfo_.portSetting
                                   : stateInfo_.portSetting;
  if (port == currentSetting) {
    SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS,
                    strings::Get(strings::Str::SettingsPortUnchanged, lang_));
    return;
  }
  SetSettingsBusy(true,
                  strings::Get(strings::Str::SettingsApplyingPort, lang_));
  std::vector<std::pair<std::string, JsonValue>> fields;
  fields.emplace_back("port", JsonValue::MakeInt(port));
  SendCommand("setPort", PendingKind::SetPort, kSetPortTimeoutMs, false, true,
              fields);
}

void TrayApp::OnSettingsMoveData() {
  if (settingsHwnd_ == nullptr || settingsBusy_) return;
  const std::wstring current =
      EffectiveDataDirText(stateInfo_, settingsInfo_);
  if (current.empty() || current == L"—") {
    SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS,
                    strings::Get(strings::Str::SettingsDataDirMissing, lang_));
    ShowErrorBox(strings::Get(strings::Str::SettingsDataDirMissing, lang_));
    return;
  }
  std::wstring target;
  std::wstring error;
  const std::wstring initial = DirName(current);
  // Только для Windows-smoke (DCS_TRAY_TEST_HOOK=1): позволяет обойти
  // нативный folder picker и проверить остальной сценарий moveData.
  if (testHookEnabled_) target = ReadEnvValue(L"DCS_TRAY_TEST_MOVE_TARGET");
  if (target.empty() &&
      !PickFolder(settingsHwnd_, initial,
                  strings::Get(strings::Str::MoveDataPickerTitle, lang_),
                  &target, &error)) {
    if (!error.empty()) {
      LogTray(L"выбор папки данных: " + error);
      ShowErrorBox(std::wstring(strings::Get(strings::Str::PickerError, lang_)) +
                   L"\n" + error);
    }
    return;
  }
  if (target.empty()) return;
  if (NormalizePathForCompare(target) == NormalizePathForCompare(current)) {
    SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS,
                    strings::Get(strings::Str::MoveDataSameFolder, lang_));
    MessageBoxW(settingsHwnd_,
                strings::Get(strings::Str::MoveDataSameFolder, lang_),
                strings::Get(strings::Str::MoveDataProgressTitle, lang_),
                MB_OK | MB_ICONINFORMATION);
    return;
  }
  if (!IsLocalFixedFolder(target)) {
    SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS,
                    strings::Get(strings::Str::MoveDataInvalidFolder, lang_));
    MessageBoxW(settingsHwnd_,
                strings::Get(strings::Str::MoveDataInvalidFolder, lang_),
                strings::Get(strings::Str::MoveDataProgressTitle, lang_),
                MB_OK | MB_ICONWARNING);
    return;
  }
  const std::wstring confirm =
      std::wstring(strings::Get(strings::Str::MoveDataConfirmPrefix, lang_)) +
      target +
      strings::Get(strings::Str::MoveDataConfirmSuffix, lang_);
  if (MessageBoxW(settingsHwnd_, confirm.c_str(),
                  strings::Get(strings::Str::MoveDataConfirmTitle, lang_),
                  MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON1) != IDYES) {
    return;
  }
  SetSettingsBusy(true, strings::Get(strings::Str::PhasePreflight, lang_));
  std::vector<std::pair<std::string, JsonValue>> fields;
  fields.emplace_back("path", JsonValue::MakeString(Narrow(target)));
  SendCommand("moveData", PendingKind::MoveData, kMoveDataTimeoutMs, false,
              true, fields);
}

void TrayApp::OnSettingsLan() {
  if (settingsHwnd_ == nullptr || settingsBusy_) return;
  AllowLanFromMenu();
  if (settingsHwnd_ != nullptr) {
    SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS,
                    strings::Get(strings::Str::SettingsStatusReady, lang_));
    UpdateSettingsDialog();
  }
}

void TrayApp::ShowSettingsDialog() {
  if (hwnd_ == nullptr || dialogOpen_) return;
  settingsBusy_ = false;
  dialogOpen_ = true;
  DialogBoxParamW(instance_, MAKEINTRESOURCEW(IDD_SETTINGS), hwnd_,
                  &TrayApp::SettingsDialogProc,
                  reinterpret_cast<LPARAM>(this));
  settingsHwnd_ = nullptr;
  dialogOpen_ = false;
  settingsBusy_ = false;
  UpdateUi();
}

INT_PTR CALLBACK TrayApp::SettingsDialogProc(HWND hwnd, UINT message,
                                             WPARAM wParam, LPARAM lParam) {
  TrayApp* app = nullptr;
  if (message == WM_INITDIALOG) {
    app = reinterpret_cast<TrayApp*>(lParam);
    SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(app));
    if (app != nullptr) app->settingsHwnd_ = hwnd;
  } else {
    app = reinterpret_cast<TrayApp*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
  }
  if (app == nullptr) return FALSE;
  return app->HandleSettingsDialog(hwnd, message, wParam, lParam);
}

INT_PTR TrayApp::HandleSettingsDialog(HWND hwnd, UINT message, WPARAM wParam,
                                      LPARAM lParam) {
  (void)lParam;
  switch (message) {
    case WM_INITDIALOG: {
      CenterDialogOnScreen(hwnd);
      ApplySettingsDialogLanguage();
      SetDlgItemTextW(hwnd, IDC_SET_STATUS,
                      strings::Get(strings::Str::SettingsStatusReady, lang_));
      SendDlgItemMessageW(hwnd, IDC_SET_PORT_EDIT, EM_SETLIMITTEXT, 5, 0);
      CheckDlgButton(hwnd, IDC_SET_AUTOSTART,
                     IsAutostartEnabled() ? BST_CHECKED : BST_UNCHECKED);
      FillSettingsControls();
      const bool fixedMode =
          IsDlgButtonChecked(hwnd, IDC_SET_PORT_FIXED) == BST_CHECKED;
      SetFocus(GetDlgItem(hwnd, fixedMode ? IDC_SET_PORT_EDIT
                                          : IDC_SET_CLOSE));
      return FALSE;
    }
    case WM_COMMAND: {
      const UINT id = LOWORD(wParam);
      const UINT code = HIWORD(wParam);
      switch (id) {
        case IDC_SET_LANGUAGE:
          if (code == CBN_SELCHANGE) OnSettingsLanguageChanged();
          return TRUE;
        case IDC_SET_AUTOSTART:
          if (code == BN_CLICKED) OnSettingsAutostartClicked();
          return TRUE;
        case IDC_SET_PORT_AUTO:
        case IDC_SET_PORT_FIXED: {
          if (code == BN_CLICKED) {
            if (id == IDC_SET_PORT_FIXED) {
              const std::wstring text = GetDlgText(hwnd, IDC_SET_PORT_EDIT);
              if (TrimText(text, 16).empty()) {
                const int effectivePort =
                    stateInfo_.hasPort && stateInfo_.port > 0
                        ? stateInfo_.port
                        : 3000;
                SetDlgItemTextW(hwnd, IDC_SET_PORT_EDIT,
                                std::to_wstring(effectivePort).c_str());
              }
            }
            UpdateSettingsDialog();
          }
          return TRUE;
        }
        case IDC_SET_APPLY:
          if (code == BN_CLICKED) OnSettingsApplyPort();
          return TRUE;
        case IDC_SET_MOVE:
          if (code == BN_CLICKED) OnSettingsMoveData();
          return TRUE;
        case IDC_SET_OPEN_DATA:
          if (code == BN_CLICKED) OpenDataFolder();
          return TRUE;
        case IDC_SET_OPEN_BACKUP:
          if (code == BN_CLICKED) OpenBackupFolder();
          return TRUE;
        case IDC_SET_LAN:
          if (code == BN_CLICKED) OnSettingsLan();
          return TRUE;
        case IDC_SET_CLOSE:
        case IDCANCEL:
          if (settingsBusy_) return TRUE;
          EndDialog(hwnd, IDOK);
          return TRUE;
        default:
          break;
      }
      break;
    }
    case WM_CLOSE:
      if (settingsBusy_) return TRUE;
      EndDialog(hwnd, IDCANCEL);
      return TRUE;
    case WM_DESTROY:
      if (settingsHwnd_ == hwnd) settingsHwnd_ = nullptr;
      return TRUE;
    default:
      break;
  }
  return FALSE;
}

std::wstring TrayApp::OperationPhaseText(const proto::OperationInfo& op) const {
  strings::Str key = strings::Str::PhasePreflight;
  if (op.phase == "stopping") {
    key = strings::Str::PhaseStopping;
  } else if (op.phase == "stopped") {
    key = strings::Str::PhaseStopped;
  } else if (op.phase == "archiving") {
    key = strings::Str::PhaseArchiving;
  } else if (op.phase == "backing_up") {
    key = strings::Str::PhaseBackingUp;
  } else if (op.phase == "restoring") {
    key = strings::Str::PhaseRestoring;
  } else if (op.phase == "copying") {
    key = strings::Str::PhaseCopying;
  } else if (op.phase == "verifying") {
    key = strings::Str::PhaseVerifying;
  } else if (op.phase == "switching") {
    key = strings::Str::PhaseSwitching;
  } else if (op.phase == "starting") {
    key = strings::Str::PhaseStarting;
  } else if (op.phase == "health") {
    key = strings::Str::PhaseHealth;
  } else if (op.phase == "deleting") {
    key = strings::Str::PhaseDeleting;
  } else if (op.phase == "done") {
    key = strings::Str::PhaseDone;
  } else if (op.phase == "failed") {
    key = strings::Str::PhaseFailed;
  } else if (op.phase == "rollback") {
    key = strings::Str::PhaseRollback;
  }
  return strings::Get(key, lang_);
}

void TrayApp::HandleRecoveryEvent(const proto::OperationInfo& op) {
  if (exiting_) return;
  const std::wstring title =
      strings::Get(strings::Str::RecoveryTitle, lang_);
  if (op.phase == "done") {
    std::wstring text;
    if (op.hasActiveDataDir && !op.activeDataDir.empty()) {
      text = std::wstring(
                 strings::Get(strings::Str::RecoveryDonePrefix, lang_)) +
             Widen(op.activeDataDir);
    } else {
      text = strings::Get(strings::Str::RecoveryDone, lang_);
    }
    if (op.hasCleanupPending && op.cleanupPending &&
        !op.remainingOldPaths.empty()) {
      text += L"\n\n";
      text += strings::Get(strings::Str::RecoveryCleanupPrefix, lang_);
      text += JoinPathLines(op.remainingOldPaths);
      text += L"\n";
      text += strings::Get(strings::Str::RecoveryCleanupHint, lang_);
    }
    LogTray(L"recovery: " + text);
    ShowBalloon(title, TrimText(text, 250), NIIF_INFO);
  } else if (op.phase == "rollback") {
    const std::wstring text =
        strings::Get(strings::Str::RecoveryRollback, lang_);
    LogTray(L"recovery: " + text);
    ShowBalloon(title, TrimText(text, 250), NIIF_INFO);
  } else if (op.phase == "failed") {
    const std::wstring error = ErrorTextFromCode(op.code, op.message);
    const std::wstring text =
        std::wstring(strings::Get(strings::Str::RecoveryFailedPrefix, lang_)) +
        error;
    LogTray(L"recovery: " + text);
    if (background_) {
      ShowBalloon(title, TrimText(text, 250), NIIF_ERROR);
    } else {
      ShowErrorBox(text);
    }
  }
}

void TrayApp::HandleOperationEvent(const proto::OperationInfo& op) {
  if (op.hasRecovery && op.recovery) {
    HandleRecoveryEvent(op);
    return;
  }
  if (op.operation == "moveData" && settingsHwnd_ != nullptr && settingsBusy_) {
    std::wstring text = OperationPhaseText(op);
    if (op.phase == "failed" && op.hasCode) {
      text += L"\n" + ErrorTextFromCode(op.code, op.message);
    }
    SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS, text.c_str());
    return;
  }
  if ((op.operation == "backup" || op.operation == "restore") &&
      progressHwnd_ != nullptr && !progressDone_) {
    std::wstring text = OperationPhaseText(op);
    if (op.phase == "failed" && op.hasCode) {
      text += L"\n" + ErrorTextFromCode(op.code, op.message);
    }
    progressText_ = text;
    UpdateProgressDialog();
    return;
  }
  if (op.phase == "failed" && !exiting_) {
    ShowErrorTransition(ErrorTextFromCode(op.code, op.message));
  }
}

void TrayApp::ShowProgressDialog(const std::wstring& title,
                                 const std::wstring& initialText) {
  if (hwnd_ == nullptr || dialogOpen_) return;
  progressTitle_ = title;
  progressText_ = initialText;
  progressDone_ = false;
  progressFailed_ = false;
  dialogOpen_ = true;
  DialogBoxParamW(instance_, MAKEINTRESOURCEW(IDD_PROGRESS), hwnd_,
                  &TrayApp::ProgressDialogProc,
                  reinterpret_cast<LPARAM>(this));
  progressHwnd_ = nullptr;
  dialogOpen_ = false;
  progressDone_ = false;
  progressFailed_ = false;
  UpdateUi();
}

void TrayApp::UpdateProgressDialog() {
  if (progressHwnd_ == nullptr) return;
  SetWindowTextW(progressHwnd_, progressTitle_.c_str());
  SetDlgItemTextW(progressHwnd_, IDC_PROGRESS_TEXT, progressText_.c_str());
  const HWND close = GetDlgItem(progressHwnd_, IDC_PROGRESS_CLOSE);
  if (close != nullptr) {
    EnableWindow(close, progressDone_ ? TRUE : FALSE);
    if (progressDone_) SetFocus(close);
  }
}

INT_PTR CALLBACK TrayApp::ProgressDialogProc(HWND hwnd, UINT message,
                                             WPARAM wParam, LPARAM lParam) {
  TrayApp* app = nullptr;
  if (message == WM_INITDIALOG) {
    app = reinterpret_cast<TrayApp*>(lParam);
    SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(app));
    if (app != nullptr) app->progressHwnd_ = hwnd;
  } else {
    app = reinterpret_cast<TrayApp*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
  }
  if (app == nullptr) return FALSE;
  return app->HandleProgressDialog(hwnd, message, wParam, lParam);
}

INT_PTR TrayApp::HandleProgressDialog(HWND hwnd, UINT message, WPARAM wParam,
                                      LPARAM lParam) {
  (void)lParam;
  switch (message) {
    case WM_INITDIALOG: {
      CenterDialogOnScreen(hwnd);
      SetWindowTextW(hwnd, progressTitle_.c_str());
      SetDlgItemTextW(hwnd, IDC_PROGRESS_TEXT, progressText_.c_str());
      SetDlgItemTextW(hwnd, IDC_PROGRESS_CLOSE,
                      strings::Get(strings::Str::FirstRunClose, lang_));
      const HWND close = GetDlgItem(hwnd, IDC_PROGRESS_CLOSE);
      if (close != nullptr) EnableWindow(close, progressDone_ ? TRUE : FALSE);
      return TRUE;
    }
    case WM_COMMAND: {
      const UINT id = LOWORD(wParam);
      if (id == IDC_PROGRESS_CLOSE || id == IDCANCEL) {
        if (progressDone_) EndDialog(hwnd, IDOK);
        return TRUE;
      }
      break;
    }
    case WM_CLOSE:
      if (progressDone_) EndDialog(hwnd, IDCANCEL);
      return TRUE;
    case WM_DESTROY:
      if (progressHwnd_ == hwnd) progressHwnd_ = nullptr;
      return TRUE;
    default:
      break;
  }
  return FALSE;
}

void TrayApp::StartBackup() {
  if (!CanBackup()) return;
  if (!stateInfo_.hasEffectiveBackupDir ||
      stateInfo_.effectiveBackupDir.empty()) {
    ShowErrorBox(strings::Get(strings::Str::BackupDirMissing, lang_));
    return;
  }
  if (MessageBoxW(hwnd_, strings::Get(strings::Str::BackupConfirm, lang_),
                  strings::Get(strings::Str::BackupConfirmTitle, lang_),
                  MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON1) != IDYES) {
    return;
  }
  progressTitle_ = strings::Get(strings::Str::BackupProgressTitle, lang_);
  progressText_ = strings::Get(strings::Str::BackupStarting, lang_);
  progressDone_ = false;
  progressFailed_ = false;
  const long long id = SendCommand("backup", PendingKind::Backup,
                                   kBackupTimeoutMs, false, true);
  if (id == 0) return;
  ShowProgressDialog(progressTitle_, progressText_);
}

void TrayApp::StartRestore() {
  if (!CanRestore()) return;
  const std::wstring initial =
      stateInfo_.hasEffectiveBackupDir ? Widen(stateInfo_.effectiveBackupDir)
                                       : std::wstring();
  std::wstring path;
  std::wstring error;
  // Только для Windows-smoke (DCS_TRAY_TEST_HOOK=1): обход нативного выбора
  // файла; сам диалог restore/подтверждение/прогресс проверяются целиком.
  if (testHookEnabled_) path = ReadEnvValue(L"DCS_TRAY_TEST_RESTORE_PATH");
  if (path.empty() &&
      !PickBackupFile(hwnd_, initial,
                      strings::Get(strings::Str::RestorePickerTitle, lang_),
                      strings::Get(strings::Str::RestoreFilter, lang_), &path,
                      &error)) {
    if (!error.empty()) {
      LogTray(L"выбор архива восстановления: " + error);
      ShowErrorBox(std::wstring(strings::Get(strings::Str::PickerError, lang_)) +
                   L"\n" + error);
    }
    return;
  }
  if (path.empty()) return;
  const std::wstring confirm =
      std::wstring(strings::Get(strings::Str::RestoreConfirmPrefix, lang_)) +
      path + strings::Get(strings::Str::RestoreConfirmSuffix, lang_);
  if (MessageBoxW(hwnd_, confirm.c_str(),
                  strings::Get(strings::Str::RestoreConfirmTitle, lang_),
                  MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON1) != IDYES) {
    return;
  }
  progressTitle_ = strings::Get(strings::Str::RestoreProgressTitle, lang_);
  progressText_ = strings::Get(strings::Str::RestoreStarting, lang_);
  progressDone_ = false;
  progressFailed_ = false;
  std::vector<std::pair<std::string, JsonValue>> fields;
  fields.emplace_back("path", JsonValue::MakeString(Narrow(path)));
  const long long id = SendCommand("restore", PendingKind::Restore,
                                   kRestoreTimeoutMs, false, true, fields);
  if (id == 0) return;
  ShowProgressDialog(progressTitle_, progressText_);
}

void TrayApp::CloseModalDialogs() {
  if (dialogHwnd_ != nullptr) EndDialog(dialogHwnd_, IDCANCEL);
  if (settingsHwnd_ != nullptr) EndDialog(settingsHwnd_, IDCANCEL);
  if (progressHwnd_ != nullptr) EndDialog(progressHwnd_, IDCANCEL);
}

void TrayApp::AllowLanFromMenu() {
  if (exiting_) return;
  LogTray(L"LAN: запрос из меню трея");
  const int code =
      cli::RunLan(cli::LanMode::Allow, paths_.appDir, false, lang_);
  LogTray(L"LAN: результат " + std::to_wstring(code));
  switch (code) {
    case cli::kLanOk:
      ShowInfoBox(strings::Get(strings::Str::LanSuccessAllow, lang_));
      break;
    case cli::kLanUacCancelled:
      ShowWarningBox(strings::Get(strings::Str::LanCancelled, lang_));
      break;
    case cli::kLanNodeMissing:
      ShowErrorBox(strings::Get(strings::Str::LanNodeMissing, lang_));
      break;
    default:
      ShowErrorBox(strings::Get(strings::Str::LanFailed, lang_));
      break;
  }
}

bool TrayApp::LaunchAgentIfNeeded(bool userInitiated) {
  if (agentAlive_) return true;
  if (agentLaunching_) return true;
  launchUserInitiated_ = userInitiated;
  // Новая попытка запуска: прошлые локальные ошибки и «висящие» команды
  // больше не актуальны.
  localErrorActive_ = false;
  localErrorCode_.clear();
  localErrorText_.clear();
  cmdErrorActive_ = false;
  cmdErrorText_.clear();
  errorAlreadyShown_ = false;
  pending_.clear();
  operationActive_ = false;
  operation_ = proto::OperationInfo();
  state_ = proto::AgentState::Unknown;
  stateInfo_ = proto::StateInfo();
  helloReceived_ = false;
  helloAt_ = 0;
  statusSent_ = false;
  launchDeadline_ = 0;

  LogTray(L"запуск скрытого агента (userInitiated=" +
          std::wstring(userInitiated ? L"true" : L"false") + L")");
  AgentLaunchError error;
  if (!agent_.Start(paths_, hwnd_, tray::kMsgAgentLines, tray::kMsgAgentEof,
                    &error)) {
    HandleLaunchFailure(error, userInitiated);
    return false;
  }
  agentAlive_ = true;
  agentLaunching_ = true;
  agentReady_ = false;
  launchDeadline_ = Now() + kAgentHelloTimeoutMs;
  UpdateUi();
  return true;
}

void TrayApp::HandleLaunchFailure(const AgentLaunchError& error,
                                  bool userInitiated) {
  agentAlive_ = false;
  agentLaunching_ = false;
  agentReady_ = false;
  pending_.clear();
  launchDeadline_ = 0;
  launchIntent_ = ReadyAction::None;
  wantOpen_ = false;
  wantOpenSource_ = OpenSource::None;
  startupNotFinished_ = false;
  operationActive_ = false;
  state_ = proto::AgentState::Unknown;
  stateInfo_ = proto::StateInfo();

  std::wstring text;
  switch (error.status) {
    case AgentLaunchStatus::NodeMissing:
      localErrorCode_ = "agent_missing";
      text = std::wstring(strings::Get(strings::Str::AgentMissingNode, lang_)) +
             L": " + error.detail + L"\n" +
             strings::Get(strings::Str::AgentMissingHint, lang_);
      break;
    case AgentLaunchStatus::LauncherMissing:
      localErrorCode_ = "agent_missing";
      text =
          std::wstring(strings::Get(strings::Str::AgentMissingLauncher, lang_)) +
          L": " + error.detail + L"\n" +
          strings::Get(strings::Str::AgentMissingHint, lang_);
      break;
    case AgentLaunchStatus::CreateProcessFailed:
    case AgentLaunchStatus::JobFailed:
    case AgentLaunchStatus::PipeFailed:
    case AgentLaunchStatus::LogFailed:
    case AgentLaunchStatus::ReaderFailed:
    default:
      localErrorCode_ = "agent_launch_failed";
      text = std::wstring(strings::Get(strings::Str::ErrorAgentLaunchFailed,
                                       lang_)) +
             L" (" + strings::Get(strings::Str::LabelCode, lang_) + L" " +
             std::to_wstring(error.winError) + L": " +
             WinErrorText(error.winError) + L").";
      if (!error.detail.empty()) text += L" " + error.detail;
      break;
  }
  localErrorActive_ = true;
  localErrorText_ = text;
  errorAlreadyShown_ = true;
  LogTray(L"не удалось запустить агента (" +
          Widen(localErrorCode_) + L"): " + text);
  UpdateUi();
  if (!userInitiated && background_) {
    ShowBalloon(strings::Get(strings::Str::NotifyAgentTitle, lang_),
                TrimText(text, 250), NIIF_ERROR | NIIF_RESPECT_QUIET_TIME);
  } else {
    ShowErrorBox(text);
  }
}

void TrayApp::HandleLaunchTimeout() {
  if (exiting_) {
    if (agentAlive_) agent_.Cleanup();
    agentAlive_ = false;
    agentLaunching_ = false;
    agentReady_ = false;
    FinalizeExit();
    return;
  }
  LogTray(L"агент не прислал hello/state за отведённое время");
  const bool interactive = launchUserInitiated_ || !background_;
  pending_.clear();
  if (agentAlive_) {
    agent_.Cleanup();
  }
  agentAlive_ = false;
  agentLaunching_ = false;
  agentReady_ = false;
  helloReceived_ = false;
  statusSent_ = false;
  launchDeadline_ = 0;
  launchIntent_ = ReadyAction::None;
  wantOpen_ = false;
  wantOpenSource_ = OpenSource::None;
  startupNotFinished_ = false;
  state_ = proto::AgentState::Unknown;
  stateInfo_ = proto::StateInfo();
  localErrorCode_ = "agent_timeout";
  localErrorText_ = std::wstring(
                        strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
                    L" (" + std::to_wstring(kAgentHelloTimeoutMs / 1000) + L" " +
                    strings::Get(strings::Str::LabelSeconds, lang_) + L"). " +
                    strings::Get(strings::Str::DetailsInTrayLog, lang_);
  localErrorActive_ = true;
  errorAlreadyShown_ = true;
  UpdateUi();
  if (interactive) {
    ShowErrorBox(localErrorText_);
  } else {
    ShowBalloon(strings::Get(strings::Str::NotifyAgentTitle, lang_),
                TrimText(localErrorText_, 250),
                NIIF_ERROR | NIIF_RESPECT_QUIET_TIME);
  }
}

void TrayApp::HandleAgentExited() {
  if (!agentAlive_ && agentLaunching_) return;
  const DWORD exitCode = agent_.ExitCode();
  const bool wasLaunching = agentLaunching_ && !agentReady_;
  bool hadUserPending = false;
  for (const Pending& pending : pending_) {
    if (pending.userInitiated) hadUserPending = true;
  }
  const bool interactive = exiting_ ? false
                                    : (hadUserPending || launchUserInitiated_ ||
                                       (!background_ && startupNotFinished_));
  LogTray(L"агент завершился: PID " + std::to_wstring(agent_.Pid()) +
          L", код " + std::to_wstring(exitCode) +
          (wasLaunching ? L" (до готовности)" : L""));
  pending_.clear();
  agent_.Cleanup();
  agentAlive_ = false;
  agentLaunching_ = false;
  agentReady_ = false;
  helloReceived_ = false;
  statusSent_ = false;
  launchDeadline_ = 0;
  operationActive_ = false;
  operation_ = proto::OperationInfo();
  state_ = proto::AgentState::Unknown;
  stateInfo_ = proto::StateInfo();
  wantOpen_ = false;
  wantOpenSource_ = OpenSource::None;
  startAfterStop_ = false;
  launchIntent_ = ReadyAction::None;
  startupNotFinished_ = false;
  launchUserInitiated_ = false;

  CloseModalDialogs();
  if (finalized_) return;
  if (exiting_) {
    FinalizeExit();
    return;
  }

  localErrorCode_ = "agent_exited";
  localErrorText_ =
      std::wstring(strings::Get(strings::Str::ErrorAgentExited, lang_)) +
      L" (" + strings::Get(strings::Str::LabelExitCode, lang_) + L" " +
      std::to_wstring(exitCode) + L"). " +
      strings::Get(strings::Str::AgentExitedHint, lang_);
  localErrorActive_ = true;
  errorAlreadyShown_ = true;
  UpdateUi();
  if (interactive) {
    ShowErrorBox(localErrorText_);
  } else {
    ShowBalloon(strings::Get(strings::Str::NotifyAgentTitle, lang_),
                TrimText(localErrorText_, 250),
                NIIF_ERROR | NIIF_RESPECT_QUIET_TIME);
  }
}

void TrayApp::ExecuteLaunchIntent() {
  const ReadyAction action = launchIntent_;
  launchIntent_ = ReadyAction::None;
  if (action == ReadyAction::None) {
    startupNotFinished_ = false;
    return;
  }
  const bool user = launchUserInitiated_;
  const bool autoStart = !user;

  if (action == ReadyAction::StartServer) {
    switch (state_) {
      case proto::AgentState::Running:
        if (wantOpen_) {
          SendOpenTarget("app", autoStart, user);
        } else {
          startupNotFinished_ = false;
        }
        break;
      case proto::AgentState::Stopped:
      case proto::AgentState::Error:
      case proto::AgentState::Unknown:
        SendStart(wantOpen_, autoStart, user);
        break;
      case proto::AgentState::Starting:
        // Ждём running; wantOpen_/wantOpenSource_ уже выставлены.
        break;
      case proto::AgentState::Stopping:
        startAfterStop_ = true;
        break;
      case proto::AgentState::Degraded:
        if (wantOpen_ && user) {
          SendOpenTarget("app", false, true);
        } else {
          // Автозапуск при degraded не открывает браузер: сначала пусть
          // пользователь увидит предупреждение в трее.
          wantOpen_ = false;
          wantOpenSource_ = OpenSource::None;
          startupNotFinished_ = false;
        }
        break;
    }
  } else if (action == ReadyAction::RestartServer) {
    SendRestart(autoStart, user);
  } else if (action == ReadyAction::OpenOrStart) {
    switch (state_) {
      case proto::AgentState::Running:
      case proto::AgentState::Degraded:
        SendOpenTarget("app", false, true);
        break;
      case proto::AgentState::Stopped:
      case proto::AgentState::Error:
      case proto::AgentState::Unknown:
        SendStart(true, false, true);
        break;
      case proto::AgentState::Starting:
        wantOpen_ = true;
        wantOpenSource_ = OpenSource::User;
        break;
      case proto::AgentState::Stopping:
        startAfterStop_ = true;
        wantOpen_ = true;
        wantOpenSource_ = OpenSource::User;
        break;
    }
  }
  if (!HasAutoStartPending() && state_ != proto::AgentState::Starting) {
    startupNotFinished_ = false;
  }
}

void TrayApp::MergeState(const proto::StateInfo& incoming) {
  if (incoming.hasState && incoming.state != state_) {
    stateInfo_.hasCode = false;
    stateInfo_.code.clear();
    stateInfo_.hasMessage = false;
    stateInfo_.message.clear();
    stateInfo_.hasReason = false;
    stateInfo_.reason.clear();
    stateInfo_.hasExitCode = false;
    stateInfo_.exitCode = 0;
  }
  if (incoming.hasState) {
    state_ = incoming.state;
    stateInfo_.state = incoming.state;
    stateInfo_.hasState = true;
  }
  if (incoming.hasPort) {
    stateInfo_.port = incoming.port;
    stateInfo_.hasPort = true;
  }
  if (incoming.hasPortSetting) {
    stateInfo_.portSetting = incoming.portSetting;
    stateInfo_.hasPortSetting = true;
  }
  if (incoming.hasVersion) {
    stateInfo_.version = incoming.version;
    stateInfo_.hasVersion = true;
  }
  if (incoming.hasUrl) {
    stateInfo_.url = incoming.url;
    stateInfo_.hasUrl = true;
  }
  if (incoming.hasConnectUrl) {
    stateInfo_.connectUrl = incoming.connectUrl;
    stateInfo_.hasConnectUrl = true;
  }
  if (incoming.hasLoopbackUrl) {
    stateInfo_.loopbackUrl = incoming.loopbackUrl;
    stateInfo_.hasLoopbackUrl = true;
  }
  if (incoming.hasEffectiveDataDir) {
    stateInfo_.effectiveDataDir = incoming.effectiveDataDir;
    stateInfo_.hasEffectiveDataDir = true;
  }
  if (incoming.hasEffectiveBackupDir) {
    stateInfo_.effectiveBackupDir = incoming.effectiveBackupDir;
    stateInfo_.hasEffectiveBackupDir = true;
  }
  if (incoming.hasFirstRunSeen) {
    stateInfo_.firstRunSeen = incoming.firstRunSeen;
    stateInfo_.hasFirstRunSeen = true;
  }
  if (incoming.hasHasCredentials) {
    stateInfo_.hasCredentials = incoming.hasCredentials;
    stateInfo_.hasHasCredentials = true;
  }
  if (incoming.hasReason) {
    stateInfo_.reason = incoming.reason;
    stateInfo_.hasReason = true;
  }
  if (incoming.hasMessage) {
    stateInfo_.message = incoming.message;
    stateInfo_.hasMessage = true;
  }
  if (incoming.hasCode) {
    stateInfo_.code = incoming.code;
    stateInfo_.hasCode = true;
  }
  if (incoming.hasExitCode) {
    stateInfo_.exitCode = incoming.exitCode;
    stateInfo_.hasExitCode = true;
  }
}

void TrayApp::ApplyIncomingState(const proto::StateInfo& incoming) {
  if (finalized_) return;
  const proto::AgentState oldState = state_;
  MergeState(incoming);

  if (!agentReady_ && agentAlive_) {
    // Первое состояние от агента — сигнал, что он готов принимать команды.
    agentReady_ = true;
    agentLaunching_ = false;
    helloReceived_ = true;
    launchDeadline_ = 0;
    statusSent_ = false;
    if (incoming.hasVersion) {
      stateInfo_.version = incoming.version;
      stateInfo_.hasVersion = true;
    }
    ExecuteLaunchIntent();
    // Дальше «интерактивность» определяется pending-командами и
    // startupNotFinished_, а не тем, что агента когда-то запустил пользователь.
    launchUserInitiated_ = false;
  }

  if (state_ != oldState) {
    if (state_ == proto::AgentState::Degraded) {
      errorAlreadyShown_ = false;
      if (!exiting_) {
        ShowBalloon(strings::Get(strings::Str::NotifyDegradedTitle, lang_),
                    TrimText(DegradedText(), 250),
                    NIIF_WARNING | NIIF_RESPECT_QUIET_TIME);
      }
    } else if (state_ == proto::AgentState::Error) {
      if (!exiting_ && !errorAlreadyShown_ &&
          !HasPending(PendingKind::Start) && !HasPending(PendingKind::Stop) &&
          !HasPending(PendingKind::Restart)) {
        ShowBalloon(strings::Get(strings::Str::NotifyErrorTitle, lang_),
                    TrimText(StateErrorText(), 250),
                    NIIF_ERROR | NIIF_RESPECT_QUIET_TIME);
        errorAlreadyShown_ = true;
      }
    } else {
      errorAlreadyShown_ = false;
    }
  }

  if (state_ == proto::AgentState::Stopped && startAfterStop_ && !exiting_) {
    startAfterStop_ = false;
    SendStart(wantOpen_, wantOpenSource_ == OpenSource::Startup,
              wantOpenSource_ == OpenSource::User);
  }

  if (!exiting_) {
    const bool openBlocked = HasPending(PendingKind::Start) ||
                             HasPending(PendingKind::Restart) ||
                             HasPending(PendingKind::Open) ||
                             HasPending(PendingKind::Stop);
    if (state_ == proto::AgentState::Degraded && wantOpen_ &&
        !HasPending(PendingKind::Start) &&
        !HasPending(PendingKind::Restart)) {
      // degraded не открываем автоматически; явный запрос пользователя
      // обрабатывается в RequestOpen/ExecuteLaunchIntent.
      wantOpen_ = false;
      wantOpenSource_ = OpenSource::None;
    }
    if ((state_ == proto::AgentState::Stopped ||
         state_ == proto::AgentState::Error) &&
        wantOpen_ && !HasPending(PendingKind::Start) &&
        !HasPending(PendingKind::Restart) && !startAfterStop_) {
      wantOpen_ = false;
      wantOpenSource_ = OpenSource::None;
    }
    if (state_ == proto::AgentState::Running && wantOpen_ && !openBlocked) {
      SendOpenTarget("app", wantOpenSource_ == OpenSource::Startup,
                     wantOpenSource_ == OpenSource::User);
    }
  }

  if (exiting_ && state_ == proto::AgentState::Stopped && !exitQuitSent_ &&
      !exitEofSent_ && agentAlive_) {
    // Событие stopped может прийти раньше ответа на stop: quit можно слать
    // сразу, агент обработает его после stop (команды последовательны).
    SendQuit();
  }

  if (!exiting_ && state_ != proto::AgentState::Starting &&
      !HasAutoStartPending()) {
    startupNotFinished_ = false;
  }
  if (!exiting_) MaybeScheduleFirstRun();
  UpdateUi();
}

std::wstring TrayApp::ErrorTextFromCode(const std::string& code,
                                        const std::string& agentMessage) const {
  if (const wchar_t* text = strings::ErrorCodeText(code, lang_)) {
    return text;
  }
  if (!agentMessage.empty()) return Widen(agentMessage);
  if (!code.empty()) return Widen(code);
  return strings::Get(strings::Str::ErrorUnknown, lang_);
}

std::wstring TrayApp::StateErrorText() const {
  std::wstring text = ErrorTextFromCode(stateInfo_.code, stateInfo_.message);
  if (stateInfo_.hasExitCode) {
    text += L" (" + std::wstring(strings::Get(strings::Str::LabelExitCode, lang_)) +
            L" " + std::to_wstring(stateInfo_.exitCode) + L")";
  }
  return text;
}

std::wstring TrayApp::DegradedText() const {
  if (const wchar_t* text = strings::DegradedReasonText(stateInfo_.reason, lang_)) {
    return text;
  }
  if (stateInfo_.hasMessage && !stateInfo_.message.empty()) {
    return Widen(stateInfo_.message);
  }
  if (!stateInfo_.reason.empty()) return Widen(stateInfo_.reason);
  return strings::Get(strings::Str::StatusDegraded, lang_);
}

std::string TrayApp::StatusText() const {
  if (exiting_) {
    if (state_ == proto::AgentState::Stopped && agentReady_) {
      return Narrow(strings::Get(strings::Str::StatusStopped, lang_));
    }
    return Narrow(strings::Get(strings::Str::StatusStopping, lang_));
  }
  if (!agentAlive_) {
    if (agentLaunching_) {
      return Narrow(strings::Get(strings::Str::StatusAgentLaunching, lang_));
    }
    if (localErrorActive_) {
      return Narrow(std::wstring(strings::Get(strings::Str::StatusError, lang_)) +
                    L": " + localErrorText_);
    }
    return Narrow(strings::Get(strings::Str::StatusAgentNotRunning, lang_));
  }
  if (!agentReady_) {
    return Narrow(strings::Get(strings::Str::StatusAgentLaunching, lang_));
  }

  std::wstring text;
  switch (state_) {
    case proto::AgentState::Stopped: {
      text = strings::Get(strings::Str::StatusStopped, lang_);
      if (stateInfo_.hasVersion && !stateInfo_.version.empty()) {
        text += L" — " + std::wstring(strings::Get(strings::Str::LabelVersion, lang_)) +
                L" " + Widen(stateInfo_.version);
      }
      break;
    }
    case proto::AgentState::Starting: {
      text = strings::Get(strings::Str::StatusStarting, lang_);
      if (stateInfo_.hasPort && stateInfo_.port > 0) {
        text += L" — " + std::wstring(strings::Get(strings::Str::LabelPort, lang_)) +
                L" " + std::to_wstring(stateInfo_.port);
      }
      break;
    }
    case proto::AgentState::Running: {
      text = strings::Get(strings::Str::StatusRunning, lang_);
      const std::wstring details = PortVersionDetails(stateInfo_, lang_);
      if (!details.empty()) text += L" — " + details;
      break;
    }
    case proto::AgentState::Degraded: {
      text = std::wstring(strings::Get(strings::Str::StatusDegraded, lang_)) +
             L": " + DegradedText();
      const std::wstring details = PortVersionDetails(stateInfo_, lang_);
      if (!details.empty()) text += L" — " + details;
      break;
    }
    case proto::AgentState::Stopping:
      text = strings::Get(strings::Str::StatusStopping, lang_);
      break;
    case proto::AgentState::Error:
      text = std::wstring(strings::Get(strings::Str::StatusError, lang_)) +
             L": " + StateErrorText();
      break;
    case proto::AgentState::Unknown:
    default:
      text = strings::Get(strings::Str::StatusAgentLaunching, lang_);
      break;
  }
  if (cmdErrorActive_ && state_ != proto::AgentState::Error) {
    text = std::wstring(strings::Get(strings::Str::StatusError, lang_)) + L": " +
           cmdErrorText_;
  }
  if (operationActive_) {
    text += L" · " + std::wstring(strings::Get(strings::Str::LabelOperation, lang_)) +
            L": " + Widen(operation_.operation) + L" (" +
            Widen(operation_.phase) + L")";
  }
  return Narrow(text);
}

TrayApp::IconKind TrayApp::StatusIcon() const {
  if (exiting_) {
    return (state_ == proto::AgentState::Stopped && agentReady_)
               ? IconKind::Stopped
               : IconKind::Neutral;
  }
  if (!agentAlive_) {
    if (agentLaunching_ || !localErrorActive_) return IconKind::Neutral;
    return IconKind::Error;
  }
  if (!agentReady_) return IconKind::Neutral;
  if (cmdErrorActive_ && state_ != proto::AgentState::Error) {
    return IconKind::Error;
  }
  switch (state_) {
    case proto::AgentState::Stopped:
      return IconKind::Stopped;
    case proto::AgentState::Running:
      return IconKind::Running;
    case proto::AgentState::Degraded:
      return IconKind::Degraded;
    case proto::AgentState::Error:
      return IconKind::Error;
    case proto::AgentState::Starting:
    case proto::AgentState::Stopping:
    case proto::AgentState::Unknown:
    default:
      return IconKind::Neutral;
  }
}

bool TrayApp::TryAddTrayIcon() {
  if (trayAdded_) return true;
  if (hwnd_ == nullptr) return false;
  ++trayAddAttempts_;
  nid_ = NOTIFYICONDATAW{};
  nid_.cbSize = sizeof(nid_);
  nid_.hWnd = hwnd_;
  nid_.uID = tray::kTrayIconId;
  nid_.uCallbackMessage = tray::kMsgTray;
  nid_.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
  const IconKind kind = StatusIcon();
  nid_.hIcon = icons_[static_cast<int>(kind)];
  const std::wstring tip =
      TrimText(std::wstring(strings::Get(strings::Str::AppName, lang_)) +
                   L" — " + Widen(StatusText()),
               127);
  CopyWide(nid_.szTip, 128, tip);
  if (Shell_NotifyIconW(NIM_ADD, &nid_)) {
    trayAdded_ = true;
    trayAddAttempts_ = 0;
    trayModifyFailedLogged_ = false;
    return true;
  }
  if (trayAddAttempts_ == 1) {
    LogTray(L"Shell_NotifyIcon(NIM_ADD) не удался; повторяю попытки");
  }
  return false;
}

void TrayApp::RemoveTrayIcon() {
  if (hwnd_ == nullptr) return;
  NOTIFYICONDATAW data{};
  data.cbSize = sizeof(data);
  data.hWnd = hwnd_;
  data.uID = tray::kTrayIconId;
  Shell_NotifyIconW(NIM_DELETE, &data);
  trayAdded_ = false;
}

void TrayApp::UpdateUi() {
  if (hwnd_ == nullptr) return;
  const std::wstring tip =
      TrimText(std::wstring(strings::Get(strings::Str::AppName, lang_)) +
                   L" — " + Widen(StatusText()),
               127);
  if (!trayAdded_) {
    // TryAddTrayIcon сам берёт StatusIcon/StatusText; tip пересчитается там.
    TryAddTrayIcon();
    return;
  }
  nid_.cbSize = sizeof(nid_);
  nid_.hWnd = hwnd_;
  nid_.uID = tray::kTrayIconId;
  nid_.uCallbackMessage = tray::kMsgTray;
  nid_.uFlags = NIF_ICON | NIF_TIP;
  nid_.hIcon = icons_[static_cast<int>(StatusIcon())];
  CopyWide(nid_.szTip, 128, tip);
  if (!Shell_NotifyIconW(NIM_MODIFY, &nid_)) {
    if (!trayModifyFailedLogged_) {
      LogTray(L"Shell_NotifyIcon(NIM_MODIFY) не удался; пересоздаю иконку");
      trayModifyFailedLogged_ = true;
    }
    trayAdded_ = false;
    trayAddAttempts_ = 0;
    TryAddTrayIcon();
  }
}

void TrayApp::ShowBalloon(const std::wstring& title, const std::wstring& text,
                          DWORD flags) {
  if (!trayAdded_ || exiting_) return;
  nid_.cbSize = sizeof(nid_);
  nid_.hWnd = hwnd_;
  nid_.uID = tray::kTrayIconId;
  nid_.uFlags = NIF_INFO;
  CopyWide(nid_.szInfoTitle, 64, TrimText(title, 63));
  CopyWide(nid_.szInfo, 256, TrimText(text, 255));
  nid_.dwInfoFlags = flags;
  nid_.uTimeout = 10000;
  Shell_NotifyIconW(NIM_MODIFY, &nid_);
}

void TrayApp::ShowErrorBox(const std::wstring& text) {
  MessageBoxW(nullptr, text.c_str(),
              strings::Get(strings::Str::AppName, lang_),
              MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
}

void TrayApp::ShowWarningBox(const std::wstring& text) {
  MessageBoxW(nullptr, text.c_str(),
              strings::Get(strings::Str::AppName, lang_),
              MB_OK | MB_ICONWARNING | MB_SETFOREGROUND);
}

void TrayApp::ShowInfoBox(const std::wstring& text) {
  MessageBoxW(nullptr, text.c_str(),
              strings::Get(strings::Str::AppName, lang_),
              MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND);
}

void TrayApp::ShowCommandError(const Pending& pending,
                               const std::wstring& text) {
  if (exiting_) return;
  if (pending.userInitiated || !background_) {
    ShowErrorBox(text);
  } else {
    ShowBalloon(strings::Get(strings::Str::NotifyErrorTitle, lang_),
                TrimText(text, 250), NIIF_ERROR | NIIF_RESPECT_QUIET_TIME);
  }
}

void TrayApp::ShowErrorTransition(const std::wstring& text) {
  if (exiting_) return;
  ShowBalloon(strings::Get(strings::Str::NotifyErrorTitle, lang_),
              TrimText(text, 250), NIIF_ERROR | NIIF_RESPECT_QUIET_TIME);
}

bool TrayApp::HasPending(PendingKind kind) const {
  for (const Pending& pending : pending_) {
    if (pending.kind == kind) return true;
  }
  return false;
}

bool TrayApp::HasAutoStartPending() const {
  for (const Pending& pending : pending_) {
    if (pending.autoStart) return true;
  }
  return false;
}

bool TrayApp::HasUserPending() const {
  for (const Pending& pending : pending_) {
    if (pending.userInitiated) return true;
  }
  return false;
}

void TrayApp::MarkPendingUserInitiated() {
  for (Pending& pending : pending_) {
    if (pending.kind == PendingKind::Start ||
        pending.kind == PendingKind::Restart ||
        pending.kind == PendingKind::Open) {
      pending.autoStart = false;
      pending.userInitiated = true;
    }
  }
  if (wantOpen_) wantOpenSource_ = OpenSource::User;
  startupNotFinished_ = false;
}

bool TrayApp::RemovePendingById(long long id, Pending* out) {
  for (auto it = pending_.begin(); it != pending_.end(); ++it) {
    if (it->id == id) {
      if (out != nullptr) *out = *it;
      pending_.erase(it);
      return true;
    }
  }
  return false;
}

void TrayApp::RemovePendingByKind(PendingKind kind) {
  for (auto it = pending_.begin(); it != pending_.end();) {
    if (it->kind == kind) {
      it = pending_.erase(it);
    } else {
      ++it;
    }
  }
}

long long TrayApp::SendCommand(
    const std::string& cmd, PendingKind kind, ULONGLONG timeoutMs,
    bool autoStart, bool userInitiated,
    const std::vector<std::pair<std::string, JsonValue>>& fields) {
  const long long id = nextId_++;
  proto::Command command = proto::MakeCommand(id, cmd);
  command.fields = fields;
  const std::string line = proto::FormatCommandLine(command);
  if (!agent_.SendLine(line)) {
    LogTray(L"не удалось записать команду агенту: " + Widen(cmd));
    OnCommandSendFailed(kind, cmd, autoStart, userInitiated);
    return 0;
  }
  pending_.push_back(Pending{id, kind, Now() + timeoutMs, autoStart,
                             userInitiated});
  LogTray(L"команда агенту: " + Widen(cmd) + L" (id " +
          std::to_wstring(id) + L")");
  return id;
}

void TrayApp::SendStart(bool open, bool autoStart, bool userInitiated) {
  wantOpen_ = open;
  wantOpenSource_ =
      open ? (autoStart ? OpenSource::Startup : OpenSource::User)
           : OpenSource::None;
  errorAlreadyShown_ = false;
  cmdErrorActive_ = false;
  if (SendCommand("start", PendingKind::Start, kStartTimeoutMs, autoStart,
                  userInitiated) == 0) {
    wantOpen_ = false;
    wantOpenSource_ = OpenSource::None;
  }
}

void TrayApp::SendRestart(bool autoStart, bool userInitiated) {
  errorAlreadyShown_ = false;
  cmdErrorActive_ = false;
  if (SendCommand("restart", PendingKind::Restart, kRestartTimeoutMs,
                  autoStart, userInitiated) == 0) {
    wantOpen_ = false;
    wantOpenSource_ = OpenSource::None;
  }
}

void TrayApp::SendOpenTarget(const std::string& target, bool autoStart,
                             bool userInitiated) {
  wantOpen_ = false;
  wantOpenSource_ = OpenSource::None;
  std::vector<std::pair<std::string, JsonValue>> fields;
  if (!target.empty()) fields.emplace_back("target", JsonValue::MakeString(target));
  SendCommand("open", PendingKind::Open, kOpenTimeoutMs, autoStart,
              userInitiated, fields);
}

void TrayApp::SendStop(bool autoStart, bool userInitiated) {
  SendCommand("stop", PendingKind::Stop, kStopTimeoutMs, autoStart,
              userInitiated);
}

void TrayApp::SendQuit() {
  if (exitQuitSent_ || exitEofSent_) return;
  exitQuitSent_ = true;
  exitWaitDeadline_ = Now() + kQuitAgentExitMs;
  SendCommand("quit", PendingKind::Quit, kQuitTimeoutMs, false, false);
}

void TrayApp::SendStatus() {
  SendCommand("status", PendingKind::Status, 5000, true, false);
}

void TrayApp::CheckPendingDeadlines(ULONGLONG now) {
  std::vector<Pending> expired;
  for (auto it = pending_.begin(); it != pending_.end();) {
    if (now >= it->deadline) {
      expired.push_back(*it);
      it = pending_.erase(it);
    } else {
      ++it;
    }
  }
  for (const Pending& pending : expired) {
    OnCommandTimeout(pending);
    if (finalized_) return;
  }
}

void TrayApp::CheckExitDeadlines(ULONGLONG now) {
  if (!exiting_ || finalized_) return;
  if (exitWaitDeadline_ != 0 && now >= exitWaitDeadline_) {
    LogTray(L"выход: агент не завершился за отведённое время, закрываю job");
    FinalizeExit();
    return;
  }
  if (exitDeadline_ != 0 && now >= exitDeadline_) {
    LogTray(L"выход: общий таймаут, закрываю job");
    FinalizeExit();
    return;
  }
}

void TrayApp::OnCommandTimeout(const Pending& pending) {
  LogTray(L"таймаут команды " + std::wstring(KindName(pending.kind)) +
          L" (id " + std::to_wstring(pending.id) + L")");
  if (pending.autoStart && pending.kind != PendingKind::Status) {
    startupNotFinished_ = false;
  }
  switch (pending.kind) {
    case PendingKind::Status:
      if (exiting_) return;
      if (!agentReady_) HandleLaunchTimeout();
      return;
    case PendingKind::Start:
    case PendingKind::Restart: {
      if (exiting_) return;
      wantOpen_ = false;
      wantOpenSource_ = OpenSource::None;
      const std::wstring text =
          std::wstring(strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
          L". " + strings::Get(strings::Str::DetailsInTrayLog, lang_);
      cmdErrorActive_ = true;
      cmdErrorText_ = text;
      errorAlreadyShown_ = true;
      ShowCommandError(pending, text);
      break;
    }
    case PendingKind::Stop: {
      if (exiting_) {
        OnStopResolved();
        return;
      }
      const std::wstring text =
          std::wstring(strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
          L". " + strings::Get(strings::Str::DetailsInTrayLog, lang_);
      cmdErrorActive_ = true;
      cmdErrorText_ = text;
      errorAlreadyShown_ = true;
      ShowCommandError(pending, text);
      break;
    }
    case PendingKind::Open: {
      if (exiting_) return;
      const std::wstring text =
          std::wstring(strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
          L". " + strings::Get(strings::Str::DetailsInTrayLog, lang_);
      ShowCommandError(pending, text);
      break;
    }
    case PendingKind::Credentials: {
      if (exiting_) return;
      const std::wstring text =
          std::wstring(strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
          L". " + strings::Get(strings::Str::DetailsInTrayLog, lang_);
      ShowCommandError(pending, text);
      break;
    }
    case PendingKind::SetFirstRunSeen:
      LogTray(L"setFirstRunSeen не ответил за отведённое время");
      break;
    case PendingKind::GetSettings: {
      if (exiting_) return;
      const std::wstring text =
          std::wstring(strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
          L". " + strings::Get(strings::Str::DetailsInTrayLog, lang_);
      ShowCommandError(pending, text);
      break;
    }
    case PendingKind::SetPort: {
      if (exiting_) return;
      const std::wstring text =
          std::wstring(strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
          L". " + strings::Get(strings::Str::DetailsInTrayLog, lang_);
      settingsBusy_ = false;
      operationActive_ = false;
      if (settingsHwnd_ != nullptr) {
        SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS, text.c_str());
        UpdateSettingsDialog();
      }
      ShowCommandError(pending, text);
      break;
    }
    case PendingKind::SetLanguage: {
      if (exiting_) return;
      const std::wstring text =
          std::wstring(strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
          L". " + strings::Get(strings::Str::DetailsInTrayLog, lang_);
      settingsBusy_ = false;
      if (settingsHwnd_ != nullptr) {
        // Откат селектора: язык не изменился.
        SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS, text.c_str());
        FillSettingsControls();
        UpdateSettingsDialog();
        MessageBoxW(settingsHwnd_, text.c_str(),
                    strings::Get(strings::Str::SettingsTitle, lang_),
                    MB_OK | MB_ICONERROR);
      } else {
        ShowCommandError(pending, text);
      }
      break;
    }
    case PendingKind::Backup: {
      if (exiting_) return;
      operationActive_ = false;
      const std::wstring text =
          std::wstring(strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
          L". " + strings::Get(strings::Str::DetailsInTrayLog, lang_);
      if (progressHwnd_ != nullptr) {
        progressDone_ = true;
        progressFailed_ = true;
        progressText_ =
            std::wstring(strings::Get(strings::Str::BackupFailedPrefix, lang_)) +
            text;
        UpdateProgressDialog();
      } else {
        ShowCommandError(pending, text);
      }
      break;
    }
    case PendingKind::Restore: {
      if (exiting_) return;
      operationActive_ = false;
      const std::wstring text =
          std::wstring(strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
          L". " + strings::Get(strings::Str::DetailsInTrayLog, lang_);
      if (progressHwnd_ != nullptr) {
        progressDone_ = true;
        progressFailed_ = true;
        progressText_ = std::wstring(
                            strings::Get(strings::Str::RestoreFailedPrefix,
                                         lang_)) +
                        text;
        UpdateProgressDialog();
      } else {
        ShowCommandError(pending, text);
      }
      break;
    }
    case PendingKind::MoveData: {
      if (exiting_) return;
      const std::wstring text =
          std::wstring(strings::Get(strings::Str::ErrorAgentTimeout, lang_)) +
          L". " + strings::Get(strings::Str::DetailsInTrayLog, lang_);
      settingsBusy_ = false;
      operationActive_ = false;
      if (settingsHwnd_ != nullptr) {
        SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS, text.c_str());
        UpdateSettingsDialog();
      }
      ShowCommandError(pending, text);
      break;
    }
    case PendingKind::Quit:
      // Ждём выхода агента до exitWaitDeadline; таймер закроет job.
      break;
  }
  if (!finalized_) UpdateUi();
}

void TrayApp::OnCommandSendFailed(PendingKind kind, const std::string& cmd,
                                  bool autoStart, bool userInitiated) {
  if (autoStart) startupNotFinished_ = false;
  if (exiting_) {
    if (kind == PendingKind::Stop) {
      OnStopResolved();
    } else if (kind == PendingKind::Quit) {
      FinalizeExit();
    }
    return;
  }
  if (kind == PendingKind::Status && !agentReady_) {
    HandleLaunchTimeout();
    return;
  }
  const std::wstring text =
      std::wstring(strings::Get(strings::Str::ErrorAgentPipe, lang_)) + L" (" +
      Widen(cmd) + L"). " +
      strings::Get(strings::Str::DetailsInTrayLog, lang_);
  if (kind == PendingKind::SetPort || kind == PendingKind::SetLanguage ||
      kind == PendingKind::MoveData) {
    settingsBusy_ = false;
    if (settingsHwnd_ != nullptr) {
      SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS, text.c_str());
      UpdateSettingsDialog();
    }
  }
  Pending pending;
  pending.kind = kind;
  pending.autoStart = autoStart;
  pending.userInitiated = userInitiated;
  cmdErrorActive_ = true;
  cmdErrorText_ = text;
  errorAlreadyShown_ = true;
  wantOpen_ = false;
  wantOpenSource_ = OpenSource::None;
  ShowCommandError(pending, text);
  UpdateUi();
}

void TrayApp::OnResponse(const proto::Message& message) {
  if (message.kind != proto::MessageKind::Response) return;
  if (!message.idIsInt) {
    LogTray(L"ответ агента с нечисловым id проигнорирован");
    return;
  }
  Pending pending;
  if (!RemovePendingById(message.idInt, &pending)) {
    LogTray(L"ответ агента на неизвестный id " +
            std::to_wstring(message.idInt));
    return;
  }
  LogTray(L"ответ агента: " + std::wstring(KindName(pending.kind)) +
          L" (id " + std::to_wstring(pending.id) + L") " +
          (message.ok ? L"ok" : L"error") +
          (message.ok ? L"" : L" " + Widen(message.error.code)));
  // status — лишь fallback стартового состояния; его ответ не завершает
  // стартовую фазу (иначе ошибка авто-старта в --background показалась бы
  // balloon вместо MessageBox/наоборот).
  if (pending.autoStart && pending.kind != PendingKind::Status) {
    startupNotFinished_ = false;
  }

  switch (pending.kind) {
    case PendingKind::Status: {
      if (!message.ok) {
        LogTray(L"status вернул ошибку " + Widen(message.error.code));
        if (!agentReady_) {
          HandleLaunchTimeout();
          break;
        }
      }
      if (message.state.hasState) {
        cmdErrorActive_ = false;
        errorAlreadyShown_ = false;
        ApplyIncomingState(message.state);
      } else if (!agentReady_) {
        HandleLaunchTimeout();
      }
      break;
    }
    case PendingKind::Credentials: {
      if (message.ok) {
        cmdErrorActive_ = false;
        errorAlreadyShown_ = false;
        // Пароль не логируется и живёт только в памяти до закрытия диалога.
        credentialsUsername_ = Widen(message.StringField("username"));
        credentialsPassword_ = Widen(message.StringField("password"));
        LogTray(L"данные первого входа получены (пароль не логируется)");
        const bool shown = ShowCredentialsDialog();
        WipeCredentials();
        if (!shown) {
          if (!exiting_) {
            ShowErrorBox(strings::Get(strings::Str::FirstRunDialogFailed, lang_));
          }
        } else if (!exiting_ && agentAlive_ && agentReady_) {
          SendCommand("setFirstRunSeen", PendingKind::SetFirstRunSeen, 10000,
                      false, false);
        }
      } else if (!exiting_) {
        const std::wstring text =
            ErrorTextFromCode(message.error.code, message.error.message);
        ShowCommandError(pending, text);
      }
      break;
    }
    case PendingKind::SetFirstRunSeen: {
      if (message.ok) {
        stateInfo_.firstRunSeen = true;
        stateInfo_.hasFirstRunSeen = true;
        LogTray(L"отметка первого входа сохранена");
      } else {
        LogTray(L"setFirstRunSeen вернул ошибку " +
                Widen(message.error.code));
      }
      break;
    }
    case PendingKind::GetSettings: {
      if (!message.ok) {
        if (!exiting_) {
          ShowCommandError(
              pending,
              ErrorTextFromCode(message.error.code, message.error.message));
        }
        break;
      }
      proto::SettingsInfo parsed;
      if (!proto::ParseSettingsFields(message.raw, parsed)) {
        LogTray(L"getSettings: не удалось разобрать поля");
        if (!exiting_) {
          ShowErrorBox(strings::Get(strings::Str::ErrorUnknown, lang_));
        }
        break;
      }
      settingsInfo_ = parsed;
      settingsHaveSnapshot_ = true;
      if (parsed.hasLanguage) {
        language::Choice choice = language::Choice::Auto;
        if (language::ParseChoice(Widen(parsed.language), &choice)) {
          languageSetting_ = Narrow(language::ChoiceValue(choice));
          lang_ = language::ToLang(choice);
        }
      }
      LogTray(L"настройки получены: portSetting=" +
              std::to_wstring(settingsInfo_.portSetting) + L", language=" +
              Widen(settingsInfo_.hasLanguage ? settingsInfo_.language
                                              : std::string("(нет)")));
      if (!exiting_ && !dialogOpen_) ShowSettingsDialog();
      break;
    }
    case PendingKind::SetPort: {
      settingsBusy_ = false;
      if (message.ok) {
        proto::SettingsInfo parsed;
        if (proto::ParseSettingsFields(message.raw, parsed)) {
          settingsInfo_ = parsed;
          settingsHaveSnapshot_ = true;
          if (parsed.hasEffectiveDataDir) {
            stateInfo_.effectiveDataDir = parsed.effectiveDataDir;
            stateInfo_.hasEffectiveDataDir = true;
          }
          if (parsed.hasEffectiveBackupDir) {
            stateInfo_.effectiveBackupDir = parsed.effectiveBackupDir;
            stateInfo_.hasEffectiveBackupDir = true;
          }
        }
        if (message.state.hasState) ApplyIncomingState(message.state);
        cmdErrorActive_ = false;
        errorAlreadyShown_ = false;
        LogTray(L"порт применён: portSetting=" +
                std::to_wstring(settingsInfo_.portSetting) + L", port=" +
                std::to_wstring(stateInfo_.hasPort ? stateInfo_.port : 0));
        if (settingsHwnd_ != nullptr) {
          FillSettingsControls();
          SetDlgItemTextW(
              settingsHwnd_, IDC_SET_STATUS,
              strings::Get(strings::Str::SettingsPortApplied, lang_));
          UpdateSettingsDialog();
        }
      } else {
        const std::wstring text =
            ErrorTextFromCode(message.error.code, message.error.message);
        LogTray(L"setPort: ошибка " + Widen(message.error.code));
        if (message.state.hasState) ApplyIncomingState(message.state);
        if (settingsHwnd_ != nullptr) {
          FillSettingsControls();
          SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS, text.c_str());
          UpdateSettingsDialog();
          MessageBoxW(settingsHwnd_, text.c_str(),
                      strings::Get(strings::Str::SettingsTitle, lang_),
                      MB_OK | MB_ICONERROR);
        } else if (!exiting_) {
          ShowCommandError(pending, text);
        }
      }
      if (settingsHwnd_ != nullptr) UpdateSettingsDialog();
      break;
    }
    case PendingKind::SetLanguage: {
      settingsBusy_ = false;
      if (message.ok) {
        std::string appliedValue =
            message.StringField("language", languageRequested_);
        proto::SettingsInfo parsed;
        if (proto::ParseSettingsFields(message.raw, parsed)) {
          settingsInfo_ = parsed;
          settingsHaveSnapshot_ = true;
          if (parsed.hasEffectiveDataDir) {
            stateInfo_.effectiveDataDir = parsed.effectiveDataDir;
            stateInfo_.hasEffectiveDataDir = true;
          }
          if (parsed.hasEffectiveBackupDir) {
            stateInfo_.effectiveBackupDir = parsed.effectiveBackupDir;
            stateInfo_.hasEffectiveBackupDir = true;
          }
          if (parsed.hasLanguage) appliedValue = parsed.language;
        }
        language::Choice applied = language::Choice::Auto;
        if (!language::ParseChoice(Widen(appliedValue), &applied)) {
          applied = language::Choice::Auto;
        }
        languageSetting_ = Narrow(language::ChoiceValue(applied));
        settingsInfo_.language = languageSetting_;
        settingsInfo_.hasLanguage = true;
        lang_ = language::ToLang(applied);
        if (message.state.hasState) ApplyIncomingState(message.state);
        cmdErrorActive_ = false;
        errorAlreadyShown_ = false;
        LogTray(L"язык применён: " + Widen(languageSetting_) + L" (" +
                (lang_ == strings::Lang::Ru ? L"ru" : L"en") + L")");
        if (settingsHwnd_ != nullptr) {
          ApplySettingsDialogLanguage();
          FillSettingsControls();
          SetDlgItemTextW(
              settingsHwnd_, IDC_SET_STATUS,
              strings::Get(strings::Str::SettingsLanguageChanged, lang_));
          UpdateSettingsDialog();
        }
        UpdateUi();
      } else {
        const std::wstring text =
            ErrorTextFromCode(message.error.code, message.error.message);
        LogTray(L"setLanguage: ошибка " + Widen(message.error.code) + L": " +
                text);
        if (message.state.hasState) ApplyIncomingState(message.state);
        if (settingsHwnd_ != nullptr) {
          // Откат выбора: язык не изменён, подписи остаются прежними.
          FillSettingsControls();
          SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS, text.c_str());
          UpdateSettingsDialog();
          const std::wstring title =
              strings::Get(strings::Str::SettingsTitle, lang_);
          const std::wstring failed =
              std::wstring(strings::Get(strings::Str::SettingsLanguageFailed,
                                        lang_)) +
              L"\n" + text;
          MessageBoxW(settingsHwnd_, failed.c_str(), title.c_str(),
                      MB_OK | MB_ICONERROR);
        } else if (!exiting_) {
          ShowCommandError(pending, text);
        }
      }
      break;
    }
    case PendingKind::Backup: {
      operationActive_ = false;
      progressDone_ = true;
      progressFailed_ = !message.ok;
      if (message.ok) {
        cmdErrorActive_ = false;
        errorAlreadyShown_ = false;
        const std::wstring path = Widen(message.StringField("path"));
        const bool restarted = message.BoolField("restarted", false);
        progressText_ =
            std::wstring(strings::Get(strings::Str::BackupDonePrefix, lang_)) +
            path +
            strings::Get(restarted ? strings::Str::BackupRestarted
                                   : strings::Str::BackupStopped,
                         lang_);
        LogTray(L"бэкап создан: " + path);
        if (message.state.hasState) ApplyIncomingState(message.state);
      } else {
        const std::wstring text =
            ErrorTextFromCode(message.error.code, message.error.message);
        progressText_ =
            std::wstring(strings::Get(strings::Str::BackupFailedPrefix, lang_)) +
            text;
        LogTray(L"бэкап: ошибка " + Widen(message.error.code));
        if (message.state.hasState) ApplyIncomingState(message.state);
      }
      if (progressHwnd_ != nullptr) {
        UpdateProgressDialog();
      } else if (message.ok) {
        ShowInfoBox(progressText_);
      } else {
        ShowErrorBox(progressText_);
      }
      break;
    }
    case PendingKind::Restore: {
      operationActive_ = false;
      progressDone_ = true;
      progressFailed_ = !message.ok;
      if (message.ok) {
        cmdErrorActive_ = false;
        errorAlreadyShown_ = false;
        const std::wstring path = Widen(message.StringField("path"));
        const std::wstring beforeRestore =
            Widen(message.StringField("beforeRestore"));
        const bool restarted = message.BoolField("restarted", false);
        progressText_ =
            std::wstring(strings::Get(strings::Str::RestoreDonePrefix, lang_)) +
            path;
        if (!beforeRestore.empty()) {
          progressText_ +=
              strings::Get(strings::Str::RestoreBeforePrefix, lang_) +
              beforeRestore;
        }
        progressText_ +=
            strings::Get(restarted ? strings::Str::BackupRestarted
                                   : strings::Str::BackupStopped,
                         lang_);
        LogTray(L"восстановление выполнено: " + path);
        if (message.state.hasState) ApplyIncomingState(message.state);
      } else {
        const std::wstring text =
            ErrorTextFromCode(message.error.code, message.error.message);
        progressText_ = std::wstring(
                            strings::Get(strings::Str::RestoreFailedPrefix,
                                         lang_)) +
                        text;
        LogTray(L"восстановление: ошибка " + Widen(message.error.code));
        if (message.state.hasState) ApplyIncomingState(message.state);
      }
      if (progressHwnd_ != nullptr) {
        UpdateProgressDialog();
      } else if (message.ok) {
        ShowInfoBox(progressText_);
      } else {
        ShowErrorBox(progressText_);
      }
      break;
    }
    case PendingKind::MoveData: {
      settingsBusy_ = false;
      operationActive_ = false;
      if (message.ok) {
        proto::SettingsInfo parsed;
        proto::ParseSettingsFields(message.raw, parsed);
        auto mergeString = [&](bool has, const std::string& value,
                               std::string& target, bool& targetHas) {
          if (has) {
            target = value;
            targetHas = true;
          }
        };
        mergeString(parsed.hasDataDir, parsed.dataDir, settingsInfo_.dataDir,
                    settingsInfo_.hasDataDir);
        mergeString(parsed.hasBackupDir, parsed.backupDir,
                    settingsInfo_.backupDir, settingsInfo_.hasBackupDir);
        mergeString(parsed.hasEffectiveDataDir, parsed.effectiveDataDir,
                    settingsInfo_.effectiveDataDir,
                    settingsInfo_.hasEffectiveDataDir);
        mergeString(parsed.hasEffectiveBackupDir,
                    parsed.effectiveBackupDir,
                    settingsInfo_.effectiveBackupDir,
                    settingsInfo_.hasEffectiveBackupDir);
        settingsHaveSnapshot_ = true;
        if (settingsInfo_.hasEffectiveDataDir) {
          stateInfo_.effectiveDataDir = settingsInfo_.effectiveDataDir;
          stateInfo_.hasEffectiveDataDir = true;
        }
        if (settingsInfo_.hasEffectiveBackupDir) {
          stateInfo_.effectiveBackupDir = settingsInfo_.effectiveBackupDir;
          stateInfo_.hasEffectiveBackupDir = true;
        }
        const std::wstring newData =
            EffectiveDataDirText(stateInfo_, settingsInfo_);
        const std::wstring newBackup =
            EffectiveBackupDirText(stateInfo_, settingsInfo_);
        std::wstring text =
            std::wstring(strings::Get(strings::Str::MoveDataDonePrefix, lang_)) +
            newData;
        if (newBackup != L"—" && !newBackup.empty()) {
          text += strings::Get(strings::Str::MoveDataDoneBackup, lang_) +
                  newBackup;
        }
        const std::wstring preBackup =
            Widen(message.StringField("preBackupPath"));
        if (!preBackup.empty()) {
          text += strings::Get(strings::Str::MoveDataPreBackup, lang_) +
                  preBackup;
        }
        const bool cleanupPending = message.BoolField("cleanupPending", false);
        if (cleanupPending) {
          const std::vector<std::string> remaining =
              message.StringListField("remainingOldPaths");
          text += strings::Get(strings::Str::MoveDataCleanupPrefix, lang_);
          if (!remaining.empty()) {
            text += JoinPathLines(remaining);
            text += L"\n";
          }
          text += strings::Get(strings::Str::MoveDataCleanupHint, lang_);
        }
        cmdErrorActive_ = false;
        errorAlreadyShown_ = false;
        if (message.state.hasState) ApplyIncomingState(message.state);
        LogTray(L"moveData выполнен: " + newData +
                (cleanupPending ? L" (cleanupPending)" : L""));
        if (settingsHwnd_ != nullptr) {
          FillSettingsControls();
          SetDlgItemTextW(
              settingsHwnd_, IDC_SET_STATUS,
              strings::Get(strings::Str::MoveDataDoneShort, lang_));
          UpdateSettingsDialog();
          MessageBoxW(settingsHwnd_, text.c_str(),
                      strings::Get(strings::Str::MoveDataProgressTitle, lang_),
                      MB_OK | MB_ICONINFORMATION);
        } else {
          ShowInfoBox(text);
        }
      } else {
        const std::wstring text =
            ErrorTextFromCode(message.error.code, message.error.message);
        LogTray(L"moveData: ошибка " + Widen(message.error.code));
        if (message.state.hasState) ApplyIncomingState(message.state);
        if (settingsHwnd_ != nullptr) {
          UpdateSettingsDialog();
          SetDlgItemTextW(settingsHwnd_, IDC_SET_STATUS, text.c_str());
          const std::wstring messageText =
              std::wstring(
                  strings::Get(strings::Str::MoveDataFailed, lang_)) +
              L"\n" + text;
          MessageBoxW(settingsHwnd_, messageText.c_str(),
                      strings::Get(strings::Str::MoveDataProgressTitle, lang_),
                      MB_OK | MB_ICONERROR);
        } else if (!exiting_) {
          ShowCommandError(pending, text);
        }
      }
      break;
    }
    case PendingKind::Start:
    case PendingKind::Restart: {
      if (message.ok) {
        cmdErrorActive_ = false;
        errorAlreadyShown_ = false;
        if (message.state.hasState) ApplyIncomingState(message.state);
        if (!exiting_ && state_ == proto::AgentState::Running && wantOpen_ &&
            !HasPending(PendingKind::Start) &&
            !HasPending(PendingKind::Restart) &&
            !HasPending(PendingKind::Open) &&
            !HasPending(PendingKind::Stop)) {
          SendOpenTarget("app", wantOpenSource_ == OpenSource::Startup,
                         wantOpenSource_ == OpenSource::User);
        }
      } else {
        const std::wstring text =
            ErrorTextFromCode(message.error.code, message.error.message);
        wantOpen_ = false;
        wantOpenSource_ = OpenSource::None;
        cmdErrorActive_ = true;
        cmdErrorText_ = text;
        errorAlreadyShown_ = true;
        if (!exiting_) ShowCommandError(pending, text);
        if (message.state.hasState) ApplyIncomingState(message.state);
      }
      break;
    }
    case PendingKind::Stop: {
      if (message.ok) {
        cmdErrorActive_ = false;
        errorAlreadyShown_ = false;
        if (message.state.hasState) ApplyIncomingState(message.state);
        if (exiting_) OnStopResolved();
      } else if (exiting_) {
        LogTray(L"stop завершился ошибкой; всё равно пробую quit");
        OnStopResolved();
      } else {
        const std::wstring text =
            ErrorTextFromCode(message.error.code, message.error.message);
        cmdErrorActive_ = true;
        cmdErrorText_ = text;
        errorAlreadyShown_ = true;
        ShowCommandError(pending, text);
        if (message.state.hasState) ApplyIncomingState(message.state);
      }
      break;
    }
    case PendingKind::Open: {
      if (message.ok) {
        const std::wstring url = Widen(message.StringField("url"));
        LogTray(L"браузер открыт" + (url.empty() ? L"" : L": " + url));
        // Пока open был в полёте, мог прийти второй запрос (второй экземпляр
        // или двойной клик) — не теряем его, открываем ещё раз.
        if (!exiting_ && wantOpen_ &&
            (state_ == proto::AgentState::Running ||
             state_ == proto::AgentState::Degraded)) {
          SendOpenTarget("app", wantOpenSource_ == OpenSource::Startup,
                         wantOpenSource_ == OpenSource::User);
        }
      } else if (!exiting_) {
        wantOpen_ = false;
        wantOpenSource_ = OpenSource::None;
        const std::wstring text =
            ErrorTextFromCode(message.error.code, message.error.message);
        ShowCommandError(pending, text);
      }
      break;
    }
    case PendingKind::Quit: {
      if (exiting_) {
        if (message.ok) {
          LogTray(L"агент подтвердил quit; жду выхода процесса");
        } else {
          LogTray(L"quit вернул ошибку " + Widen(message.error.code) +
                  L"; жду выхода процесса");
        }
      }
      break;
    }
  }
  if (!finalized_) UpdateUi();
}

void TrayApp::DrainAgentLines() {
  if (finalized_) return;
  std::deque<AgentLine> lines = agent_.TakeLines();
  for (const AgentLine& line : lines) {
    if (finalized_) return;
    if (line.overflow) {
      LogTray(L"слишком длинная строка от агента; пропущена");
      continue;
    }
    proto::Message message;
    proto::ParseMessageLine(line.text, message);
    switch (message.kind) {
      case proto::MessageKind::Hello:
        LogTray(L"агент hello: " + Widen(message.hello.agent) + L" " +
                Widen(message.hello.version) + L", PID " +
                std::to_wstring(message.hello.pid));
        if (agentLaunching_ && !helloReceived_) {
          helloReceived_ = true;
          helloAt_ = Now();
          if (message.hello.hasVersion && message.hello.version != "") {
            stateInfo_.version = message.hello.version;
            stateInfo_.hasVersion = true;
          }
          UpdateUi();
        }
        break;
      case proto::MessageKind::State: {
        LogTray(L"состояние: " + Widen(proto::StateName(message.state.state)) +
                L", порт " + std::to_wstring(message.state.port) +
                (message.state.hasCode ? L", код " + Widen(message.state.code)
                                       : L""));
        cmdErrorActive_ = false;
        cmdErrorText_.clear();
        localErrorActive_ = false;
        localErrorCode_.clear();
        localErrorText_.clear();
        RemovePendingByKind(PendingKind::Status);
        ApplyIncomingState(message.state);
        break;
      }
      case proto::MessageKind::Operation: {
        operation_ = message.operation;
        const bool recoveryRollback =
            message.operation.hasRecovery && message.operation.recovery &&
            message.operation.phase == "rollback";
        operationActive_ =
            !message.operation.IsTerminal() && !recoveryRollback;
        LogTray(L"операция: " + Widen(message.operation.operation) + L" / " +
                Widen(message.operation.phase) +
                (message.operation.hasRecovery && message.operation.recovery
                     ? L" (recovery)"
                     : L"") +
                (message.operation.hasPath
                     ? L", путь: " + Widen(message.operation.path)
                     : L""));
        // Сначала обновляем иконку/трей, чтобы balloon recovery не потерялся
        // до первого UpdateUi.
        UpdateUi();
        HandleOperationEvent(message.operation);
        UpdateUi();
        break;
      }
      case proto::MessageKind::Response:
        OnResponse(message);
        break;
      case proto::MessageKind::Unknown:
        break;
      case proto::MessageKind::Invalid:
      default:
        // Содержимое строки не логируем: в ответе credentials может быть
        // пароль, а битый кадр не должен утечь в журнал.
        LogTray(L"некорректное сообщение агента: " + Widen(message.parseError));
        break;
    }
  }
}

void TrayApp::OnAgentEof() {
  if (finalized_) return;
  LogTray(L"stdout агента закрыт (EOF)");
  // Выход агента ловит OnTick по хэндлу процесса; здесь только фиксируем факт.
}

void TrayApp::RequestOpen() {
  if (exiting_ || dialogOpen_) return;
  if (!agentAlive_) {
    launchIntent_ = ReadyAction::OpenOrStart;
    wantOpen_ = true;
    wantOpenSource_ = OpenSource::User;
    startupNotFinished_ = false;
    LaunchAgentIfNeeded(true);
    return;
  }
  if (!agentReady_) {
    // Агент ещё запускается/читает стартовое состояние: откроем, когда
    // сервер станет running (или запустим его, если он остановлен).
    wantOpen_ = true;
    wantOpenSource_ = OpenSource::User;
    if (launchIntent_ == ReadyAction::None ||
        launchIntent_ == ReadyAction::StartServer) {
      launchIntent_ = ReadyAction::OpenOrStart;
    }
    MarkPendingUserInitiated();
    return;
  }
  if (operationActive_) return;
  switch (state_) {
    case proto::AgentState::Running:
    case proto::AgentState::Degraded:
      if (pending_.empty()) {
        SendOpenTarget("app", false, true);
      } else if (HasPending(PendingKind::Start) ||
                 HasPending(PendingKind::Restart) ||
                 HasPending(PendingKind::Open)) {
        wantOpen_ = true;
        wantOpenSource_ = OpenSource::User;
        MarkPendingUserInitiated();
      }
      break;
    case proto::AgentState::Stopped:
    case proto::AgentState::Error:
    case proto::AgentState::Unknown:
      if (HasPending(PendingKind::Start) ||
          HasPending(PendingKind::Restart) ||
          HasPending(PendingKind::Open)) {
        wantOpen_ = true;
        wantOpenSource_ = OpenSource::User;
        MarkPendingUserInitiated();
      } else if (HasPending(PendingKind::Stop)) {
        startAfterStop_ = true;
        wantOpen_ = true;
        wantOpenSource_ = OpenSource::User;
      } else if (pending_.empty()) {
        SendStart(true, false, true);
      }
      break;
    case proto::AgentState::Starting:
      if (HasPending(PendingKind::Start) ||
          HasPending(PendingKind::Restart)) {
        wantOpen_ = true;
        wantOpenSource_ = OpenSource::User;
        MarkPendingUserInitiated();
      } else if (pending_.empty()) {
        SendStart(true, false, true);
      }
      break;
    case proto::AgentState::Stopping:
      startAfterStop_ = true;
      wantOpen_ = true;
      wantOpenSource_ = OpenSource::User;
      break;
  }
}

void TrayApp::UserStart() {
  if (exiting_ || operationActive_) return;
  if (!agentAlive_) {
    if (agentLaunching_) return;
    launchIntent_ = ReadyAction::StartServer;
    wantOpen_ = true;
    wantOpenSource_ = OpenSource::User;
    startupNotFinished_ = false;
    LaunchAgentIfNeeded(true);
    return;
  }
  if (!agentReady_) return;
  if (HasPending(PendingKind::Stop)) {
    startAfterStop_ = true;
    wantOpen_ = true;
    wantOpenSource_ = OpenSource::User;
    return;
  }
  if (HasPending(PendingKind::Start) || HasPending(PendingKind::Restart) ||
      HasPending(PendingKind::Open)) {
    wantOpen_ = true;
    wantOpenSource_ = OpenSource::User;
    MarkPendingUserInitiated();
    return;
  }
  if (!pending_.empty()) return;
  if (state_ == proto::AgentState::Stopped ||
      state_ == proto::AgentState::Error) {
    SendStart(true, false, true);
  } else if (state_ == proto::AgentState::Running ||
             state_ == proto::AgentState::Degraded) {
    RequestOpen();
  }
}

void TrayApp::UserStop() {
  if (exiting_ || operationActive_ || !agentReady_) return;
  if (HasPending(PendingKind::Stop) || HasPending(PendingKind::Quit)) return;
  const bool startInFlight = HasPending(PendingKind::Start) ||
                             HasPending(PendingKind::Restart);
  if (startInFlight || state_ == proto::AgentState::Starting ||
      state_ == proto::AgentState::Running ||
      state_ == proto::AgentState::Degraded) {
    // stop, пришедший во время start/restart, агент обработает после них
    // (команды последовательны); пользователь может отменить долгий запуск.
    SendStop(false, true);
  }
}

void TrayApp::UserRestart() {
  if (exiting_ || operationActive_) return;
  if (!agentAlive_) {
    if (agentLaunching_) return;
    launchIntent_ = ReadyAction::RestartServer;
    wantOpen_ = false;
    wantOpenSource_ = OpenSource::None;
    startupNotFinished_ = false;
    LaunchAgentIfNeeded(true);
    return;
  }
  if (!agentReady_) return;
  if (HasPending(PendingKind::Start) || HasPending(PendingKind::Restart)) {
    MarkPendingUserInitiated();
    return;
  }
  if (!pending_.empty()) return;
  if (state_ == proto::AgentState::Stopped ||
      state_ == proto::AgentState::Running ||
      state_ == proto::AgentState::Degraded ||
      state_ == proto::AgentState::Error) {
    SendRestart(false, true);
  }
}

void TrayApp::BeginExit(bool userInitiated) {
  if (exiting_) return;
  exiting_ = true;
  exitUserInitiated_ = userInitiated;
  CloseModalDialogs();
  LogTray(userInitiated ? L"запрошен выход из меню трея"
                        : L"запрошен штатный выход (--shutdown/Windows)");
  wantOpen_ = false;
  wantOpenSource_ = OpenSource::None;
  startAfterStop_ = false;
  launchIntent_ = ReadyAction::None;
  cmdErrorActive_ = false;
  cmdErrorText_.clear();
  startupNotFinished_ = false;
  exitStopSent_ = false;
  exitQuitSent_ = false;
  exitEofSent_ = false;
  exitWaitDeadline_ = 0;
  exitDeadline_ = 0;
  // Ответы на команды, отправленные до выхода, больше не нужны; новые
  // stop/quit добавляются в pending уже в ходе выхода.
  pending_.clear();

  if (!agentAlive_) {
    FinalizeExit();
    return;
  }
  if (!agentReady_) {
    // Агент ещё не готов: закрываем его stdin (EOF) — по контракту это штатная
    // остановка сервера и выход агента. Сервер к этому моменту ещё не поднят
    // либо агент сам его остановит.
    exitEofSent_ = true;
    exitWaitDeadline_ = Now() + kExitEofAgentWaitMs;
    exitDeadline_ = Now() + kExitOverallMs;
    agent_.CloseStdin();
    LogTray(L"выход до готовности агента: закрываю stdin (EOF)");
    UpdateUi();
    return;
  }
  exitDeadline_ = Now() + kExitOverallMs;
  ExitSendStopIfNeeded();
  UpdateUi();
}

void TrayApp::ExitSendStopIfNeeded() {
  if (!exiting_ || exitQuitSent_ || exitEofSent_) return;
  if (agentAlive_ && !agentReady_) {
    // Уже обработано в BeginExit (EOF).
    return;
  }
  if (state_ == proto::AgentState::Stopped) {
    OnStopResolved();
    return;
  }
  if (HasPending(PendingKind::Stop) || HasPending(PendingKind::Quit)) return;
  exitStopSent_ = true;
  SendStop(false, false);
}

void TrayApp::OnStopResolved() {
  if (!exiting_ || exitQuitSent_ || exitEofSent_) return;
  SendQuit();
}

void TrayApp::FinalizeExit() {
  if (finalized_) return;
  finalized_ = true;
  CloseModalDialogs();
  if (hwnd_ != nullptr) KillTimer(hwnd_, tray::kTimerTick);
  RemoveTrayIcon();
  agent_.Cleanup();
  agentAlive_ = false;
  agentLaunching_ = false;
  agentReady_ = false;
  helloReceived_ = false;
  statusSent_ = false;
  pending_.clear();
  operationActive_ = false;
  LogTray(L"трей завершает работу");
  PostQuitMessage(0);
}

}  // namespace dcs
