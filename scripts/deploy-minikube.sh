#!/usr/bin/env bash
# Deploy QueueGuard to Minikube.
# Build/load the seven application images and configure .env secrets first.
#   minikube addons enable ingress
#   ./scripts/deploy-minikube.sh
set -euo pipefail
cd "$(dirname "$0")/.."

echo ">>> ensuring the Minikube ingress controller is enabled"
minikube addons enable ingress
minikube addons enable metrics-server

echo ">>> validating local configuration"
pwsh -NoProfile -File scripts/verify-developer-config.ps1

echo ">>> applying namespace and creating local Kubernetes secrets"
kubectl apply -f k8s/00-namespace.yaml
pwsh -NoProfile -File scripts/setup-minikube-secrets.ps1

echo ">>> applying manifests"
manifests=(k8s/02-configmap.yaml k8s/03-postgres.yaml k8s/04-redis.yaml
  k8s/10-auth-service.yaml k8s/11-queue-service.yaml k8s/12-worker-service.yaml
  k8s/13-rate-limit-service.yaml k8s/14-monitor-service.yaml k8s/15-api-gateway.yaml
  k8s/16-queue-management-service.yaml k8s/20-ingress.yaml k8s/21-hpa-pdb.yaml
  k8s/22-network-policies.yaml)
for f in "${manifests[@]}"; do
  kubectl apply -f "$f"
done

echo ">>> waiting for storage"
kubectl -n queueguard rollout status deploy/postgres --timeout=180s
kubectl -n queueguard rollout status deploy/redis --timeout=120s

echo ">>> ensuring all seven service databases exist (including on existing PVCs)"
kubectl -n queueguard exec deploy/postgres -- sh -ec '
for db in auth_db queue_db worker_db ratelimit_db monitor_db gateway_db qms_db; do
  exists=$(PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U "$POSTGRES_USER" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='\''$db'\''")
  if [ "$exists" != "1" ]; then
    PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$db\""
  fi
done'

echo ">>> waiting for microservices"
for d in auth-service queue-service worker-service rate-limit-service monitor-service queue-management-service api-gateway; do
  kubectl -n queueguard rollout status "deploy/${d}" --timeout=300s
done

echo ""
echo "QueueGuard is up. Resolve queueguard.local to the Minikube IP and access:"
echo "  https://queueguard.local"
minikube ip
