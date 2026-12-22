# Runs Laminar on every picked tile (data\sea-ad-mtg-*\tiles\{upper,deep}-N.csv), processor only, one tile at a time,
# passing --precision bfloat16 for every tile (chosen 2026-12-22 03:10 after a float32 run went past 10 GB; release note: on a CPU
# Laminar 1.0.1 computes in float32 whatever this flag says, and every field records precision float32, see docs\FINDINGS.md section 2),
# with 8 grid placements (--offsets 8; 1 placement leaves a 128/64 um grid artifact, found 2026-12-22) and a fixed 8 um lattice.
# Order is round-robin (upper-1, deep-1, upper-2, deep-2; CAA and control donors alternating) so any stopping point is balanced.
# Resumable: a tile is done only when its DONE marker exists (written after exit code 0 + field.npz).
# Memory-safe (absolute numbers, checked every 4 s): before a tile, waits for >= 6 GB physical and >= 8 GB commit free;
# stops the tile if physical free < 1 GB (was 2 GB until 2026-12-22 05:22: 3 tiles stopped by brief spikes from other programs; 23 GB pagefile + the commit check keep this safe) or commit free < 3 GB. A tile that can't start within 1 hour is SKIPPED.
# Tiles stopped for memory are retried once at the end. Single instance (lock file). Below-normal priority.
# Progress: results\tiles\STATUS.md
$ErrorActionPreference = 'Continue'
Remove-Item Env:LAMINAR_GPU -ErrorAction SilentlyContinue          # processor only, never the graphics card
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'               # children inherit it
$P = if ($env:CAA_ROOT) { $env:CAA_ROOT } else { Split-Path $PSScriptRoot -Parent }   # release copy: project root (original: a fixed machine path); default = this repository
$Out = Join-Path $P 'results\tiles'
# Release copy: LAMINAR_LAUNCHER = a command that runs Laminar as
#   <launcher> <transcripts.csv> --out <folder> --offsets 8 --lattice-um 8 --precision bfloat16
# (the original pointed at a local wrapper script by fixed path). See the README.
$Launcher = $env:LAMINAR_LAUNCHER
if (-not $Launcher) { Write-Output 'Set LAMINAR_LAUNCHER first (see README).'; exit 1 }
$CAA = 'H21.33.006','H21.33.012','H21.33.015','H21.33.022','H20.33.004','H21.33.025','H21.33.028','H21.33.031','H21.33.032','H21.33.040'
New-Item -ItemType Directory -Force $Out | Out-Null
$Lock = Join-Path $Out 'run.lock'
if (Test-Path $Lock) {
    $old = Get-Content $Lock -ErrorAction SilentlyContinue
    if ($old) { $op = Get-Process -Id ([int]$old) -ErrorAction SilentlyContinue
                if ($op -and $op.ProcessName -match 'powershell') { Write-Output "Already running (PID $old)."; exit 1 } }
}
if (Get-CimInstance Win32_Process -Filter "Name='laminar.exe'") { Write-Output "A Laminar job is already running; not starting."; exit 1 }
Set-Content $Lock $PID
$env:OMP_NUM_THREADS = '12'; $env:MKL_NUM_THREADS = '12'   # 12 of 24 logical cores (raised from 8 at 2026-12-22 ~04:00 after 4 tiles; thread count does not change the method)
$Status = Join-Path $Out 'STATUS.md'

# Round-robin order
$all = Get-ChildItem (Join-Path $P 'data') -Directory -Filter 'sea-ad-mtg-*' | ForEach-Object {
    Get-ChildItem (Join-Path $_.FullName 'tiles') -Filter '*.csv' -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -match '^(upper|deep)-\d$' } }
$tiles = New-Object System.Collections.Generic.List[object]
foreach ($k in 'upper-1','deep-1','upper-2','deep-2') {
    $set = @($all | Where-Object { $_.BaseName -eq $k })
    $case = @($set | Where-Object { $d = ($_.Directory.Parent.Name -split '-')[3]; $CAA -contains $d })
    $ctrl = @($set | Where-Object { $d = ($_.Directory.Parent.Name -split '-')[3]; -not ($CAA -contains $d) })
    for ($i = 0; $i -lt [Math]::Max($case.Count, $ctrl.Count); $i++) {
        if ($i -lt $case.Count) { $tiles.Add($case[$i]) }; if ($i -lt $ctrl.Count) { $tiles.Add($ctrl[$i]) } }
}
$rows = New-Object System.Collections.Generic.List[string]
function Write-Status($note) {
    $t = @("# Laminar tile run (processor, bfloat16, 8 placements, 8 um lattice)", "", "Updated $(Get-Date -Format 'yyyy-MM-dd HH:mm'). $note", "",
           "| Tile | Result | Minutes |", "|---|---|---|") + $rows
    [IO.File]::WriteAllLines($Status, $t, (New-Object Text.UTF8Encoding $false))
}
function Get-Mem {
    try { $os = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
          return @{ Phys = $os.FreePhysicalMemory / 1MB; Commit = $os.FreeVirtualMemory / 1MB } }
    catch { return @{ Phys = 0; Commit = 0 } }          # a failed reading counts as "not enough", never as "fine"
}
function Get-Tree($id, $since) {   # only real children: created at or after their parent (guards against PID reuse)
    $id
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" | Where-Object { $_.CreationDate -ge $since } |
        ForEach-Object { Get-Tree $_.ProcessId $_.CreationDate }
}
function Invoke-Tile($t) {
    $name = "$($t.Directory.Parent.Name)-$($t.BaseName)"
    $dest = Join-Path $Out $name
    if (Test-Path (Join-Path $dest 'DONE')) { return @{ Name = $name; Res = 'already done'; Min = '' } }
    if (Test-Path $dest) {
        try { Rename-Item $dest "$name.failed-$(Get-Date -Format 'yyyyMMdd-HHmmss')" -ErrorAction Stop }
        catch { return @{ Name = $name; Res = 'SKIPPED (could not move aside a partial folder)'; Min = '' } } }
    Write-Status "Waiting for memory: $name"
    $ready = $false; $waited = 0
    while (-not $ready -and $waited -lt 3600) { $m = Get-Mem; if ($m.Phys -ge 6 -and $m.Commit -ge 8) { $ready = $true } else { Start-Sleep 30; $waited += 30 } }
    if (-not $ready) { return @{ Name = $name; Res = 'SKIPPED (not enough free memory for 1 hour)'; Min = '' } }
    Write-Status "Running: $name"
    $t0 = Get-Date; $log = Join-Path $Out "$name.log"
    $script:proc = Start-Process cmd -WindowStyle Hidden -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err" `
        -ArgumentList '/c', "`"`"$Launcher`" `"$($t.FullName)`" --out `"$dest`" --offsets 8 --lattice-um 8 --precision bfloat16`""
    $null = $script:proc.Handle
    $start = (Get-CimInstance Win32_Process -Filter "ProcessId=$($script:proc.Id)").CreationDate
    $killed = $false
    while (-not $script:proc.HasExited) {
        Start-Sleep 4
        Get-Tree $script:proc.Id $start | ForEach-Object { try { $q = Get-Process -Id $_ -ErrorAction Stop; if ($q.PriorityClass -ne 'BelowNormal') { $q.PriorityClass = 'BelowNormal' } } catch {} }
        $m = Get-Mem
        if ($m.Phys -lt 1 -or $m.Commit -lt 3) {
            Get-Tree $script:proc.Id $start | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }; $killed = $true; break }
    }
    $min = [Math]::Round(((Get-Date) - $t0).TotalMinutes, 1)
    if ($killed) { $res = 'STOPPED (memory low)'; Start-Sleep 60 }
    elseif ($script:proc.ExitCode -eq 0 -and (Test-Path (Join-Path $dest 'field.npz'))) {
        Set-Content (Join-Path $dest 'DONE') "$(Get-Date -Format s) device=cpu precision=bfloat16 offsets=8 lattice_um=8"; $res = 'done' }
    else { $res = "FAILED (exit $($script:proc.ExitCode); see $name.log.err)" }
    $script:proc = $null
    return @{ Name = $name; Res = $res; Min = $min }
}
$script:proc = $null
try {
    Write-Status "Starting: $($tiles.Count) tiles."
    $retry = New-Object System.Collections.Generic.List[object]
    foreach ($t in $tiles) {
        $r = Invoke-Tile $t; $rows.Add("| $($r.Name) | $($r.Res) | $($r.Min) |"); Write-Status "Running."
        if ($r.Res -like 'STOPPED*') { $retry.Add($t) }
    }
    foreach ($t in $retry) { $r = Invoke-Tile $t; $rows.Add("| $($r.Name) (retry) | $($r.Res) | $($r.Min) |"); Write-Status "Retrying." }
    $done = @($tiles | Where-Object { Test-Path (Join-Path (Join-Path $Out "$($_.Directory.Parent.Name)-$($_.BaseName)") 'DONE') })
    $missing = @($tiles | Where-Object { $done -notcontains $_ } | ForEach-Object { "$($_.Directory.Parent.Name)-$($_.BaseName)" })
    Write-Status ("Finished. $($done.Count) of $($tiles.Count) done." + $(if ($missing.Count) { " Missing: " + ($missing -join ', ') } else { '' }))
}
finally {
    if ($script:proc -and -not $script:proc.HasExited) { Get-Tree $script:proc.Id ([datetime]::MinValue) | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } }
    Remove-Item $Lock -ErrorAction SilentlyContinue
}
