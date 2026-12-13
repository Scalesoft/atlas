#requires -Version 7
# Self-check of tests/PodmanHost.ps1 (local): pwsh tests/PodmanHost.selfcheck.ps1. Exits non-zero on the first failed check.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'PodmanHost.ps1')
function Assert([bool]$ok, [string]$what) { if (-not $ok) { Write-Host "FAIL $what"; exit 1 } else { Write-Host "ok   $what" } }

Assert ((ConvertTo-PodmanMachinePath 'C:\Work\a b\x') -eq '/mnt/c/Work/a b/x') 'a drive path as the machine names it'
Assert ($null -eq (ConvertTo-PodmanMachinePath '\\server\share\x')) 'a UNC path has no machine path'

$root = Join-Path ([System.IO.Path]::GetTempPath()) ('podman-host-check-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
try {
    $plain = New-Item -ItemType Directory -Force (Join-Path $root 'plain')
    if ($IsWindows) {
        $link = New-Item -ItemType Junction -Path (Join-Path $root 'link') -Target $plain.FullName
        Assert (Test-ReparseAncestor $link.FullName) 'a junction is a reparse point'
        Assert (Test-ReparseAncestor (Join-Path $link.FullName 'not/yet/there')) 'a path not created yet beneath a junction'
        Assert ((Test-ReparseAncestor $plain.FullName) -eq (Test-ReparseAncestor $root)) 'a plain folder adds no reparse point of its own'
        # Mirror: the excluded folder is neither copied nor removed in the target; everything else follows the source.
        $source = New-Item -ItemType Directory -Force (Join-Path $root 'source/node_modules/x')
        Set-Content (Join-Path $root 'source/a.txt') 'a'
        New-Item -ItemType Directory -Force (Join-Path $root 'target/node_modules/keep') | Out-Null
        Set-Content (Join-Path $root 'target/stale.txt') 'old'
        Sync-PodmanStage (Join-Path $root 'source') (Join-Path $root 'target') @('node_modules')
        Assert (Test-Path (Join-Path $root 'target/a.txt')) 'a source file reaches the stage'
        Assert (-not (Test-Path (Join-Path $root 'target/stale.txt'))) 'a file gone from the source goes from the stage'
        Assert (Test-Path (Join-Path $root 'target/node_modules/keep')) 'the stage keeps its own dependencies'
        Assert (-not (Test-Path (Join-Path $root 'target/node_modules/x'))) 'the source dependencies are not copied'
    }
    Assert (Test-PodmanReadable $plain.FullName) 'a physical folder is readable'
} finally {
    Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host 'PodmanHost self-check passed'
