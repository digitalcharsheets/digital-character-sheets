# -*- coding: utf-8 -*-
<#
─── LANDMARK: L2 WINDOWS INSTALLER SMOKE ─────────────────────────────────────
Windows-smoke установщика WINTRAY (этапы 5–6) на реальной Windows (CI
windows-latest или ручной прогон через win11-stand). Скрипт самодостаточен:
только встроенные cmdlet'ы PowerShell 5.1/7, WScript.Shell и node из
установленного приложения (для kit-smoke). Никаких npm-зависимостей.

Что проверяется по порядку:
  A. чистая тихая установка `/S`: файлы/версия/HKCU Uninstall, ярлыки «Пуск» и
     рабочего стола ведут в `dcs-tray.exe`, старого LAN-ярлыка нет, Startup по
     умолчанию отсутствует, старые ярлыки на `start.cmd`/`lan-access.cmd`
     заменены, `data/` не создан, приложение не запущено; kit-smoke;
  B. старая консольная версия (процесс `runtime\node.exe` из app): установщик
     возвращает 2, не убивает процесс и не меняет файлы/`data/` до Abort;
  C. обновление поверх установки (не запущено): `data/` (включая portable
     `app\data`), версия и ярлыки сохраняются;
  D. обновление поверх запущенного трея: `--shutdown --report-running --lang en` → 4;
     `/S` проходит без ручного закрытия, сервер возвращается в фоне, health
     200 и версия совпадают, `desktop.json` (порт/`firstRunSeen`), `app\data`,
     ярлык рабочего стола и Startup-ярлык `--background` сохранены;
  E. удаление при работающем трее: `uninstall.exe /S` останавливает трей и
     сервер, удаляет файлы приложения, ярлыки, реестр, `desktop.json` и
     `data-move.json`; `data/`, portable `app\data` и `backups/` остаются;
  F. переустановка, искусственные сбои: занятый файл приложения (rename не
     удался) и занятый `app.staging` — установка завершается ошибкой, старый
     app/`data/` целы, временных папок не остаётся; восстановление после
     обрыва (app.old с portable data);
  H. удаление данных через `dcs-tray.exe --uninstall-data` (test-hook env):
     keep (по умолчанию), cancel (код 2, ничего не удалено), delete-data,
     delete-backups, delete-data+delete-backups, финальный бэкап в папку
     (архив + .sha256, данные/бэкапы удалены), отсутствие данных → 0 без UI;
     `--remove-lan` без правила не поднимает UAC; `/S` не вызывает helper;
  G. тихая деинсталляция без запущенного приложения: `/S` сохраняет
     `data/`, portable `app\data` и `backups/` даже при выставленных
     test-hook env (helper не вызывается), удаляет app/ярлыки/реестр/
     `desktop.json`/`data-move.json`;
  L. язык установщика: seeding `desktop.json` (`{"version":1,"language":"ru"|"en"}`)
     на чистой `/S`-установке (`InstallerLanguage`=1049→ru, 1033→en; без
     сохранённого — системный), обновление с другим языком не меняет seeded
     файл, существующий `desktop.json` (`auto`) не перезаписывается, обновление
     без `desktop.json` его не создаёт, `/S`-удаление сохраняет данные и чистит
     HKCU (включая `InstallerLanguage`); `--lang en|ru` передаётся helper'ам
     (D/H);
  уборка: процессы из app останавливаются, app/ярлыки/реестр удаляются
     (если не задан `-KeepInstall`/`-KeepOnFailure`).

Запуск (Windows, из checkout):
  pwsh -NoProfile -File scripts/l2/installer-smoke.ps1 -LogDir smoke-logs
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\l2\installer-smoke.ps1

Параметры:
  -SetupPath FILE   setup.exe; иначе ищется portable-kits\**\dcs-*-win-x64-setup.exe
  -LogDir DIR       каталог логов (по умолчанию smoke-logs)
  -CheckoutRoot DIR корень checkout для scripts\kit-smoke.mjs (по умолчанию из $PSScriptRoot)
  -SkipKitSmoke     не запускать kit-smoke из установленного app
  -KeepInstall      не удалять app/ярлыки/реестр в конце (отладка/ручной осмотр)
  -KeepOnFailure    при ошибке оставить app/ярлыки/реестр для разбора

Коды выхода: 0 — все проверки прошли; 1 — ошибка/провал проверки.
#>
[CmdletBinding()]
param(
    [string]$SetupPath = '',
    [string]$LogDir = 'smoke-logs',
    [string]$CheckoutRoot = '',
    [switch]$SkipKitSmoke,
    [switch]$KeepInstall,
    [switch]$KeepOnFailure
)

Set-StrictMode -Off
$ErrorActionPreference = 'Stop'

$Utf8NoBom = New-Object -TypeName System.Text.UTF8Encoding -ArgumentList $false

function Write-TextFile([string]$Path, [string]$Text) {
    $parent = Split-Path -Parent $Path
    if ($parent -and -not (Test-Path -LiteralPath $parent)) {
        [void][System.IO.Directory]::CreateDirectory($parent)
    }
    [System.IO.File]::WriteAllText($Path, $Text, $Utf8NoBom)
}

function Append-Log([string]$Path, [string]$Line) {
    [System.IO.File]::AppendAllText($Path, ($Line + [Environment]::NewLine), $Utf8NoBom)
}

function Write-SmokeLog([string]$Message) {
    Write-Host $Message
    Append-Log $script:SmokeLog $Message
}

function Section([string]$Title) {
    Write-SmokeLog ''
    Write-SmokeLog ('== ' + $Title + ' ==')
}

function Assert-True {
    param([bool]$Condition, [string]$Message, [string]$Detail = '')
    if ($Condition) {
        Write-SmokeLog ('ok    ' + $Message)
        return
    }
    $suffix = ''
    if ($Detail) { $suffix = ' — ' + $Detail }
    Write-SmokeLog ('FAIL  ' + $Message + $suffix)
    throw ('FAIL: ' + $Message + $suffix)
}

function Assert-Equal {
    param($Actual, $Expected, [string]$Message)
    Assert-True ($Actual -eq $Expected) $Message ('получено: ' + [string]$Actual + ', ожидалось: ' + [string]$Expected)
}

# ── Пути установки и Windows ────────────────────────────────────────────────

if (-not $env:LOCALAPPDATA) { throw 'LOCALAPPDATA не задан' }
if (-not $env:TEMP) { throw 'TEMP не задан' }

[void][System.IO.Directory]::CreateDirectory($LogDir)
$LogDir = (Resolve-Path -LiteralPath $LogDir).Path
$script:SmokeLog = Join-Path $LogDir 'installer-smoke.log'
if (Test-Path -LiteralPath $script:SmokeLog) { Remove-Item -LiteralPath $script:SmokeLog -Force }
$script:Failed = $false

$script:RepoRoot = ''
if ($CheckoutRoot) {
    $script:RepoRoot = (Resolve-Path -LiteralPath $CheckoutRoot).Path
} else {
    $script:RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
}

$installRoot = Join-Path $env:LOCALAPPDATA 'DigitalCharsheets'
$app = Join-Path $installRoot 'app'
$data = Join-Path $installRoot 'data'
$backups = Join-Path $installRoot 'backups'
$desktopJson = Join-Path $installRoot 'desktop.json'
$dataMoveJson = Join-Path $installRoot 'data-move.json'
$appStaging = $app + '.staging'
$appOld = $app + '.old'
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Digital Character Sheets'
$desktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Digital Character Sheets.lnk'
$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Digital Character Sheets.lnk'
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\DigitalCharsheets'
$appKey = 'HKCU:\Software\DigitalCharsheets'
$trayExe = Join-Path $app 'dcs-tray.exe'
$nodeExe = Join-Path $app 'runtime\node.exe'

if (-not $SetupPath) {
    $found = @(Get-ChildItem -Path 'portable-kits' -Recurse -File -Filter 'dcs-*-win-x64-setup.exe' -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($found.Count -eq 0) {
        throw 'не найден setup.exe: передайте -SetupPath или положите portable-kits\**\dcs-*-win-x64-setup.exe рядом'
    }
    $SetupPath = $found[0].FullName
}
$SetupPath = (Resolve-Path -LiteralPath $SetupPath).Path
$setupFile = Get-Item -LiteralPath $SetupPath
$expectedVersion = $setupFile.BaseName -replace '^dcs-(.+)-win-x64-setup$', '$1'
if ($expectedVersion -eq $setupFile.BaseName) {
    throw ('имя setup.exe не в формате dcs-<version>-win-x64-setup.exe: ' + $setupFile.Name)
}

# ── Общие функции ───────────────────────────────────────────────────────────

function Get-AppProcesses {
    $prefix = $app.TrimEnd('\') + '\'
    return @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
            $_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)
        })
}

function Wait-Until {
    param([scriptblock]$Condition, [int]$TimeoutSec, [int]$IntervalMs = 400)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    do {
        try { if (& $Condition) { return $true } } catch { }
        Start-Sleep -Milliseconds $IntervalMs
    } while ((Get-Date) -lt $deadline)
    try { return [bool](& $Condition) } catch { return $false }
}

function Wait-NoAppProcesses([int]$TimeoutSec) {
    return Wait-Until { (@(Get-AppProcesses)).Count -eq 0 } $TimeoutSec 400
}

function Get-Health([int]$Port) {
    try {
        $response = Invoke-WebRequest -Uri ("http://127.0.0.1:$Port/api/health") -UseBasicParsing -TimeoutSec 4 -Headers @{ Accept = 'application/json' }
        if ($response.StatusCode -ne 200) { return $null }
        return ($response.Content | ConvertFrom-Json)
    } catch {
        return $null
    }
}

function Get-ServerVersion([int]$Port) {
    try {
        $response = Invoke-WebRequest -Uri ("http://127.0.0.1:$Port/api/version") -UseBasicParsing -TimeoutSec 6 -Headers @{ Accept = 'application/json' }
        if ($response.StatusCode -ne 200) { return $null }
        return (($response.Content | ConvertFrom-Json).version)
    } catch {
        return $null
    }
}

function Wait-Health([int]$Port, [int]$TimeoutSec) {
    return Wait-Until { $h = Get-Health $Port; return ($null -ne $h -and $h.status -eq 'ok') } $TimeoutSec 500
}

function Read-Shortcut([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    try {
        $shell = New-Object -ComObject WScript.Shell
        $link = $shell.CreateShortcut($Path)
        return [pscustomobject]@{
            TargetPath       = [string]$link.TargetPath
            Arguments        = [string]$link.Arguments
            WorkingDirectory = [string]$link.WorkingDirectory
        }
    } catch {
        return $null
    }
}

function New-Shortcut {
    param([string]$Path, [string]$Target, [string]$Arguments = '', [string]$WorkingDirectory = '')
    $parent = Split-Path -Parent $Path
    if ($parent -and -not (Test-Path -LiteralPath $parent)) {
        [void][System.IO.Directory]::CreateDirectory($parent)
    }
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($Path)
    $link.TargetPath = $Target
    $link.Arguments = $Arguments
    if ($WorkingDirectory) { $link.WorkingDirectory = $WorkingDirectory }
    $link.Save()
}

function Get-StartMenuLinks {
    if (-not (Test-Path -LiteralPath $startMenu -PathType Container)) { return @() }
    return @(Get-ChildItem -LiteralPath $startMenu -Filter '*.lnk' -File -ErrorAction SilentlyContinue)
}

function Get-TrayTree {
    $procs = @(Get-AppProcesses)
    $tray = @($procs | Where-Object { $_.Name -ieq 'dcs-tray.exe' })
    $agents = @($procs | Where-Object {
            $_.Name -ieq 'node.exe' -and $_.CommandLine -match '--desktop-agent\b' -and $_.CommandLine -match 'launcher\.mjs'
        })
    $servers = @($procs | Where-Object {
            $_.Name -ieq 'node.exe' -and $_.CommandLine -notmatch '--desktop-agent' -and $_.CommandLine -match 'start\.js'
        })
    $others = @($procs | Where-Object {
            $_.Name -ine 'dcs-tray.exe' -and $_.Name -ine 'node.exe'
        })
    return [pscustomobject]@{
        Tray    = $tray.Count
        Agents  = $agents.Count
        Servers = $servers.Count
        Others  = $others.Count
        Items   = $procs
    }
}

function Invoke-Cli([string]$Exe, [string]$ArgumentLine, [int]$TimeoutSec = 150) {
    $proc = Start-Process -FilePath $Exe -ArgumentList $ArgumentLine -PassThru -WindowStyle Hidden
    $finished = $proc.WaitForExit($TimeoutSec * 1000)
    if (-not $finished) {
        & taskkill /PID $proc.Id /T /F | Out-Null
        $null = $proc.WaitForExit(10000)
        throw ("helper не завершился за $TimeoutSec с: " + $Exe + ' ' + $ArgumentLine)
    }
    try { $proc.Refresh() } catch { }
    return $proc.ExitCode
}

function Invoke-Setup([string]$Path, [int]$TimeoutSec, [string]$LogFile, [string]$What) {
    $started = Get-Date
    $proc = Start-Process -FilePath $Path -ArgumentList '/S' -PassThru
    $finished = $proc.WaitForExit($TimeoutSec * 1000)
    $elapsed = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)
    if (-not $finished) {
        & taskkill /PID $proc.Id /T /F | Out-Null
        $null = $proc.WaitForExit(15000)
        Append-Log $LogFile ('what=' + $What)
        Append-Log $LogFile 'exit_code=timeout'
        Append-Log $LogFile ('elapsed_seconds=' + $elapsed)
        throw ("$What" + ': установщик не завершился за ' + $TimeoutSec + ' с (PID ' + $proc.Id + ')')
    }
    try { $proc.Refresh() } catch { }
    $code = $proc.ExitCode
    Append-Log $LogFile ('what=' + $What)
    Append-Log $LogFile ('setup=' + (Get-Item -LiteralPath $Path).Name)
    Append-Log $LogFile ('exit_code=' + $code)
    Append-Log $LogFile ('elapsed_seconds=' + $elapsed)
    Write-SmokeLog ('      setup /S [' + $What + '] -> exit ' + $code + ' (' + $elapsed + ' с)')
    return $code
}

function Get-FreePort {
    $listener = New-Object System.Net.Sockets.TcpListener -ArgumentList @([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $port = $listener.LocalEndpoint.Port
    $listener.Stop()
    return $port
}

# ── Проверки состояния установки ─────────────────────────────────────────────

function Assert-InstalledApp([string]$What) {
    $required = @(
        'server.js', 'start.js', 'launcher.mjs', 'desktop-agent.mjs',
        'desktop-ops.mjs', 'desktop-protocol.mjs', 'desktop-settings.mjs',
        'desktop-uninstall.mjs', 'runtime\node.exe', 'start.cmd', 'package.json', 'lan-access.cmd',
        'uninstall.exe', 'dcs-tray.exe', '.dcs-installed-files.txt'
    )
    $missing = @()
    foreach ($relative in $required) {
        if (-not (Test-Path -LiteralPath (Join-Path $app $relative) -PathType Leaf)) {
            $missing += $relative
        }
    }
    Assert-True ($missing.Count -eq 0) ($What + ': установлены обязательные файлы') ($missing -join ', ')
    $pkg = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $app 'package.json') | ConvertFrom-Json
    Assert-Equal $pkg.version $expectedVersion ($What + ': версия package.json совпадает с setup.exe')
    Assert-True (-not (Test-Path -LiteralPath $appStaging)) ($What + ': нет временной папки app.staging')
    Assert-True (-not (Test-Path -LiteralPath $appOld)) ($What + ': нет временной папки app.old')
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $app '.dcs-staging'))) ($What + ': нет временной папки .dcs-staging')
}

function Assert-UninstallEntry([string]$What) {
    Assert-True (Test-Path -LiteralPath $uninstallKey) ($What + ': есть запись HKCU Uninstall')
    $entry = Get-ItemProperty -LiteralPath $uninstallKey
    Assert-Equal $entry.DisplayName 'Digital Character Sheets' ($What + ': DisplayName')
    Assert-Equal $entry.DisplayVersion $expectedVersion ($What + ': DisplayVersion')
    Assert-True ([bool]$entry.Publisher) ($What + ': Publisher заполнен')
    Assert-Equal $entry.InstallLocation $app ($What + ': InstallLocation')
    Assert-True ($entry.UninstallString -like ("*" + $app + '\uninstall.exe*')) ($What + ': UninstallString') ([string]$entry.UninstallString)
    Assert-True ($entry.QuietUninstallString -like ("*" + $app + '\uninstall.exe* /S*')) ($What + ': QuietUninstallString') ([string]$entry.QuietUninstallString)
    Assert-True ($entry.DisplayIcon -like ("*" + $app + '\uninstall.exe*')) ($What + ': DisplayIcon') ([string]$entry.DisplayIcon)
    Assert-Equal $entry.NoModify 1 ($What + ': NoModify=1')
    Assert-Equal $entry.NoRepair 1 ($What + ': NoRepair=1')
}

function Assert-NoOldLanLinks([string]$What) {
    $links = @(Get-StartMenuLinks)
    foreach ($link in $links) {
        $shortcut = Read-Shortcut $link.FullName
        $target = ''
        if ($null -ne $shortcut) { $target = [string]$shortcut.TargetPath }
        Assert-True ($target -notmatch 'lan-access\.cmd$') ($What + ': в «Пуске» нет ярлыка на lan-access.cmd (' + $link.Name + ')') $target
        Assert-True ($target -notmatch 'start\.cmd$') ($What + ': в «Пуске» нет ярлыка на start.cmd (' + $link.Name + ')') $target
        Assert-True ($link.Name -notmatch 'LAN|локальной сети') ($What + ': в «Пуске» нет старого LAN-ярлыка (' + $link.Name + ')')
    }
}

function Assert-TrayShortcuts {
    param([string]$What, [bool]$ExpectDesktop, [bool]$ExpectStartup)
    $links = @(Get-StartMenuLinks)
    Assert-Equal $links.Count 1 ($What + ': в папке «Пуск» ровно один ярлык')
    $startShortcut = Read-Shortcut (Join-Path $startMenu 'Digital Character Sheets.lnk')
    $startTarget = ''
    if ($null -ne $startShortcut) { $startTarget = [string]$startShortcut.TargetPath }
    Assert-True ($null -ne $startShortcut -and $startTarget -eq $trayExe) ($What + ': ярлык «Пуск» ведёт в dcs-tray.exe') $startTarget
    Assert-NoOldLanLinks $What

    $desktop = Read-Shortcut $desktopLnk
    if ($ExpectDesktop) {
        $desktopTarget = ''
        if ($null -ne $desktop) { $desktopTarget = [string]$desktop.TargetPath }
        Assert-True ($null -ne $desktop -and $desktopTarget -eq $trayExe) ($What + ': ярлык рабочего стола ведёт в dcs-tray.exe') $desktopTarget
    } else {
        Assert-True ($null -eq $desktop) ($What + ': ярлыка рабочего стола нет (выбор сохранён)')
    }

    $startup = Read-Shortcut $startupLnk
    if ($ExpectStartup) {
        $startupTarget = ''
        $startupArgs = ''
        if ($null -ne $startup) {
            $startupTarget = [string]$startup.TargetPath
            $startupArgs = [string]$startup.Arguments
        }
        Assert-True ($null -ne $startup -and $startupTarget -eq $trayExe) ($What + ': Startup-ярлык ведёт в dcs-tray.exe') $startupTarget
        Assert-True ($startupArgs -match '(^|\s)--background(\s|$)') ($What + ': Startup-ярлык запускает --background') $startupArgs
    } else {
        Assert-True ($null -eq $startup) ($What + ': автозапуск выключен (Startup-ярлыка нет)')
    }
}

function Write-DataSentinel {
    [void][System.IO.Directory]::CreateDirectory($data)
    Write-TextFile (Join-Path $data 'smoke-keep.txt') 'keep me'
}

function Assert-DataKept([string]$What) {
    $sentinel = Join-Path $data 'smoke-keep.txt'
    Assert-True (Test-Path -LiteralPath $sentinel -PathType Leaf) ($What + ': data\smoke-keep.txt сохранён')
    Assert-Equal (Get-Content -Raw -Encoding UTF8 -LiteralPath $sentinel).Trim() 'keep me' ($What + ': содержимое data\smoke-keep.txt не изменилось')
}

function Write-PortableSentinel {
    [void][System.IO.Directory]::CreateDirectory((Join-Path $app 'data'))
    Write-TextFile (Join-Path $app 'data\portable-keep.txt') 'portable'
}

function Assert-PortableKept([string]$What) {
    $sentinel = Join-Path $app 'data\portable-keep.txt'
    Assert-True (Test-Path -LiteralPath $sentinel -PathType Leaf) ($What + ': portable app\data\portable-keep.txt сохранён')
    Assert-Equal (Get-Content -Raw -Encoding UTF8 -LiteralPath $sentinel).Trim() 'portable' ($What + ': содержимое portable app\data\portable-keep.txt не изменилось')
}

function Write-BackupsSentinel {
    [void][System.IO.Directory]::CreateDirectory($backups)
    Write-TextFile (Join-Path $backups 'smoke-backup-keep.txt') 'backup-keep'
}

function Assert-BackupsKept([string]$What) {
    $sentinel = Join-Path $backups 'smoke-backup-keep.txt'
    Assert-True (Test-Path -LiteralPath $sentinel -PathType Leaf) ($What + ': backups\smoke-backup-keep.txt сохранён')
    Assert-Equal (Get-Content -Raw -Encoding UTF8 -LiteralPath $sentinel).Trim() 'backup-keep' ($What + ': содержимое backups\smoke-backup-keep.txt не изменилось')
}

function Assert-BackupsGone([string]$What) {
    Assert-True (-not (Test-Path -LiteralPath $backups)) ($What + ': backups удалены')
}

function Write-DataMoveJournal {
    # A fake journal is written only when the app is stopped right before
    # uninstall; it checks that the uninstaller removes data-move.json.
    Write-TextFile $dataMoveJson '{"version":1,"state":"test","note":"smoke"}'
}

function Assert-DataMoveRemoved([string]$What) {
    Assert-True (-not (Test-Path -LiteralPath $dataMoveJson)) ($What + ': data-move.json удалён')
}

function Test-LanRulePresent {
    $out = & netsh advfirewall firewall show rule name="Digital Character Sheets (LAN)" 2>$null | Out-String
    # `netsh show` returns 1 when no rule matches; do not leak that into the
    # script/job exit code (RESULT: OK must end with exit 0).
    $global:LASTEXITCODE = 0
    return ($out -match 'Digital Character Sheets')
}

# Run `dcs-tray.exe --uninstall-data` directly with the C++ test hook env:
# DCS_TRAY_TEST_HOOK=1 + DCS_TRAY_TEST_UNINSTALL_CHOICES (+ optional backup dir).
# The helper still applies the same decisions and calls desktop-uninstall.mjs.
function Invoke-UninstallData {
    param([string]$Choices = 'keep', [string]$BackupDir = '', [string]$What = 'case', [string]$Lang = 'en')
    $outFile = Join-Path $LogDir ('uninstall-data-' + $What + '.json')
    $errFile = Join-Path $LogDir ('uninstall-data-' + $What + '.err')
    Remove-Item -LiteralPath $outFile, $errFile -Force -ErrorAction SilentlyContinue
    $prevHook = $env:DCS_TRAY_TEST_HOOK
    $prevChoices = $env:DCS_TRAY_TEST_UNINSTALL_CHOICES
    $prevDir = $env:DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR
    $env:DCS_TRAY_TEST_HOOK = '1'
    $env:DCS_TRAY_TEST_UNINSTALL_CHOICES = $Choices
    if ($BackupDir) { $env:DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR = $BackupDir } else { Remove-Item Env:DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR -ErrorAction SilentlyContinue }
    $stdout = ''
    $stderr = ''
    try {
        # .NET Process instead of Start-Process -Redirect...: Windows PowerShell
        # 5.1 does not expose ExitCode reliably for redirected Start-Process.
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $trayExe
        $psi.Arguments = '--uninstall-data --app-dir "' + $app + '" --lang ' + $Lang
        $psi.UseShellExecute = $false
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $psi.CreateNoWindow = $true
        $psi.WorkingDirectory = $app
        $proc = New-Object System.Diagnostics.Process
        $proc.StartInfo = $psi
        [void]$proc.Start()
        $outTask = $proc.StandardOutput.ReadToEndAsync()
        $errTask = $proc.StandardError.ReadToEndAsync()
        $finished = $proc.WaitForExit(120000)
        if (-not $finished) {
            try { $proc.Kill() } catch { }
            $null = $proc.WaitForExit(10000)
            throw ('--uninstall-data [' + $What + '] не завершился за 120 с')
        }
        $proc.WaitForExit()
        $code = $proc.ExitCode
        $stdout = [string]$outTask.Result
        $stderr = [string]$errTask.Result
        $stdout = $stdout.Trim()
        $stderr = $stderr.Trim()
    } finally {
        if ($null -ne $prevHook) { $env:DCS_TRAY_TEST_HOOK = $prevHook } else { Remove-Item Env:DCS_TRAY_TEST_HOOK -ErrorAction SilentlyContinue }
        if ($null -ne $prevChoices) { $env:DCS_TRAY_TEST_UNINSTALL_CHOICES = $prevChoices } else { Remove-Item Env:DCS_TRAY_TEST_UNINSTALL_CHOICES -ErrorAction SilentlyContinue }
        if ($null -ne $prevDir) { $env:DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR = $prevDir } else { Remove-Item Env:DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR -ErrorAction SilentlyContinue }
    }
    if ($stdout) { Write-TextFile $outFile $stdout }
    if ($stderr) { Write-TextFile $errFile $stderr }
    $json = $null
    if ($stdout) { try { $json = $stdout | ConvertFrom-Json } catch { } }
    Write-SmokeLog ('      --uninstall-data [' + $Choices + ', lang=' + $Lang + '] -> exit ' + $code + $(if ($stderr) { ' (stderr: ' + $stderr.Substring(0, [Math]::Min(200, $stderr.Length)) + ')' } else { '' }))
    return [pscustomobject]@{ ExitCode = $code; Stdout = $stdout; Stderr = $stderr; Json = $json }
}

function Assert-NoAppFiles([string]$What) {
    $left = @()
    foreach ($relative in @('server.js', 'start.js', 'launcher.mjs', 'desktop-agent.mjs', 'desktop-ops.mjs', 'desktop-protocol.mjs', 'desktop-settings.mjs', 'desktop-uninstall.mjs', 'runtime\node.exe', 'start.cmd', 'package.json', 'lan-access.cmd', 'uninstall.exe', 'dcs-tray.exe', '.dcs-installed-files.txt')) {
        if (Test-Path -LiteralPath (Join-Path $app $relative)) { $left += $relative }
    }
    Assert-True ($left.Count -eq 0) ($What + ': файлы приложения удалены') ($left -join ', ')
    if (Test-Path -LiteralPath $app) {
        $top = @(Get-ChildItem -LiteralPath $app -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
        $foreign = @($top | Where-Object { $_ -ne 'data' })
        Assert-True ($foreign.Count -eq 0) ($What + ': в папке приложения не осталось ничего, кроме data/') ($foreign -join ', ')
    }
}

function Read-DesktopConfig {
    if (-not (Test-Path -LiteralPath $desktopJson)) { return $null }
    try { return (Get-Content -Raw -Encoding UTF8 -LiteralPath $desktopJson | ConvertFrom-Json) } catch { return $null }
}

function Write-DesktopConfig([int]$Port) {
    Write-TextFile $desktopJson ('{"version":1,"port":' + $Port + ',"firstRunSeen":true}')
}

function Set-InstallerLanguage([int]$Lang) {
    if (-not (Test-Path -LiteralPath $appKey)) { New-Item -Path $appKey -Force | Out-Null }
    New-ItemProperty -LiteralPath $appKey -Name 'InstallerLanguage' -Value ([string]$Lang) -PropertyType String -Force |
        Out-Null
}

function Read-DesktopRaw {
    if (-not (Test-Path -LiteralPath $desktopJson)) { return $null }
    return (Get-Content -Raw -Encoding UTF8 -LiteralPath $desktopJson)
}

# Minimal seeded file, e.g. {"version":1,"language":"ru"} (no port/firstRunSeen).
function Assert-DesktopSeeded([string]$Expected, [string]$What) {
    $raw = Read-DesktopRaw
    Assert-True ($null -ne $raw) ($What + ': desktop.json создан')
    if ($null -eq $raw) { return }
    $expectedRaw = '{"version":1,"language":"' + $Expected + '"}'
    Assert-Equal $raw.Trim() $expectedRaw ($What + ': минимальный JSON version/language')
    $cfg = $null
    try { $cfg = $raw | ConvertFrom-Json } catch { }
    Assert-True ($null -ne $cfg -and $cfg.version -eq 1 -and $cfg.language -eq $Expected) ($What + ': language=' + $Expected)
}

# Any accepted seeded shape (used on a clean /S without a saved language: the
# system UI language decides ru/en, so both are valid).
function Assert-DesktopSeededShape([string]$What) {
    $raw = Read-DesktopRaw
    Assert-True ($null -ne $raw -and $raw.Trim() -match '^\{"version":1,"language":"(en|ru)"\}$') ($What + ': desktop.json — минимальный seeded JSON') ([string]$raw)
    $cfg = $null
    try { $cfg = $raw | ConvertFrom-Json } catch { }
    Assert-True ($null -ne $cfg -and $cfg.version -eq 1 -and @('en', 'ru') -contains [string]$cfg.language) ($What + ': language en/ru') ([string]$raw)
}

function Start-TrayAndWait([int]$Port, [string]$What) {
    Start-Process -FilePath $trayExe -ArgumentList '--background' | Out-Null
    $healthy = Wait-Health $Port 90
    Assert-True $healthy ($What + ': трей поднял сервер, /api/health = 200')
    $ready = Wait-Until {
        $tree = Get-TrayTree
        return ($tree.Tray -eq 1 -and $tree.Agents -eq 1 -and $tree.Servers -eq 1)
    } 30 400
    $tree = Get-TrayTree
    Assert-True $ready ($What + ': дерево процессов 1 трей + 1 агент + 1 сервер') ("tray=$($tree.Tray), agents=$($tree.Agents), servers=$($tree.Servers), others=$($tree.Others)")
}

function Assert-HealthAndVersion([int]$Port, [string]$What) {
    $health = Get-Health $Port
    Assert-True ($null -ne $health -and $health.status -eq 'ok') ($What + ': /api/health = 200, status=ok')
    Assert-Equal (Get-ServerVersion $Port) $expectedVersion ($What + ': /api/version совпадает с setup.exe')
}

function Assert-NoRunningApp([string]$What) {
    $procs = @(Get-AppProcesses)
    Assert-True ($procs.Count -eq 0) ($What + ': процессов из папки приложения нет') (($procs | ForEach-Object { $_.Name + '(' + $_.ProcessId + ')' }) -join ', ')
}

function Stop-AppProcesses {
    $procs = @(Get-AppProcesses)
    foreach ($proc in $procs) {
        try { Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue } catch { }
    }
    if ($procs.Count -gt 0) { Start-Sleep -Milliseconds 600 }
}

function Remove-InstallArtifacts {
    if (Test-Path -LiteralPath $trayExe) {
        try { Invoke-Cli $trayExe ('--shutdown --app-dir "' + $app + '"') 40 | Out-Null } catch { }
    }
    Stop-AppProcesses
    foreach ($path in @($installRoot, $startMenu, $desktopLnk, $startupLnk, $appStaging, $appOld)) {
        if (Test-Path -LiteralPath $path) {
            Remove-Item -LiteralPath $path -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    Remove-Item -Path $uninstallKey -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -Path $appKey -Recurse -Force -ErrorAction SilentlyContinue
}

function Start-SilentUninstall {
    param([string]$LogFile, [string]$What, [int]$TimeoutMin = 5)
    $uninstaller = Join-Path $app 'uninstall.exe'
    Assert-True (Test-Path -LiteralPath $uninstaller -PathType Leaf) ($What + ': есть uninstall.exe')
    $started = Get-Date
    Start-Process -FilePath $uninstaller -ArgumentList '/S' | Out-Null
    $deadline = (Get-Date).AddMinutes($TimeoutMin)
    $done = $false
    do {
        # app\data (portable) may keep the app folder itself; the application
        # files, shortcuts and registry entry must be gone.
        $payloadGone = (-not (Test-Path -LiteralPath (Join-Path $app 'dcs-tray.exe'))) -and (-not (Test-Path -LiteralPath (Join-Path $app 'uninstall.exe'))) -and (-not (Test-Path -LiteralPath (Join-Path $app '.dcs-installed-files.txt')))
        $metaGone = (-not (Test-Path -LiteralPath $desktopJson)) -and (-not (Test-Path -LiteralPath $dataMoveJson))
        $done = $payloadGone -and $metaGone -and (-not (Test-Path -LiteralPath $startMenu)) -and (-not (Test-Path -LiteralPath $desktopLnk)) -and (-not (Test-Path -LiteralPath $startupLnk)) -and (-not (Test-Path -LiteralPath $uninstallKey))
        if ($done) { break }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    $elapsed = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)
    Append-Log $LogFile ('what=' + $What)
    Append-Log $LogFile ('done=' + $done)
    Append-Log $LogFile ('elapsed_seconds=' + $elapsed)
    return $done
}

function Run-KitSmoke {
    $kitSmoke = Join-Path $script:RepoRoot 'scripts\kit-smoke.mjs'
    Assert-True (Test-Path -LiteralPath $kitSmoke -PathType Leaf) ('kit-smoke: найден ' + $kitSmoke)
    $logFile = Join-Path $LogDir 'kit-smoke-installer.log'
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $nodeExe $kitSmoke --app-dir $app --node $nodeExe 2>&1 |
            Tee-Object -FilePath $logFile |
            ForEach-Object { Write-Host $_ }
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
    Assert-Equal $code 0 'kit-smoke из установленного app прошёл'
}

function Save-InstalledListing {
    $listing = @(Get-ChildItem -LiteralPath $app -Recurse -Force -File -ErrorAction SilentlyContinue | ForEach-Object {
            $_.FullName.Substring($app.Length + 1) + ' ' + $_.Length
        })
    Write-TextFile (Join-Path $LogDir 'installed-files.txt') (($listing -join "`n") + "`n")
    return $listing.Count
}

function New-OldStyleShortcuts {
    New-Shortcut (Join-Path $startMenu 'Digital Character Sheets.lnk') (Join-Path $app 'start.cmd')
    New-Shortcut (Join-Path $startMenu 'Allow LAN access.lnk') (Join-Path $app 'lan-access.cmd')
    # WScript.Shell cannot save a Cyrillic .lnk name on a Windows UI with a
    # non-Russian ANSI code page (CI windows-latest is EN). The English LAN link
    # is always created and checked; on a Russian Windows both are created.
    try {
        New-Shortcut (Join-Path $startMenu 'Разрешить доступ из локальной сети.lnk') (Join-Path $app 'lan-access.cmd')
    } catch {
        Write-SmokeLog ('      note: старый RU LAN-ярлык не создан в этой локали (WScript.Shell: ' + $_.Exception.Message + ')')
    }
    New-Shortcut $desktopLnk (Join-Path $app 'start.cmd')
    New-Shortcut $startupLnk (Join-Path $app 'start.cmd') '--headless'
}

# ── Сценарий ─────────────────────────────────────────────────────────────────

try {
    Section 'Подготовка'
    Write-SmokeLog ('setup: ' + $SetupPath + ' (версия ' + $expectedVersion + ')')
    Write-SmokeLog ('app: ' + $app)
    Write-SmokeLog ('логи: ' + $LogDir)
    Assert-True ([System.Environment]::OSVersion.Platform -eq [System.PlatformID]::Win32NT) 'скрипт запущен на Windows'
    Remove-InstallArtifacts
    Assert-True (-not (Test-Path -LiteralPath $installRoot)) 'прошлая установка очищена перед прогоном'

    # ── A. Чистая тихая установка ───────────────────────────────────────────
    Section 'A. Чистая тихая установка /S'
    New-OldStyleShortcuts
    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-install.log') 'fresh install'
    Assert-Equal $code 0 'чистая установка /S завершилась с кодом 0'
    Assert-InstalledApp 'после /S'
    Assert-True (-not (Test-Path -LiteralPath $data)) 'после /S нет data/ (установщик не запускает приложение)'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $app 'data'))) 'после /S нет portable app\data'
    Assert-DesktopSeededShape 'после /S (чистая установка, язык системы)'
    Assert-TrayShortcuts 'после /S' $true $false
    Assert-UninstallEntry 'после /S'
    Assert-NoRunningApp 'после /S'
    $count = Save-InstalledListing
    Write-SmokeLog ('      установлено файлов: ' + $count)
    if (-not $SkipKitSmoke) { Run-KitSmoke }

    # ── B. Старая консольная версия блокирует обновление ───────────────────
    Section 'B. Старая консольная версия блокирует обновление (код 2)'
    Write-DataSentinel
    Write-PortableSentinel
    $idleJs = Join-Path $env:TEMP 'dcs-smoke-idle.js'
    Write-TextFile $idleJs 'setInterval(function () {}, 1000);'
    $dummy = Start-Process -FilePath $nodeExe -ArgumentList ('"' + $idleJs + '"') -PassThru -WindowStyle Hidden
    $alive = Wait-Until { return ($null -ne (Get-Process -Id $dummy.Id -ErrorAction SilentlyContinue)) } 15 300
    Assert-True $alive 'старый консольный процесс runtime\node.exe из app запущен'
    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-old-console.log') 'update with old console process'
    Assert-Equal $code 2 'старая консольная версия: установщик вернул 2 и прервался до удаления файлов'
    Assert-True ($null -ne (Get-Process -Id $dummy.Id -ErrorAction SilentlyContinue)) 'старый консольный процесс не убит'
    Assert-InstalledApp 'после аборта со старой консолью'
    Assert-DataKept 'после аборта со старой консолью'
    Assert-PortableKept 'после аборта со старой консолью'
    Assert-TrayShortcuts 'после аборта со старой консолью' $true $false
    Assert-UninstallEntry 'после аборта со старой консолью'
    Stop-Process -Id $dummy.Id -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $idleJs -Force -ErrorAction SilentlyContinue
    Assert-True (Wait-NoAppProcesses 15) 'процессов из app не осталось перед обновлением'

    # ── C. Обновление поверх установки (не запущено) ───────────────────────
    Section 'C. Обновление поверх установки (не запущено)'
    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-update.log') 'update over install'
    Assert-Equal $code 0 'обновление /S завершилось с кодом 0'
    Assert-InstalledApp 'после обновления'
    Assert-DataKept 'после обновления'
    Assert-PortableKept 'после обновления'
    Assert-TrayShortcuts 'после обновления' $true $false
    Assert-UninstallEntry 'после обновления'
    Assert-NoRunningApp 'после обновления (приложение не было запущено)'

    # ── D. Обновление поверх запущенного трея ──────────────────────────────
    Section 'D. Обновление поверх запущенного трея'
    $port = Get-FreePort
    Write-DesktopConfig $port
    New-Shortcut $startupLnk $trayExe '--background' $app
    Start-TrayAndWait $port 'перед обновлением'
    Assert-HealthAndVersion $port 'перед обновлением'
    Assert-DataKept 'перед обновлением'
    Assert-PortableKept 'перед обновлением'
    Assert-TrayShortcuts 'перед обновлением' $true $true

    $code = Invoke-Cli $trayExe ('--shutdown --report-running --app-dir "' + $app + '" --lang en') 150
    Assert-Equal $code 4 '--shutdown --report-running --lang en при работающем трее возвращает 4'
    Assert-True (Wait-NoAppProcesses 30) 'после --shutdown процессов из app нет'

    Start-TrayAndWait $port 'повторный запуск перед обновлением'
    Assert-HealthAndVersion $port 'повторный запуск перед обновлением'
    $beforeDesktop = Read-DesktopConfig
    Assert-True ($null -ne $beforeDesktop) 'desktop.json записан агентом до обновления'
    $beforePids = @((Get-AppProcesses) | ForEach-Object { $_.ProcessId })

    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-update-running.log') 'update over running tray'
    Assert-Equal $code 0 'обновление поверх запущенного трея завершилось с кодом 0 (без ручного закрытия)'
    Assert-InstalledApp 'после обновления поверх трея'
    Assert-DataKept 'после обновления поверх трея'
    Assert-PortableKept 'после обновления поверх трея'
    $afterDesktop = Read-DesktopConfig
    Assert-True ($null -ne $afterDesktop) 'desktop.json остался после обновления'
    Assert-Equal $afterDesktop.port $port 'desktop.json: порт сохранён'
    Assert-Equal $afterDesktop.firstRunSeen $true 'desktop.json: отметка первого входа сохранена'
    $healthy = Wait-Health $port 90
    Assert-True $healthy 'после обновления сервер снова отвечает /api/health 200'
    Assert-HealthAndVersion $port 'после обновления поверх трея'
    $tree = Get-TrayTree
    Assert-True ($tree.Tray -eq 1 -and $tree.Agents -eq 1 -and $tree.Servers -eq 1) 'после обновления трей/агент/сервер снова работают' ("tray=$($tree.Tray), agents=$($tree.Agents), servers=$($tree.Servers)")
    Assert-TrayShortcuts 'после обновления поверх трея' $true $true
    Assert-UninstallEntry 'после обновления поверх трея'
    $newPids = @((Get-AppProcesses) | ForEach-Object { $_.ProcessId })
    Assert-True (-not ($newPids | Where-Object { $beforePids -contains $_ })) 'после обновления дерево процессов перезапущено'
    Append-Log (Join-Path $LogDir 'installer-update-running.log') ('health_port=' + $port)
    Append-Log (Join-Path $LogDir 'installer-update-running.log') ('tray_tree=' + $tree.Tray + '/' + $tree.Agents + '/' + $tree.Servers)

    # ── E. Удаление при работающем трее ────────────────────────────────────
    Section 'E. Удаление при работающем трее'
    $runningPids = @((Get-AppProcesses) | ForEach-Object { $_.ProcessId })
    Assert-True ($runningPids.Count -ge 2) 'перед удалением трей и сервер запущены' ($runningPids -join ',')
    Write-BackupsSentinel
    Write-DataMoveJournal
    Assert-BackupsKept 'перед удалением при работающем трее'
    $done = Start-SilentUninstall -LogFile (Join-Path $LogDir 'installer-uninstall.log') -What 'uninstall while running'
    Assert-True $done 'деинсталлятор /S (при работающем трее) удалил app, ярлыки и запись реестра'
    Assert-NoAppFiles 'после удаления при работающем трее'
    Assert-True (-not (Test-Path -LiteralPath $startMenu)) 'после удаления нет папки «Пуск»'
    Assert-True (-not (Test-Path -LiteralPath $desktopLnk)) 'после удаления нет ярлыка рабочего стола'
    Assert-True (-not (Test-Path -LiteralPath $startupLnk)) 'после удаления нет Startup-ярлыка'
    Assert-True (-not (Test-Path -LiteralPath $uninstallKey)) 'после удаления нет записи HKCU Uninstall'
    Assert-True (-not (Test-Path -LiteralPath $appKey)) 'после удаления нет HKCU Software\DigitalCharsheets'
    Assert-True (-not (Test-Path -LiteralPath $desktopJson)) 'после удаления desktop.json удалён'
    Assert-DataMoveRemoved 'после удаления при работающем трее'
    Assert-DataKept 'после удаления при работающем трее'
    Assert-PortableKept 'после удаления при работающем трее'
    Assert-BackupsKept 'после удаления при работающем трее'
    Assert-True (-not (Test-Path -LiteralPath $appStaging)) 'после удаления нет app.staging'
    $pidsGone = Wait-Until {
        return (@($runningPids | Where-Object { $null -ne (Get-Process -Id $_ -ErrorAction SilentlyContinue) }).Count -eq 0)
    } 30 400
    Assert-True $pidsGone 'после удаления процессы трея/сервера завершены' ($runningPids -join ',')

    # ── F. Переустановка, сбои и восстановление ────────────────────────────
    Section 'F. Переустановка, откат при занятом файле/каталоге, восстановление после обрыва'
    if (Test-Path -LiteralPath $installRoot) { Remove-Item -LiteralPath $installRoot -Recurse -Force }
    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-reinstall.log') 'reinstall after uninstall'
    Assert-Equal $code 0 'переустановка /S после удаления завершилась с кодом 0'
    Assert-InstalledApp 'после переустановки'
    Assert-True (-not (Test-Path -LiteralPath $data)) 'после переустановки data/ отсутствует (чистый профиль)'
    Assert-TrayShortcuts 'после переустановки' $true $false
    Write-DataSentinel
    Write-PortableSentinel

    # F1. Занятый файл приложения: rename app → app.old не удаётся.
    $lock = [System.IO.File]::Open((Join-Path $app 'server.js'), [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    try {
        $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-rollback.log') 'update with locked app file'
    } finally {
        if ($lock) { $lock.Dispose() }
    }
    Assert-Equal $code 2 'занятый файл приложения: установка прервана (код 2)'
    Assert-InstalledApp 'после сбоя rename'
    Assert-DataKept 'после сбоя rename'
    Assert-PortableKept 'после сбоя rename'
    Assert-TrayShortcuts 'после сбоя rename' $true $false
    Assert-UninstallEntry 'после сбоя rename'
    Assert-NoRunningApp 'после сбоя rename'
    Assert-True (-not (Test-Path -LiteralPath $appOld)) 'после сбоя rename нет app.old'

    # F2. Занятый каталог staging: установка прерывается до касания app.
    [void][System.IO.Directory]::CreateDirectory($appStaging)
    $stagingLockFile = Join-Path $appStaging 'locked.txt'
    Write-TextFile $stagingLockFile 'locked'
    $stagingLock = [System.IO.File]::Open($stagingLockFile, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    try {
        $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-rollback.log') 'update with locked staging dir'
    } finally {
        if ($stagingLock) { $stagingLock.Dispose() }
    }
    Assert-Equal $code 2 'занятый app.staging: установка прервана (код 2)'
    # Запертый staging остался на месте (установщик не имел права его трогать);
    # убираем его после снятия блокировки и проверяем, что app не тронут.
    if (Test-Path -LiteralPath $appStaging) { Remove-Item -LiteralPath $appStaging -Recurse -Force }
    Assert-InstalledApp 'после сбоя staging (app не тронут)'
    Assert-DataKept 'после сбоя staging'
    Assert-PortableKept 'после сбоя staging'
    Assert-TrayShortcuts 'после сбоя staging' $true $false

    # F3. Обрыв обновления: старый app с portable data лежит в app.old,
    #     а в app — неполная новая копия без data. Установщик обязан вернуть
    #     старый app (с данными), а затем штатно обновиться.
    Rename-Item -LiteralPath $app -NewName 'app.old'
    [void][System.IO.Directory]::CreateDirectory($app)
    Copy-Item -LiteralPath (Join-Path $appOld 'launcher.mjs') -Destination (Join-Path $app 'launcher.mjs')
    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-recovery.log') 'update after interrupted swap'
    Assert-Equal $code 0 'восстановление после обрыва: установка завершилась с кодом 0'
    Assert-InstalledApp 'после восстановления'
    Assert-DataKept 'после восстановления'
    Assert-PortableKept 'после восстановления (portable data перенесены)'
    Assert-TrayShortcuts 'после восстановления' $true $false
    Assert-UninstallEntry 'после восстановления'
    Assert-NoRunningApp 'после восстановления'

    # ── H. Удаление данных через --uninstall-data (test-hook env) ───────────
    Section 'H. --uninstall-data: keep/delete/cancel/финальный бэкап, --remove-lan без правила'
    # H0. Прямой --inspect helper'а: цели и флаги. data/ и portable data есть,
    #     backups/ ещё нет.
    $inspectOut = & $nodeExe (Join-Path $app 'desktop-uninstall.mjs') --inspect --app-dir $app 2>$null
    $inspectCode = $LASTEXITCODE
    $inspectJson = $null
    try { $inspectJson = ($inspectOut | Out-String).Trim() | ConvertFrom-Json } catch { }
    Assert-Equal $inspectCode 0 'desktop-uninstall.mjs --inspect: exit 0'
    Assert-True ($null -ne $inspectJson -and $inspectJson.ok -eq $true -and $inspectJson.hasData -eq $true -and $inspectJson.hasBackups -eq $false) '--inspect: hasData=true, hasBackups=false' ([string]$inspectOut)
    $inspectPaths = @($inspectJson.dataDirs | ForEach-Object { [string]$_.path })
    Assert-True ($inspectPaths -contains $data -and $inspectPaths -contains (Join-Path $app 'data')) '--inspect: видит per-user data и portable app\data' ($inspectPaths -join '; ')

    # H1. cancel: код 2, ничего не удалено, stdout пуст.
    $r = Invoke-UninstallData -Choices 'cancel' -What 'cancel'
    Assert-Equal $r.ExitCode 2 '--uninstall-data cancel -> exit 2'
    Assert-True ([string]::IsNullOrWhiteSpace($r.Stdout)) '--uninstall-data cancel: stdout пуст'
    Assert-DataKept 'после cancel'
    Assert-PortableKept 'после cancel'
    Assert-True (-not (Test-Path -LiteralPath $backups)) 'после cancel backups не создан/не удалён'
    Assert-InstalledApp 'после cancel (файлы app целы)'

    # H2. keep (по умолчанию): данные и portable data целы, бэкапов нет.
    $r = Invoke-UninstallData -Choices 'keep' -What 'keep' -Lang 'ru'
    Assert-Equal $r.ExitCode 0 '--uninstall-data keep -> exit 0'
    Assert-True ($null -ne $r.Json -and $r.Json.ok -eq $true -and $r.Json.hasData -eq $true) 'keep: JSON ok и hasData=true'
    Assert-DataKept 'после keep'
    Assert-PortableKept 'после keep'

    # H3. delete-backups без delete-data: бэкапы удалены, данные целы.
    Write-BackupsSentinel
    $r = Invoke-UninstallData -Choices 'delete-backups' -What 'delete-backups'
    Assert-Equal $r.ExitCode 0 '--uninstall-data delete-backups -> exit 0'
    Assert-BackupsGone 'после delete-backups'
    Assert-DataKept 'после delete-backups'
    Assert-PortableKept 'после delete-backups (portable data не удалён)'
    Assert-True ($r.Json.ok -eq $true -and @($r.Json.deletedBackups).Count -ge 1) 'delete-backups: JSON сообщает об удалении backups'

    # H4. delete-data без delete-backups: данные и portable data удалены,
    #     бэкапы сохранены.
    Write-BackupsSentinel
    $r = Invoke-UninstallData -Choices 'delete-data' -What 'delete-data'
    Assert-Equal $r.ExitCode 0 '--uninstall-data delete-data -> exit 0'
    Assert-True (-not (Test-Path -LiteralPath $data)) 'после delete-data per-user data удалён'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $app 'data'))) 'после delete-data portable app\data удалён'
    Assert-BackupsKept 'после delete-data (бэкапы сохранены)'
    Assert-True ($r.Json.ok -eq $true -and @($r.Json.deletedData).Count -ge 2) 'delete-data: JSON сообщает об удалении обоих data-каталогов'
    Assert-InstalledApp 'после delete-data (файлы app целы)'

    # H5. delete-data + no-backup + delete-backups: всё удалено, финального
    #     бэкапа нет.
    Write-DataSentinel
    Write-PortableSentinel
    Write-BackupsSentinel
    $r = Invoke-UninstallData -Choices 'delete-data,no-backup,delete-backups' -What 'no-backup'
    Assert-Equal $r.ExitCode 0 '--uninstall-data delete-data,no-backup,delete-backups -> exit 0'
    Assert-True (-not (Test-Path -LiteralPath $data)) 'после no-backup data удалён'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $app 'data'))) 'после no-backup portable data удалён'
    Assert-BackupsGone 'после no-backup backups удалены'
    Assert-True ($r.Json.ok -eq $true -and $null -eq $r.Json.finalBackup) 'no-backup: финальный бэкап не создавался'

    # H6. Финальный бэкап: delete-data + backup + delete-backups → архивы и
    #     .sha256 в выбранной папке, data/portable/backups удалены.
    Write-DataSentinel
    Write-PortableSentinel
    Write-BackupsSentinel
    $finalBackupDir = Join-Path $LogDir 'final-backup'
    if (Test-Path -LiteralPath $finalBackupDir) { Remove-Item -LiteralPath $finalBackupDir -Recurse -Force }
    [void][System.IO.Directory]::CreateDirectory($finalBackupDir)
    $r = Invoke-UninstallData -Choices 'delete-data,backup,delete-backups' -BackupDir $finalBackupDir -What 'final-backup' -Lang 'ru'
    Assert-Equal $r.ExitCode 0 '--uninstall-data delete-data,backup,delete-backups -> exit 0'
    Assert-True (-not (Test-Path -LiteralPath $data)) 'после финального бэкапа data удалён'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $app 'data'))) 'после финального бэкапа portable data удалён'
    Assert-BackupsGone 'после финального бэкапа backups удалены'
    $archives = @(Get-ChildItem -LiteralPath $finalBackupDir -Filter 'dcs-backup-*.tar.gz' -File -ErrorAction SilentlyContinue)
    $sidecars = @(Get-ChildItem -LiteralPath $finalBackupDir -Filter 'dcs-backup-*.tar.gz.sha256' -File -ErrorAction SilentlyContinue)
    Assert-True ($archives.Count -ge 1) 'финальный бэкап: архив dcs-backup-*.tar.gz создан в выбранной папке' (($archives | ForEach-Object { $_.Name }) -join ', ')
    Assert-Equal $sidecars.Count $archives.Count 'финальный бэкап: у каждого архива есть sidecar .sha256'
    $archive = $archives[0]
    $sidecar = $sidecars | Where-Object { $_.Name -eq ($archive.Name + '.sha256') } | Select-Object -First 1
    Assert-True ($null -ne $sidecar) 'финальный бэкап: sidecar найден для первого архива'
    $sidecarHash = ((Get-Content -Raw -Encoding UTF8 -LiteralPath $sidecar.FullName).Trim() -split '\s+')[0]
    $actualHash = (Get-FileHash -LiteralPath $archive.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    Assert-Equal $actualHash $sidecarHash 'финальный бэкап: SHA-256 архива совпадает с sidecar'
    $tarCmd = Get-Command tar -ErrorAction SilentlyContinue
    if ($null -ne $tarCmd) {
        $tarList = & tar -tzf $archive.FullName 2>$null | Out-String
        Assert-True ($tarList -match 'smoke-keep\.txt' -or $tarList -match 'portable-keep\.txt') 'финальный бэкап: архив читается и содержит данные' ($tarList.Substring(0, [Math]::Min(200, $tarList.Length)))
    } else {
        Write-SmokeLog '      tar не найден: содержимое архива не проверялось (размер и SHA-256 проверены)'
    }
    Assert-True ($r.Json.ok -eq $true -and $null -ne $r.Json.finalBackup -and @($r.Json.finalBackups).Count -ge 1) 'финальный бэкап: JSON содержит finalBackup(s)'
    Assert-InstalledApp 'после финального бэкапа (файлы app целы)'

    # H7. Нет данных и бэкапов: helper выходит 0 без диалогов/удаления.
    $r = Invoke-UninstallData -Choices 'keep' -What 'no-data'
    Assert-Equal $r.ExitCode 0 '--uninstall-data без данных/бэкапов -> exit 0'
    Assert-True ($null -ne $r.Json -and $r.Json.hasData -eq $false -and $r.Json.hasBackups -eq $false) 'без данных/бэкапов: JSON hasData=false, hasBackups=false'

    # H8. --remove-lan без правила (--lang en, как из деинсталлятора): helper
    #     из копии (как $PLUGINSDIR) не поднимает UAC и выходит 0. Если правило
    #     уже есть (ручной Win11) — проверка пропускается, UAC-ветка вручную.
    if (Test-LanRulePresent) {
        Write-SmokeLog '      --remove-lan: правило LAN уже существует — проверка «без правила, без UAC» пропущена'
    } else {
        $helperDir = Join-Path $LogDir 'helper-copy'
        [void][System.IO.Directory]::CreateDirectory($helperDir)
        $helperCopy = Join-Path $helperDir 'dcs-tray.exe'
        Copy-Item -LiteralPath $trayExe -Destination $helperCopy -Force
        $started = Get-Date
        $p = Start-Process -FilePath $helperCopy -ArgumentList ('--remove-lan --app-dir "' + $app + '" --lang en') -PassThru -WindowStyle Hidden
        $finished = $p.WaitForExit(30000)
        if (-not $finished) { & taskkill /PID $p.Id /T /F | Out-Null; $null = $p.WaitForExit(5000) }
        $elapsed = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)
        Append-Log (Join-Path $LogDir 'installer-remove-lan.log') ('what=remove-lan no rule')
        Append-Log (Join-Path $LogDir 'installer-remove-lan.log') ('exit_code=' + $(if ($finished) { $p.ExitCode } else { 'timeout' }))
        Append-Log (Join-Path $LogDir 'installer-remove-lan.log') ('elapsed_seconds=' + $elapsed)
        Assert-True $finished '--remove-lan без правила завершился без UAC/зависания (до 30 с)'
        Assert-Equal $p.ExitCode 0 '--remove-lan без правила -> exit 0'
        Assert-True (-not (Test-LanRulePresent)) '--remove-lan без правила не создал правило'
    }

    # G. Тихая деинсталляция без запущенного приложения. Перед запуском
    #    выставляем test-hook env с delete-data,delete-backups: если бы /S
    #    ошибочно вызвал --uninstall-data, данные/бэкапы были бы удалены.
    Section 'G. Тихая деинсталляция (приложение не запущено)'
    Write-DataSentinel
    Write-PortableSentinel
    Write-BackupsSentinel
    Write-DataMoveJournal
    $prevHookG = $env:DCS_TRAY_TEST_HOOK
    $prevChoicesG = $env:DCS_TRAY_TEST_UNINSTALL_CHOICES
    $env:DCS_TRAY_TEST_HOOK = '1'
    $env:DCS_TRAY_TEST_UNINSTALL_CHOICES = 'delete-data,delete-backups'
    try {
        $done = Start-SilentUninstall -LogFile (Join-Path $LogDir 'installer-uninstall.log') -What 'uninstall while stopped'
    } finally {
        if ($null -ne $prevHookG) { $env:DCS_TRAY_TEST_HOOK = $prevHookG } else { Remove-Item Env:DCS_TRAY_TEST_HOOK -ErrorAction SilentlyContinue }
        if ($null -ne $prevChoicesG) { $env:DCS_TRAY_TEST_UNINSTALL_CHOICES = $prevChoicesG } else { Remove-Item Env:DCS_TRAY_TEST_UNINSTALL_CHOICES -ErrorAction SilentlyContinue }
    }
    Assert-True $done 'деинсталлятор /S (приложение не запущено) удалил app, ярлыки и запись реестра'
    Assert-NoAppFiles 'после тихой деинсталляции'
    Assert-True (-not (Test-Path -LiteralPath $startMenu)) 'после тихой деинсталляции нет папки «Пуск»'
    Assert-True (-not (Test-Path -LiteralPath $desktopLnk)) 'после тихой деинсталляции нет ярлыка рабочего стола'
    Assert-True (-not (Test-Path -LiteralPath $startupLnk)) 'после тихой деинсталляции нет Startup-ярлыка'
    Assert-True (-not (Test-Path -LiteralPath $uninstallKey)) 'после тихой деинсталляции нет записи HKCU Uninstall'
    Assert-True (-not (Test-Path -LiteralPath $desktopJson)) 'после тихой деинсталляции desktop.json удалён'
    Assert-DataMoveRemoved 'после тихой деинсталляции'
    Assert-DataKept 'после тихой деинсталляции (/S не вызывает --uninstall-data)'
    Assert-PortableKept 'после тихой деинсталляции (/S не вызывает --uninstall-data)'
    Assert-BackupsKept 'после тихой деинсталляции (/S не вызывает --uninstall-data)'
    Assert-NoRunningApp 'после тихой деинсталляции'

    # ── L. Язык установщика: seeding desktop.json и --lang ──────────────────
    Section 'L. Язык установщика: seeding desktop.json (ru/en/auto/update) и /S'
    # L1. Чистая /S с сохранённым InstallerLanguage=1049 → ru.
    Remove-InstallArtifacts
    Set-InstallerLanguage 1049
    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-lang-ru.log') 'clean install with InstallerLanguage=1049'
    Assert-Equal $code 0 'L1: чистая /S-установка с InstallerLanguage=1049 завершилась с кодом 0'
    Assert-InstalledApp 'L1 (чистая установка 1049)'
    Assert-DesktopSeeded 'ru' 'L1 (чистая /S, InstallerLanguage=1049)'
    Assert-Equal ([string](Get-ItemProperty -LiteralPath $appKey -Name 'InstallerLanguage').InstallerLanguage) '1049' 'L1: InstallerLanguage=1049 сохранён'
    Assert-True (-not (Test-Path -LiteralPath $data)) 'L1: чистая установка не создала data/'

    # L2. /S-обновление существующей установки с другим сохранённым языком:
    #     seeded desktop.json не меняется (обновление не пересевает язык).
    Set-InstallerLanguage 1033
    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-lang-update.log') 'update over seeded ru with InstallerLanguage=1033'
    Assert-Equal $code 0 'L2: /S-обновление с InstallerLanguage=1033 завершилось с кодом 0'
    Assert-InstalledApp 'L2 (обновление)'
    Assert-DesktopSeeded 'ru' 'L2 (обновление с 1033 не меняет seeded ru)'
    Assert-Equal ([string](Get-ItemProperty -LiteralPath $appKey -Name 'InstallerLanguage').InstallerLanguage) '1033' 'L2: InstallerLanguage=1033 сохранён'

    # L3. Существующий desktop.json (auto) при чистой установке не перезаписывается.
    Remove-InstallArtifacts
    Write-TextFile $desktopJson '{"version":1,"language":"auto"}'
    Set-InstallerLanguage 1049
    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-lang-existing.log') 'clean install over existing desktop.json auto'
    Assert-Equal $code 0 'L3: чистая /S-установка с существующим desktop.json завершилась с кодом 0'
    Assert-InstalledApp 'L3 (существующий desktop.json)'
    Assert-Equal (Read-DesktopRaw).Trim() '{"version":1,"language":"auto"}' 'L3: существующий desktop.json не перезаписан'

    # L4. Чистая /S с сохранённым InstallerLanguage=1033 → en.
    Remove-InstallArtifacts
    Set-InstallerLanguage 1033
    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-lang-en.log') 'clean install with InstallerLanguage=1033'
    Assert-Equal $code 0 'L4: чистая /S-установка с InstallerLanguage=1033 завершилась с кодом 0'
    Assert-InstalledApp 'L4 (чистая установка 1033)'
    Assert-DesktopSeeded 'en' 'L4 (чистая /S, InstallerLanguage=1033)'

    # L5. Обновление без desktop.json не создаёт его (seeding — только clean install).
    Remove-Item -LiteralPath $desktopJson -Force
    Set-InstallerLanguage 1049
    $code = Invoke-Setup $SetupPath 600 (Join-Path $LogDir 'installer-lang-no-desktop.log') 'update without desktop.json'
    Assert-Equal $code 0 'L5: /S-обновление без desktop.json завершилось с кодом 0'
    Assert-InstalledApp 'L5 (обновление без desktop.json)'
    Assert-True (-not (Test-Path -LiteralPath $desktopJson)) 'L5: /S-обновление без desktop.json не создало его'

    # L6. /S-удаление сохраняет данные и чистит HKCU (включая InstallerLanguage).
    Write-DataSentinel
    Write-PortableSentinel
    Write-BackupsSentinel
    Write-DataMoveJournal
    $done = Start-SilentUninstall -LogFile (Join-Path $LogDir 'installer-lang-uninstall.log') -What 'uninstall after language seeding'
    Assert-True $done 'L6: /S-удаление после seeding удалило app, ярлыки, реестр и метаданные'
    Assert-NoAppFiles 'L6'
    Assert-True (-not (Test-Path -LiteralPath $startMenu)) 'L6: нет папки «Пуск»'
    Assert-True (-not (Test-Path -LiteralPath $desktopLnk)) 'L6: нет ярлыка рабочего стола'
    Assert-True (-not (Test-Path -LiteralPath $startupLnk)) 'L6: нет Startup-ярлыка'
    Assert-True (-not (Test-Path -LiteralPath $uninstallKey)) 'L6: нет записи HKCU Uninstall'
    Assert-True (-not (Test-Path -LiteralPath $appKey)) 'L6: нет HKCU Software\DigitalCharsheets (включая InstallerLanguage)'
    Assert-True (-not (Test-Path -LiteralPath $desktopJson)) 'L6: desktop.json удалён'
    Assert-DataMoveRemoved 'L6'
    Assert-DataKept 'L6'
    Assert-PortableKept 'L6'
    Assert-BackupsKept 'L6'
    Assert-NoRunningApp 'L6'

    Section 'Итог'
    $global:LASTEXITCODE = 0
    Write-SmokeLog 'RESULT: OK'
} catch {
    $script:Failed = $true
    $global:LASTEXITCODE = 1
    Write-SmokeLog ('ERROR: ' + $_.Exception.Message)
    throw
} finally {
    try {
        if ($script:Failed -and $KeepOnFailure) {
            Write-Host 'cleanup: -KeepOnFailure — app/ярлыки/реестр оставлены для разбора, процессы остановлены'
            Stop-AppProcesses
        } elseif (-not $KeepInstall) {
            Remove-InstallArtifacts
            Remove-Item -LiteralPath (Join-Path $env:TEMP 'dcs-smoke-idle.js') -Force -ErrorAction SilentlyContinue
        } else {
            Write-Host 'cleanup: -KeepInstall — app/ярлыки/реестр оставлены'
            Stop-AppProcesses
        }
    } catch {
        Write-Host ('cleanup warning: ' + $_.Exception.Message)
    }
}
