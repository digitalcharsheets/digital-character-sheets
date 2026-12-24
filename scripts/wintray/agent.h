// Скрытый Node-агент: запуск `runtime\node.exe launcher.mjs --desktop-agent`
// без окна, Job Object с KILL_ON_JOB_CLOSE, pipe stdin/stdout, stderr в
// desktop-agent.log. Поток-читатель складывает строки stdout в очередь и
// будит UI-поток сообщением; UI-поток забирает строки через TakeLines().
#pragma once

#include <windows.h>

#include <deque>
#include <string>

namespace dcs {

enum class AgentLaunchStatus {
  Ok,
  NodeMissing,
  LauncherMissing,
  CreateProcessFailed,
  JobFailed,
  PipeFailed,
  LogFailed,
  ReaderFailed,
};

struct AgentLaunchError {
  AgentLaunchStatus status = AgentLaunchStatus::Ok;
  DWORD winError = 0;
  std::wstring detail;  // путь или пояснение для лога/сообщения
};

struct AgentPaths {
  std::wstring appDir;
  std::wstring nodePath;
  std::wstring launcherPath;

  static AgentPaths Resolve(const std::wstring& appDir);
};

struct AgentLine {
  std::string text;
  bool overflow = false;
};

class AgentProcess {
 public:
  AgentProcess();
  ~AgentProcess();
  AgentProcess(const AgentProcess&) = delete;
  AgentProcess& operator=(const AgentProcess&) = delete;

  // Запустить агента. При ошибке возвращает false и заполняет error; все
  // частично созданные хэндлы/процессы уже закрыты.
  bool Start(const AgentPaths& paths, HWND notifyWnd, UINT lineMessage,
             UINT eofMessage, AgentLaunchError* error);

  bool SendLine(const std::string& line);
  void CloseStdin();

  bool IsRunning() const;
  DWORD Pid() const { return pid_; }
  DWORD ExitCode() const;
  bool WaitExit(DWORD timeoutMs);
  void Terminate(DWORD exitCode = 1);

  // Закрыть Job Object: KILL_ON_JOB_CLOSE завершает всё дерево процессов.
  void CloseJob();

  // Дождаться потока-читателя, закрыть pipe-хэндлы и хэндл процесса.
  // Вызывать после CloseJob()/Terminate() (или когда процесс уже вышел).
  void Cleanup();

  // Забрать накопленные строки (UI-поток).
  std::deque<AgentLine> TakeLines();
  bool ReaderFinished() const;

 private:
  static DWORD WINAPI ReaderProc(LPVOID param);
  void ReaderLoop();
  void PushLine(std::string text, bool overflow);
  void JoinReader();

  HANDLE process_ = nullptr;
  HANDLE job_ = nullptr;
  HANDLE stdinWrite_ = nullptr;
  HANDLE stdoutRead_ = nullptr;
  HANDLE readerThread_ = nullptr;
  DWORD pid_ = 0;
  HWND notifyWnd_ = nullptr;
  UINT lineMessage_ = 0;
  UINT eofMessage_ = 0;
  CRITICAL_SECTION queueLock_;
  std::deque<AgentLine> queue_;
  volatile LONG readerFinished_ = 0;
};

}  // namespace dcs
