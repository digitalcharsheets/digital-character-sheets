// NDJSON-протокол трей ↔ скрытый агент (scripts/wintray/PROTOCOL.md), версия 1.
// Модуль переносимый: только C++17 и json.*, без Windows API — self-check
// собирается host-компилятором. Строки UI/ошибок здесь не локализуются:
// трей берёт текст по `code`/`reason` из strings.*.
#pragma once

#include <string>
#include <utility>
#include <vector>

#include "json.h"

namespace dcs {
namespace proto {

constexpr int kProtocolVersion = 1;

enum class AgentState {
  Unknown,
  Stopped,
  Starting,
  Running,
  Degraded,
  Stopping,
  Error,
};

bool ParseStateName(const std::string& name, AgentState* state);
const char* StateName(AgentState state);

// Поля события `state` и ответов `status`/`start`/`stop`/`restart`.
struct StateInfo {
  AgentState state = AgentState::Unknown;
  bool hasState = false;

  int port = 0;
  bool hasPort = false;
  int portSetting = 0;
  bool hasPortSetting = false;
  std::string version;
  bool hasVersion = false;

  std::string url;
  std::string connectUrl;
  std::string loopbackUrl;
  bool hasUrl = false;
  bool hasConnectUrl = false;
  bool hasLoopbackUrl = false;

  std::string effectiveDataDir;
  std::string effectiveBackupDir;
  bool hasEffectiveDataDir = false;
  bool hasEffectiveBackupDir = false;

  bool firstRunSeen = false;
  bool hasFirstRunSeen = false;
  bool hasCredentials = false;
  bool hasHasCredentials = false;

  // degraded: reason ∈ data_dir | disk | data_dir_and_disk | health_unreachable
  std::string reason;
  bool hasReason = false;

  // error: code + message (message — диагностика агента; UI локализует по code)
  std::string code;
  bool hasCode = false;
  std::string message;
  bool hasMessage = false;
  bool hasExitCode = false;
  int exitCode = 0;
};

struct HelloInfo {
  std::string agent;
  std::string version;
  int pid = 0;
  bool hasVersion = false;
  bool hasPid = false;
};

struct OperationInfo {
  std::string operation;
  std::string phase;
  std::string message;
  std::string code;
  std::string path;
  bool hasOperation = false;
  bool hasPhase = false;
  bool hasMessage = false;
  bool hasCode = false;
  bool hasPath = false;

  // Уточнения moveData/recovery (PROTOCOL.md, событие operation).
  bool recovery = false;
  bool hasRecovery = false;
  std::string result;  // rolled_back | rollback_failed | cleanup_pending
  bool hasResult = false;
  bool cleanupPending = false;
  bool hasCleanupPending = false;
  bool restarted = false;
  bool hasRestarted = false;
  std::string state;
  bool hasState = false;
  std::string action;
  bool hasAction = false;
  std::string activeDataDir;
  bool hasActiveDataDir = false;
  std::string activeBackupDir;
  bool hasActiveBackupDir = false;
  std::vector<std::string> remainingOldPaths;

  // Терминальные фазы: после них операция считается завершённой.
  bool IsTerminal() const { return phase == "done" || phase == "failed"; }
};

// Ответ getSettings/setPort (поля настроек без state-события).
struct SettingsInfo {
  bool valid = false;
  std::string version;
  bool hasVersion = false;
  int port = 0;
  bool hasPort = false;
  int portSetting = 0;
  bool hasPortSetting = false;
  std::string portMode;
  bool hasPortMode = false;
  std::string dataDir;
  bool hasDataDir = false;
  std::string backupDir;
  bool hasBackupDir = false;
  std::string effectiveDataDir;
  bool hasEffectiveDataDir = false;
  std::string effectiveBackupDir;
  bool hasEffectiveBackupDir = false;
  std::string language;
  bool hasLanguage = false;
  bool firstRunSeen = false;
  bool hasFirstRunSeen = false;
  bool hasCredentials = false;
  bool hasHasCredentials = false;
};

struct ErrorInfo {
  std::string code;
  std::string message;
  bool present = false;
};

enum class MessageKind { Invalid, Hello, State, Operation, Response, Unknown };

struct Message {
  MessageKind kind = MessageKind::Invalid;
  bool hasProtocol = false;
  int protocol = 0;

  bool hasId = false;
  bool idIsInt = false;
  long long idInt = 0;
  std::string idString;

  bool hasOk = false;
  bool ok = false;

  HelloInfo hello;
  StateInfo state;
  OperationInfo operation;
  ErrorInfo error;

  // Исходный объект: дополнительные поля ответов (url, path, restarted, ...)
  // читаются через StringField/BoolField/IntField, чтобы не переписывать
  // структуры на каждом этапе.
  JsonValue raw;

  // Непусто, если kind == Invalid или сообщение не по контракту.
  std::string parseError;

  bool IdIsInt(long long value) const {
    return hasId && idIsInt && idInt == value;
  }
  bool IdIsString(const std::string& value) const {
    return hasId && !idIsInt && idString == value;
  }

  const JsonValue* Find(const std::string& key) const { return raw.Find(key); }
  bool HasField(const std::string& key) const { return raw.Has(key); }
  std::string StringField(const std::string& key,
                          const std::string& fallback = "") const;
  bool BoolField(const std::string& key, bool fallback = false) const;
  int IntField(const std::string& key, int fallback = 0) const;
  // Массив строк (remainingOldPaths в ответах/событиях moveData).
  std::vector<std::string> StringListField(const std::string& key) const;
};

// Разобрать строку NDJSON от агента. Ошибки не бросают исключений: kind ==
// Invalid и parseError. Пустая строка — Invalid (читатель NDJSON её
// пропускает).
bool ParseMessageLine(const std::string& line, Message& out);

// Разобрать поля getSettings/setPort (version/port/portSetting/portMode/
// dataDir/backupDir/effectiveDataDir/effectiveBackupDir/firstRunSeen/
// hasCredentials). Возвращает false, если объект не JSON-объект.
bool ParseSettingsFields(const JsonValue& object, SettingsInfo& out);

// Разобрать state-поля из объекта (событие state, ответ status/start/stop).
// Возвращает false при неверном типе `state` или объекта; остальные поля при
// этом всё равно заполняются, чтобы вызывающий мог показать диагностику.
bool ParseStateFields(const JsonValue& object, StateInfo& out,
                      std::string* error = nullptr);

ErrorInfo ParseErrorObject(const JsonValue& object);

// Команда агенту. Поля — только плоские скаляры (строки/числа/bool/null).
struct Command {
  long long id = 0;
  std::string cmd;
  std::vector<std::pair<std::string, JsonValue>> fields;

  void AddString(const std::string& key, const std::string& value) {
    fields.emplace_back(key, JsonValue::MakeString(value));
  }
  void AddInt(const std::string& key, long long value) {
    fields.emplace_back(key, JsonValue::MakeInt(value));
  }
  void AddBool(const std::string& key, bool value) {
    fields.emplace_back(key, JsonValue::MakeBool(value));
  }
};

Command MakeCommand(long long id, const std::string& cmd);

// JSON-строка команды (без перевода строки) и полная NDJSON-строка.
std::string FormatCommandJson(const Command& command);
std::string FormatCommandLine(const Command& command);

}  // namespace proto
}  // namespace dcs
