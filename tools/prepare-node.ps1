# Windows PowerShell 5.1 or PowerShell 7. No administrator account or installation needed.
# From the repository root: .\tools\prepare-node.ps1 -NodeDir ..\release-build\node
# Add -Offline to recheck a previously populated archive cache.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string] $NodeDir,
    [switch] $Offline
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$version = 'v24.24.0'
$prefix = "node-$version-win-x64"
$dist = "https://nodejs.org/dist/$version"
$zipName = "$prefix.zip"
$shaList = 'SHASUMS256.txt'
# Pin both the public list and the individual entries; do not auto-update on reruns.
$shaListHash = 'b32739fdcdf461db1b6a446350f9fbc8fe147e65bc38976015c6553181de21cb'
$zipHash = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
$exeHash = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'
$licenseHash = '64baf6633cdbe45fcb8c0cabcb9c278b325b1ff1f828b51481d4e4e2b4c8c7c6'
$curlPath = Join-Path $env:SystemRoot 'System32\curl.exe'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Assert-NodePath {
    param([string] $Path, [bool] $IsDirectory = $false)
    $item = Get-Item -LiteralPath $Path -Force
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            $item.PSIsContainer -ne $IsDirectory) {
        throw "Unsafe output path: $Path"
    }
}

function Assert-NodeDigest {
    param([string] $Path, [string] $Expected)
    Assert-NodePath $Path
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash -ne $Expected) {
        throw "Digest mismatch. Preserve the suspect file separately before retrying: $Path"
    }
}

function Get-NodeDistributionFile {
    param([string] $Name, [string] $Digest, [int] $Limit)
    $destination = Join-Path $NodeDir $Name
    if (-not (Test-Path -LiteralPath $destination)) {
        if ($Offline) { throw "Offline cache incomplete: $Name" }
        $tmp = Join-Path $NodeDir ('.download-' + [Guid]::NewGuid().ToString('N'))
        try {
            & $curlPath -q --silent --show-error --fail --location --max-redirs 3 --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 15 --max-time 300 --max-filesize $Limit --output $tmp --url "$dist/$Name"
            if ($LASTEXITCODE -ne 0) { throw "Node.js download failed: $Name" }
            Assert-NodeDigest $tmp $Digest
            [IO.File]::Move($tmp, $destination)
        } finally {
            if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) }
        }
    }
    Assert-NodeDigest $destination $Digest
    return $destination
}

function Copy-NodeArchiveMember {
    param([IO.Compression.ZipArchive] $Archive, [string] $Name, [string] $Digest)
    $memberName = "$prefix/$Name"
    $members = @($Archive.Entries | Where-Object { $_.FullName -ceq $memberName })
    if ($members.Count -ne 1) { throw "Expected exactly one entry: $memberName" }
    $target = Join-Path $runtime $Name
    if (-not (Test-Path -LiteralPath $target)) {
        $tmp = Join-Path $runtime ('.extract-' + [Guid]::NewGuid().ToString('N'))
        try {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($members[0], $tmp, $false)
            Assert-NodeDigest $tmp $Digest
            [IO.File]::Move($tmp, $target)
        } finally {
            if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) }
        }
    }
    Assert-NodeDigest $target $Digest
    return $target
}

$NodeDir = [IO.Path]::GetFullPath($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($NodeDir))
$repo = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
if ($NodeDir -eq $repo -or $NodeDir.StartsWith($repo + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Place the Node distribution cache outside the repository.'
}
$parent = $NodeDir
while ($parent) {
    if (Test-Path -LiteralPath $parent) { Assert-NodePath $parent $true }
    $parent = Split-Path -Parent $parent
}
if (-not (Test-Path -LiteralPath $NodeDir)) {
    $null = [IO.Directory]::CreateDirectory($NodeDir)
}
Assert-NodePath $NodeDir $true
$runtime = Join-Path $NodeDir 'runtime'
$checks = Get-NodeDistributionFile $shaList $shaListHash 65536
$records = Get-Content -LiteralPath $checks
if (($records -cnotcontains "$zipHash  $zipName") -or
        ($records -cnotcontains "$exeHash  win-x64/node.exe")) {
    throw 'Pinned entries are missing from the upstream checksum list.'
}
$zip = Get-NodeDistributionFile $zipName $zipHash 50000000
if (-not (Test-Path -LiteralPath $runtime)) {
    $null = New-Item -ItemType Directory -Path $runtime
}
Assert-NodePath $runtime $true
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
    $license = Copy-NodeArchiveMember $archive 'LICENSE' $licenseHash
    $binary = Copy-NodeArchiveMember $archive 'node.exe' $exeHash
} finally {
    $archive.Dispose()
}

$sig = Get-AuthenticodeSignature -LiteralPath $binary
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'OpenJS Foundation') {
    throw "Official node.exe signature check failed: $($sig.Status)"
}
if ((Get-Item -LiteralPath $binary).VersionInfo.ProductVersion -notlike "$($version.TrimStart('v'))*") {
    throw 'The node.exe product version does not match the pinned release.'
}
$notice = [IO.File]::ReadAllText($license)
if ($notice -notmatch 'Permission is hereby granted' -or $notice -notmatch 'Node\.js') {
    throw 'Unexpected Node.js license document.'
}
$sources = [ordered]@{
    component = 'Node.js'
    channel = '24.x LTS'
    version = $version
    target = 'win-x64'
    release = "$dist/"
    sha256sums = [ordered]@{url="$dist/$shaList"; sha256=$shaListHash}
    archive = [ordered]@{url="$dist/$zipName"; sha256=$zipHash; bytes=(Get-Item -LiteralPath $zip).Length}
    authenticode = [ordered]@{
        status = $sig.Status.ToString()
        signer = $sig.SignerCertificate.Subject
        thumbprint = $sig.SignerCertificate.Thumbprint
        timestampAuthority = $(if ($sig.TimeStamperCertificate) { $sig.TimeStamperCertificate.Subject })
    }
    files = @(
        [ordered]@{path='runtime/node.exe'; archiveMember="$prefix/node.exe"; sha256=$exeHash; bytes=(Get-Item -LiteralPath $binary).Length}
        [ordered]@{path='runtime/LICENSE'; archiveMember="$prefix/LICENSE"; sha256=$licenseHash; bytes=(Get-Item -LiteralPath $license).Length}
    )
}
$manifest = Join-Path $NodeDir 'node-runtime.json'
$contents = ($sources | ConvertTo-Json -Depth 6).Replace([string][char]13, '') + [char]10
if (Test-Path -LiteralPath $manifest) {
    Assert-NodePath $manifest
    # PowerShell 5.1 and 7 produce different JSON indentation.
    $actual = [IO.File]::ReadAllText($manifest) | ConvertFrom-Json | ConvertTo-Json -Depth 6 -Compress
    $expected = $contents | ConvertFrom-Json | ConvertTo-Json -Depth 6 -Compress
    if ($actual -cne $expected) {
        throw 'Existing metadata differs. Review node-runtime.json before retrying.'
    }
} else {
    $bytes = [Text.Encoding]::UTF8.GetBytes($contents)
    $out = [IO.File]::Open($manifest, 'CreateNew', 'Write', 'None')
    try { $out.Write($bytes, 0, $bytes.Length) } finally { $out.Dispose() }
}
Write-Output "Node.js $version win-x64: ZIP, node.exe, Authenticode, LICENSE verified."
Write-Output $manifest
