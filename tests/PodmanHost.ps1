# Paths a Podman machine reads from this Windows host (dot-sourced by tests/browser/e2e-podman.ps1 and tests/upgrade/upgrade-podman.ps1).
# The machine (WSL) sees the Windows drives over a 9p mount at /mnt/<drive>, which cannot follow every reparse point: a folder that is
# a junction to a volume without a drive letter (a Dev Drive mounted into a folder, say) cannot be read there, nor anything beneath it.
# Such a path is staged: its files are mirrored into a physical directory the machine reads. Local developer scripts only; on Linux
# (CI) every path is read as it is. ATLAS_PODMAN_STAGE names another stage root than the temp directory.

$script:PodmanReadableCache = @{}

# The path as the machine names it: C:\Work\atlas → /mnt/c/Work/atlas. Null for a path without a drive letter (UNC).
function ConvertTo-PodmanMachinePath([string]$Path) {
    $full = [System.IO.Path]::GetFullPath($Path)
    if ($full -notmatch '^[A-Za-z]:\\') { return $null }
    return '/mnt/' + [char]::ToLowerInvariant($full[0]) + $full.Substring(2).Replace('\', '/')
}

# Whether $Path, or the nearest folder that exists on its way, or one of their parents, is a reparse point (junction, link, mount).
function Test-ReparseAncestor([string]$Path) {
    $current = [System.IO.Path]::GetFullPath($Path)
    while ($current -and -not (Test-Path -LiteralPath $current)) { $current = Split-Path -Parent $current }
    for ($item = if ($current) { Get-Item -LiteralPath $current -Force } else { $null }; $item; ) {
        if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { return $true }
        $item = if ($item -is [System.IO.FileInfo]) { $item.Directory } else { $item.Parent }
    }
    return $false
}

# Whether the Podman machine can read $Path: always on Linux and for a path without a reparse point; otherwise asked of the machine.
function Test-PodmanReadable([string]$Path) {
    if (-not $IsWindows) { return $true }
    $full = [System.IO.Path]::GetFullPath($Path)
    if ($script:PodmanReadableCache.ContainsKey($full)) { return $script:PodmanReadableCache[$full] }
    $readable = $true
    $machinePath = ConvertTo-PodmanMachinePath $full
    if ($machinePath -and (Test-ReparseAncestor $full)) {
        # The nearest existing folder, as a path not created yet is read through it.
        $probe = $full
        while ($probe -and -not (Test-Path -LiteralPath $probe)) { $probe = Split-Path -Parent $probe }
        $quoted = "'" + (ConvertTo-PodmanMachinePath $probe).Replace("'", "'\''") + "'"
        & podman machine ssh "test -r $quoted && ls $quoted >/dev/null" *> $null
        $readable = $LASTEXITCODE -eq 0
    }
    $script:PodmanReadableCache[$full] = $readable
    return $readable
}

# A physical root for staged copies, which the machine reads; one per checkout, so runs from two worktrees do not mirror over each other.
function Get-PodmanStageRoot {
    $checkout = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path.ToLowerInvariant()
    $key = [System.BitConverter]::ToString([System.Security.Cryptography.SHA256]::HashData([System.Text.Encoding]::UTF8.GetBytes($checkout)), 0, 6).Replace('-', '').ToLowerInvariant()
    $root = if ($env:ATLAS_PODMAN_STAGE) { $env:ATLAS_PODMAN_STAGE } else { Join-Path ([System.IO.Path]::GetTempPath()) "atlas-podman-stage-$key" }
    New-Item -ItemType Directory -Force $root | Out-Null
    if (-not (Test-PodmanReadable $root)) { throw "The Podman machine cannot read the stage root $root either; set ATLAS_PODMAN_STAGE to a physical directory." }
    return (Resolve-Path -LiteralPath $root).Path
}

# Mirrors $Source (a folder) into $Target, leaving out the folders named in $Exclude; unchanged files are not copied again.
function Sync-PodmanStage([string]$Source, [string]$Target, [string[]]$Exclude = @()) {
    New-Item -ItemType Directory -Force $Target | Out-Null
    $arguments = @($Source, $Target, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:2', '/W:1')
    if ($Exclude) { $arguments += @('/XD') + $Exclude }
    & robocopy @arguments | Out-Null
    # robocopy: below 8 is success (1 copied, 2 extra files removed, 3 both …).
    if ($LASTEXITCODE -ge 8) { throw "Copying $Source to the Podman stage $Target failed (robocopy $LASTEXITCODE)." }
    $global:LASTEXITCODE = 0
}

# $Path itself when the machine reads it; otherwise a staged copy of the folder (or of the file's folder, the file returned in it).
function Get-PodmanReadablePath([string]$Path, [string]$Name) {
    if (Test-PodmanReadable $Path) { return $Path }
    $full = (Resolve-Path -LiteralPath $Path).Path
    $isFile = Test-Path -LiteralPath $full -PathType Leaf
    $folder = if ($isFile) { Split-Path -Parent $full } else { $full }
    $target = Join-Path (Get-PodmanStageRoot) $Name
    Sync-PodmanStage $folder $target
    Write-Host "$full is beneath a reparse point the Podman machine cannot read; staged to $target"
    return $(if ($isFile) { Join-Path $target (Split-Path -Leaf $full) } else { $target })
}

# The checkout as the pods read it: $Repo when the machine reads it; otherwise a physical stage of what the pods mount, the tests folder
# (browser and upgrade tests, their fixtures) without dependencies and build outputs, and the browser tests' dependencies installed by
# npm ci there whenever package-lock.json changes. Outputs written under it stay there.
function Get-PodmanCheckout([string]$Repo) {
    if (Test-PodmanReadable $Repo) { return $Repo }
    $hash = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData([System.Text.Encoding]::UTF8.GetBytes($Repo.ToLowerInvariant()))).Substring(0, 12)
    $stage = Join-Path (Get-PodmanStageRoot) "checkout-$hash"
    $tests = Join-Path $stage 'tests/browser'
    Sync-PodmanStage (Join-Path $Repo 'tests') (Join-Path $stage 'tests') @('node_modules', 'bin', 'obj', 'test-results', 'playwright-report', 'TestResults')
    $lock = (Get-FileHash -LiteralPath (Join-Path $Repo 'tests/browser/package-lock.json')).Hash
    $marker = Join-Path $tests 'node_modules/.atlas-package-lock'
    if (-not (Test-Path -LiteralPath $marker) -or (Get-Content -LiteralPath $marker -Raw).Trim() -ne $lock) {
        Write-Host "Installing the browser test dependencies in the Podman stage $tests"
        & npm ci --prefix $tests --no-audit --no-fund | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "npm ci in the Podman stage $tests failed." }
        Set-Content -LiteralPath $marker -Value $lock
    }
    Write-Host "$Repo is beneath a reparse point the Podman machine cannot read; the pods read the stage $stage"
    return $stage
}
