param(
    [Parameter(Mandatory=$true)][int[]]$RootIds,
    [int]$Samples = 9,
    [int]$IntervalSeconds = 1
)
$ErrorActionPreference = 'Stop'
$rows = @()
$created = @{}
for ($i = 0; $i -lt $Samples; $i++) {
    $processes = @(Get-CimInstance Win32_Process)
    $memory = @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process)
    foreach ($rootId in $RootIds) {
        $root = $processes | Where-Object { [int]$_.ProcessId -eq $rootId }
        if (-not $root) { throw "Process $rootId exited during sampling" }
        $identity = $root.CreationDate.ToString('o')
        if ($created.ContainsKey($rootId) -and $created[$rootId] -ne $identity) { throw "Process ID $rootId was reused" }
        $created[$rootId] = $identity
        $ids = @($rootId)
        do {
            $next = @($processes | Where-Object {
                $ids -contains [int]$_.ParentProcessId -and $ids -notcontains [int]$_.ProcessId -and $_.CreationDate -ge $root.CreationDate
            } | ForEach-Object { [int]$_.ProcessId })
            $ids += $next
        } while ($next.Count -gt 0)
        $selected = @($memory | Where-Object { $ids -contains [int]$_.IDProcess })
        $missing = @($ids | Where-Object { $selected.IDProcess -notcontains $_ })
        if ($missing.Count) { throw "Missing process metrics: $missing" }
        $rows += [pscustomobject]@{
            sample = $i
            timestamp = [DateTime]::UtcNow.ToString('o')
            root = $rootId
            privateWorkingSet = ($selected | Measure-Object WorkingSetPrivate -Sum).Sum
            privateBytes = ($selected | Measure-Object PrivateBytes -Sum).Sum
            workingSet = ($selected | Measure-Object WorkingSet -Sum).Sum
            detail = @($selected | ForEach-Object {
                [pscustomobject]@{ name=$_.Name; pid=$_.IDProcess; privateWorkingSet=$_.WorkingSetPrivate; privateBytes=$_.PrivateBytes }
            })
        }
    }
    if ($i -lt ($Samples - 1)) { Start-Sleep -Seconds $IntervalSeconds }
}
$rows | ConvertTo-Json -Depth 6 -Compress
