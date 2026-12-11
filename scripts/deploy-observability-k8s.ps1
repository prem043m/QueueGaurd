$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ObsDir = Join-Path $RepoRoot "deploy\observability"
$K8sDir = Join-Path $RepoRoot "k8s"

function Apply-ConfigMapFromPath {
    param(
        [string]$Name,
        [string]$SourcePath
    )
    $yaml = kubectl -n queueguard create configmap $Name --from-file=$SourcePath --dry-run=client -o yaml
    $yaml | kubectl apply -f -
}

Write-Host ">>> Creating/updating observability ConfigMaps from deploy/observability..."
Apply-ConfigMapFromPath -Name "tempo-config" -SourcePath (Join-Path $ObsDir "tempo\tempo.yaml")
Apply-ConfigMapFromPath -Name "otel-collector-config" -SourcePath (Join-Path $ObsDir "otel-collector\config.yaml")
Apply-ConfigMapFromPath -Name "loki-config" -SourcePath (Join-Path $ObsDir "loki\loki.yaml")
Apply-ConfigMapFromPath -Name "grafana-datasources" -SourcePath (Join-Path $ObsDir "grafana\provisioning\datasources\datasources.yaml")
Apply-ConfigMapFromPath -Name "grafana-dashboards-provisioning" -SourcePath (Join-Path $ObsDir "grafana\provisioning\dashboards\dashboards.yaml")
Apply-ConfigMapFromPath -Name "grafana-dashboards" -SourcePath (Join-Path $ObsDir "grafana\dashboards")

Write-Host ">>> Applying updated ConfigMap, NetworkPolicies, and service manifests..."
$manifests = @(
    "02-configmap.yaml",
    "10-auth-service.yaml",
    "11-queue-service.yaml",
    "12-worker-service.yaml",
    "13-rate-limit-service.yaml",
    "14-monitor-service.yaml",
    "15-api-gateway.yaml",
    "16-queue-management-service.yaml",
    "22-network-policies.yaml",
    "30-observability.yaml"
)
foreach ($m in $manifests) {
    kubectl apply -f (Join-Path $K8sDir $m)
}

Write-Host ">>> Waiting for observability deployments..."
foreach ($d in @("tempo", "otel-collector", "loki", "prometheus", "alloy", "grafana")) {
    kubectl -n queueguard rollout status "deploy/$d" --timeout=180s
}

Write-Host ">>> Waiting for microservice rollouts..."
foreach ($d in @("auth-service", "queue-service", "worker-service", "rate-limit-service", "monitor-service", "queue-management-service", "api-gateway")) {
    kubectl -n queueguard rollout restart "deploy/$d"
}
foreach ($d in @("auth-service", "queue-service", "worker-service", "rate-limit-service", "monitor-service", "queue-management-service", "api-gateway")) {
    kubectl -n queueguard rollout status "deploy/$d" --timeout=240s
}

Write-Host ">>> Observability stack deployed to Kubernetes (namespace: queueguard)."
Write-Host "Grafana NodePort: http://localhost:30300 (or: kubectl -n queueguard port-forward svc/grafana 3000:3000)"
