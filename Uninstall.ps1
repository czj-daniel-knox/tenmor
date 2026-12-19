param(
  [string]$InstallDir = "$env:LOCALAPPDATA\Tenmor",
  [switch]$PurgeData
)
$ErrorActionPreference = 'Stop'

$targetRoot = [IO.Path]::GetFullPath($InstallDir)
$exe = Join-Path $targetRoot 'AgentCollab.exe'

if (Test-Path -LiteralPath $exe) {
  $running = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^AgentCollab$' -and $_.Path -ieq $exe }
  if ($running) {
    Write-Host '[Tenmor] 正在退出桌面窗口…' -ForegroundColor Cyan
    & $exe --quit | Out-Null
    Start-Sleep -Seconds 1
  }
}

$daemonEsc = [regex]::Escape((Join-Path $targetRoot 'studio\server\daemon.mjs'))
$daemons = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match $daemonEsc }
foreach ($d in $daemons) {
  Stop-Process -Id $d.ProcessId -Force -ErrorAction SilentlyContinue
}

foreach ($lp in @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) '榫合 Tenmor.lnk'),
  (Join-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" '榫合 Tenmor.lnk')
)) {
  if (Test-Path -LiteralPath $lp) {
    Remove-Item -LiteralPath $lp -Force -ErrorAction SilentlyContinue
    Write-Host "[OK] 已移除快捷方式：$lp" -ForegroundColor Green
  }
}

if (Test-Path -LiteralPath $targetRoot) {
  if ($PurgeData) {
    Remove-Item -LiteralPath $targetRoot -Recurse -Force
    Write-Host "[OK] 已彻底删除安装目录及数据：$targetRoot" -ForegroundColor Green
  } else {
    foreach ($item in (Get-ChildItem -LiteralPath $targetRoot -Force)) {
      if ($item.Name -eq 'data') { continue }
      Remove-Item -LiteralPath $item.FullName -Recurse -Force
    }
    Write-Host "[OK] 已卸载程序文件，已保留用户数据目录：$(Join-Path $targetRoot 'data')" -ForegroundColor Green
  }
} else {
  Write-Host "[WARN] 未找到安装目录：$targetRoot" -ForegroundColor Yellow
}
