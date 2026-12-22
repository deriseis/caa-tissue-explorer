# Finishes the tiles that run-tiles.ps1 stopped for low physical memory (2026-12-22: H21.33.014 deep-1 and deep-2,
# ~332k molecules, the largest tiles; both stopped within the first minute even with ~14 GB physical free).
# SAME Laminar command and settings as run-tiles.ps1 (processor, --precision bfloat16 [float32 in effect on a CPU], --offsets 8, --lattice-um 8, 12 threads,
# BelowNormal). Only the safety rule differs: no physical-memory stop line (Windows may page to the 23 GB pagefile);
# the commit check stays (stop if commit free < 3 GB), so the machine can never run out of memory.
# Records peak memory per tile in results\tiles\big-tiles.md. One tile at a time; refuses if any Laminar job is running.
param([string[]]$Names = @('sea-ad-mtg-H21.33.014-1217501462-deep-1', 'sea-ad-mtg-H21.33.014-1217501462-deep-2'))
$ErrorActionPreference = 'Continue'
Remove-Item Env:LAMINAR_GPU -ErrorAction SilentlyContinue
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'
$env:OMP_NUM_THREADS = '12'; $env:MKL_NUM_THREADS = '12'
$P = if ($env:CAA_ROOT) { $env:CAA_ROOT } else { Split-Path $PSScriptRoot -Parent }; $Out = Join-Path $P 'results\tiles'
# release copy: project root above = CAA_ROOT or this repository (original: a fixed machine path)
# Release copy: LAMINAR_LAUNCHER = a command that runs Laminar as
#   <launcher> <transcripts.csv> --out <folder> --offsets 8 --lattice-um 8 --precision bfloat16
# (the original pointed at a local wrapper script by fixed path). See the README.
$Launcher = $env:LAMINAR_LAUNCHER
if (-not $Launcher) { Write-Output 'Set LAMINAR_LAUNCHER first (see README).'; exit 1 }
$Report = Join-Path $Out 'big-tiles.md'
if (Test-Path (Join-Path $Out 'run.lock')) { Write-Output 'run-tiles.ps1 lock present; not starting.'; exit 1 }
if (Get-CimInstance Win32_Process -Filter "Name='laminar.exe'") { Write-Output 'A Laminar job is already running; not starting.'; exit 1 }
function Get-Mem { try { $os = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
    return @{ Phys = $os.FreePhysicalMemory / 1MB; Commit = $os.FreeVirtualMemory / 1MB } } catch { return @{ Phys = 0; Commit = 0 } } }
function Get-Tree($id, $since) { $id
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" | Where-Object { $_.CreationDate -ge $since } | ForEach-Object { Get-Tree $_.ProcessId $_.CreationDate } }
Add-Content $Report "`n## Run $(Get-Date -Format 'yyyy-MM-dd HH:mm') (no physical stop line; commit stop < 3 GB)`n| Tile | Result | Minutes | Peak private GB | Min physical free GB | Min commit free GB |`n|---|---|---|---|---|---|"
foreach ($name in $Names) {
    $dest = Join-Path $Out $name
    if (Test-Path (Join-Path $dest 'DONE')) { Add-Content $Report "| $name | already done | | | | |"; continue }
    if (Test-Path $dest) { Rename-Item $dest "$name.failed-$(Get-Date -Format 'yyyyMMdd-HHmmss')" }
    $sec = $name -replace '-(upper|deep)-\d$', ''; $tile = $name.Substring($sec.Length + 1)
    $csv = Join-Path $P "data\$sec\tiles\$tile.csv"
    $m = Get-Mem; $w = 0
    while (($m.Phys -lt 6 -or $m.Commit -lt 8) -and $w -lt 3600) { Start-Sleep 30; $w += 30; $m = Get-Mem }
    $t0 = Get-Date; $log = Join-Path $Out "$name.log"
    $proc = Start-Process cmd -WindowStyle Hidden -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err" `
        -ArgumentList '/c', "`"`"$Launcher`" `"$csv`" --out `"$dest`" --offsets 8 --lattice-um 8 --precision bfloat16`""
    $null = $proc.Handle
    $start = (Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.Id)").CreationDate
    $peak = 0.0; $minP = 999.0; $minC = 999.0; $killed = $false
    while (-not $proc.HasExited) {
        Start-Sleep 4
        $priv = 0.0
        Get-Tree $proc.Id $start | ForEach-Object { try { $q = Get-Process -Id $_ -ErrorAction Stop
            if ($q.PriorityClass -ne 'BelowNormal') { $q.PriorityClass = 'BelowNormal' }; $priv += $q.PrivateMemorySize64 / 1GB } catch {} }
        $m = Get-Mem; $peak = [Math]::Max($peak, $priv); $minP = [Math]::Min($minP, $m.Phys); $minC = [Math]::Min($minC, $m.Commit)
        if ($m.Commit -lt 3) { Get-Tree $proc.Id $start | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }; $killed = $true; break }
    }
    $min = [Math]::Round(((Get-Date) - $t0).TotalMinutes, 1)
    if ($killed) { $res = 'STOPPED (commit free < 3 GB)' }
    elseif ($proc.ExitCode -eq 0 -and (Test-Path (Join-Path $dest 'field.npz'))) {
        Set-Content (Join-Path $dest 'DONE') "$(Get-Date -Format s) device=cpu precision=bfloat16 offsets=8 lattice_um=8"; $res = 'done' }
    else { $res = "FAILED (exit $($proc.ExitCode); see $name.log.err)" }
    Add-Content $Report ("| $name | $res | $min | {0:N1} | {1:N1} | {2:N1} |" -f $peak, $minP, $minC)
}
Add-Content $Report "Finished $(Get-Date -Format 'yyyy-MM-dd HH:mm')."
