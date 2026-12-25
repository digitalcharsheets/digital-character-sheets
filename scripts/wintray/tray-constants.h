// Имена окна/мутекса/сообщений и ID меню — общий контракт трея, CLI-режимов
// (--shutdown, --open-request) и README. Менять только вместе с README.
#pragma once

#include <windows.h>

namespace dcs {
namespace tray {

inline constexpr wchar_t kWindowClass[] = L"DigitalCharsheets.Tray.Window";
inline constexpr wchar_t kWindowTitle[] = L"Digital Character Sheets Tray";
// Один экземпляр на сессию Windows и пользователя: Local\ — сессия.
inline constexpr wchar_t kMutexName[] = L"Local\\DigitalCharsheets.Tray";
// Зарегистрированные сообщения (RegisterWindowMessageW), чтобы окно трея
// понимало запросы от --shutdown и второго экземпляра.
inline constexpr wchar_t kShutdownMessageName[] =
    L"DigitalCharsheets.Tray.Shutdown";
inline constexpr wchar_t kOpenRequestMessageName[] =
    L"DigitalCharsheets.Tray.Open";
// Только для Windows-smoke (scripts/wintray/tests/windows): при
// DCS_TRAY_TEST_HOOK=1 окно принимает это сообщение и выполняет wParam как
// ID пункта меню. Без переменной окружения сообщение игнорируется.
inline constexpr wchar_t kTestCommandMessageName[] =
    L"DigitalCharsheets.Tray.TestCommand";
inline constexpr wchar_t kTaskbarCreatedMessageName[] = L"TaskbarCreated";

constexpr UINT kMsgTray = WM_APP + 1;
constexpr UINT kMsgAgentLines = WM_APP + 2;
constexpr UINT kMsgAgentEof = WM_APP + 3;
// Пост-запрос показа первого входа: не открываем модальный диалог внутри
// обработки события state (избегаем реентерабельности ApplyIncomingState).
constexpr UINT kMsgFirstRun = WM_APP + 4;
constexpr UINT kTimerTick = 1;
constexpr UINT kTrayIconId = 1;

enum MenuId : UINT {
  kMenuStatus = 1000,
  kMenuOpenApp = 1001,
  kMenuOpenConnect = 1002,
  kMenuStart = 1003,
  kMenuStop = 1004,
  kMenuRestart = 1005,
  kMenuBackup = 1006,
  kMenuRestore = 1007,
  kMenuAllowLan = 1008,
  kMenuSettings = 1009,
  kMenuOpenDataFolder = 1010,
  kMenuOpenLog = 1011,
  kMenuFirstRun = 1012,
  kMenuExit = 1013,
  kMenuAutostart = 1014,
  kMenuOpenBackup = 1015,
};

}  // namespace tray
}  // namespace dcs
