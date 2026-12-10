#requires -Version 7.0
[CmdletBinding()]
param(
    [string]$EnvironmentFile,
    [switch]$GenerateJwtSecret
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$exampleFile = Join-Path $repositoryRoot '.env.example'

if ([string]::IsNullOrWhiteSpace($EnvironmentFile)) {
    $EnvironmentFile = Join-Path $repositoryRoot '.env'
} elseif (-not [IO.Path]::IsPathRooted($EnvironmentFile)) {
    $EnvironmentFile = Join-Path $repositoryRoot $EnvironmentFile
}
$EnvironmentFile = [IO.Path]::GetFullPath($EnvironmentFile)

if (-not (Test-Path -LiteralPath $exampleFile -PathType Leaf)) {
    throw "Required template is missing: .env.example"
}

$templateLines = [IO.File]::ReadAllLines($exampleFile)
if ($templateLines | Where-Object { $_ -match '^\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*\S+' }) {
    throw '.env.example must contain comments/placeholders only; it must not contain active values.'
}

if ($EnvironmentFile -eq [IO.Path]::GetFullPath((Join-Path $repositoryRoot '.env'))) {
    $null = & git -C $repositoryRoot check-ignore --quiet -- .env 2>$null
    if ($LASTEXITCODE -ne 0) {
        throw '.env is not ignored by Git; refusing to write local private keys.'
    }
}

if (Test-Path -LiteralPath $EnvironmentFile -PathType Leaf) {
    $lines = [Collections.Generic.List[string]]::new([IO.File]::ReadAllLines($EnvironmentFile))
} else {
    $parent = Split-Path -Parent $EnvironmentFile
    if (-not (Test-Path -LiteralPath $parent -PathType Container)) {
        [void][IO.Directory]::CreateDirectory($parent)
    }
    $lines = [Collections.Generic.List[string]]::new($templateLines)
}

$values = @{}
$lineIndexes = @{}
for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
        $name = $Matches[1]
        if ($lineIndexes.ContainsKey($name)) {
            throw "Duplicate $name entries in the environment file; resolve them before running setup."
        }
        $value = $Matches[2].Trim()
        if ($value.Length -ge 2 -and
            (($value.StartsWith('"') -and $value.EndsWith('"')) -or
             ($value.StartsWith("'") -and $value.EndsWith("'")))) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        $values[$name] = $value
        $lineIndexes[$name] = $i
    }
}

function Set-EnvironmentValue {
    param([string]$Name, [string]$Value)

    if ($lineIndexes.ContainsKey($Name)) {
        $index = $lineIndexes[$Name]
        $lines[$index] = "$Name=$Value"
    } else {
        $lineIndexes[$Name] = $lines.Count
        $lines.Add("$Name=$Value")
    }
    $values[$Name] = $Value
}

function Import-PrivateKey {
    param([string]$EncodedKey, [string]$VariableName)

    try {
        $bytes = [Convert]::FromBase64String($EncodedKey)
        $rsa = [Security.Cryptography.RSA]::Create()
        $bytesRead = 0
        $rsa.ImportPkcs8PrivateKey($bytes, [ref]$bytesRead)
        if ($bytesRead -ne $bytes.Length -or $rsa.KeySize -lt 2048) {
            $rsa.Dispose()
            throw 'Invalid key size or trailing data.'
        }
        return $rsa
    } catch {
        throw "$VariableName must be Base64-encoded PKCS#8 DER containing an RSA key of at least 2048 bits."
    }
}

function Import-PublicKey {
    param([string]$EncodedKey, [string]$VariableName)

    try {
        $bytes = [Convert]::FromBase64String($EncodedKey)
        $rsa = [Security.Cryptography.RSA]::Create()
        $bytesRead = 0
        $rsa.ImportSubjectPublicKeyInfo($bytes, [ref]$bytesRead)
        if ($bytesRead -ne $bytes.Length -or $rsa.KeySize -lt 2048) {
            $rsa.Dispose()
            throw 'Invalid key size or trailing data.'
        }
        return $rsa
    } catch {
        throw "$VariableName must be Base64-encoded X.509 SubjectPublicKeyInfo DER containing an RSA key of at least 2048 bits."
    }
}

$keyPairs = @(
    @{ Private = 'RATE_LIMIT_GATEWAY_PRIVATE_KEY'; Public = 'RATE_LIMIT_GATEWAY_PUBLIC_KEY' },
    @{ Private = 'RATE_LIMIT_MONITOR_PRIVATE_KEY'; Public = 'RATE_LIMIT_MONITOR_PUBLIC_KEY' },
    @{ Private = 'RATE_LIMIT_WORKER_PRIVATE_KEY'; Public = 'RATE_LIMIT_WORKER_PUBLIC_KEY' }
)
$publicKeys = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
$updates = @{}

foreach ($pair in $keyPairs) {
    $privateName = $pair.Private
    $publicName = $pair.Public
    $privateValue = [string]$values[$privateName]
    $publicValue = [string]$values[$publicName]

    if (-not [string]::IsNullOrWhiteSpace($privateValue)) {
        $privateRsa = Import-PrivateKey $privateValue $privateName
        try {
            $matchingPublic = [Convert]::ToBase64String($privateRsa.ExportSubjectPublicKeyInfo())
            if (-not [string]::IsNullOrWhiteSpace($publicValue)) {
                $publicRsa = Import-PublicKey $publicValue $publicName
                try {
                    $existingPublic = [Convert]::ToBase64String($publicRsa.ExportSubjectPublicKeyInfo())
                    if ($matchingPublic -cne $existingPublic) {
                        throw "$privateName and $publicName are not a matching key pair."
                    }
                } finally {
                    $publicRsa.Dispose()
                }
            } else {
                $updates[$publicName] = $matchingPublic
            }
        } finally {
            $privateRsa.Dispose()
        }
        $resolvedPublic = if ($publicValue) { $publicValue } else { $updates[$publicName] }
    } elseif (-not [string]::IsNullOrWhiteSpace($publicValue)) {
        throw "$publicName exists without $privateName. Setup will not replace or guess the matching private key."
    } else {
        $rsa = [Security.Cryptography.RSA]::Create()
        try {
            $rsa.KeySize = 2048
            $updates[$privateName] = [Convert]::ToBase64String($rsa.ExportPkcs8PrivateKey())
            $resolvedPublic = [Convert]::ToBase64String($rsa.ExportSubjectPublicKeyInfo())
            $updates[$publicName] = $resolvedPublic
        } finally {
            $rsa.Dispose()
        }
    }

    if (-not $publicKeys.Add($resolvedPublic)) {
        throw 'Service identities must use independent RSA key pairs; duplicate public keys were found.'
    }
}

if ($GenerateJwtSecret) {
    $jwtValue = [string]$values['JWT_SECRET']
    if ([string]::IsNullOrWhiteSpace($jwtValue)) {
        $randomBytes = [byte[]]::new(48)
        $random = [Security.Cryptography.RandomNumberGenerator]::Create()
        try {
            $random.GetBytes($randomBytes)
        } finally {
            $random.Dispose()
        }
        $updates['JWT_SECRET'] = [Convert]::ToBase64String($randomBytes)
    } elseif ($jwtValue.Length -lt 16 -or $jwtValue -match '[<>]') {
        throw 'JWT_SECRET is already set but is too short or still a placeholder; setup will not overwrite it.'
    }
}

foreach ($name in $updates.Keys) {
    Set-EnvironmentValue $name $updates[$name]
}

[IO.File]::WriteAllLines($EnvironmentFile, $lines, [Text.UTF8Encoding]::new($false))
Write-Output 'Local service-auth configuration is ready; generated key material was not displayed.'
Write-Output 'Existing non-empty values were preserved. Run scripts/verify-developer-config.ps1 to validate mappings.'
