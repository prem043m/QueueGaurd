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


---------------------------------------------------------------------------------------------------






-------------------------------------------------------------------------------------------------

Analyzed .env.example:L1-23
Analyzed RUN.md:L1-80

Here is the complete, beginner-friendly guide to running **QueueGuard** from scratch on Windows (PowerShell).

You need **2 PowerShell terminals** (one for the Backend, one for the Frontend).

> **Important Rule First:** Do **not** run Docker Compose and Kubernetes at the same time — both use port `8080` and will conflict. Below is the cleanest setup using **Docker Compose** (recommended because it builds the latest backend code and includes Prometheus/Grafana).

---

### One-Time Setup (Before Starting)

1. **Start Docker Desktop** and wait until the bottom-left indicator says **Engine running**.
2. Open a PowerShell terminal in the project folder and generate your local `.env` secrets file (only needed once if `.env` does not exist):
   ```powershell
   cd D:\QueueGaurd
   pwsh -File .\scripts\setup-local-secrets.ps1 -GenerateJwtSecret
   ```
3. *(Optional — only if you want a `PLATFORM_ADMIN` account)*: Open `D:\QueueGaurd\.env` and add these two lines at the bottom (use your own password):
   ```env
   PLATFORM_ADMIN_EMAIL=admin@queueguard.local
   PLATFORM_ADMIN_PASSWORD=ChangeMe123!
   ```
4. Install frontend packages (only needed once):
   ```powershell
   cd D:\QueueGaurd\frontend
   npm install
   ```

---

### Running the Project (2 Terminals)

#### Terminal 1 — Backend (All 9 Core Services + Databases)
Open **PowerShell Window 1** and run:
```powershell
cd D:\QueueGaurd
docker compose up --build
```
*(If you also want Prometheus, Grafana, Loki, and Tempo running, use this instead:)*
```powershell
cd D:\QueueGaurd
docker compose --profile observability up --build
```
Wait ~30–60 seconds until services finish starting. **Keep Terminal 1 open.**

*(To verify the backend is ready without closing Terminal 1, you can open `http://localhost:8080/health` in your browser — it should show `{"status":"UP","service":"api-gateway",...}`.)*

---

#### Terminal 2 — Frontend (React + Vite UI)
Open **PowerShell Window 2** and run:
```powershell
cd D:\QueueGaurd\frontend
npm run dev
```
You will see:
```text
Local:   http://localhost:5173/
```
**Keep Terminal 2 open.**

---

### Open the App in Your Browser

- **QueueGuard Web App:** [http://localhost:5173](http://localhost:5173)
  - Click **Create account** to register a normal user, or sign in with your `PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD` if you configured one.
  - After registering, go to **Organizations** to create your first organization (you automatically become `ORG_ADMIN` of that organization), or share your numeric **User ID** with another org's admin.
- *(Optional, if you used `--profile observability`)*:
  - **Prometheus:** [http://localhost:9090](http://localhost:9090)
  - **Grafana:** [http://localhost:3000](http://localhost:3000) (anonymous login is disabled; default local Grafana login is `admin` / `admin`)

---

### How to Stop Everything Cleanly

1. In **Terminal 2** (Frontend): press `Ctrl + C`.
2. In **Terminal 1** (Backend): press `Ctrl + C`, then run:
   ```powershell
   docker compose --profile observability down
   ```
   *(Your database data is saved in Docker volumes, so you won't lose your accounts/organizations unless you add `-v`.)*

---

### Alternative: If You Want to Use Kubernetes Instead of Docker Compose

If you prefer Kubernetes (Docker Desktop K8s), **stop Compose first** (`docker compose --profile observability down`), then use **2 terminals**:
- **Terminal 1:**
  ```powershell
  kubectl port-forward -n queueguard service/api-gateway 8080:80
  ```
- **Terminal 2:**
  ```powershell
  cd D:\QueueGaurd\frontend
  npm run dev
  ```
- Open **[http://localhost:5173](http://localhost:5173)**. *(Note: your current K8s pods are running older `1.0.0` images from before M4/M5, so rebuild the service images before using K8s if you need the M4/M5 endpoints.)*