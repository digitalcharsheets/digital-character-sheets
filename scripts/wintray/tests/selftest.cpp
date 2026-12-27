// Host-самопроверка переносимой части трея: JSON-парсер, протокол, строки.
// Собирается обычным g++ (без Windows API) и запускается unit-тестом
// tests/unit/wintray-*.test.ts; режимы --emit-commands / --parse-stdin
// используются для сверки с Node-стороной протокола.
#include <cstdio>
#include <iostream>
#include <string>
#include <vector>

#include "../json.h"
#include "../language.h"
#include "../protocol.h"
#include "../strings.h"

namespace {

int gChecks = 0;
int gFailures = 0;

void Check(bool condition, const std::string& what) {
  ++gChecks;
  if (!condition) {
    ++gFailures;
    std::printf("FAIL: %s\n", what.c_str());
  }
}

std::string Sanitize(const std::string& text) {
  std::string out;
  for (const char c : text) {
    if (c == '\t') {
      out += "\\t";
    } else if (c == '\n') {
      out += "\\n";
    } else if (c == '\r') {
      out += "\\r";
    } else {
      out.push_back(c);
    }
  }
  return out;
}

void CheckJsonScalars() {
  using namespace dcs;
  JsonValue value;
  JsonParseError error;

  Check(ParseJson("{\"a\":1,\"b\":-42,\"c\":1.5,\"d\":1e3,\"e\":true,"
                  "\"f\":false,\"g\":null,\"h\":\"x\"}",
                  value, &error),
        "json: плоский объект со скалярами");
  Check(value.IsObject(), "json: корень — объект");
  const JsonValue* a = value.Find("a");
  Check(a != nullptr && a->IsNumber() && a->isInteger && a->intValue == 1,
        "json: целое 1");
  const JsonValue* b = value.Find("b");
  Check(b != nullptr && b->isInteger && b->intValue == -42,
        "json: отрицательное целое -42");
  const JsonValue* c = value.Find("c");
  Check(c != nullptr && c->IsNumber() && !c->isInteger && c->numberValue == 1.5,
        "json: дробное 1.5");
  const JsonValue* d = value.Find("d");
  Check(d != nullptr && d->IsNumber() && !d->isInteger &&
            d->numberValue == 1000.0,
        "json: экспонента 1e3");
  Check(value.Find("e") != nullptr && value.Find("e")->IsBool() &&
            value.Find("e")->boolValue,
        "json: true");
  Check(value.Find("f") != nullptr && value.Find("f")->IsBool() &&
            !value.Find("f")->boolValue,
        "json: false");
  Check(value.Find("g") != nullptr && value.Find("g")->IsNull(), "json: null");
  Check(value.Find("h") != nullptr && value.Find("h")->IsString() &&
            value.Find("h")->stringValue == "x",
        "json: строка x");
  Check(value.Find("missing") == nullptr, "json: отсутствующее поле — nullptr");

  Check(ParseJson("{\"a\":1,\"a\":2}", value, &error) &&
            value.Find("a") != nullptr && value.Find("a")->intValue == 2,
        "json: дубликат ключа — побеждает последний");
  Check(ParseJson("{\"n\":9223372036854775807}", value, &error) &&
            value.Find("n")->isInteger &&
            value.Find("n")->intValue == 9223372036854775807LL,
        "json: максимум int64 точен");
  Check(ParseJson("{\"n\":-9223372036854775808}", value, &error) &&
            value.Find("n")->isInteger &&
            value.Find("n")->intValue == (-9223372036854775807LL - 1),
        "json: минимум int64 точен");
  Check(ParseJson("{\"n\":9223372036854775808}", value, &error) &&
            value.Find("n")->IsNumber() && !value.Find("n")->isInteger,
        "json: переполнение int64 уходит в double");
  Check(ParseJson("  {\"a\":[1,2,{\"b\":\"c\"}]}  ", value, &error),
        "json: вложенные массивы/объекты и пробелы вокруг");
  Check(value.Find("a") != nullptr && value.Find("a")->IsArray() &&
            value.Find("a")->arrayValue.size() == 3,
        "json: массив из трёх элементов");
}

void CheckJsonStrings() {
  using namespace dcs;
  JsonValue value;
  JsonParseError error;

  const std::string cyrillic =
      "\xD0\x9F\xD1\x80\xD0\xB8\xD0\xB2\xD0\xB5\xD1\x82";
  Check(ParseJson("\"" + cyrillic + "\"", value, &error) && value.IsString() &&
            value.stringValue == cyrillic,
        "json: сырой UTF-8 (кириллица) сохраняется");
  Check(ParseJson("\"\\u041f\\u0440\\u0438\\u0432\\u0435\\u0442\"", value,
                  &error) &&
            value.IsString() && value.stringValue == cyrillic,
        "json: \\u-экранирование кириллицы");
  Check(ParseJson("\"\\uD83D\\uDE00\"", value, &error) && value.IsString() &&
            value.stringValue == "\xF0\x9F\x98\x80",
        "json: суррогатная пара -> 4-байтовый UTF-8");
  Check(ParseJson("\"a\\\"b\\\\c\\/d\\be\\ff\\ng\\rh\\ti\"", value, &error) &&
            value.IsString() && value.stringValue == "a\"b\\c/d\be\ff\ng\rh\ti",
        "json: все escape-последовательности");
  Check(ParseJson("\"\\u0000\"", value, &error) && value.IsString() &&
            value.stringValue.size() == 1 && value.stringValue[0] == '\0',
        "json: \\u0000 допустим внутри строки");
}

void CheckJsonRejects() {
  using namespace dcs;
  const char* bad[] = {
      "",
      "   ",
      "{",
      "{\"a\":}",
      "{\"a\":1,}",
      "[1,]",
      "{\"a\":01}",
      "{\"a\":+1}",
      "{\"a\":.5}",
      "{\"a\":1.}",
      "{\"a\":1e}",
      "{\"a\":tru}",
      "{\"a\":True}",
      "{\"a\":NaN}",
      "{\"a\":Infinity}",
      "\"unterminated",
      "\"bad \\q escape\"",
      "\"short \\u12\"",
      "\"lone \\uD800 surrogate\"",
      "\"lone \\uDC00 surrogate\"",
      "\"high \\uD800 then \\u0041\"",
      "\"raw\ncontrol\"",
      "{\"a\":1} trailing",
      "{\"a\":1}{\"b\":2}",
      "[1,2",
      "{\"a\":1 \"b\":2}",
      "{\"a\":\"\xC0\x80\"}",      // overlong NUL
      "{\"a\":\"\xED\xA0\x80\"}",  // UTF-8-суррогат
      "{\"a\":\"\xFF\"}",          // недопустимый lead-байт
      "\"abc\xC3\"",               // обрыв UTF-8
      "{\"a\":1e999}",             // бесконечность
  };
  for (const char* text : bad) {
    JsonValue value;
    JsonParseError error;
    const bool parsed = ParseJson(text, value, &error);
    Check(!parsed && !error.message.empty(),
          std::string("json: отклонено: ") + Sanitize(text));
  }

  // Глубина больше предела (32) не должна съедать стек.
  std::string deep;
  for (int i = 0; i < 40; ++i) deep += "[";
  for (int i = 0; i < 40; ++i) deep += "]";
  JsonValue value;
  JsonParseError error;
  Check(!ParseJson(deep, value, &error), "json: слишком глубокая вложенность");

  // Строка в пределах лимита парсится, сверх лимита — отклоняется.
  const std::string big(200000, 'x');
  Check(ParseJson("\"" + big + "\"", value, &error) &&
            value.stringValue.size() == big.size(),
        "json: длинная строка 200 КБ");
  const std::string huge(1200000, 'x');
  Check(!ParseJson("\"" + huge + "\"", value, &error),
        "json: строка больше 1 МиБ отклоняется");
}

void CheckJsonSerialize() {
  using namespace dcs;
  JsonValue value;
  JsonParseError error;
  Check(
      ParseJson("{\"a\":1,\"s\":\"\\u041f\\u0440\\u0438\\u0432\\u0435\\u0442\","
                "\"b\":true,\"n\":null,\"arr\":[1,\"x\"]}",
                value, &error),
      "json: объект для сериализации");
  const std::string text = SerializeJson(value);
  Check(text ==
            "{\"a\":1,\"s\":\"\xD0\x9F\xD1\x80\xD0\xB8\xD0\xB2\xD0\xB5"
            "\xD1\x82\",\"b\":true,\"n\":null,\"arr\":[1,\"x\"]}",
        "json: сериализация сохраняет UTF-8 и порядок");
  JsonValue roundtrip;
  Check(ParseJson(text, roundtrip, &error) && roundtrip.Find("a") != nullptr &&
            roundtrip.Find("a")->intValue == 1,
        "json: round-trip сериализации");
  Check(JsonEscape("a\"b\\c\n\t\x01") == "a\\\"b\\\\c\\n\\t\\u0001",
        "json: JsonEscape");
}

void CheckProtocolEvents() {
  using namespace dcs::proto;
  Message message;

  Check(ParseMessageLine(
            "{\"protocol\":1,\"event\":\"hello\",\"agent\":\"dcs-desktop\","
            "\"version\":\"0.60.0\",\"pid\":1234}",
            message) &&
            message.kind == MessageKind::Hello &&
            message.hello.agent == "dcs-desktop" &&
            message.hello.version == "0.60.0" && message.hello.hasPid &&
            message.hello.pid == 1234,
        "proto: hello");

  Check(ParseMessageLine(
            "{\"protocol\":1,\"event\":\"state\",\"state\":\"stopped\","
            "\"port\":0,\"version\":\"0.60.0\",\"effectiveDataDir\":"
            "\"C:"
            "\\\\Users\\\\u\\\\AppData\\\\Local\\\\DigitalCharsheets\\\\data\","
            "\"effectiveBackupDir\":\"C:\\\\backups\",\"settingsVersion\":1,"
            "\"firstRunSeen\":false,\"hasCredentials\":true,\"portSetting\":0}",
            message) &&
            message.kind == MessageKind::State && message.state.hasState &&
            message.state.state == AgentState::Stopped &&
            message.state.hasPort && message.state.port == 0 &&
            message.state.version == "0.60.0" &&
            message.state.effectiveDataDir ==
                "C:\\Users\\u\\AppData\\Local\\DigitalCharsheets\\data" &&
            message.state.effectiveBackupDir == "C:\\backups" &&
            message.state.hasFirstRunSeen && !message.state.firstRunSeen &&
            message.state.hasHasCredentials && message.state.hasCredentials &&
            message.state.hasPortSetting && message.state.portSetting == 0,
        "proto: state stopped с полями");

  Check(ParseMessageLine(
            "{\"protocol\":1,\"event\":\"state\",\"state\":\"running\","
            "\"port\":3000,\"version\":\"0.60.0\",\"url\":\"http://"
            "192.168.1.20:3000\","
            "\"connectUrl\":\"http://192.168.1.20:3000/connect\","
            "\"loopbackUrl\":\"http://127.0.0.1:3000\",\"portSetting\":0,"
            "\"effectiveDataDir\":\"C:\\\\data\",\"effectiveBackupDir\":\"C:"
            "\\\\bk\","
            "\"firstRunSeen\":true,\"hasCredentials\":false}",
            message) &&
            message.kind == MessageKind::State &&
            message.state.state == AgentState::Running &&
            message.state.port == 3000 &&
            message.state.url == "http://192.168.1.20:3000" &&
            message.state.connectUrl == "http://192.168.1.20:3000/connect" &&
            message.state.loopbackUrl == "http://127.0.0.1:3000" &&
            message.state.firstRunSeen && !message.state.hasCredentials,
        "proto: state running");

  Check(ParseMessageLine(
            "{\"protocol\":1,\"event\":\"state\",\"state\":\"degraded\","
            "\"port\":3000,"
            "\"reason\":\"data_dir\",\"message\":\"Каталог данных недоступен\","
            "\"url\":\"http://127.0.0.1:3000\",\"version\":\"0.60.0\","
            "\"effectiveDataDir\":\"C:\\\\data\",\"effectiveBackupDir\":\"C:"
            "\\\\bk\","
            "\"firstRunSeen\":false,\"hasCredentials\":false}",
            message) &&
            message.kind == MessageKind::State &&
            message.state.state == AgentState::Degraded &&
            message.state.reason == "data_dir" && message.state.hasReason &&
            message.state.message == "Каталог данных недоступен" &&
            message.state.hasMessage,
        "proto: state degraded с reason/message");

  Check(ParseMessageLine(
            "{\"protocol\":1,\"event\":\"state\",\"state\":\"error\","
            "\"code\":\"server_exited\",\"message\":\"Сервер завершился (код "
            "1)\","
            "\"exitCode\":1,\"version\":\"0.60.0\",\"port\":0,"
            "\"effectiveDataDir\":\"\",\"effectiveBackupDir\":\"\","
            "\"firstRunSeen\":false,\"hasCredentials\":false}",
            message) &&
            message.kind == MessageKind::State &&
            message.state.state == AgentState::Error &&
            message.state.code == "server_exited" && message.state.hasCode &&
            message.state.exitCode == 1 && message.state.hasExitCode,
        "proto: state error с code/exitCode");

  Check(ParseMessageLine(
            "{\"protocol\":1,\"event\":\"operation\",\"operation\":\"backup\","
            "\"phase\":\"stopping\",\"message\":\"Останавливаю сервер\"}",
            message) &&
            message.kind == MessageKind::Operation &&
            message.operation.operation == "backup" &&
            message.operation.phase == "stopping" &&
            message.operation.message == "Останавливаю сервер" &&
            !message.operation.IsTerminal(),
        "proto: operation stopping");
  Check(ParseMessageLine(
            "{\"protocol\":1,\"event\":\"operation\",\"operation\":\"backup\","
            "\"phase\":\"done\",\"path\":\"C:\\\\bk\\\\a.tar.gz\"}",
            message) &&
            message.kind == MessageKind::Operation &&
            message.operation.IsTerminal() &&
            message.operation.path == "C:\\bk\\a.tar.gz",
        "proto: operation done с path");
  Check(
      ParseMessageLine(
          "{\"protocol\":1,\"event\":\"operation\",\"operation\":\"restore\","
          "\"phase\":\"failed\",\"code\":\"restore_failed\",\"message\":\"x\"}",
          message) &&
          message.operation.IsTerminal() &&
          message.operation.code == "restore_failed",
      "proto: operation failed с code");
  // moveData/recovery: фазы rollback/cleanupPending + remainingOldPaths.
  Check(
      ParseMessageLine(
          "{\"protocol\":1,\"event\":\"operation\",\"operation\":\"moveData\","
          "\"phase\":\"done\",\"recovery\":true,\"action\":\"cleanup_pending\","
          "\"cleanupPending\":true,\"remainingOldPaths\":[\"C:/old/data\","
          "\"C:/old/backups\"],\"activeDataDir\":\"C:/new/data\","
          "\"restarted\":true,\"state\":\"running\"}",
          message) &&
          message.kind == MessageKind::Operation &&
          message.operation.IsTerminal() && message.operation.hasRecovery &&
          message.operation.recovery && message.operation.hasAction &&
          message.operation.action == "cleanup_pending" &&
          message.operation.hasCleanupPending &&
          message.operation.cleanupPending &&
          message.operation.remainingOldPaths.size() == 2 &&
          message.operation.remainingOldPaths[0] == "C:/old/data" &&
          message.operation.remainingOldPaths[1] == "C:/old/backups" &&
          message.operation.hasActiveDataDir &&
          message.operation.activeDataDir == "C:/new/data" &&
          message.operation.hasRestarted && message.operation.restarted &&
          message.operation.hasState && message.operation.state == "running",
      "proto: operation moveData recovery cleanupPending");
  Check(
      ParseMessageLine(
          "{\"protocol\":1,\"event\":\"operation\",\"operation\":\"moveData\","
          "\"phase\":\"rollback\",\"result\":\"rolled_back\","
          "\"recovery\":true,\"message\":\"ok\"}",
          message) &&
          message.kind == MessageKind::Operation &&
          message.operation.phase == "rollback" &&
          message.operation.hasResult &&
          message.operation.result == "rolled_back" &&
          !message.operation.IsTerminal(),
      "proto: operation moveData rollback");
  {
    SettingsInfo settings;
    Check(!ParseSettingsFields(dcs::JsonValue(), settings) && !settings.valid &&
              ParseMessageLine("{\"protocol\":1,\"id\":12,\"ok\":true,"
                               "\"version\":\"0.60.0\",\"port\":3000,"
                               "\"portSetting\":0,\"portMode\":\"auto\","
                               "\"dataDir\":\"\",\"backupDir\":\"\","
                               "\"effectiveDataDir\":\"C:\\\\data\","
                               "\"effectiveBackupDir\":\"C:\\\\bk\","
                               "\"language\":\"ru\","
                               "\"firstRunSeen\":true,\"hasCredentials\":true}",
                               message) &&
              ParseSettingsFields(message.raw, settings) && settings.valid &&
              settings.hasPort && settings.port == 3000 &&
              settings.hasPortSetting && settings.portSetting == 0 &&
              settings.hasPortMode && settings.portMode == "auto" &&
              settings.hasDataDir && settings.dataDir.empty() &&
              settings.hasEffectiveDataDir &&
              settings.effectiveDataDir == "C:\\data" &&
              settings.hasEffectiveBackupDir &&
              settings.effectiveBackupDir == "C:\\bk" && settings.hasLanguage &&
              settings.language == "ru" && settings.hasFirstRunSeen &&
              settings.firstRunSeen && settings.hasHasCredentials &&
              settings.hasCredentials,
          "proto: getSettings поля");
    // Старый агент без language: поле отсутствует, валидность сохраняется.
    SettingsInfo legacy;
    Check(
        ParseMessageLine("{\"protocol\":1,\"id\":14,\"ok\":true,\"port\":3000,"
                         "\"portSetting\":0}",
                         message) &&
            ParseSettingsFields(message.raw, legacy) && legacy.valid &&
            !legacy.hasLanguage && legacy.language.empty(),
        "proto: getSettings без language (старый агент)");
  }
  Check(ParseMessageLine(
            "{\"protocol\":1,\"id\":13,\"ok\":true,\"path\":\"C:/bk/a.tar.gz\","
            "\"restarted\":false,\"state\":\"stopped\"}",
            message) &&
            message.kind == MessageKind::Response && message.ok &&
            !message.BoolField("restarted", true) &&
            message.StringField("state") == "stopped",
        "proto: backup ответ");
  Check(ParseMessageLine(
            "{\"protocol\":1,\"id\":14,\"ok\":true,\"dataDir\":\"C:/new\","
            "\"backupDir\":\"C:/new/backups\","
            "\"effectiveDataDir\":\"C:/new\","
            "\"effectiveBackupDir\":\"C:/new/backups\","
            "\"previousDataDir\":\"C:/old\","
            "\"cleanupPending\":true,"
            "\"remainingOldPaths\":[\"C:/old\"],"
            "\"restarted\":true,\"state\":\"running\"}",
            message) &&
            message.kind == MessageKind::Response && message.ok &&
            message.BoolField("cleanupPending") &&
            message.StringListField("remainingOldPaths").size() == 1 &&
            message.StringListField("remainingOldPaths")[0] == "C:/old" &&
            message.StringListField("missing").empty() &&
            message.HasField("previousDataDir"),
        "proto: moveData ответ с remainingOldPaths");
}

void CheckProtocolResponses() {
  using namespace dcs::proto;
  Message message;

  Check(ParseMessageLine(
            "{\"protocol\":1,\"id\":7,\"ok\":true,\"state\":\"running\","
            "\"port\":3000,\"version\":\"0.60.0\",\"url\":\"http://"
            "127.0.0.1:3000\","
            "\"connectUrl\":\"http://127.0.0.1:3000/connect\","
            "\"loopbackUrl\":\"http://127.0.0.1:3000\"}",
            message) &&
            message.kind == MessageKind::Response && message.hasOk &&
            message.ok && message.IdIsInt(7) && !message.IdIsString("7") &&
            message.state.state == AgentState::Running &&
            message.state.port == 3000 &&
            message.StringField("url") == "http://127.0.0.1:3000",
        "proto: успешный ответ start/status");
  Check(ParseMessageLine("{\"protocol\":1,\"id\":8,\"ok\":true,\"path\":\"C:"
                         "\\\\bk\\\\a.tar.gz\","
                         "\"restarted\":true,\"state\":\"running\"}",
                         message) &&
            message.kind == MessageKind::Response && message.ok &&
            message.StringField("path") == "C:\\bk\\a.tar.gz" &&
            message.BoolField("restarted") &&
            message.IntField("nope", 42) == 42,
        "proto: дополнительные поля ответа");
  Check(ParseMessageLine("{\"protocol\":1,\"id\":9,\"ok\":false,\"error\":{"
                         "\"code\":\"port_busy\","
                         "\"message\":\"Порт 3000 занят другим процессом\"}}",
                         message) &&
            message.kind == MessageKind::Response && message.hasOk &&
            !message.ok && message.error.present &&
            message.error.code == "port_busy" &&
            message.error.message == "Порт 3000 занят другим процессом",
        "proto: ответ ok:false с вложенным error");
  Check(ParseMessageLine(
            "{\"protocol\":1,\"id\":\"abc\",\"ok\":true,\"url\":\"http://x\"}",
            message) &&
            message.kind == MessageKind::Response && message.hasId &&
            !message.idIsInt && message.IdIsString("abc") &&
            message.StringField("url") == "http://x",
        "proto: строковый id ответа");
  Check(ParseMessageLine("{\"protocol\":1,\"id\":10,\"ok\":false,\"error\":{"
                         "\"code\":\"busy\"}}",
                         message) &&
            message.kind == MessageKind::Response && message.error.present &&
            message.error.code == "busy" && message.error.message.empty(),
        "proto: error без message");

  Check(ParseMessageLine("{\"protocol\":1,\"event\":\"something_new\",\"x\":1}",
                         message) &&
            message.kind == MessageKind::Unknown,
        "proto: неизвестное событие игнорируется");
  Check(ParseMessageLine(
            "{\"protocol\":1,\"event\":\"state\",\"state\":\"running\"}",
            message) &&
            message.state.state == AgentState::Running,
        "proto: state без необязательных полей (толерантность)");
  Check(ParseMessageLine("{\"event\":\"hello\",\"version\":\"1\"}", message) &&
            message.kind == MessageKind::Hello,
        "proto: отсутствие protocol не ломает разбор");
  Check(!ParseMessageLine("not json", message) &&
            message.kind == MessageKind::Invalid && !message.parseError.empty(),
        "proto: не-JSON -> Invalid");
  Check(!ParseMessageLine("", message) && message.kind == MessageKind::Invalid,
        "proto: пустая строка -> Invalid");
  Check(!ParseMessageLine("[1,2]", message) &&
            message.kind == MessageKind::Invalid,
        "proto: массив вместо объекта -> Invalid");
  Check(!ParseMessageLine("{\"protocol\":2,\"event\":\"hello\"}", message) &&
            message.kind == MessageKind::Invalid &&
            message.parseError.find("protocol") != std::string::npos,
        "proto: protocol != 1 -> Invalid");
  Check(!ParseMessageLine(
            "{\"protocol\":1,\"event\":\"state\",\"state\":\"bogus\"}",
            message) &&
            message.kind == MessageKind::Invalid,
        "proto: неизвестное state -> Invalid");
  Check(!ParseMessageLine("{\"protocol\":1,\"event\":\"state\"}", message) &&
            message.kind == MessageKind::Invalid,
        "proto: state без state -> Invalid");
  Check(ParseMessageLine("{\"protocol\":1,\"id\":1,\"ok\":true}", message) &&
            message.kind == MessageKind::Response,
        "proto: ответ без event валиден");
  Check(
      !ParseMessageLine("{\"protocol\":1,\"id\":1,\"ok\":\"yes\"}", message) &&
          message.kind == MessageKind::Invalid,
      "proto: ok не boolean -> Invalid");
  Check(!ParseMessageLine("{\"protocol\":1,\"id\":1.5,\"ok\":true}", message) &&
            message.kind == MessageKind::Invalid,
        "proto: дробный id -> Invalid");
  Check(!ParseMessageLine("{\"protocol\":1,\"event\":42}", message) &&
            message.kind == MessageKind::Invalid,
        "proto: event не строка -> Invalid");
  Check(!ParseMessageLine(
            "{\"protocol\":1,\"event\":\"operation\",\"operation\":\"backup\"}",
            message) &&
            message.kind == MessageKind::Invalid,
        "proto: operation без phase -> Invalid");
  Check(!ParseMessageLine("{\"protocol\":1,\"code\":\"x\"}", message) &&
            message.kind == MessageKind::Invalid,
        "proto: сообщение без event/id -> Invalid");
}

void CheckCommands() {
  using namespace dcs::proto;
  Command command = MakeCommand(1, "start");
  Check(FormatCommandJson(command) ==
            "{\"protocol\":1,\"id\":1,\"cmd\":\"start\"}",
        "cmd: start");
  Check(FormatCommandLine(command) ==
            "{\"protocol\":1,\"id\":1,\"cmd\":\"start\"}\n",
        "cmd: start с переводом строки");

  command = MakeCommand(2, "open");
  command.AddString("target", "connect");
  Check(FormatCommandJson(command) ==
            "{\"protocol\":1,\"id\":2,\"cmd\":\"open\",\"target\":\"connect\"}",
        "cmd: open target=connect");

  command = MakeCommand(3, "setPort");
  command.AddInt("port", 3000);
  Check(FormatCommandJson(command) ==
            "{\"protocol\":1,\"id\":3,\"cmd\":\"setPort\",\"port\":3000}",
        "cmd: setPort с целым");

  command = MakeCommand(4, "logTail");
  command.AddInt("lines", 40);
  command.AddBool("raw", true);
  Check(FormatCommandJson(command) ==
            "{\"protocol\":1,\"id\":4,\"cmd\":\"logTail\",\"lines\":40,"
            "\"raw\":true}",
        "cmd: несколько полей");

  command = MakeCommand(5, "restore");
  command.AddString("path", "C:\\backups\\копия \"1\"\\a.tar.gz");
  const std::string json = FormatCommandJson(command);
  Check(json.find("\\\\") != std::string::npos &&
            json.find("\\\"") != std::string::npos &&
            json.find("\xD0\xBA\xD0\xBE\xD0\xBF\xD0\xB8\xD1\x8F") !=
                std::string::npos,
        "cmd: экранирование пути с кавычками и кириллицей");
  // Собранная команда обязана быть валидным JSON-объектом с плоскими полями.
  dcs::JsonValue parsed;
  dcs::JsonParseError error;
  Check(dcs::ParseJson(json, parsed, &error) && parsed.IsObject() &&
            parsed.Find("cmd") != nullptr &&
            parsed.Find("cmd")->stringValue == "restore" &&
            parsed.Find("path") != nullptr &&
            parsed.Find("path")->stringValue ==
                "C:\\backups\\копия \"1\"\\a.tar.gz",
        "cmd: round-trip JSON");
}

void CheckStrings() {
  using namespace dcs::strings;
  for (int i = static_cast<int>(Str::AppName); i < static_cast<int>(Str::Count);
       ++i) {
    const Str id = static_cast<Str>(i);
    const wchar_t* en = Get(id, Lang::En);
    const wchar_t* ru = Get(id, Lang::Ru);
    Check(en != nullptr && en[0] != L'\0',
          "strings: EN пуст для id " + std::to_string(i));
    Check(ru != nullptr && ru[0] != L'\0',
          "strings: RU пуст для id " + std::to_string(i));
  }
  Check(TableSize() == static_cast<size_t>(Str::Count),
        "strings: таблица содержит все id без пропусков");

  Check(DetectLang(0x0419) == Lang::Ru, "lang: 0x0419 -> RU");
  Check(DetectLang(0x0409) == Lang::En, "lang: 0x0409 -> EN");
  Check(DetectLang(0x0422) == Lang::En, "lang: украинский -> EN fallback");
  Check(DetectLang(0x0407) == Lang::En, "lang: немецкий -> EN fallback");
  Check(DetectLang(0x0000) == Lang::En, "lang: неизвестный -> EN fallback");

  // Все коды из PROTOCOL.md обязаны иметь локализованный текст: иначе UI
  // покажет сырой message агента вместо понятной причины.
  const char* codes[] = {
      "bad_json",
      "bad_request",
      "protocol_unsupported",
      "unknown_command",
      "invalid_port",
      "port_busy",
      "port_unavailable",
      "data_dir_busy",
      "data_dir_unwritable",
      "start_failed",
      "data_upgrade_failed",
      "state_write_failed",
      "log_unwritable",
      "health_timeout",
      "server_exited",
      "server_not_running",
      "open_failed",
      "no_credentials",
      "busy",
      "config_error",
      "settings_corrupt",
      "settings_unsupported",
      "invalid_path",
      "target_not_empty",
      "not_enough_space",
      "move_failed",
      "unsupported_entry",
      "copy_failed",
      "verify_failed",
      "switch_failed",
      "health_failed",
      "delete_failed",
      "backup_failed",
      "restore_failed",
      "stop_timeout",
      "rollback_failed",
      "port_not_released",
      "not_implemented",
      "internal_error",
  };
  for (const char* code : codes) {
    Check(ErrorCodeText(code, Lang::En) != nullptr &&
              ErrorCodeText(code, Lang::Ru) != nullptr,
          std::string("strings: нет текста для кода ") + code);
  }
  for (const char* local :
       {"agent_missing", "agent_launch_failed", "agent_exited", "agent_timeout",
        "agent_protocol", "agent_pipe", "uninstall_helper_missing",
        "uninstall_helper_failed"}) {
    Check(ErrorCodeText(local, Lang::En) != nullptr &&
              ErrorCodeText(local, Lang::Ru) != nullptr,
          std::string("strings: нет текста для локального кода ") + local);
  }
  Check(ErrorCodeText("no_such_code", Lang::Ru) == nullptr,
        "strings: неизвестный код -> nullptr (UI возьмёт message агента)");

  for (const char* reason :
       {"data_dir", "disk", "data_dir_and_disk", "health_unreachable"}) {
    Check(DegradedReasonText(reason, Lang::En) != nullptr &&
              DegradedReasonText(reason, Lang::Ru) != nullptr,
          std::string("strings: нет текста для reason ") + reason);
  }
  Check(DegradedReasonText("other", Lang::Ru) == nullptr,
        "strings: неизвестный reason -> nullptr");
  Check(std::wstring(Get(Str::MenuExit, Lang::Ru)) == L"Выход",
        "strings: RU-строка меню «Выход»");
  Check(std::wstring(Get(Str::MenuExit, Lang::En)) == L"Exit",
        "strings: EN-строка меню Exit");
  Check(std::wstring(Get(Str::CliHelp, Lang::Ru)).find(L"--shutdown") !=
                std::wstring::npos &&
            std::wstring(Get(Str::CliHelp, Lang::En)).find(L"--shutdown") !=
                std::wstring::npos,
        "strings: --help содержит --shutdown в обеих локалях");
  Check(
      std::wstring(Get(Str::CliHelp, Lang::Ru)).find(L"--uninstall-data") !=
              std::wstring::npos &&
          std::wstring(Get(Str::CliHelp, Lang::En)).find(L"--uninstall-data") !=
              std::wstring::npos,
      "strings: --help содержит --uninstall-data в обеих локалях");
  Check(
      std::wstring(Get(Str::CliHelp, Lang::Ru)).find(L"UAC не показывает") !=
              std::wstring::npos &&
          std::wstring(Get(Str::CliHelp, Lang::En)).find(L"does nothing") !=
              std::wstring::npos,
      "strings: --help описывает --remove-lan без UAC при отсутствии правила");

  // rc.2: выбор языка (settings selector, --lang, ошибка invalid_language).
  {
    using dcs::language::Choice;
    Choice parsed = Choice::Auto;
    Check(dcs::language::ParseChoice(L"auto", &parsed) &&
              parsed == Choice::Auto &&
              dcs::language::ParseChoice(L"EN", &parsed) &&
              parsed == Choice::En &&
              dcs::language::ParseChoice(L" ru ", &parsed) &&
              parsed == Choice::Ru,
          "language: auto/en/ru (регистр и пробелы)");
    Check(!dcs::language::ParseChoice(L"de", &parsed) &&
              !dcs::language::ParseChoice(L"", &parsed) &&
              !dcs::language::ParseChoice(L"english", &parsed),
          "language: неизвестные значения отклоняются");
    Check(std::wstring(dcs::language::ChoiceValue(Choice::Auto)) == L"auto" &&
              std::wstring(dcs::language::ChoiceValue(Choice::En)) == L"en" &&
              std::wstring(dcs::language::ChoiceValue(Choice::Ru)) == L"ru" &&
              std::wstring(dcs::language::ChoiceArg(Choice::Ru)) == L"ru" &&
              std::wstring(dcs::language::ChoiceArg(Choice::Auto)) == L"en",
          "language: значения для JSON и elevated --lang (auto→en)");
  }
  Check(ErrorCodeText("invalid_language", Lang::En) != nullptr &&
            ErrorCodeText("invalid_language", Lang::Ru) != nullptr,
        "strings: нет текста для кода invalid_language");
  Check(std::wstring(Get(Str::SettingsLanguageLabel, Lang::Ru)).find(L"Язык") !=
                std::wstring::npos &&
            std::wstring(Get(Str::SettingsLanguageAuto, Lang::Ru))
                    .find(L"Windows") != std::wstring::npos &&
            std::wstring(Get(Str::SettingsLanguageAuto, Lang::En))
                    .find(L"Windows") != std::wstring::npos,
        "strings: подписи селектора языка EN/RU");
  Check(std::wstring(Get(Str::CliHelp, Lang::Ru)).find(L"--lang auto|en|ru") !=
                std::wstring::npos &&
            std::wstring(Get(Str::CliHelp, Lang::En))
                    .find(L"--lang auto|en|ru") != std::wstring::npos,
        "strings: --help содержит --lang auto|en|ru в обеих локалях");
  Check(Get(Str::CliLangMissing, Lang::Ru) != nullptr &&
            Get(Str::CliLangInvalid, Lang::Ru) != nullptr &&
            Get(Str::CliLangGuiConflict, Lang::Ru) != nullptr &&
            Get(Str::SettingsLanguageApplying, Lang::Ru) != nullptr &&
            Get(Str::SettingsLanguageChanged, Lang::Ru) != nullptr &&
            Get(Str::SettingsLanguageFailed, Lang::Ru) != nullptr,
        "strings: тексты --lang/применения языка заданы");

  // Этап 10: тексты диалогов --uninstall-data и ключевые решения.
  for (Str id :
       {Str::UninstallTitle, Str::UninstallDataQuestionPrefix,
        Str::UninstallDataQuestionSuffix, Str::UninstallBackupsQuestionPrefix,
        Str::UninstallBackupsQuestionSuffix, Str::UninstallFinalBackupQuestion,
        Str::UninstallNoBackupQuestion, Str::UninstallDoneTitle,
        Str::UninstallErrorTitle, Str::UninstallErrorNoChanges,
        Str::UninstallDeletePartial, Str::UninstallNodeMissing,
        Str::UninstallHelperMissing, Str::UninstallHelperBadOutput,
        Str::UninstallBytesMb}) {
    Check(Get(id, Lang::En) != nullptr && Get(id, Lang::Ru) != nullptr,
          "strings: uninstall-строка отсутствует, id " +
              std::to_string(static_cast<int>(id)));
  }
  Check(std::wstring(Get(Str::UninstallTitle, Lang::Ru)).find(L"удаление") !=
            std::wstring::npos,
        "strings: RU-заголовок удаления данных");
  Check(
      std::wstring(Get(Str::UninstallFinalBackupQuestion, Lang::Ru))
              .find(L"Digital Character Sheets Backups") != std::wstring::npos,
      "strings: вопрос о финальном бэкапе упоминает папку по умолчанию");
  Check(std::wstring(Get(Str::UninstallNoBackupQuestion, Lang::Ru))
                .find(L"без финальной") != std::wstring::npos,
        "strings: отдельное подтверждение удаления без бэкапа");
}

void EmitCommands() {
  using namespace dcs::proto;
  std::vector<Command> commands;
  commands.push_back(MakeCommand(1, "start"));
  commands.push_back(MakeCommand(2, "stop"));
  commands.push_back(MakeCommand(3, "restart"));
  {
    Command command = MakeCommand(4, "open");
    command.AddString("target", "app");
    commands.push_back(command);
  }
  {
    Command command = MakeCommand(5, "open");
    command.AddString("target", "connect");
    commands.push_back(command);
  }
  commands.push_back(MakeCommand(6, "quit"));
  commands.push_back(MakeCommand(7, "status"));
  {
    Command command = MakeCommand(8, "setPort");
    command.AddInt("port", 3000);
    commands.push_back(command);
  }
  {
    Command command = MakeCommand(9, "logTail");
    command.AddInt("lines", 40);
    commands.push_back(command);
  }
  {
    Command command = MakeCommand(10, "restore");
    command.AddString("path", "C:\\backups\\копия \"1\"\\a.tar.gz");
    commands.push_back(command);
  }
  for (const Command& command : commands) {
    const std::string line = FormatCommandLine(command);
    std::fwrite(line.data(), 1, line.size(), stdout);
  }
}

// Режим сверки с Node: одна строка NDJSON на входе, одна строка-сводка на
// выходе. Содержимое строк не логируется, чтобы пароль/секреты не утекли.
void ParseStdin() {
  std::string line;
  while (std::getline(std::cin, line)) {
    if (!line.empty() && line.back() == '\r') line.pop_back();
    if (line.empty()) continue;
    dcs::proto::Message message;
    dcs::proto::ParseMessageLine(line, message);
    switch (message.kind) {
      case dcs::proto::MessageKind::Hello:
        std::printf("hello\t%s\t%d\n", message.hello.version.c_str(),
                    message.hello.pid);
        break;
      case dcs::proto::MessageKind::State: {
        const dcs::proto::StateInfo& s = message.state;
        std::printf(
            "state\t%s\t%d\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n",
            dcs::proto::StateName(s.state), s.port, s.version.c_str(),
            Sanitize(s.url).c_str(), Sanitize(s.effectiveDataDir).c_str(),
            Sanitize(s.code).c_str(), Sanitize(s.reason).c_str(),
            s.firstRunSeen ? "true" : "false",
            s.hasCredentials ? "true" : "false", Sanitize(s.message).c_str());
        break;
      }
      case dcs::proto::MessageKind::Operation:
        std::printf("operation\t%s\t%s\t%s\t%s\n",
                    message.operation.operation.c_str(),
                    message.operation.phase.c_str(),
                    Sanitize(message.operation.code).c_str(),
                    Sanitize(message.operation.path).c_str());
        break;
      case dcs::proto::MessageKind::Response: {
        if (message.idIsInt) {
          std::printf("response\t%lld\t%s\t%s\t%s\n", message.idInt,
                      message.ok ? "true" : "false",
                      Sanitize(message.error.code).c_str(),
                      Sanitize(message.StringField("state")).c_str());
        } else {
          std::printf("response\t%s\t%s\t%s\t%s\n", message.idString.c_str(),
                      message.ok ? "true" : "false",
                      Sanitize(message.error.code).c_str(),
                      Sanitize(message.StringField("state")).c_str());
        }
        break;
      }
      case dcs::proto::MessageKind::Unknown:
        std::printf("unknown\n");
        break;
      case dcs::proto::MessageKind::Invalid:
      default:
        std::printf("invalid\t%s\n", Sanitize(message.parseError).c_str());
        break;
    }
  }
}

}  // namespace

int main(int argc, char** argv) {
  if (argc >= 2 && std::string(argv[1]) == "--emit-commands") {
    EmitCommands();
    return 0;
  }
  if (argc >= 2 && std::string(argv[1]) == "--parse-stdin") {
    ParseStdin();
    return 0;
  }

  CheckJsonScalars();
  CheckJsonStrings();
  CheckJsonRejects();
  CheckJsonSerialize();
  CheckProtocolEvents();
  CheckProtocolResponses();
  CheckCommands();
  CheckStrings();

  if (gFailures == 0) {
    std::printf("WINTRAY SELFTEST OK (%d checks)\n", gChecks);
    return 0;
  }
  std::printf("WINTRAY SELFTEST FAILED (%d of %d checks)\n", gFailures,
              gChecks);
  return 1;
}
