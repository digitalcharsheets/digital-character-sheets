// Автозапуск трея: ярлык в Startup текущего пользователя
// (%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Digital Character
// Sheets.lnk)
// -> <appDir>\dcs-tray.exe --background.
// Источник истины — наличие ярлыка; реестр и планировщик не используются.
#pragma once

#include <windows.h>

#include <string>

namespace dcs {

// Полный путь к ярлыку автозапуска; пусто, если %APPDATA% не определён.
std::wstring StartupShortcutPath();

// Включён ли автозапуск (существует ли ярлык).
bool IsAutostartEnabled();

// Создать или удалить ярлык. При ошибке возвращает false и заполняет error
// текстом причины (для сообщения пользователю); путь и аргументы — от
// текущего exe (ExePath()), аргумент --background.
bool SetAutostartEnabled(bool enabled, std::wstring* error);

}  // namespace dcs
