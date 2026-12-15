$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$target = Join-Path $root 'DotCode.cmd'
if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { throw 'DotCode.cmd was not found.' }
$desktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
if (-not $desktop -or -not (Test-Path -LiteralPath $desktop -PathType Container)) { throw 'Windows Desktop is not available.' }
$link = Join-Path $desktop 'DotCode.lnk'
$sh = New-Object -ComObject WScript.Shell
if (Test-Path -LiteralPath $link) {
    $old = $sh.CreateShortcut($link)
    if ($old.TargetPath -ne $target) { throw 'An unrelated DotCode shortcut already exists.' }
}
$shortcut = $sh.CreateShortcut($link)
$shortcut.TargetPath = $target
$shortcut.WorkingDirectory = $root
$shortcut.Description = 'Open DotCode in its own window'
$shortcut.WindowStyle = 7
$shortcut.Save()
Write-Output $link