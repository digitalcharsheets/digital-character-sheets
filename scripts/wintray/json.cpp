#include "json.h"

#include <cerrno>
#include <climits>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace dcs {
namespace {

// Пределы защищают UI-поток от битого/враждебного кадра: протокол плоский,
// реальные сообщения — сотни байт, а не мегабайты и не глубокая вложенность.
constexpr int kMaxDepth = 32;
constexpr size_t kMaxNodes = 100000;
constexpr size_t kMaxStringBytes = 1u << 20;

bool IsDigit(char c) { return c >= '0' && c <= '9'; }

void AppendUtf8(unsigned int cp, std::string& out) {
  if (cp <= 0x7F) {
    out.push_back(static_cast<char>(cp));
  } else if (cp <= 0x7FF) {
    out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
    out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
  } else if (cp <= 0xFFFF) {
    out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
    out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
    out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
  } else {
    out.push_back(static_cast<char>(0xF0 | (cp >> 18)));
    out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
    out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
    out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
  }
}

class Parser {
 public:
  explicit Parser(const std::string& text) : text_(text) {}

  bool Parse(JsonValue& out, JsonParseError* error) {
    SkipWs();
    if (!ParseValue(out, 0)) return Fail(error);
    SkipWs();
    if (pos_ != text_.size()) {
      SetError("лишние данные после JSON-значения");
      return Fail(error);
    }
    return true;
  }

 private:
  bool Fail(JsonParseError* error) {
    if (error != nullptr) {
      error->message = error_.empty() ? "ошибка разбора JSON" : error_;
      error->offset = errorOffset_;
    }
    return false;
  }

  bool SetError(const char* message) {
    if (error_.empty()) {
      error_ = message;
      errorOffset_ = pos_;
    }
    return false;
  }

  void SkipWs() {
    while (pos_ < text_.size()) {
      const char c = text_[pos_];
      if (c == ' ' || c == '\t' || c == '\n' || c == '\r') {
        ++pos_;
      } else {
        break;
      }
    }
  }

  bool ParseValue(JsonValue& out, int depth) {
    if (depth > kMaxDepth) return SetError("слишком глубокая вложенность JSON");
    if (++nodes_ > kMaxNodes) return SetError("слишком много узлов JSON");
    SkipWs();
    if (pos_ >= text_.size()) return SetError("неожиданный конец JSON");
    const char c = text_[pos_];
    switch (c) {
      case '{':
        return ParseObject(out, depth);
      case '[':
        return ParseArray(out, depth);
      case '"':
        out.type = JsonType::String;
        return ParseString(out.stringValue);
      case 't':
        if (!ConsumeLiteral("true")) return false;
        out.type = JsonType::Bool;
        out.boolValue = true;
        return true;
      case 'f':
        if (!ConsumeLiteral("false")) return false;
        out.type = JsonType::Bool;
        out.boolValue = false;
        return true;
      case 'n':
        if (!ConsumeLiteral("null")) return false;
        out.type = JsonType::Null;
        return true;
      default:
        if (c == '-' || IsDigit(c)) return ParseNumber(out);
        return SetError("недопустимый символ в JSON");
    }
  }

  bool ConsumeLiteral(const char* literal) {
    const size_t len = std::strlen(literal);
    if (text_.compare(pos_, len, literal) != 0) {
      return SetError("некорректный литерал JSON");
    }
    pos_ += len;
    return true;
  }

  bool ParseObject(JsonValue& out, int depth) {
    out.type = JsonType::Object;
    out.objectValue.clear();
    ++pos_;  // '{'
    SkipWs();
    if (pos_ < text_.size() && text_[pos_] == '}') {
      ++pos_;
      return true;
    }
    for (;;) {
      SkipWs();
      if (pos_ >= text_.size()) return SetError("обрыв объекта JSON");
      if (text_[pos_] != '"') return SetError("ожидался ключ объекта JSON");
      std::string key;
      if (!ParseString(key)) return false;
      SkipWs();
      if (pos_ >= text_.size() || text_[pos_] != ':') {
        return SetError("ожидалось ':' после ключа JSON");
      }
      ++pos_;
      JsonValue value;
      if (!ParseValue(value, depth + 1)) return false;
      out.objectValue.emplace_back(std::move(key), std::move(value));
      SkipWs();
      if (pos_ >= text_.size()) return SetError("обрыв объекта JSON");
      if (text_[pos_] == ',') {
        ++pos_;
        continue;
      }
      if (text_[pos_] == '}') {
        ++pos_;
        return true;
      }
      return SetError("ожидалось ',' или '}' в объекте JSON");
    }
  }

  bool ParseArray(JsonValue& out, int depth) {
    out.type = JsonType::Array;
    out.arrayValue.clear();
    ++pos_;  // '['
    SkipWs();
    if (pos_ < text_.size() && text_[pos_] == ']') {
      ++pos_;
      return true;
    }
    for (;;) {
      JsonValue value;
      if (!ParseValue(value, depth + 1)) return false;
      out.arrayValue.push_back(std::move(value));
      SkipWs();
      if (pos_ >= text_.size()) return SetError("обрыв массива JSON");
      if (text_[pos_] == ',') {
        ++pos_;
        continue;
      }
      if (text_[pos_] == ']') {
        ++pos_;
        return true;
      }
      return SetError("ожидалось ',' или ']' в массиве JSON");
    }
  }

  bool ParseHex4(unsigned int& value) {
    if (pos_ + 4 > text_.size()) return SetError("обрыв \\u-экранирования");
    unsigned int result = 0;
    for (int i = 0; i < 4; ++i) {
      const char c = text_[pos_ + i];
      unsigned int digit;
      if (c >= '0' && c <= '9') {
        digit = static_cast<unsigned int>(c - '0');
      } else if (c >= 'a' && c <= 'f') {
        digit = static_cast<unsigned int>(c - 'a' + 10);
      } else if (c >= 'A' && c <= 'F') {
        digit = static_cast<unsigned int>(c - 'A' + 10);
      } else {
        return SetError("неверная hex-цифра в \\u-экранировании");
      }
      result = (result << 4) | digit;
    }
    pos_ += 4;
    value = result;
    return true;
  }

  bool ParseString(std::string& out) {
    out.clear();
    if (pos_ >= text_.size() || text_[pos_] != '"') {
      return SetError("ожидалась строка JSON");
    }
    ++pos_;  // '"'
    for (;;) {
      if (pos_ >= text_.size()) return SetError("незакрытая строка JSON");
      const unsigned char c = static_cast<unsigned char>(text_[pos_]);
      if (c == '"') {
        ++pos_;
        return true;
      }
      if (c < 0x20)
        return SetError("неэкранированный управляющий символ в строке");
      if (c == '\\') {
        ++pos_;
        if (pos_ >= text_.size())
          return SetError("обрыв escape-последовательности");
        const char esc = text_[pos_++];
        switch (esc) {
          case '"':
            out.push_back('"');
            break;
          case '\\':
            out.push_back('\\');
            break;
          case '/':
            out.push_back('/');
            break;
          case 'b':
            out.push_back('\b');
            break;
          case 'f':
            out.push_back('\f');
            break;
          case 'n':
            out.push_back('\n');
            break;
          case 'r':
            out.push_back('\r');
            break;
          case 't':
            out.push_back('\t');
            break;
          case 'u': {
            unsigned int hi = 0;
            if (!ParseHex4(hi)) return false;
            unsigned int cp = hi;
            if (hi >= 0xD800 && hi <= 0xDBFF) {
              // Суррогатная пара: старший суррогат обязан идти в паре с
              // младшим.
              if (pos_ + 2 > text_.size() || text_[pos_] != '\\' ||
                  text_[pos_ + 1] != 'u') {
                return SetError(
                    "одиночный старший суррогат в \\u-экранировании");
              }
              pos_ += 2;
              unsigned int lo = 0;
              if (!ParseHex4(lo)) return false;
              if (lo < 0xDC00 || lo > 0xDFFF) {
                return SetError(
                    "неверная суррогатная пара в \\u-экранировании");
              }
              cp = 0x10000 + ((hi - 0xD800) << 10) + (lo - 0xDC00);
            } else if (hi >= 0xDC00 && hi <= 0xDFFF) {
              return SetError("одиночный младший суррогат в \\u-экранировании");
            }
            AppendUtf8(cp, out);
            break;
          }
          default:
            return SetError("неизвестная escape-последовательность JSON");
        }
        if (out.size() > kMaxStringBytes)
          return SetError("слишком длинная строка JSON");
        continue;
      }
      if (c < 0x80) {
        out.push_back(static_cast<char>(c));
        ++pos_;
        if (out.size() > kMaxStringBytes)
          return SetError("слишком длинная строка JSON");
        continue;
      }
      // Сырой UTF-8: проверяем корректность последовательности, чтобы в UI не
      // уехала битая кодировка. Перекодировать нечего — байты уже UTF-8.
      size_t len = 0;
      unsigned int cp = 0;
      if ((c & 0xE0) == 0xC0) {
        len = 2;
        cp = c & 0x1F;
      } else if ((c & 0xF0) == 0xE0) {
        len = 3;
        cp = c & 0x0F;
      } else if ((c & 0xF8) == 0xF0) {
        len = 4;
        cp = c & 0x07;
      } else {
        return SetError("некорректный UTF-8 в строке JSON");
      }
      if (pos_ + len > text_.size())
        return SetError("обрыв UTF-8 в строке JSON");
      for (size_t i = 1; i < len; ++i) {
        const unsigned char b = static_cast<unsigned char>(text_[pos_ + i]);
        if ((b & 0xC0) != 0x80)
          return SetError("некорректный UTF-8 в строке JSON");
        cp = (cp << 6) | (b & 0x3F);
      }
      if ((len == 2 && cp < 0x80) || (len == 3 && cp < 0x800) ||
          (len == 4 && cp < 0x10000) || cp > 0x10FFFF ||
          (cp >= 0xD800 && cp <= 0xDFFF)) {
        return SetError("некорректный UTF-8 в строке JSON");
      }
      out.append(text_, pos_, len);
      pos_ += len;
      if (out.size() > kMaxStringBytes)
        return SetError("слишком длинная строка JSON");
    }
  }

  bool ParseNumber(JsonValue& out) {
    const size_t start = pos_;
    if (text_[pos_] == '-') ++pos_;
    if (pos_ >= text_.size()) return SetError("обрыв числа JSON");
    if (text_[pos_] == '0') {
      ++pos_;
      if (pos_ < text_.size() && IsDigit(text_[pos_])) {
        return SetError("ведущий ноль в числе JSON");
      }
    } else if (text_[pos_] >= '1' && text_[pos_] <= '9') {
      while (pos_ < text_.size() && IsDigit(text_[pos_])) ++pos_;
    } else {
      return SetError("некорректное число JSON");
    }
    bool integerSyntax = true;
    if (pos_ < text_.size() && text_[pos_] == '.') {
      integerSyntax = false;
      ++pos_;
      if (pos_ >= text_.size() || !IsDigit(text_[pos_])) {
        return SetError("ожидалась дробная часть числа JSON");
      }
      while (pos_ < text_.size() && IsDigit(text_[pos_])) ++pos_;
    }
    if (pos_ < text_.size() && (text_[pos_] == 'e' || text_[pos_] == 'E')) {
      integerSyntax = false;
      ++pos_;
      if (pos_ < text_.size() && (text_[pos_] == '+' || text_[pos_] == '-'))
        ++pos_;
      if (pos_ >= text_.size() || !IsDigit(text_[pos_])) {
        return SetError("ожидалась экспонента числа JSON");
      }
      while (pos_ < text_.size() && IsDigit(text_[pos_])) ++pos_;
    }
    const std::string token = text_.substr(start, pos_ - start);
    if (integerSyntax) {
      const bool negative = token[0] == '-';
      const unsigned long long limit =
          negative ? 9223372036854775808ULL : 9223372036854775807ULL;
      unsigned long long acc = 0;
      bool fits = true;
      for (size_t i = negative ? 1 : 0; i < token.size(); ++i) {
        const unsigned int digit = static_cast<unsigned int>(token[i] - '0');
        if (acc > (limit - digit) / 10) {
          fits = false;
          break;
        }
        acc = acc * 10 + digit;
      }
      if (fits) {
        out.type = JsonType::Number;
        out.isInteger = true;
        if (negative) {
          out.intValue = (acc == 9223372036854775808ULL)
                             ? LLONG_MIN
                             : -static_cast<long long>(acc);
        } else {
          out.intValue = static_cast<long long>(acc);
        }
        out.numberValue = static_cast<double>(out.intValue);
        return true;
      }
    }
    errno = 0;
    char* end = nullptr;
    const double value = std::strtod(token.c_str(), &end);
    if (end == nullptr || *end != '\0' || !std::isfinite(value)) {
      return SetError("число JSON вне допустимого диапазона");
    }
    out.type = JsonType::Number;
    out.isInteger = false;
    out.numberValue = value;
    return true;
  }

  const std::string& text_;
  size_t pos_ = 0;
  size_t nodes_ = 0;
  std::string error_;
  size_t errorOffset_ = 0;
};

void SerializeValue(const JsonValue& value, std::string& out);

void SerializeString(const std::string& text, std::string& out) {
  out.push_back('"');
  out += JsonEscape(text);
  out.push_back('"');
}

void SerializeValue(const JsonValue& value, std::string& out) {
  switch (value.type) {
    case JsonType::Null:
      out += "null";
      break;
    case JsonType::Bool:
      out += value.boolValue ? "true" : "false";
      break;
    case JsonType::Number: {
      if (value.isInteger) {
        out += std::to_string(value.intValue);
      } else if (!std::isfinite(value.numberValue)) {
        out += "null";
      } else {
        char buffer[64];
        std::snprintf(buffer, sizeof(buffer), "%.17g", value.numberValue);
        out += buffer;
      }
      break;
    }
    case JsonType::String:
      SerializeString(value.stringValue, out);
      break;
    case JsonType::Array: {
      out.push_back('[');
      for (size_t i = 0; i < value.arrayValue.size(); ++i) {
        if (i != 0) out.push_back(',');
        SerializeValue(value.arrayValue[i], out);
      }
      out.push_back(']');
      break;
    }
    case JsonType::Object: {
      out.push_back('{');
      for (size_t i = 0; i < value.objectValue.size(); ++i) {
        if (i != 0) out.push_back(',');
        SerializeString(value.objectValue[i].first, out);
        out.push_back(':');
        SerializeValue(value.objectValue[i].second, out);
      }
      out.push_back('}');
      break;
    }
  }
}

}  // namespace

JsonValue JsonValue::MakeNull() { return JsonValue(); }

JsonValue JsonValue::MakeBool(bool value) {
  JsonValue result;
  result.type = JsonType::Bool;
  result.boolValue = value;
  return result;
}

JsonValue JsonValue::MakeInt(long long value) {
  JsonValue result;
  result.type = JsonType::Number;
  result.isInteger = true;
  result.intValue = value;
  result.numberValue = static_cast<double>(value);
  return result;
}

JsonValue JsonValue::MakeString(const std::string& value) {
  JsonValue result;
  result.type = JsonType::String;
  result.stringValue = value;
  return result;
}

JsonValue JsonValue::MakeObject() {
  JsonValue result;
  result.type = JsonType::Object;
  return result;
}

const JsonValue* JsonValue::Find(const std::string& key) const {
  if (type != JsonType::Object) return nullptr;
  for (size_t i = objectValue.size(); i > 0; --i) {
    if (objectValue[i - 1].first == key) return &objectValue[i - 1].second;
  }
  return nullptr;
}

bool ParseJson(const std::string& text, JsonValue& out, JsonParseError* error) {
  Parser parser(text);
  return parser.Parse(out, error);
}

std::string JsonEscape(const std::string& utf8) {
  static const char kHex[] = "0123456789abcdef";
  std::string out;
  out.reserve(utf8.size() + 8);
  for (const unsigned char c : utf8) {
    switch (c) {
      case '"':
        out += "\\\"";
        break;
      case '\\':
        out += "\\\\";
        break;
      case '\b':
        out += "\\b";
        break;
      case '\f':
        out += "\\f";
        break;
      case '\n':
        out += "\\n";
        break;
      case '\r':
        out += "\\r";
        break;
      case '\t':
        out += "\\t";
        break;
      default:
        if (c < 0x20) {
          out += "\\u00";
          out.push_back(kHex[(c >> 4) & 0xF]);
          out.push_back(kHex[c & 0xF]);
        } else {
          out.push_back(static_cast<char>(c));
        }
        break;
    }
  }
  return out;
}

std::string SerializeJson(const JsonValue& value) {
  std::string out;
  SerializeValue(value, out);
  return out;
}

}  // namespace dcs
