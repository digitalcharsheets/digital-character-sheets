#requires -Version 5.1
<#
.SYNOPSIS
  Windows-проверка этапа 10: `dcs-tray.exe --uninstall-data` и `--remove-lan`
  без UAC при отсутствии правила — на РЕАЛЬНОМ установленном kit.

.DESCRIPTION
  Запускается на уже установленном приложении (`%LOCALAPPDATA%\DigitalCharsheets\app`
  или -AppDir), в котором есть `dcs-tray.exe`, `desktop-uninstall.mjs` и
  `runtime\node.exe`. Сам установленный app не меняется: для трея и helper'а
  подменяются LOCALAPPDATA/APPDATA на изолированный WorkRoot, поэтому
  data/backups helper'а создаются/удаляются только внутри WorkRoot, а реальный
  профиль и установленные файлы не затрагиваются.

  Проверяет test-hook ветки (DCS_TRAY_TEST_HOOK=1 + DCS_TRAY_TEST_UNINSTALL_CHOICES):
    * `inspect` — JSON helper'а: hasData/hasBackups, пути и размеры;
    * `keep` (и отсутствие delete-токенов) — код 0, данные/бэкапы целы;
    * `cancel` — код 2, ничего не удалено;
    * `delete-data,no-backup` — данные удалены, бэкапы и соседний
      `.before-restore-*` целы;
    * `delete-backups` — бэкапы удалены, данные целы;
    * `delete-data,backup,delete-backups` + `DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR`
      — финальный архив создан в выбранной папке, данные/бэкапы удалены;
    * нет данных/бэкапов (delete-токены) — код 0 без диалогов;
    * `--remove-lan` при отсутствии правила — код 0 быстро, без UAC.
  Интерактивные MessageBox/folder picker (keep по умолчанию, удаление с
  финальным бэкапом, отмена) — ручной GUI-прогон; см. tests/windows/README.md.

  Запуск (нужен установленный app, стенд поднят):
    bash tools/win11-stand/win11-stand.sh up
    W=tools/win11-stand/win11-stand.sh
    $W push scripts/wintray/tests/windows/win11-common.ps1 '%TEMP%\dcs-win11-stand\win11-common.ps1'
    $W push scripts/wintray/tests/windows/win11-uninstall.ps1 '%TEMP%\dcs-win11-stand\win11-uninstall.ps1'
    $W exec -t 300 --file scripts/wintray/tests/windows/win11-uninstall.ps1
#>
param(
    [string]$AppDir = '',
    [string]$WorkRoot = '',
    [switch]$Keep,
    [string]$Common = ''
)

$ErrorActionPreference = 'Stop'
$script:Passed = 0
$script:Failed = 0

$commonPath = if ($Common) { $Common } else { $c = Join-Path $PSScriptRoot 'win11-common.ps1'; if (Test-Path -LiteralPath $c) { $c } else { Join-Path $env:TEMP 'dcs-win11-stand\win11-common.ps1' } }
if (-not (Test-Path -LiteralPath $commonPath)) { throw 'Нет win11-common.ps1: запустите через сценарий стенда или push-ните его в %TEMP%\dcs-win11-stand' }
. $commonPath

function Read-JsonText([string]$Text) {
    $trimmed = $Text.Trim()
    if ($trimmed -eq '') { return $null }
    try { return ($trimmed | ConvertFrom-Json) } catch { return $null }
}

function New-Fixture {
    if (Test-Path -LiteralPath $script:DataDir) { Remove-Item -LiteralPath $script:DataDir -Recurse -Force }
    if (Test-Path -LiteralPath $script:BackupDir) { Remove-Item -LiteralPath $script:BackupDir -Recurse -Force }
    New-Item -ItemType Directory -Force -Path (Join-Path $script:DataDir 'characters'), (Join-Path $script:DataDir 'logs'), $script:BackupDir |
        Out-Null
    Set-Content -LiteralPath (Join-Path $script:DataDir 'profile.json') -Value '{"fixture":"uninstall"}' -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $script:DataDir 'characters\hero.json') -Value '{"name":"hero"}' -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $script:DataDir 'logs\server.log') -Value 'fixture log' -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $script:BackupDir 'dcs-backup-old.tar.gz') -Value 'old backup fixture' -Encoding ASCII
    # Соседний .before-restore-* вне dataDir helper трогать не должен.
    $sibling = $script:BeforeRestoreSibling
    if (-not (Test-Path -LiteralPath $sibling)) {
        New-Item -ItemType Directory -Force -Path $sibling | Out-Null
        Set-Content -LiteralPath (Join-Path $sibling 'previous-data.txt') -Value 'keep me' -Encoding ASCII
    }
}

function Invoke-TrayUninstall([string]$Choices, [string]$BackupDir = '') {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = Join-Path $script:AppDir 'dcs-tray.exe'
    $psi.Arguments = '--uninstall-data --app-dir "' + $script:AppDir + '"'
    $psi.WorkingDirectory = $script:AppDir
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
    $psi.EnvironmentVariables['DCS_TRAY_TEST_HOOK'] = '1'
    if ($null -ne $Choices) { $psi.EnvironmentVariables['DCS_TRAY_TEST_UNINSTALL_CHOICES'] = $Choices } else { $psi.EnvironmentVariables.Remove('DCS_TRAY_TEST_UNINSTALL_CHOICES') }
    if ($BackupDir -ne '') { $psi.EnvironmentVariables['DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR'] = $BackupDir } else { $psi.EnvironmentVariables.Remove('DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR') }
    $psi.EnvironmentVariables.Remove('DCS_TRAY_TEST_UNINSTALL_AUTO')
    $p = New-Object System.Diagnostics.Process
    $p.StartInfo = $psi
    $null = $p.Start()
    $outTask = $p.StandardOutput.ReadToEndAsync()
    $errTask = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit(180000)) {
        try { $p.Kill() } catch { }
        throw 'dcs-tray.exe --uninstall-data не завершился за 180 с'
    }
    $out = $outTask.Result
    $err = $errTask.Result
    return [pscustomobject]@{ Code = $p.ExitCode; StdOut = $out; StdErr = $err; Json = (Read-JsonText $out) }
}

function Get-HelperInspect {
    $node = Join-Path $script:AppDir 'runtime\node.exe'
    $helper = Join-Path $script:AppDir 'desktop-uninstall.mjs'
    $errPath = $script:HelperErr
    $out = & $node $helper --inspect --app-dir $script:AppDir 2>$errPath
    $code = $LASTEXITCODE
    return [pscustomobject]@{ Code = $code; StdOut = ($out -join "`n"); Json = (Read-JsonText ($out -join "`n")); StdErr = (Read-TextFile $errPath) }
}

function Test-PathExists([string]$Path) { return (Test-Path -LiteralPath $Path) }

function Show-UninstallDiagnostics {
    Write-Output ''
    Write-Output '--- diagnostics (uninstall-data) ---'
    Write-Output ('AppDir: ' + $script:AppDir)
    foreach ($file in @($script:TrayLog, $script:HelperErr)) {
        if ([string]::IsNullOrWhiteSpace($file)) { continue }
        Write-Output ('### ' + $file)
        if (Test-Path -LiteralPath $file) { Get-Content -Encoding UTF8 -LiteralPath $file -Tail 60 | ForEach-Object { Write-Output $_ } } else { Write-Output '(нет файла)' }
    }
    Write-Output '### дерево WorkRoot'
    if (Test-Path -LiteralPath $script:WorkRoot) {
        Get-ChildItem -LiteralPath $script:WorkRoot -Recurse -Force -ErrorAction SilentlyContinue |
            Select-Object -First 60 |
            ForEach-Object { Write-Output ('  ' + $_.FullName) }
    }
}

$script:ExitCode = 1
$origLocal = $env:LOCALAPPDATA
$origAppData = $env:APPDATA
try {
    if ($AppDir -eq '') { $AppDir = Join-Path $env:LOCALAPPDATA 'DigitalCharsheets\app' }
    $AppDir = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($AppDir))
    if (-not (Test-Path -LiteralPath $AppDir)) { throw "Нет установленного app: $AppDir" }
    $script:AppDir = $AppDir
    foreach ($required in @('dcs-tray.exe', 'desktop-uninstall.mjs', 'runtime\node.exe', 'launcher.mjs', 'desktop-ops.mjs', 'desktop-settings.mjs')) {
        if (-not (Test-Path -LiteralPath (Join-Path $AppDir $required))) { throw "В установленном app нет $required ($AppDir); нужен kit этапа 10" }
    }
    if (Test-Path -LiteralPath (Join-Path $AppDir 'data')) {
        throw "В app есть portable data ($AppDir\\data): helper может включить его в цели; для изолированного теста нужен установленный (не portable) app"
    }

    if ($WorkRoot -eq '') { $WorkRoot = Join-Path $env:TEMP 'dcs-win11-stand\wintray-uninstall' }
    $WorkRoot = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($WorkRoot))
    $tempRoot = [System.IO.Path]::GetFullPath($env:TEMP)
    if (-not $WorkRoot.StartsWith($tempRoot, [System.StringComparison]::OrdinalIgnoreCase)) { throw "WorkRoot должен быть внутри %TEMP%: $WorkRoot" }
    $script:WorkRoot = $WorkRoot
    if (Test-Path -LiteralPath $WorkRoot) { Remove-Item -LiteralPath $WorkRoot -Recurse -Force -ErrorAction SilentlyContinue }
    New-Item -ItemType Directory -Force -Path $WorkRoot | Out-Null

    $script:IsoLocal = Join-Path $WorkRoot 'localappdata'
    $script:IsoAppData = Join-Path $WorkRoot 'appdata'
    $script:ProfileDir = Join-Path $script:IsoLocal 'DigitalCharsheets'
    $script:DataDir = Join-Path $script:ProfileDir 'data'
    $script:BackupDir = Join-Path $script:ProfileDir 'backups'
    $script:BeforeRestoreSibling = Join-Path $script:ProfileDir '.before-restore-20260101-000000'
    $script:FinalBackupDir = Join-Path $WorkRoot 'final-backup'
    $script:TrayLog = Join-Path $script:ProfileDir 'tray.log'
    $script:HelperErr = Join-Path $WorkRoot 'helper-stderr.log'
    New-Item -ItemType Directory -Force -Path $script:IsoLocal, $script:IsoAppData, $script:ProfileDir | Out-Null

    # Изолируем профиль для всех дочерних процессов (трей, helper, node).
    # DCS_DATA_DIR/DCS_BACKUP_DIR и тестовые env мог оставить другой сценарий —
    # они не должны уводить helper от изолированных путей по умолчанию.
    foreach ($name in @('DCS_DATA_DIR', 'DCS_BACKUP_DIR', 'DCS_TRAY_TEST_RESTORE_PATH', 'DCS_TRAY_TEST_MOVE_TARGET', 'DCS_TRAY_TEST_UNINSTALL_AUTO')) {
        Remove-Item -Path ('Env:' + $name) -ErrorAction SilentlyContinue
    }
    $env:LOCALAPPDATA = $script:IsoLocal
    $env:APPDATA = $script:IsoAppData
    Write-Output ('Kit: ' + $AppDir)
    Write-Output ('WorkRoot: ' + $WorkRoot)

    Section 'helper --inspect напрямую (реальный desktop-uninstall.mjs)'
    New-Fixture
    $direct = Get-HelperInspect
    Check ($direct.Code -eq 0) 'helper --inspect: код 0' ("код " + $direct.Code + ", stderr=" + $direct.StdErr)
    Check ($null -ne $direct.Json -and $direct.Json.ok -eq $true) 'helper --inspect: ok=true и JSON' ("stdout=" + $direct.StdOut)
    if ($null -ne $direct.Json) {
        $directData = @($direct.Json.dataDirs)
        $directBackups = @($direct.Json.backupDirs)
        Check ($direct.Json.hasData -eq $true -and $direct.Json.hasBackups -eq $true) 'helper --inspect: hasData/hasBackups=true' ''
        Check ((@($directData | ForEach-Object { [string]$_.path })) -contains $script:DataDir) 'helper --inspect: dataDir указывает в изолированный профиль' (($directData | ForEach-Object { $_.path }) -join '; ')
        Check ((@($directBackups | ForEach-Object { [string]$_.path })) -contains $script:BackupDir) 'helper --inspect: backupDir указывает в изолированный профиль' (($directBackups | ForEach-Object { $_.path }) -join '; ')
    }
    Check ((Test-PathExists (Join-Path $script:DataDir 'profile.json')) -and (Test-PathExists (Join-Path $script:BackupDir 'dcs-backup-old.tar.gz'))) 'helper --inspect ничего не удалил' ''

    Section 'tray --uninstall-data: inspect / keep / cancel (test env)'
    $r = Invoke-TrayUninstall 'inspect'
    Check ($r.Code -eq 0) 'inspect: код 0' ("код " + $r.Code + ", stderr=" + $r.StdErr)
    Check ($null -ne $r.Json -and $r.Json.ok -eq $true -and $r.Json.hasData -eq $true -and $r.Json.hasBackups -eq $true) 'inspect: JSON helper: hasData/hasBackups=true' ("stdout=" + $r.StdOut)
    Check ($r.StdErr.Trim() -eq '') 'inspect: stderr пуст' ("stderr=" + $r.StdErr)

    $r = Invoke-TrayUninstall 'keep'
    Check ($r.Code -eq 0) 'keep: код 0 (не отмена)' ("код " + $r.Code + ", stderr=" + $r.StdErr)
    Check ($null -ne $r.Json -and $r.Json.ok -eq $true) 'keep: stdout содержит JSON helper' ("stdout=" + $r.StdOut)
    Check ((Test-PathExists (Join-Path $script:DataDir 'profile.json')) -and (Test-PathExists (Join-Path $script:BackupDir 'dcs-backup-old.tar.gz'))) 'keep: данные и бэкапы целы' ''

    $r = Invoke-TrayUninstall 'cancel'
    Check ($r.Code -eq 2) 'cancel: код 2' ("код " + $r.Code + ", stderr=" + $r.StdErr)
    Check ((Test-PathExists (Join-Path $script:DataDir 'profile.json')) -and (Test-PathExists (Join-Path $script:BackupDir 'dcs-backup-old.tar.gz')) -and (Test-PathExists (Join-Path $script:BeforeRestoreSibling 'previous-data.txt'))) 'cancel: ничего не удалено (data/backups/.before-restore целы)' ''

    Section 'tray --uninstall-data: delete-data без бэкапа (бэкапы остаются)'
    $r = Invoke-TrayUninstall 'delete-data,no-backup'
    Check ($r.Code -eq 0) 'delete-data,no-backup: код 0' ("код " + $r.Code + ", stderr=" + $r.StdErr)
    Check ($null -ne $r.Json -and $r.Json.ok -eq $true) 'delete-data,no-backup: JSON ok' ("stdout=" + $r.StdOut)
    Check (-not (Test-PathExists $script:DataDir)) 'delete-data: папка данных удалена' ''
    Check (Test-PathExists (Join-Path $script:BackupDir 'dcs-backup-old.tar.gz')) 'no-backup: бэкапы сохранены' ''
    Check (Test-PathExists (Join-Path $script:BeforeRestoreSibling 'previous-data.txt')) 'delete-data: соседний .before-restore-* не тронут' ''
    if ($null -ne $r.Json) {
        Check (@($r.Json.deletedData).Count -ge 1 -and (@($r.Json.keptBackups) -contains $script:BackupDir)) 'delete-data,no-backup: JSON deletedData/keptBackups' ("json=" + $r.StdOut)
        Check ($null -eq $r.Json.finalBackup -and @($r.Json.finalBackups).Count -eq 0) 'no-backup: финальный бэкап не создавался' ("json=" + $r.StdOut)
    }

    Section 'tray --uninstall-data: delete-backups (данные остаются)'
    New-Fixture
    $r = Invoke-TrayUninstall 'delete-backups'
    Check ($r.Code -eq 0) 'delete-backups: код 0' ("код " + $r.Code + ", stderr=" + $r.StdErr)
    Check ($null -ne $r.Json -and $r.Json.ok -eq $true) 'delete-backups: JSON ok' ("stdout=" + $r.StdOut)
    Check (-not (Test-PathExists $script:BackupDir)) 'delete-backups: папка бэкапов удалена' ''
    Check (Test-PathExists (Join-Path $script:DataDir 'profile.json')) 'delete-backups: данные сохранены' ''
    Check (Test-PathExists (Join-Path $script:BeforeRestoreSibling 'previous-data.txt')) 'delete-backups: соседний .before-restore-* не тронут' ''
    if ($null -ne $r.Json) {
        Check (@($r.Json.deletedBackups).Count -ge 1 -and (@($r.Json.keptData) -contains $script:DataDir)) 'delete-backups: JSON deletedBackups/keptData' ("json=" + $r.StdOut)
    }

    Section 'tray --uninstall-data: delete-data + final backup + delete-backups'
    New-Fixture
    $r = Invoke-TrayUninstall 'delete-data,backup,delete-backups' $script:FinalBackupDir
    Check ($r.Code -eq 0) 'delete-data,backup,delete-backups: код 0' ("код " + $r.Code + ", stderr=" + $r.StdErr)
    Check ($null -ne $r.Json -and $r.Json.ok -eq $true) 'delete-data,backup,delete-backups: JSON ok' ("stdout=" + $r.StdOut)
    Check (-not (Test-PathExists $script:DataDir)) 'backup-ветка: папка данных удалена' ''
    Check (-not (Test-PathExists $script:BackupDir)) 'backup-ветка: папка бэкапов удалена' ''
    Check (Test-PathExists (Join-Path $script:BeforeRestoreSibling 'previous-data.txt')) 'backup-ветка: соседний .before-restore-* не тронут' ''
    if ($null -ne $r.Json) {
        $finalPath = ''
        if ($null -ne $r.Json.finalBackup) { $finalPath = [string]$r.Json.finalBackup.path }
        Check ($finalPath -ne '' -and $finalPath.EndsWith('.tar.gz')) 'backup-ветка: JSON finalBackup.path = *.tar.gz' ("path=" + $finalPath)
        if ($finalPath -ne '') {
            Check (Test-PathExists $finalPath) 'backup-ветка: файл финального архива существует' ("path=" + $finalPath)
            Check ((Get-Item -LiteralPath $finalPath).Length -gt 0) 'backup-ветка: архив не пуст' ''
            Check ($finalPath.StartsWith($script:FinalBackupDir, [System.StringComparison]::OrdinalIgnoreCase)) 'backup-ветка: архив в выбранной папке' ("path=" + $finalPath)
        }
        Check (@($r.Json.finalBackups).Count -ge 1) 'backup-ветка: finalBackups не пуст' ''
        Check (@($r.Json.deletedData).Count -ge 1 -and @($r.Json.deletedBackups).Count -ge 1) 'backup-ветка: JSON deletedData/deletedBackups' ("json=" + $r.StdOut)
    }
    $archives = @(Get-ChildItem -LiteralPath $script:FinalBackupDir -File -Filter '*.tar.gz' -ErrorAction SilentlyContinue)
    Check ($archives.Count -ge 1) 'backup-ветка: *.tar.gz есть в выбранной папке' ''

    Section 'tray --uninstall-data: нет данных/бэкапов — код 0 без диалогов'
    if (Test-PathExists $script:DataDir) { Remove-Item -LiteralPath $script:DataDir -Recurse -Force }
    if (Test-PathExists $script:BackupDir) { Remove-Item -LiteralPath $script:BackupDir -Recurse -Force }
    $r = Invoke-TrayUninstall 'delete-data,delete-backups'
    Check ($r.Code -eq 0) 'нет данных/бэкапов: код 0' ("код " + $r.Code + ", stderr=" + $r.StdErr)
    Check ($null -ne $r.Json -and $r.Json.ok -eq $true -and $r.Json.hasData -eq $false -and $r.Json.hasBackups -eq $false) 'нет данных/бэкапов: JSON inspect (hasData/hasBackups=false)' ("stdout=" + $r.StdOut)

    Section '--remove-lan при отсутствии правила: 0 без UAC'
    if (-not (Test-LanRule)) {
        $lan = Invoke-Exe (Join-Path $script:AppDir 'dcs-tray.exe') @('--remove-lan', '--app-dir', $script:AppDir) 25
        Check ($lan.ExitCode -eq 0) '--remove-lan без правила: код 0' ("код " + $lan.ExitCode + ", stderr=" + $lan.StdErr)
        Check (-not (Test-LanRule)) '--remove-lan без правила: правило по-прежнему отсутствует' ''
    } else {
        Write-Output 'SKIP  --remove-lan без правила: правило присутствует (не базовая линия)'
    }

    Section 'Установленный app не тронут'
    foreach ($required in @('dcs-tray.exe', 'desktop-uninstall.mjs', 'runtime\node.exe', 'launcher.mjs')) {
        Check (Test-PathExists (Join-Path $script:AppDir $required)) ('app: ' + $required + ' на месте') ''
    }
} catch {
    Fail ('исключение сценария: ' + $_.Exception.Message)
    Write-Output $_.ScriptStackTrace
} finally {
    $env:LOCALAPPDATA = $origLocal
    $env:APPDATA = $origAppData
    Remove-Item Env:\DCS_TRAY_TEST_HOOK -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_TRAY_TEST_UNINSTALL_CHOICES -ErrorAction SilentlyContinue
    Remove-Item Env:\DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR -ErrorAction SilentlyContinue
    if ($script:Failed -gt 0) { Show-UninstallDiagnostics }
    if (-not $Keep) {
        try { if ($script:WorkRoot -and (Test-Path -LiteralPath $script:WorkRoot)) { Remove-Item -LiteralPath $script:WorkRoot -Recurse -Force -ErrorAction SilentlyContinue } } catch { }
    } else {
        Write-Output ('WorkRoot сохранён: ' + $script:WorkRoot)
    }
    Write-Output ''
    if ($script:Failed -eq 0) {
        Write-Output ('UNINSTALL RESULT: PASSED (' + $script:Passed + ' checks)')
        $script:ExitCode = 0
    } else {
        Write-Output ('UNINSTALL RESULT: FAILED (' + $script:Failed + ' failed, ' + $script:Passed + ' passed)')
        $script:ExitCode = 1
    }
}

exit $script:ExitCode
