#requires -Version 5.1
<#
.SYNOPSIS
  Windows-smoke выбора языка трея (rc.2): desktop.json, окно параметров,
  немедленное применение setLanguage, откат при ошибке, persist после
  рестарта, CLI --lang (help/version/ошибки/GUI-конфликт), --shutdown --lang.

.DESCRIPTION
  Фейковый kit + изолированный LOCALAPPDATA/APPDATA. Проверяет:
    * старт без desktop.json → auto (на RU Windows — русский UI);
    * селектор языка в окне параметров (COMBOBOX): System/English/Русский;
    * выбор English → setLanguage, немедленная перерисовка окна (заголовок,
      подписи, статус), меню/тултип через общий lang_, без перезапуска сервера
      (childPid/порт не меняются), desktop.json.language = en;
    * выбор Русский → ru; выбор «Системный» → auto (RU Windows → русский);
    * persist: English → рестарт трея → окно параметров сразу English
      (desktop.json прочитан при старте);
    * ошибка setLanguage (DCS_FAKE_SET_LANGUAGE_ERROR=1): выбор откатывается,
      окно остаётся на прежнем языке, показывается локализованная ошибка,
      desktop.json не меняется;
    * CLI: --version/--help с --lang en/ru/auto, без --lang из desktop.json
      (ru/en), битый/неизвестный desktop.json → auto, неверный --lang → 64,
      --lang для GUI/--background → 64, --shutdown --report-running --lang en
      → 4;
    * тестовый JSON --uninstall-data не меняется (не этот сценарий; см.
      win11-uninstall.ps1 / installer-smoke).
  Реальные MessageBox `--uninstall-data` с --lang и реальный установленный app
  проверяются отдельно (l2 installer-smoke + ручная приёмка).

  Запуск через оркестратор (run-win11-smoke.sh) или вручную:
    $W push scripts/wintray/tests/windows/win11-common.ps1 '%TEMP%\dcs-win11-stand\win11-common.ps1'
    $W exec -t 300 --file scripts/wintray/tests/windows/win11-language.ps1 -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'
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
$script:MenuSettings = 1009
$script:IdSetAutostart = 3001
$script:IdSetLanguageLabel = 3018
$script:IdSetLanguage = 3019
$script:IdSetClose = 3017
$script:IdYes = 6
$script:IdOk = 2
$script:EnglishTitle = 'settings'
$script:RussianTitle = 'параметры'
$script:EnglishAutostart = 'Start when I sign in to Windows'
$script:RussianAutostart = 'Запускать при входе в Windows'
$script:EnglishLangLabel = 'Interface language:'
$script:RussianLangLabel = 'Язык интерфейса:'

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

function Get-ComboIndex([IntPtr]$Dialog, [int]$ControlId) {
    $combo = [DcsTrayTest]::GetDlgItem($Dialog, $ControlId)
    if ($combo -eq [IntPtr]::Zero) { return -1 }
    return ([DcsTrayTest]::SendMessage($combo, 0x0147, [IntPtr]::Zero, [IntPtr]::Zero)).ToInt32()
}

function Get-ComboCount([IntPtr]$Dialog, [int]$ControlId) {
    $combo = [DcsTrayTest]::GetDlgItem($Dialog, $ControlId)
    if ($combo -eq [IntPtr]::Zero) { return -1 }
    return ([DcsTrayTest]::SendMessage($combo, 0x0146, [IntPtr]::Zero, [IntPtr]::Zero)).ToInt32()
}

function Select-LanguageIndex([IntPtr]$Dialog, [int]$Index) {
    $combo = [DcsTrayTest]::GetDlgItem($Dialog, $script:IdSetLanguage)
    if ($combo -eq [IntPtr]::Zero) { return $false }
    # CB_SETCURSEL (0x014E) + WM_COMMAND: HIWORD = CBN_SELCHANGE(1),
    # LOWORD = IDC_SET_LANGUAGE — тот же путь, что у реального выбора мышью.
    $null = [DcsTrayTest]::SendMessage($combo, 0x014E, [IntPtr]$Index, [IntPtr]::Zero)
    $wParam = [IntPtr](($script:IdSetLanguage) -bor (1 -shl 16))
    return [DcsTrayTest]::PostMessage($Dialog, 0x0111, $wParam, $combo)
}

function Click-DialogControl([IntPtr]$Dialog, [int]$ControlId) {
    $control = [DcsTrayTest]::GetDlgItem($Dialog, $ControlId)
    if ($control -eq [IntPtr]::Zero) { return $false }
    return [DcsTrayTest]::PostMessage($control, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
}

function Click-Button([IntPtr]$Dialog, [int]$ButtonId) {
    $button = [DcsTrayTest]::GetDlgItem($Dialog, $ButtonId)
    if ($button -eq [IntPtr]::Zero) { return $false }
    return [DcsTrayTest]::PostMessage($button, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
}

function Find-TopDialog([int]$ProcessId, [int]$MustHaveControl = 0, [int]$ButtonId = 0, [int]$ExcludeControl = 0, [string]$TitleContains = '') {
    return [DcsTrayTest]::FindTopDialog([uint32]$ProcessId, $MustHaveControl, $ButtonId, $ExcludeControl, $TitleContains)
}

function Wait-TopDialog([int]$ProcessId, [int]$MustHaveControl = 0, [int]$ButtonId = 0, [int]$ExcludeControl = 0, [string]$TitleContains = '', [int]$TimeoutSec = 20) {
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

function Read-State {
    return (Read-JsonFile $script:StateJson)
}

function Read-Desktop {
    return (Read-JsonFile $script:DesktopJson)
}

function Invoke-Cli([string[]]$Arguments = @(), [int]$TimeoutSec = 30) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = Join-Path $script:KitDir 'dcs-tray.exe'
    $psi.WorkingDirectory = $script:KitDir
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
    if ($Arguments.Count -gt 0) { $psi.Arguments = (Join-ProcessArguments $Arguments) }
    $p = [System.Diagnostics.Process]::Start($psi)
    $outTask = $p.StandardOutput.ReadToEndAsync()
    $errTask = $p.StandardError.ReadToEndAsync()
    $finished = $false
    try { $finished = $p.WaitForExit($TimeoutSec * 1000) } catch { }
    if (-not $finished) {
        try { $p.Kill() } catch { }
        try { $null = $p.WaitForExit(2000) } catch { }
    }
    $stdout = ''
    $stderr = ''
    try { $stdout = $outTask.Result } catch { }
    try { $stderr = $errTask.Result } catch { }
    $code = -998
    if (-not $finished) { $code = -999 } else { try { $code = [int]$p.ExitCode } catch { } }
    return [pscustomobject]@{ Code = $code; StdOut = $stdout; StdErr = $stderr }
}

function Open-Settings([int]$TrayPid, [int]$TimeoutSec = 20) {
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        $dialog = Find-TopDialog -ProcessId $TrayPid -MustHaveControl $script:IdSetAutostart
        if ($dialog -ne [IntPtr]::Zero) { return $dialog }
        $null = Post-TrayMenu $script:MenuSettings
        Start-Sleep -Milliseconds 350
    }
    return [IntPtr]::Zero
}

function Wait-DialogLanguage([IntPtr]$Dialog, [string]$TitlePart, [string]$AutostartPart, [int]$TimeoutSec = 15) {
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        $title = [DcsTrayTest]::WindowText($Dialog)
        $auto = Get-DialogText $Dialog $script:IdSetAutostart
        if ($title.IndexOf($TitlePart, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -and $auto.IndexOf($AutostartPart, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
        Start-Sleep -Milliseconds 150
    }
    return $false
}

function Show-LanguageDiagnostics {
    Write-Output ''
    Write-Output '--- diagnostics (language) ---'
    foreach ($file in @($script:StateJson, $script:DesktopJson, $script:TrayLog, $script:CommandsLog)) {
        if ([string]::IsNullOrWhiteSpace($file)) { continue }
        Write-Output ('### ' + $file)
        if (Test-Path -LiteralPath $file) { Get-Content -Encoding UTF8 -LiteralPath $file -Tail 40 -ErrorAction SilentlyContinue | ForEach-Object { Write-Output $_ } } else { Write-Output '(нет файла)' }
    }
}

$script:ExitCode = 1
try {
    if ($WorkRoot -eq '') { $WorkRoot = Join-Path $env:TEMP 'dcs-win11-stand\wintray-language' }
    $WorkRoot = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($WorkRoot))
    $tempRoot = [System.IO.Path]::GetFullPath($env:TEMP)
    if (-not $WorkRoot.StartsWith($tempRoot, [System.StringComparison]::OrdinalIgnoreCase)) { throw "WorkRoot должен быть внутри %TEMP%: $WorkRoot" }
    $script:WorkRoot = $WorkRoot
    New-Item -ItemType Directory -Force -Path $WorkRoot | Out-Null

    if ($KitDir -eq '') {
        $candidate = Join-Path $WorkRoot 'fake-kit'
        if (-not (Test-Path -LiteralPath (Join-Path $candidate 'dcs-tray.exe'))) {
            if ($KitZip -eq '') { $KitZip = Join-Path $env:TEMP 'dcs-win11-stand\fake-kit.zip' }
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
    $script:DesktopJson = Join-Path $script:LocalAppData 'DigitalCharsheets\desktop.json'
    $script:TrayLog = Join-Path $script:LocalAppData 'DigitalCharsheets\tray.log'
    New-Item -ItemType Directory -Force -Path $script:StateDir, $script:LocalAppData, $script:AppData | Out-Null
    Write-Output ('Kit: ' + $KitDir)
    Write-Output ('WorkRoot: ' + $WorkRoot)
    Reset-RunState

    $env:LOCALAPPDATA = $script:LocalAppData
    $env:APPDATA = $script:AppData
    $env:DCS_FAKE_STATE_DIR = $script:StateDir
    $env:DCS_FAKE_PORT = '31103'
    $env:DCS_FAKE_HAS_CREDENTIALS = '1'
    $env:DCS_TRAY_TEST_HOOK = '1'
    Remove-Item Env:\DCS_FAKE_FIRST_RUN_UNSEEN -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_SET_LANGUAGE_ERROR -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_DATA_DIR -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_BACKUP_DIR -ErrorAction SilentlyContinue

    Section 'Старт без desktop.json: auto → язык Windows (RU)'
    $tray = Start-Exe (Join-Path $KitDir 'dcs-tray.exe') @('--background')
    $trayPid = [int]$tray.Id
    $windowUp = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно трея'
    Check $windowUp 'окно трея создано' ''
    $running = Wait-Until -Condition { $s = Read-State; return ($null -ne $s -and $s.state -eq 'running') } -TimeoutSec 20 -IntervalMs 200 -What 'running'
    Check $running 'сервер поднят до running' ("state=" + (Read-TextFile $script:StateJson))
    Check (-not (Test-Path -LiteralPath $script:DesktopJson)) 'desktop.json изначально отсутствует' ''

    $settings = Open-Settings $trayPid
    Check ($settings -ne [IntPtr]::Zero) 'окно параметров открылось' ''
    if ($settings -ne [IntPtr]::Zero) {
        $title = [DcsTrayTest]::WindowText($settings)
        Check ($title -match 'параметры') 'без desktop.json: заголовок окна русский (auto)' ("title=" + $title)
        Check ((Get-DialogText $settings $script:IdSetAutostart) -match 'Запускать при входе') 'без desktop.json: подпись автозапуска русская' ''
        Check ((Get-DialogText $settings $script:IdSetLanguageLabel) -match 'Язык интерфейса') 'подпись селектора языка русская' ''
        Check ((Get-ComboCount $settings $script:IdSetLanguage) -eq 3) 'в селекторе 3 пункта (System/English/Русский)' ''
        Check ((Get-ComboIndex $settings $script:IdSetLanguage) -eq 0) 'начальный выбор — «Системный» (auto)' ''
        $beforeState = Read-State
        $beforeChild = [string]$beforeState.childPid
        $beforePort = [string]$beforeState.port

        Section 'setLanguage en: немедленная перерисовка окна без перезапуска сервера'
        $null = Select-LanguageIndex $settings 1
        $enShown = Wait-DialogLanguage $settings $script:EnglishTitle $script:EnglishAutostart 20
        Check $enShown 'выбор English сразу перерисовал заголовок и подписи окна' ''
        Check ((Get-DialogText $settings $script:IdSetLanguageLabel) -match 'Interface language') 'подпись селектора стала английской' ''
        Check ((Get-ComboIndex $settings $script:IdSetLanguage) -eq 1) 'селектор показывает English' ''
        $statusEn = Get-DialogText $settings 3015
        Check ($statusEn -match 'Interface language changed') 'статус окна английский «Interface language changed»' ("status=" + $statusEn)
        Check ((Find-TopDialog -ProcessId $trayPid -MustHaveControl $script:IdSetAutostart) -ne [IntPtr]::Zero) 'окно параметров не закрылось после смены языка' ''
        $afterState = Read-State
        Check (([string]$afterState.childPid) -eq $beforeChild -and ([string]$afterState.port) -eq $beforePort -and $afterState.state -eq 'running') 'сервер не перезапускался (childPid/порт/состояние те же)' ("before=" + $beforeChild + "/" + $beforePort + " after=" + [string]$afterState.childPid + "/" + [string]$afterState.port)
        $cmds = @(Read-JsonLines $script:CommandsLog)
        $langCmds = @($cmds | Where-Object { $_.cmd -eq 'setLanguage' })
        Check ($langCmds.Count -ge 1 -and [string]$langCmds[-1].fields.language -eq 'en') 'агенту отправлен setLanguage language=en' ''
        Check (-not (@($cmds | Where-Object { $_.cmd -in @('start', 'stop', 'restart') }).Count -gt 1)) 'после смены языка не было start/stop/restart' ''
        $desk = Read-Desktop
        Check ($null -ne $desk -and [string]$desk.language -eq 'en') 'desktop.json.language = en' ("desktop=" + (Read-TextFile $script:DesktopJson))

        Section 'setLanguage ru и auto (Windows RU)'
        $null = Select-LanguageIndex $settings 2
        $ruShown = Wait-DialogLanguage $settings $script:RussianTitle $script:RussianAutostart 20
        Check $ruShown 'выбор Русский сразу перерисовал окно' ''
        $statusRu = Get-DialogText $settings 3015
        Check ($statusRu -match 'Язык интерфейса изменён') 'статус окна русский' ("status=" + $statusRu)
        Check ([string](Read-Desktop).language -eq 'ru') 'desktop.json.language = ru' ''
        $null = Select-LanguageIndex $settings 0
        $autoShown = Wait-DialogLanguage $settings $script:RussianTitle $script:RussianAutostart 20
        Check $autoShown 'выбор «Системный» на RU Windows дал русский UI (auto)' ''
        Check ((Get-ComboIndex $settings $script:IdSetLanguage) -eq 0) 'селектор показывает «Системный»' ''
        Check ([string](Read-Desktop).language -eq 'auto') 'desktop.json.language = auto' ''

        Section 'Persist: English → рестарт трея → окно сразу English'
        $null = Select-LanguageIndex $settings 1
        $null = Wait-DialogLanguage $settings $script:EnglishTitle $script:EnglishAutostart 20
        Check ((Click-DialogControl $settings $script:IdSetClose)) 'нажата «Закрыть» окна параметров' ''
        $closed = Wait-NoTopDialog -ProcessId $trayPid -MustHaveControl $script:IdSetAutostart -TimeoutSec 10
        Check $closed 'окно параметров закрылось' ''
        $r = Invoke-Cli @('--shutdown', '--report-running', '--app-dir', $KitDir, '--lang', 'en') 30
        Check ($r.Code -eq 4) '--shutdown --report-running --lang en: код 4' ("код " + $r.Code + ", stderr=" + $r.StdErr)
        $exited = Wait-ProcessExit $tray 25
        Check $exited 'трей завершился' ''
        Check (Wait-NoKitProcesses 10) 'после выхода нет процессов из kit' ''
    }

    $tray2 = Start-Exe (Join-Path $KitDir 'dcs-tray.exe') @('--background')
    $tray2Pid = [int]$tray2.Id
    $windowUp2 = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно трея 2'
    Check $windowUp2 'persist: трей запущен' ''
    $running2 = Wait-Until -Condition { $s = Read-State; return ($null -ne $s -and $s.state -eq 'running') } -TimeoutSec 20 -IntervalMs 200 -What 'running 2'
    Check $running2 'persist: сервер поднят' ''
    $settings2 = Open-Settings $tray2Pid
    Check ($settings2 -ne [IntPtr]::Zero) 'persist: окно параметров открылось' ''
    if ($settings2 -ne [IntPtr]::Zero) {
        $title2 = [DcsTrayTest]::WindowText($settings2)
        Check ($title2 -match 'settings') 'persist: после рестарта заголовок английский (desktop.json=en)' ("title=" + $title2)
        Check ((Get-DialogText $settings2 $script:IdSetAutostart) -match 'Start when I sign in') 'persist: подпись автозапуска английская' ''
        Check ((Get-ComboIndex $settings2 $script:IdSetLanguage) -eq 1) 'persist: селектор показывает English' ''
        Check ((Click-DialogControl $settings2 $script:IdSetClose)) 'persist: «Закрыть» нажата' ''
        $null = Wait-NoTopDialog -ProcessId $tray2Pid -MustHaveControl $script:IdSetAutostart -TimeoutSec 10
    }
    $r = Invoke-Cli @('--shutdown', '--report-running', '--app-dir', $KitDir, '--lang', 'en') 30
    Check ($r.Code -eq 4) 'persist: --shutdown --lang en → 4' ("код " + $r.Code)
    $exited2 = Wait-ProcessExit $tray2 25
    Check $exited2 'persist: трей завершился' ''
    Check (Wait-NoKitProcesses 10) 'persist: процессов kit нет' ''

    Section 'Ошибка setLanguage: откат выбора и локализованное сообщение'
    $env:DCS_FAKE_SET_LANGUAGE_ERROR = '1'
    $tray3 = Start-Exe (Join-Path $KitDir 'dcs-tray.exe') @('--background')
    $tray3Pid = [int]$tray3.Id
    $windowUp3 = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно трея 3'
    Check $windowUp3 'ошибка: трей запущен' ''
    $running3 = Wait-Until -Condition { $s = Read-State; return ($null -ne $s -and $s.state -eq 'running') } -TimeoutSec 20 -IntervalMs 200 -What 'running 3'
    Check $running3 'ошибка: сервер поднят' ''
    $settings3 = Open-Settings $tray3Pid
    Check ($settings3 -ne [IntPtr]::Zero) 'ошибка: окно параметров открылось (EN из desktop.json)' ''
    if ($settings3 -ne [IntPtr]::Zero) {
        Check ((Get-ComboIndex $settings3 $script:IdSetLanguage) -eq 1) 'ошибка: до выбора селектор = English' ''
        $null = Select-LanguageIndex $settings3 2
        $errBox = Wait-TopDialog -ProcessId $tray3Pid -ButtonId $script:IdOk -ExcludeControl $script:IdSetAutostart -TimeoutSec 20
        Check ($errBox -ne [IntPtr]::Zero) 'ошибка: показан MessageBox об ошибке языка' ''
        if ($errBox -ne [IntPtr]::Zero) {
            $errText = Get-DialogText $errBox 0xFFFF
            Check ($errText -match 'Could not change the interface language') 'ошибка: сообщение локализовано (EN, текущий язык)' ("text=" + $errText)
            Check ($errText -match 'Unsupported interface language') 'ошибка: показан текст invalid_language' ("text=" + $errText)
            $null = Click-Button $errBox $script:IdOk
            $null = Wait-NoTopDialog -ProcessId $tray3Pid -ButtonId $script:IdOk -ExcludeControl $script:IdSetAutostart -TimeoutSec 10
        }
        Start-Sleep -Milliseconds 400
        Check ((Get-ComboIndex $settings3 $script:IdSetLanguage) -eq 1) 'ошибка: выбор откатился на English' ''
        $title3 = [DcsTrayTest]::WindowText($settings3)
        Check ($title3 -match 'settings' -and (Get-DialogText $settings3 $script:IdSetAutostart) -match 'Start when I sign in') 'ошибка: окно осталось на прежнем языке (EN)' ("title=" + $title3)
        $status3 = Get-DialogText $settings3 3015
        Check ($status3 -match 'Unsupported interface language|Could not change') 'ошибка: статус окна содержит локализованную ошибку' ("status=" + $status3)
        Check ([string](Read-Desktop).language -eq 'en') 'ошибка: desktop.json не изменился (en)' ''
        $null = Click-DialogControl $settings3 $script:IdSetClose
        $null = Wait-NoTopDialog -ProcessId $tray3Pid -MustHaveControl $script:IdSetAutostart -TimeoutSec 10
    }
    Remove-Item Env:\DCS_FAKE_SET_LANGUAGE_ERROR -ErrorAction SilentlyContinue
    $r = Invoke-Cli @('--shutdown', '--report-running', '--app-dir', $KitDir) 30
    Check ($r.Code -eq 4) 'ошибка: --shutdown --report-running → 4' ("код " + $r.Code)
    $exited3 = Wait-ProcessExit $tray3 25
    Check $exited3 'ошибка: трей завершился' ''
    Check (Wait-NoKitProcesses 10) 'ошибка: процессов kit нет' ''

    Section 'CLI --lang: --language, desktop.json, auto, ошибки и GUI-конфликт'
    $r = Invoke-Cli @('--version') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'tray') 'без --lang: desktop.json=en → --version «tray»' ("out=" + $r.StdOut.Trim())
    $r = Invoke-Cli @('--version', '--lang', 'ru') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'трей') '--version --lang ru → «трей»' ("out=" + $r.StdOut.Trim())
    $r = Invoke-Cli @('--lang', 'en', '--version') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'tray') '--lang en --version (порядок аргументов) → «tray»' ("out=" + $r.StdOut.Trim())
    $r = Invoke-Cli @('--help', '--lang', 'en') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'Usage:' -and $r.StdOut -match '--lang auto\|en\|ru') '--help --lang en: английский help с --lang' ''
    $r = Invoke-Cli @('--help') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'Usage:') 'без --lang: --help на языке desktop.json (en)' ''
    # desktop.json = ru → CLI без --lang русский; --lang auto на RU Windows → русский
    $deskObj = @{ version = 1; language = 'ru' } | ConvertTo-Json -Depth 4 -Compress
    Set-Content -LiteralPath $script:DesktopJson -Value $deskObj -Encoding UTF8
    $r = Invoke-Cli @('--version') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'трей') 'desktop.json=ru: --version без --lang → «трей»' ("out=" + $r.StdOut.Trim())
    $r = Invoke-Cli @('--version', '--lang', 'en') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'tray') '--lang en перекрывает desktop.json=ru' ("out=" + $r.StdOut.Trim())
    $r = Invoke-Cli @('--help') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'Режимы:') 'desktop.json=ru: --help без --lang русский' ''
    $r = Invoke-Cli @('--version', '--lang', 'auto') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'трей') '--lang auto на RU Windows → русский (перекрывает desktop en/ru)' ("out=" + $r.StdOut.Trim())
    # битый/неизвестный desktop.json → auto (RU Windows)
    Set-Content -LiteralPath $script:DesktopJson -Value '{broken json' -Encoding UTF8
    $r = Invoke-Cli @('--version') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'трей') 'битый desktop.json → auto (RU Windows)' ("out=" + $r.StdOut.Trim())
    $deskObj = @{ version = 1; language = 'de' } | ConvertTo-Json -Depth 4 -Compress
    Set-Content -LiteralPath $script:DesktopJson -Value $deskObj -Encoding UTF8
    $r = Invoke-Cli @('--version') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'трей') 'неизвестный language в desktop.json → auto' ("out=" + $r.StdOut.Trim())
    # Ошибки аргументов
    $r = Invoke-Cli @('--version', '--lang', 'de') 20
    Check ($r.Code -eq 64 -and $r.StdErr -match '--lang') '--lang de → код 64 и подсказка' ("код " + $r.Code + ", stderr=" + $r.StdErr.Trim())
    $r = Invoke-Cli @('--lang') 20
    Check ($r.Code -eq 64) '--lang без значения → код 64' ("код " + $r.Code)
    $r = Invoke-Cli @('--lang', 'en') 20
    Check ($r.Code -eq 64 -and $r.StdErr -match 'only available for CLI modes') '--lang без CLI-режима (GUI) → 64, сообщение о GUI-конфликте' ("код " + $r.Code + ", stderr=" + $r.StdErr.Trim())
    $r = Invoke-Cli @('--background', '--lang', 'en') 20
    Check ($r.Code -eq 64 -and $r.StdErr -match 'only available for CLI modes') '--background --lang en → 64' ("код " + $r.Code)
    $r = Invoke-Cli @('--lang', 'ru', '--version', '--lang', 'en') 20
    Check ($r.Code -eq 64) 'повторный --lang → 64' ("код " + $r.Code)
    $r = Invoke-Cli @('--shutdown', '--report-running', '--app-dir', $KitDir, '--lang', 'auto') 20
    Check ($r.Code -eq 0) '--shutdown --lang auto при незапущенном трее → 0' ("код " + $r.Code)
} catch {
    Fail ('исключение сценария: ' + $_.Exception.Message)
    Write-Output $_.ScriptStackTrace
} finally {
    Remove-Item Env:\DCS_FAKE_SET_LANGUAGE_ERROR -ErrorAction SilentlyContinue
    Stop-KitProcesses
    Start-Sleep -Milliseconds 300
    if ($script:Failed -gt 0) { Show-LanguageDiagnostics }
    if (-not $Keep) {
        try { if ($script:WorkRoot -and (Test-Path -LiteralPath $script:WorkRoot)) { Remove-Item -LiteralPath $script:WorkRoot -Recurse -Force -ErrorAction SilentlyContinue } } catch { }
    } else {
        Write-Output ('WorkRoot сохранён: ' + $script:WorkRoot)
    }
    Write-Output ''
    if ($script:Failed -eq 0) {
        Write-Output ('LANGUAGE RESULT: PASSED (' + $script:Passed + ' checks)')
        $script:ExitCode = 0
    } else {
        Write-Output ('LANGUAGE RESULT: FAILED (' + $script:Failed + ' failed, ' + $script:Passed + ' passed)')
        $script:ExitCode = 1
    }
}

exit $script:ExitCode
