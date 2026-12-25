#requires -Version 5.1
<#
.SYNOPSIS
  Windows-smoke трея dcs-tray.exe на фейковом kit (без Next/реального агента).

.DESCRIPTION
  Проверяет на живой Windows 11:
    * CLI: --version/--help/неизвестный аргумент/--app-dir/--shutdown (не запущен);
    * --shutdown при чужом «старом консольном» runtime\node.exe в папке kit → код 2;
    * отсутствие runtime\node.exe: --allow-lan → 3, --background-трей не падает,
      показывает ошибку и штатно закрывается по --shutdown;
    * обычный запуск: агент поднят скрыто, сервер running, open app маркер,
      нет консольного окна; второй экземпляр не создаёт второе дерево и
      открывает браузер; --background-второй экземпляр не открывает;
    * stop/restart/exit через тестовый хук (DCS_TRAY_TEST_HOOK=1): меню-действия
      идут тем же кодом, что и клики; после выхода нет процессов из kit;
    * --background: сервер поднимается без open; --shutdown → 0, stop+quit;
    * повторный запуск при остановленном сервере поднимает сервер и открывает;
    * `--shutdown --report-running`: 4 (трей был запущен), 2 (старый процесс),
      0 (не запущено); autostart-пункт меню (хук 1014) создаёт/удаляет
      Startup-ярлык `%APPDATA%\...\Startup\Digital Character Sheets.lnk`.

  Изоляция: LOCALAPPDATA, APPDATA (Startup-ярлык) и DCS_FAKE_STATE_DIR
  уводятся в %TEMP%\...\wintray-smoke, реальные данные/настройки приложения и
  Startup пользователя не трогаются; firewall не меняется (LAN-сценарий — в
  win11-lan.ps1). Убиваются только процессы, чей image path лежит в тестовой
  папке fake-kit.

  Запуск: проще через `bash scripts/wintray/tests/windows/run-win11-smoke.sh`
  (сам push-ит kit и win11-common.ps1). Вручную через win11-stand:
    win11-stand.sh push scripts/wintray/tests/windows/win11-common.ps1 `
      '%TEMP%\dcs-win11-stand\win11-common.ps1'
    win11-stand.sh exec -t 180 --file scripts/wintray/tests/windows/win11-smoke.ps1 `
      -KitZip '%TEMP%\dcs-win11-stand\fake-kit.zip'
#>
param(
    [string]$KitZip = '',
    [string]$KitDir = '',
    [string]$WorkRoot = '',
    [switch]$Keep,
    [switch]$SkipCli,
    [string]$Common = ''
)

$ErrorActionPreference = 'Stop'
$script:Passed = 0
$script:Failed = 0

# Общие функции — win11-common.ps1 (рядом со скриптом или в
# %TEMP%\dcs-win11-stand; оркестратор push-ит его; -Common — явный путь).
$commonPath = if ($Common) { $Common } else { $c = Join-Path $PSScriptRoot 'win11-common.ps1'; if (Test-Path -LiteralPath $c) { $c } else { Join-Path $env:TEMP 'dcs-win11-stand\win11-common.ps1' } }
if (-not (Test-Path -LiteralPath $commonPath)) { throw 'Нет win11-common.ps1: запустите через run-win11-smoke.sh или push-ните его в %TEMP%\dcs-win11-stand' }
. $commonPath

function Get-KitNames {
    return @(Get-KitProcesses | ForEach-Object { $_.Name })
}

function Get-TrayProcesses {
    return @(Get-KitProcesses | Where-Object { $_.Name -ieq 'dcs-tray.exe' })
}

function Get-NodeProcesses {
    return @(Get-KitProcesses | Where-Object { $_.Name -ieq 'node.exe' })
}

function Get-State {
    return (Read-JsonFile $script:StateJson)
}

function Test-State([string]$Expected) {
    $s = Get-State
    return ($null -ne $s -and $s.state -eq $Expected)
}

function Get-AgentPid {
    $raw = Read-TextFile $script:AgentPidFile
    if ([string]::IsNullOrWhiteSpace($raw)) { return 0 }
    try { return [int]$raw.Trim() } catch { return 0 }
}

function Get-ChildPid {
    $obj = Read-JsonFile $script:ChildPidFile
    if ($null -ne $obj -and $null -ne $obj.pid) { return [int]$obj.pid }
    return 0
}

function Get-CommandNames {
    return @(Read-JsonLines $script:CommandsLog | ForEach-Object { $_.cmd })
}

function Get-OpenTargets {
    return @(Read-JsonLines $script:OpenLog | ForEach-Object { $_.target })
}

# Собрать командную строку Windows из массива аргументов. Нужна для
# System.Diagnostics.ProcessStartInfo (в PS 5.1 нет ArgumentList).
function Wait-ProcessGone([int]$ProcessId, [int]$TimeoutSec = 10) {
    return (Wait-Until -Condition { -not (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) } -TimeoutSec $TimeoutSec -IntervalMs 150 -What 'процесс завершился')
}

# Запуск GUI-subsystem процесса через .NET Process: Start-Process -PassThru в
# Windows PowerShell 5.1 может не сохранить хэндл, и ExitCode читается как
# $null (который [int] превращает в 0). ProcessStartInfo даёт надёжный код.
function Start-Tray([string[]]$Arguments = @()) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = (Join-Path $script:KitDir 'dcs-tray.exe')
    $psi.WorkingDirectory = $script:KitDir
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    if ($Arguments.Count -gt 0) { $psi.Arguments = (Join-ProcessArguments $Arguments) }
    return [System.Diagnostics.Process]::Start($psi)
}

function Invoke-TrayCli([string[]]$Arguments = @(), [int]$TimeoutSec = 30, [string]$Label = 'cli') {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = (Join-Path $script:KitDir 'dcs-tray.exe')
    $psi.WorkingDirectory = $script:KitDir
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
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
    if (-not $finished) {
        $code = -999
    } else {
        try {
            $ec = $p.ExitCode
            if ($null -ne $ec) { $code = [int]$ec }
        } catch { }
    }
    return @{ ExitCode = $code; StdOut = $stdout; StdErr = $stderr; TimedOut = (-not $finished) }
}

$script:WindowClass = 'DigitalCharsheets.Tray.Window'
$script:TestMessageName = 'DigitalCharsheets.Tray.TestCommand'
$script:MenuStop = 1004
$script:MenuRestart = 1005
$script:MenuExit = 1013
$script:MenuAutostart = 1014

$script:ExitCode = 1
try {
    # --- подготовка рабочей папки и изоляции окружения ---------------------
    if ($WorkRoot -eq '') {
        $WorkRoot = Join-Path $env:TEMP 'dcs-win11-stand\wintray-smoke'
    }
    $WorkRoot = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($WorkRoot))
    $tempRoot = [System.IO.Path]::GetFullPath($env:TEMP)
    if (-not $WorkRoot.StartsWith($tempRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "WorkRoot должен находиться внутри %TEMP%: $WorkRoot"
    }
    $script:WorkRoot = $WorkRoot
    New-Item -ItemType Directory -Force -Path $WorkRoot | Out-Null

    if ($KitDir -eq '') {
        if ($KitZip -eq '') {
            $KitZip = Join-Path $env:TEMP 'dcs-win11-stand\fake-kit.zip'
        }
        $KitZip = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($KitZip))
        if (-not (Test-Path -LiteralPath $KitZip)) {
            throw "Нет архива kit: $KitZip (соберите и pushed: node scripts/wintray/tests/windows/prepare-fake-kit.mjs)"
        }
        if ($KitZip.StartsWith($WorkRoot + '\', [System.StringComparison]::OrdinalIgnoreCase) -or $KitZip -ieq $WorkRoot) {
            throw "KitZip не должен лежать внутри WorkRoot ($WorkRoot): архив удалится при очистке"
        }
        if (Test-Path -LiteralPath $WorkRoot) {
            Remove-Item -LiteralPath $WorkRoot -Recurse -Force -ErrorAction SilentlyContinue
        }
        New-Item -ItemType Directory -Force -Path $WorkRoot | Out-Null
        Expand-Archive -LiteralPath $KitZip -DestinationPath $WorkRoot -Force
        $KitDir = Join-Path $WorkRoot 'fake-kit'
    }
    $KitDir = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($KitDir))
    if (-not (Test-Path -LiteralPath $KitDir)) { throw "Нет папки kit: $KitDir" }
    $script:KitDir = $KitDir
    foreach ($required in @('dcs-tray.exe', 'launcher.mjs', 'runtime\node.exe', 'package.json')) {
        if (-not (Test-Path -LiteralPath (Join-Path $KitDir $required))) {
            throw "В kit нет $required ($KitDir)"
        }
    }
    $script:Version = '?'
    try {
        $pkg = Read-JsonFile (Join-Path $KitDir 'package.json')
        if ($null -ne $pkg -and $pkg.version) { $script:Version = [string]$pkg.version }
    } catch { }

    $script:LocalAppData = Join-Path $WorkRoot 'localappdata'
    $script:AppData = Join-Path $WorkRoot 'appdata'
    $script:StateDir = Join-Path $WorkRoot 'state'
    $script:StateJson = Join-Path $script:StateDir 'state.json'
    $script:AgentPidFile = Join-Path $script:StateDir 'agent.pid'
    $script:ChildPidFile = Join-Path $script:StateDir 'child.pid'
    $script:CommandsLog = Join-Path $script:StateDir 'commands.log'
    $script:OpenLog = Join-Path $script:StateDir 'open.log'
    $script:TrayLog = Join-Path $script:LocalAppData 'DigitalCharsheets\tray.log'
    $script:AgentLog = Join-Path $script:LocalAppData 'DigitalCharsheets\desktop-agent.log'
    New-Item -ItemType Directory -Force -Path $script:LocalAppData, $script:StateDir, $script:AppData | Out-Null

    # Изолируем LOCALAPPDATA (логи трея/агента), APPDATA (Startup-ярлык) и
    # маркеры фейкового агента от реального профиля; DCS_TRAY_TEST_HOOK
    # включает тестовое сообщение меню. Базовый сценарий: hasCredentials=true,
    # firstRunSeen=true — авто-диалог первого входа не показывается (он в
    # win11-firstrun.ps1).
    $env:LOCALAPPDATA = $script:LocalAppData
    $env:APPDATA = $script:AppData
    $env:DCS_FAKE_STATE_DIR = $script:StateDir
    $env:DCS_TRAY_TEST_HOOK = '1'
    $env:DCS_FAKE_PORT = '31100'
    Remove-Item Env:\DCS_FAKE_DEGRADE -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_START_ERROR -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_HAS_CREDENTIALS -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_FAKE_FIRST_RUN_UNSEEN -ErrorAction SilentlyContinue

    Write-Output ('Kit: ' + $KitDir + ' (version ' + $script:Version + ')')
    Write-Output ('WorkRoot: ' + $WorkRoot)
    Reset-RunState

    # --- 1. CLI: --version, --help, ошибки аргументов ----------------------
    if (-not $SkipCli) {
        Section 'CLI: --version/--help/ошибки аргументов'
        $r = Invoke-TrayCli @('--version') 30 'version'
        Check ($r.ExitCode -eq 0) '--version: код 0' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
        Check ($r.StdOut -match 'Digital Character Sheets' -and $r.StdOut -match [regex]::Escape($script:Version) -and $r.StdOut -match 'protocol 1') '--version: продукт, версия и protocol 1' ("stdout=" + $r.StdOut)

        $r = Invoke-TrayCli @('--help') 30 'help'
        $help = $r.StdOut
        Check ($r.ExitCode -eq 0) '--help: код 0' ("код " + $r.ExitCode)
        Check ($help -match '--shutdown' -and $help -match '--allow-lan' -and $help -match '--app-dir' -and $help -match 'DigitalCharsheets\.Tray\.Window' -and $help -match '--uninstall-data') '--help: режимы, --app-dir, --uninstall-data и класс окна' ''

        $r = Invoke-TrayCli @('--no-such-option') 30 'unknown'
        Check ($r.ExitCode -eq 64) '--no-such-option: код 64' ("код " + $r.ExitCode)

        $r = Invoke-TrayCli @('--shutdown', '--app-dir', 'relative\dir') 30 'badappdir'
        Check ($r.ExitCode -eq 64) '--shutdown с относительным --app-dir: код 64' ("код " + $r.ExitCode)

        $r = Invoke-TrayCli @('--shutdown', '--app-dir', $KitDir) 30 'shutdown-not-running'
        Check ($r.ExitCode -eq 0) '--shutdown при незапущенном трее: код 0' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
        $r = Invoke-TrayCli @('--shutdown', '--report-running', '--app-dir', $KitDir) 30 'shutdown-report-none'
        Check ($r.ExitCode -eq 0) '--shutdown --report-running при незапущенном трее: код 0' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
        $r = Invoke-TrayCli @('--report-running') 30 'report-without-shutdown'
        Check ($r.ExitCode -eq 64) '--report-running без --shutdown: код 64' ("код " + $r.ExitCode)
        # --remove-lan при отсутствии правила не elevation и не UAC: должен
        # быстро вернуть 0 (если правило есть от прошлых тестов — это не
        # базовая линия, и проверка ниже упадёт по таймауту ожидания UAC).
        $ruleBefore = Test-LanRule
        if (-not $ruleBefore) {
            $r = Invoke-TrayCli @('--remove-lan', '--app-dir', $KitDir) 20 'remove-lan-absent'
            Check ($r.ExitCode -eq 0) '--remove-lan без правила: код 0 без UAC' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
        } else {
            Write-Output 'SKIP  --remove-lan без правила: правило уже присутствует (не базовая линия)'
        }
    }

    # --- 2. --shutdown и «старая консольная версия» ------------------------
    Section '--shutdown: старый консольный runtime\node.exe → код 2'
    Reset-RunState
    $oldPsi = New-Object System.Diagnostics.ProcessStartInfo
    $oldPsi.FileName = (Join-Path $KitDir 'runtime\node.exe')
    $oldPsi.Arguments = '-e "setInterval(() => {}, 1000);"'
    $oldPsi.WorkingDirectory = $KitDir
    $oldPsi.UseShellExecute = $false
    $oldPsi.CreateNoWindow = $true
    $oldProc = [System.Diagnostics.Process]::Start($oldPsi)
    $oldPid = [int]$oldProc.Id
    $oldVisible = Wait-Until -Condition {
        $p = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $oldPid) -ErrorAction SilentlyContinue
        return ($null -ne $p -and $p.ExecutablePath -and $p.ExecutablePath.StartsWith($KitDir.TrimEnd('\') + '\', [System.StringComparison]::OrdinalIgnoreCase))
    } -TimeoutSec 8 -IntervalMs 150 -What 'старый node.exe'
    Check $oldVisible 'старый консольный runtime\node.exe запущен из папки kit' ''
    Start-Sleep -Milliseconds 500
    $r = Invoke-TrayCli @('--shutdown', '--app-dir', $KitDir) 40 'shutdown-old'
    Check ($r.ExitCode -eq 2) '--shutdown при старом runtime\node.exe: код 2' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
    Check ($r.StdErr -match 'старая консольная|old console') '--shutdown: в stderr причина про старую консольную версию' ("stderr=" + $r.StdErr)
    $r = Invoke-TrayCli @('--shutdown', '--report-running', '--app-dir', $KitDir) 40 'shutdown-old-report'
    Check ($r.ExitCode -eq 2) '--shutdown --report-running при старом runtime\node.exe: код 2' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
    $oldStill = Get-Process -Id $oldPid -ErrorAction SilentlyContinue
    Check ($null -ne $oldStill) '--shutdown не убивает старый процесс (только сообщает)' ''
    if ($null -ne $oldStill) { Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue }
    $null = Wait-ProcessGone $oldPid 8
    Start-Sleep -Milliseconds 300
    $r = Invoke-TrayCli @('--shutdown', '--app-dir', $KitDir) 30 'shutdown-clean'
    Check ($r.ExitCode -eq 0) '--shutdown без процессов и окна: код 0' ("код " + $r.ExitCode)
    $r = Invoke-TrayCli @('--shutdown', '--report-running', '--app-dir', $KitDir) 30 'shutdown-clean-report'
    Check ($r.ExitCode -eq 0) '--shutdown --report-running без процессов и окна: код 0' ("код " + $r.ExitCode)

    # --- 3. Нет runtime\node.exe: --allow-lan → 3, --background не падает ---
    Section 'Нет runtime\node.exe: --allow-lan → 3; --background-трей не падает'
    Reset-RunState
    $nodePath = Join-Path $KitDir 'runtime\node.exe'
    $nodeOff = $nodePath + '.off'
    Move-Item -LiteralPath $nodePath -Destination $nodeOff -Force
    $script:NodeRenamed = $true
    try {
        $r = Invoke-TrayCli @('--allow-lan', '--app-dir', $KitDir) 30 'lan-missing-node'
        Check ($r.ExitCode -eq 3) '--allow-lan без runtime\node.exe: код 3 (без UAC)' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)

        $trayBgMissing = Start-Tray @('--background')
        $trayBgMissingPid = [int]$trayBgMissing.Id
        $up = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 8 -IntervalMs 150 -What 'окно трея (без node)'
        Check $up 'трей с отсутствующим node.exe создаёт окно и не падает' ''
        Start-Sleep -Milliseconds 1500
        $alive = Get-Process -Id $trayBgMissingPid -ErrorAction SilentlyContinue
        Check ($null -ne $alive) 'трей с отсутствующим node.exe остаётся жив (иконка ошибки)' ''
        $trayLogText = Read-TextFile $script:TrayLog
        Check ($trayLogText -match 'agent_missing|runtime\\node\.exe') 'tray.log: зафиксирована причина agent_missing/node.exe' ("tail=" + $trayLogText.Substring([Math]::Max(0, $trayLogText.Length - 300)))
        $r = Invoke-TrayCli @('--shutdown', '--app-dir', $KitDir) 30 'shutdown-missing-node'
        Check ($r.ExitCode -eq 0) '--shutdown трея без агента: код 0' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
        $gone = Wait-ProcessGone $trayBgMissingPid 8
        Check $gone 'трей без агента завершился по --shutdown' ''
    } finally {
        if ($script:NodeRenamed) {
            if (Test-Path -LiteralPath $nodeOff) { Move-Item -LiteralPath $nodeOff -Destination $nodePath -Force }
            $script:NodeRenamed = $false
        }
    }
    $null = Wait-NoKitProcesses 8

    # --- 4. Обычный запуск, open app, второй экземпляр, stop/restart/exit ---
    Section 'Обычный запуск: агент скрыт, running, open app, второй экземпляр'
    Reset-RunState
    $tray = Start-Tray -Arguments @()
    $trayPid = [int]$tray.Id
    $windowUp = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно трея'
    Check $windowUp 'окно трея создано' ''
    $running = Wait-Until -Condition { Test-State 'running' } -TimeoutSec 20 -IntervalMs 200 -What 'состояние running'
    Check $running 'агент поднял «сервер» до running' ("state=" + (Read-TextFile $script:StateJson))
    $opened = Wait-Until -Condition { @(Get-OpenTargets).Count -ge 1 } -TimeoutSec 10 -IntervalMs 150 -What 'open app'
    Check $opened 'после running трей отправил open app' ("open.log=" + (Read-TextFile $script:OpenLog))
    $openTargets = @(Get-OpenTargets)
    Check ($openTargets.Count -ge 1 -and $openTargets[0] -eq 'app') 'open app: target=app' ("targets=" + ($openTargets -join ','))

    $proc = Get-Process -Id $trayPid -ErrorAction SilentlyContinue
    Check ($null -ne $proc) 'процесс трея жив' ''
    if ($null -ne $proc) {
        $proc.Refresh()
        $mainWindow = [int]$proc.MainWindowHandle
        Check ($mainWindow -eq 0) 'у трея нет видимого главного окна (только иконка)' ("MainWindowHandle=" + $mainWindow)
    }
    $state = Get-State
    $statePort = 0
    if ($null -ne $state) { $statePort = [int]$state.port }
    Check ($statePort -eq 31100) 'running: порт 31100' ("state=" + (Read-TextFile $script:StateJson))
    $agentPid1 = Get-AgentPid
    $childPid1 = Get-ChildPid
    Check ($agentPid1 -gt 0 -and (Get-Process -Id $agentPid1 -ErrorAction SilentlyContinue)) 'фейковый агент запущен (agent.pid)' ("pid=" + $agentPid1)
    Check ($childPid1 -gt 0 -and (Get-Process -Id $childPid1 -ErrorAction SilentlyContinue)) 'дочерний «сервер» запущен (child.pid)' ("pid=" + $childPid1)
    $cmdNames = @(Get-CommandNames)
    Check ($cmdNames -contains 'start') 'агенту отправлена команда start' ("commands=" + ($cmdNames -join ','))
    $kitNames = @(Get-KitNames)
    Check ((@($kitNames | Where-Object { $_ -ieq 'dcs-tray.exe' }).Count -eq 1) -and (@($kitNames | Where-Object { $_ -ieq 'node.exe' }).Count -eq 2)) 'дерево процессов: 1 трей + 2 node (агент и сервер)' ("names=" + ($kitNames -join ','))
    Check ((Read-TextFile $script:TrayLog) -match 'трей запущен' -and (Read-TextFile $script:TrayLog) -match 'браузер открыт') 'tray.log: запуск и открытие браузера' ''
    Check ((Read-TextFile $script:AgentLog) -match 'fake-agent') 'desktop-agent.log: stderr фейкового агента перенаправлен' ''

    Section 'Второй экземпляр: без второго дерева, открывает браузер'
    $beforeOpen = @(Get-OpenTargets).Count
    $r = Invoke-TrayCli -Arguments @() -TimeoutSec 20 -Label 'second-instance'
    Check ($r.ExitCode -eq 0) 'второй обычный экземпляр: код 0' ("код " + $r.ExitCode)
    $openedAgain = Wait-Until -Condition { @(Get-OpenTargets).Count -gt $beforeOpen } -TimeoutSec 8 -IntervalMs 150 -What 'повторный open'
    Check $openedAgain 'второй экземпляр попросил открыть браузер (open app)' ("open.log=" + (Read-TextFile $script:OpenLog))
    $trayCount = @(Get-TrayProcesses).Count
    Check ($trayCount -eq 1) 'после второго экземпляра трей один' ("tray PIDs=" + ((@(Get-TrayProcesses) | ForEach-Object { $_.ProcessId }) -join ','))
    Check ((Get-AgentPid) -eq $agentPid1 -and (Get-ChildPid) -eq $childPid1) 'второе дерево не создано (PID агента и сервера те же)' ''

    $openBeforeBgSecond = @(Get-OpenTargets).Count
    $r = Invoke-TrayCli @('--background') 20 'second-background'
    Check ($r.ExitCode -eq 0) 'второй экземпляр с --background: код 0' ("код " + $r.ExitCode)
    Start-Sleep -Milliseconds 900
    Check (@(Get-OpenTargets).Count -eq $openBeforeBgSecond) 'второй экземпляр с --background не открывает браузер' ''

    Section 'Тестовый хук: stop и restart (те же действия, что пункты меню)'
    $posted = Post-TrayMenu $script:MenuStop
    Check $posted 'PostMessage TestCommand(stop) доставлен' ''
    $stopped = Wait-Until -Condition { Test-State 'stopped' } -TimeoutSec 12 -IntervalMs 200 -What 'состояние stopped'
    Check $stopped 'stop: сервер остановлен (state=stopped)' ("state=" + (Read-TextFile $script:StateJson))
    $cmdNames = @(Get-CommandNames)
    Check ($cmdNames -contains 'stop') 'агенту отправлена команда stop' ("commands=" + ($cmdNames -join ','))
    $childAlive = $false
    if ($childPid1 -gt 0) { $childAlive = $null -ne (Get-Process -Id $childPid1 -ErrorAction SilentlyContinue) }
    Check (-not $childAlive) 'stop: дочерний «сервер» завершён' ("childPid=" + $childPid1)
    $trayAlive = $null -ne (Get-Process -Id $trayPid -ErrorAction SilentlyContinue)
    Check $trayAlive 'stop: трей остаётся жив с иконкой stopped' ''
    Start-Sleep -Milliseconds 400

    $posted = Post-TrayMenu $script:MenuRestart
    Check $posted 'PostMessage TestCommand(restart) доставлен' ''
    $restarted = Wait-Until -Condition {
        $s = Get-State
        $c = Get-ChildPid
        return ($null -ne $s -and $s.state -eq 'running' -and $c -gt 0 -and $c -ne $childPid1)
    } -TimeoutSec 20 -IntervalMs 200 -What 'restart → running с новым child'
    Check $restarted 'restart: сервер снова running с новым PID' ("state=" + (Read-TextFile $script:StateJson))
    $cmdNames = @(Get-CommandNames)
    Check ($cmdNames -contains 'restart') 'агенту отправлена команда restart' ("commands=" + ($cmdNames -join ','))
    $childPid2 = Get-ChildPid
    $openAfterRestart = @(Get-OpenTargets).Count
    Check ($openAfterRestart -eq $openBeforeBgSecond) 'restart не открывает браузер' ("open=" + $openAfterRestart + ", ожидалось " + $openBeforeBgSecond)
    Check ($trayAlive -and ($null -ne (Get-Process -Id $trayPid -ErrorAction SilentlyContinue))) 'restart: трей жив' ''
    Check ((@(Get-KitNames) | Where-Object { $_ -ieq 'node.exe' }).Count -eq 2) 'после restart: агент + новый сервер (2 node)' ''

    Section 'Автозапуск из меню (хук 1014): Startup-ярлык'
    $shortcutPath = Get-ShortcutPath
    Check (-not (Test-Path -LiteralPath $shortcutPath)) 'Startup-ярлыка до переключения нет' ("path=" + $shortcutPath)
    $posted = Post-TrayMenu $script:MenuAutostart
    Check $posted 'PostMessage TestCommand(autostart) доставлен' ''
    $on = Wait-Until -Condition { Test-Path -LiteralPath $shortcutPath } -TimeoutSec 8 -IntervalMs 150 -What 'Startup-ярлык'
    Check $on 'пункт меню создал Startup-ярлык' ("path=" + $shortcutPath)
    $info = Get-ShortcutInfo $shortcutPath
    Check ($null -ne $info) 'Startup-ярлык читается (WScript.Shell)' ''
    if ($null -ne $info) {
        Check ($info.TargetPath -ieq (Join-Path $KitDir 'dcs-tray.exe')) 'ярлык указывает на dcs-tray.exe' ("target=" + $info.TargetPath)
        Check ($info.Arguments -match '--background') 'ярлык запускает трей с --background' ("args=" + $info.Arguments)
    }
    $posted = Post-TrayMenu $script:MenuAutostart
    Check $posted 'повторный PostMessage TestCommand(autostart) доставлен' ''
    $off = Wait-Until -Condition { -not (Test-Path -LiteralPath $shortcutPath) } -TimeoutSec 8 -IntervalMs 150 -What 'ярлык удалён'
    Check $off 'повторный пункт меню удалил Startup-ярлык' ''

    Section 'Выход (пункт меню): stop → quit, без сирот'
    $posted = Post-TrayMenu $script:MenuExit
    Check $posted 'PostMessage TestCommand(exit) доставлен' ''
    $exited = Wait-ProcessExit $tray 25
    Check $exited 'трей завершился по Exit' ''
    $trayExit = Get-ProcExitCode $tray
    Check ($trayExit -eq 0) 'код выхода трея 0' ("код " + $trayExit)
    $clean = Wait-NoKitProcesses 8
    Check $clean 'после выхода нет процессов из kit (агент и сервер завершены)' ("names=" + ((@(Get-KitNames)) -join ','))
    $cmdNames = @(Get-CommandNames)
    $tail2 = @()
    if ($cmdNames.Count -ge 2) { $tail2 = @($cmdNames[$cmdNames.Count - 2], $cmdNames[$cmdNames.Count - 1]) }
    Check ($tail2.Count -eq 2 -and $tail2[0] -eq 'stop' -and $tail2[1] -eq 'quit') 'выход: агенту отправлены stop, затем quit' ("commands=" + ($cmdNames -join ','))
    Check ((Read-TextFile $script:TrayLog) -match 'трей завершает работу') 'tray.log: штатное завершение трея' ''

    # --- 5. --background и --shutdown --------------------------------------
    Section '--background: сервер без браузера; --shutdown → 0 (stop + quit)'
    Reset-RunState
    $trayBg = Start-Tray @('--background')
    $trayBgPid = [int]$trayBg.Id
    $bgRunning = Wait-Until -Condition { Test-State 'running' } -TimeoutSec 20 -IntervalMs 200 -What 'background running'
    Check $bgRunning '--background: сервер поднят до running' ("state=" + (Read-TextFile $script:StateJson))
    Start-Sleep -Milliseconds 1200
    Check (@(Get-OpenTargets).Count -eq 0) '--background: браузер не открывался (open.log пуст)' ("open.log=" + (Read-TextFile $script:OpenLog))
    $bgCmd = @(Get-CommandNames)
    Check ($bgCmd -contains 'start' -and ($bgCmd -notcontains 'open')) '--background: start без open' ("commands=" + ($bgCmd -join ','))
    Check ((Read-TextFile $script:TrayLog) -notmatch 'браузер открыт') 'tray.log: нет записи об открытии браузера' ''
    $bgChild = Get-ChildPid
    $r = Invoke-TrayCli @('--shutdown', '--report-running', '--app-dir', $KitDir) 60 'shutdown-running'
    Check ($r.ExitCode -eq 4) '--shutdown --report-running работающего трея: код 4 (трей был запущен)' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
    $bgExited = Wait-ProcessExit $trayBg 25
    Check $bgExited 'трей завершился после --shutdown' ''
    $bgExit = Get-ProcExitCode $trayBg
    Check ($bgExit -eq 0) 'код выхода трея после --shutdown: 0' ("код " + $bgExit)
    $clean = Wait-NoKitProcesses 8
    Check $clean '--shutdown: нет процессов из kit (сервер/агент/трей)' ''
    $bgCmd = @(Get-CommandNames)
    $bgTail = @()
    if ($bgCmd.Count -ge 2) { $bgTail = @($bgCmd[$bgCmd.Count - 2], $bgCmd[$bgCmd.Count - 1]) }
    Check ($bgTail.Count -eq 2 -and $bgTail[0] -eq 'stop' -and $bgTail[1] -eq 'quit') '--shutdown: stop, затем quit' ("commands=" + ($bgCmd -join ','))
    $r = Invoke-TrayCli @('--shutdown', '--app-dir', $KitDir) 20 'shutdown-again'
    Check ($r.ExitCode -eq 0) 'повторный --shutdown: код 0 (не запущено)' ("код " + $r.ExitCode)
    $bgDead = $false
    if ($bgChild -gt 0) { $bgDead = $null -eq (Get-Process -Id $bgChild -ErrorAction SilentlyContinue) }
    Check $bgDead 'дочерний «сервер» после --shutdown завершён' ("childPid=" + $bgChild)

    # --- 5b. --shutdown из runtime\node.exe (предок helper'а) ---------------
    # CI/Windows-smoke запускают helper из runtime\node.exe внутри appDir и ждут
    # его выхода. Такой node — предок helper'а, а не «старая консольная версия»:
    # --shutdown должен вернуть 0 (с --report-running → 4), а не 2. Отдельный
    # старый node (не предок) по-прежнему даёт 2 — см. раздел 2.
    Section '--shutdown из runtime\node.exe (предок helper): 0/4, не 2'
    $nodeExe = Join-Path $KitDir 'runtime\node.exe'
    $shutdownJs = "const {spawnSync}=require('child_process');const r=spawnSync(process.argv[1],process.argv.slice(2),{stdio:'ignore'});process.exit(r.status===null?1:r.status);"
    foreach ($case in @(
            @{ Flag = $false; Expected = 0; Label = '--shutdown' },
            @{ Flag = $true; Expected = 4; Label = '--shutdown --report-running' }
        )) {
        Reset-RunState
        $trayAnc = Start-Tray @('--background')
        $ancRunning = Wait-Until -Condition { Test-State 'running' } -TimeoutSec 20 -IntervalMs 200 -What 'ancestor running'
        Check $ancRunning ('ancestor: трей и сервер running (' + $case.Label + ')') ("state=" + (Read-TextFile $script:StateJson))
        $helperArgs = @('--shutdown')
        if ($case.Flag) { $helperArgs += '--report-running' }
        $helperArgs += @('--app-dir', $KitDir)
        $nodeArgs = @('-e', $shutdownJs, (Join-Path $KitDir 'dcs-tray.exe')) + $helperArgs
        $nodeRun = Invoke-Exe $nodeExe $nodeArgs 90
        Check ($nodeRun.ExitCode -eq $case.Expected) ($case.Label + ' из runtime\node.exe (предок helper): код ' + $case.Expected + ', не 2') ("код " + $nodeRun.ExitCode + ", stderr=" + $nodeRun.StdErr)
        $ancExited = Wait-ProcessExit $trayAnc 25
        Check $ancExited ('трей завершился после ' + $case.Label + ' (ancestor)') ''
        $ancClean = Wait-NoKitProcesses 8
        Check $ancClean ('после ' + $case.Label + ' (ancestor) нет процессов из kit') ''
    }

    # --- 6. Остановленный сервер + повторный запуск ------------------------
    Section 'Повторный запуск при stopped: поднимает сервер и открывает'
    Reset-RunState
    $tray2 = Start-Tray -Arguments @()
    $tray2Pid = [int]$tray2.Id
    $up2 = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -ne [IntPtr]::Zero } -TimeoutSec 10 -IntervalMs 150 -What 'окно трея 2'
    $run2 = Wait-Until -Condition { Test-State 'running' } -TimeoutSec 20 -IntervalMs 200 -What 'running 2'
    $open2 = Wait-Until -Condition { @(Get-OpenTargets).Count -ge 1 } -TimeoutSec 10 -IntervalMs 150 -What 'open 2'
    Check ($up2 -and $run2 -and $open2) 'первый запуск: running + open app' ''
    $null = Post-TrayMenu $script:MenuStop
    $stop2 = Wait-Until -Condition { Test-State 'stopped' } -TimeoutSec 12 -IntervalMs 200 -What 'stopped 2'
    Check $stop2 'сервер остановлен хуком stop' ''
    $openBefore = @(Get-OpenTargets).Count
    $r = Invoke-TrayCli -Arguments @() -TimeoutSec 25 -Label 'second-after-stop'
    Check ($r.ExitCode -eq 0) 'повторный запуск при stopped: код 0' ("код " + $r.ExitCode)
    $reStarted = Wait-Until -Condition { (Test-State 'running') -and (@(Get-OpenTargets).Count -gt $openBefore) } -TimeoutSec 20 -IntervalMs 200 -What 'running+open после второго запуска'
    Check $reStarted 'повторный запуск поднял сервер и открыл браузер' ("state=" + (Read-TextFile $script:StateJson))
    Check (($null -ne (Get-Process -Id $tray2Pid -ErrorAction SilentlyContinue)) -and (@(Get-TrayProcesses).Count -eq 1)) 'трей остался один и жив' ''
    $r = Invoke-TrayCli @('--shutdown', '--app-dir', $KitDir) 60 'shutdown-2'
    Check ($r.ExitCode -eq 0) '--shutdown после повторного запуска: код 0' ("код " + $r.ExitCode + ", stderr=" + $r.StdErr)
    $null = Wait-ProcessExit $tray2 25
    $clean = Wait-NoKitProcesses 8
    Check $clean 'после --shutdown нет процессов из kit' ''
} catch {
    Fail ('исключение сценария: ' + $_.Exception.Message)
    Write-Output $_.ScriptStackTrace
} finally {
    if ($null -ne (Get-Variable -Name NodeRenamed -Scope Script -ErrorAction SilentlyContinue) -and $script:NodeRenamed) {
        $nodePath = Join-Path $script:KitDir 'runtime\node.exe'
        $nodeOff = $nodePath + '.off'
        if (Test-Path -LiteralPath $nodeOff) {
            try { Move-Item -LiteralPath $nodeOff -Destination $nodePath -Force } catch { }
        }
    }
    # Прибираем только процессы из тестовой папки kit; реальные node.exe не трогаем.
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
        Write-Output ('SMOKE RESULT: PASSED (' + $script:Passed + ' checks)')
        $script:ExitCode = 0
    } else {
        Write-Output ('SMOKE RESULT: FAILED (' + $script:Failed + ' failed, ' + $script:Passed + ' passed)')
        $script:ExitCode = 1
    }
}

exit $script:ExitCode
