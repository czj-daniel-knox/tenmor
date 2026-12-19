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
foreach($name in 'Vault','Desktop'){
 dotnet publish "app/$name" -c Release -o app/bin @sourceArgs -p:NuGetAudit=false -p:UseSharedCompilation=false --nologo
 if($LASTEXITCODE -ne 0){throw "$name build failed"}
}
$dotnet=Split-Path (Get-Command dotnet).Source -Parent
$version=(dotnet --version)
$hostModel=Join-Path $dotnet "sdk\$version\Microsoft.NET.HostModel.dll"
if($PSVersionTable.PSEdition -ne 'Core'){
 $sdkDir=Join-Path $dotnet "sdk\$version"
 $depDir=Join-Path $sdkDir 'Sdks\Microsoft.NET.Sdk\tools\net472'
 $net472=Join-Path $depDir 'Microsoft.NET.HostModel.dll'
 if(Test-Path -LiteralPath $net472){
  if(-not ('HostModelResolver' -as [type])){
   Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Reflection;
public static class HostModelResolver {
  public static void Install(string[] dirs) {
    AppDomain.CurrentDomain.AssemblyResolve += (s, a) => {
      var name = new AssemblyName(a.Name).Name;
      foreach (var dir in dirs) {
        var p = Path.Combine(dir, name + ".dll");
        if (File.Exists(p)) return Assembly.LoadFrom(p);
      }
      return null;
    };
  }
}
'@
  }
  [HostModelResolver]::Install(@($depDir,$sdkDir))
  $hostModel=$net472
 }
}
[void][Reflection.Assembly]::LoadFrom($hostModel)
$templates=@(Get-ChildItem -Path (Join-Path $dotnet 'packs\Microsoft.NETCore.App.Host.win-x64\8.*\runtimes\win-x64\native\apphost.exe') -ErrorAction SilentlyContinue|Sort-Object -Property FullName)
if(-not $templates.Count){throw 'Missing .NET 8 apphost template. Please install .NET 8 SDK (x64).'}
$exe=Join-Path $root 'AgentCollab.exe'
$dll=Join-Path $root 'app\bin\AgentCollab.dll'
[Microsoft.NET.HostModel.AppHost.HostWriter]::CreateAppHost($templates[-1].FullName,$exe,'app\bin\AgentCollab.dll',$true,$dll,$false)
if(-not $SkipNodeTxt){
 $node=(Get-Command node.exe).Source
 [IO.File]::WriteAllText((Join-Path $root 'app\node.txt'),$node,[Text.UTF8Encoding]::new($false))
}
Get-Item $exe | Select-Object FullName,Length
