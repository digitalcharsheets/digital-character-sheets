// CLI-режимы dcs-tray.exe: --shutdown, --allow-lan/--remove-lan (с UAC),
// --help/--version. Здесь же — общая для меню трея операция LAN-правила.
#pragma once

#include <windows.h>

#include <string>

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
// <appDir>\runtime\node.exe (profile=private). Без прав администратора
// запускает себя через ShellExecuteExW runas с внутренним флагом
// --allow-lan-elevated/--remove-lan-elevated и ждёт код возврата.
// Ничего не печатает; вызывающий (CLI или меню) показывает сообщение.
int RunLan(LanMode mode, const std::wstring& appDir, bool elevatedInternal);

// Обёртки для wWinMain: печатают диагностику в stderr и возвращают код.
int RunLanCommand(LanMode mode, const std::wstring& appDir,
                  bool elevatedInternal);
int RunShutdownCommand(const std::wstring& appDir,
                       bool reportRunning = false);
int RunHelp();
int RunVersion();
// Сообщение об ошибке аргументов в stderr (локализованный префикс/подсказка);
// возвращает 64 (EX_USAGE).
int RunUsageError(const std::wstring& detail);

}  // namespace cli
}  // namespace dcs
