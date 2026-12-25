// --uninstall-data: инспекция целей через desktop-uninstall.mjs, решения
// пользователя (MessageBox + folder picker), вызов helper'а и показ итога.
// Все файловые операции выполняет helper; трей только спрашивает и передаёт
// флаги. В test-режиме (DCS_TRAY_TEST_HOOK=1 + CHOICES/AUTO) диалоги
// пропускаются, в stdout пишется JSON helper'а — для installer-smoke.
#include "uninstall.h"

#include <windows.h>

#include <shlobj.h>

#include <algorithm>
#include <string>
#include <utility>
#include <vector>

#include "cli.h"
#include "json.h"
#include "picker.h"
#include "strings.h"
#include "win-util.h"

namespace dcs {
namespace uninstall {
namespace {

using strings::Lang;
using strings::Str;

constexpr ULONGLONG kInspectTimeoutMs = 60000;
// Финальный бэкап большого data-dir может идти долго; ограничение — только
// защита от зависания helper'а.
constexpr ULONGLONG kExecuteTimeoutMs = 30 * 60 * 1000;
constexpr size_t kMaxCaptureBytes = 4 * 1024 * 1024;
constexpr wchar_t kDefaultBackupFolder[] =
    L"Digital Character Sheets Backups";

std::wstring GetStr(Str id, Lang lang) {
  return std::wstring(strings::Get(id, lang));
}

std::wstring TrimWs(const std::wstring& text) {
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
  return text.substr(begin, end - begin);
}

std::wstring LowerAscii(std::wstring text) {
  for (wchar_t& ch : text) {
    if (ch >= L'A' && ch <= L'Z') ch = static_cast<wchar_t>(ch - L'A' + L'a');
  }
  return text;
}

std::string TrimAscii(const std::string& text) {
  size_t begin = 0;
  size_t end = text.size();
  while (begin < end && (text[begin] == ' ' || text[begin] == '\t' ||
                         text[begin] == '\r' || text[begin] == '\n')) {
    ++begin;
  }
  while (end > begin && (text[end - 1] == ' ' || text[end - 1] == '\t' ||
                         text[end - 1] == '\r' || text[end - 1] == '\n')) {
    --end;
  }
  return text.substr(begin, end - begin);
}

bool ReadEnv(const wchar_t* name, std::wstring* value) {
  const DWORD needed = GetEnvironmentVariableW(name, nullptr, 0);
  if (needed == 0) return false;
  std::wstring buffer(needed, L'\0');
  const DWORD written = GetEnvironmentVariableW(name, &buffer[0], needed);
  if (written == 0 || written >= needed) return false;
  buffer.resize(written);
  if (value != nullptr) *value = buffer;
  return true;
}

bool EnvTruthy(const wchar_t* name) {
  std::wstring value;
  if (!ReadEnv(name, &value)) return false;
  value = LowerAscii(TrimWs(value));
  return value == L"1" || value == L"true" || value == L"yes";
}

bool TestHookEnabled() { return EnvTruthy(L"DCS_TRAY_TEST_HOOK"); }

void AppendLabel(std::wstring* text, const std::wstring& label,
                 const std::vector<std::wstring>& items) {
  if (items.empty()) return;
  if (!text->empty() && text->back() != L'\n') *text += L"\n";
  *text += label;
  for (const std::wstring& item : items) {
    *text += L"  - " + item + L"\n";
  }
}

void AddUnique(std::vector<std::wstring>* list, const std::wstring& value) {
  if (value.empty()) return;
  const std::wstring key = LowerAscii(value);
  for (const std::wstring& item : *list) {
    if (LowerAscii(item) == key) return;
  }
  list->push_back(value);
}

void ShowInfo(const std::wstring& text, const std::wstring& title) {
  MessageBoxW(nullptr, text.c_str(), title.c_str(),
              MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND);
}

void ShowErrorBox(const std::wstring& text, const std::wstring& title) {
  MessageBoxW(nullptr, text.c_str(), title.c_str(),
              MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
}

int AskYesNo(const std::wstring& text, const std::wstring& title,
             bool defaultYes) {
  return MessageBoxW(nullptr, text.c_str(), title.c_str(),
                     MB_YESNO | MB_ICONQUESTION | MB_SETFOREGROUND |
                         (defaultYes ? MB_DEFBUTTON1 : MB_DEFBUTTON2));
}

int AskYesNoCancel(const std::wstring& text, const std::wstring& title) {
  return MessageBoxW(nullptr, text.c_str(), title.c_str(),
                     MB_YESNOCANCEL | MB_ICONWARNING | MB_DEFBUTTON2 |
                         MB_SETFOREGROUND);
}

// Детерминированный формат размера (без локали): "1.2 MB"/"1.2 МБ".
std::wstring FormatBytes(long long bytes, Lang lang) {
  if (bytes < 0) bytes = 0;
  const wchar_t* unit = strings::Get(Str::UninstallBytesB, lang);
  if (bytes < 1024) {
    return std::to_wstring(bytes) + unit;
  }
  double value = static_cast<double>(bytes);
  if (bytes >= 1024LL * 1024 * 1024) {
    value /= 1024.0 * 1024.0 * 1024.0;
    unit = strings::Get(Str::UninstallBytesGb, lang);
  } else if (bytes >= 1024LL * 1024) {
    value /= 1024.0 * 1024.0;
    unit = strings::Get(Str::UninstallBytesMb, lang);
  } else {
    value /= 1024.0;
    unit = strings::Get(Str::UninstallBytesKb, lang);
  }
  const long long tenths = static_cast<long long>(value * 10.0 + 0.5);
  std::wstring text = std::to_wstring(tenths / 10);
  const long long fraction = tenths % 10;
  if (fraction != 0) text += L"." + std::to_wstring(fraction);
  return text + unit;
}

struct TargetEntry {
  std::wstring path;
  bool exists = false;
  bool hasBytes = false;
  long long bytes = 0;
};

struct InspectInfo {
  bool hasData = false;
  bool hasBackups = false;
  std::vector<TargetEntry> dataDirs;
  std::vector<TargetEntry> backupDirs;
};

struct HelperErrorInfo {
  std::string code;
  std::string message;
  std::vector<std::wstring> remaining;
  std::vector<std::wstring> deleted;
  std::vector<std::wstring> errors;
};

struct ExecuteInfo {
  std::vector<std::wstring> finalBackups;
  std::vector<std::wstring> deletedData;
  std::vector<std::wstring> deletedBackups;
  std::vector<std::wstring> keptData;
  std::vector<std::wstring> keptBackups;
  std::vector<std::wstring> warnings;
};

std::wstring JsonString(const JsonValue* value) {
  return value != nullptr && value->IsString() ? Widen(value->stringValue)
                                              : std::wstring();
}

void CollectStringArray(const JsonValue* array,
                        std::vector<std::wstring>* out) {
  if (array == nullptr || !array->IsArray()) return;
  for (const JsonValue& item : array->arrayValue) {
    if (item.IsString()) AddUnique(out, Widen(item.stringValue));
  }
}

std::vector<TargetEntry> ParseTargets(const JsonValue* array) {
  std::vector<TargetEntry> entries;
  if (array == nullptr || !array->IsArray()) return entries;
  for (const JsonValue& item : array->arrayValue) {
    if (!item.IsObject()) continue;
    TargetEntry entry;
    entry.path = JsonString(item.Find("path"));
    const JsonValue* exists = item.Find("exists");
    entry.exists = exists != nullptr && exists->IsBool() && exists->boolValue;
    const JsonValue* bytes = item.Find("bytes");
    if (bytes != nullptr && bytes->IsNumber() && bytes->numberValue >= 0) {
      entry.hasBytes = true;
      entry.bytes = bytes->isInteger ? bytes->intValue
                                     : static_cast<long long>(bytes->numberValue);
    }
    if (!entry.path.empty()) entries.push_back(entry);
  }
  return entries;
}

bool AnyExists(const std::vector<TargetEntry>& entries) {
  for (const TargetEntry& entry : entries) {
    if (entry.exists) return true;
  }
  return false;
}

std::wstring TargetList(const std::vector<TargetEntry>& entries, Lang lang) {
  std::wstring text;
  for (const TargetEntry& entry : entries) {
    if (!entry.exists) continue;
    text += L"  - " + entry.path;
    if (entry.hasBytes) text += L" (" + FormatBytes(entry.bytes, lang) + L")";
    text += L"\n";
  }
  return text;
}

void ParseHelperError(const JsonValue& root, HelperErrorInfo* error) {
  const JsonValue* err = root.Find("error");
  if (err == nullptr || !err->IsObject()) return;
  if (const JsonValue* code = err->Find("code");
      code != nullptr && code->IsString()) {
    error->code = code->stringValue;
  }
  if (const JsonValue* message = err->Find("message");
      message != nullptr && message->IsString()) {
    error->message = message->stringValue;
  }
  const JsonValue* details = err->Find("details");
  if (details == nullptr || !details->IsObject()) return;
  // Агрегированные remaining/deleted (если есть) точнее, чем суммы по видам.
  CollectStringArray(details->Find("remaining"), &error->remaining);
  if (error->remaining.empty()) {
    CollectStringArray(details->Find("remainingData"), &error->remaining);
    CollectStringArray(details->Find("remainingBackups"), &error->remaining);
  }
  CollectStringArray(details->Find("deleted"), &error->deleted);
  if (error->deleted.empty()) {
    CollectStringArray(details->Find("deletedData"), &error->deleted);
    CollectStringArray(details->Find("deletedBackups"), &error->deleted);
  }
  const JsonValue* errors = details->Find("errors");
  if (errors != nullptr && errors->IsArray()) {
    for (const JsonValue& item : errors->arrayValue) {
      if (item.IsString()) {
        AddUnique(&error->errors, Widen(item.stringValue));
      } else if (item.IsObject()) {
        std::wstring message = JsonString(item.Find("message"));
        if (message.empty()) message = JsonString(item.Find("path"));
        AddUnique(&error->errors, message);
      }
    }
  }
}

bool ParseInspect(const JsonValue& root, InspectInfo* info) {
  info->dataDirs = ParseTargets(root.Find("dataDirs"));
  info->backupDirs = ParseTargets(root.Find("backupDirs"));
  const JsonValue* hasData = root.Find("hasData");
  const JsonValue* hasBackups = root.Find("hasBackups");
  info->hasData = hasData != nullptr && hasData->IsBool()
                      ? hasData->boolValue
                      : AnyExists(info->dataDirs);
  info->hasBackups = hasBackups != nullptr && hasBackups->IsBool()
                         ? hasBackups->boolValue
                         : AnyExists(info->backupDirs);
  return true;
}

void CollectFinalBackups(const JsonValue* array,
                         std::vector<std::wstring>* out) {
  if (array == nullptr || !array->IsArray()) return;
  for (const JsonValue& item : array->arrayValue) {
    if (item.IsObject()) {
      const std::wstring path = JsonString(item.Find("path"));
      AddUnique(out, path);
    } else if (item.IsString()) {
      AddUnique(out, Widen(item.stringValue));
    }
  }
}

void ParseExecute(const JsonValue& root, ExecuteInfo* info) {
  CollectFinalBackups(root.Find("finalBackups"), &info->finalBackups);
  if (info->finalBackups.empty()) {
    const JsonValue* single = root.Find("finalBackup");
    if (single != nullptr && single->IsObject()) {
      AddUnique(&info->finalBackups, JsonString(single->Find("path")));
    }
  }
  CollectStringArray(root.Find("deletedData"), &info->deletedData);
  CollectStringArray(root.Find("deletedBackups"), &info->deletedBackups);
  CollectStringArray(root.Find("keptData"), &info->keptData);
  CollectStringArray(root.Find("keptBackups"), &info->keptBackups);
  CollectStringArray(root.Find("warnings"), &info->warnings);
}

std::wstring BuildErrorText(const HelperErrorInfo& error, Lang lang) {
  std::wstring text = GetStr(Str::UninstallErrorPrefix, lang);
  const wchar_t* known = strings::ErrorCodeText(error.code, lang);
  if (known != nullptr && known[0] != L'\0') {
    text += known;
  } else if (!error.code.empty()) {
    text += Widen(error.code);
  }
  const std::wstring message = TrimWs(Widen(error.message));
  if (!message.empty()) {
    if (!text.empty() && text.back() != L'\n') text += L"\n";
    text += message;
  }
  if (!error.deleted.empty()) {
    if (!text.empty() && text.back() != L'\n') text += L"\n";
    AppendLabel(&text, GetStr(Str::UninstallDeletedLabel, lang),
                error.deleted);
  }
  if (!error.remaining.empty()) {
    AppendLabel(&text, GetStr(Str::UninstallRemainingLabel, lang),
                error.remaining);
  }
  if (!error.errors.empty()) {
    AppendLabel(&text, GetStr(Str::UninstallErrorsLabel, lang), error.errors);
  }
  text += L"\n";
  text += GetStr(error.code == "delete_failed" ? Str::UninstallDeletePartial
                                               : Str::UninstallErrorNoChanges,
                 lang);
  return text;
}

std::wstring BuildResultText(const ExecuteInfo& result, Lang lang) {
  std::wstring text = GetStr(Str::UninstallDonePrefix, lang);
  if (!result.finalBackups.empty()) {
    AppendLabel(&text,
                GetStr(result.finalBackups.size() > 1
                           ? Str::UninstallFinalBackupsLabel
                           : Str::UninstallFinalBackupLabel,
                       lang),
                result.finalBackups);
  }
  AppendLabel(&text, GetStr(Str::UninstallDeletedDataLabel, lang),
              result.deletedData);
  AppendLabel(&text, GetStr(Str::UninstallDeletedBackupsLabel, lang),
              result.deletedBackups);
  AppendLabel(&text, GetStr(Str::UninstallKeptDataLabel, lang),
              result.keptData);
  AppendLabel(&text, GetStr(Str::UninstallKeptBackupsLabel, lang),
              result.keptBackups);
  AppendLabel(&text, GetStr(Str::UninstallWarningsLabel, lang),
              result.warnings);
  while (!text.empty() && text.back() == L'\n') text.pop_back();
  return text;
}

std::string BuildErrorJson(const std::string& code,
                           const std::wstring& message) {
  JsonValue error = JsonValue::MakeObject();
  error.objectValue.emplace_back("code", JsonValue::MakeString(code));
  error.objectValue.emplace_back("message",
                                 JsonValue::MakeString(Narrow(message)));
  JsonValue root = JsonValue::MakeObject();
  root.objectValue.emplace_back("ok", JsonValue::MakeBool(false));
  root.objectValue.emplace_back("error", error);
  return SerializeJson(root);
}

void EmitJson(const std::string& json) {
  const std::string line = TrimAscii(json);
  if (line.empty()) return;
  cli::WriteRawStd(STD_OUTPUT_HANDLE, line + "\n");
}

struct ProcessCapture {
  bool started = false;
  bool timedOut = false;
  DWORD exitCode = 1;
  std::string out;
  std::string err;
};

// Дочитать доступное из анонимного канала, не блокируясь: helper может
// писать больше буфера канала, поэтому читаем параллельно с ожиданием.
void DrainPipe(HANDLE pipe, std::string* out) {
  if (pipe == nullptr || pipe == INVALID_HANDLE_VALUE) return;
  char buffer[4096];
  for (;;) {
    DWORD available = 0;
    if (!PeekNamedPipe(pipe, nullptr, 0, nullptr, &available, nullptr) ||
        available == 0) {
      return;
    }
    const DWORD want =
        available < sizeof(buffer) ? available : static_cast<DWORD>(sizeof(buffer));
    DWORD read = 0;
    if (!ReadFile(pipe, buffer, want, &read, nullptr) || read == 0) return;
    if (out->size() < kMaxCaptureBytes) {
      const size_t room = kMaxCaptureBytes - out->size();
      out->append(buffer, read < room ? read : room);
    }
  }
}

ProcessCapture RunHelperCapture(const std::wstring& nodePath,
                                const std::wstring& helperPath,
                                const std::wstring& args,
                                const std::wstring& appDir,
                                ULONGLONG timeoutMs) {
  ProcessCapture result;
  SECURITY_ATTRIBUTES security{};
  security.nLength = sizeof(security);
  security.bInheritHandle = TRUE;
  HANDLE outRead = nullptr;
  HANDLE outWrite = nullptr;
  HANDLE errRead = nullptr;
  HANDLE errWrite = nullptr;
  HANDLE input = nullptr;
  if (!CreatePipe(&outRead, &outWrite, &security, 0) ||
      !CreatePipe(&errRead, &errWrite, &security, 0)) {
    if (outRead != nullptr) CloseHandle(outRead);
    if (outWrite != nullptr) CloseHandle(outWrite);
    if (errRead != nullptr) CloseHandle(errRead);
    if (errWrite != nullptr) CloseHandle(errWrite);
    return result;
  }
  SetHandleInformation(outRead, HANDLE_FLAG_INHERIT, 0);
  SetHandleInformation(errRead, HANDLE_FLAG_INHERIT, 0);
  input = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                      &security, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (input == INVALID_HANDLE_VALUE) input = nullptr;

  STARTUPINFOW startup{};
  startup.cb = sizeof(startup);
  startup.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
  startup.wShowWindow = SW_HIDE;
  startup.hStdInput = input != nullptr ? input : GetStdHandle(STD_INPUT_HANDLE);
  startup.hStdOutput = outWrite;
  startup.hStdError = errWrite;

  std::wstring command = QuoteArg(nodePath) + L" " + QuoteArg(helperPath) +
                         L" " + args;
  std::vector<wchar_t> commandBuffer(command.begin(), command.end());
  commandBuffer.push_back(L'\0');
  PROCESS_INFORMATION process{};
  const BOOL created = CreateProcessW(
      nodePath.c_str(), commandBuffer.data(), nullptr, nullptr, TRUE,
      CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT, nullptr,
      appDir.empty() ? nullptr : appDir.c_str(), &startup, &process);
  CloseHandle(outWrite);
  CloseHandle(errWrite);
  if (input != nullptr) CloseHandle(input);
  if (!created) {
    LogTray(L"uninstall-data: не удалось запустить helper: " +
            WinErrorText(GetLastError()));
    CloseHandle(outRead);
    CloseHandle(errRead);
    return result;
  }
  result.started = true;

  const ULONGLONG deadline = GetTickCount64() + timeoutMs;
  for (;;) {
    const DWORD wait = WaitForSingleObject(process.hProcess, 50);
    DrainPipe(outRead, &result.out);
    DrainPipe(errRead, &result.err);
    if (wait == WAIT_OBJECT_0) break;
    if (GetTickCount64() >= deadline) {
      result.timedOut = true;
      LogTray(L"uninstall-data: helper не завершился за таймаут");
      TerminateProcess(process.hProcess, 1);
      WaitForSingleObject(process.hProcess, 3000);
      break;
    }
  }
  DrainPipe(outRead, &result.out);
  DrainPipe(errRead, &result.err);
  if (!result.timedOut) {
    DWORD code = 1;
    if (GetExitCodeProcess(process.hProcess, &code)) result.exitCode = code;
  } else {
    result.exitCode = 1;
  }
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  CloseHandle(outRead);
  CloseHandle(errRead);
  return result;
}

std::wstring DocumentsDir() {
  wchar_t path[MAX_PATH] = {0};
  const HRESULT hr = SHGetFolderPathW(
      nullptr, CSIDL_PERSONAL | CSIDL_FLAG_CREATE, nullptr, SHGFP_TYPE_CURRENT,
      path);
  if (FAILED(hr) || path[0] == L'\0') return std::wstring();
  return std::wstring(path);
}

std::wstring DefaultBackupDir() {
  const std::wstring documents = DocumentsDir();
  if (documents.empty()) return std::wstring();
  return JoinPath(documents, kDefaultBackupFolder);
}

std::wstring StderrHint(const std::string& err) {
  std::string text = TrimAscii(err);
  if (text.size() > 400) text = text.substr(0, 400) + "...";
  return text.empty() ? std::wstring() : Widen(text);
}

// Разбор test-only CHOICES: строгий набор токенов, чтобы smoke не принял
// опечатку за «сохранить данные».
struct TestChoices {
  bool cancel = false;
  bool inspectOnly = false;
  bool deleteData = false;
  bool deleteBackups = false;
  bool backup = false;
  bool noBackup = false;
  bool keep = false;
};

bool ParseTestChoices(const std::wstring& raw, TestChoices* choices,
                      std::wstring* error) {
  std::wstring normalized = TrimWs(raw);
  size_t start = 0;
  while (start <= normalized.size()) {
    const size_t comma = normalized.find(L',', start);
    const std::wstring token =
        LowerAscii(TrimWs(normalized.substr(start, comma == std::wstring::npos
                                                       ? std::wstring::npos
                                                       : comma - start)));
    if (!token.empty()) {
      if (token == L"cancel") {
        choices->cancel = true;
      } else if (token == L"inspect") {
        choices->inspectOnly = true;
      } else if (token == L"delete-data") {
        choices->deleteData = true;
      } else if (token == L"delete-backups") {
        choices->deleteBackups = true;
      } else if (token == L"backup") {
        choices->backup = true;
      } else if (token == L"no-backup") {
        choices->noBackup = true;
      } else if (token == L"keep") {
        choices->keep = true;
      } else {
        *error = L"неизвестный токен DCS_TRAY_TEST_UNINSTALL_CHOICES: " +
                 token;
        return false;
      }
    }
    if (comma == std::wstring::npos) break;
    start = comma + 1;
  }
  if (choices->cancel) {
    if (choices->inspectOnly || choices->deleteData ||
        choices->deleteBackups || choices->backup || choices->noBackup ||
        choices->keep) {
      *error = L"cancel не сочетается с другими токенами CHOICES";
      return false;
    }
    return true;
  }
  if (choices->backup && choices->noBackup) {
    *error = L"backup и no-backup взаимоисключающие";
    return false;
  }
  if (choices->backup && !choices->deleteData) {
    *error = L"backup допустим только вместе с delete-data";
    return false;
  }
  if (choices->noBackup && !choices->deleteData) {
    *error = L"no-backup допустим только вместе с delete-data";
    return false;
  }
  if (choices->keep &&
      (choices->deleteData || choices->deleteBackups || choices->backup ||
       choices->noBackup || choices->inspectOnly)) {
    *error = L"keep не сочетается с удалением/inspect";
    return false;
  }
  if (choices->inspectOnly && (choices->deleteData || choices->deleteBackups ||
                               choices->backup || choices->noBackup)) {
    *error = L"inspect не сочетается с удалением";
    return false;
  }
  return true;
}

struct ExecutionPlan {
  bool deleteData = false;
  bool deleteBackups = false;
  std::wstring finalBackupDir;
};

// Общий вызов execute для интерактивного и test-режима. Возвращает 0/1 и
// печатает JSON helper'а в test-режиме.
int RunExecute(const std::wstring& nodePath, const std::wstring& helperPath,
               const std::wstring& appDir, const ExecutionPlan& plan,
               Lang lang, bool automated) {
  std::wstring args = L"--app-dir " + QuoteArg(appDir);
  if (plan.deleteData) args += L" --delete-data";
  if (plan.deleteBackups) args += L" --delete-backups";
  if (!plan.finalBackupDir.empty()) {
    args += L" --final-backup-dir " + QuoteArg(plan.finalBackupDir);
  }
  LogTray(L"uninstall-data: execute: " + args);
  const ProcessCapture call = RunHelperCapture(
      nodePath, helperPath, args, appDir, kExecuteTimeoutMs);
  const std::string raw = TrimAscii(call.out);
  const std::wstring title = GetStr(Str::UninstallErrorTitle, lang);
  if (!call.started) {
    const std::wstring message = GetStr(Str::UninstallHelperStartFailed, lang);
    LogTray(L"uninstall-data: helper не запущен: " + message);
    if (automated) {
      EmitJson(BuildErrorJson("uninstall_helper_failed", message));
    } else {
      ShowErrorBox(GetStr(Str::UninstallErrorPrefix, lang) + message +
                       L"\n\n" + GetStr(Str::UninstallErrorNoChanges, lang),
                   title);
    }
    return kUninstallError;
  }
  if (call.timedOut) {
    const std::wstring message = GetStr(Str::UninstallHelperTimeout, lang);
    LogTray(L"uninstall-data: таймаут helper'а");
    if (automated) {
      EmitJson(BuildErrorJson("uninstall_helper_failed", message));
    } else {
      ShowErrorBox(GetStr(Str::UninstallErrorPrefix, lang) + message + L"\n\n" +
                       GetStr(Str::UninstallErrorNoChanges, lang),
                   title);
    }
    return kUninstallError;
  }
  JsonValue root;
  if (!ParseJson(raw, root) || !root.IsObject()) {
    const std::wstring hint = StderrHint(call.err);
    LogTray(L"uninstall-data: некорректный JSON helper'а, exit=" +
            std::to_wstring(call.exitCode) + L", stderr=" + hint);
    const std::wstring message =
        GetStr(Str::UninstallHelperBadOutput, lang) +
        (hint.empty() ? std::wstring() : L"\n" + hint);
    if (automated) {
      EmitJson(BuildErrorJson("uninstall_helper_failed", message));
    } else {
      ShowErrorBox(GetStr(Str::UninstallErrorPrefix, lang) + message + L"\n\n" +
                       GetStr(Str::UninstallErrorNoChanges, lang),
                   title);
    }
    return kUninstallError;
  }
  const JsonValue* okField = root.Find("ok");
  if (okField == nullptr || !okField->IsBool()) {
    LogTray(L"uninstall-data: в JSON helper'а нет ok");
    const std::wstring message = GetStr(Str::UninstallHelperBadOutput, lang);
    if (automated) {
      EmitJson(BuildErrorJson("uninstall_helper_failed", message));
    } else {
      ShowErrorBox(GetStr(Str::UninstallErrorPrefix, lang) + message + L"\n\n" +
                       GetStr(Str::UninstallErrorNoChanges, lang),
                   title);
    }
    return kUninstallError;
  }
  if (!okField->boolValue || call.exitCode != 0) {
    HelperErrorInfo error;
    ParseHelperError(root, &error);
    if (error.code.empty()) error.code = "uninstall_helper_failed";
    if (error.message.empty()) {
      const std::wstring hint = StderrHint(call.err);
      error.message = hint.empty() ? "helper exit " + std::to_string(call.exitCode)
                                   : Narrow(hint);
    }
    LogTray(L"uninstall-data: ошибка helper'а: " + Widen(error.code) + L": " +
            Widen(error.message));
    if (automated) {
      if (!raw.empty()) {
        EmitJson(raw);
      } else {
        EmitJson(BuildErrorJson(error.code, Widen(error.message)));
      }
    } else {
      ShowErrorBox(BuildErrorText(error, lang), title);
    }
    return kUninstallError;
  }
  ExecuteInfo result;
  ParseExecute(root, &result);
  LogTray(L"uninstall-data: готово: удалено data=" +
          std::to_wstring(result.deletedData.size()) + L", backups=" +
          std::to_wstring(result.deletedBackups.size()) + L", финальных копий=" +
          std::to_wstring(result.finalBackups.size()));
  if (automated) {
    EmitJson(raw);
  } else {
    ShowInfo(BuildResultText(result, lang), GetStr(Str::UninstallDoneTitle, lang));
  }
  return kUninstallOk;
}

}  // namespace

int RunUninstallData(const std::wstring& appDir) {
  const Lang lang = strings::DetectLang(GetUserDefaultUILanguage());
  const std::wstring title = GetStr(Str::UninstallTitle, lang);
  const std::wstring errorTitle = GetStr(Str::UninstallErrorTitle, lang);

  const bool testHook = TestHookEnabled();
  std::wstring choicesRaw;
  const bool choicesDefined =
      ReadEnv(L"DCS_TRAY_TEST_UNINSTALL_CHOICES", &choicesRaw);
  const bool autoFlag = testHook && EnvTruthy(L"DCS_TRAY_TEST_UNINSTALL_AUTO");
  const bool automated = testHook && (choicesDefined || autoFlag);

  LogTray(L"uninstall-data: appDir=" + appDir +
          (automated ? L" (test env)" : L""));
  if (automated && !choicesDefined) choicesRaw.clear();

  TestChoices choices;
  if (automated) {
    std::wstring parseError;
    if (!ParseTestChoices(choicesRaw, &choices, &parseError)) {
      const std::wstring message =
          GetStr(Str::UninstallErrorPrefix, lang) + parseError;
      LogTray(L"uninstall-data: " + parseError);
      EmitJson(BuildErrorJson("bad_request", message));
      return kUninstallError;
    }
    if (choices.cancel) {
      LogTray(L"uninstall-data: отмена (test env)");
      return kUninstallCancelled;
    }
  }

  const std::wstring nodePath = JoinPath(appDir, L"runtime\\node.exe");
  const std::wstring helperPath = JoinPath(appDir, L"desktop-uninstall.mjs");
  std::wstring missing;
  if (!FileExists(nodePath)) {
    missing = GetStr(Str::UninstallNodeMissing, lang);
  } else if (!FileExists(helperPath)) {
    missing = GetStr(Str::UninstallHelperMissing, lang);
  }
  if (!missing.empty()) {
    LogTray(L"uninstall-data: " + missing);
    const std::wstring text = GetStr(Str::UninstallErrorPrefix, lang) + missing +
                              L"\n\n" +
                              GetStr(Str::UninstallErrorNoChanges, lang);
    if (automated) {
      EmitJson(BuildErrorJson("uninstall_helper_missing", missing));
    } else {
      ShowErrorBox(text, errorTitle);
    }
    return kUninstallError;
  }

  // 1. inspect: что вообще есть у пользователя.
  LogTray(L"uninstall-data: inspect");
  const ProcessCapture inspectCall = RunHelperCapture(
      nodePath, helperPath, L"--inspect --app-dir " + QuoteArg(appDir), appDir,
      kInspectTimeoutMs);
  const std::string inspectRaw = TrimAscii(inspectCall.out);
  auto inspectFailure = [&](const std::wstring& message,
                            const std::string& rawJson,
                            const std::string& code) -> int {
    LogTray(L"uninstall-data: inspect: " + message);
    if (automated) {
      if (!rawJson.empty()) {
        EmitJson(rawJson);
      } else {
        EmitJson(BuildErrorJson(code, message));
      }
    } else {
      ShowErrorBox(GetStr(Str::UninstallErrorPrefix, lang) + message + L"\n\n" +
                       GetStr(Str::UninstallErrorNoChanges, lang),
                   errorTitle);
    }
    return kUninstallError;
  };
  if (!inspectCall.started) {
    return inspectFailure(GetStr(Str::UninstallHelperStartFailed, lang), {},
                          "uninstall_helper_failed");
  }
  if (inspectCall.timedOut) {
    return inspectFailure(GetStr(Str::UninstallHelperTimeout, lang), {},
                          "uninstall_helper_failed");
  }
  JsonValue inspectRoot;
  if (!ParseJson(inspectRaw, inspectRoot) || !inspectRoot.IsObject()) {
    const std::wstring hint = StderrHint(inspectCall.err);
    LogTray(L"uninstall-data: inspect: некорректный JSON, exit=" +
            std::to_wstring(inspectCall.exitCode) + L", stderr=" + hint);
    return inspectFailure(GetStr(Str::UninstallHelperBadOutput, lang) +
                              (hint.empty() ? std::wstring() : L"\n" + hint),
                          {}, "uninstall_helper_failed");
  }
  const JsonValue* inspectOk = inspectRoot.Find("ok");
  if (inspectOk == nullptr || !inspectOk->IsBool() || !inspectOk->boolValue ||
      inspectCall.exitCode != 0) {
    HelperErrorInfo error;
    ParseHelperError(inspectRoot, &error);
    if (error.code.empty()) error.code = "uninstall_helper_failed";
    if (error.message.empty()) {
      const std::wstring hint = StderrHint(inspectCall.err);
      error.message = hint.empty() ? "helper exit " + std::to_string(inspectCall.exitCode)
                                   : Narrow(hint);
    }
    LogTray(L"uninstall-data: inspect: ошибка helper'а: " + Widen(error.code) +
            L": " + Widen(error.message));
    if (automated) {
      if (!inspectRaw.empty()) {
        EmitJson(inspectRaw);
      } else {
        EmitJson(BuildErrorJson(error.code, Widen(error.message)));
      }
    } else {
      ShowErrorBox(BuildErrorText(error, lang), errorTitle);
    }
    return kUninstallError;
  }
  InspectInfo info;
  ParseInspect(inspectRoot, &info);
  LogTray(L"uninstall-data: inspect: hasData=" +
          std::to_wstring(info.hasData ? 1 : 0) + L", hasBackups=" +
          std::to_wstring(info.hasBackups ? 1 : 0));

  // Нечего удалять — выходим без диалогов (контракт с деинсталлятором).
  if (!info.hasData && !info.hasBackups) {
    LogTray(L"uninstall-data: данных и бэкапов нет — ничего не делаем");
    if (automated) EmitJson(inspectRaw);
    return kUninstallOk;
  }

  std::wstring createdDefaultDir;
  auto cleanupCreatedDefault = [&]() {
    if (!createdDefaultDir.empty()) {
      // Удаляем только если мы его создали и он пуст; чужое/непустое не трогаем.
      RemoveDirectoryW(createdDefaultDir.c_str());
      createdDefaultDir.clear();
    }
  };

  ExecutionPlan plan;
  if (automated) {
    if (choices.inspectOnly) {
      EmitJson(inspectRaw);
      return kUninstallOk;
    }
    plan.deleteData = choices.deleteData;
    plan.deleteBackups = choices.deleteBackups;
    if (!plan.deleteData && !plan.deleteBackups) {
      LogTray(L"uninstall-data: данные/бэкапы сохраняются (test env)");
      EmitJson(inspectRaw);
      return kUninstallOk;
    }
    if (plan.deleteData && choices.backup) {
      std::wstring dir;
      if (!ReadEnv(L"DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR", &dir) ||
          TrimWs(dir).empty()) {
        dir = DefaultBackupDir();
      }
      dir = TrimWs(dir);
      if (dir.empty() || !IsAbsolutePath(dir)) {
        const std::wstring message = GetStr(Str::UninstallBackupDirInvalid, lang);
        LogTray(L"uninstall-data: " + message);
        EmitJson(BuildErrorJson("invalid_path", message));
        return kUninstallError;
      }
      plan.finalBackupDir = dir;
    }
    LogTray(L"uninstall-data: test plan: deleteData=" +
            std::to_wstring(plan.deleteData ? 1 : 0) + L", deleteBackups=" +
            std::to_wstring(plan.deleteBackups ? 1 : 0) + L", backup=" +
            std::to_wstring(plan.finalBackupDir.empty() ? 0 : 1));
    return RunExecute(nodePath, helperPath, appDir, plan, lang, true);
  }

  // 2. Интерактивные решения. По умолчанию данные и бэкапы сохраняются.
  if (info.hasData) {
    const std::wstring question =
        GetStr(Str::UninstallDataQuestionPrefix, lang) +
        TargetList(info.dataDirs, lang) +
        GetStr(Str::UninstallDataQuestionSuffix, lang);
    const int answer = AskYesNoCancel(question, title);
    if (answer != IDYES && answer != IDNO) {
      LogTray(L"uninstall-data: отмена в вопросе об данных");
      return kUninstallCancelled;
    }
    plan.deleteData = answer == IDYES;
  }

  if (plan.deleteData) {
    const int backupAnswer = AskYesNo(
        GetStr(Str::UninstallFinalBackupQuestion, lang),
        GetStr(Str::UninstallFinalBackupTitle, lang), true);
    if (backupAnswer == IDYES) {
      const std::wstring defaultDir = DefaultBackupDir();
      const std::wstring documents = DocumentsDir();
      std::wstring initialDir = defaultDir.empty() ? documents : defaultDir;
      if (!defaultDir.empty() && !DirExists(defaultDir)) {
        if (CreateDirectoryW(defaultDir.c_str(), nullptr)) {
          createdDefaultDir = defaultDir;
        }
      }
      std::wstring chosen;
      std::wstring pickerError;
      const bool picked = PickFolder(
          nullptr, initialDir, GetStr(Str::UninstallPickBackupTitle, lang),
          &chosen, &pickerError);
      if (picked) {
        plan.finalBackupDir = chosen;
      } else if (!pickerError.empty()) {
        cleanupCreatedDefault();
        const std::wstring message =
            GetStr(Str::PickerError, lang) + L"\n" + pickerError;
        LogTray(L"uninstall-data: " + message);
        ShowErrorBox(GetStr(Str::UninstallErrorPrefix, lang) + message +
                         L"\n\n" + GetStr(Str::UninstallErrorNoChanges, lang),
                     errorTitle);
        return kUninstallError;
      } else {
        // Отмена picker'а — не отказ от удаления: спрашиваем отдельно.
        cleanupCreatedDefault();
        const int withoutBackup = AskYesNo(
            GetStr(Str::UninstallNoBackupQuestion, lang),
            GetStr(Str::UninstallNoBackupTitle, lang), false);
        if (withoutBackup == IDYES) {
          plan.finalBackupDir.clear();
        } else {
          plan.deleteData = false;
        }
      }
    } else {
      // Отказ от бэкапа — отдельное подтверждение (по умолчанию «Нет»).
      const int withoutBackup = AskYesNo(
          GetStr(Str::UninstallNoBackupQuestion, lang),
          GetStr(Str::UninstallNoBackupTitle, lang), false);
      if (withoutBackup == IDYES) {
        plan.finalBackupDir.clear();
      } else {
        plan.deleteData = false;
      }
    }
  }

  if (info.hasBackups) {
    const std::wstring question =
        GetStr(Str::UninstallBackupsQuestionPrefix, lang) +
        TargetList(info.backupDirs, lang) +
        GetStr(Str::UninstallBackupsQuestionSuffix, lang);
    const int answer = AskYesNoCancel(question, title);
    if (answer != IDYES && answer != IDNO) {
      LogTray(L"uninstall-data: отмена в вопросе о бэкапах");
      cleanupCreatedDefault();
      return kUninstallCancelled;
    }
    plan.deleteBackups = answer == IDYES;
  }

  if (!plan.deleteData && !plan.deleteBackups) {
    LogTray(L"uninstall-data: данные и бэкапы сохранены пользователем");
    cleanupCreatedDefault();
    return kUninstallOk;
  }
  if (!createdDefaultDir.empty() &&
      LowerAscii(plan.finalBackupDir) != LowerAscii(createdDefaultDir)) {
    // Пользователь выбрал другую папку: созданный для picker'а пустой
    // каталог по умолчанию убираем, чтобы не оставлять следов.
    cleanupCreatedDefault();
  } else {
    createdDefaultDir.clear();
  }
  LogTray(L"uninstall-data: решения: deleteData=" +
          std::to_wstring(plan.deleteData ? 1 : 0) + L", deleteBackups=" +
          std::to_wstring(plan.deleteBackups ? 1 : 0) + L", backup=" +
          std::to_wstring(plan.finalBackupDir.empty() ? 0 : 1));
  return RunExecute(nodePath, helperPath, appDir, plan, lang, false);
}

}  // namespace uninstall
}  // namespace dcs
