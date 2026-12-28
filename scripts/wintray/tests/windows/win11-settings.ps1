#requires -Version 5.1
<#
.SYNOPSIS
  Windows-smoke этапов 7–9: окно параметров, порт, автозапуск, backup, restore,
  moveData и recovery-уведомление (фейковый kit).

.DESCRIPTION
  Проверяет на живой Windows 11:
    * меню «Параметры…» (хук 1009) → getSettings → окно параметров:
      автозапуск (Startup-ярлык), эффективные папки, текущий порт;
    * смена порта: фиксированный 31111 → setPort → сервер перезапущен на 31111;
    * занятый порт 31113 (DCS_FAKE_BUSY_PORT) → port_busy: ошибка показана,
      старый порт 31111 продолжает работать;
    * «Изменить папку данных…» (с test-hook DCS_TRAY_TEST_MOVE_TARGET вместо
      нативного folder picker) → подтверждение → moveData (backing_up/copying/
      verifying/switching/starting/health/deleting/done) → новый путь в окне и
      состоянии; cleanupPending показывает остатки старых каталогов;
    * «Создать резервную копию» (хук 1006) → подтверждение → progress-диалог →
      путь архива; файл существует;
    * «Восстановить из копии…» (хук 1007; DCS_TRAY_TEST_RESTORE_PATH вместо
      file picker) → предупреждение → progress → path/beforeRestore;
    * recovery-событие moveData (DCS_FAKE_RECOVERY=cleanup) на старте:
      уведомление в tray.log/balloon, сервер стартует;
    * выход: --shutdown --report-running → 4, процессов kit нет.

  Нативные IFileOpenDialog (выбор папки/архива) в этом сценарии обходятся
  test-only env-переменными (DCS_TRAY_TRAY_TEST_HOOK=1 + DCS_TRAY_TEST_MOVE_TARGET /
  DCS_TRAY_TEST_RESTORE_PATH); сами диалоги — стандартные ОС и проверяются
  вручную. Остальная логика (подтверждения, прогресс, ответы, ошибки) — реальная.

  Изоляция: LOCALAPPDATA/APPDATA/DCS_FAKE_STATE_DIR — в WorkRoot; реальный
  профиль и Startup не трогаются.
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

$commonPath = if ($Common) { $Common } else { $c = Join-Path $PSScriptRoot 'win11-common.ps1'; if (Test-Path -LiteralPath $c) { $c } else { Join-Path $env:TEMP 'dcs-win11-stand\win11-common.ps1' } }
if (-not (Test-Path -LiteralPath $commonPath)) { throw 'Нет win11-common.ps1: запустите через run-win11-smoke.sh или push-ните его в %TEMP%\dcs-win11-stand' }
. $commonPath

$script:WindowClass = 'DigitalCharsheets.Tray.Window'
$script:TestMessageName = 'DigitalCharsheets.Tray.TestCommand'
$script:MenuBackup = 1006
$script:MenuRestore = 1007
$script:MenuSettings = 1009
$script:IdSetAutostart = 3001
$script:IdSetAuto = 3003
$script:IdSetFixed = 3004
$script:IdSetPortEdit = 3005
$script:IdSetCurrent = 3006
$script:IdSetDataDir = 3008
$script:IdSetBackupDir = 3010
$script:IdSetMove = 3011
$script:IdSetClose = 3017
$script:IdSetApply = 3016
$script:IdSetStatus = 3015
$script:IdSetLanguage = 3019
$script:IdSetLanguageLabel = 3018
$script:IdProgressText = 3101
$script:IdProgressClose = 3102
$script:IdYes = 6
$script:IdOk = 2  # MessageBox MB_OK: control id кнопки «ОК» = 2 (не IDOK=1), проверено на Win11

function Get-DialogText([IntPtr]$Dialog, [int]$ControlId) {
    $control = [DcsTrayTest]::GetDlgItem($Dialog, $ControlId)
    if ($control -eq [IntPtr]::Zero) { return '' }
    $buffer = New-Object System.Text.StringBuilder 2048
    $null = [DcsTrayTest]::SendMessage($control, 0x000D, [IntPtr]2048, $buffer)
    if ($buffer.Length -gt 0) { return $buffer.ToString() }
    $text = New-Object System.Text.StringBuilder 2048
    $null = [DcsTrayTest]::GetWindowText($control, $text, 2048)
    return $text.ToString()
}

function Set-DialogText([IntPtr]$Dialog, [int]$ControlId, [string]$Text) {
    $control = [DcsTrayTest]::GetDlgItem($Dialog, $ControlId)
    if ($control -eq [IntPtr]::Zero) { return $false }
    $null = [DcsTrayTest]::SendMessage($control, 0x000C, [IntPtr]::Zero, $Text)
    return $true
}

function Click-DialogControl([IntPtr]$Dialog, [int]$ControlId) {
    $control = [DcsTrayTest]::GetDlgItem($Dialog, $ControlId)
    if ($control -eq [IntPtr]::Zero) { return $false }
    return [DcsTrayTest]::PostMessage($control, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
}

function Get-DialogValue([IntPtr]$Dialog, [int]$ControlId) {
    $control = [DcsTrayTest]::GetDlgItem($Dialog, $ControlId)
    if ($control -eq [IntPtr]::Zero) { return -1 }
    $result = [DcsTrayTest]::SendMessage($control, 0x00F0, [IntPtr]::Zero, [IntPtr]::Zero)
    return $result.ToInt32()
}

function Find-TopDialog([int]$ProcessId, [int]$MustHaveControl = 0, [int]$ButtonId = 0, [int]$ExcludeControl = 0, [string]$TitleContains = '') {
    return [DcsTrayTest]::FindTopDialog([uint32]$ProcessId, $MustHaveControl, $ButtonId, $ExcludeControl, $TitleContains)
}

function Wait-TopDialog([int]$ProcessId, [int]$MustHaveControl = 0, [int]$ButtonId = 0, [int]$ExcludeControl = 0, [string]$TitleContains = '', [int]$TimeoutSec = 20, [string]$What = 'диалог') {
    Write-Verbose "Wait-TopDialog: $What"
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        $dialog = Find-TopDialog -ProcessId $ProcessId -MustHaveControl $MustHaveControl -ButtonId $ButtonId -ExcludeControl $ExcludeControl -TitleContains $TitleContains
        if ($dialog -ne [IntPtr]::Zero) { return $dialog }
        Start-Sleep -Milliseconds 150
    }
    return [IntPtr]::Zero
}

function Wait-NoTopDialog([int]$ProcessId, [int]$MustHaveControl = 0, [int]$ButtonId = 0, [int]$ExcludeControl = 0, [string]$TitleContains = '', [int]$TimeoutSec = 15) {
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        $dialog = Find-TopDialog -ProcessId $ProcessId -MustHaveControl $MustHaveControl -ButtonId $ButtonId -ExcludeControl $ExcludeControl -TitleContains $TitleContains
        if ($dialog -eq [IntPtr]::Zero) { return $true }
        Start-Sleep -Milliseconds 150
    }
    return $false
}

function Click-MessageBox([IntPtr]$Dialog, [int]$ButtonId) {
    $button = [DcsTrayTest]::GetDlgItem($Dialog, $ButtonId)
    if ($button -eq [IntPtr]::Zero) { return $false }
    return [DcsTrayTest]::PostMessage($button, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
}

function Confirm-MessageBox([int]$ProcessId, [int]$ButtonId, [string]$TitleContains, [string]$What) {
    $box = Wait-TopDialog -ProcessId $ProcessId -ButtonId $ButtonId -TitleContains $TitleContains -TimeoutSec 15 -What $What
    if ($box -eq [IntPtr]::Zero) { return $false }
    $null = Click-MessageBox $box $ButtonId
    $null = Wait-NoTopDialog -ProcessId $ProcessId -ButtonId $ButtonId -TitleContains $TitleContains -TimeoutSec 10
    return $true
}

function Read-DesktopState {
    return (Read-JsonFile $script:StateJson)
}

function Test-StateField([string]$Field, $Expected) {
    $state = Read-DesktopState
    if ($null -eq $state) { return $false }
    $actual = $state.$Field
    if ($null -eq $actual) { return $false }
    return ([string]$actual -eq [string]$Expected)
}

function Show-SettingsDiagnostics {
    Write-Output ''
    Write-Output '--- diagnostics (settings/backup/moveData) ---'
    foreach ($file in @($script:StateJson, $script:TrayLog, $script:AgentLog, $script:CommandsLog)) {
        if ([string]::IsNullOrWhiteSpace($file)) { continue }
        Write-Output ('### ' + $file)
        if (Test-Path -LiteralPath $file) {
            Get-Content -Encoding UTF8 -LiteralPath $file -Tail 40 -ErrorAction SilentlyContinue |
                ForEach-Object { Write-Output $_ }
        } else {
            Write-Output '(нет файла)'
        }
    }
    Write-Output '### процессы из kit'
    if (-not [string]::IsNullOrWhiteSpace($script:KitDir)) {
        foreach ($p in @(Get-KitProcesses)) {
            Write-Output ('  ' + $p.Name + ' pid=' + $p.ProcessId + ' ' + $p.ExecutablePath)
        }
    }
}

$script:ExitCode = 1
try {
    if ($WorkRoot -eq '') {
        $WorkRoot = Join-Path $env:TEMP 'dcs-win11-stand\wintray-settings'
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
            if (-not (Test-Path -LiteralPath $KitZip)) { throw "Нет архива kit: $KitZip" }
            Expand-Archive -LiteralPath $KitZip -DestinationPath $WorkRoot -Force
        }
        $KitDir = $candidate
    }
    $KitDir = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($KitDir))
    $script:KitDir = $KitDir
    foreach ($required in @('dcs-tray.exe', 'launcher.mjs', 'runtime\node.exe', 'package.json')) {
        if (-not (Test-Path -LiteralPath (Join-Path $KitDir $required))) { throw "В kit нет $required ($KitDir)" }
    }

    $script:LocalAppData = Join-Path $WorkRoot 'localappdata'
    $script:AppData = Join-Path $WorkRoot 'appdata'
    $script:StateDir = Join-Path $WorkRoot 'state'
    $script:StateJson = Join-Path $script:StateDir 'state.json'
    $script:CommandsLog = Join-Path $script:StateDir 'commands.log'
    $script:OpenLog = Join-Path $script:StateDir 'open.log'
    $script:TrayLog = Join-Path $script:LocalAppData 'DigitalCharsheets\tray.log'
    $script:AgentLog = Join-Path $script:LocalAppData 'DigitalCharsheets\desktop-agent.log'
    $script:MoveTarget = Join-Path $WorkRoot 'moved-data'
    $script:RestoreSource = Join-Path $WorkRoot 'restore-src.tar.gz'
    New-Item -ItemType Directory -Force -Path $script:StateDir, $script:LocalAppData, $script:AppData | Out-Null
    Set-Content -LiteralPath $script:RestoreSource -Value 'fake restore archive source' -Encoding ASCII
    Write-Output ('Kit: ' + $KitDir)
    Write-Output ('WorkRoot: ' + $WorkRoot)
    Reset-RunState

    $env:LOCALAPPDATA = $script:LocalAppData
    $env:APPDATA = $script:AppData
    $env:DCS_FAKE_STATE_DIR = $script:StateDir
    $env:DCS_FAKE_PORT = '31103'
    $env:DCS_FAKE_BUSY_PORT = '31113'
    $env:DCS_FAKE_HAS_CREDENTIALS = '1'
    $env:DCS_TRAY_TEST_HOOK = '1'
    $env:DCS_TRAY_TEST_MOVE_TARGET = $script:MoveTarget
    $env:DCS_TRAY_TEST_RESTORE_PATH = $script:RestoreSource
    $env:DCS_FAKE_CLEANUP_PENDING = '1'
    Remove-Item Env:\DCS_FAKE_FIRST_RUN_UNSEEN -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_DEGRADE -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_START_ERROR -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_BACKUP_ERROR -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_RESTORE_ERROR -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_MOVE_ERROR -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_RECOVERY -ErrorAction SilentlyContinue

    Section 'Запуск --background и окно параметров'
    $tray = Start-Exe (Join-Path $KitDir 'dcs-tray.exe') @('--background')
    $trayPid = [int]$tray.Id
    $windowUp = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно трея'
    Check $windowUp 'окно трея создано' ''
    $running = Wait-Until -Condition { Test-StateField 'state' 'running' } -TimeoutSec 20 -IntervalMs 200 -What 'running'
    Check $running 'сервер поднят до running' ("state=" + (Read-TextFile $script:StateJson))
    $hook = Post-TrayMenu $script:MenuSettings
    Check $hook 'хук меню Settings (1009) доставлен' ''
    $settings = Wait-TopDialog -ProcessId $trayPid -MustHaveControl $script:IdSetAutostart -TimeoutSec 15 -What 'окно параметров'
    Check ($settings -ne [IntPtr]::Zero) 'окно параметров открылось после getSettings' ''
    if ($settings -ne [IntPtr]::Zero) {
        $title = [DcsTrayTest]::WindowText($settings)
        Check ($title -match 'Digital Character Sheets') 'заголовок окна параметров содержит имя продукта' ("title=" + $title)
        Check (([DcsTrayTest]::GetDlgItem($settings, $script:IdSetAuto) -ne [IntPtr]::Zero) -and
            ([DcsTrayTest]::GetDlgItem($settings, $script:IdSetFixed) -ne [IntPtr]::Zero) -and
            ([DcsTrayTest]::GetDlgItem($settings, $script:IdSetPortEdit) -ne [IntPtr]::Zero) -and
            ([DcsTrayTest]::GetDlgItem($settings, $script:IdSetApply) -ne [IntPtr]::Zero) -and
            ([DcsTrayTest]::GetDlgItem($settings, $script:IdSetMove) -ne [IntPtr]::Zero)) 'в окне есть порт/применить/перенос' ''
        Check (([DcsTrayTest]::GetDlgItem($settings, $script:IdSetLanguage) -ne [IntPtr]::Zero) -and
            ([DcsTrayTest]::GetDlgItem($settings, $script:IdSetLanguageLabel) -ne [IntPtr]::Zero)) 'в окне есть селектор языка (rc.2)' ''
        $currentText = Get-DialogText $settings $script:IdSetCurrent
        Check ($currentText -match '31103') 'текущий порт 31103 показан в окне' ("current=" + $currentText)
        $dataText = Get-DialogText $settings $script:IdSetDataDir
        Check ($dataText.Length -gt 0 -and $dataText.Contains('state')) 'эффективная папка данных показана' ("data=" + $dataText)
        $backupText = Get-DialogText $settings $script:IdSetBackupDir
        Check ($backupText.Length -gt 0 -and $backupText.Contains('backups')) 'эффективная папка бэкапов показана' ("backup=" + $backupText)
        Check ((Get-DialogValue $settings $script:IdSetAutostart) -eq 0) 'чекбокс автозапуска выключен (ярлыка нет)' ''
        $null = Click-DialogControl $settings $script:IdSetAutostart
        $shortcutOn = Wait-Until -Condition { Test-Path -LiteralPath (Get-ShortcutPath) } -TimeoutSec 8 -IntervalMs 150 -What 'Startup-ярлык'
        Check $shortcutOn 'чекбокс автозапуска в параметрах создал Startup-ярлык' ''
        $shortcutInfo = Get-ShortcutInfo (Get-ShortcutPath)
        Check ($null -ne $shortcutInfo -and $shortcutInfo.TargetPath -ieq (Join-Path $KitDir 'dcs-tray.exe') -and $shortcutInfo.Arguments -match '--background') 'Startup-ярлык из параметров корректен' ''
        $null = Click-DialogControl $settings $script:IdSetAutostart
        $shortcutOff = Wait-Until -Condition { -not (Test-Path -LiteralPath (Get-ShortcutPath)) } -TimeoutSec 8 -IntervalMs 150 -What 'ярлык удалён'
        Check $shortcutOff 'повторный клик в параметрах удалил Startup-ярлык' ''

        Section 'Смена порта: фиксированный 31111 и занятый 31113'
        $null = Click-DialogControl $settings $script:IdSetFixed
        $null = Set-DialogText $settings $script:IdSetPortEdit '31111'
        $null = Click-DialogControl $settings $script:IdSetApply
        $fixedApplied = Wait-Until -Condition { (Test-StateField 'portSetting' '31111') -and (Test-StateField 'port' '31111') -and (Test-StateField 'state' 'running') } -TimeoutSec 25 -IntervalMs 200 -What 'порт 31111'
        Check $fixedApplied 'setPort 31111: сервер перезапущен на фиксированном порту' ("state=" + (Read-TextFile $script:StateJson))
        $portShown = Wait-Until -Condition { (Get-DialogText $settings $script:IdSetCurrent) -match '31111' } -TimeoutSec 8 -IntervalMs 150 -What 'порт в окне'
        Check $portShown 'окно параметров показывает порт 31111' ''
        $cmds = @(Read-JsonLines $script:CommandsLog | ForEach-Object { $_.cmd })
        Check ($cmds -contains 'setPort') 'агенту отправлен setPort' ''
        $null = Set-DialogText $settings $script:IdSetPortEdit '31113'
        $null = Click-DialogControl $settings $script:IdSetApply
        $busyBox = Wait-TopDialog -ProcessId $trayPid -ButtonId $script:IdOk -ExcludeControl $script:IdSetAutostart -TimeoutSec 20 -What 'ошибка занятого порта'
        Check ($busyBox -ne [IntPtr]::Zero) 'занятый порт: показано сообщение об ошибке' ''
        if ($busyBox -ne [IntPtr]::Zero) {
            $busyText = Get-DialogText $busyBox 0xFFFF
            Check ($busyText.Length -gt 0) 'текст ошибки занятого порта не пуст' ("text=" + $busyText)
            $null = Click-MessageBox $busyBox $script:IdOk
            $null = Wait-NoTopDialog -ProcessId $trayPid -ButtonId $script:IdOk -ExcludeControl $script:IdSetAutostart -TimeoutSec 10
        }
        Start-Sleep -Milliseconds 700
        Check ((Test-StateField 'portSetting' '31111') -and (Test-StateField 'port' '31111') -and (Test-StateField 'state' 'running')) 'после port_busy старый порт 31111 и сервер живы' ("state=" + (Read-TextFile $script:StateJson))
        $statusText = Get-DialogText $settings $script:IdSetStatus
        Check ($statusText.Length -gt 0) 'в окне параметров показан статус ошибки/состояния' ("status=" + $statusText)
        $portShown2 = (Get-DialogText $settings $script:IdSetCurrent) -match '31111'
        Check $portShown2 'текущий порт в окне остался 31111' ''

        Section 'moveData: выбор цели (test-hook), подтверждение, cleanupPending'
        $null = Click-DialogControl $settings $script:IdSetMove
        $confirm = Wait-TopDialog -ProcessId $trayPid -ButtonId $script:IdYes -TitleContains 'Перенос' -TimeoutSec 15 -What 'подтверждение переноса'
        Check ($confirm -ne [IntPtr]::Zero) 'moveData: показано подтверждение переноса' ''
        if ($confirm -ne [IntPtr]::Zero) {
            $confirmText = Get-DialogText $confirm 0xFFFF
            Check ($confirmText.Contains($script:MoveTarget)) 'подтверждение содержит новый путь' ("text=" + $confirmText)
            $null = Click-MessageBox $confirm $script:IdYes
            $null = Wait-NoTopDialog -ProcessId $trayPid -ButtonId $script:IdYes -TitleContains 'Перенос' -TimeoutSec 10
        }
        $moveBox = Wait-TopDialog -ProcessId $trayPid -ButtonId $script:IdOk -TitleContains 'Перенос' -TimeoutSec 40 -What 'итог переноса'
        Check ($moveBox -ne [IntPtr]::Zero) 'moveData: показано сообщение об успехе' ''
        if ($moveBox -ne [IntPtr]::Zero) {
            $moveText = Get-DialogText $moveBox 0xFFFF
            Check ($moveText.Contains($script:MoveTarget)) 'итог переноса содержит новый путь' ("text=" + $moveText)
            Check ($moveText -match 'остал|удал|cleanup|стары') 'итог переноса показывает cleanupPending/остатки' ("text=" + $moveText)
            $null = Click-MessageBox $moveBox $script:IdOk
            $null = Wait-NoTopDialog -ProcessId $trayPid -ButtonId $script:IdOk -TitleContains 'Перенос' -TimeoutSec 10
        }
        $moved = Wait-Until -Condition {
            $s = Read-DesktopState
            return ($null -ne $s -and $s.state -eq 'running' -and ([string]$s.effectiveDataDir) -eq $script:MoveTarget -and ([string]$s.effectiveBackupDir) -eq (Join-Path $script:MoveTarget 'backups'))
        } -TimeoutSec 20 -IntervalMs 200 -What 'состояние после moveData'
        Check $moved 'moveData: состояние на новом пути, сервер running' ("state=" + (Read-TextFile $script:StateJson))
        $dataShown = Wait-Until -Condition { (Get-DialogText $settings $script:IdSetDataDir).Contains($script:MoveTarget) } -TimeoutSec 8 -IntervalMs 150 -What 'новый путь в окне'
        Check $dataShown 'окно параметров показывает новую папку данных' ''
        $cmds = @(Read-JsonLines $script:CommandsLog | ForEach-Object { $_.cmd })
        Check ($cmds -contains 'moveData') 'агенту отправлен moveData' ''
        Check ((Read-TextFile $script:TrayLog) -match 'cleanupPending') 'tray.log: moveData с cleanupPending' ''
        Check (Test-Path -LiteralPath (Join-Path $script:MoveTarget 'backups')) 'новая папка бэкапов создана' ''
        $null = Click-DialogControl $settings $script:IdSetClose
        $settingsGone = Wait-Until -Condition { (Find-TopDialog -ProcessId $trayPid -MustHaveControl $script:IdSetAutostart) -eq [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно параметров закрыто'
        Check $settingsGone 'окно параметров закрылось' ''
        Start-Sleep -Milliseconds 500
    }

    Section 'backup: подтверждение → progress → путь архива'
    $hook = Post-TrayMenu $script:MenuBackup
    Check $hook 'хук меню Backup (1006) доставлен' ''
    $backupConfirm = Wait-TopDialog -ProcessId $trayPid -ButtonId $script:IdYes -TitleContains 'резервн' -TimeoutSec 15 -What 'подтверждение backup'
    Check ($backupConfirm -ne [IntPtr]::Zero) 'backup: показано подтверждение' ''
    if ($backupConfirm -ne [IntPtr]::Zero) {
        $null = Click-MessageBox $backupConfirm $script:IdYes
        $null = Wait-NoTopDialog -ProcessId $trayPid -ButtonId $script:IdYes -TitleContains 'резервн' -TimeoutSec 10
    }
    $progress = Wait-TopDialog -ProcessId $trayPid -MustHaveControl $script:IdProgressClose -TimeoutSec 20 -What 'progress backup'
    Check ($progress -ne [IntPtr]::Zero) 'backup: открыт progress-диалог' ''
    if ($progress -ne [IntPtr]::Zero) {
        $done = Wait-Until -Condition { [DcsTrayTest]::IsWindowEnabled([DcsTrayTest]::GetDlgItem($progress, $script:IdProgressClose)) } -TimeoutSec 30 -IntervalMs 200 -What 'backup завершён'
        Check $done 'backup: операция завершилась, «Закрыть» активна' ''
        $text = Get-DialogText $progress $script:IdProgressText
        Check ($text.Contains('.tar.gz')) 'backup: в прогрессе показан путь архива' ("text=" + $text)
        $archivePath = ''
        $match = [regex]::Match($text, '[A-Za-z]:\\[^\r\n]+\.tar\.gz')
        if ($match.Success) { $archivePath = $match.Value.Trim() }
        if ($archivePath -ne '') {
            Check (Test-Path -LiteralPath $archivePath) 'backup: файл архива существует' ("path=" + $archivePath)
        } else {
            Fail 'backup: не удалось извлечь путь архива из текста'
        }
        $null = Click-DialogControl $progress $script:IdProgressClose
        $null = Wait-NoTopDialog -ProcessId $trayPid -MustHaveControl $script:IdProgressClose -TimeoutSec 10
    }
    $cmds = @(Read-JsonLines $script:CommandsLog | ForEach-Object { $_.cmd })
    Check ($cmds -contains 'backup') 'агенту отправлен backup' ''
    Check (Test-StateField 'state' 'running') 'после backup сервер снова running' ''
    Check ((Test-Path -LiteralPath (Join-Path $script:MoveTarget 'backups'))) 'бэкап создан в новой папке бэкапов' ''

    Section 'restore: подтверждение → progress → path/beforeRestore'
    $hook = Post-TrayMenu $script:MenuRestore
    Check $hook 'хук меню Restore (1007) доставлен' ''
    $restoreConfirm = Wait-TopDialog -ProcessId $trayPid -ButtonId $script:IdYes -TitleContains 'Восстановление' -TimeoutSec 15 -What 'подтверждение restore'
    Check ($restoreConfirm -ne [IntPtr]::Zero) 'restore: показано предупреждение' ''
    if ($restoreConfirm -ne [IntPtr]::Zero) {
        $warnText = Get-DialogText $restoreConfirm 0xFFFF
        Check ($warnText.Contains($script:RestoreSource)) 'restore: предупреждение содержит путь архива' ("text=" + $warnText)
        $null = Click-MessageBox $restoreConfirm $script:IdYes
        $null = Wait-NoTopDialog -ProcessId $trayPid -ButtonId $script:IdYes -TitleContains 'Восстановление' -TimeoutSec 10
    }
    $progress2 = Wait-TopDialog -ProcessId $trayPid -MustHaveControl $script:IdProgressClose -TimeoutSec 20 -What 'progress restore'
    Check ($progress2 -ne [IntPtr]::Zero) 'restore: открыт progress-диалог' ''
    if ($progress2 -ne [IntPtr]::Zero) {
        $done2 = Wait-Until -Condition { [DcsTrayTest]::IsWindowEnabled([DcsTrayTest]::GetDlgItem($progress2, $script:IdProgressClose)) } -TimeoutSec 30 -IntervalMs 200 -What 'restore завершён'
        Check $done2 'restore: операция завершилась, «Закрыть» активна' ''
        $text2 = Get-DialogText $progress2 $script:IdProgressText
        Check ($text2.Contains($script:RestoreSource)) 'restore: в прогрессе показан исходный архив' ("text=" + $text2)
        Check ($text2 -match 'before-restore|Старые данные|Previous data') 'restore: показан каталог .before-restore-*' ("text=" + $text2)
        $null = Click-DialogControl $progress2 $script:IdProgressClose
        $null = Wait-NoTopDialog -ProcessId $trayPid -MustHaveControl $script:IdProgressClose -TimeoutSec 10
    }
    $cmds = @(Read-JsonLines $script:CommandsLog | ForEach-Object { $_.cmd })
    Check ($cmds -contains 'restore') 'агенту отправлен restore' ''
    Check (Test-StateField 'state' 'running') 'после restore сервер снова running' ''
    $beforeDirs = @(Get-ChildItem -LiteralPath $script:MoveTarget -Directory -Filter '.before-restore-fake-*' -ErrorAction SilentlyContinue)
    Check ($beforeDirs.Count -ge 1) 'restore: создан каталог .before-restore-*' ''

    Section 'Выход и recovery-уведомление на следующем старте'
    $r = Invoke-Exe (Join-Path $KitDir 'dcs-tray.exe') @('--shutdown', '--report-running', '--app-dir', $KitDir) 60
    Check ($r.ExitCode -eq 4) '--shutdown --report-running после операций: код 4' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
    $exited = Wait-ProcessExit $tray 25
    Check $exited 'трей завершился' ''
    Check (Wait-NoKitProcesses 10) 'после выхода нет процессов из kit' ''

    Reset-RunState
    $env:DCS_FAKE_RECOVERY = 'cleanup'
    $tray2 = Start-Exe (Join-Path $KitDir 'dcs-tray.exe') @('--background')
    $tray2Pid = [int]$tray2.Id
    $windowUp2 = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно трея 2'
    Check $windowUp2 'recovery: трей запущен' ''
    $running2 = Wait-Until -Condition { Test-StateField 'state' 'running' } -TimeoutSec 20 -IntervalMs 200 -What 'running 2'
    Check $running2 'recovery: сервер запущен после recovery-события' ("state=" + (Read-TextFile $script:StateJson))
    $recoveryLogged = Wait-Until -Condition { (Read-TextFile $script:TrayLog) -match 'recovery|Прерванный перенос|перемещ' } -TimeoutSec 10 -IntervalMs 200 -What 'recovery в tray.log'
    Check $recoveryLogged 'recovery: событие обработано и записано в tray.log' ''
    $r2 = Invoke-Exe (Join-Path $KitDir 'dcs-tray.exe') @('--shutdown', '--report-running', '--app-dir', $KitDir) 60
    Check ($r2.ExitCode -eq 4) 'recovery: --shutdown --report-running → 4' ("код " + $r2.ExitCode)
    $null = Wait-ProcessExit $tray2 25
    Check (Wait-NoKitProcesses 10) 'recovery: после выхода нет процессов из kit' ''
} catch {
    Fail ('исключение сценария: ' + $_.Exception.Message)
    Write-Output $_.ScriptStackTrace
} finally {
    Remove-Item Env:\DCS_FAKE_RECOVERY -ErrorAction SilentlyContinue
    Stop-KitProcesses
    Start-Sleep -Milliseconds 300
    if ($script:Failed -gt 0) { Show-SettingsDiagnostics }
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
        Write-Output ('SETTINGS RESULT: PASSED (' + $script:Passed + ' checks)')
        $script:ExitCode = 0
    } else {
        Write-Output ('SETTINGS RESULT: FAILED (' + $script:Failed + ' failed, ' + $script:Passed + ' passed)')
        $script:ExitCode = 1
    }
}

exit $script:ExitCode
