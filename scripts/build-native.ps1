$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$binDir = Join-Path $root 'bin'
New-Item -ItemType Directory -Force -Path $binDir | Out-Null

$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
    throw "C# compiler not found at $csc"
}

$activityOut = Join-Path $binDir 'KeyboardActivity.exe'
$activitySrc = Join-Path $root 'tools\KeyboardActivity.cs'
Write-Host 'Building bin\KeyboardActivity.exe...'
& $csc /nologo /optimize+ /target:exe /r:System.Windows.Forms.dll "/out:$activityOut" "$activitySrc"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$audioOut = Join-Path $binDir 'AudioBeat.exe'
$audioSrc = Join-Path $root 'tools\AudioBeat.cs'
if (Test-Path $audioSrc) {
    Write-Host 'Building bin\AudioBeat.exe...'
    & $csc /nologo /optimize+ /target:exe "/out:$audioOut" "$audioSrc"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

$appSource = Join-Path $root 'app\PrismFlowApp.cs'
if (Test-Path $appSource) {
    $appOut = Join-Path $root 'PrismFlow.exe'
    $appIcon = Join-Path $root 'public\prismflow.ico'
    Write-Host 'Building PrismFlow.exe...'
    & $csc /nologo /optimize+ /target:winexe `
        /r:System.Windows.Forms.dll `
        /r:System.Drawing.dll `
        /r:System.Net.Http.dll `
        /r:System.Web.Extensions.dll `
        "/win32icon:$appIcon" `
        "/out:$appOut" `
        "$appSource" (Join-Path $root 'app\QuickWindow.cs')
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host 'Native build complete.'
