#requires -Version 7.0
[CmdletBinding()]
param(
    [string]$EnvironmentFile
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($EnvironmentFile)) {
    $EnvironmentFile = Join-Path $repositoryRoot '.env'
} elseif (-not [IO.Path]::IsPathRooted($EnvironmentFile)) {
    $EnvironmentFile = Join-Path $repositoryRoot $EnvironmentFile
}
$EnvironmentFile = [IO.Path]::GetFullPath($EnvironmentFile)

$script:failures = 0
$script:warnings = 0

function Write-Check {
    param([ValidateSet('PASS', 'FAIL', 'WARNING')][string]$Status, [string]$Message)
    Write-Output "[$Status] $Message"
    if ($Status -eq 'FAIL') { $script:failures++ }
    if ($Status -eq 'WARNING') { $script:warnings++ }
}

function Get-ObjectValue {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    if ($Object -is [Collections.IDictionary]) { return $Object[$Name] }
    $property = $Object.PSObject.Properties[$Name]
    if ($null -eq $property) { return $null }
    return $property.Value
}

function Import-ConfiguredRsaKey {
    param([string]$EncodedKey, [string]$VariableName, [bool]$Private)
    $rsa = [Security.Cryptography.RSA]::Create()
    try {
        $bytes = [Convert]::FromBase64String($EncodedKey)
        $bytesRead = 0
        if ($Private) {
            $rsa.ImportPkcs8PrivateKey($bytes, [ref]$bytesRead)
        } else {
            $rsa.ImportSubjectPublicKeyInfo($bytes, [ref]$bytesRead)
        }
        if ($bytesRead -ne $bytes.Length -or $rsa.KeySize -lt 2048) {
            throw 'Invalid key size or trailing data.'
        }
        return $rsa
    } catch {
        $rsa.Dispose()
        $kind = if ($Private) { 'PKCS#8 private' } else { 'X.509 SubjectPublicKeyInfo public' }
        throw "$VariableName is not a valid Base64-encoded $kind RSA key of at least 2048 bits."
    }
}

if (-not (Test-Path -LiteralPath (Join-Path $repositoryRoot '.env.example') -PathType Leaf)) {
    Write-Check FAIL '.env.example is missing.'
} else {
    $templateLines = [IO.File]::ReadAllLines((Join-Path $repositoryRoot '.env.example'))
    $activeTemplateValues = @($templateLines | Where-Object {
        $_ -match '^\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*\S+'
    })
    if ($activeTemplateValues.Count -eq 0) {
        Write-Check PASS '.env.example contains no usable secret values.'
    } else {
        Write-Check FAIL '.env.example must contain placeholders/comments only, not active values.'
    }
}

$ignoreOutput = & git -C $repositoryRoot check-ignore --quiet -- .env 2>$null
if ($LASTEXITCODE -eq 0) {
    Write-Check PASS '.env is excluded by Git ignore rules.'
} else {
    Write-Check FAIL '.env is not excluded by Git ignore rules.'
}

$values = @{}
if (-not (Test-Path -LiteralPath $EnvironmentFile -PathType Leaf)) {
    Write-Check FAIL 'Environment file is missing; copy .env.example to .env and run setup-local-secrets.ps1.'
} else {
    $duplicateNames = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($line in [IO.File]::ReadAllLines($EnvironmentFile)) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
            $name = $Matches[1]
            if ($values.ContainsKey($name)) {
                [void]$duplicateNames.Add($name)
            }
            $value = $Matches[2].Trim()
            if ($value.Length -ge 2 -and
                (($value.StartsWith('"') -and $value.EndsWith('"')) -or
                 ($value.StartsWith("'") -and $value.EndsWith("'")))) {
                $value = $value.Substring(1, $value.Length - 2)
            }
            $values[$name] = $value
        }
    }
    if ($duplicateNames.Count -eq 0) {
        Write-Check PASS 'Environment file has no duplicate variable assignments.'
    } else {
        Write-Check FAIL 'Environment file contains duplicate variable assignments.'
    }

    $jwtSecret = [string]$values['JWT_SECRET']
    if ([string]::IsNullOrWhiteSpace($jwtSecret)) {
        Write-Check WARNING 'JWT_SECRET is unset; Compose uses its development-only default.'
    } elseif ($jwtSecret.Length -lt 16 -or $jwtSecret -match '[<>]') {
        Write-Check FAIL 'JWT_SECRET is too short or remains a placeholder.'
    } else {
        Write-Check PASS 'JWT_SECRET satisfies the application minimum length.'
    }

    foreach ($name in @('DB_USER', 'DB_PASSWORD')) {
        if ([string]::IsNullOrWhiteSpace([string]$values[$name])) {
            Write-Check WARNING "$name is unset; Compose uses its development-only database default."
        }
    }

    $keyPairs = @(
        @{ Private = 'RATE_LIMIT_GATEWAY_PRIVATE_KEY'; Public = 'RATE_LIMIT_GATEWAY_PUBLIC_KEY' },
        @{ Private = 'RATE_LIMIT_MONITOR_PRIVATE_KEY'; Public = 'RATE_LIMIT_MONITOR_PUBLIC_KEY' },
        @{ Private = 'RATE_LIMIT_WORKER_PRIVATE_KEY'; Public = 'RATE_LIMIT_WORKER_PUBLIC_KEY' }
    )
    $seenPublicKeys = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $allKeyPairsValid = $true
    foreach ($pair in $keyPairs) {
        $privateName = $pair.Private
        $publicName = $pair.Public
        $privateValue = [string]$values[$privateName]
        $publicValue = [string]$values[$publicName]
        if ([string]::IsNullOrWhiteSpace($privateValue) -or [string]::IsNullOrWhiteSpace($publicValue)) {
            Write-Check FAIL "$privateName and $publicName must both be configured."
            $allKeyPairsValid = $false
            continue
        }
        try {
            $privateRsa = Import-ConfiguredRsaKey $privateValue $privateName $true
            $publicRsa = Import-ConfiguredRsaKey $publicValue $publicName $false
            try {
                $derivedPublic = [Convert]::ToBase64String($privateRsa.ExportSubjectPublicKeyInfo())
                $canonicalPublic = [Convert]::ToBase64String($publicRsa.ExportSubjectPublicKeyInfo())
                if ($derivedPublic -cne $canonicalPublic) {
                    throw 'Public and private keys do not match.'
                }
                if (-not $seenPublicKeys.Add($canonicalPublic)) {
                    throw 'This key pair duplicates another service identity.'
                }
                Write-Check PASS "$privateName / $publicName are valid, matching, independent RSA keys."
            } finally {
                $privateRsa.Dispose()
                $publicRsa.Dispose()
            }
        } catch {
            Write-Check FAIL "$privateName / $publicName failed key validation: $($_.Exception.Message)"
            $allKeyPairsValid = $false
        }
    }
}

$composeJson = $null
if (Test-Path -LiteralPath $EnvironmentFile -PathType Leaf) {
    Push-Location $repositoryRoot
    try {
        $composeOutput = & docker compose --env-file $EnvironmentFile config --format json 2>$null
        if ($LASTEXITCODE -eq 0) {
            try {
                $composeJson = ($composeOutput -join [Environment]::NewLine) | ConvertFrom-Json
                Write-Check PASS 'Docker Compose configuration parses with the selected environment file.'
            } catch {
                Write-Check FAIL 'Docker Compose emitted invalid JSON configuration.'
            }
        } else {
            Write-Check FAIL 'Docker Compose configuration validation failed.'
        }
    } finally {
        Pop-Location
    }
}

if ($null -ne $composeJson) {
    $expectedMappings = @(
        @{ Service = 'api-gateway'; Variable = 'RATE_LIMIT_GATEWAY_PRIVATE_KEY' },
        @{ Service = 'monitor-service'; Variable = 'RATE_LIMIT_MONITOR_PRIVATE_KEY' },
        @{ Service = 'worker-service'; Variable = 'RATE_LIMIT_WORKER_PRIVATE_KEY' },
        @{ Service = 'rate-limit-service'; Variable = 'RATE_LIMIT_GATEWAY_PUBLIC_KEY' },
        @{ Service = 'rate-limit-service'; Variable = 'RATE_LIMIT_MONITOR_PUBLIC_KEY' },
        @{ Service = 'monitor-service'; Variable = 'RATE_LIMIT_WORKER_PUBLIC_KEY' }
    )
    $mappingValid = $true
    foreach ($mapping in $expectedMappings) {
        $service = Get-ObjectValue $composeJson.services $mapping.Service
        $environment = Get-ObjectValue $service 'environment'
        $mappedValue = [string](Get-ObjectValue $environment $mapping.Variable)
        $configuredValue = [string]$values[$mapping.Variable]
        if ([string]::IsNullOrWhiteSpace($mappedValue) -or $mappedValue -cne $configuredValue) {
            $mappingValid = $false
        }
    }
    if ($mappingValid) {
        Write-Check PASS 'Compose maps each private key only to its signer and each public key to its verifier.'
    } else {
        Write-Check FAIL 'Compose service-auth key mappings are missing, empty, or inconsistent with the environment file.'
    }

    $sharedMappings = @(
        @{ Variable = 'DB_USER'; Service = 'api-gateway'; ComposeVariable = 'DB_USER' },
        @{ Variable = 'DB_PASSWORD'; Service = 'api-gateway'; ComposeVariable = 'DB_PASSWORD' },
        @{ Variable = 'JWT_SECRET'; Service = 'api-gateway'; ComposeVariable = 'JWT_SECRET' },
        @{ Variable = 'JWT_SECRET'; Service = 'auth-service'; ComposeVariable = 'JWT_SECRET' },
        @{ Variable = 'JWT_SECRET'; Service = 'queue-management-service'; ComposeVariable = 'JWT_SECRET' },
        @{ Variable = 'DB_USER'; Service = 'postgres'; ComposeVariable = 'POSTGRES_USER' },
        @{ Variable = 'DB_PASSWORD'; Service = 'postgres'; ComposeVariable = 'POSTGRES_PASSWORD' }
    )
    $sharedMappingValid = $true
    foreach ($mapping in $sharedMappings) {
        $configuredValue = [string]$values[$mapping.Variable]
        if ([string]::IsNullOrWhiteSpace($configuredValue)) { continue }
        $service = Get-ObjectValue $composeJson.services $mapping.Service
        $environment = Get-ObjectValue $service 'environment'
        $mappedValue = [string](Get-ObjectValue $environment $mapping.ComposeVariable)
        if ($mappedValue -cne $configuredValue) { $sharedMappingValid = $false }
    }
    if ($sharedMappingValid) {
        Write-Check PASS 'Configured database and JWT overrides are shared consistently by Compose.'
    } else {
        Write-Check FAIL 'Compose database or JWT overrides are not mapped consistently.'
    }
}

Write-Output "Summary: $script:failures failure(s), $script:warnings warning(s)."
if ($script:failures -gt 0) { exit 1 }
