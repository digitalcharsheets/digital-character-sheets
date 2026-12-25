#include "autostart.h"

#include <objbase.h>
#include <shlobj.h>

#include "win-util.h"

namespace dcs {
namespace {

constexpr wchar_t kShortcutName[] = L"Digital Character Sheets.lnk";

std::wstring AppDataDir() {
  wchar_t buffer[32768];
  const DWORD length = GetEnvironmentVariableW(
      L"APPDATA", buffer,
      static_cast<DWORD>(sizeof(buffer) / sizeof(buffer[0])));
  if (length > 0 && length < sizeof(buffer) / sizeof(buffer[0])) {
    return std::wstring(buffer, length);
  }
  wchar_t folder[MAX_PATH] = {0};
  if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_APPDATA | CSIDL_FLAG_CREATE,
                                 nullptr, 0, folder))) {
    return folder;
  }
  return std::wstring();
}
}  // namespace

std::wstring StartupShortcutPath() {
  const std::wstring appData = AppDataDir();
  if (appData.empty()) return std::wstring();
  const std::wstring startup = JoinPath(
      appData, L"Microsoft\\Windows\\Start Menu\\Programs\\Startup");
  return JoinPath(startup, kShortcutName);
}

bool IsAutostartEnabled() {
  const std::wstring path = StartupShortcutPath();
  return !path.empty() && FileExists(path);
}

bool SetAutostartEnabled(bool enabled, std::wstring* error) {
  if (error != nullptr) error->clear();
  const std::wstring path = StartupShortcutPath();
  if (path.empty()) {
    if (error != nullptr) {
      *error = L"не удалось определить папку автозапуска (%APPDATA%)";
    }
    return false;
  }
  if (!enabled) {
    if (!FileExists(path)) return true;
    if (DeleteFileW(path.c_str())) return true;
    if (error != nullptr) *error = WinErrorText(GetLastError());
    return false;
  }

  const std::wstring exe = ExePath();
  if (exe.empty()) {
    if (error != nullptr) *error = L"не удалось определить путь dcs-tray.exe";
    return false;
  }
  const std::wstring directory = DirName(exe);
  if (!EnsureDir(DirName(path))) {
    if (error != nullptr) *error = WinErrorText(GetLastError());
    return false;
  }

  const HRESULT init = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  const bool uninitialize = (init == S_OK || init == S_FALSE);
  if (FAILED(init) && init != RPC_E_CHANGED_MODE) {
    if (error != nullptr) *error = HResultText(init);
    return false;
  }
  auto finish = [&](bool ok) {
    if (uninitialize) CoUninitialize();
    return ok;
  };

  IShellLinkW* link = nullptr;
  HRESULT hr = CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER,
                                IID_IShellLinkW,
                                reinterpret_cast<void**>(&link));
  if (FAILED(hr) || link == nullptr) {
    if (error != nullptr) *error = HResultText(hr);
    return finish(false);
  }

  link->SetPath(exe.c_str());
  link->SetArguments(L"--background");
  link->SetWorkingDirectory(directory.c_str());
  link->SetDescription(L"Digital Character Sheets");

  IPersistFile* persist = nullptr;
  hr = link->QueryInterface(IID_IPersistFile, reinterpret_cast<void**>(&persist));
  if (SUCCEEDED(hr) && persist != nullptr) {
    hr = persist->Save(path.c_str(), TRUE);
    persist->Release();
  }
  link->Release();
  if (FAILED(hr)) {
    if (error != nullptr) *error = HResultText(hr);
    return finish(false);
  }
  if (!FileExists(path)) {
    if (error != nullptr) *error = L"ярлык не создан";
    return finish(false);
  }
  return finish(true);
}

}  // namespace dcs
