# Builds the pinned Supabase CLI with explicit Docker port bindings for Windows.
# Run from the checkout that will own the local delivery profile.
$ErrorActionPreference = 'Stop'
$rootDir = Split-Path $PSScriptRoot -Parent
$toolDir = Join-Path $rootDir '.tools'
$work = Join-Path $toolDir 'loopback-cli-build'
$revision = 'b2f10f0169954f5d5ee4f03b49442666532f82fd'
New-Item -ItemType Directory -Force -Path $work | Out-Null

function Get-VerifiedArchive($Uri, $File, $Digest) {
    if (!(Test-Path -LiteralPath $File)) {
        & curl.exe --fail --silent --show-error --location $Uri --output $File
        if ($LASTEXITCODE -ne 0) { throw 'No se pudo descargar el archivo oficial.' }
    }
    if ((Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -ne $Digest) {
        throw "El archivo no coincide con su SHA-256: $File"
    }
}

$sourceArchive = Join-Path $toolDir 'supabase-2.101.0-source.tar.gz'
$goArchive = Join-Path $work 'go.zip'
Get-VerifiedArchive "https://codeload.github.com/supabase/cli/tar.gz/$revision" $sourceArchive '02eee7ed7723998f10f79b263579e38c577c5863f0c87a62bba55e530970eacb'
Get-VerifiedArchive 'https://go.dev/dl/go1.25.5.windows-amd64.zip' $goArchive 'ae756cce1cb80c819b4fe01b0353807178f532211b47f72d7fa77949de054ebb'
$sourcePrefix = "cli-$revision/apps/cli-go"
& tar.exe -xf $sourceArchive -C $work $sourcePrefix
if ($LASTEXITCODE -ne 0) { throw 'No se pudo extraer Supabase CLI.' }
& tar.exe -xf $goArchive -C $work
if ($LASTEXITCODE -ne 0) { throw 'No se pudo extraer Go.' }

$moduleDir = Join-Path $work $sourcePrefix
$upstream = Join-Path $moduleDir 'internal/utils/docker.go'
$goSource = [IO.File]::ReadAllText($upstream)
$anchor = '// Create container from image'
if (($goSource.Split([string[]]@($anchor), [StringSplitOptions]::None)).Count -ne 2) {
    throw 'El punto de creación de contenedores de la CLI ha cambiado.'
}
$pin = @'
for port, bindings := range hostConfig.PortBindings {
        for i := range bindings {
            bindings[i].HostIP = "127.0.0.1"
        }
        hostConfig.PortBindings[port] = bindings
    }
    // Create container from image
'@
$utf8 = New-Object Text.UTF8Encoding($false)
$patchedSource = Join-Path $work 'docker-loopback.go'
[IO.File]::WriteAllText($patchedSource, $goSource.Replace($anchor, $pin), $utf8)
$overlay = Join-Path $work 'overlay.json'
$replace = @{}
$replace[[IO.Path]::GetFullPath($upstream)] = $patchedSource
[IO.File]::WriteAllText($overlay, (@{Replace=$replace} | ConvertTo-Json), $utf8)

$env:GOWORK = 'off'
$env:GOTOOLCHAIN = 'local'
$env:CGO_ENABLED = '0'
$built = Join-Path $work 'supabase-loopback.exe'
Push-Location -LiteralPath $moduleDir
try {
    & (Join-Path $work 'go/bin/go.exe') build -mod=readonly -buildvcs=false -trimpath "-overlay=$overlay" '-ldflags=-s -w -X github.com/supabase/cli/internal/utils.Version=2.101.0' -o $built .
    if ($LASTEXITCODE -ne 0) { throw 'Falló la compilación de Supabase CLI para loopback.' }
} finally {
    Pop-Location
}
if ((& $built --version) -ne '2.101.0') { throw 'La versión de la CLI compilada no coincide.' }
$destination = Join-Path $toolDir 'supabase-loopback.exe'
Copy-Item -LiteralPath $built -Destination $destination -Force
Get-FileHash -LiteralPath $destination -Algorithm SHA256
