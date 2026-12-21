param(
  [string]$InstallDir = "$env:LOCALAPPDATA\Tenmor",
  [switch]$NoShortcuts,
  [switch]$SkipLaunch,
  [switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'

function Write-Info([string]$msg) { Write-Host "[Tenmor] $msg" -ForegroundColor Cyan }
function Write-Ok([string]$msg) { Write-Host "[OK] $msg" -ForegroundColor Green }
function Write-Warn([string]$msg) { Write-Host "[WARN] $msg" -ForegroundColor Yellow }

function Find-NodeBinary {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if (-not $cmd) { $cmd = Get-Command node -ErrorAction SilentlyContinue }
  if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) {
    return $cmd.Source
  }
  foreach ($candidate in @(
    "$env:ProgramFiles\nodejs\node.exe",
    "${env:ProgramFiles(x86)}\nodejs\node.exe",
    "$env:LOCALAPPDATA\Programs\nodejs\node.exe"
  )) {
    if (Test-Path -LiteralPath $candidate) { return $candidate }
  }
  return ''
}

function Test-DotNet8Desktop {
  $dotnet = Get-Command dotnet.exe -ErrorAction SilentlyContinue
  if (-not $dotnet) { return $false }
  try {
    $runtimes = & $dotnet.Source --list-runtimes 2>$null
    return [bool]($runtimes | Where-Object { $_ -match '^Microsoft\.WindowsDesktop\.App\s+8\.' })
  } catch {
    return $false
  }
}

Write-Host ''
Write-Host '==========================================' -ForegroundColor DarkCyan
Write-Host '  榫合 Tenmor · Agent 协作室 (Windows 安装)' -ForegroundColor Cyan
Write-Host '  Where Agents Work Together' -ForegroundColor DarkGray
Write-Host '==========================================' -ForegroundColor DarkCyan
Write-Host ''

# 1. 环境检测：Node.js 22+ 与 .NET 8 Desktop Runtime
$nodePath = Find-NodeBinary
$nodeOk = $false
$nodeVersionText = '未安装'
if ($nodePath) {
  try {
    $verRaw = (& $nodePath -v 2>$null).Trim()
    $nodeVersionText = $verRaw
    if ($verRaw -match '^v(\d+)\.') {
      $major = [int]$matches[1]
      if ($major -ge 22) { $nodeOk = $true }
    }
  } catch {}
}

$dotnetOk = Test-DotNet8Desktop
$hasWinget = [bool](Get-Command winget.exe -ErrorAction SilentlyContinue)

if ($nodeOk) {
  Write-Ok "Node.js: $nodeVersionText ($nodePath)"
} else {
  Write-Warn "Node.js >= 22 未就绪（当前：$nodeVersionText）"
}

if ($dotnetOk) {
  Write-Ok '.NET 8 Windows Desktop Runtime: 已安装'
} else {
  Write-Warn '.NET 8 Windows Desktop Runtime: 未安装（独立桌面端 AgentCollab.exe 需要；浏览器模式不受影响）'
}

if ($CheckOnly) {
  if ($nodeOk -and $dotnetOk) {
    Write-Ok '环境检查通过，可以安装并启动独立桌面端。'
    exit 0
  }
  if ($nodeOk) {
    Write-Warn 'Node.js 已就绪（可直接运行 Web 模式），但缺少 .NET 8 Windows Desktop Runtime。'
    exit 0
  }
  exit 1
}

if (-not $nodeOk) {
  if ($hasWinget -and [Environment]::UserInteractive -and -not $env:TENMOR_NONINTERACTIVE) {
    $ans = Read-Host '是否尝试通过 winget 自动安装 Node.js LTS？(Y/n)'
    if ($ans -eq '' -or $ans -match '^[Yy]') {
      winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
      $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
      $nodePath = Find-NodeBinary
      if ($nodePath) {
        $verRaw = (& $nodePath -v 2>$null).Trim()
        if ($verRaw -match '^v(\d+)\.' -and [int]$matches[1] -ge 22) { $nodeOk = $true }
      }
    }
  }
  if (-not $nodeOk) {
    Write-Host ''
    Write-Host '请先安装 Node.js 22 LTS 或更高版本后重试：https://nodejs.org/' -ForegroundColor Red
    exit 1
  }
}

if (-not $dotnetOk) {
  if ($hasWinget -and [Environment]::UserInteractive -and -not $env:TENMOR_NONINTERACTIVE) {
    $ans = Read-Host '是否尝试通过 winget 自动安装 .NET 8 Windows Desktop Runtime？(Y/n)'
    if ($ans -eq '' -or $ans -match '^[Yy]') {
      winget install --id Microsoft.DotNet.DesktopRuntime.8 -e --accept-package-agreements --accept-source-agreements
      $dotnetOk = Test-DotNet8Desktop
    }
  }
  if (-not $dotnetOk) {
    Write-Warn '未检测到 .NET 8 Windows Desktop Runtime，安装完成后仍可运行 npm run start:web 在浏览器使用。'
    Write-Warn '桌面端运行库下载：https://dotnet.microsoft.com/download/dotnet/8.0'
  }
}

# 2. 文件部署（安全保留已有 data/ 目录）
$srcRoot = [IO.Path]::GetFullPath($PSScriptRoot)
$targetRoot = [IO.Path]::GetFullPath($InstallDir)
if (!(Test-Path -LiteralPath $targetRoot)) {
  New-Item -ItemType Directory -Path $targetRoot -Force | Out-Null
}

if ($srcRoot.TrimEnd('\') -ine $targetRoot.TrimEnd('\')) {
  $targetExe = Join-Path $targetRoot 'AgentCollab.exe'
  if (Test-Path -LiteralPath $targetExe) {
    $running = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^AgentCollab$' -and $_.Path -ieq $targetExe }
    if ($running) {
      Write-Info '正在关闭旧版桌面窗口以便覆盖升级…'
      & $targetExe --quit | Out-Null
      for ($i = 0; $i -lt 10; $i++) {
        Start-Sleep -Milliseconds 400
        $still = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^AgentCollab$' -and $_.Path -ieq $targetExe }
        if (-not $still) { break }
      }
    }
  }

  Write-Info "正在安装到：$targetRoot"
  $excludeDirs = @('data', 'cache', 'runtime', 'logs', 'temp', 'backups', 'workspace', '.git', '.github')
  $items = Get-ChildItem -LiteralPath $srcRoot -Force
  foreach ($item in $items) {
    if ($item.PSIsContainer -and ($excludeDirs -contains $item.Name)) { continue }
    $dest = Join-Path $targetRoot $item.Name
    if ($item.PSIsContainer) {
      Copy-Item -LiteralPath $item.FullName -Destination $targetRoot -Recurse -Force
    } else {
      Copy-Item -LiteralPath $item.FullName -Destination $dest -Force
    }
  }
} else {
  Write-Info "原地初始化目录：$targetRoot"
}

# 3. 写入本机 node.exe 路径（绝不使用打包机路径）
$appDir = Join-Path $targetRoot 'app'
if (!(Test-Path -LiteralPath $appDir)) { New-Item -ItemType Directory -Path $appDir -Force | Out-Null }
[IO.File]::WriteAllText((Join-Path $appDir 'node.txt'), $nodePath, [Text.UTF8Encoding]::new($false))
Write-Ok "已绑定本机 Node.js：$nodePath"

# 4. 兜底检查前端依赖与打包产物（兼容直接下载源码 zip）
$pluginModules = Join-Path $targetRoot 'plugin\node_modules\@modelcontextprotocol\sdk'
$webAppJs = Join-Path $targetRoot 'studio\web\app.js'
if (-not (Test-Path -LiteralPath $pluginModules) -or -not (Test-Path -LiteralPath $webAppJs)) {
  $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
  if (-not $npmCmd) { $npmCmd = Get-Command npm -ErrorAction SilentlyContinue }
  if ($npmCmd) {
    Write-Info '检测到缺少前端依赖或构建产物，正在自动准备…'
    & $npmCmd.Source --prefix (Join-Path $targetRoot 'plugin') install
    if ($LASTEXITCODE -ne 0) { throw 'plugin 依赖安装失败，请检查网络后重试。' }
    & $npmCmd.Source --prefix (Join-Path $targetRoot 'plugin') run build:ui
    if ($LASTEXITCODE -ne 0) { throw '前端打包失败。' }
  } else {
    Write-Warn '未找到 npm，请手动运行 npm run setup 后启动。'
  }
}

# 5. 创建桌面与开始菜单快捷方式（同步写入一致的 AppUserModel.ID，避免任务栏出现重复图标）
$installedExe = Join-Path $targetRoot 'AgentCollab.exe'
if (-not $NoShortcuts -and (Test-Path -LiteralPath $installedExe)) {
  $aumidCode = @"
using System;
using System.Runtime.InteropServices;
public static class TenmorShortcutAumid {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink {}
  [ComImport, Guid("0000010b-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPersistFile {
    void GetClassID(out Guid pClassID);
    [PreserveSig] int IsDirty();
    void Load([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, uint dwMode);
    void Save([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, bool fRemember);
    void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string pszFileName);
    void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string ppszFileName);
  }
  [StructLayout(LayoutKind.Sequential, Pack = 4)]
  struct PropertyKey { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Sequential)]
  struct PropVariant { public ushort vt, r1, r2, r3; public IntPtr p1, p2; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    int GetCount(out uint cProps);
    int GetAt(uint iProp, out PropertyKey pkey);
    int GetValue(ref PropertyKey key, out PropVariant pv);
    int SetValue(ref PropertyKey key, ref PropVariant pv);
    int Commit();
  }
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant pvar);
  public static void SetAumid(string lnkPath, string aumid) {
    var link = new ShellLink();
    var file = (IPersistFile)link;
    file.Load(lnkPath, 2);
    var store = (IPropertyStore)link;
    var key = new PropertyKey { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
    var pv = new PropVariant { vt = 31, p1 = Marshal.StringToCoTaskMemUni(aumid) };
    try { store.SetValue(ref key, ref pv); store.Commit(); file.Save(lnkPath, true); }
    finally { PropVariantClear(ref pv); }
  }
}
"@
  try { Add-Type -TypeDefinition $aumidCode -Language CSharp -ErrorAction SilentlyContinue } catch {}
  $ws = New-Object -ComObject WScript.Shell
  $shortcutPaths = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) '榫合 Tenmor.lnk'),
    (Join-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" '榫合 Tenmor.lnk')
  )
  foreach ($lp in $shortcutPaths) {
    $parent = Split-Path $lp -Parent
    if (!(Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    $sc = $ws.CreateShortcut($lp)
    $sc.TargetPath = $installedExe
    $sc.WorkingDirectory = $targetRoot
    $sc.IconLocation = "$installedExe,0"
    $sc.Description = '榫合 Tenmor · Agent 协作室 — Where Agents Work Together'
    $sc.Save()
    try { [TenmorShortcutAumid]::SetAumid($lp, 'Tenmor.AgentCollab.Desktop') } catch {}
  }
  Write-Ok '已创建桌面与开始菜单快捷方式「榫合 Tenmor」（已绑定统一 AppUserModel.ID）'
}

Write-Host ''
Write-Ok '安装完成！'
Write-Host "  安装位置：$targetRoot"
Write-Host "  数据目录：$(Join-Path $targetRoot 'data')（升级不会覆盖）"
Write-Host ''
$pluginEntry = (Join-Path $targetRoot 'plugin\server\index.mjs') -replace '\\', '/'
$dataEntry = (Join-Path $targetRoot 'data') -replace '\\', '/'
Write-Host '如需接入 Antigravity / 其他 MCP 宿主，可将以下配置加入 mcp_config.json：' -ForegroundColor DarkGray
Write-Host @"
{
  "mcpServers": {
    "tenmor": {
      "command": "node",
      "args": ["$pluginEntry", "--data_dir=$dataEntry", "--client=antigravity"]
    }
  }
}
"@ -ForegroundColor Gray

if (-not $SkipLaunch) {
  if ($dotnetOk -and (Test-Path -LiteralPath $installedExe)) {
    Write-Info '正在启动榫合 Tenmor…'
    Start-Process -FilePath $installedExe -WorkingDirectory $targetRoot
  } else {
    Write-Info "浏览器模式启动命令：node `"$(Join-Path $targetRoot 'studio\bin\start-web.mjs')`" --open"
  }
}
