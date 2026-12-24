#include "protocol.h"

#include <climits>
#include <cmath>

namespace dcs {
namespace proto {
namespace {

bool IsBlank(const std::string& text) {
  for (const char c : text) {
    if (c != ' ' && c != '\t' && c != '\n' && c != '\r') return false;
  }
  return true;
}

bool ReadStringField(const JsonValue& object, const char* key,
                     std::string& out, bool& present) {
  const JsonValue* value = object.Find(key);
  if (value == nullptr || !value->IsString()) return false;
  out = value->stringValue;
  present = true;
  return true;
}

bool ReadIntField(const JsonValue& object, const char* key, int& out,
                  bool& present) {
  const JsonValue* value = object.Find(key);
  if (value == nullptr || !value->IsNumber()) return false;
  if (value->isInteger) {
    if (value->intValue < INT_MIN || value->intValue > INT_MAX) return false;
    out = static_cast<int>(value->intValue);
  } else {
    if (!std::isfinite(value->numberValue)) return false;
    out = static_cast<int>(value->numberValue);
  }
  present = true;
  return true;
}

bool ReadBoolField(const JsonValue& object, const char* key, bool& out,
                   bool& present) {
  const JsonValue* value = object.Find(key);
  if (value == nullptr || !value->IsBool()) return false;
  out = value->boolValue;
  present = true;
  return true;
}

}  // namespace

bool ParseStateName(const std::string& name, AgentState* state) {
  if (state == nullptr) return false;
  if (name == "stopped") {
    *state = AgentState::Stopped;
  } else if (name == "starting") {
    *state = AgentState::Starting;
  } else if (name == "running") {
    *state = AgentState::Running;
  } else if (name == "degraded") {
    *state = AgentState::Degraded;
  } else if (name == "stopping") {
    *state = AgentState::Stopping;
  } else if (name == "error") {
    *state = AgentState::Error;
  } else {
    return false;
  }
  return true;
}

const char* StateName(AgentState state) {
  switch (state) {
    case AgentState::Stopped:
      return "stopped";
    case AgentState::Starting:
      return "starting";
    case AgentState::Running:
      return "running";
    case AgentState::Degraded:
      return "degraded";
    case AgentState::Stopping:
      return "stopping";
    case AgentState::Error:
      return "error";
    case AgentState::Unknown:
    default:
      return "unknown";
  }
}

bool ParseStateFields(const JsonValue& object, StateInfo& out,
                      std::string* error) {
  out = StateInfo();
  if (!object.IsObject()) {
    if (error != nullptr) *error = "state-поля должны быть объектом";
    return false;
  }
  bool ok = true;
  if (const JsonValue* stateValue = object.Find("state")) {
    if (stateValue->IsString()) {
      if (ParseStateName(stateValue->stringValue, &out.state)) {
        out.hasState = true;
      } else {
        ok = false;
        if (error != nullptr) *error = "неизвестное имя состояния";
      }
    } else {
      ok = false;
      if (error != nullptr) *error = "поле state должно быть строкой";
    }
  }
  ReadStringField(object, "version", out.version, out.hasVersion);
  ReadIntField(object, "port", out.port, out.hasPort);
  ReadIntField(object, "portSetting", out.portSetting, out.hasPortSetting);
  ReadStringField(object, "url", out.url, out.hasUrl);
  ReadStringField(object, "connectUrl", out.connectUrl, out.hasConnectUrl);
  ReadStringField(object, "loopbackUrl", out.loopbackUrl, out.hasLoopbackUrl);
  ReadStringField(object, "effectiveDataDir", out.effectiveDataDir,
                  out.hasEffectiveDataDir);
  ReadStringField(object, "effectiveBackupDir", out.effectiveBackupDir,
                  out.hasEffectiveBackupDir);
  ReadBoolField(object, "firstRunSeen", out.firstRunSeen, out.hasFirstRunSeen);
  ReadBoolField(object, "hasCredentials", out.hasCredentials,
                out.hasHasCredentials);
  ReadStringField(object, "reason", out.reason, out.hasReason);
  ReadStringField(object, "message", out.message, out.hasMessage);
  ReadStringField(object, "code", out.code, out.hasCode);
  ReadIntField(object, "exitCode", out.exitCode, out.hasExitCode);
  return ok;
}

ErrorInfo ParseErrorObject(const JsonValue& object) {
  ErrorInfo info;
  const JsonValue* errorValue = object.Find("error");
  if (errorValue == nullptr || !errorValue->IsObject()) return info;
  info.present = true;
  bool ignored = false;
  ReadStringField(*errorValue, "code", info.code, ignored);
  bool hasMessage = false;
  ReadStringField(*errorValue, "message", info.message, hasMessage);
  return info;
}

std::string Message::StringField(const std::string& key,
                                 const std::string& fallback) const {
  const JsonValue* value = raw.Find(key);
  if (value == nullptr || !value->IsString()) return fallback;
  return value->stringValue;
}

bool Message::BoolField(const std::string& key, bool fallback) const {
  const JsonValue* value = raw.Find(key);
  if (value == nullptr || !value->IsBool()) return fallback;
  return value->boolValue;
}

int Message::IntField(const std::string& key, int fallback) const {
  const JsonValue* value = raw.Find(key);
  if (value == nullptr || !value->IsNumber()) return fallback;
  if (value->isInteger) {
    if (value->intValue < INT_MIN || value->intValue > INT_MAX) return fallback;
    return static_cast<int>(value->intValue);
  }
  if (!std::isfinite(value->numberValue)) return fallback;
  return static_cast<int>(value->numberValue);
}

bool ParseMessageLine(const std::string& line, Message& out) {
  out = Message();
  if (IsBlank(line)) {
    out.kind = MessageKind::Invalid;
    out.parseError = "пустая строка";
    return false;
  }
  JsonValue root;
  JsonParseError jsonError;
  if (!ParseJson(line, root, &jsonError)) {
    out.kind = MessageKind::Invalid;
    out.parseError = "некорректный JSON: " + jsonError.message;
    return false;
  }
  if (!root.IsObject()) {
    out.kind = MessageKind::Invalid;
    out.parseError = "ожидался JSON-объект";
    return false;
  }
  out.raw = root;

  if (const JsonValue* protocol = root.Find("protocol")) {
    out.hasProtocol = true;
    if (!protocol->IsNumber() || !protocol->isInteger) {
      out.kind = MessageKind::Invalid;
      out.parseError = "protocol должен быть целым числом";
      return false;
    }
    out.protocol = static_cast<int>(protocol->intValue);
    if (out.protocol != kProtocolVersion) {
      out.kind = MessageKind::Invalid;
      out.parseError = "неподдерживаемая версия protocol";
      return false;
    }
  }

  if (const JsonValue* idValue = root.Find("id")) {
    if (idValue->IsNumber() && idValue->isInteger) {
      out.hasId = true;
      out.idIsInt = true;
      out.idInt = idValue->intValue;
    } else if (idValue->IsString() && !idValue->stringValue.empty()) {
      out.hasId = true;
      out.idIsInt = false;
      out.idString = idValue->stringValue;
    } else {
      out.kind = MessageKind::Invalid;
      out.parseError = "id должен быть целым числом или непустой строкой";
      return false;
    }
  }

  if (const JsonValue* eventValue = root.Find("event")) {
    if (!eventValue->IsString()) {
      out.kind = MessageKind::Invalid;
      out.parseError = "event должен быть строкой";
      return false;
    }
    const std::string& event = eventValue->stringValue;
    if (event == "hello") {
      out.kind = MessageKind::Hello;
      bool ignored = false;
      ReadStringField(root, "agent", out.hello.agent, ignored);
      ReadStringField(root, "version", out.hello.version,
                      out.hello.hasVersion);
      ReadIntField(root, "pid", out.hello.pid, out.hello.hasPid);
      return true;
    }
    if (event == "state") {
      std::string stateError;
      const bool stateOk = ParseStateFields(root, out.state, &stateError);
      if (!stateOk || !out.state.hasState) {
        out.kind = MessageKind::Invalid;
        out.parseError =
            stateError.empty() ? "событие state без корректного state"
                               : stateError;
        return false;
      }
      out.kind = MessageKind::State;
      return true;
    }
    if (event == "operation") {
      ReadStringField(root, "operation", out.operation.operation,
                      out.operation.hasOperation);
      ReadStringField(root, "phase", out.operation.phase,
                      out.operation.hasPhase);
      ReadStringField(root, "message", out.operation.message,
                      out.operation.hasMessage);
      ReadStringField(root, "code", out.operation.code, out.operation.hasCode);
      ReadStringField(root, "path", out.operation.path, out.operation.hasPath);
      if (!out.operation.hasOperation || !out.operation.hasPhase) {
        out.kind = MessageKind::Invalid;
        out.parseError = "событие operation без operation/phase";
        return false;
      }
      out.kind = MessageKind::Operation;
      return true;
    }
    // Неизвестное событие — не ошибка: трей игнорирует его (совместимость
    // вперёд, PROTOCOL.md «Совместимость»).
    out.kind = MessageKind::Unknown;
    return true;
  }

  if (out.hasId && root.Has("ok")) {
    const JsonValue* okValue = root.Find("ok");
    if (!okValue->IsBool()) {
      out.kind = MessageKind::Invalid;
      out.parseError = "ok должен быть boolean";
      return false;
    }
    out.kind = MessageKind::Response;
    out.hasOk = true;
    out.ok = okValue->boolValue;
    // Ответы start/stop/restart/status несут те же state-поля, что и события;
    // разбираем их терпимо: у ok:false и будущих команд их может не быть.
    ParseStateFields(root, out.state, nullptr);
    if (!out.ok) out.error = ParseErrorObject(root);
    return true;
  }
  if (out.hasId) {
    out.kind = MessageKind::Invalid;
    out.parseError = "ответ без поля ok";
    return false;
  }
  if (root.Has("ok")) {
    out.kind = MessageKind::Invalid;
    out.parseError = "ответ без id";
    return false;
  }
  out.kind = MessageKind::Invalid;
  out.parseError = "сообщение без event или id/ok";
  return false;
}

Command MakeCommand(long long id, const std::string& cmd) {
  Command command;
  command.id = id;
  command.cmd = cmd;
  return command;
}

std::string FormatCommandJson(const Command& command) {
  JsonValue object = JsonValue::MakeObject();
  object.objectValue.emplace_back("protocol",
                                  JsonValue::MakeInt(kProtocolVersion));
  object.objectValue.emplace_back("id", JsonValue::MakeInt(command.id));
  object.objectValue.emplace_back("cmd", JsonValue::MakeString(command.cmd));
  for (const auto& field : command.fields) {
    object.objectValue.push_back(field);
  }
  return SerializeJson(object);
}

std::string FormatCommandLine(const Command& command) {
  return FormatCommandJson(command) + "\n";
}

}  // namespace proto
}  // namespace dcs
