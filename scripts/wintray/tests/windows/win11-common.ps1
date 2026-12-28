# Общие функции Windows-smoke сценариев (win11-smoke.ps1, win11-firstrun.ps1).
#
# ВАЖНО: файл хранится в UTF-8 с BOM. Его push-ят на Windows отдельно
# (не через exec --file, который сам добавляет BOM), а Windows PowerShell 5.1
# без BOM читает кириллицу как ANSI и ломает парсинг строк.
#
# Подключается dot-source (. "$PSScriptRoot\win11-common.ps1"): на Windows
# сценарии запускаются через `win11-stand exec --file`, который копирует
# только один payload.ps1, поэтому оркестратор push-ит этот файл в
# %TEMP%\dcs-win11-stand\win11-common.ps1; сценарий ищет его там (или рядом с
# собой, или по -Common). Никакого кода верхнего уровня, кроме Add-Type.
#
# Общие переменные сценария (задаются ДО вызова функций): $script:KitDir,
# $script:StateDir, $script:LocalAppData, $script:AppData, $script:WindowClass,
# $script:TestMessageName, $script:StateJson, $script:CommandsLog,
# $script:OpenLog, $script:TrayLog, $script:AgentLog, $script:Passed/Failed.

function Pass([string]$Message) {
    $script:Passed++
    Write-Output ('PASS  ' + $Message)
}

function Fail([string]$Message) {
    $script:Failed++
    Write-Output ('FAIL  ' + $Message)
}

function Check([bool]$Condition, [string]$Message, [string]$Detail = '') {
    if ($Condition) {
        Pass $Message
    } else {
        if ($Detail -ne '') { Fail ($Message + ' — ' + $Detail) } else { Fail $Message }
    }
}

function Section([string]$Title) {
    Write-Output ''
    Write-Output ('== ' + $Title + ' ==')
}

function Wait-Until {
    param(
        [Parameter(Mandatory = $true)][scriptblock]$Condition,
        [int]$TimeoutSec = 15,
        [int]$IntervalMs = 150,
        [string]$What = 'условие'
    )
    Write-Verbose "Wait-Until: $What"
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            if (& $Condition) { return $true }
        } catch {
        # файл мог ещё не дописаться
        }
        Start-Sleep -Milliseconds $IntervalMs
    }
    return $false
}

function Read-TextFile([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return '' }
    try { return (Get-Content -Raw -Encoding UTF8 -LiteralPath $Path) } catch { return '' }
}

function Read-JsonFile([string]$Path) {
    $raw = Read-TextFile $Path
    if ([string]::IsNullOrWhiteSpace($raw)) { return $null }
    try { return ($raw | ConvertFrom-Json) } catch { return $null }
}

function Read-JsonLines([string]$Path) {
    $result = @()
    if (-not (Test-Path -LiteralPath $Path)) { return $result }
    foreach ($line in @(Get-Content -Encoding UTF8 -LiteralPath $Path -ErrorAction SilentlyContinue)) {
        if ([string]::IsNullOrWhiteSpace($line)) { continue }
        try { $result += ($line | ConvertFrom-Json) } catch { }
    }
    return $result
}

function Get-KitProcesses {
    $prefix = $script:KitDir.TrimEnd('\') + '\'
    $items = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
            $_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)
        })
    return $items
}

function Stop-KitProcesses {
    foreach ($p in @(Get-KitProcesses)) {
        try { Stop-Process -Id ([int]$p.ProcessId) -Force -ErrorAction SilentlyContinue } catch { }
    }
}

function Wait-NoKitProcesses([int]$TimeoutSec = 8) {
    return (Wait-Until -Condition { @(Get-KitProcesses).Count -eq 0 } -TimeoutSec $TimeoutSec -IntervalMs 150 -What 'нет процессов kit')
}

function Get-ProcExitCode($Process) {
    try {
        if (-not $Process.HasExited) { return $null }
        $code = $Process.ExitCode
        if ($null -ne $code) { return [int]$code }
    } catch { }
    return $null
}

function Join-ProcessArguments([string[]]$Arguments) {
    $parts = @()
    foreach ($arg in $Arguments) {
        if ($arg -match '[\s"]') {
            $escaped = $arg -replace '(\\*)"', '$1$1\"'
            $escaped = $escaped -replace '(\\+)$', '$1$1'
            $parts += ('"' + $escaped + '"')
        } else {
            $parts += $arg
        }
    }
    return ($parts -join ' ')
}

function Wait-ProcessExit($Process, [int]$TimeoutSec = 25) {
    try {
        if ($Process.WaitForExit($TimeoutSec * 1000)) { return $true }
    } catch { }
    return $false
}

function Reset-RunState {
    Stop-KitProcesses
    Start-Sleep -Milliseconds 250
    $dirs = @($script:StateDir, $script:LocalAppData)
    if ($script:AppData) { $dirs += $script:AppData }
    foreach ($dir in $dirs) {
        if (Test-Path -LiteralPath $dir) {
            Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    New-Item -ItemType Directory -Force -Path $dirs | Out-Null
    $ok = Wait-Until -Condition { [DcsTrayTest]::FindTrayWindow($script:WindowClass) -eq [IntPtr]::Zero } -TimeoutSec 6 -IntervalMs 150 -What 'окно трея закрыто'
    if (-not $ok) {
        Stop-KitProcesses
        Start-Sleep -Milliseconds 300
    }
    $null = Wait-Until -Condition { @(Get-KitProcesses).Count -eq 0 } -TimeoutSec 6 -IntervalMs 150 -What 'нет процессов kit перед сбросом'
}

function Post-TrayMenu([int]$MenuId) {
    $hwnd = [DcsTrayTest]::FindTrayWindow($script:WindowClass)
    if ($hwnd -eq [IntPtr]::Zero) { return $false }
    $msg = [DcsTrayTest]::RegisterWindowMessage($script:TestMessageName)
    if ($msg -eq 0) { return $false }
    return [DcsTrayTest]::PostMessage($hwnd, $msg, [IntPtr]$MenuId, [IntPtr]::Zero)
}

function Show-Diagnostics {
    Write-Output ''
    Write-Output '--- diagnostics ---'
    foreach ($file in @($script:StateJson, $script:CommandsLog, $script:OpenLog, $script:TrayLog, $script:AgentLog)) {
        if ([string]::IsNullOrWhiteSpace($file)) { continue }
        Write-Output ('### ' + $file)
        if (Test-Path -LiteralPath $file) {
            Get-Content -Encoding UTF8 -LiteralPath $file -Tail 30 -ErrorAction SilentlyContinue |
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

function Start-Exe([string]$FilePath, [string[]]$Arguments = @()) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $FilePath
    $psi.WorkingDirectory = Split-Path -Parent $FilePath
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    if ($Arguments.Count -gt 0) { $psi.Arguments = (Join-ProcessArguments $Arguments) }
    return [System.Diagnostics.Process]::Start($psi)
}

function Invoke-Exe([string]$FilePath, [string[]]$Arguments = @(), [int]$TimeoutSec = 30) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $FilePath
    $psi.WorkingDirectory = Split-Path -Parent $FilePath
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
    return @{ ExitCode = $code; StdOut = $stdout; StdErr = $stderr }
}

function Test-LanRule {
    # true, если правило брандмауэра «Digital Character Sheets (LAN)» есть.
    # netsh show возвращает 0 при наличии правила и 1 при отсутствии; прочие
    # ошибки считаем «правила нет» только для диагностики, не для проверок.
    $out = & netsh advfirewall firewall show rule name="Digital Character Sheets (LAN)" 2>$null | Out-String
    return ($out -match 'Digital Character Sheets')
}

function Get-ShortcutPath {
    return (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\Digital Character Sheets.lnk')
}

function Get-ShortcutInfo([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    try {
        $shell = New-Object -ComObject WScript.Shell
        $sc = $shell.CreateShortcut($Path)
        return @{
            TargetPath       = [string]$sc.TargetPath
            Arguments        = [string]$sc.Arguments
            WorkingDirectory = [string]$sc.WorkingDirectory
        }
    } catch {
        return $null
    }
}

function Get-ClipboardText {
    try {
        $text = Get-Clipboard -Raw -ErrorAction Stop
        if ($null -ne $text) { return [string]$text }
    } catch { }
    try {
        Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
        return [string][System.Windows.Forms.Clipboard]::GetText()
    } catch { }
    return ''
}

function Set-ClipboardText([string]$Text) {
    try {
        Set-Clipboard -Value $Text -ErrorAction Stop
        return $true
    } catch { }
    try {
        Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
        [System.Windows.Forms.Clipboard]::SetText($Text)
        return $true
    } catch { }
    return $false
}

if (-not ('DcsTrayTest' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class DcsTrayTest {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr FindWindow(string cls, string title);
    public static IntPtr FindTrayWindow(string cls) { return FindWindow(cls, null); }
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern uint RegisterWindowMessage(string name);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr hDlg, int id);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, string lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, StringBuilder lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hWnd);
    public static IntPtr FindDialogForProcess(uint pid) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((h, l) => {
            uint p;
            GetWindowThreadProcessId(h, out p);
            if (p == pid && IsWindowVisible(h)) {
                StringBuilder sb = new StringBuilder(64);
                GetClassName(h, sb, 64);
                if (sb.ToString() == "#32770") { found = h; return false; }
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }
    public static string WindowText(IntPtr hWnd) {
        StringBuilder sb = new StringBuilder(512);
        GetWindowText(hWnd, sb, 512);
        return sb.ToString();
    }
    public static IntPtr FindTopDialog(uint pid, int mustHaveControl, int buttonId, int excludeControl, string titleContains) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((h, l) => {
            uint p;
            GetWindowThreadProcessId(h, out p);
            if (p != pid || !IsWindowVisible(h)) return true;
            StringBuilder cls = new StringBuilder(64);
            GetClassName(h, cls, 64);
            if (cls.ToString() != "#32770") return true;
            if (mustHaveControl != 0 && GetDlgItem(h, mustHaveControl) == IntPtr.Zero) return true;
            if (buttonId != 0 && GetDlgItem(h, buttonId) == IntPtr.Zero) return true;
            if (excludeControl != 0 && GetDlgItem(h, excludeControl) != IntPtr.Zero) return true;
            if (!string.IsNullOrEmpty(titleContains)) {
                StringBuilder tb = new StringBuilder(512);
                GetWindowText(h, tb, 512);
                if (tb.ToString().IndexOf(titleContains, StringComparison.OrdinalIgnoreCase) < 0) return true;
            }
            found = h;
            return false;
        }, IntPtr.Zero);
        return found;
    }
}
'@
}
