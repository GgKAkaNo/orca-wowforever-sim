<#
.SYNOPSIS
    Ensure bin/wowsimcli.exe is available for wowforever-sim.

.DESCRIPTION
    Checks for a local wowsimcli binary (WOWSIMCLI_PATH or bin/wowsimcli.exe).
    If missing (or -Force), downloads wowsimcli_windows_amd64.zip from the latest
    wowsims/forever GitHub release using the gh CLI or plain HTTPS, extracts
    wowsimcli.exe into bin/, and regenerates
    skills/wowforever-sim/references/siml-reference.md via `wowsimcli siml llm`.

.PARAMETER Force
    Re-download the engine even when a local wowsimcli binary already exists.

.PARAMETER SkipReference
    Skip regenerating skills/wowforever-sim/references/siml-reference.md.

.PARAMETER Proxy
    HTTP(S) proxy URL for downloads. Defaults to $env:WOW_SIM_PROXY, then
    HTTP(S)_PROXY, then 127.0.0.1:7897 when that proxy port is listening.

.PARAMETER Repo
    GitHub repository that publishes the wowsimcli release assets.

.PARAMETER Asset
    Release asset file name to download.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/ensure-wowsimcli.ps1
#>
[CmdletBinding()]
param(
    [switch]$Force,
    [switch]$SkipReference,
    [string]$Proxy = $env:WOW_SIM_PROXY,
    [string]$Repo = 'wowsims/forever',
    [string]$Asset = 'wowsimcli_windows_amd64.zip'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $scriptDir
$binDir = Join-Path $repoRoot 'bin'
$binExe = Join-Path $binDir 'wowsimcli.exe'
$referencePath = Join-Path $repoRoot 'skills\wowforever-sim\references\siml-reference.md'
$localProxy = 'http://127.0.0.1:7897'

function Test-TcpPort {
    param([string]$HostName, [int]$Port, [int]$TimeoutMs = 300)
    $client = $null
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $async = $client.BeginConnect($HostName, $Port, $null, $null)
        $connected = $async.AsyncWaitHandle.WaitOne($TimeoutMs)
        if ($connected -and $client.Connected) {
            $client.EndConnect($async)
            return $true
        }
        return $false
    }
    catch {
        return $false
    }
    finally {
        if ($client) { $client.Close() }
    }
}

function Resolve-DownloadProxy {
    param([string]$Requested)
    if ($Requested) { return $Requested }
    foreach ($candidate in @($env:HTTPS_PROXY, $env:https_proxy, $env:HTTP_PROXY, $env:http_proxy)) {
        if ($candidate -and $candidate.Trim()) { return $candidate.Trim() }
    }
    if (Test-TcpPort -HostName '127.0.0.1' -Port 7897) { return $localProxy }
    return $null
}

function Resolve-WowSimCli {
    if ($env:WOWSIMCLI_PATH -and (Test-Path -LiteralPath $env:WOWSIMCLI_PATH -PathType Leaf)) {
        return $env:WOWSIMCLI_PATH
    }
    if (Test-Path -LiteralPath $binExe -PathType Leaf) {
        return $binExe
    }
    return $null
}

function Get-ExpectedSha256 {
    param(
        [string]$ChecksumText,
        [string]$AssetName
    )
    foreach ($line in ($ChecksumText -split "`r?`n")) {
        $trimmed = $line.Trim()
        if (-not $trimmed) { continue }
        if ($trimmed -match '^([0-9a-fA-F]{64})\s+\*?(.+)$') {
            $hash = $Matches[1].ToLowerInvariant()
            $name = $Matches[2].Trim()
            if ($name -eq $AssetName -or (Split-Path -Leaf $name) -eq $AssetName) { return $hash }
        }
    }
    return $null
}

# Verify the downloaded archive against checksums.txt. Fails closed: on any
# mismatch (or a missing entry) the unverified archive is deleted and the
# script aborts with a terminating error instead of installing it.
function Assert-Sha256 {
    param(
        [string]$ZipPath,
        [string]$ChecksumText
    )
    if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) {
        throw "Downloaded archive $ZipPath is missing; cannot verify its SHA256."
    }
    $expected = Get-ExpectedSha256 -ChecksumText $ChecksumText -AssetName $Asset
    if (-not $expected) {
        Remove-Item -LiteralPath $ZipPath -Force -ErrorAction SilentlyContinue
        throw "checksums.txt contains no SHA256 entry for $Asset; refusing to install an unverified binary."
    }
    $actual = (Get-FileHash -LiteralPath $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $expected) {
        Remove-Item -LiteralPath $ZipPath -Force -ErrorAction SilentlyContinue
        throw "SHA256 mismatch for $Asset (expected $expected, got $actual); deleted the unverified archive."
    }
    Write-Host "[ensure-wowsimcli] SHA256 verified: $actual"
    return $true
}

function Invoke-GhDownload {
    param(
        [string]$DestinationDir,
        [string]$ProxyUrl
    )
    $gh = Get-Command gh -ErrorAction SilentlyContinue
    if (-not $gh) { return $false }

    $zipPath = Join-Path $DestinationDir $Asset
    $checksumPath = Join-Path $DestinationDir 'checksums.txt'
    $saved = @{
        HTTP_PROXY  = $env:HTTP_PROXY
        HTTPS_PROXY = $env:HTTPS_PROXY
    }
    try {
        if ($ProxyUrl) {
            $env:HTTP_PROXY = $ProxyUrl
            $env:HTTPS_PROXY = $ProxyUrl
        }
        Write-Host "[ensure-wowsimcli] Downloading $Asset via gh from $Repo ..."
        & gh release download --repo $Repo --pattern $Asset --clobber --dir $DestinationDir 2>&1 |
            ForEach-Object { Write-Verbose "$_" }
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $zipPath -PathType Leaf)) {
            Write-Warning "[ensure-wowsimcli] gh release download failed (exit $LASTEXITCODE); falling back to HTTPS."
            return $false
        }
        & gh release download --repo $Repo --pattern 'checksums.txt' --clobber --dir $DestinationDir 2>&1 |
            ForEach-Object { Write-Verbose "$_" }
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $checksumPath -PathType Leaf)) {
            Write-Warning "[ensure-wowsimcli] gh could not download checksums.txt; falling back to HTTPS for a hash-verified download."
            Remove-Item -LiteralPath $zipPath -Force -ErrorAction SilentlyContinue
            return $false
        }
    }
    catch {
        Write-Warning "[ensure-wowsimcli] gh release download error: $($_.Exception.Message); falling back to HTTPS."
        return $false
    }
    finally {
        $env:HTTP_PROXY = $saved.HTTP_PROXY
        $env:HTTPS_PROXY = $saved.HTTPS_PROXY
    }
    # Outside the fallback try/catch: a SHA256 mismatch must abort (fail closed).
    $checksumText = Get-Content -LiteralPath $checksumPath -Raw
    [void](Assert-Sha256 -ZipPath $zipPath -ChecksumText $checksumText)
    return $true
}

function Invoke-HttpDownload {
    param(
        [string]$DestinationDir,
        [string]$ProxyUrl
    )
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    }
    catch {
        Write-Verbose "[ensure-wowsimcli] Could not force TLS 1.2: $($_.Exception.Message)"
    }

    $headers = @{ 'User-Agent' = 'wowforever-sim-ensure-wowsimcli' }
    $apiUri = "https://api.github.com/repos/$Repo/releases/latest"
    Write-Host "[ensure-wowsimcli] Querying latest release: $apiUri"
    $apiParams = @{
        Uri         = $apiUri
        Headers     = $headers
        UseBasicParsing = $true
        TimeoutSec  = 60
    }
    if ($ProxyUrl) { $apiParams['Proxy'] = $ProxyUrl }

    $release = Invoke-RestMethod @apiParams
    $assetInfo = $release.assets | Where-Object { $_.name -eq $Asset } | Select-Object -First 1
    if (-not $assetInfo) {
        throw "Release $($release.tag_name) of $Repo does not contain asset '$Asset'."
    }

    $zipPath = Join-Path $DestinationDir $Asset
    Write-Host "[ensure-wowsimcli] Downloading $Asset from $($release.tag_name) ..."
    $downloadParams = @{
        Uri             = $assetInfo.browser_download_url
        OutFile         = $zipPath
        Headers         = $headers
        UseBasicParsing = $true
        TimeoutSec      = 300
    }
    if ($ProxyUrl) { $downloadParams['Proxy'] = $ProxyUrl }
    Invoke-WebRequest @downloadParams
    if (-not (Test-Path -LiteralPath $zipPath -PathType Leaf)) {
        throw "Download failed: $zipPath was not created."
    }

    # Fail-closed SHA256 verification against the release checksums.txt asset.
    $checksumInfo = $release.assets | Where-Object { $_.name -eq 'checksums.txt' } | Select-Object -First 1
    if (-not $checksumInfo) {
        Write-Warning "[ensure-wowsimcli] Release $($release.tag_name) has no checksums.txt asset; SHA256 verification unavailable."
        return $true
    }
    $checksumPath = Join-Path $DestinationDir 'checksums.txt'
    $checksumParams = @{
        Uri             = $checksumInfo.browser_download_url
        OutFile         = $checksumPath
        Headers         = $headers
        UseBasicParsing = $true
        TimeoutSec      = 60
    }
    if ($ProxyUrl) { $checksumParams['Proxy'] = $ProxyUrl }
    Invoke-WebRequest @checksumParams
    $checksumText = Get-Content -LiteralPath $checksumPath -Raw
    [void](Assert-Sha256 -ZipPath $zipPath -ChecksumText $checksumText)
    return $true
}

$resolvedExe = Resolve-WowSimCli
if ($resolvedExe -and -not $Force) {
    Write-Host "[ensure-wowsimcli] Found wowsimcli: $resolvedExe"
}
else {
    $proxyUrl = Resolve-DownloadProxy -Requested $Proxy
    if ($proxyUrl) { Write-Host "[ensure-wowsimcli] Using proxy: $proxyUrl" }
    else { Write-Host "[ensure-wowsimcli] No proxy configured; using direct connection." }

    $tmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("wowsimcli-" + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmpDir -Force | Out-Null
    try {
        $downloaded = Invoke-GhDownload -DestinationDir $tmpDir -ProxyUrl $proxyUrl
        if (-not $downloaded) {
            $downloaded = Invoke-HttpDownload -DestinationDir $tmpDir -ProxyUrl $proxyUrl
        }
        if (-not $downloaded) {
            throw "Could not download $Asset from $Repo."
        }

        $zipPath = Join-Path $tmpDir $Asset
        $extractDir = Join-Path $tmpDir 'extract'
        Write-Host "[ensure-wowsimcli] Extracting $Asset ..."
        Expand-Archive -LiteralPath $zipPath -DestinationPath $extractDir -Force
        $found = Get-ChildItem -LiteralPath $extractDir -Recurse -File -Filter 'wowsimcli.exe' | Select-Object -First 1
        if (-not $found) {
            throw "Archive $Asset did not contain wowsimcli.exe."
        }

        New-Item -ItemType Directory -Path $binDir -Force | Out-Null
        Copy-Item -LiteralPath $found.FullName -Destination $binExe -Force
        Write-Host "[ensure-wowsimcli] Installed $binExe"
        $resolvedExe = $binExe
    }
    finally {
        if (Test-Path -LiteralPath $tmpDir) {
            Remove-Item -LiteralPath $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

# Smoke-test the binary and surface its version banner.
try {
    $helpText = (& $resolvedExe --help 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "[ensure-wowsimcli] wowsimcli --help exited with code $LASTEXITCODE."
    }
    else {
        $firstLine = ($helpText -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -First 1)
        if ($firstLine) { Write-Host "[ensure-wowsimcli] Engine ready: $firstLine" }
    }
}
catch {
    Write-Warning "[ensure-wowsimcli] Could not run ${resolvedExe}: $($_.Exception.Message)"
}

# Regenerate the SIML reference used by the Skill and agents.
if (-not $SkipReference) {
    try {
        $refDir = Split-Path -Parent $referencePath
        if (-not (Test-Path -LiteralPath $refDir)) {
            New-Item -ItemType Directory -Path $refDir -Force | Out-Null
        }
        Write-Host "[ensure-wowsimcli] Generating SIML reference: $referencePath"
        & $resolvedExe siml llm -o $referencePath
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "[ensure-wowsimcli] 'siml llm' exited with code $LASTEXITCODE; reference may be stale."
        }
        elseif (Test-Path -LiteralPath $referencePath -PathType Leaf) {
            Write-Host "[ensure-wowsimcli] SIML reference updated."
        }
        else {
            Write-Warning "[ensure-wowsimcli] SIML reference was not written to $referencePath."
        }
    }
    catch {
        Write-Warning "[ensure-wowsimcli] Could not generate SIML reference: $($_.Exception.Message)"
    }
}

Write-Host "[ensure-wowsimcli] Done: $resolvedExe"
