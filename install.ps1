[CmdletBinding()]
param([switch]$AdoptIdentical)

$ErrorActionPreference = 'Stop'
$appHome = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME '.config\herdr-app' }
$appHome = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($appHome)

function Get-Entries {
    foreach ($mod in Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'mods')) {
        if (-not (Test-Path -LiteralPath (Join-Path $mod.FullName 'mod.json') -PathType Leaf)) {
            throw "Missing mod.json in $($mod.FullName)"
        }
        [pscustomobject]@{ Source = $mod; Relative = "mods\$($mod.Name)" }
    }
    $config = Join-Path $PSScriptRoot 'example-config'
    foreach ($subdir in '', 'layouts') {
        $dir = if ($subdir) { Join-Path $config $subdir } else { $config }
        foreach ($file in Get-ChildItem -LiteralPath $dir -File -Filter '*.json') {
            $relative = if ($subdir) { Join-Path $subdir $file.Name } else { $file.Name }
            if ($relative -eq 'keys.mac.json') { continue }
            [pscustomobject]@{ Source = $file; Relative = $relative }
        }
    }
}

# Check all conflicts before moving any originals or creating links.
$pending = foreach ($entry in Get-Entries) {
    $source = $entry.Source
    $dest = Join-Path $appHome $entry.Relative
    $existing = Get-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue
    if ($existing) {
        if ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            if ($existing.LinkType -in 'SymbolicLink', 'Junction' -and $existing.Target) {
                $target = [IO.Path]::Combine((Split-Path -Parent $dest), @($existing.Target)[0])
                if ([IO.Path]::GetFullPath($target) -eq $source.FullName) { continue }
            }
        } elseif ($entry.Relative -eq 'settings.json' -and -not $existing.PSIsContainer) {
            $saved = Join-Path $appHome 'settings.old.json'
            if (Get-Item -LiteralPath $saved -Force -ErrorAction SilentlyContinue) {
                throw "Backup already exists. Move $saved aside first."
            }
            [pscustomobject]@{ Entry = $entry; Dest = $dest; SettingsBackup = $saved }
            continue
        } elseif ($AdoptIdentical -and -not $source.PSIsContainer -and -not $existing.PSIsContainer) {
            $original = Get-FileHash -LiteralPath $dest
            if ($original.Hash -eq (Get-FileHash -LiteralPath $source.FullName).Hash) {
                [pscustomobject]@{ Entry = $entry; Dest = $dest; Adopt = $true }
                continue
            }
        }
        throw "Move $dest aside first."
    }
    [pscustomobject]@{ Entry = $entry; Dest = $dest; Adopt = $false }
}

$backup = $null
foreach ($item in $pending) {
    $dest = $item.Dest
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $dest))
    $saved = $item.SettingsBackup
    if ($item.Adopt) {
        if (-not $backup) {
            $backup = Join-Path $appHome ("config-backup." + [guid]::NewGuid())
            Write-Host "Backing up original files to $backup"
        }
        $saved = Join-Path $backup $item.Entry.Relative
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $saved))
    }
    if ($saved) { [IO.File]::Move($dest, $saved) }
    try {
        New-Item -ItemType SymbolicLink -Path $dest -Target $item.Entry.Source.FullName | Out-Null
    } catch {
        if ($saved) { [IO.File]::Move($saved, $dest) }
        throw
    }
    if ($item.SettingsBackup) {
        Write-Warning "Linked the repository settings at $dest. Your previous settings are in $saved."
    }
}
