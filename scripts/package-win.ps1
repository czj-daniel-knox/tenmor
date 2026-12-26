param(
  [string]$Version = '3.4.0'
)
$ErrorActionPreference = 'Stop'

$root = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $root

Write-Host "[Package] 1. 打包前端资源…" -ForegroundColor Cyan
npm run build:ui
if ($LASTEXITCODE -ne 0) { throw 'npm run build:ui failed' }

Write-Host "[Package] 2. 编译 Windows 桌面端（跳过写入打包机 node.txt）…" -ForegroundColor Cyan
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'app\Build.ps1') -SkipNodeTxt
if ($LASTEXITCODE -ne 0) { throw 'app/Build.ps1 failed' }

$relDir = Join-Path $root 'temp\release'
$stageRoot = Join-Path $relDir 'stage\Tenmor'
if (Test-Path -LiteralPath $relDir) { Remove-Item -LiteralPath $relDir -Recurse -Force }
New-Item -ItemType Directory -Path $stageRoot -Force | Out-Null

Write-Host "[Package] 3. 组装发布包目录…" -ForegroundColor Cyan
$copyItems = @(
  'AgentCollab.exe',
  'adapters',
  'app\bin',
  'app\Icon.ps1',
  'assets\app-icon.png',
  'shared',
  'studio',
  'plugin\assets',
  'plugin\dist',
  'plugin\mcp_config.json',
  'plugin\package.json',
  'plugin\package-lock.json',
  'plugin\plugin.json',
  'plugin\scripts',
  'plugin\server',
  'plugin\skills',
  'plugin\ui',
  'docs\README.md',
  'Install.ps1',
  'Install.cmd',
  'Uninstall.ps1',
  'Uninstall.cmd',
  'README.md',
  'THIRD_PARTY_NOTICES.md',
  'LICENSE',
  'package.json'
)

foreach ($rel in $copyItems) {
  $src = Join-Path $root $rel
  if (!(Test-Path -LiteralPath $src)) { throw "Missing package item: $rel" }
  $dst = Join-Path $stageRoot $rel
  $dstParent = Split-Path $dst -Parent
  if (!(Test-Path -LiteralPath $dstParent)) { New-Item -ItemType Directory -Path $dstParent -Force | Out-Null }
  if ((Get-Item -LiteralPath $src).PSIsContainer) {
    Copy-Item -LiteralPath $src -Destination $dstParent -Recurse -Force
  } else {
    Copy-Item -LiteralPath $src -Destination $dst -Force
  }
}

Write-Host "[Package] 4. 安装插件生产依赖 (npm ci --omit=dev)…" -ForegroundColor Cyan
npm --prefix (Join-Path $stageRoot 'plugin') ci --omit=dev
if ($LASTEXITCODE -ne 0) { throw 'npm ci --omit=dev failed' }

Write-Host "[Package] 5. 执行发布包隐私与纯净度校验…" -ForegroundColor Cyan
$forbiddenRel = @('app\node.txt', 'data', 'cache', 'tools', 'backups', 'runtime', 'logs', 'temp', 'workspace', '.git', '.github')
foreach ($f in $forbiddenRel) {
  if (Test-Path -LiteralPath (Join-Path $stageRoot $f)) {
    throw "发布包中发现禁止包含的路径：$f"
  }
}

$secretPattern = '[A-Za-z]:\\Users\\[^\\]+|[A-Za-z]:/Users/[^/]+|sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{10,}|gho_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|Bearer\s+[A-Za-z0-9._-]{15,}'
$textFiles = Get-ChildItem -LiteralPath $stageRoot -Recurse -File | Where-Object {
  $_.FullName -notmatch '\\node_modules\\' -and
  $_.Extension -match '^\.(mjs|js|cjs|ts|tsx|mts|json|ps1|cmd|md|css|html|txt)$' -and
  $_.Name -ne 'package-lock.json'
}
$hits = @()
foreach ($tf in $textFiles) {
  $found = Select-String -LiteralPath $tf.FullName -Pattern $secretPattern -AllMatches -ErrorAction SilentlyContinue
  if ($found) {
    foreach ($h in $found) {
      $hits += "$($tf.FullName.Substring($stageRoot.Length + 1)):$($h.LineNumber) | $($h.Line.Trim())"
    }
  }
}
if ($hits.Count -gt 0) {
  $hits | ForEach-Object { Write-Host $_ -ForegroundColor Red }
  throw "发布包敏感词扫描命中 $($hits.Count) 处！"
}
Write-Host '[OK] 发布包隐私与纯净度校验通过（0 命中）' -ForegroundColor Green

$zipName = "Tenmor-v$Version-win-x64.zip"
$zipPath = Join-Path $relDir $zipName
Write-Host "[Package] 6. 生成压缩包：$zipPath" -ForegroundColor Cyan
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
[System.IO.Compression.ZipFile]::CreateFromDirectory((Join-Path $relDir 'stage\Tenmor'), $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)

$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $zipPath).Hash.ToLowerInvariant()
$sumPath = Join-Path $relDir 'SHA256SUMS.txt'
[IO.File]::WriteAllText($sumPath, "$hash  $zipName`n", [Text.UTF8Encoding]::new($false))

$sizeMB = [math]::Round((Get-Item -LiteralPath $zipPath).Length / 1MB, 2)
Write-Host "[OK] 打包完成：$zipName ($sizeMB MB)" -ForegroundColor Green
Write-Host "SHA-256: $hash"
