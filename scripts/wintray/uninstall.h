// CLI-режим --uninstall-data (этап 10): интерактивное удаление данных через
// Node-помощник desktop-uninstall.mjs. Трей сам файлы не удаляет.
#pragma once

#include <string>

#include "strings.h"

namespace dcs {
namespace uninstall {

// Коды возврата --uninstall-data:
//   0 — продолжать удаление (решения приняты; в т.ч. «ничего не удалять»);
//   2 — пользователь отменил (uninstaller прекращает удаление);
//   1 — ошибка (helper/JSON/picker/удаление; данные при ошибке не тронуты,
//       кроме delete_failed, где helper вернул частичное удаление).
constexpr int kUninstallOk = 0;
constexpr int kUninstallError = 1;
constexpr int kUninstallCancelled = 2;

// Выполнить режим --uninstall-data для appDir (абсолютный путь). В
// интерактивном режиме показывает последовательные MessageBox/folder picker
// и итог; при DCS_TRAY_TEST_HOOK=1 + DCS_TRAY_TEST_UNINSTALL_CHOICES/AUTO
// диалоги пропускаются, в stdout печатается JSON helper'а (см. README).
int RunUninstallData(const std::wstring& appDir, strings::Lang lang);

}  // namespace uninstall
}  // namespace dcs
