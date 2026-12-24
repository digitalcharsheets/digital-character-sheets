// Версия сборки в C++: генерируется build-wintray.mjs в build/tray-version.h и
// подключается через -I build. Ручная сборка без скрипта получает dev-строку.
#pragma once

#if defined(__has_include)
#if __has_include("tray-version.h")
#include "tray-version.h"
#endif
#endif

#ifndef DCS_VERSION_WSTRING
#define DCS_VERSION_WSTRING L"0.0.0-dev"
#endif
#ifndef DCS_VERSION_STRING
#define DCS_VERSION_STRING "0.0.0-dev"
#endif
