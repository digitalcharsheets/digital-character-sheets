#include "win-util.h"

#include <shlobj.h>
#include <tlhelp32.h>

#include <algorithm>
#include <cwctype>

namespace dcs {
namespace {

std::wstring Pad2(unsigned value) {
  return value < 10 ? L"0" + std::to_wstring(value) : std::to_wstring(value);
}

bool IsSeparator(wchar_t c) { return c == L'\\' || c == L'/'; }

void StripTrailingSeparators(std::wstring& path) {
  while (path.size() > 1 && IsSeparator(path.back())) {
    if (path.size() == 3 && path[1] == L':')
      break;  // корень диска, например C:
    path.pop_back();
  }
}

void RotateIfLarge(const std::wstring& path, unsigned long long limitBytes) {
  WIN32_FILE_ATTRIBUTE_DATA data{};
  if (!GetFileAttributesExW(path.c_str(), GetFileExInfoStandard, &data)) return;
  const unsigned long long size =
      (static_cast<unsigned long long>(data.nFileSizeHigh) << 32) |
      data.nFileSizeLow;
  if (size <= limitBytes) return;
  const std::wstring backup = path + L".1";
  MoveFileExW(path.c_str(), backup.c_str(), MOVEFILE_REPLACE_EXISTING);
}

bool AppendUtf8Line(const std::wstring& path, const std::string& line) {
  HANDLE file =
      CreateFileW(path.c_str(), FILE_APPEND_DATA | SYNCHRONIZE,
                  FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                  nullptr, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (file == INVALID_HANDLE_VALUE) return false;
  DWORD written = 0;
  const BOOL ok = WriteFile(file, line.data(), static_cast<DWORD>(line.size()),
                            &written, nullptr);
  CloseHandle(file);
  return ok != FALSE && written == line.size();
}

}  // namespace

std::wstring Widen(const std::string& utf8) {
  if (utf8.empty()) return std::wstring();
  int length = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(),
                                   static_cast<int>(utf8.size()), nullptr, 0);
  UINT flags = MB_ERR_INVALID_CHARS;
  if (length <= 0) {
    // Битые байты не должны ронять трей: заменяем их, а не теряем строку.
    flags = 0;
    length = MultiByteToWideChar(CP_UTF8, flags, utf8.data(),
                                 static_cast<int>(utf8.size()), nullptr, 0);
  }
  if (length <= 0) return std::wstring();
  std::wstring result(static_cast<size_t>(length), L'\0');
  MultiByteToWideChar(CP_UTF8, flags, utf8.data(),
                      static_cast<int>(utf8.size()), &result[0], length);
  return result;
}

std::string Narrow(const std::wstring& wide) {
  if (wide.empty()) return std::string();
  const int length = WideCharToMultiByte(CP_UTF8, 0, wide.data(),
                                         static_cast<int>(wide.size()), nullptr,
                                         0, nullptr, nullptr);
  if (length <= 0) return std::string();
  std::string result(static_cast<size_t>(length), '\0');
  WideCharToMultiByte(CP_UTF8, 0, wide.data(), static_cast<int>(wide.size()),
                      &result[0], length, nullptr, nullptr);
  return result;
}

std::wstring ExePath() {
  std::wstring buffer(512, L'\0');
  for (;;) {
    const DWORD written = GetModuleFileNameW(nullptr, &buffer[0],
                                             static_cast<DWORD>(buffer.size()));
    if (written == 0) return std::wstring();
    if (written < buffer.size() - 1) {
      buffer.resize(written);
      return buffer;
    }
    if (buffer.size() >= 32768) {
      buffer.resize(written);
      return buffer;
    }
    buffer.resize(buffer.size() * 2);
  }
}

std::wstring DirName(const std::wstring& path) {
  if (path.empty()) return std::wstring();
  std::wstring normalized = path;
  StripTrailingSeparators(normalized);
  if (normalized.size() == 3 && normalized[1] == L':' &&
      IsSeparator(normalized[2])) {
    return normalized;
  }
  const size_t pos = normalized.find_last_of(L"\\/");
  if (pos == std::wstring::npos) return std::wstring();
  if (pos == 0) return std::wstring(1, normalized[0]);
  if (pos == 2 && normalized[1] == L':') return normalized.substr(0, 3);
  return normalized.substr(0, pos);
}

std::wstring BaseName(const std::wstring& path) {
  const size_t pos = path.find_last_of(L"\\/");
  return pos == std::wstring::npos ? path : path.substr(pos + 1);
}

std::wstring JoinPath(const std::wstring& dir, const std::wstring& name) {
  if (dir.empty()) return name;
  if (name.empty()) return dir;
  if (IsSeparator(dir.back())) return dir + name;
  return dir + L"\\" + name;
}

bool FileExists(const std::wstring& path) {
  if (path.empty()) return false;
  const DWORD attributes = GetFileAttributesW(path.c_str());
  return attributes != INVALID_FILE_ATTRIBUTES &&
         (attributes & FILE_ATTRIBUTE_DIRECTORY) == 0;
}

bool DirExists(const std::wstring& path) {
  if (path.empty()) return false;
  const DWORD attributes = GetFileAttributesW(path.c_str());
  return attributes != INVALID_FILE_ATTRIBUTES &&
         (attributes & FILE_ATTRIBUTE_DIRECTORY) != 0;
}

bool EnsureDir(const std::wstring& path) {
  if (path.empty()) return false;
  if (DirExists(path)) return true;
  const std::wstring parent = DirName(path);
  if (parent.empty() || parent == path) {
    if (CreateDirectoryW(path.c_str(), nullptr)) return true;
    return GetLastError() == ERROR_ALREADY_EXISTS && DirExists(path);
  }
  if (!EnsureDir(parent)) return false;
  if (CreateDirectoryW(path.c_str(), nullptr)) return true;
  return GetLastError() == ERROR_ALREADY_EXISTS && DirExists(path);
}

std::wstring LocalAppDataDir() {
  std::wstring base;
  wchar_t buffer[32768];
  const DWORD length = GetEnvironmentVariableW(
      L"LOCALAPPDATA", buffer,
      static_cast<DWORD>(sizeof(buffer) / sizeof(buffer[0])));
  if (length > 0 && length < sizeof(buffer) / sizeof(buffer[0])) {
    base.assign(buffer, length);
  } else {
    wchar_t folder[MAX_PATH] = {0};
    if (SUCCEEDED(SHGetFolderPathW(nullptr,
                                   CSIDL_LOCAL_APPDATA | CSIDL_FLAG_CREATE,
                                   nullptr, 0, folder))) {
      base = folder;
    }
  }
  if (base.empty()) return L"DigitalCharsheets";
  if (BaseName(base) == L"DigitalCharsheets") return base;
  return JoinPath(base, L"DigitalCharsheets");
}

std::wstring& TrayLogOverride() {
  static std::wstring path;
  return path;
}

std::wstring TrayLogPath() {
  if (!TrayLogOverride().empty()) return TrayLogOverride();
  return JoinPath(LocalAppDataDir(), L"tray.log");
}

void SetTrayLogPath(const std::wstring& path) { TrayLogOverride() = path; }

std::wstring AgentLogPath() {
  return JoinPath(LocalAppDataDir(), L"desktop-agent.log");
}

void LogTray(const std::wstring& message) {
  const std::wstring path = TrayLogPath();
  // Каталог берём от фактического пути журнала: при --tray-log из
  // изолированного окружения не создаём реальный
  // %LOCALAPPDATA%\DigitalCharsheets.
  if (!EnsureDir(DirName(path))) return;
  RotateIfLarge(path, 1024ull * 1024ull);
  const std::string line =
      "[" + Narrow(TimestampNow()) + "] " + Narrow(message) + "\r\n";
  AppendUtf8Line(path, line);
}

std::wstring WinErrorText(DWORD code) {
  wchar_t* buffer = nullptr;
  const DWORD length = FormatMessageW(
      FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM |
          FORMAT_MESSAGE_IGNORE_INSERTS,
      nullptr, code, MAKELANGID(LANG_NEUTRAL, SUBLANG_DEFAULT),
      reinterpret_cast<wchar_t*>(&buffer), 0, nullptr);
  std::wstring text;
  if (length > 0 && buffer != nullptr) {
    text.assign(buffer, length);
    LocalFree(buffer);
  }
  while (!text.empty() && (text.back() == L'\r' || text.back() == L'\n' ||
                           text.back() == L' ' || text.back() == L'.')) {
    text.pop_back();
  }
  if (text.empty()) {
    text = L"Windows error " + std::to_wstring(code);
  }
  return text;
}

std::wstring HResultText(HRESULT hr) {
  const std::wstring text = WinErrorText(static_cast<DWORD>(hr));
  if (text.rfind(L"Windows error ", 0) != 0) return text;
  wchar_t hex[24] = {0};
  _snwprintf(hex, 23, L"0x%08lX", static_cast<unsigned long>(hr));
  return std::wstring(L"HRESULT ") + hex;
}

std::wstring TimestampNow() {
  SYSTEMTIME now{};
  GetLocalTime(&now);
  return std::to_wstring(now.wYear) + L"-" + Pad2(now.wMonth) + L"-" +
         Pad2(now.wDay) + L" " + Pad2(now.wHour) + L":" + Pad2(now.wMinute) +
         L":" + Pad2(now.wSecond);
}

std::wstring TrimText(const std::wstring& text, size_t maxUnits) {
  if (text.size() <= maxUnits) return text;
  if (maxUnits == 0) return std::wstring();
  if (maxUnits == 1) return L"…";
  return text.substr(0, maxUnits - 1) + L"…";
}

bool PathStartsWithDir(const std::wstring& path, const std::wstring& dir) {
  if (path.empty() || dir.empty()) return false;
  std::wstring normalizedDir = dir;
  StripTrailingSeparators(normalizedDir);
  std::wstring normalizedPath = path;
  StripTrailingSeparators(normalizedPath);
  if (normalizedPath.size() < normalizedDir.size()) return false;
  const int compare = CompareStringOrdinal(
      normalizedPath.c_str(), static_cast<int>(normalizedDir.size()),
      normalizedDir.c_str(), static_cast<int>(normalizedDir.size()), TRUE);
  if (compare != CSTR_EQUAL) return false;
  if (normalizedPath.size() == normalizedDir.size()) return true;
  if (IsSeparator(normalizedDir.back())) return true;  // корень диска/шары
  return IsSeparator(normalizedPath[normalizedDir.size()]);
}

std::wstring QuoteArg(const std::wstring& arg) {
  if (arg.empty()) return L"\"\"";
  if (arg.find_first_of(L" \t\n\v\"") == std::wstring::npos) return arg;
  std::wstring result = L"\"";
  size_t backslashes = 0;
  for (const wchar_t c : arg) {
    if (c == L'\\') {
      ++backslashes;
    } else if (c == L'"') {
      result.append(backslashes * 2 + 1, L'\\');
      result.push_back(L'"');
      backslashes = 0;
    } else {
      result.append(backslashes, L'\\');
      result.push_back(c);
      backslashes = 0;
    }
  }
  result.append(backslashes * 2, L'\\');
  result.push_back(L'"');
  return result;
}

bool IsProcessElevated() {
  HANDLE token = nullptr;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return false;
  TOKEN_ELEVATION elevation{};
  DWORD size = sizeof(elevation);
  const BOOL ok = GetTokenInformation(token, TokenElevation, &elevation,
                                      sizeof(elevation), &size);
  CloseHandle(token);
  return ok != FALSE && elevation.TokenIsElevated != 0;
}

std::vector<std::wstring> FindAppDirProcesses(const std::wstring& appDir) {
  std::vector<std::wstring> found;
  if (appDir.empty()) return found;
  const DWORD selfPid = GetCurrentProcessId();
  HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snapshot == INVALID_HANDLE_VALUE) return found;

  struct ProcessEntry {
    DWORD pid = 0;
    DWORD parentPid = 0;
    std::wstring name;
  };
  std::vector<ProcessEntry> processes;
  PROCESSENTRY32W entry{};
  entry.dwSize = sizeof(entry);
  if (Process32FirstW(snapshot, &entry)) {
    do {
      if (entry.th32ProcessID == 0) continue;
      ProcessEntry item;
      item.pid = entry.th32ProcessID;
      item.parentPid = entry.th32ParentProcessID;
      item.name = entry.szExeFile;
      processes.push_back(std::move(item));
    } while (Process32NextW(snapshot, &entry));
  }
  CloseHandle(snapshot);

  // Цепочка предков helper'а: CI/Windows-smoke запускают `dcs-tray.exe
  // --shutdown` из `runtime\node.exe`, лежащего в appDir, и ждут его выхода.
  // Такой предок — не старая консольная версия, а родитель helper'а; иначе
  // штатная остановка ложно возвращала бы 2. Исключаем только предков (и сам
  // процесс); отдельные/чужие runtime\node.exe из appDir остаются в отчёте.
  std::vector<DWORD> ancestorPids;
  DWORD current = selfPid;
  for (int depth = 0; depth < 128; ++depth) {
    DWORD parent = 0;
    bool known = false;
    for (const ProcessEntry& item : processes) {
      if (item.pid == current) {
        parent = item.parentPid;
        known = true;
        break;
      }
    }
    if (!known || parent == 0 || parent == current) break;
    bool already = false;
    for (DWORD pid : ancestorPids) {
      if (pid == parent) {
        already = true;
        break;
      }
    }
    if (already) break;
    ancestorPids.push_back(parent);
    current = parent;
  }

  for (const ProcessEntry& proc : processes) {
    if (proc.pid == selfPid) continue;
    bool isAncestor = false;
    for (DWORD pid : ancestorPids) {
      if (pid == proc.pid) {
        isAncestor = true;
        break;
      }
    }
    if (isAncestor) continue;
    const std::wstring& name = proc.name;
    std::wstring lower = name;
    std::transform(lower.begin(), lower.end(), lower.begin(), [](wchar_t c) {
      return static_cast<wchar_t>(std::towlower(c));
    });
    // Сам трей и установщик/деинсталлятор законно живут в appDir; их
    // наличие не означает старую консольную версию.
    if (lower == L"dcs-tray.exe" || lower == L"setup.exe" ||
        lower == L"uninstall.exe") {
      continue;
    }
    HANDLE process =
        OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, proc.pid);
    if (process == nullptr) continue;
    wchar_t image[32768];
    DWORD imageSize = static_cast<DWORD>(sizeof(image) / sizeof(image[0]));
    const BOOL ok = QueryFullProcessImageNameW(process, 0, image, &imageSize);
    CloseHandle(process);
    if (!ok) continue;
    const std::wstring imagePath(image, imageSize);
    if (!PathStartsWithDir(imagePath, appDir)) continue;
    found.push_back(imagePath + L" (PID " + std::to_wstring(proc.pid) + L")");
  }
  return found;
}

bool IsAbsolutePath(const std::wstring& path) {
  if (path.size() >= 3 && std::iswalpha(path[0]) && path[1] == L':' &&
      IsSeparator(path[2])) {
    return true;
  }
  return path.size() >= 2 && path[0] == L'\\' && path[1] == L'\\';
}

}  // namespace dcs
