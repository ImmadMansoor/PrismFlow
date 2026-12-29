# Read the existing HP keyboard color table only. No firmware writes.
# Protocol reference: OmenMon/OmenMon Hardware/BiosData.cs and Hardware/BiosCtl.cs
$ErrorActionPreference = 'Stop'
$namespace = 'root/wmi'
$controller = Get-CimInstance -Namespace $namespace -ClassName hpqBIntM | Select-Object -First 1
if (!$controller) { throw 'HP BIOS interface unavailable' }
$request = New-CimInstance -Namespace $namespace -ClassName hpqBDataIn -ClientOnly -Property @{
    Sign = [byte[]](83,69,67,85)
    Command = [uint32]0x20009
    CommandType = [uint32]2
    Size = [uint32]4
    hpqBData = [byte[]](0,0,0,0)
}
$response = Invoke-CimMethod -InputObject $controller -MethodName hpqBIOSInt128 -Arguments @{InData=$request}
$data = $response.OutData.hpqBData
if ($response.OutData.rwReturnCode -ne 0 -or $data.Length -lt 37 -or $data[0] -ne 3) {
    throw 'No confirmed four-zone HP color table'
}
$colors = foreach ($i in 0..3) {
    $offset = 25 + $i*3
    '#{0:x2}{1:x2}{2:x2}' -f $data[$offset],$data[($offset+1)],$data[($offset+2)]
}
[pscustomobject]@{device='HP OMEN'; zones=4; colors=$colors} | ConvertTo-Json -Compress
