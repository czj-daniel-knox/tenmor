param([switch]$SkipNodeTxt)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $root
foreach($d in @('cache\dotnet','cache\packages','cache\http','temp')){
 $p=Join-Path $root $d
 if(!(Test-Path -LiteralPath $p)){New-Item -ItemType Directory -Path $p -Force|Out-Null}
}
$env:DOTNET_CLI_HOME=Join-Path $root 'cache\dotnet'
$env:DOTNET_NOLOGO='1'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:NUGET_PACKAGES=Join-Path $root 'cache\packages'
$env:NUGET_HTTP_CACHE_PATH=Join-Path $root 'cache\http'
$env:TEMP=$env:TMP=Join-Path $root 'temp'
$env:DOTNET_CLI_DO_NOT_USE_MSBUILD_SERVER='1'
& (Join-Path $PSScriptRoot 'Icon.ps1')
$feed=Join-Path $root 'cache\feed'
$sourceArgs=if(Test-Path -LiteralPath $feed){@('--source','cache/feed')}else{@()}
$exe=Join-Path $root 'AgentCollab.exe'
foreach($name in 'Vault','Desktop'){
 if($name -eq 'Desktop'){$env:RootAppHostPath=$exe}else{Remove-Item Env:RootAppHostPath -ErrorAction SilentlyContinue}
 dotnet publish "app/$name" -c Release -o app/bin @sourceArgs -p:NuGetAudit=false -p:UseSharedCompilation=false --nologo
 if($LASTEXITCODE -ne 0){throw "$name build failed"}
}
Remove-Item Env:RootAppHostPath -ErrorAction SilentlyContinue
if(!(Test-Path -LiteralPath $exe)){throw "Missing root executable: $exe"}
if(-not $SkipNodeTxt){
 $node=(Get-Command node.exe).Source
 [IO.File]::WriteAllText((Join-Path $root 'app\node.txt'),$node,[Text.UTF8Encoding]::new($false))
}
Get-Item $exe | Select-Object FullName,Length
