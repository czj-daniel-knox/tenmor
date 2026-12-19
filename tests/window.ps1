param([int]$WindowProcess,[string]$Action)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WindowTest {
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int state);
 [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h,int x,int y,int w,int height,bool repaint);
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,int msg,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
}
"@
$p=Get-Process -Id $WindowProcess
if($p.ProcessName -ne 'AgentCollab'){throw 'Wrong window'}
$h=$p.MainWindowHandle
switch($Action){
 'minimize'{[void][WindowTest]::ShowWindow($h,6)}
 'close'{[void][WindowTest]::PostMessage($h,16,0,0)}
 'move'{[void][WindowTest]::ShowWindow($h,9);[void][WindowTest]::MoveWindow($h,34,38,1132,765,$true)}
}
[pscustomobject]@{handle=$h.ToInt64();visible=[WindowTest]::IsWindowVisible($h);minimized=[WindowTest]::IsIconic($h);active=[WindowTest]::GetForegroundWindow() -eq $h;dpi=[WindowTest]::GetDpiForWindow($h)}|ConvertTo-Json -Compress
