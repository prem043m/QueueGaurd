#requires -Version 7.0
[CmdletBinding()]
param(
    [string]$GatewayBaseUrl = 'http://localhost:8080',
    [string]$QmsBaseUrl = 'http://localhost:8086'
)

$ErrorActionPreference = 'Stop'
$script:failures = 0

function Write-Check {
    param([ValidateSet('PASS', 'FAIL', 'WARNING')][string]$Status, [string]$Message)
    Write-Output "[$Status] $Message"
    if ($Status -eq 'FAIL') { $script:failures++ }
}

$client = [Net.Http.HttpClient]::new()
$client.Timeout = [TimeSpan]::FromSeconds(8)
try {
    foreach ($check in @(
        @{ Name = 'Gateway health'; Url = "$($GatewayBaseUrl.TrimEnd('/'))/health" },
        @{ Name = 'QMS health'; Url = "$($QmsBaseUrl.TrimEnd('/'))/health" }
    )) {
        try {
            $response = $client.GetAsync($check.Url).GetAwaiter().GetResult()
            if ([int]$response.StatusCode -eq 200) {
                Write-Check PASS "$($check.Name) returned HTTP 200."
            } else {
                Write-Check FAIL "$($check.Name) returned HTTP $([int]$response.StatusCode)."
            }
            $response.Dispose()
        } catch {
            Write-Check FAIL "$($check.Name) could not be reached."
        }
    }

    $tenantRequest = [Net.Http.HttpRequestMessage]::new(
        [Net.Http.HttpMethod]::Get,
        "$($GatewayBaseUrl.TrimEnd('/'))/v1/organizations/mine")
    try {
        $tenantResponse = $client.SendAsync($tenantRequest).GetAwaiter().GetResult()
        if ([int]$tenantResponse.StatusCode -eq 401) {
            Write-Check PASS 'Unauthenticated tenant request is rejected with HTTP 401.'
        } else {
            Write-Check FAIL "Unauthenticated tenant request returned HTTP $([int]$tenantResponse.StatusCode), expected 401."
        }
        $tenantResponse.Dispose()
    } catch {
        Write-Check FAIL 'Unauthenticated tenant request could not be completed.'
    } finally {
        $tenantRequest.Dispose()
    }

    $probeId = [Guid]::NewGuid().ToString('N')
    $loginBody = @{
        email = "connectivity-probe-$probeId@example.invalid"
        password = "ProbeOnly-$probeId"
    } | ConvertTo-Json -Compress
    $loginRequest = [Net.Http.HttpRequestMessage]::new(
        [Net.Http.HttpMethod]::Post,
        "$($GatewayBaseUrl.TrimEnd('/'))/api/auth/login")
    $loginRequest.Content = [Net.Http.StringContent]::new(
        $loginBody, [Text.Encoding]::UTF8, 'application/json')
    try {
        $loginResponse = $client.SendAsync($loginRequest).GetAwaiter().GetResult()
        $mode = $null
        if ($loginResponse.Headers.Contains('X-RateLimit-Mode')) {
            $mode = ($loginResponse.Headers.GetValues('X-RateLimit-Mode') | Select-Object -First 1)
        }
        if ([int]$loginResponse.StatusCode -eq 401 -and $mode -eq 'distributed') {
            Write-Check PASS 'Gateway-to-Rate Limit service authentication and Auth proxy path were exercised; the synthetic login was rejected as expected.'
        } else {
            Write-Check FAIL "Synthetic login returned HTTP $([int]$loginResponse.StatusCode) with rate-limit mode '$mode'; expected HTTP 401 and distributed mode."
        }
        $loginResponse.Dispose()
    } catch {
        Write-Check FAIL 'Synthetic login request could not be completed.'
    } finally {
        $loginRequest.Dispose()
    }
} finally {
    $client.Dispose()
}

$internalTargets = @(
    @{ Service = 'auth-service'; Url = 'http://auth-service:8081/health' },
    @{ Service = 'queue-service'; Url = 'http://queue-service:8082/health' },
    @{ Service = 'worker-service'; Url = 'http://worker-service:8083/health' },
    @{ Service = 'rate-limit-service'; Url = 'http://rate-limit-service:8084/health' },
    @{ Service = 'monitor-service'; Url = 'http://monitor-service:8085/health' },
    @{ Service = 'queue-management-service'; Url = 'http://queue-management-service:8086/health' }
)

foreach ($target in $internalTargets) {
    $null = & docker compose exec -T api-gateway wget -qO- $target.Url 2>$null
    if ($LASTEXITCODE -eq 0) {
        Write-Check PASS "$($target.Service) resolves and answers its internal health endpoint."
    } else {
        Write-Check FAIL "$($target.Service) could not be verified from the Gateway container."
    }
}

Write-Output "Summary: $script:failures failure(s)."
if ($script:failures -gt 0) { exit 1 }
