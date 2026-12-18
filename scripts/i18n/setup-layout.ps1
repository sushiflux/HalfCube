# Renders every page of the setup in every language that has texts of it (translations\<id>\setup.json, offered or not), light and dark, at 100, 150 and
# 200 %, and fails on a text that does not fit its place. Nothing is shown and nothing is installed: the pages are drawn into PNG files.
#
#   npm run check:setup-layout
#
# The package inside is a stand-in without a program, so no installer has to be built first. Pictures and report: _build\i18n\setup-layout.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$work = Join-Path $root '_build\i18n'
$program = Join-Path $work 'setup'
$shots = Join-Path $work 'setup-layout'
$name = (Get-Content -Raw -Encoding UTF8 (Join-Path $root 'branding\branding.json') | ConvertFrom-Json).name
New-Item -ItemType Directory -Force $work | Out-Null

& dotnet build (Join-Path $root 'installer\setup\HalfCube.Setup.csproj') -c Debug -o $program --nologo -v quiet
if ($LASTEXITCODE -ne 0) { throw "The setup does not build (code $LASTEXITCODE)." }

Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zipFile = Join-Path $work 'setup-layout-payload.zip'
Remove-Item $zipFile -ErrorAction SilentlyContinue
$zip = [IO.Compression.ZipFile]::Open($zipFile, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in @('LICENSE', 'NOTICE')) { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $root $file), $file) }
    $info = [ordered]@{ formatVersion = 1; packId = $name; title = $name; version = '2026.1.1.1.1'; displayVersion = 'v2026.1.1.1.1'; channel = 'dev'; mainExe = "$name.exe"; installedBytes = 500000000; setupBytes = 1 }
    foreach ($entry in @(@('Setup.exe', '-'), @('payload.json', ($info | ConvertTo-Json)))) {
        $writer = New-Object IO.StreamWriter($zip.CreateEntry($entry[0]).Open(), (New-Object Text.UTF8Encoding $false))
        try { $writer.Write($entry[1]) } finally { $writer.Dispose() }
    }
} finally { $zip.Dispose() }

Remove-Item $shots -Recurse -Force -ErrorAction SilentlyContinue
$check = Start-Process -FilePath (Join-Path $program "$name-Setup.exe") -ArgumentList @('--payload', "`"$zipFile`"", '--test-layout', "`"$shots`"") -Wait -PassThru -WindowStyle Hidden
$report = Join-Path $shots 'layout-report.txt'
if (Test-Path $report) { Get-Content -Encoding UTF8 $report | Where-Object { $_ -match '^(FAIL|Layout check)' } }
if ($check.ExitCode -ne 0) { throw "The layout check failed, report: $report" }
