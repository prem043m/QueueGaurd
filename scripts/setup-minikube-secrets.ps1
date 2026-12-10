#requires -Version 7.0
[CmdletBinding()]
param(
    [string]$EnvironmentFile = (Join-Path (Split-Path -Parent $PSScriptRoot) '.env'),
    [string]$Domain = 'queueguard.local'
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = Split-Path -Parent $PSScriptRoot
if (-not [IO.Path]::IsPathRooted($EnvironmentFile)) {
    $EnvironmentFile = Join-Path $repositoryRoot $EnvironmentFile
}
$EnvironmentFile = [IO.Path]::GetFullPath($EnvironmentFile)

if (-not (Test-Path -LiteralPath $EnvironmentFile -PathType Leaf)) {
    throw 'Environment file is missing. Run scripts/setup-local-secrets.ps1 -GenerateJwtSecret first.'
}
if ($EnvironmentFile -eq [IO.Path]::GetFullPath((Join-Path $repositoryRoot '.env'))) {
    $null = & git -C $repositoryRoot check-ignore --quiet -- .env 2>$null
    if ($LASTEXITCODE -ne 0) {
        throw '.env is not ignored by Git; refusing to send local secrets to Kubernetes.'
    }
}

$values = @{}
foreach ($line in [IO.File]::ReadAllLines($EnvironmentFile)) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
        $name = $Matches[1]
        if ($values.ContainsKey($name)) {
            throw "Duplicate $name entries in the environment file; resolve them before deployment."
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

$jwtSecret = [string]$values['JWT_SECRET']
if ([string]::IsNullOrWhiteSpace($jwtSecret) -or $jwtSecret.Length -lt 16 -or $jwtSecret -match '[<>]') {
    throw 'JWT_SECRET is missing, too short, or still a placeholder; generate it with setup-local-secrets.ps1 -GenerateJwtSecret.'
}

$serviceAuthNames = @(
    'RATE_LIMIT_GATEWAY_PRIVATE_KEY',
    'RATE_LIMIT_GATEWAY_PUBLIC_KEY',
    'RATE_LIMIT_MONITOR_PRIVATE_KEY',
    'RATE_LIMIT_MONITOR_PUBLIC_KEY',
    'RATE_LIMIT_WORKER_PRIVATE_KEY',
    'RATE_LIMIT_WORKER_PUBLIC_KEY'
)
foreach ($name in $serviceAuthNames) {
    if ([string]::IsNullOrWhiteSpace([string]$values[$name])) {
        throw "$name is missing. Run scripts/setup-local-secrets.ps1 and scripts/verify-developer-config.ps1."
    }
}

if (-not (Get-Command kubectl -ErrorAction SilentlyContinue)) {
    throw 'kubectl was not found on PATH.'
}
$namespace = & kubectl get namespace queueguard --ignore-not-found -o name
if ($LASTEXITCODE -ne 0 -or -not $namespace) {
    throw 'Namespace queueguard must exist before creating deployment secrets.'
}

function Apply-Secret {
    param([hashtable]$Secret)
    $json = ConvertTo-Json -InputObject $Secret -Depth 8 -Compress
    $json | & kubectl apply -f - | Out-Host
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to apply Kubernetes Secret $($Secret.metadata.name)."
    }
}

$runtimeSecret = @{
    apiVersion = 'v1'
    kind = 'Secret'
    metadata = @{ name = 'queueguard-runtime'; namespace = 'queueguard' }
    type = 'Opaque'
    stringData = @{
        DB_USER = if ([string]::IsNullOrWhiteSpace([string]$values['DB_USER'])) { 'queueguard' } else { [string]$values['DB_USER'] }
        DB_PASSWORD = if ([string]::IsNullOrWhiteSpace([string]$values['DB_PASSWORD'])) { 'queueguard' } else { [string]$values['DB_PASSWORD'] }
        JWT_SECRET = $jwtSecret
    }
}
Apply-Secret $runtimeSecret

$serviceAuthSecretNames = @{
    RATE_LIMIT_GATEWAY_PRIVATE_KEY = 'queueguard-gateway-signing'
    RATE_LIMIT_GATEWAY_PUBLIC_KEY = 'queueguard-gateway-verification'
    RATE_LIMIT_MONITOR_PRIVATE_KEY = 'queueguard-monitor-signing'
    RATE_LIMIT_MONITOR_PUBLIC_KEY = 'queueguard-monitor-verification'
    RATE_LIMIT_WORKER_PRIVATE_KEY = 'queueguard-worker-signing'
    RATE_LIMIT_WORKER_PUBLIC_KEY = 'queueguard-worker-verification'
}
foreach ($name in $serviceAuthNames) {
    $serviceAuthSecret = @{
        apiVersion = 'v1'
        kind = 'Secret'
        metadata = @{ name = $serviceAuthSecretNames[$name]; namespace = 'queueguard' }
        type = 'Opaque'
        stringData = @{}
    }
    $serviceAuthSecret.stringData[$name] = [string]$values[$name]
    Apply-Secret $serviceAuthSecret
}

$rsa = [Security.Cryptography.RSA]::Create()
$certificate = $null
try {
    $rsa.KeySize = 2048
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
        "CN=$Domain",
        $rsa,
        [Security.Cryptography.HashAlgorithmName]::SHA256,
        [Security.Cryptography.RSASignaturePadding]::Pkcs1
    )
    $san = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $san.AddDnsName($Domain)
    $request.CertificateExtensions.Add($san.Build())
    $request.CertificateExtensions.Add(
        [Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $false)
    )
    $request.CertificateExtensions.Add(
        [Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new(
            [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor
            [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment,
            $false
        )
    )
    $certificate = $request.CreateSelfSigned(
        [DateTimeOffset]::UtcNow.AddMinutes(-5),
        [DateTimeOffset]::UtcNow.AddDays(365)
    )
    $tlsSecret = @{
        apiVersion = 'v1'
        kind = 'Secret'
        metadata = @{ name = 'queueguard-tls'; namespace = 'queueguard' }
        type = 'kubernetes.io/tls'
        stringData = @{
            'tls.crt' = $certificate.ExportCertificatePem()
            'tls.key' = $rsa.ExportPkcs8PrivateKeyPem()
        }
    }
    Apply-Secret $tlsSecret
} finally {
    if ($null -ne $certificate) { $certificate.Dispose() }
    $rsa.Dispose()
}

Write-Output 'Runtime, service-auth, and self-signed Ingress TLS Secrets are ready; secret values were not displayed.'
