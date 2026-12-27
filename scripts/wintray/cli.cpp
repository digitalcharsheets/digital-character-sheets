#include "cli.h"

#include <shellapi.h>

#include <vector>

#include "strings.h"
#include "tray-constants.h"
#include "version-info.h"
#include "win-util.h"

namespace dcs {
namespace cli {

void WriteRawStd(DWORD which, const std::string& utf8) {
  HANDLE handle = GetStdHandle(which);
  if (handle == nullptr || handle == INVALID_HANDLE_VALUE) {
    // GUI-subsystem не имеет консоли сам по себе; если нас запустили из
    // cmd/PowerShell, подключаемся к родительской консоли для --help/ошибок.
    if (AttachConsole(ATTACH_PARENT_PROCESS)) {
      handle = GetStdHandle(which);
    }
  }
  if (handle == nullptr || handle == INVALID_HANDLE_VALUE) return;
  DWORD written = 0;
  WriteFile(handle, utf8.data(), static_cast<DWORD>(utf8.size()), &written,
            nullptr);
}

namespace {

// --shutdown ждёт не дольше, чем самый долгий штатный путь выхода трея
// (stop 30 c + quit 20 c + выход агента 40 c = 90 c) плюс запас.
constexpr ULONGLONG kShutdownWaitMs = 100000;
constexpr ULONGLONG kShutdownWindowRetryMs = 3000;
constexpr ULONGLONG kLanWaitMs = 90000;
constexpr ULONGLONG kNetshTimeoutMs = 60000;

void WriteStd(DWORD which, const std::wstring& text) {
  WriteRawStd(which, Narrow(text));
}

void Out(const std::wstring& text) { WriteStd(STD_OUTPUT_HANDLE, text); }
void Err(const std::wstring& text) { WriteStd(STD_ERROR_HANDLE, text); }

std::wstring ErrorLine(const std::wstring& message, strings::Lang lang) {
  return std::wstring(strings::Get(strings::Str::CliErrorPrefix, lang)) +
         message + L"\n";
}

bool RunProcessHidden(const std::wstring& application,
                      const std::wstring& commandLine, ULONGLONG timeoutMs,
                      DWORD* exitCode) {
  STARTUPINFOW startup{};
  startup.cb = sizeof(startup);
  startup.dwFlags = STARTF_USESHOWWINDOW;
  startup.wShowWindow = SW_HIDE;
  PROCESS_INFORMATION process{};
  std::vector<wchar_t> buffer(commandLine.begin(), commandLine.end());
  buffer.push_back(L'\0');
  const BOOL created = CreateProcessW(
      application.empty() ? nullptr : application.c_str(), buffer.data(),
      nullptr, nullptr, FALSE, CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT,
      nullptr, nullptr, &startup, &process);
  if (!created) {
    LogTray(L"не удалось запустить процесс: " + application + L": " +
            WinErrorText(GetLastError()));
    return false;
  }
  const DWORD wait =
      WaitForSingleObject(process.hProcess, static_cast<DWORD>(timeoutMs));
  bool ok = wait == WAIT_OBJECT_0;
  if (ok) {
    DWORD code = 0;
    ok = GetExitCodeProcess(process.hProcess, &code) != FALSE;
    if (exitCode != nullptr) *exitCode = code;
  } else {
    LogTray(L"процесс не завершился за таймаут: " + application);
    TerminateProcess(process.hProcess, 1);
    WaitForSingleObject(process.hProcess, 1000);
    if (exitCode != nullptr) *exitCode = 1;
  }
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return ok;
}

std::wstring NetshPath() {
  wchar_t windowsDir[MAX_PATH] = {0};
  const UINT length = GetWindowsDirectoryW(windowsDir, MAX_PATH);
  const std::wstring root = length > 0 ? std::wstring(windowsDir, length)
                                       : std::wstring(L"C:\\Windows");
  return JoinPath(JoinPath(root, L"System32"), L"netsh.exe");
}

std::wstring RuleName() { return L"Digital Character Sheets (LAN)"; }

enum class RuleState { Present, Absent, Unknown };

// netsh show rule возвращает 0, если правило есть, и 1, если совпадений нет;
// остальные коды/таймаут считаем неопределённостью, а не «правила нет».
RuleState QueryRule(DWORD* exitCode) {
  const std::wstring netsh = NetshPath();
  const std::wstring command = QuoteArg(netsh) +
                               L" advfirewall firewall show rule name=\"" +
                               RuleName() + L"\"";
  DWORD code = 1;
  if (!RunProcessHidden(netsh, command, kNetshTimeoutMs, &code)) {
    if (exitCode != nullptr) *exitCode = code;
    return RuleState::Unknown;
  }
  if (exitCode != nullptr) *exitCode = code;
  if (code == 0) return RuleState::Present;
  if (code == 1) return RuleState::Absent;
  return RuleState::Unknown;
}

bool DeleteRule(DWORD* exitCode) {
  const std::wstring netsh = NetshPath();
  const std::wstring command = QuoteArg(netsh) +
                               L" advfirewall firewall delete rule name=\"" +
                               RuleName() + L"\"";
  return RunProcessHidden(netsh, command, kNetshTimeoutMs, exitCode);
}

bool AddRule(const std::wstring& nodePath, DWORD* exitCode) {
  const std::wstring netsh = NetshPath();
  // Командная строка — как её собрал бы cmd: кавычки вокруг имени правила и
  // пути program, чтобы пробелы/кириллица не разорвали аргумент.
  const std::wstring command =
      QuoteArg(netsh) + L" advfirewall firewall add rule name=\"" + RuleName() +
      L"\" dir=in action=allow program=\"" + nodePath +
      L"\" profile=private enable=yes";
  return RunProcessHidden(netsh, command, kNetshTimeoutMs, exitCode);
}

// Применение правила в уже повышенном процессе (или когда трей/CLI запущен
// администратором). Возвращает kLanOk/kLanError/kLanNodeMissing.
int ApplyFirewallRule(LanMode mode, const std::wstring& appDir) {
  const std::wstring nodePath = JoinPath(appDir, L"runtime\\node.exe");
  if (mode == LanMode::Allow && !FileExists(nodePath)) {
    LogTray(L"LAN: не найден " + nodePath);
    return kLanNodeMissing;
  }
  DWORD showCode = 1;
  RuleState state = QueryRule(&showCode);
  LogTray(std::wstring(L"LAN: правило ") + RuleName() + L": show exit=" +
          std::to_wstring(showCode) +
          (state == RuleState::Present  ? L" (есть)"
           : state == RuleState::Absent ? L" (нет)"
                                        : L" (неизвестно)"));

  if (mode == LanMode::Remove) {
    if (state == RuleState::Absent) return kLanOk;
    if (state == RuleState::Unknown) {
      LogTray(L"LAN: не удалось определить наличие правила");
      return kLanError;
    }
    DWORD deleteCode = 1;
    const bool ran = DeleteRule(&deleteCode);
    LogTray(L"LAN: delete exit=" + std::to_wstring(deleteCode));
    DWORD afterCode = 1;
    const RuleState after = QueryRule(&afterCode);
    if (after == RuleState::Absent) return kLanOk;
    if (after == RuleState::Present) {
      LogTray(L"LAN: правило осталось после delete");
      return kLanError;
    }
    // show не дал ответа: доверяем коду удаления, если netsh завершился.
    return (ran && deleteCode == 0) ? kLanOk : kLanError;
  }

  // allow: сначала удаляем прежнее правило (оно могло ссылаться на старый путь
  // после переустановки), затем добавляем актуальное и проверяем show.
  if (state == RuleState::Present) {
    DWORD deleteCode = 1;
    DeleteRule(&deleteCode);
    LogTray(L"LAN: удалено старое правило, exit=" +
            std::to_wstring(deleteCode));
  }
  DWORD addCode = 1;
  AddRule(nodePath, &addCode);
  LogTray(L"LAN: add exit=" + std::to_wstring(addCode) + L", program=" +
          nodePath);
  DWORD checkCode = 1;
  const RuleState after = QueryRule(&checkCode);
  if (after == RuleState::Present) return kLanOk;
  LogTray(L"LAN: правило не появилось после add (show exit=" +
          std::to_wstring(checkCode) + L")");
  return kLanError;
}

std::vector<std::wstring> WaitAndFindAppDirProcesses(const std::wstring& appDir,
                                                     ULONGLONG graceMs) {
  const ULONGLONG deadline = GetTickCount64() + graceMs;
  for (;;) {
    std::vector<std::wstring> found = FindAppDirProcesses(appDir);
    if (!found.empty()) return found;
    if (GetTickCount64() >= deadline) return found;
    Sleep(150);
  }
}

void ReportOldProcesses(const std::vector<std::wstring>& processes,
                        strings::Lang lang) {
  Err(ErrorLine(strings::Get(strings::Str::CliShutdownOldProcesses, lang),
                lang));
  for (const std::wstring& process : processes) {
    Err(L"  " + process + L"\n");
  }
  Err(std::wstring(strings::Get(strings::Str::CliShutdownOldHint, lang)) +
      L"\n");
}

}  // namespace

int RunLan(LanMode mode, const std::wstring& appDir, bool elevatedInternal,
           strings::Lang lang) {
  if (elevatedInternal) {
    if (!IsProcessElevated()) {
      LogTray(L"LAN(elevated): процесс запущен без прав администратора");
      return kLanNotElevated;
    }
    return ApplyFirewallRule(mode, appDir);
  }
  // Remove при отсутствии правила не требует прав администратора: проверяем
  // netsh show до UAC. Unknown (netsh не ответил/ошибка) — идём обычным путём
  // через elevation, чтобы не пропустить существующее правило.
  if (mode == LanMode::Remove) {
    DWORD showCode = 1;
    const RuleState existing = QueryRule(&showCode);
    if (existing == RuleState::Absent) {
      LogTray(L"LAN: правило отсутствует, UAC не нужен");
      return kLanOk;
    }
  }
  const std::wstring nodePath = JoinPath(appDir, L"runtime\\node.exe");
  if (mode == LanMode::Allow && !FileExists(nodePath)) {
    LogTray(L"LAN: не найден " + nodePath);
    return kLanNodeMissing;
  }
  if (IsProcessElevated()) {
    // Установщик/консоль администратора: UAC не нужен, применяем напрямую.
    return ApplyFirewallRule(mode, appDir);
  }

  const std::wstring exe = ExePath();
  const std::wstring directory = DirName(exe);
  std::wstring parameters = mode == LanMode::Allow ? L"--allow-lan-elevated"
                                                   : L"--remove-lan-elevated";
  if (!appDir.empty()) {
    parameters += L" --app-dir " + QuoteArg(appDir);
  }
  // UAC-процесс не наследует переопределённый LOCALAPPDATA (Windows-smoke
  // изолирует профиль через env); передаём явный путь журнала, чтобы
  // elevated-ветка писала туда же, куда и outer. В проде это обычный
  // %LOCALAPPDATA%\DigitalCharsheets\tray.log.
  parameters += L" --tray-log " + QuoteArg(TrayLogPath());
  // Язык сообщений повышенного шага: только конкретный en|ru, не auto.
  parameters += lang == strings::Lang::Ru ? L" --lang ru" : L" --lang en";
  SHELLEXECUTEINFOW info{};
  info.cbSize = sizeof(info);
  info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
  info.hwnd = nullptr;
  info.lpVerb = L"runas";
  info.lpFile = exe.c_str();
  info.lpParameters = parameters.c_str();
  info.lpDirectory = directory.c_str();
  info.nShow = SW_HIDE;
  LogTray(L"LAN: запрашиваю повышение прав (UAC): " + parameters);
  if (!ShellExecuteExW(&info)) {
    const DWORD error = GetLastError();
    if (error == ERROR_CANCELLED) {
      LogTray(L"LAN: UAC отменён пользователем");
      return kLanUacCancelled;
    }
    LogTray(L"LAN: ShellExecuteExW не удался: " + WinErrorText(error));
    return kLanError;
  }
  if (info.hProcess == nullptr) {
    LogTray(L"LAN: повышенный процесс не запущен (нет хэндла)");
    return kLanError;
  }
  const DWORD wait =
      WaitForSingleObject(info.hProcess, static_cast<DWORD>(kLanWaitMs));
  DWORD childCode = 1;
  if (wait == WAIT_OBJECT_0) {
    GetExitCodeProcess(info.hProcess, &childCode);
  } else {
    LogTray(L"LAN: повышенный процесс не завершился за таймаут");
    TerminateProcess(info.hProcess, 1);
    WaitForSingleObject(info.hProcess, 1000);
  }
  CloseHandle(info.hProcess);
  LogTray(L"LAN: код повышенного процесса " + std::to_wstring(childCode));
  if (wait != WAIT_OBJECT_0) return kLanError;
  switch (childCode) {
    case kLanOk:
      return kLanOk;
    case kLanNodeMissing:
      return kLanNodeMissing;
    default:
      return kLanError;
  }
}

int RunLanCommand(LanMode mode, const std::wstring& appDir,
                  bool elevatedInternal, strings::Lang lang) {
  const int code = RunLan(mode, appDir, elevatedInternal, lang);
  if (code == kLanOk) return kLanOk;
  std::wstring message;
  switch (code) {
    case kLanUacCancelled:
      message = strings::Get(strings::Str::CliUacCancelled, lang);
      break;
    case kLanNodeMissing:
      message = strings::Get(strings::Str::LanNodeMissing, lang);
      break;
    case kLanNotElevated:
      message = strings::Get(strings::Str::CliElevationFailed, lang);
      break;
    default:
      message = strings::Get(strings::Str::LanFailed, lang);
      break;
  }
  Err(ErrorLine(message, lang));
  return code == kLanNotElevated ? kLanError : code;
}

int RunShutdownCommand(const std::wstring& appDir, bool reportRunning,
                       strings::Lang lang) {
  LogTray(L"--shutdown: appDir=" + appDir +
          (reportRunning ? L" (--report-running)" : L""));
  const UINT shutdownMessage =
      RegisterWindowMessageW(tray::kShutdownMessageName);

  // Окно ищем по классу, а не по пути своего exe: установщик может запустить
  // новый helper из $PLUGINSDIR, пока работает старый трей из $INSTDIR.
  HWND hwnd = nullptr;
  const ULONGLONG windowDeadline = GetTickCount64() + kShutdownWindowRetryMs;
  for (;;) {
    hwnd = FindWindowW(tray::kWindowClass, nullptr);
    if (hwnd != nullptr) break;
    if (GetTickCount64() >= windowDeadline) break;
    Sleep(100);
  }

  if (hwnd != nullptr) {
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    HANDLE process = OpenProcess(
        SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (process != nullptr) {
      if (shutdownMessage != 0) {
        PostMessageW(hwnd, shutdownMessage, 0, 0);
      }
      LogTray(L"--shutdown: окно трея найдено, PID " + std::to_wstring(pid) +
              L", жду выхода");
      const DWORD wait =
          WaitForSingleObject(process, static_cast<DWORD>(kShutdownWaitMs));
      DWORD trayExitCode = 0;
      if (wait == WAIT_OBJECT_0) {
        GetExitCodeProcess(process, &trayExitCode);
      }
      CloseHandle(process);
      if (wait != WAIT_OBJECT_0) {
        LogTray(L"--shutdown: таймаут ожидания выхода трея");
        Err(ErrorLine(strings::Get(strings::Str::CliShutdownTimeout, lang),
                      lang));
        return kShutdownError;
      }
      const std::vector<std::wstring> remaining =
          WaitAndFindAppDirProcesses(appDir, 1500);
      if (!remaining.empty()) {
        ReportOldProcesses(remaining, lang);
        return kShutdownOldProcesses;
      }
      if (trayExitCode != 0) {
        LogTray(L"--shutdown: трей завершился с кодом " +
                std::to_wstring(trayExitCode));
        Err(ErrorLine(std::wstring(strings::Get(
                          strings::Str::CliShutdownExitCode, lang)) +
                          L" " + std::to_wstring(trayExitCode) + L".",
                      lang));
        return kShutdownError;
      }
      LogTray(L"--shutdown: трей остановлен, процессов из appDir нет");
      return reportRunning ? kShutdownWasRunning : kShutdownOk;
    }
    // Процесс завершился между поиском окна и OpenProcess — идём по ветке
    // «окна нет» и проверяем остатки дерева.
    LogTray(L"--shutdown: окно найдено, но процесс уже завершился");
  }

  const std::vector<std::wstring> remaining =
      WaitAndFindAppDirProcesses(appDir, 1000);
  if (!remaining.empty()) {
    ReportOldProcesses(remaining, lang);
    return kShutdownOldProcesses;
  }
  LogTray(L"--shutdown: трей не запущен, процессов из appDir нет");
  return kShutdownOk;
}

int RunHelp(strings::Lang lang) {
  Out(std::wstring(strings::Get(strings::Str::CliHelp, lang)));
  return 0;
}

int RunVersion(strings::Lang lang) {
  Out(std::wstring(strings::Get(strings::Str::AppName, lang)) + L" " +
      strings::Get(strings::Str::CliVersionSuffix, lang) + L" " +
      DCS_VERSION_WSTRING + L" (protocol 1)\n");
  return 0;
}

int RunUsageError(const std::wstring& detail, strings::Lang lang) {
  Err(ErrorLine(detail, lang));
  Err(std::wstring(strings::Get(strings::Str::CliTryHelp, lang)) + L"\n");
  return 64;
}

}  // namespace cli
}  // namespace dcs
