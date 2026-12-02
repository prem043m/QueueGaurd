docker compose ps
docker ps
docker ps -a
kubectl get pods -A
kubectl cluster-info
kubectl get deployments -A
kubectl get services -A
kubectl version --client
kubectl port-forward -n queueguard service/api-gateway 8080:80

--------------------------------------------------------------------------------------------------
Here is your clear startup guide for **QueueGuard** - Save this:

### QueueGuard - How to Run

Your backend is already deployed in **Docker Desktop Kubernetes**. You only need to connect to it and start the frontend.

#### Step 1: Start Docker Desktop
1. Open Docker Desktop
2. Wait until it says **Kubernetes is running** (bottom left - green)
3. Open PowerShell and check backend:

```powershell
kubectl get pods -n queueguard
```
All pods should be `1/1` and `Running`.

#### Step 2: Connect API Gateway - Terminal 1
Open **PowerShell Window 1** and run:

```powershell
kubectl port-forward -n queueguard service/api-gateway 8080:80
```

You will see:
```
Forwarding from 127.0.0.1:8080 -> 8080
```
**KEEP THIS WINDOW OPEN.** Don't close it while using the app.

#### Step 3: Start Frontend - Terminal 2
Open **PowerShell Window 2** and run:

```powershell
cd D:\QueueGaurd\frontend
npm run dev
```

You will see:
```
Local: http://localhost:5173/
```

#### Step 4: Open App
Open browser:
**http://localhost:5173**

Now you can Register / Login.

---

### To Stop

In both terminals press:
```
Ctrl + C
```
This only stops the port-forward and frontend. It does NOT delete your backend.

### Important - Do NOT Do This Every Time:
- `docker compose up`
- `kubectl apply`
- `npm install`

Only run `npm install` if you get an error about missing dependencies.

### Quick Commands

| What | Command |
| :--- | :--- |
| **Check backend** | `kubectl get pods -n queueguard` |
| **Start Gateway** | `kubectl port-forward -n queueguard service/api-gateway 8080:80` |
| **Start Frontend** | `cd D:\QueueGaurd\frontend` then `npm run dev` |


--------------------------------------------------------------------------------------------
Your Kubernetes services are **SAFE and still running**. You have 2 different things running:

### 1. Your Backend - In KUBERNETES `queueguard` namespace
This is your main project. All 9 services are deployed and running:

**From your last `kubectl get pods -A`:**
```
api-gateway                -> 1/1 Running
auth-service               -> 1/1 Running
monitor-service            -> 1/1 Running
postgres                   -> 1/1 Running
queue-management-service   -> 1/1 Running
queue-service              -> 1/1 Running
rate-limit-service         -> 1/1 Running
redis                      -> 1/1 Running
worker-service             -> 1/1 Running
```

**Your Services:**
```
api-gateway - 10.99.84.46:80 - Entry point for frontend
auth-service - 8081
queue-service - 8082
worker-service - 8083
rate-limit-service - 8084
monitor-service - 8085
queue-management-service - 8086
postgres - 5432
redis - 6379
```
All are `ClusterIP` - means they are internal only. You need `port-forward` to access them from outside. That's why you run `kubectl port-forward -n queueguard service/api-gateway 8080:80`

They will keep running even if you close Docker Desktop / restart PC. You don't need to do `kubectl apply` again.

### 2. Your Observability Stack - In DOCKER COMPOSE
This is your `docker compose ps` part:

```
queueguard-grafana-1 - http://localhost:3000
queueguard-prometheus-1 - http://localhost:9090
queueguard-loki-1, tempo-1, alloy-1, otel-collector-1
```
This is for monitoring / logs / traces. This is separate from Kubernetes.

### 3. Your OLD exited containers - `docker ps -a`
These are old projects, they are NOT running, just history:
```
videomind-db, rag-chatbot-postgres, rag-chatbot-redis, chainride-postgres etc.
```
They are `Exited` - safe to ignore or you can clean them with `docker container prune` if you want.

### Useful commands for your previous services:

```powershell
# Check all QueueGuard backend
kubectl get pods -n queueguard
kubectl get deployments -n queueguard
kubectl get services -n queueguard

# Check logs if something fails
kubectl logs -n queueguard deployment/api-gateway
kubectl logs -n queueguard deployment/auth-service

# Check observability
docker compose ps
docker compose logs grafana

# Full restart if needed (only if pods are crashing)
kubectl rollout restart deployment -n queueguard
```

So your setup is:
**Kubernetes = Backend**
**Docker Compose = Monitoring**

You don't lose anything when you do Ctrl+C on port-forward.


-----------------------------------------------------------------------------------------------