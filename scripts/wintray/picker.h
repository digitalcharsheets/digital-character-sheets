// Стандартные диалоги выбора папки/файла (IFileOpenDialog, COM) и проверка
// локального фиксированного каталога для переноса данных.
#pragma once

#include <windows.h>

#include <string>

namespace dcs {

// Выбор существующей папки (FOS_PICKFOLDERS). true — пользователь выбрал
// путь в outPath; false — отмена (error пуст) или ошибка (error заполнен).
bool PickFolder(HWND owner, const std::wstring& initialDir,
                const std::wstring& title, std::wstring* outPath,
                std::wstring* error);

// Выбор архива резервной копии (*.tar.gz). filterLabel — локализованное имя
// фильтра (EN/RU).
bool PickBackupFile(HWND owner, const std::wstring& initialDir,
                    const std::wstring& title, const std::wstring& filterLabel,
                    std::wstring* outPath, std::wstring* error);

// Путь на локальном фиксированном диске: не UNC/сеть, не съёмный, не корень
// диска, не Рабочий стол и не OneDrive. Нужен как предварительная проверка
// перед moveData (агент проверяет строже).
bool IsLocalFixedFolder(const std::wstring& path);

}  // namespace dcs
