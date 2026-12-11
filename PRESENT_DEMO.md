Ran check database names in k8s manifests and db-init

Yes — **all 5 rubric criteria (20/20 marks) are 100% implemented** in your codebase. Nothing was modified.

Below is the **Tech Stack Summary** followed by the exact **Live Demo Playbook** (using **2 PowerShell terminals**) to prove every single mark to your sir.

---

### 1. Is Everything Implemented? + Tech Stack Used

| Rubric Criterion (Marks) | Implemented? | Tech Stack & Where It Lives in Your Code |
|---|---|---|
| **1. Deployment on Minikube (5)** | **Yes** (manifests ready in `k8s/`) | **Minikube**, **Kubernetes** (`Deployment`, `Service`, `Ingress`, `ConfigMap`, `Secret`, `NetworkPolicy`), **Docker** multi-stage builds (`deploy/Dockerfile`, `frontend/Dockerfile`), **NGINX Ingress** |
| **2. Separate Database per Service (4)** | **Yes** (7 isolated DBs) | **PostgreSQL 16** + **Spring Data JPA / HikariCP**: `gateway_db`, `auth_db`, `queue_db`, `worker_db`, `ratelimit_db`, `monitor_db`, `qms_db` (`deploy/db-init/init-databases.sql` & `DB_NAME` in `k8s/*.yaml`) |
| **3. Cross-Service Communication (4)** | **Yes** (Sync + Async) | **Sync:** Java `HttpClient` (`ProxyClient.java`, `RateLimitFilter.java` calling `rate-limit-service /ratelimit/check`). **Async:** Transactional **Outbox/Inbox** (`queue-management-service`) + **Redis Streams / WorkerEngine** (`queue-service` ↔ `worker-service`) |
| **4. Resilience (4)** | **Yes** (Circuit Breaker + Fallback) | **Resilience4j** (`CircuitBreaker`, `Bulkhead`, deadline retries in `ProxyClient.java`), **Degraded in-memory fallback** in `RateLimitFilter.java`, K8s `readinessProbe` / `livenessProbe` |
| **5. Security at Gateway (3)** | **Yes** (JWT + Audit + NetPol) | **HS256 JWT** (`JwtAuthFilter.java` at `api-gateway` + `JwtUtil.java`), **Asymmetric Service JWT** (`ServiceJwtUtil.java`), `PLATFORM_ADMIN` & Org RBAC, `audit_log` table, K8s `NetworkPolicy` (`default-deny-ingress`) |

---

### 2. How Many Terminals Do You Need?

You need **2 PowerShell terminals**:
- **Terminal 1:** Keeps `kubectl port-forward` open to the Kubernetes `api-gateway` (`localhost:8080`). *(Or if you run `npm run dev` for the React UI too, open a 3rd terminal for the frontend.)*
- **Terminal 2:** Runs your demo commands (`kubectl`, `psql`, `curl`/`Invoke-RestMethod`) in front of your sir.

*(Before the demo, make sure your Kubernetes cluster is running (`minikube start --memory=10240 --cpus=4` or Docker Desktop Kubernetes), deploy the core stack via `./scripts/deploy-minikube.sh`, and deploy the Kubernetes observability stack via `pwsh -NoProfile -File .\scripts\deploy-observability-k8s.ps1`. Wait until `kubectl get pods -n queueguard` shows all pods `Running` `1/1`.)*

---

### 3. Step-by-Step Demo Commands to Show Your Sir

#### In Terminal 1 (Keep Open)
```powershell
kubectl port-forward -n queueguard service/api-gateway 8080:80
```
*(For Grafana at `http://localhost:3000`: on Docker Desktop Kubernetes or `minikube tunnel`, the `grafana` `LoadBalancer` binds `localhost:3000` automatically; otherwise run `kubectl port-forward -n queueguard service/grafana 3000:3000` in another tab. For the React UI, run `cd frontend && npm run dev` -> `http://localhost:5173`.)*

#### In Terminal 2 (Run Each Section Live for Your Sir)

---

#### Demo 1 — Deployment on Minikube (5 Marks)
Show all pods, services, ingress, and network policies running in Minikube's `queueguard` namespace:
```powershell
kubectl config current-context
kubectl get pods,svc,ingress,networkpolicy -n queueguard
```
**What to point out:** All services are running as separate Pods and ClusterIP Services inside the `queueguard` namespace, behind `api-gateway` and `Ingress`.

---

#### Demo 2 — Each Service Has Its Own Database (4 Marks)
Query the running PostgreSQL pod directly to list all 7 separate databases:
```powershell
kubectl exec -n queueguard deploy/postgres -- psql -U queueguard -d postgres -c "\l"
```
**What to point out:** `auth_db`, `gateway_db`, `monitor_db`, `qms_db`, `queue_db`, `ratelimit_db`, and `worker_db` — 7 completely isolated databases, one per microservice.

---

#### Demo 3 — Security Checked at the Gateway (3 Marks)
Show that `api-gateway` blocks unauthenticated requests with `401 Unauthorized` **before** they ever reach downstream services:
```powershell
# 1) Unauthenticated request -> Gateway rejects with 401
curl.exe -i http://localhost:8080/v1/organizations/mine
```
Then register/login through the Gateway and show it succeeds with a JWT:
```powershell
# 2) Login/Register -> returns JWT
$reg = Invoke-RestMethod -Method Post -Uri "http://localhost:8080/api/auth/register" -ContentType "application/json" -Body '{"email":"demo@test.com","password":"Password123!","displayName":"Demo User"}'
$token = $reg.data.token
$token
```
```powershell
# 3) Authenticated request with Bearer JWT -> Gateway validates and forwards (200 OK)
Invoke-RestMethod -Method Get -Uri "http://localhost:8080/v1/organizations/mine" -Headers @{ Authorization = "Bearer $token" }
```
**What to point out:** Request #1 was stopped at `JwtAuthFilter` in `api-gateway` (`401` + recorded in `gateway_db.audit_log`); Request #3 passed Gateway JWT validation and reached `queue-management-service`.

---

#### Demo 4 — Cross-Service Communication: 1 Sync + 1 Async (4 Marks)
- **Synchronous Call** (Gateway → Auth Service / QMS + Gateway → Rate-Limit Service):
  Creating an organization synchronously calls `api-gateway` → `rate-limit-service` (`POST /ratelimit/check`) → `queue-management-service` (`POST /v1/organizations`):
  ```powershell
  $org = Invoke-RestMethod -Method Post -Uri "http://localhost:8080/v1/organizations" -Headers @{ Authorization = "Bearer $token" } -ContentType "application/json" -Body '{"name":"Demo Org","organizationType":"UNIVERSITY"}'
  $org.data
  ```
- **Asynchronous Event** (Queue Service → Worker Service):
  Check `worker-service` logs or stats while a message is processed asynchronously in the background:
  ```powershell
  kubectl logs -n queueguard deploy/worker-service --tail=20
  kubectl logs -n queueguard deploy/queue-management-service --tail=20
  ```
  **What to point out:** `queue-management-service` persists transactional Outbox/Inbox events asynchronously, and `worker-service` polls and processes queued jobs asynchronously in the background without blocking HTTP callers.

---

#### Demo 5 — Resilience: One Service Goes Down While Others Still Answer (4 Marks)
1. **Take `rate-limit-service` (or `queue-service`) completely down** by scaling it to `0` replicas:
   ```powershell
   kubectl scale deployment/rate-limit-service -n queueguard --replicas=0
   kubectl get pods -n queueguard
   ```
   *(Your sir will see `rate-limit-service` has `0/0` pods — it is completely down.)*
2. **Send requests through `api-gateway` while `rate-limit-service` is down:**
   ```powershell
   # Gateway health & circuit breaker states
   Invoke-RestMethod -Uri "http://localhost:8080/health"

   # Auth / QMS still answer normally using Gateway's degraded local fallback!
   Invoke-RestMethod -Method Get -Uri "http://localhost:8080/v1/organizations/mine" -Headers @{ Authorization = "Bearer $token" }
   ```
3. **Show the degraded fallback log in `api-gateway`:**
   ```powershell
   kubectl logs -n queueguard deploy/api-gateway --tail=15
   ```
4. **Restore `rate-limit-service`:**
   ```powershell
   kubectl scale deployment/rate-limit-service -n queueguard --replicas=1
   ```
**What to point out:** Even with `rate-limit-service` at `0` replicas, `api-gateway` catches the failure, activates its local fallback rate limiter / Resilience4j circuit breaker, and `auth-service` + `queue-management-service` **continue serving requests** without crashing.

---

#### Demo 6 — Kubernetes Observability (Prometheus, Grafana, Loki, Tempo)
Show the full observability stack running natively inside the `queueguard` namespace ([k8s/30-observability.yaml](k8s/30-observability.yaml)):
1. **Verify all observability pods are `1/1 Running`:**
   ```powershell
   kubectl get pods -n queueguard -l "app in (prometheus,grafana,loki,tempo,otel-collector,alloy)"
   ```
2. **Verify Prometheus is scraping all 7 microservices on `:9090/actuator/prometheus`:**
   ```powershell
   $t = kubectl -n queueguard exec deploy/prometheus -- wget -qO- "http://localhost:9090/api/v1/targets" | ConvertFrom-Json
   $t.data.activeTargets | ForEach-Object { "$($_.labels.app): $($_.health)" }
   ```
3. **Open Grafana** at `http://localhost:3000` to show the provisioned QueueGuard dashboards (Prometheus metrics, Loki pod logs collected by Alloy, and distributed OTLP traces in Tempo).

---

#### Demo 7 — Scaling Up, Scaling Down & Self-Healing
```powershell
# Scale worker-service up to 4 pods, then back down to 2
kubectl scale deployment/worker-service -n queueguard --replicas=4
kubectl get pods -n queueguard -l app=worker-service
kubectl scale deployment/worker-service -n queueguard --replicas=2

# View HorizontalPodAutoscaler & live pod resource usage
kubectl get hpa -n queueguard
kubectl top pods -n queueguard
```