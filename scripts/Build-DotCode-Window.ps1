$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$build = Join-Path $root '.dotcode/windows-shell'
$null = New-Item -ItemType Directory -Path $build -Force
$version = '1.0.3179.45'
$sha256 = '70BD381C5D67F97A6A80294001CDE125AB5B24B6D36098AD901D8E15EFD752D0'
$sdk = Join-Path $build ('Microsoft.Web.WebView2.' + $version + '.nupkg')
if (-not (Test-Path -LiteralPath $sdk -PathType Leaf)) {
    $uri = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
    $download = $sdk + '.download'
    & curl.exe --fail --silent --show-error --proto '=https' --proto-redir '=https' --max-time 90 --location $uri --output $download
    if ($LASTEXITCODE -ne 0) { throw 'Could not download the Microsoft WebView2 SDK.' }
    if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $sha256) { throw 'Unexpected WebView2 SDK checksum.' }
    Move-Item -LiteralPath $download -Destination $sdk
}
if ((Get-FileHash -LiteralPath $sdk -Algorithm SHA256).Hash -ne $sha256) { throw 'Unexpected WebView2 SDK checksum.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$src = Join-Path $PSScriptRoot 'workspace/DotCodeWindow.cs'
# Use a content-keyed output; a currently open release does not block building an update.
$out = Join-Path $build ((Get-FileHash -LiteralPath $src -Algorithm SHA256).Hash.Substring(0, 16).ToLowerInvariant())
$null = New-Item -ItemType Directory -Path $out -Force
$archive = [IO.Compression.ZipFile]::OpenRead($sdk)
try {
    foreach ($entryName in @('lib/net462/Microsoft.Web.WebView2.Core.dll', 'lib/net462/Microsoft.Web.WebView2.WinForms.dll', 'build/native/x64/WebView2Loader.dll')) {
        $entry = $archive.GetEntry($entryName)
        if ($null -eq $entry) { throw "WebView2 SDK file missing." }
        $file = Join-Path $out ([IO.Path]::GetFileName($entryName))
        if (!(Test-Path -LiteralPath $file)) { [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $file) }
    }
} finally { $archive.Dispose() }
$exe = Join-Path $out 'DotCodeWindow.exe'
if (!(Test-Path -LiteralPath $exe -PathType Leaf)) {
    $csc = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    if (!(Test-Path -LiteralPath $csc)) { throw '.NET Framework 4.8 x64 is required.' }
    $dll = Join-Path $out 'Microsoft.Web.WebView2.Core.dll'
    $forms = Join-Path $out 'Microsoft.Web.WebView2.WinForms.dll'
    & $csc /nologo /codepage:65001 /target:winexe /platform:x64 "/out:$exe" '/r:System.Windows.Forms.dll' '/r:System.Drawing.dll' "/r:$dll" "/r:$forms" $src
    if ($LASTEXITCODE -ne 0) { throw 'DotCode window build failed.' }
}
$test = Start-Process -FilePath $exe -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru
if ($test.ExitCode -ne 0) { throw 'DotCode window origin checks failed.' }
Write-Output $exe
