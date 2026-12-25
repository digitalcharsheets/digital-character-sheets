#requires -Version 5.1
<#
.SYNOPSIS
  Реальный установленный app (rc.2): язык в окне параметров, немедленный
  setLanguage на настоящем агенте, persist после рестарта, --lang в CLI.

.DESCRIPTION
  Запускается на установленном приложении (`%LOCALAPPDATA%\DigitalCharsheets\app`,
  setup с PE rc.2 и data-ops language) после installer-smoke/ручной приёмки l2.
  Проверяет на РЕАЛЬНОМ агенте:
    * стартовый язык из seeded `desktop.json.language` (en/ru/auto → Windows);
    * селектор языка в окне параметров (IDC_SET_LANGUAGE), выбор English/Русский/
      «Системный» → `setLanguage` → немедленная перерисовка окна, `lang_`/меню/
      tooltip, `desktop.json.language`; сервер НЕ перезапускается (health/порт
      те же, в tray.log нет stop/restart после setLanguage);
    * persist после рестарта трея (desktop.json читается при старте);
    * CLI `--lang`/--version/--help/ошибки/GUI-конфликт на реальном
      desktop.json; `--shutdown --report-running --lang en` → 4.
  Ошибка/откат setLanguage проверяется на fake-kit (`win11-language.ps1`):
  реальный агент валиден и `invalid_language` можно получить только битым
  запросом. Интерактивный `--uninstall-data --lang en` (реальные MessageBox)
  проверяется отдельно/вручную; test-hook JSON не меняется.

  Скрипт меняет реальный профиль (desktop.json/данные), поэтому запускается на
  стенде после l2; в конце (если не -Keep) приложение/профиль можно прибрать
  вручную или `-Cleanup` (uninstall.exe /S + appdata clean).
#>
param(
    [string]$AppDir = '',
    [switch]$Keep,
    [switch]$Cleanup,
    [string]$Common = ''
)

$ErrorActionPreference = 'Stop'
$script:Passed = 0
$script:Failed = 0

$commonPath = if ($Common) { $Common } else { $c = Join-Path $PSScriptRoot 'win11-common.ps1'; if (Test-Path -LiteralPath $c) { $c } else { Join-Path $env:TEMP 'dcs-win11-stand\win11-common.ps1' } }
if (-not (Test-Path -LiteralPath $commonPath)) { throw 'Нет win11-common.ps1' }
. $commonPath

$script:WindowClass = 'DigitalCharsheets.Tray.Window'
$script:TestMessageName = 'DigitalCharsheets.Tray.TestCommand'
$script:MenuSettings = 1009
$script:IdSetAutostart = 3001
$script:IdSetLanguageLabel = 3018
$script:IdSetLanguage = 3019
$script:IdSetClose = 3017
$script:EnglishTitle = 'settings'
$script:RussianTitle = 'параметры'
$script:EnglishAutostart = 'Start when I sign in to Windows'
$script:RussianAutostart = 'Запускать при входе в Windows'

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
    # CB_SETCURSEL (0x014E) + WM_COMMAND CBN_SELCHANGE — тот же путь, что у клика.
    $null = [DcsTrayTest]::SendMessage($combo, 0x014E, [IntPtr]$Index, [IntPtr]::Zero)
    $wParam = [IntPtr](($script:IdSetLanguage) -bor (1 -shl 16))
    return [DcsTrayTest]::PostMessage($Dialog, 0x0111, $wParam, $combo)
}

function Click-DialogControl([IntPtr]$Dialog, [int]$ControlId) {
    $control = [DcsTrayTest]::GetDlgItem($Dialog, $ControlId)
    if ($control -eq [IntPtr]::Zero) { return $false }
    return [DcsTrayTest]::PostMessage($control, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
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

function Invoke-Cli([string[]]$Arguments = @(), [int]$TimeoutSec = 30) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = Join-Path $script:AppDir 'dcs-tray.exe'
    $psi.WorkingDirectory = $script:AppDir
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
    if (-not $finished) { try { $p.Kill() } catch { }; try { $null = $p.WaitForExit(2000) } catch { } }
    $stdout = ''; $stderr = ''
    try { $stdout = $outTask.Result } catch { }
    try { $stderr = $errTask.Result } catch { }
    $code = -998
    if (-not $finished) { $code = -999 } else { try { $code = [int]$p.ExitCode } catch { } }
    return [pscustomobject]@{ Code = $code; StdOut = $stdout; StdErr = $stderr }
}

function Read-Desktop {
    return (Read-JsonFile $script:DesktopJson)
}

function Wait-Language([IntPtr]$Dialog, [string]$TitlePart, [string]$AutostartPart, [int]$TimeoutSec = 15) {
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        $title = [DcsTrayTest]::WindowText($Dialog)
        $auto = Get-DialogText $Dialog $script:IdSetAutostart
        if ($title.IndexOf($TitlePart, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -and $auto.IndexOf($AutostartPart, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
        Start-Sleep -Milliseconds 150
    }
    return $false
}

function Open-Settings([int]$TrayPid, [int]$TimeoutSec = 25) {
    # Хук может прийти до того, как трей обработал state=running/ответ start
    # (health отвечает раньше, чем агент/трей успевают закрыть pending).
    # Поэтому повторяем Post-TrayMenu, пока окно не появится; пока pending
    # getSettings висит, повторные хуки игнорируются CanOpenSettings.
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        $dialog = Find-TopDialog -ProcessId $TrayPid -MustHaveControl $script:IdSetAutostart
        if ($dialog -ne [IntPtr]::Zero) { return $dialog }
        $null = Post-TrayMenu $script:MenuSettings
        Start-Sleep -Milliseconds 350
    }
    return [IntPtr]::Zero
}

function Get-Health {
    $launcher = Join-Path $script:DataDir 'launcher.json'
    if (-not (Test-Path -LiteralPath $launcher)) { return '' }
    $info = Read-JsonFile $launcher
    if ($null -eq $info -or -not $info.port) { return '' }
    try {
        $r = Invoke-WebRequest -Uri ('http://127.0.0.1:' + [int]$info.port + '/api/health') -UseBasicParsing -TimeoutSec 4 -Headers @{ Accept = 'application/json' }
        if ($r.StatusCode -eq 200) { return ('ok:' + [int]$info.port) }
    } catch { }
    return ''
}

function Show-LanguageDiagnostics {
    Write-Output ''
    Write-Output '--- diagnostics (real language) ---'
    foreach ($file in @($script:DesktopJson, $script:TrayLog)) {
        Write-Output ('### ' + $file)
        if (Test-Path -LiteralPath $file) { Get-Content -Encoding UTF8 -LiteralPath $file -Tail 50 -ErrorAction SilentlyContinue | ForEach-Object { Write-Output $_ } } else { Write-Output '(нет файла)' }
    }
}

$script:ExitCode = 1
$pushedApp = $false
try {
    if ($AppDir -eq '') { $AppDir = Join-Path $env:LOCALAPPDATA 'DigitalCharsheets\app' }
    $AppDir = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($AppDir))
    if (-not (Test-Path -LiteralPath $AppDir)) { throw "Нет установленного app: $AppDir" }
    $script:AppDir = $AppDir
    $script:KitDir = $AppDir
    foreach ($required in @('dcs-tray.exe', 'desktop-uninstall.mjs', 'runtime\node.exe', 'launcher.mjs')) {
        if (-not (Test-Path -LiteralPath (Join-Path $AppDir $required))) { throw "В установленном app нет $required ($AppDir); нужен setup с rc.2" }
    }
    $script:Root = Join-Path $env:LOCALAPPDATA 'DigitalCharsheets'
    $script:DesktopJson = Join-Path $script:Root 'desktop.json'
    $script:TrayLog = Join-Path $script:Root 'tray.log'
    $script:DataDir = Join-Path $script:Root 'data'

    Write-Output ('AppDir: ' + $AppDir)
    # Останавливаем возможный старый трей и чистим процессы из appDir.
    $null = Invoke-Cli @('--shutdown', '--report-running', '--app-dir', $AppDir) 60
    Start-Sleep -Milliseconds 800

    # firstRunSeen=true, чтобы не блокировал авто-диалог первого входа; seeded
    # язык сохраняем и проверяем как стартовый.
    $desk = Read-Desktop
    if ($null -eq $desk) { $desk = [pscustomobject]@{ version = 1; language = 'auto' } }
    $seededLang = 'auto'
    if ($null -ne $desk.language -and @('auto', 'en', 'ru') -contains [string]$desk.language) { $seededLang = [string]$desk.language }
    $desk | Add-Member -NotePropertyName firstRunSeen -NotePropertyValue $true -Force
    $desk | Add-Member -NotePropertyName version -NotePropertyValue 1 -Force
    $desk | Add-Member -NotePropertyName language -NotePropertyValue $seededLang -Force
    # Без BOM: Node JSON.parse в агенте не переваривает BOM (иначе desktop.json
    # был бы откварантинен как settings_corrupt).
    $utf8NoBom = New-Object System.Text.UTF8Encoding -ArgumentList $false
    [System.IO.File]::WriteAllText($script:DesktopJson, ($desk | ConvertTo-Json -Depth 6), $utf8NoBom)
    $expectedIndex = if ($seededLang -eq 'en') { 1 } elseif ($seededLang -eq 'ru') { 2 } else { 0 }
    $windowsRussian = ((Get-UICulture).Name -match '^ru')
    $expectEnglish = ($seededLang -eq 'en') -or (($seededLang -eq 'auto') -and -not $windowsRussian)
    Write-Output ('seeded_language=' + $seededLang + ' expect_english=' + $expectEnglish + ' windows_ru=' + $windowsRussian)

    Section 'Старт реального агента и стартовый язык из desktop.json'
    $env:DCS_TRAY_TEST_HOOK = '1'
    $tray = Start-Exe (Join-Path $AppDir 'dcs-tray.exe') @('--background')
    $trayPid = [int]$tray.Id
    $windowUp = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно трея'
    Check $windowUp 'окно трея создано' ''
    $running = Wait-Until -Condition { (Get-Health) -ne '' } -TimeoutSec 60 -IntervalMs 500 -What 'health'
    Check $running 'реальный сервер отвечает /api/health' ''
    $healthBefore = Get-Health
    $launcherBefore = Read-JsonFile (Join-Path $script:DataDir 'launcher.json')
    $portBefore = if ($null -ne $launcherBefore) { [int]$launcherBefore.port } else { 0 }

    $settings = Open-Settings $trayPid
    Check ($settings -ne [IntPtr]::Zero) 'окно параметров открылось (реальный агент)' ''
    if ($settings -ne [IntPtr]::Zero) {
        $title = [DcsTrayTest]::WindowText($settings)
        $autoText = Get-DialogText $settings $script:IdSetAutostart
        if ($expectEnglish) {
            Check ($title -match $script:EnglishTitle -and $autoText -match $script:EnglishAutostart) 'стартовый язык English (seeded desktop.json)' ("title=" + $title)
        } else {
            Check ($title -match $script:RussianTitle -and $autoText -match $script:RussianAutostart) 'стартовый язык русский (seeded desktop.json/Windows)' ("title=" + $title)
        }
        Check ((Get-ComboCount $settings $script:IdSetLanguage) -eq 3) 'селектор языка: 3 пункта' ''
        Check ((Get-ComboIndex $settings $script:IdSetLanguage) -eq $expectedIndex) 'селектор показывает seeded язык' ("index=" + (Get-ComboIndex $settings $script:IdSetLanguage) + " expected=" + $expectedIndex)

        Section 'setLanguage на реальном агенте: немедленно, без перезапуска сервера'
        $null = Select-LanguageIndex $settings 1
        $enShown = Wait-Language $settings $script:EnglishTitle $script:EnglishAutostart 20
        Check $enShown 'выбор English сразу перерисовал окно (реальный агент)' ''
        $statusEn = Get-DialogText $settings 3015
        Check ($statusEn -match 'Interface language changed') 'статус «Interface language changed»' ("status=" + $statusEn)
        Check ([string](Read-Desktop).language -eq 'en') 'desktop.json.language = en (реальный агент persisted)' ''
        $healthAfter = Get-Health
        $launcherAfter = Read-JsonFile (Join-Path $script:DataDir 'launcher.json')
        $portAfter = if ($null -ne $launcherAfter) { [int]$launcherAfter.port } else { 0 }
        Check ($healthAfter -ne '' -and $healthAfter -eq $healthBefore -and $portAfter -eq $portBefore) 'сервер не перезапускался (health/порт те же)' ("before=" + $healthBefore + " after=" + $healthAfter)
        $tail = Read-TextFile $script:TrayLog
        $langPos = $tail.LastIndexOf('язык применён')
        $cmdRestartAfter = $false
        if ($langPos -ge 0) {
            $after = $tail.Substring($langPos)
            $cmdRestartAfter = ($after -match 'команда агенту: (stop|restart)')
        }
        Check ($langPos -ge 0 -and -not $cmdRestartAfter) 'tray.log: язык применён, после него нет stop/restart' ''

        Section 'Русский и Системный (auto → RU Windows)'
        $null = Select-LanguageIndex $settings 2
        $ruShown = Wait-Language $settings $script:RussianTitle $script:RussianAutostart 20
        Check $ruShown 'выбор Русский сразу перерисовал окно' ''
        Check ([string](Read-Desktop).language -eq 'ru') 'desktop.json.language = ru' ''
        $null = Select-LanguageIndex $settings 0
        $autoShown = Wait-Language $settings $script:RussianTitle $script:RussianAutostart 20
        Check $autoShown 'выбор «Системный» на RU Windows → русский UI (auto)' ''
        Check ([string](Read-Desktop).language -eq 'auto') 'desktop.json.language = auto' ''

        Section 'Persist: English → рестарт → окно сразу English'
        $null = Select-LanguageIndex $settings 1
        $null = Wait-Language $settings $script:EnglishTitle $script:EnglishAutostart 20
        Check ((Click-DialogControl $settings $script:IdSetClose)) 'нажата «Закрыть»' ''
        $null = Wait-NoTopDialog -ProcessId $trayPid -MustHaveControl $script:IdSetAutostart -TimeoutSec 10
        $r = Invoke-Cli @('--shutdown', '--report-running', '--app-dir', $AppDir, '--lang', 'en') 60
        Check ($r.Code -eq 4) '--shutdown --report-running --lang en: код 4' ("код " + $r.Code + ", stderr=" + $r.StdErr.Trim())
        $exited = Wait-ProcessExit $tray 30
        Check $exited 'трей завершился' ''
        Check (Wait-NoKitProcesses 10) 'процессов из app нет' ''
    }

    $tray2 = Start-Exe (Join-Path $AppDir 'dcs-tray.exe') @('--background')
    $tray2Pid = [int]$tray2.Id
    $windowUp2 = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно трея 2'
    Check $windowUp2 'persist: трей запущен' ''
    $running2 = Wait-Until -Condition { (Get-Health) -ne '' } -TimeoutSec 60 -IntervalMs 500 -What 'health 2'
    Check $running2 'persist: сервер отвечает /api/health' ''
    $settings2 = Open-Settings $tray2Pid
    Check ($settings2 -ne [IntPtr]::Zero) 'persist: окно параметров открылось' ''
    if ($settings2 -ne [IntPtr]::Zero) {
        $title2 = [DcsTrayTest]::WindowText($settings2)
        Check ($title2 -match $script:EnglishTitle) 'persist: после рестарта окно сразу English (desktop.json=en)' ("title=" + $title2)
        Check ((Get-ComboIndex $settings2 $script:IdSetLanguage) -eq 1) 'persist: селектор = English' ''
        $null = Click-DialogControl $settings2 $script:IdSetClose
        $null = Wait-NoTopDialog -ProcessId $tray2Pid -MustHaveControl $script:IdSetAutostart -TimeoutSec 10
    }
    $r = Invoke-Cli @('--shutdown', '--report-running', '--app-dir', $AppDir) 60
    Check ($r.Code -eq 4) 'persist: --shutdown --report-running → 4' ("код " + $r.Code)
    $exited2 = Wait-ProcessExit $tray2 30
    Check $exited2 'persist: трей завершился' ''
    Check (Wait-NoKitProcesses 10) 'persist: процессов из app нет' ''

    Section 'CLI --lang на реальном desktop.json'
    $writeDesk = @{ version = 1; language = 'en'; firstRunSeen = $true } | ConvertTo-Json -Depth 4 -Compress
    [System.IO.File]::WriteAllText($script:DesktopJson, $writeDesk, $utf8NoBom)
    $r = Invoke-Cli @('--version') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'tray') 'desktop.json=en: --version → «tray»' ("out=" + $r.StdOut.Trim())
    $r = Invoke-Cli @('--version', '--lang', 'ru') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'трей') '--version --lang ru → «трей»' ("out=" + $r.StdOut.Trim())
    $r = Invoke-Cli @('--help', '--lang', 'en') 20
    Check ($r.Code -eq 0 -and $r.StdOut -match 'Usage:' -and $r.StdOut -match '--lang auto\|en\|ru') '--help --lang en: английский help' ''
    $r = Invoke-Cli @('--version', '--lang', 'de') 20
    Check ($r.Code -eq 64) '--lang de → 64' ("код " + $r.Code)
    $r = Invoke-Cli @('--lang', 'en') 20
    Check ($r.Code -eq 64 -and $r.StdErr -match 'only available for CLI modes') '--lang без CLI-режима → 64' ("код " + $r.Code)
} catch {
    Fail ('исключение сценария: ' + $_.Exception.Message)
    Write-Output $_.ScriptStackTrace
} finally {
    Remove-Item Env:\DCS_TRAY_TEST_HOOK -ErrorAction SilentlyContinue
    if ($script:KitDir) { Stop-KitProcesses }
    Start-Sleep -Milliseconds 300
    if ($script:Failed -gt 0) { Show-LanguageDiagnostics }
    if ($script:Cleanup) {
        try {
            $u = Join-Path $AppDir 'uninstall.exe'
            if (Test-Path -LiteralPath $u) { $p = Start-Process -FilePath $u -ArgumentList '/S' -PassThru; $null = $p.WaitForExit(120000); Start-Sleep -Seconds 2 }
        } catch { }
        try { $root = Join-Path $env:LOCALAPPDATA 'DigitalCharsheets'; if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue } } catch { }
    }
    Write-Output ''
    if ($script:Failed -eq 0) {
        Write-Output ('REAL LANGUAGE RESULT: PASSED (' + $script:Passed + ' checks)')
        $script:ExitCode = 0
    } else {
        Write-Output ('REAL LANGUAGE RESULT: FAILED (' + $script:Failed + ' failed, ' + $script:Passed + ' passed)')
        $script:ExitCode = 1
    }
}

exit $script:ExitCode
