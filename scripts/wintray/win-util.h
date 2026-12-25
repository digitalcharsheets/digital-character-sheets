// Win32-утилиты трея: пути, UTF-8, журнал трея, адресный поиск процессов.
// Всё, что не переносимо, живёт здесь; json/protocol/strings от Windows не
// зависят и проверяются host-компилятором.
#pragma once

#include <windows.h>

#include <string>
#include <vector>

namespace dcs {

std::wstring Widen(const std::string& utf8);
std::string Narrow(const std::wstring& wide);

// Полный путь текущего exe и его папка (без завершающего '\', кроме корня).
std::wstring ExePath();
std::wstring DirName(const std::wstring& path);
std::wstring BaseName(const std::wstring& path);
std::wstring JoinPath(const std::wstring& dir, const std::wstring& name);

bool FileExists(const std::wstring& path);
bool DirExists(const std::wstring& path);
// Рекурсивно создать каталог; true, если каталог существует в итоге.
bool EnsureDir(const std::wstring& path);

// %LOCALAPPDATA%\DigitalCharsheets (без создания) и файлы журналов.
std::wstring LocalAppDataDir();
std::wstring TrayLogPath();
std::wstring AgentLogPath();

// Явный путь tray.log для внутреннего elevated-шага LAN: UAC-процесс не
// наследует переопределённый LOCALAPPDATA тестового окружения, поэтому outer
// передаёт повышенному helper'у `--tray-log <path>`, и оба пишут в один журнал
// (в проде это обычный %LOCALAPPDATA%\DigitalCharsheets\tray.log).
void SetTrayLogPath(const std::wstring& path);

// Дописать строку в tray.log (с меткой времени, UTF-8, best-effort).
// Секреты сюда не передаются; ротация при размере больше 1 МиБ.
void LogTray(const std::wstring& message);

// Текст системной ошибки Windows по коду (для лога и сообщений).
std::wstring WinErrorText(DWORD code);

// Текст HRESULT для сообщений пользователю (COM/ShellLink и т.п.).
std::wstring HResultText(HRESULT hr);

// Локальное время "YYYY-MM-DD HH:MM:SS".
std::wstring TimestampNow();

// Обрезать строку до maxUnits UTF-16 с «…» на конце.
std::wstring TrimText(const std::wstring& text, size_t maxUnits);

// Сравнение путей без учёта регистра: path лежит внутри dir (или равен ему).
// Граница каталога учитывается: C:\app2 не считается внутри C:\app.
bool PathStartsWithDir(const std::wstring& path, const std::wstring& dir);

// Заключить аргумент в кавычки по правилам командной строки Windows.
std::wstring QuoteArg(const std::wstring& arg);

// Текущий процесс запущен с повышенными правами (UAC).
bool IsProcessElevated();

// Процессы, чей image path лежит в appDir, кроме самого трея и
// установщика/деинсталлятора (они законно работают из папки приложения во
// время обновления/удаления), а также кроме собственного процесса helper'а и
// его цепочки предков (ppid). Предок из appDir — это, например, smoke/CI-раннер
// `runtime\node.exe`, который запустил `dcs-tray.exe --shutdown` и ждёт его
// выхода; он не «старая консольная версия». Чужие/отдельные node.exe из appDir
// (не предки helper'а) по-прежнему находятся. Возвращает строки
// "<image> (PID N)". Чужие node.exe/cmd.exe по имени не ищутся и не убиваются.
std::vector<std::wstring> FindAppDirProcesses(const std::wstring& appDir);

// Разбор строки аргументов без CommandLineToArgvW (нужен только для
// --app-dir): берёт значение следующего аргумента. Возвращает false, если
// значения нет.
bool IsAbsolutePath(const std::wstring& path);

}  // namespace dcs
