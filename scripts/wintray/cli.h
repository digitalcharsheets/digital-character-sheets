// CLI-режимы dcs-tray.exe: --shutdown, --allow-lan/--remove-lan (с UAC),
// --uninstall-data (интерактивное удаление данных, см. uninstall.h),
// --help/--version. Здесь же — общая для меню трея операция LAN-правила.
#pragma once

#include <windows.h>

#include <string>

#include "strings.h"

namespace dcs {
namespace cli {

enum class LanMode { Allow, Remove };

// Коды возврата LAN-режимов:
//   0 — правило изменено (или уже отсутствует для remove);
//   1 — ошибка (netsh/неожиданный код);
//   2 — UAC отменён пользователем;
//   3 — не найден <appDir>\runtime\node.exe (только allow);
//   4 — внутренний elevated-режим запущен без прав администратора.
constexpr int kLanOk = 0;
constexpr int kLanError = 1;
constexpr int kLanUacCancelled = 2;
constexpr int kLanNodeMissing = 3;
constexpr int kLanNotElevated = 4;

// Коды возврата --shutdown:
//   0 — трей не был запущен (или остановлен; без --report-running);
//   1 — таймаут/ошибка (в т.ч. трей завершился с ненулевым кодом);
//   2 — найдены процессы из папки приложения (старая консольная версия);
//   4 — трей был запущен и штатно остановлен (только с --report-running).
constexpr int kShutdownOk = 0;
constexpr int kShutdownError = 1;
constexpr int kShutdownOldProcesses = 2;
constexpr int kShutdownWasRunning = 4;

// Изменить правило брандмауэра «Digital Character Sheets (LAN)» для
// <appDir>\runtime\node.exe (profile=private). Для Remove сначала
// проверяет netsh show: если правила нет, возвращает 0 без UAC. Иначе без
// прав администратора запускает себя через ShellExecuteExW runas с внутренним
// флагом --allow-lan-elevated/--remove-lan-elevated и ждёт код возврата.
// Ничего не печатает; вызывающий (CLI или меню) показывает сообщение.
// lang — разрешённый язык вызова; внешний LAN-шаг передаёт повышенному
// helper'у конкретный en|ru.
int RunLan(LanMode mode, const std::wstring& appDir, bool elevatedInternal,
           strings::Lang lang);

// Обёртки для wWinMain: печатают диагностику в stderr и возвращают код.
// lang — --lang > desktop.json > Windows (см. language.h).
int RunLanCommand(LanMode mode, const std::wstring& appDir,
                  bool elevatedInternal, strings::Lang lang);
int RunShutdownCommand(const std::wstring& appDir, bool reportRunning,
                       strings::Lang lang);
int RunHelp(strings::Lang lang);
int RunVersion(strings::Lang lang);
// Прямой UTF-8 вывод в stdout/stderr (для JSON helper'а в test-режиме
// --uninstall-data); подключается к родительской консоли, если её нет.
void WriteRawStd(DWORD which, const std::string& utf8);
// Сообщение об ошибке аргументов в stderr (локализованный префикс/подсказка);
// возвращает 64 (EX_USAGE).
int RunUsageError(const std::wstring& detail, strings::Lang lang);

}  // namespace cli
}  // namespace dcs
