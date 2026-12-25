#include "picker.h"

#include <objbase.h>
#include <shlobj.h>
#include <shobjidl.h>

#include <string>

#include "win-util.h"

namespace dcs {
namespace {

class ComScope {
 public:
  ComScope() {
    const HRESULT hr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    initialized_ = (hr == S_OK || hr == S_FALSE);
    ok_ = initialized_ || hr == RPC_E_CHANGED_MODE;
  }
  ~ComScope() {
    if (initialized_) CoUninitialize();
  }
  bool ok() const { return ok_; }
  HRESULT last() const { return last_; }

 private:
  bool initialized_ = false;
  bool ok_ = false;
  HRESULT last_ = S_OK;
};

bool ShowPicker(HWND owner, const std::wstring& initialDir,
                const std::wstring& title, bool folder,
                const std::wstring& filterLabel, std::wstring* outPath,
                std::wstring* error) {
  if (outPath != nullptr) outPath->clear();
  if (error != nullptr) error->clear();
  ComScope com;
  if (!com.ok()) {
    if (error != nullptr) *error = HResultText(E_FAIL);
    return false;
  }
  IFileOpenDialog* dialog = nullptr;
  HRESULT hr = CoCreateInstance(CLSID_FileOpenDialog, nullptr,
                                CLSCTX_INPROC_SERVER, IID_IFileOpenDialog,
                                reinterpret_cast<void**>(&dialog));
  if (FAILED(hr) || dialog == nullptr) {
    if (error != nullptr) *error = HResultText(hr);
    return false;
  }
  DWORD options = 0;
  if (SUCCEEDED(dialog->GetOptions(&options))) {
    DWORD next = options | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST;
    next |= folder ? FOS_PICKFOLDERS : FOS_FILEMUSTEXIST;
    dialog->SetOptions(next);
  }
  if (!title.empty()) dialog->SetTitle(title.c_str());
  if (!initialDir.empty() && DirExists(initialDir)) {
    IShellItem* folderItem = nullptr;
    if (SUCCEEDED(SHCreateItemFromParsingName(initialDir.c_str(), nullptr,
                                              IID_IShellItem,
                                              reinterpret_cast<void**>(
                                                  &folderItem))) &&
        folderItem != nullptr) {
      dialog->SetFolder(folderItem);
      folderItem->Release();
    }
  }
  if (!folder) {
    COMDLG_FILTERSPEC specs[2] = {
        {filterLabel.c_str(), L"*.tar.gz"},
        {L"All files (*.*)", L"*.*"},
    };
    dialog->SetFileTypes(2, specs);
    dialog->SetFileTypeIndex(1);
    dialog->SetDefaultExtension(L"tar.gz");
  }
  hr = dialog->Show(owner);
  if (hr == HRESULT_FROM_WIN32(ERROR_CANCELLED)) {
    dialog->Release();
    return false;
  }
  if (FAILED(hr)) {
    if (error != nullptr) *error = HResultText(hr);
    dialog->Release();
    return false;
  }
  IShellItem* result = nullptr;
  hr = dialog->GetResult(&result);
  dialog->Release();
  if (FAILED(hr) || result == nullptr) {
    if (error != nullptr) *error = HResultText(hr);
    return false;
  }
  PWSTR raw = nullptr;
  hr = result->GetDisplayName(SIGDN_FILESYSPATH, &raw);
  result->Release();
  if (FAILED(hr) || raw == nullptr) {
    if (error != nullptr) *error = HResultText(hr);
    return false;
  }
  if (outPath != nullptr) *outPath = raw;
  CoTaskMemFree(raw);
  return outPath != nullptr && !outPath->empty();
}

bool IsUnderDir(const std::wstring& path, const std::wstring& dir) {
  if (dir.empty()) return false;
  return PathStartsWithDir(path, dir);
}

}  // namespace

bool PickFolder(HWND owner, const std::wstring& initialDir,
                const std::wstring& title, std::wstring* outPath,
                std::wstring* error) {
  return ShowPicker(owner, initialDir, title, true, L"", outPath, error);
}

bool PickBackupFile(HWND owner, const std::wstring& initialDir,
                    const std::wstring& title, const std::wstring& filterLabel,
                    std::wstring* outPath, std::wstring* error) {
  return ShowPicker(owner, initialDir, title, false, filterLabel, outPath,
                    error);
}

bool IsLocalFixedFolder(const std::wstring& path) {
  if (path.empty() || !IsAbsolutePath(path)) return false;
  // UNC (\\server\share) и корневые пути без буквы диска не подходят.
  if (path.size() >= 2 && path[0] == L'\\' && path[1] == L'\\') return false;
  if (path[0] == L'\\' || path[0] == L'/') return false;
  if (path.size() < 2 || path[1] != L':') return false;
  wchar_t root[4] = {path[0], L':', L'\\', 0};
  if (GetDriveTypeW(root) != DRIVE_FIXED) return false;
  // Корень диска (C:\) — не папка данных: агенту нужен каталог.
  if (path.size() <= 3) return false;

  wchar_t desktop[MAX_PATH] = {0};
  if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_DESKTOPDIRECTORY, nullptr, 0,
                                 desktop)) &&
      desktop[0] != 0) {
    if (IsUnderDir(path, desktop)) return false;
  }
  for (const wchar_t* name :
       {L"OneDrive", L"OneDriveConsumer", L"OneDriveCommercial"}) {
    wchar_t buffer[32768];
    const DWORD length = GetEnvironmentVariableW(
        name, buffer,
        static_cast<DWORD>(sizeof(buffer) / sizeof(buffer[0])));
    if (length > 0 && length < sizeof(buffer) / sizeof(buffer[0])) {
      if (IsUnderDir(path, std::wstring(buffer, length))) return false;
    }
  }
  return true;
}

}  // namespace dcs
