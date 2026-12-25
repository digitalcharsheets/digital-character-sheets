#requires -Version 5.1
<#
.SYNOPSIS
  Windows-smoke первого входа и автозапуска трея (фейковый kit).

.DESCRIPTION
  Проверяет на живой Windows 11:
    * при `hasCredentials && !firstRunSeen` после running трей сам показывает
      диалог «Данные первого входа» (и в `--background`, без авто-открытия
      браузера);
    * логин/пароль приходят командой `credentials`; пароль не попадает в
      tray.log/desktop-agent.log/файлы состояния/командную строку;
    * «Копировать пароль» кладёт пароль в буфер обмена;
    * чекбокс автозапуска создаёт/удаляет Startup-ярлык
      `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\
       Digital Character Sheets.lnk` -> `<appDir>\dcs-tray.exe --background`;
    * «Открыть в браузере» отправляет `open app` (маркер open.log);
    * «Закрыть» ставит `setFirstRunSeen` (идемпотентно), после чего
      firstRunSeen=true;
    * пункт меню «Данные первого входа» (хук 1012) открывает диалог повторно;
    * `--shutdown --report-running` → 4 (трей был запущен и штатно остановлен),
      повторный → 0; процессов из kit нет.

  Изоляция: LOCALAPPDATA, APPDATA и DCS_FAKE_STATE_DIR — в %TEMP%\...
  \wintray-firstrun; реальный профиль/Startup пользователя не трогаются.
  UAC не требуется (firewall не меняется).

  Запуск: проще через `bash scripts/wintray/tests/windows/run-win11-smoke.sh`
  (сам push-ит kit и win11-common.ps1). Вручную через win11-stand:
    win11-stand.sh push scripts/wintray/tests/windows/win11-common.ps1 `
      '%TEMP%\dcs-win11-stand\win11-common.ps1'
    win11-stand.sh exec -t 180 --file scripts/wintray/tests/windows/win11-firstrun.ps1 `
      -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'
#>
param(
    [string]$KitZip = '',
    [string]$KitDir = '',
    [string]$WorkRoot = '',
    [switch]$Keep,
    [string]$Common = ''
)

$ErrorActionPreference = 'Stop'
$script:Passed = 0
$script:Failed = 0
$script:FakePassword = 'fake-password-for-tray-smoke'

# Общие функции — win11-common.ps1 (рядом со скриптом или в
# %TEMP%\dcs-win11-stand; оркестратор push-ит его; -Common — явный путь).
$commonPath = if ($Common) { $Common } else { $c = Join-Path $PSScriptRoot 'win11-common.ps1'; if (Test-Path -LiteralPath $c) { $c } else { Join-Path $env:TEMP 'dcs-win11-stand\win11-common.ps1' } }
if (-not (Test-Path -LiteralPath $commonPath)) { throw 'Нет win11-common.ps1: запустите через run-win11-smoke.sh или push-ните его в %TEMP%\dcs-win11-stand' }
. $commonPath

function Find-Dialog([int]$ProcessId) {
    return [DcsTrayTest]::FindDialogForProcess([uint32]$ProcessId)
}

function Post-DialogCommand([IntPtr]$Dialog, [int]$ControlId) {
    # BM_CLICK (0x00F5) реально нажимает контрол: AUTOCHECKBOX сам меняет
    # состояние и шлёт BN_CLICKED, кнопки — WM_COMMAND. Простой WM_COMMAND
    # диалогу не переключил бы чекбокс.
    $control = [DcsTrayTest]::GetDlgItem($Dialog, $ControlId)
    if ($control -eq [IntPtr]::Zero) { return $false }
    return [DcsTrayTest]::PostMessage($control, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
}

function Get-DialogChecked([IntPtr]$Dialog, [int]$ControlId) {
    $control = [DcsTrayTest]::GetDlgItem($Dialog, $ControlId)
    if ($control -eq [IntPtr]::Zero) { return -1 }
    $result = [DcsTrayTest]::SendMessage($control, 0x00F0, [IntPtr]::Zero, [IntPtr]::Zero)
    return $result.ToInt32()
}

function Test-PasswordLeak {
    $roots = @($script:StateDir, (Join-Path $script:LocalAppData 'DigitalCharsheets'))
    foreach ($root in $roots) {
        if (-not (Test-Path -LiteralPath $root)) { continue }
        foreach ($file in @(Get-ChildItem -LiteralPath $root -Recurse -File -ErrorAction SilentlyContinue)) {
            $text = Read-TextFile $file.FullName
            if ($text -and $text.Contains($script:FakePassword)) { return $file.FullName }
        }
    }
    return ''
}

$script:WindowClass = 'DigitalCharsheets.Tray.Window'
$script:TestMessageName = 'DigitalCharsheets.Tray.TestCommand'
$script:MenuFirstRun = 1012
# ID контролов IDD_FIRST_RUN (resource.h): IDC_FR_COPY/OPEN/AUTOSTART/CLOSE.
$script:IdCopy = 2006
$script:IdOpen = 2007
$script:IdAutostart = 2008
$script:IdClose = 2009

$script:ExitCode = 1
try {
    if ($WorkRoot -eq '') {
        $WorkRoot = Join-Path $env:TEMP 'dcs-win11-stand\wintray-firstrun'
    }
    $WorkRoot = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($WorkRoot))
    $tempRoot = [System.IO.Path]::GetFullPath($env:TEMP)
    if (-not $WorkRoot.StartsWith($tempRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "WorkRoot должен находиться внутри %TEMP%: $WorkRoot"
    }
    $script:WorkRoot = $WorkRoot
    New-Item -ItemType Directory -Force -Path $WorkRoot | Out-Null

    if ($KitDir -eq '') {
        $candidate = Join-Path $WorkRoot 'fake-kit'
        if (-not (Test-Path -LiteralPath (Join-Path $candidate 'dcs-tray.exe'))) {
            if ($KitZip -eq '') {
                $KitZip = Join-Path $env:TEMP 'dcs-win11-stand\fake-kit.zip'
            }
            $KitZip = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($KitZip))
            if (-not (Test-Path -LiteralPath $KitZip)) {
                throw "Нет архива kit: $KitZip"
            }
            if ($KitZip.StartsWith($WorkRoot + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
                throw "KitZip не должен лежать внутри WorkRoot ($WorkRoot)"
            }
            Expand-Archive -LiteralPath $KitZip -DestinationPath $WorkRoot -Force
        }
        $KitDir = $candidate
    }
    $KitDir = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($KitDir))
    $script:KitDir = $KitDir
    foreach ($required in @('dcs-tray.exe', 'launcher.mjs', 'runtime\node.exe', 'package.json')) {
        if (-not (Test-Path -LiteralPath (Join-Path $KitDir $required))) {
            throw "В kit нет $required ($KitDir)"
        }
    }

    $script:LocalAppData = Join-Path $WorkRoot 'localappdata'
    $script:AppData = Join-Path $WorkRoot 'appdata'
    $script:StateDir = Join-Path $WorkRoot 'state'
    $script:StateJson = Join-Path $script:StateDir 'state.json'
    $script:CommandsLog = Join-Path $script:StateDir 'commands.log'
    $script:OpenLog = Join-Path $script:StateDir 'open.log'
    $script:TrayLog = Join-Path $script:LocalAppData 'DigitalCharsheets\tray.log'
    $script:AgentLog = Join-Path $script:LocalAppData 'DigitalCharsheets\desktop-agent.log'
    $script:ShortcutPath = Join-Path $script:AppData 'Microsoft\Windows\Start Menu\Programs\Startup\Digital Character Sheets.lnk'
    New-Item -ItemType Directory -Force -Path $script:StateDir, $script:LocalAppData, $script:AppData | Out-Null

    # Изоляция профиля: логи трея, Startup-ярлык и маркеры агента — в WorkRoot.
    $env:LOCALAPPDATA = $script:LocalAppData
    $env:APPDATA = $script:AppData
    $env:DCS_FAKE_STATE_DIR = $script:StateDir
    $env:DCS_FAKE_PORT = '31102'
    $env:DCS_FAKE_HAS_CREDENTIALS = '1'
    $env:DCS_FAKE_FIRST_RUN_UNSEEN = '1'
    $env:DCS_TRAY_TEST_HOOK = '1'
    Remove-Item Env:\DCS_FAKE_DEGRADE -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_START_ERROR -ErrorAction SilentlyContinue

    Write-Output ('Kit: ' + $KitDir)
    Write-Output ('WorkRoot: ' + $WorkRoot)
    Reset-RunState

    Section 'Первый запуск (--background): диалог первого входа'
    $tray = Start-Exe (Join-Path $KitDir 'dcs-tray.exe') @('--background')
    $trayPid = [int]$tray.Id
    $windowUp = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно трея'
    Check $windowUp 'окно трея создано' ''
    $running = Wait-Until -Condition {
        $s = Read-JsonFile $script:StateJson
        return ($null -ne $s -and $s.state -eq 'running')
    } -TimeoutSec 20 -IntervalMs 200 -What 'running'
    Check $running 'сервер поднят до running' ("state=" + (Read-TextFile $script:StateJson))
    $dialog = [IntPtr]::Zero
    $dialogUp = Wait-Until -Condition {
        $d = Find-Dialog $trayPid
        if ($d -ne [IntPtr]::Zero) { $script:Dialog = $d; return $true }
        return $false
    } -TimeoutSec 25 -IntervalMs 200 -What 'диалог первого входа'
    $dialog = $script:Dialog
    if ($dialog -eq $null) { $dialog = [IntPtr]::Zero }
    Check $dialogUp 'трей сам показал диалог первого входа после running' ''
    if ($dialog -ne [IntPtr]::Zero) {
        $title = [DcsTrayTest]::WindowText($dialog)
        Check ($title -match 'Digital Character Sheets') 'заголовок диалога содержит имя продукта' ("title=" + $title)
        Check (([DcsTrayTest]::GetDlgItem($dialog, $script:IdCopy) -ne [IntPtr]::Zero) -and
               ([DcsTrayTest]::GetDlgItem($dialog, $script:IdOpen) -ne [IntPtr]::Zero) -and
               ([DcsTrayTest]::GetDlgItem($dialog, $script:IdAutostart) -ne [IntPtr]::Zero) -and
               ([DcsTrayTest]::GetDlgItem($dialog, $script:IdClose) -ne [IntPtr]::Zero)) 'в диалоге есть кнопки/чекбокс/закрытие' ''
        Check ((Get-DialogChecked $dialog $script:IdAutostart) -eq 0) 'чекбокс автозапуска изначально выключен (ярлыка нет)' ''
        Check (-not (Test-Path -LiteralPath $script:ShortcutPath)) 'Startup-ярлыка до выбора нет' ''
    }
    Start-Sleep -Milliseconds 700
    $openBefore = @(Read-JsonLines $script:OpenLog).Count
    Check ($openBefore -eq 0) 'в --background браузер автоматически не открывался' ("open.log=" + (Read-TextFile $script:OpenLog))
    Check ((Test-PasswordLeak) -eq '') 'пароль не попал в файлы состояния/логи до копирования' ''

    if ($dialog -ne [IntPtr]::Zero) {
        Section 'Копирование пароля и отсутствие утечек'
        $null = Set-ClipboardText 'dcs-before-copy'
        $clickedCopy = Post-DialogCommand $dialog $script:IdCopy
        Check $clickedCopy 'команда «Копировать пароль» отправлена' ''
        $copied = Wait-Until -Condition { (Get-ClipboardText) -eq $script:FakePassword } -TimeoutSec 8 -IntervalMs 150 -What 'пароль в буфере'
        $clip = Get-ClipboardText
        Check $copied '«Копировать пароль» положил пароль в буфер обмена' ("clipboard=" + $clip)
        Check ((Test-PasswordLeak) -eq '') 'пароль не попал в tray.log/desktop-agent.log/маркеры' ((Test-PasswordLeak))

        Section 'Чекбокс автозапуска → Startup-ярлык'
        $clickedAuto = Post-DialogCommand $dialog $script:IdAutostart
        Check $clickedAuto 'команда чекбокса автозапуска отправлена' ''
        $shortcutOn = Wait-Until -Condition { Test-Path -LiteralPath $script:ShortcutPath } -TimeoutSec 8 -IntervalMs 150 -What 'Startup-ярлык'
        Check $shortcutOn 'чекбокс создал Startup-ярлык' ("path=" + $script:ShortcutPath)
        $info = Get-ShortcutInfo $script:ShortcutPath
        Check ($null -ne $info) 'Startup-ярлык читается (WScript.Shell)' ''
        if ($null -ne $info) {
            Check ($info.TargetPath -ieq (Join-Path $KitDir 'dcs-tray.exe')) 'ярлык указывает на dcs-tray.exe' ("target=" + $info.TargetPath)
            Check ($info.Arguments -match '--background') 'ярлык запускает трей с --background' ("args=" + $info.Arguments)
        }
        Check ((Get-DialogChecked $dialog $script:IdAutostart) -eq 1) 'чекбокс отражает включённый автозапуск' ''
        $null = Post-DialogCommand $dialog $script:IdAutostart
        $shortcutOff = Wait-Until -Condition { -not (Test-Path -LiteralPath $script:ShortcutPath) } -TimeoutSec 8 -IntervalMs 150 -What 'ярлык удалён'
        Check $shortcutOff 'повторный клик удалил Startup-ярлык' ''
        Check ((Get-DialogChecked $dialog $script:IdAutostart) -eq 0) 'чекбокс снова выключен' ''
        $null = Post-DialogCommand $dialog $script:IdAutostart
        $shortcutOn2 = Wait-Until -Condition { Test-Path -LiteralPath $script:ShortcutPath } -TimeoutSec 8 -IntervalMs 150 -What 'ярлык создан снова'
        Check $shortcutOn2 'автозапуск включён перед закрытием диалога' ''

        Section '«Открыть в браузере» и закрытие → setFirstRunSeen'
        $openBefore = @(Read-JsonLines $script:OpenLog).Count
        $clickedOpen = Post-DialogCommand $dialog $script:IdOpen
        Check $clickedOpen 'команда «Открыть в браузере» отправлена' ''
        $opened = Wait-Until -Condition { @(Read-JsonLines $script:OpenLog).Count -gt $openBefore } -TimeoutSec 8 -IntervalMs 150 -What 'open app'
        Check $opened '«Открыть в браузере» отправил агенту open app' ("open.log=" + (Read-TextFile $script:OpenLog))
        $targets = @(Read-JsonLines $script:OpenLog | ForEach-Object { $_.target })
        Check ($targets.Count -gt 0 -and $targets[$targets.Count - 1] -eq 'app') 'open: target=app' ("targets=" + ($targets -join ','))

        $closed = Post-DialogCommand $dialog $script:IdClose
        Check $closed 'команда «Закрыть» отправлена' ''
        $dialogGone = Wait-Until -Condition { (Find-Dialog $trayPid) -eq [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'диалог закрыт'
        Check $dialogGone 'диалог закрылся' ''
        $seen = Wait-Until -Condition {
            $s = Read-JsonFile $script:StateJson
            $cmds = @(Read-JsonLines $script:CommandsLog | ForEach-Object { $_.cmd })
            return ($null -ne $s -and $s.firstRunSeen -eq $true -and ($cmds -contains 'setFirstRunSeen'))
        } -TimeoutSec 12 -IntervalMs 200 -What 'setFirstRunSeen'
        Check $seen 'после закрытия отправлен setFirstRunSeen и firstRunSeen=true' ("state=" + (Read-TextFile $script:StateJson))
        Check ((Read-TextFile $script:TrayLog) -match 'setFirstRunSeen|первого входа|first-run') 'tray.log: отметка первого входа/диалог' ''
        Check ((Test-PasswordLeak) -eq '') 'пароль не попал в файлы после закрытия' ((Test-PasswordLeak))
        Check ((Read-TextFile $script:TrayLog) -notmatch [regex]::Escape($script:FakePassword)) 'tray.log не содержит пароль' ''
        Check ((Read-TextFile $script:AgentLog) -notmatch [regex]::Escape($script:FakePassword)) 'desktop-agent.log не содержит пароль' ''

        Section 'Пункт меню «Данные первого входа» открывает диалог повторно'
        # Даём трею обработать ответ setFirstRunSeen (снять pending), иначе
        # RequestCredentials из меню может быть проигнорирован.
        Start-Sleep -Milliseconds 1000
        $hook = Post-TrayMenu $script:MenuFirstRun
        Check $hook 'хук меню First-run (1012) доставлен' ''
        $dialog2 = [IntPtr]::Zero
        $dialogUp2 = Wait-Until -Condition {
            $d = Find-Dialog $trayPid
            if ($d -ne [IntPtr]::Zero) { $script:Dialog2 = $d; return $true }
            return $false
        } -TimeoutSec 20 -IntervalMs 200 -What 'повторный диалог'
        $dialog2 = $script:Dialog2
        if ($null -eq $dialog2) { $dialog2 = [IntPtr]::Zero }
        Check $dialogUp2 'меню «Данные первого входа» снова показало диалог' ''
        if ($dialog2 -ne [IntPtr]::Zero) {
            $null = Post-DialogCommand $dialog2 $script:IdClose
            $gone2 = Wait-Until -Condition { (Find-Dialog $trayPid) -eq [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'повторный диалог закрыт'
            Check $gone2 'повторный диалог закрыт' ''
        }
        Start-Sleep -Milliseconds 500
    }

    Section 'Выход: --shutdown --report-running → 4'
    $r = Invoke-Exe (Join-Path $KitDir 'dcs-tray.exe') @('--shutdown', '--report-running', '--app-dir', $KitDir) 60
    Check ($r.ExitCode -eq 4) '--shutdown --report-running: код 4 (трей был запущен)' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
    $exited = Wait-ProcessExit $tray 25
    Check $exited 'трей завершился после --shutdown' ''
    $trayExit = Get-ProcExitCode $tray
    Check ($trayExit -eq 0) 'код выхода трея 0' ("код " + $trayExit)
    $clean = Wait-NoKitProcesses 8
    Check $clean 'после выхода нет процессов из kit' ''
    Check (Test-Path -LiteralPath $script:ShortcutPath) 'Startup-ярлык остаётся после выхода (до удаления пользователем)' ''
    $r = Invoke-Exe (Join-Path $KitDir 'dcs-tray.exe') @('--shutdown', '--report-running', '--app-dir', $KitDir) 20
    Check ($r.ExitCode -eq 0) 'повторный --shutdown --report-running: код 0 (не запущено)' ("код " + $r.ExitCode)
} catch {
    Fail ('исключение сценария: ' + $_.Exception.Message)
    Write-Output $_.ScriptStackTrace
} finally {
    Stop-KitProcesses
    Start-Sleep -Milliseconds 300
    if ($script:Failed -gt 0) { Show-Diagnostics }
    if (-not $Keep) {
        try {
            if ($script:WorkRoot -and (Test-Path -LiteralPath $script:WorkRoot)) {
                Remove-Item -LiteralPath $script:WorkRoot -Recurse -Force -ErrorAction SilentlyContinue
            }
        } catch { }
    } else {
        Write-Output ('WorkRoot сохранён: ' + $script:WorkRoot)
    }
    Write-Output ''
    if ($script:Failed -eq 0) {
        Write-Output ('FIRST-RUN RESULT: PASSED (' + $script:Passed + ' checks)')
        $script:ExitCode = 0
    } else {
        Write-Output ('FIRST-RUN RESULT: FAILED (' + $script:Failed + ' failed, ' + $script:Passed + ' passed)')
        $script:ExitCode = 1
    }
}

exit $script:ExitCode
