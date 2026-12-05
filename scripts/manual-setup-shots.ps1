# Produces the chapter-14 setup pictures of the user manual (German and English, light, 200 %) from a LOCALLY built setup.
# Usage: powershell -ExecutionPolicy Bypass -File scripts\manual-setup-shots.ps1 [-Setup <path to HalfCube-Setup-*.exe>]
#        powershell -ExecutionPolicy Bypass -File scripts\manual-setup-shots.ps1 -FromBuild
#
# It never builds the package: building touches the shared bundles in _build and the engine build that the dev environment uses.
# Without -Setup it takes the newest HalfCube-Setup-*.exe in _build\installer (made by scripts\build-installer.ps1) and stops
# with a message if there is none.
# -FromBuild uses the plain setup program that `dotnet build installer\setup\HalfCube.Setup.csproj -c Release` leaves in
# _build\installer\bin and gives it a minimal payload (LICENSE, NOTICE, payload.json with the version from version.txt) through
# --payload. --test-layout only reads those three entries, so the full package (Velopack, engine) is not needed. The version in the
# left strip comes from that payload.json: here the dev version of version.txt, as in the old pictures.
# The setup renders offscreen (--test-layout): no window is shown, nothing is installed, no focus is taken. The made-up folder
# C:\Users\Name\AppData\Local\HalfCube comes from the layout test itself.
param(
    [string]$Setup = '',
    [switch]$FromBuild
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Say([string]$text) { Write-Host "[handbuch-setup] $text" }

# The product name comes from branding\branding.json, the one place that holds it.
$brand = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'branding\branding.json') | ConvertFrom-Json
$productName = $brand.name
$productSlug = $brand.slug

# Scratch folder for the payload and the raw layout pictures (all pages, both languages and themes)
$work = Join-Path ([IO.Path]::GetTempPath()) ($productSlug + '-setup-shots-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $extra = @()
    if ($FromBuild) {
        $Setup = Join-Path $root ('_build\installer\bin\HalfCube.Setup\Release\net11.0-windows\win-x64\' + $productName + '-Setup.exe')
        if (-not (Test-Path $Setup)) { throw "Kein dotnet-Build des Setups: $Setup. Zuerst 'dotnet build installer\setup\HalfCube.Setup.csproj -c Release' ausfuehren." }
        $id = (Get-Content (Join-Path $root 'version.txt'))[1].Trim()
        $stage = Join-Path $work 'payload'
        New-Item -ItemType Directory -Path $stage | Out-Null
        Copy-Item (Join-Path $root 'LICENSE') $stage
        Copy-Item (Join-Path $root 'NOTICE') $stage
        $info = [ordered]@{ formatVersion = 1; packId = $productName; title = $productName; version = $id; displayVersion = "$id (</>)"; channel = 'dev'
            mainExe = "$productName.exe"; installedBytes = 543022134; setupBytes = 176626888 }
        [IO.File]::WriteAllText((Join-Path $stage 'payload.json'), ($info | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
        $zip = Join-Path $work 'payload.zip'
        Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
        $extra = @('--payload', "`"$zip`"")
    }
    elseif (-not $Setup) {
        $candidate = Get-ChildItem (Join-Path $root '_build\installer') -Filter "$productName-Setup-*.exe" -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if (-not $candidate) { throw 'Kein lokal gebautes Setup unter _build\installer. Zuerst scripts\build-installer.ps1 laufen lassen (nicht in diesem Skript) oder -FromBuild nutzen.' }
        $Setup = $candidate.FullName
    }
    if (-not (Test-Path $Setup)) { throw "Setup nicht gefunden: $Setup" }
    Say "Setup: $Setup"

    $shots = Join-Path $work 'shots'
    $run = Start-Process -FilePath $Setup -ArgumentList (@('--test-layout', "`"$shots`"") + $extra) -Wait -PassThru -WindowStyle Hidden
    if ($run.ExitCode -ne 0) { throw "Layout-Test fehlgeschlagen (Exit $($run.ExitCode)), Bericht: $(Join-Path $shots 'layout-report.txt')" }

    # manual file name -> picture of the layout test (state names of installer\setup\SetupLayoutCheck.cs)
    $map = @(
        @{ Name = 'installation-willkommen';      Source = 'install-{0}-light-200-welcome.png' },
        @{ Name = 'installation-lizenz';          Source = 'install-{0}-light-200-licence-agreed.png' },
        @{ Name = 'installation-ort';             Source = 'install-{0}-light-200-location-ok.png' },
        @{ Name = 'installation-deinstallieren';  Source = 'uninstall-{0}-light-200-confirm.png' }
    )
    foreach ($lang in 'de', 'en') {
        $target = Join-Path $root "docs\handbuch\$lang\bilder"
        New-Item -ItemType Directory -Force -Path $target | Out-Null
        foreach ($entry in $map) {
            $from = Join-Path $shots ($entry.Source -f $lang)
            if (-not (Test-Path $from)) { throw "Bild fehlt im Layout-Test: $from" }
            Copy-Item $from (Join-Path $target "$($entry.Name).png") -Force
            Say "$lang/$($entry.Name).png"
        }
    }
} finally {
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
Say 'Fertig.'
