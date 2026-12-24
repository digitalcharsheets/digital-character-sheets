// Плоский JSON для NDJSON-протокола трей ↔ агент: без сторонних библиотек и
// без Windows API, чтобы парсер собирался и проверялся host-компилятором.
#pragma once

#include <cstddef>
#include <string>
#include <utility>
#include <vector>

namespace dcs {

enum class JsonType { Null, Bool, Number, String, Array, Object };

// Узел JSON. Значение-число хранит и double, и (если синтаксис целый и
// помещается в long long) точное целое: id команд и порты нельзя терять на
// округлении double.
struct JsonValue {
  JsonType type = JsonType::Null;
  bool boolValue = false;
  double numberValue = 0.0;
  bool isInteger = false;
  long long intValue = 0;
  std::string stringValue;
  std::vector<JsonValue> arrayValue;
  std::vector<std::pair<std::string, JsonValue>> objectValue;

  static JsonValue MakeNull();
  static JsonValue MakeBool(bool value);
  static JsonValue MakeInt(long long value);
  static JsonValue MakeString(const std::string& value);
  static JsonValue MakeObject();

  bool IsNull() const { return type == JsonType::Null; }
  bool IsBool() const { return type == JsonType::Bool; }
  bool IsNumber() const { return type == JsonType::Number; }
  bool IsString() const { return type == JsonType::String; }
  bool IsArray() const { return type == JsonType::Array; }
  bool IsObject() const { return type == JsonType::Object; }

  // Поле объекта; при дубликатах ключа возвращается последнее вхождение
  // (как JSON.parse в Node). nullptr, если ключа нет или узел не объект.
  const JsonValue* Find(const std::string& key) const;
  bool Has(const std::string& key) const { return Find(key) != nullptr; }
};

struct JsonParseError {
  std::string message;
  size_t offset = 0;
};

// Разобрать ровно одно JSON-значение (плюс пробелы вокруг). Вложенность
// ограничена, чтобы битый/враждебный кадр не съел стек.
bool ParseJson(const std::string& text, JsonValue& out,
               JsonParseError* error = nullptr);

// Экранировать содержимое строки для JSON (без обрамляющих кавычек).
std::string JsonEscape(const std::string& utf8);

// Компактная сериализация значения (UTF-8 без \u-экранирования не-ASCII).
std::string SerializeJson(const JsonValue& value);

}  // namespace dcs
