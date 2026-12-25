// Точка входа dcs-tray.exe (GUI-subsystem, без консоли).
// Режимы: обычный трей, --background, --shutdown, --allow-lan/--remove-lan
// (с self-elevation), --uninstall-data (интерактивное удаление данных),
// внутренние --allow-lan-elevated/--remove-lan-elevated, --help, --version.
// Разбор аргументов и коды возврата описаны в README.md.
#include <windows.h>

#include <commctrl.h>
#include <shellapi.h>

#include <string>
#include <vector>

#include "cli.h"
#include "language.h"
#include "strings.h"
#include "tray-app.h"
#include "tray-constants.h"
#include "uninstall.h"
#include "win-util.h"

namespace {

enum class Mode {
  None,
  Help,
  Version,
  Shutdown,
  AllowLan,
  RemoveLan,
  AllowLanElevated,
  RemoveLanElevated,
  UninstallData,
};

int RunGui(HINSTANCE instance, bool background) {
  // Один экземпляр на сессию/пользователя: Local\-мутекс живёт до выхода
  // трея; второй экземпляр не создаёт второе дерево процессов.
  HANDLE mutex = CreateMutexW(nullptr, TRUE, dcs::tray::kMutexName);
  const DWORD createError = GetLastError();
  if (mutex == nullptr) {
    dcs::LogTray(L"не удалось создать mutex одного экземпляра: " +
                 dcs::WinErrorText(createError));
    return 1;
  }
  if (createError == ERROR_ALREADY_EXISTS) {
    if (!background) {
      // Второй обычный запуск просит работающий трей открыть браузер.
      const UINT openMessage =
          RegisterWindowMessageW(dcs::tray::kOpenRequestMessageName);
      HWND existing = nullptr;
      for (int attempt = 0; attempt < 20 && existing == nullptr; ++attempt) {
        existing = FindWindowW(dcs::tray::kWindowClass, nullptr);
        if (existing == nullptr) Sleep(100);
      }
      if (existing != nullptr && openMessage != 0) {
        PostMessageW(existing, openMessage, 0, 0);
        dcs::LogTray(L"второй экземпляр: попросил открыть браузер");
      } else {
        dcs::LogTray(L"второй экземпляр: окно трея не найдено");
      }
    } else {
      dcs::LogTray(L"второй экземпляр с --background: выхожу без браузера");
    }
    CloseHandle(mutex);
    return 0;
  }

  INITCOMMONCONTROLSEX controls{};
  controls.dwSize = sizeof(controls);
  controls.dwICC = ICC_STANDARD_CLASSES | ICC_WIN95_CLASSES;
  InitCommonControlsEx(&controls);

  dcs::TrayApp app(instance, background);
  if (!app.Create()) {
    CloseHandle(mutex);
    return 1;
  }
  const int code = app.Run();
  CloseHandle(mutex);
  return code;
}

std::wstring TrimTrailingSeparators(std::wstring path) {
  while (path.size() > 1 && (path.back() == L'\\' || path.back() == L'/')) {
    if (path.size() == 3 && path[1] == L':') break;
    path.pop_back();
  }
  return path;
}

}  // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int) {
  int argc = 0;
  LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  std::vector<std::wstring> args;
  if (argv != nullptr) {
    for (int i = 1; i < argc; ++i) args.emplace_back(argv[i]);
    LocalFree(argv);
  }

  Mode mode = Mode::None;
  bool background = false;
  bool reportRunning = false;
  bool trayLogGiven = false;
  std::wstring trayLogPath;
  bool conflict = false;
  bool appDirGiven = false;
  std::wstring appDir;
  bool hasLang = false;
  dcs::language::Choice langChoice = dcs::language::Choice::Auto;

  // Язык сообщений об ошибках разбора: --lang, если уже разобран, иначе
  // desktop.json/Windows. Для ошибок самого --lang — язык до переопределения.
  auto currentLang = [&]() {
    return dcs::language::ResolveLanguage(hasLang, langChoice);
  };

  auto setMode = [&](Mode next) {
    if (mode != Mode::None) {
      conflict = true;
    } else {
      mode = next;
    }
  };

  for (size_t i = 0; i < args.size(); ++i) {
    const std::wstring& arg = args[i];
    if (arg == L"--background") {
      background = true;
    } else if (arg == L"--report-running") {
      reportRunning = true;
    } else if (arg == L"--shutdown") {
      setMode(Mode::Shutdown);
    } else if (arg == L"--allow-lan") {
      setMode(Mode::AllowLan);
    } else if (arg == L"--remove-lan") {
      setMode(Mode::RemoveLan);
    } else if (arg == L"--uninstall-data") {
      setMode(Mode::UninstallData);
    } else if (arg == L"--allow-lan-elevated") {
      setMode(Mode::AllowLanElevated);
    } else if (arg == L"--remove-lan-elevated") {
      setMode(Mode::RemoveLanElevated);
    } else if (arg == L"--tray-log") {
      // Внутренний аргумент elevated-шага LAN: явный путь tray.log.
      if (i + 1 >= args.size()) {
        return dcs::cli::RunUsageError(
            dcs::strings::Get(dcs::strings::Str::CliTrayLogMissing,
                              currentLang()),
            currentLang());
      }
      if (trayLogGiven) conflict = true;
      trayLogPath = args[++i];
      trayLogGiven = true;
    } else if (arg == L"--lang") {
      if (i + 1 >= args.size()) {
        return dcs::cli::RunUsageError(
            dcs::strings::Get(dcs::strings::Str::CliLangMissing,
                              currentLang()),
            currentLang());
      }
      const std::wstring value = args[++i];
      dcs::language::Choice parsed = dcs::language::Choice::Auto;
      if (!dcs::language::ParseChoice(value, &parsed)) {
        return dcs::cli::RunUsageError(
            std::wstring(dcs::strings::Get(dcs::strings::Str::CliLangInvalid,
                                           currentLang())) +
                L" (" + value + L")",
            currentLang());
      }
      if (hasLang) {
        conflict = true;
      } else {
        hasLang = true;
        langChoice = parsed;
      }
    } else if (arg == L"--app-dir") {
      if (i + 1 >= args.size()) {
        return dcs::cli::RunUsageError(
            dcs::strings::Get(dcs::strings::Str::CliAppDirMissing,
                              currentLang()),
            currentLang());
      }
      if (appDirGiven) conflict = true;
      appDir = TrimTrailingSeparators(args[++i]);
      appDirGiven = true;
    } else if (arg == L"--help" || arg == L"-h" || arg == L"/?") {
      setMode(Mode::Help);
    } else if (arg == L"--version") {
      setMode(Mode::Version);
    } else {
      return dcs::cli::RunUsageError(
          std::wstring(dcs::strings::Get(dcs::strings::Str::CliUnknownArgument,
                                         currentLang())) +
              L": " + arg,
          currentLang());
    }
  }

  // Разрешённый язык вызова: --lang > desktop.json > Windows. Никогда auto.
  const dcs::strings::Lang lang =
      dcs::language::ResolveLanguage(hasLang, langChoice);
  const std::wstring conflictMessage =
      dcs::strings::Get(dcs::strings::Str::CliConflictingArguments, lang);
  if (conflict) return dcs::cli::RunUsageError(conflictMessage, lang);
  // --report-running имеет смысл только вместе с --shutdown (в т.ч. не
  // сочетается с GUI-режимом, --help/--version и LAN).
  if (reportRunning && mode != Mode::Shutdown) {
    return dcs::cli::RunUsageError(conflictMessage, lang);
  }

  if (mode == Mode::Help || mode == Mode::Version) {
    if (background || appDirGiven) {
      return dcs::cli::RunUsageError(conflictMessage, lang);
    }
    // --lang допустим для help/version: печатаем на выбранном языке.
    return mode == Mode::Help ? dcs::cli::RunHelp(lang)
                              : dcs::cli::RunVersion(lang);
  }

  if (trayLogGiven && !trayLogPath.empty()) {
    dcs::SetTrayLogPath(trayLogPath);
  }

  if (mode == Mode::None) {
    if (appDirGiven) return dcs::cli::RunUsageError(conflictMessage, lang);
    // Язык GUI-трея задаётся desktop.json (и меняется в окне параметров);
    // --lang для уже запущенного GUI/--background не поддерживается.
    if (hasLang) {
      return dcs::cli::RunUsageError(
          dcs::strings::Get(dcs::strings::Str::CliLangGuiConflict, lang), lang);
    }
    return RunGui(instance, background);
  }

  // CLI-режимы: --background с ними не сочетается.
  if (background) return dcs::cli::RunUsageError(conflictMessage, lang);

  std::wstring targetDir;
  if (appDirGiven) {
    if (!dcs::IsAbsolutePath(appDir)) {
      return dcs::cli::RunUsageError(
          dcs::strings::Get(dcs::strings::Str::CliAppDirInvalid, lang), lang);
    }
    targetDir = appDir;
  } else {
    targetDir = dcs::DirName(dcs::ExePath());
  }

  switch (mode) {
    case Mode::Shutdown:
      return dcs::cli::RunShutdownCommand(targetDir, reportRunning, lang);
    case Mode::AllowLan:
      return dcs::cli::RunLanCommand(dcs::cli::LanMode::Allow, targetDir,
                                     false, lang);
    case Mode::RemoveLan:
      return dcs::cli::RunLanCommand(dcs::cli::LanMode::Remove, targetDir,
                                     false, lang);
    case Mode::AllowLanElevated:
      return dcs::cli::RunLanCommand(dcs::cli::LanMode::Allow, targetDir,
                                     true, lang);
    case Mode::RemoveLanElevated:
      return dcs::cli::RunLanCommand(dcs::cli::LanMode::Remove, targetDir,
                                     true, lang);
    case Mode::UninstallData:
      return dcs::uninstall::RunUninstallData(targetDir, lang);
    case Mode::Help:
    case Mode::Version:
    case Mode::None:
    default:
      return 64;
  }
}
