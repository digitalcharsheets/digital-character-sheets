#requires -Version 5.1
<#
.SYNOPSIS
  LAN-правило брандмауэра в фазовом режиме для win11-stand (UAC кликается с хоста).

.DESCRIPTION
  `dcs-tray.exe --allow-lan/--remove-lan` при не-elevated процессе показывает
  UAC и ждёт; поэтому сценарий разделён на фазы:
    prepare — запускает helper через фоновый wrapper и сразу возвращает
              управление (на экране остаётся UAC-диалог);
    finish  — ждёт файл с кодом возврата helper, сверяет с -ExpectedExit и
              проверяет наличие правила через netsh show.
  UAC кликается с хоста: win11-stand.sh click <x> <y> (Да/Нет), см. README.

  Сценарий:
    cancel  : -Action allow  -Phase prepare -ExpectedExit 2; клик «Нет»; finish -ExpectedExit 2
    allow   : -Action allow  -Phase prepare -ExpectedExit 0; клик «Да»;  finish -ExpectedExit 0
    remove  : -Action remove -Phase prepare -ExpectedExit 0; клик «Да»;  finish -ExpectedExit 0

  Реальные данные/настройки приложения не трогаются; helper запускается из
  фейкового kit (scripts/wintray/build/win11-smoke/fake-kit) с --app-dir.
#>
param(
    [string]$KitZip = '',
    [string]$KitDir = '',
    [string]$WorkRoot = '',
    [ValidateSet('allow', 'remove')][string]$Action = 'allow',
    [ValidateSet('prepare', 'finish', 'cleanup')][string]$Phase = 'prepare',
    [int]$ExpectedExit = 0,
    [switch]$Keep,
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

# Наличие правила: 0 — есть, 1 — нет, иначе unknown.
function Get-RuleState {
    & cmd.exe /d /c 'netsh advfirewall firewall show rule name="Digital Character Sheets (LAN)" >nul 2>&1'
    $code = $LASTEXITCODE
    if ($code -eq 0) { return 'present' }
    if ($code -eq 1) { return 'absent' }
    return ('unknown(exit ' + $code + ')')
}

$script:WorkRoot = $WorkRoot
$script:KitDir = $KitDir
$script:ExitCode = 1
try {
    if ($WorkRoot -eq '') {
        $WorkRoot = Join-Path $env:TEMP 'dcs-win11-stand\wintray-lan'
    }
    $WorkRoot = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($WorkRoot))
    $tempRoot = [System.IO.Path]::GetFullPath($env:TEMP)
    if (-not $WorkRoot.StartsWith($tempRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "WorkRoot должен находиться внутри %TEMP%: $WorkRoot"
    }
    $script:WorkRoot = $WorkRoot
    New-Item -ItemType Directory -Force -Path $WorkRoot | Out-Null

    if ($Phase -eq 'cleanup') {
        if ($KitDir -eq '') {
            $candidate = Join-Path $WorkRoot 'fake-kit'
            if (Test-Path -LiteralPath $candidate) { $KitDir = $candidate }
        }
        if ($KitDir -ne '') {
            $script:KitDir = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($KitDir))
            Stop-KitProcesses
            Start-Sleep -Milliseconds 300
        }
        if (-not $Keep) {
            Remove-Item -LiteralPath $WorkRoot -Recurse -Force -ErrorAction SilentlyContinue
            Write-Output ('WorkRoot удалён: ' + $WorkRoot)
        } else {
            Write-Output ('WorkRoot сохранён: ' + $WorkRoot)
        }
        $script:ExitCode = 0
    } elseif ($Phase -eq 'prepare') {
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
                Expand-Archive -LiteralPath $KitZip -DestinationPath $WorkRoot -Force
            }
            $KitDir = $candidate
        }
        $KitDir = [System.IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($KitDir))
        $script:KitDir = $KitDir
        if (-not (Test-Path -LiteralPath (Join-Path $KitDir 'runtime\node.exe'))) {
            throw "В kit нет runtime\node.exe ($KitDir): соберите/распакуйте фейковый kit"
        }
        # Изоляция профиля: helper/трей пишут tray.log в LOCALAPPDATA (а
        # автозапуск — в APPDATA); реальный профиль пользователя не трогаем.
        $script:LocalAppData = Join-Path $WorkRoot 'localappdata'
        $script:AppData = Join-Path $WorkRoot 'appdata'
        New-Item -ItemType Directory -Force -Path $script:LocalAppData, $script:AppData | Out-Null
        $env:LOCALAPPDATA = $script:LocalAppData
        $env:APPDATA = $script:AppData

        # Убираем возможные остатки прошлого прогона (только процессы из kit).
        Stop-KitProcesses
        Start-Sleep -Milliseconds 250

        $meta = @{
            action       = $Action
            expectedExit = $ExpectedExit
            kitDir       = $KitDir
            workRoot     = $WorkRoot
            exitFile     = (Join-Path $WorkRoot 'exit.txt')
            outFile      = (Join-Path $WorkRoot 'out.txt')
            errFile      = (Join-Path $WorkRoot 'err.txt')
            wrapperPid   = 0
            startedAt    = (Get-Date).ToString('o')
        }
        foreach ($file in @($meta.exitFile, $meta.outFile, $meta.errFile)) {
            if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue }
        }
        $runnerPath = Join-Path $WorkRoot 'lan-runner.ps1'
        $runner = @'
param([string]$Tray, [string]$KitDir, [string]$ActionFlag, [string]$ExitFile, [string]$OutFile, [string]$ErrFile)
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $Tray
$psi.Arguments = $ActionFlag + ' --app-dir "' + $KitDir + '"'
$psi.WorkingDirectory = Split-Path -Parent $Tray
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$p = [System.Diagnostics.Process]::Start($psi)
$outTask = $p.StandardOutput.ReadToEndAsync()
$errTask = $p.StandardError.ReadToEndAsync()
$p.WaitForExit()
$code = -998
try { $ec = $p.ExitCode; if ($null -ne $ec) { $code = [int]$ec } } catch { }
try { Set-Content -LiteralPath $OutFile -Value $outTask.Result -Encoding UTF8 } catch { }
try { Set-Content -LiteralPath $ErrFile -Value $errTask.Result -Encoding UTF8 } catch { }
Set-Content -LiteralPath $ExitFile -Value $code -Encoding ASCII
'@
        Set-Content -LiteralPath $runnerPath -Value $runner -Encoding UTF8

        $actionFlag = if ($Action -eq 'allow') { '--allow-lan' } else { '--remove-lan' }
        $trayExe = Join-Path $KitDir 'dcs-tray.exe'
        $wrapperArgs = @(
            '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
            '-File', ('"' + $runnerPath + '"'),
            '-Tray', ('"' + $trayExe + '"'),
            '-KitDir', ('"' + $KitDir + '"'),
            '-ActionFlag', $actionFlag,
            '-ExitFile', ('"' + $meta.exitFile + '"'),
            '-OutFile', ('"' + $meta.outFile + '"'),
            '-ErrFile', ('"' + $meta.errFile + '"')
        )
        $wrapper = Start-Process -FilePath 'powershell.exe' -ArgumentList $wrapperArgs -PassThru -WindowStyle Hidden
        $meta.wrapperPid = [int]$wrapper.Id
        Set-Content -LiteralPath (Join-Path $WorkRoot 'meta.json') -Value ($meta | ConvertTo-Json -Depth 4) -Encoding UTF8

        $ruleNow = Get-RuleState
        Write-Output ('Kit: ' + $KitDir)
        Write-Output ('Action: --' + $Action + '-lan; ожидаемый код helper: ' + $ExpectedExit)
        Write-Output ('Правило до запуска: ' + $ruleNow)
        Write-Output ('Wrapper PID: ' + $meta.wrapperPid + '; UAC-диалог должен появиться на экране.')
        Write-Output 'Дальше: кликнуть Да/Нет в UAC (win11-stand click ...), затем:'
        Write-Output ('  win11-stand.sh exec -t 90 --file scripts/wintray/tests/windows/win11-lan.ps1 -Action ' + $Action + ' -Phase finish -ExpectedExit ' + $ExpectedExit)
        Write-Output 'PREPARE_OK'
        $script:ExitCode = 0
    } elseif ($Phase -eq 'finish') {
        $metaPath = Join-Path $WorkRoot 'meta.json'
        if (-not (Test-Path -LiteralPath $metaPath)) {
            throw "Нет ${metaPath}: сначала выполните -Phase prepare"
        }
        $meta = Get-Content -Raw -Encoding UTF8 -LiteralPath $metaPath | ConvertFrom-Json
        $script:KitDir = [string]$meta.kitDir
        $exitFile = [string]$meta.exitFile
        if ($ExpectedExit -eq 0 -and $meta.expectedExit -ne 0) { $ExpectedExit = [int]$meta.expectedExit }
        $deadline = (Get-Date).AddSeconds(70)
        while (-not (Test-Path -LiteralPath $exitFile) -and (Get-Date) -lt $deadline) {
            Start-Sleep -Milliseconds 200
        }
        $exitRaw = Read-TextFile $exitFile
        $exitCode = -999
        if (-not [string]::IsNullOrWhiteSpace($exitRaw)) {
            try { $exitCode = [int]$exitRaw.Trim() } catch { }
        }
        $outText = Read-TextFile ([string]$meta.outFile)
        $errText = Read-TextFile ([string]$meta.errFile)
        Write-Output ('Action: ' + $meta.action + '; helper exit=' + $exitCode + '; ожидалось ' + $ExpectedExit)
        if ($errText -ne '') { Write-Output ('stderr helper: ' + $errText.Trim()) }
        Check ($exitCode -eq $ExpectedExit) ('код возврата helper ' + $ExpectedExit) ("получено " + $exitCode + "; stderr=" + $errText.Trim())
        if ($exitCode -eq -999) {
            Write-Output 'helper не завершился за 70 с: UAC-диалог не закрыт или клик не попал в кнопку?'
        }
        $rule = Get-RuleState
        Write-Output ('Правило после: ' + $rule)
        if ($ExpectedExit -ne 0) {
            Write-Output 'Правило не проверяется: UAC отменён, состояние правила не должно меняться.'
        } elseif ($rule -eq 'present' -or $rule -eq 'absent') {
            if ($meta.action -eq 'allow') {
                Check ($rule -eq 'present') 'правило Digital Character Sheets (LAN) существует после allow' ''
            } else {
                Check ($rule -eq 'absent') 'правила Digital Character Sheets (LAN) нет после remove' ''
            }
        } else {
            Write-Output ('WARN  netsh show не дал однозначного ответа (' + $rule + '); проверка правила пропущена')
        }
        # После helper не должно остаться процессов из kit.
        Check (@(Get-KitProcesses).Count -eq 0) 'после LAN-операции нет процессов из kit' ("names=" + ((@(Get-KitProcesses) | ForEach-Object { $_.Name }) -join ','))
        # WorkRoot с распакованным kit переиспользуется следующей фазой;
        # убирается фазой -Phase cleanup (или вручную).
        $script:ExitCode = 0
    }
} catch {
    Fail ('исключение сценария: ' + $_.Exception.Message)
    Write-Output $_.ScriptStackTrace
    $script:ExitCode = 1
} finally {
    if ($script:Failed -gt 0) {
        Write-Output ''
        Write-Output '--- diagnostics ---'
        foreach ($name in @('meta.json', 'exit.txt', 'out.txt', 'err.txt', 'lan-runner.ps1')) {
            if ([string]::IsNullOrWhiteSpace($script:WorkRoot)) { continue }
            $file = Join-Path $script:WorkRoot $name
            if (Test-Path -LiteralPath $file) {
                Write-Output ('### ' + $file)
                Get-Content -Encoding UTF8 -LiteralPath $file -Tail 20 -ErrorAction SilentlyContinue |
                    ForEach-Object { Write-Output $_ }
            }
        }
    }
    if ($Phase -ne 'prepare' -and $Phase -ne 'cleanup') {
        if ($script:Failed -eq 0 -and $Phase -eq 'finish') {
            Write-Output ('LAN RESULT: PASSED (' + $script:Passed + ' checks)')
            $script:ExitCode = 0
        } elseif ($script:Failed -gt 0) {
            Write-Output ('LAN RESULT: FAILED (' + $script:Failed + ' failed, ' + $script:Passed + ' passed)')
            $script:ExitCode = 1
        }
    }
}

exit $script:ExitCode
