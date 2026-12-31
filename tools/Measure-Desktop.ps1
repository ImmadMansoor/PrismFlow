# Windows 11 x64. Sample the desktop app after entering the desired lighting mode.
param(
    [ValidateRange(2,600)][int]$Seconds = 10,
    [string]$StudioProfile = (Join-Path $env:LOCALAPPDATA 'PrismFlow\AppProfile'),
    [switch]$Virtual
)
$ErrorActionPreference='Stop'
if(-not [Environment]::Is64BitProcess){throw 'Run in 64-bit PowerShell'}
if(-not ('PrismFlowResident' -as [type])){
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class PrismFlowResident {
 [DllImport("psapi.dll",SetLastError=true)]
 static extern bool GetProcessMemoryInfo(IntPtr process,[Out] byte[] buffer, int length);
 public static long PrivateResident(IntPtr process){
   var data=new byte[96];
   if(!GetProcessMemoryInfo(process,data,96))throw new System.ComponentModel.Win32Exception();
   return BitConverter.ToInt64(data,80);
 }
}
"@

}
$base=if($Virtual){'http://127.0.0.1:5175'}else{'http://127.0.0.1:5174'}
$health=Invoke-RestMethod "$base/health"
$launcher=Get-Process PrismFlow
if([string]::IsNullOrWhiteSpace($StudioProfile)){throw 'Specify the Studio browser profile path'}
function Get-PrismProcesses {
    $list=Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe' OR Name='brave.exe' OR Name='KeyboardActivity.exe' OR Name='AudioBeat.exe'"
    $ids=@($launcher.Id)+@($health.pid)+@($list|Where-Object {
        ($_.Name -in 'KeyboardActivity.exe','AudioBeat.exe' -and $_.ParentProcessId -eq $health.pid) -or
        ($_.CommandLine -and $_.CommandLine.IndexOf($StudioProfile,[StringComparison]::OrdinalIgnoreCase) -ge 0)
    } | Select-Object -ExpandProperty ProcessId)
    Get-Process -Id $ids -ErrorAction SilentlyContinue
}
$values=@()
$cpuLast=@{}
$cpuSeconds=0
$cpuStart=$null
$frameTimer=[Diagnostics.Stopwatch]::StartNew()
$timer=[Diagnostics.Stopwatch]::StartNew()
$refresh=0
while($timer.Elapsed.TotalSeconds -lt $Seconds){
    if($timer.Elapsed.TotalSeconds -ge $refresh){
        $procs=Get-PrismProcesses
        $refresh=$timer.Elapsed.TotalSeconds+2
    }
    $resident=0L; $working=0L; $service=0L
    foreach($p in $procs){
        $p.Refresh()
        if($p.HasExited){continue}
        try{
            $privateBytes=[PrismFlowResident]::PrivateResident($p.Handle)
            $resident+=$privateBytes
            if($p.Id -eq $health.pid){$service=$privateBytes}
            $working+=$p.WorkingSet64
            $cpu=$p.TotalProcessorTime.TotalSeconds
            if($cpuLast.ContainsKey($p.Id)){$cpuSeconds+=[math]::Max(0.0,$cpu-$cpuLast[$p.Id])}
            $cpuLast[$p.Id]=$cpu
        }catch{if(-not $p.HasExited){throw}}
    }
    if($resident -lt 1){throw 'Private working set is unavailable on this Windows version'}
    $cpuEnd=$timer.Elapsed.TotalSeconds
    if($null -eq $cpuStart){$cpuStart=$cpuEnd}
    $values+=[pscustomobject]@{Resident=$resident;Working=$working;Service=$service}
    Start-Sleep -Milliseconds 175
}
$after=Invoke-RestMethod "$base/session"
$frameTimer.Stop()
$stats=$values | Measure-Object Resident -Average -Maximum
[pscustomobject]@{
    Processes=($procs.ProcessName -join ', ')
    Samples=$values.Count
    State=$after.state
    FramesSent=$after.frames-$health.session.frames
    FramesPerSecond=[math]::Round(($after.frames-$health.session.frames)/$frameTimer.Elapsed.TotalSeconds,1)
    LogicalProcessors=[Environment]::ProcessorCount
    CpuPercentOfSystem=if($cpuEnd -gt $cpuStart){[math]::Round(100*$cpuSeconds/($cpuEnd-$cpuStart)/[Environment]::ProcessorCount,2)}
    ServiceAverageMB=[math]::Round(($values | Measure-Object Service -Average).Average/1e6,1)
    CpuPercentOfOneCore=if($cpuEnd -gt $cpuStart){[math]::Round(100*$cpuSeconds/($cpuEnd-$cpuStart),1)}
    PrivateAverageMB=[math]::Round($stats.Average/1e6,1)
    PrivatePeakMB=[math]::Round($stats.Maximum/1e6,1)
    PrivatePeakMiB=[math]::Round($stats.Maximum/1MB,1)
    PeakIncludingSharedMB=[math]::Round(($values | Measure-Object Working -Maximum).Maximum/1e6,1)
}
