$ErrorActionPreference = 'Stop'
$stage = $env:GOBLIN_UPDATE_STAGE
$target = $env:GOBLIN_UPDATE_TARGET
$source = [IO.Path]::Combine($stage, 'package', 'Goblinworks')
$previous = [IO.Path]::Combine($stage, 'previous')
$manifest = [IO.Path]::Combine($stage, 'files.json')
$handoff = [IO.Path]::Combine($stage, 'handed-off')

function Write-Problem([string]$message) {
    [IO.File]::WriteAllText($env:GOBLIN_UPDATE_ERROR, $message)
}

function Check-Path([string]$path) {
    # Never follow an unrelated junction or symbolic link while replacing files.
    $cursor = $path
    while ($cursor -and $cursor -ne $target) {
        if (Test-Path -LiteralPath $cursor) {
            $entry = Get-Item -Force -LiteralPath $cursor
            if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw 'An installed file or directory is a link. Update from a regular installation folder.'
            }
        }
        $cursor = [IO.Path]::GetDirectoryName($cursor)
    }
}

function Retry-Move([scriptblock]$action) {
    for ($i = 0; ; $i++) {
        try { & $action; return }
        catch [IO.IOException] {
            if ($i -ge 15) { throw }
            Start-Sleep -Milliseconds 250
        }
    }
}

function Undo-Files([string]$dir) {
    $record = [IO.Path]::Combine($dir, 'files.json')
    # The complete originals exist before the first installed file changes.
    if (![IO.File]::Exists($record)) { return }
    $saved = [IO.Path]::Combine($dir, 'previous')
    $entries = Get-Content -LiteralPath $record -Encoding UTF8 -Raw | ConvertFrom-Json
    foreach ($entry in $entries) {
        $dst = [IO.Path]::GetFullPath([IO.Path]::Combine($target, $entry.file))
        if (!$dst.StartsWith($target + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid backup path.' }
        Check-Path $dst
        if ($entry.existed) {
            $restore = [IO.Path]::Combine($dir, 'restore.tmp')
            [IO.File]::Copy([IO.Path]::Combine($saved, $entry.file), $restore, $true)
            if ([IO.File]::Exists($dst)) { Retry-Move { [IO.File]::Replace($restore, $dst, [System.Management.Automation.Language.NullString]::Value, $true) } }
            else { [IO.File]::Move($restore, $dst) }
        } elseif ([IO.File]::Exists($dst)) {
            [IO.File]::Delete($dst)
        }
    }
}

$modified = $false
try {
    [IO.File]::WriteAllText([IO.Path]::Combine($stage, 'helper-pid'), [string]$PID)
    $parent = Get-Process -Id ([int]$env:GOBLIN_UPDATE_PARENT) -ErrorAction SilentlyContinue
    if ($parent -and !$parent.WaitForExit(180000)) { throw 'Goblinworks is still open.' }
    if ($env:GOBLIN_UPDATE_RECOVER) {
        Undo-Files $stage
        [IO.File]::Delete($manifest)
        Remove-Item -LiteralPath $previous -Recurse -Force
        $env:GOBLIN_UPDATE_RECOVER = ''
    }
    $files = @(Get-ChildItem -LiteralPath $source -Force -Recurse -File)
    if (!$files.Count) { throw 'The verified package is empty.' }
    $entries = @(
        foreach ($file in $files) {
            if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected link in the update.' }
            $name = $file.FullName.Substring($source.Length + 1)
            $dst = [IO.Path]::Combine($target, $name)
            Check-Path $dst
            if ([IO.Directory]::Exists($dst)) { throw 'An installed file path is already a directory.' }
            $existed = [IO.File]::Exists($dst)
            if ($existed) {
                $saved = [IO.Path]::Combine($previous, $name)
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($saved))
                [IO.File]::Copy($dst, $saved)
            }
            [PSCustomObject]@{file=$name; existed=$existed}
        }
    )
    $tempRecord = $manifest + '.tmp'
    [IO.File]::WriteAllText($tempRecord, (ConvertTo-Json -InputObject $entries -Compress))
    [IO.File]::Move($tempRecord, $manifest)
    $modified = $true
    # Commit the version-bearing archive only after the rest of the runtime.
    $ordered = @($entries | Where-Object { $_.file -ne 'resources\app.asar' }) + @($entries | Where-Object { $_.file -eq 'resources\app.asar' })
    foreach ($entry in $ordered) {
        $dst = [IO.Path]::Combine($target, $entry.file)
        $src = [IO.Path]::Combine($source, $entry.file)
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dst))
        if ($entry.existed) { Retry-Move { [IO.File]::Replace($src, $dst, [System.Management.Automation.Language.NullString]::Value, $true) } }
        else { Retry-Move { [IO.File]::Move($src, $dst) } }
    }
} catch {
    $problem = $_.Exception.Message
    try {
        if ($modified) { Undo-Files $stage }
        # If a previous recovery could not finish, retain both sets of files.
        if (!$env:GOBLIN_UPDATE_RECOVER) {
            [IO.File]::Delete($handoff)
        }
        Write-Problem ("Could not install the update. " + $problem)
    } catch { Write-Problem ("Could not restore every app file. Previous files are saved in " + $previous) }
    exit 1
}
[IO.File]::WriteAllText([IO.Path]::Combine($stage, 'completed'), '1')
if ([IO.File]::Exists([IO.Path]::Combine($stage, 'reopen'))) { $env:GOBLIN_UPDATE_RELAUNCH = '1' }
try { Remove-Item -LiteralPath $stage -Recurse -Force } catch { }
if ($env:GOBLIN_UPDATE_RELAUNCH -eq '1') {
    try { Start-Process -FilePath ([IO.Path]::Combine($target, 'Goblinworks.exe')) -WorkingDirectory $target }
    catch { Write-Problem 'Update installed. Open Goblinworks to continue.' }
}
