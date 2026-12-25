// Выбор языка интерфейса трея/CLI: desktop.json.language ("auto"|"en"|"ru",
// default auto) и разрешение в strings::Lang. Парсер значения — header-only,
// чтобы его можно было проверить host-компилятором в selftest; чтение файла и
// язык Windows — в language.cpp.
#pragma once

#include <string>

#include "strings.h"

namespace dcs {
namespace language {

enum class Choice { Auto = 0, En = 1, Ru = 2 };

inline std::wstring TrimLower(const std::wstring& text) {
  size_t begin = 0;
  size_t end = text.size();
  while (begin < end && (text[begin] == L' ' || text[begin] == L'\t' ||
                         text[begin] == L'\r' || text[begin] == L'\n')) {
    ++begin;
  }
  while (end > begin && (text[end - 1] == L' ' || text[end - 1] == L'\t' ||
                         text[end - 1] == L'\r' || text[end - 1] == L'\n')) {
    --end;
  }
  std::wstring result = text.substr(begin, end - begin);
  for (wchar_t& ch : result) {
    if (ch >= L'A' && ch <= L'Z') ch = static_cast<wchar_t>(ch - L'A' + L'a');
  }
  return result;
}

// Строгое значение настройки: "auto" (без учёта регистра/пробелов), "en", "ru".
// Всё остальное (включая пустую строку) — false: вызывающий решает, это
// ошибка CLI или «битый desktop.json → auto».
inline bool ParseChoice(const std::wstring& text, Choice* out) {
  if (out == nullptr) return false;
  const std::wstring value = TrimLower(text);
  if (value == L"auto") {
    *out = Choice::Auto;
    return true;
  }
  if (value == L"en") {
    *out = Choice::En;
    return true;
  }
  if (value == L"ru") {
    *out = Choice::Ru;
    return true;
  }
  return false;
}

inline const wchar_t* ChoiceValue(Choice choice) {
  switch (choice) {
    case Choice::En:
      return L"en";
    case Choice::Ru:
      return L"ru";
    case Choice::Auto:
    default:
      return L"auto";
  }
}

inline const wchar_t* ChoiceArg(Choice choice) {
  // Для передачи повышенному helper'у: только конкретный язык, не auto.
  return choice == Choice::Ru ? L"ru" : L"en";
}

// Язык Windows → конкретный en/ru (без auto).
Choice SystemChoice();
strings::Lang ToLang(Choice choice);

// Путь %LOCALAPPDATA%\DigitalCharsheets\desktop.json (через env LOCALAPPDATA,
// чтобы изолированные Windows-smoke-профили читались так же, как у агента).
std::wstring DesktopSettingsPath();

// Значение language из desktop.json; отсутствие/битый JSON/неизвестное
// значение/ошибка чтения → Auto. Остальные поля файла игнорируются.
Choice ReadDesktopChoice();

// Разрешить язык: явный --lang (если задан), иначе desktop.json; auto → язык
// Windows. Возвращает конкретный en/ru (никогда auto) — это же значение
// передаётся повышенному helper'у и используется для сообщений.
Choice EffectiveChoice(bool hasOverride, Choice overrideChoice);

// То же, но сразу strings::Lang для строк/диалогов.
strings::Lang ResolveLanguage(bool hasOverride, Choice overrideChoice);
strings::Lang ResolveLanguage(Choice choice);

}  // namespace language
}  // namespace dcs
