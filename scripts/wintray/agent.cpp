#include "agent.h"

#include <cstring>
#include <vector>

#include "version-info.h"
#include "win-util.h"

namespace dcs {
namespace {

constexpr size_t kMaxAgentLineBytes = 1024u * 1024u;
constexpr unsigned long long kAgentLogRotateBytes = 2ull * 1024ull * 1024ull;
constexpr unsigned long long kAgentLogMaxWrite = 64ull * 1024ull;

bool WriteAll(HANDLE handle, const char* data, size_t size) {
  size_t offset = 0;
  while (offset < size) {
    DWORD written = 0;
    const DWORD chunk = static_cast<DWORD>((size - offset) > kAgentLogMaxWrite
                                               ? kAgentLogMaxWrite
                                               : (size - offset));
    if (!WriteFile(handle, data + offset, chunk, &written, nullptr) ||
        written == 0) {
      return false;
    }
    offset += written;
  }
  return true;
}

void SafeClose(HANDLE& handle) {
  if (handle != nullptr && handle != INVALID_HANDLE_VALUE) {
    CloseHandle(handle);
  }
  handle = nullptr;
}

}  // namespace

AgentPaths AgentPaths::Resolve(const std::wstring& appDir) {
  AgentPaths paths;
  paths.appDir = appDir;
  paths.nodePath = JoinPath(appDir, L"runtime\\node.exe");
  paths.launcherPath = JoinPath(appDir, L"launcher.mjs");
  return paths;
}

AgentProcess::AgentProcess() { InitializeCriticalSection(&queueLock_); }

AgentProcess::~AgentProcess() {
  Cleanup();
  DeleteCriticalSection(&queueLock_);
}

bool AgentProcess::Start(const AgentPaths& paths, HWND notifyWnd,
                         UINT lineMessage, UINT eofMessage,
                         AgentLaunchError* error) {
  if (error != nullptr) *error = AgentLaunchError();
  if (process_ != nullptr) Cleanup();

  auto fail = [&](AgentLaunchStatus status, DWORD winError,
                  const std::wstring& detail) {
    if (error != nullptr) {
      error->status = status;
      error->winError = winError;
      error->detail = detail;
    }
    return false;
  };

  if (!FileExists(paths.nodePath)) {
    return fail(AgentLaunchStatus::NodeMissing, 0, paths.nodePath);
  }
  if (!FileExists(paths.launcherPath)) {
    return fail(AgentLaunchStatus::LauncherMissing, 0, paths.launcherPath);
  }

  const std::wstring logDir = LocalAppDataDir();
  if (!EnsureDir(logDir)) {
    return fail(AgentLaunchStatus::LogFailed, GetLastError(), logDir);
  }
  const std::wstring logPath = AgentLogPath();
  {
    // Ротация, чтобы stderr агента не рос без предела; .1 перезаписывается.
    WIN32_FILE_ATTRIBUTE_DATA data{};
    if (GetFileAttributesExW(logPath.c_str(), GetFileExInfoStandard, &data)) {
      const unsigned long long size =
          (static_cast<unsigned long long>(data.nFileSizeHigh) << 32) |
          data.nFileSizeLow;
      if (size > kAgentLogRotateBytes) {
        MoveFileExW(logPath.c_str(), (logPath + L".1").c_str(),
                    MOVEFILE_REPLACE_EXISTING);
      }
    }
  }

  SECURITY_ATTRIBUTES inheritable{};
  inheritable.nLength = sizeof(inheritable);
  inheritable.bInheritHandle = TRUE;
  HANDLE logHandle =
      CreateFileW(logPath.c_str(), FILE_APPEND_DATA | SYNCHRONIZE,
                  FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                  &inheritable, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (logHandle == INVALID_HANDLE_VALUE) {
    return fail(AgentLaunchStatus::LogFailed, GetLastError(), logPath);
  }
  const std::string header = "\r\n=== " + Narrow(TimestampNow()) +
                             " dcs-tray " + Narrow(DCS_VERSION_WSTRING) +
                             ": запуск агента (" + Narrow(paths.nodePath) +
                             " " + Narrow(paths.launcherPath) +
                             " --desktop-agent) ===\r\n";
  WriteAll(logHandle, header.data(), header.size());

  HANDLE stdinRead = nullptr;
  HANDLE stdinWrite = nullptr;
  HANDLE stdoutRead = nullptr;
  HANDLE stdoutWrite = nullptr;
  HANDLE job = nullptr;
  HANDLE process = nullptr;
  HANDLE thread = nullptr;

  auto cleanupLocal = [&]() {
    SafeClose(stdinRead);
    SafeClose(stdinWrite);
    SafeClose(stdoutRead);
    SafeClose(stdoutWrite);
    SafeClose(logHandle);
    SafeClose(job);
    SafeClose(thread);
    if (process != nullptr) {
      TerminateProcess(process, 1);
      WaitForSingleObject(process, 2000);
      SafeClose(process);
    }
  };

  if (!CreatePipe(&stdinRead, &stdinWrite, &inheritable, 0) ||
      !SetHandleInformation(stdinWrite, HANDLE_FLAG_INHERIT, 0)) {
    const DWORD code = GetLastError();
    cleanupLocal();
    return fail(AgentLaunchStatus::PipeFailed, code, L"stdin pipe");
  }
  if (!CreatePipe(&stdoutRead, &stdoutWrite, &inheritable, 0) ||
      !SetHandleInformation(stdoutRead, HANDLE_FLAG_INHERIT, 0)) {
    const DWORD code = GetLastError();
    cleanupLocal();
    return fail(AgentLaunchStatus::PipeFailed, code, L"stdout pipe");
  }

  job = CreateJobObjectW(nullptr, nullptr);
  if (job == nullptr) {
    const DWORD code = GetLastError();
    cleanupLocal();
    return fail(AgentLaunchStatus::JobFailed, code, L"CreateJobObject");
  }
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits,
                               sizeof(limits))) {
    const DWORD code = GetLastError();
    cleanupLocal();
    return fail(AgentLaunchStatus::JobFailed, code, L"SetInformationJobObject");
  }

  // Наследовать агенту только три нужных хэндла, а не всё, что есть у трея.
  SIZE_T attributeSize = 0;
  InitializeProcThreadAttributeList(nullptr, 1, 0, &attributeSize);
  std::vector<unsigned char> attributeBuffer(attributeSize);
  auto* attributeList =
      reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(attributeBuffer.data());
  bool attributeInitialized = InitializeProcThreadAttributeList(
                                  attributeList, 1, 0, &attributeSize) != FALSE;
  HANDLE inheritHandles[3] = {stdinRead, stdoutWrite, logHandle};
  bool attributeReady =
      attributeInitialized &&
      UpdateProcThreadAttribute(
          attributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, inheritHandles,
          sizeof(inheritHandles), nullptr, nullptr) != FALSE;
  if (!attributeReady) {
    const DWORD code = GetLastError();
    if (attributeInitialized) DeleteProcThreadAttributeList(attributeList);
    cleanupLocal();
    return fail(AgentLaunchStatus::CreateProcessFailed, code,
                L"proc thread attribute list");
  }

  STARTUPINFOEXW startup{};
  startup.StartupInfo.cb = sizeof(STARTUPINFOEXW);
  startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
  startup.StartupInfo.wShowWindow = SW_HIDE;
  startup.StartupInfo.hStdInput = stdinRead;
  startup.StartupInfo.hStdOutput = stdoutWrite;
  startup.StartupInfo.hStdError = logHandle;
  startup.lpAttributeList = attributeList;

  PROCESS_INFORMATION info{};
  std::wstring commandLine = QuoteArg(paths.nodePath) + L" " +
                             QuoteArg(paths.launcherPath) + L" --desktop-agent";
  std::vector<wchar_t> commandBuffer(commandLine.begin(), commandLine.end());
  commandBuffer.push_back(L'\0');
  const BOOL created = CreateProcessW(
      paths.nodePath.c_str(), commandBuffer.data(), nullptr, nullptr, TRUE,
      CREATE_NO_WINDOW | CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT |
          EXTENDED_STARTUPINFO_PRESENT,
      nullptr, paths.appDir.c_str(), &startup.StartupInfo, &info);
  const DWORD createError = created ? 0 : GetLastError();
  DeleteProcThreadAttributeList(attributeList);
  // Родительские копии дочерних концов больше не нужны.
  SafeClose(stdinRead);
  SafeClose(stdoutWrite);
  SafeClose(logHandle);
  if (!created) {
    cleanupLocal();
    return fail(AgentLaunchStatus::CreateProcessFailed, createError,
                paths.nodePath);
  }
  process = info.hProcess;
  thread = info.hThread;

  // Назначаем в job до ResumeThread: сервер и его дети родятся уже в job.
  if (!AssignProcessToJobObject(job, process)) {
    const DWORD code = GetLastError();
    cleanupLocal();
    return fail(AgentLaunchStatus::JobFailed, code,
                L"AssignProcessToJobObject");
  }
  if (ResumeThread(thread) == static_cast<DWORD>(-1)) {
    const DWORD code = GetLastError();
    cleanupLocal();
    return fail(AgentLaunchStatus::CreateProcessFailed, code, L"ResumeThread");
  }
  SafeClose(thread);

  process_ = process;
  pid_ = info.dwProcessId;
  job_ = job;
  stdinWrite_ = stdinWrite;
  stdoutRead_ = stdoutRead;
  notifyWnd_ = notifyWnd;
  lineMessage_ = lineMessage;
  eofMessage_ = eofMessage;
  readerFinished_ = 0;
  {
    EnterCriticalSection(&queueLock_);
    queue_.clear();
    LeaveCriticalSection(&queueLock_);
  }
  readerThread_ =
      CreateThread(nullptr, 0, &AgentProcess::ReaderProc, this, 0, nullptr);
  if (readerThread_ == nullptr) {
    const DWORD code = GetLastError();
    // Start уже завладел хэндлами; Cleanup завершит процесс и закроет job.
    Cleanup();
    return fail(AgentLaunchStatus::ReaderFailed, code, L"CreateThread");
  }
  LogTray(L"агент запущен: PID " + std::to_wstring(pid_) + L", " +
          paths.nodePath);
  return true;
}

DWORD WINAPI AgentProcess::ReaderProc(LPVOID param) {
  static_cast<AgentProcess*>(param)->ReaderLoop();
  return 0;
}

void AgentProcess::ReaderLoop() {
  std::string line;
  bool discarding = false;
  char chunk[4096];
  for (;;) {
    DWORD read = 0;
    const BOOL ok = ReadFile(stdoutRead_, chunk, sizeof(chunk), &read, nullptr);
    if (!ok || read == 0) {
      if (ok && read == 0 && !discarding && !line.empty()) {
        if (line.back() == '\r') line.pop_back();
        if (!line.empty()) PushLine(line, false);
      }
      break;
    }
    size_t i = 0;
    while (i < read) {
      if (discarding) {
        const void* newline = std::memchr(chunk + i, '\n', read - i);
        if (newline == nullptr) {
          i = read;
          break;
        }
        i = static_cast<size_t>(static_cast<const char*>(newline) - chunk) + 1;
        discarding = false;
        continue;
      }
      const void* newline = std::memchr(chunk + i, '\n', read - i);
      const size_t segmentEnd =
          newline != nullptr
              ? static_cast<size_t>(static_cast<const char*>(newline) - chunk)
              : static_cast<size_t>(read);
      const size_t segmentLength = segmentEnd - i;
      if (line.size() + segmentLength > kMaxAgentLineBytes) {
        // Слишком длинная строка: не копим её в памяти, сообщаем UI один раз
        // и пропускаем до следующего перевода строки.
        line.clear();
        PushLine(std::string(), true);
        if (newline != nullptr) {
          i = segmentEnd + 1;
        } else {
          discarding = true;
          i = read;
        }
        continue;
      }
      line.append(chunk + i, segmentLength);
      if (newline != nullptr) {
        i = segmentEnd + 1;
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (!line.empty()) PushLine(line, false);
        line.clear();
      } else {
        i = read;
      }
    }
  }
  InterlockedExchange(&readerFinished_, 1);
  if (notifyWnd_ != nullptr && eofMessage_ != 0) {
    PostMessageW(notifyWnd_, eofMessage_, 0, 0);
  }
}

void AgentProcess::PushLine(std::string text, bool overflow) {
  EnterCriticalSection(&queueLock_);
  queue_.push_back(AgentLine{std::move(text), overflow});
  LeaveCriticalSection(&queueLock_);
  if (notifyWnd_ != nullptr && lineMessage_ != 0) {
    PostMessageW(notifyWnd_, lineMessage_, 0, 0);
  }
}

std::deque<AgentLine> AgentProcess::TakeLines() {
  std::deque<AgentLine> lines;
  EnterCriticalSection(&queueLock_);
  lines.swap(queue_);
  LeaveCriticalSection(&queueLock_);
  return lines;
}

bool AgentProcess::ReaderFinished() const { return readerFinished_ != 0; }

bool AgentProcess::SendLine(const std::string& line) {
  if (stdinWrite_ == nullptr) return false;
  return WriteAll(stdinWrite_, line.data(), line.size());
}

void AgentProcess::CloseStdin() { SafeClose(stdinWrite_); }

bool AgentProcess::IsRunning() const {
  return process_ != nullptr &&
         WaitForSingleObject(process_, 0) == WAIT_TIMEOUT;
}

DWORD AgentProcess::ExitCode() const {
  DWORD code = 0;
  if (process_ != nullptr && GetExitCodeProcess(process_, &code)) return code;
  return 0xFFFFFFFFu;
}

bool AgentProcess::WaitExit(DWORD timeoutMs) {
  if (process_ == nullptr) return true;
  return WaitForSingleObject(process_, timeoutMs) == WAIT_OBJECT_0;
}

void AgentProcess::Terminate(DWORD exitCode) {
  if (process_ != nullptr && IsRunning()) {
    TerminateProcess(process_, exitCode);
    WaitForSingleObject(process_, 3000);
  }
}

void AgentProcess::CloseJob() {
  if (job_ != nullptr) {
    CloseHandle(job_);
    job_ = nullptr;
  }
}

void AgentProcess::JoinReader() {
  if (readerThread_ == nullptr) return;
  DWORD wait = WaitForSingleObject(readerThread_, 5000);
  if (wait == WAIT_TIMEOUT) {
    // Процесс уже завершён; если какой-то потомок всё ещё держит stdout,
    // отменяем синхронное чтение, чтобы не висеть на выходе.
    CancelSynchronousIo(readerThread_);
    wait = WaitForSingleObject(readerThread_, 3000);
  }
  if (wait == WAIT_TIMEOUT) {
    LogTray(
        L"поток чтения stdout агента не завершился; принудительное завершение");
    TerminateThread(readerThread_, 1);
    WaitForSingleObject(readerThread_, 1000);
  }
  CloseHandle(readerThread_);
  readerThread_ = nullptr;
}

void AgentProcess::Cleanup() {
  CloseJob();
  if (process_ != nullptr && WaitForSingleObject(process_, 0) == WAIT_TIMEOUT) {
    // Job уже закрыт; если процесс почему-то жив, добиваем его, чтобы не
    // оставить дерево после выхода трея.
    TerminateProcess(process_, 1);
    WaitForSingleObject(process_, 3000);
  }
  CloseStdin();
  JoinReader();
  SafeClose(stdoutRead_);
  if (process_ != nullptr) {
    CloseHandle(process_);
    process_ = nullptr;
  }
  pid_ = 0;
  notifyWnd_ = nullptr;
  lineMessage_ = 0;
  eofMessage_ = 0;
  EnterCriticalSection(&queueLock_);
  queue_.clear();
  LeaveCriticalSection(&queueLock_);
  readerFinished_ = 0;
}

}  // namespace dcs
