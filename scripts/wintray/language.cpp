// Чтение desktop.json.language и разрешение языка трея/CLI. Файл читается
// напрямую (не через агента): язык нужен до старта агента и в CLI-режимах,
// включая --help/--version/--uninstall-data. Битый/отсутствующий файл или
// неизвестное значение — auto (язык Windows), без ошибок пользователю.
#include "language.h"

#include <windows.h>

#include <string>
#include <vector>

#include "json.h"
#include "win-util.h"

namespace dcs {
namespace language {
namespace {

constexpr LONGLONG kMaxSettingsBytes = 1024 * 1024;

std::string ReadFileUtf8(const std::wstring& path) {
  HANDLE file = CreateFileW(path.c_str(), GENERIC_READ,
                            FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                            OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (file == INVALID_HANDLE_VALUE) return std::string();
  LARGE_INTEGER size{};
  if (!GetFileSizeEx(file, &size) || size.QuadPart <= 0 ||
      size.QuadPart > kMaxSettingsBytes) {
    CloseHandle(file);
    return std::string();
  }
  std::string data(static_cast<size_t>(size.QuadPart), '\0');
  DWORD total = 0;
  while (total < data.size()) {
    DWORD read = 0;
    if (!ReadFile(file, &data[total], static_cast<DWORD>(data.size() - total),
                  &read, nullptr) ||
        read == 0) {
      break;
    }
    total += read;
  }
  CloseHandle(file);
  data.resize(total);
  return data;
}

Choice ParseDesktopJson(const std::string& text) {
  JsonValue root;
  if (!ParseJson(text, root) || !root.IsObject()) return Choice::Auto;
  const JsonValue* lang = root.Find("language");
  if (lang == nullptr || !lang->IsString()) return Choice::Auto;
  Choice choice = Choice::Auto;
  if (!ParseChoice(Widen(lang->stringValue), &choice)) return Choice::Auto;
  return choice;
}

}  // namespace

Choice SystemChoice() {
  return strings::DetectLang(GetUserDefaultUILanguage()) == strings::Lang::Ru
             ? Choice::Ru
             : Choice::En;
}

strings::Lang ToLang(Choice choice) {
  if (choice == Choice::Auto) choice = SystemChoice();
  return choice == Choice::Ru ? strings::Lang::Ru : strings::Lang::En;
}

std::wstring DesktopSettingsPath() {
  return JoinPath(LocalAppDataDir(), L"desktop.json");
}

Choice ReadDesktopChoice() {
  std::string text = ReadFileUtf8(DesktopSettingsPath());
  if (text.empty()) return Choice::Auto;
  // UTF-8 BOM (например, файл отредактировали в Блокноте) не должен ломать
  // разбор: без него язык молча откатился бы в auto.
  if (text.size() >= 3 && static_cast<unsigned char>(text[0]) == 0xEF &&
      static_cast<unsigned char>(text[1]) == 0xBB &&
      static_cast<unsigned char>(text[2]) == 0xBF) {
    text.erase(0, 3);
  }
  return ParseDesktopJson(text);
}

Choice EffectiveChoice(bool hasOverride, Choice overrideChoice) {
  Choice choice = hasOverride ? overrideChoice : ReadDesktopChoice();
  return choice == Choice::Auto ? SystemChoice() : choice;
}

strings::Lang ResolveLanguage(bool hasOverride, Choice overrideChoice) {
  return ToLang(EffectiveChoice(hasOverride, overrideChoice));
}

strings::Lang ResolveLanguage(Choice choice) { return ToLang(choice); }

}  // namespace language
}  // namespace dcs
