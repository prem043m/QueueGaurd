import json
import urllib.request
import urllib.error
import time
import concurrent.futures
import statistics
import subprocess

TARGET_URL = "http://localhost:18084/ratelimit/check"

def get_redis_info():
    try:
        res = subprocess.run(
            ["docker", "exec", "queueguard-redis-1", "redis-cli", "info"],
            capture_output=True, text=True, check=True
        )
        info = {}
        for line in res.stdout.splitlines():
            if ":" in line and not line.startswith("#"):
                k, v = line.split(":", 1)
                info[k.strip()] = v.strip()
        return info
    except Exception as e:
        return {"error": str(e)}

def single_request(idx):
    # Mix of allowed requests (fresh keys) and rejected requests (high-frequency repeated subject)
    is_repeated = (idx % 2 == 1)
    if is_repeated:
        ip = "192.168.1.1"
        user_id = "repeated-flooder-user"
        org_id = "repeated-flooder-org"
        cost = 10
    else:
        ip = f"10.60.{idx % 100}.{idx % 250}"
        user_id = f"fresh-user-{idx}"
        org_id = f"fresh-org-{idx % 20}"
        cost = 1

    payload = {
        "ip": ip,
        "userId": user_id,
        "orgId": org_id,
        "path": f"/api/v1/organizations/{org_id}/queues/active",
        "method": "POST",
        "cost": cost
    }
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(TARGET_URL, data=data, headers={"Content-Type": "application/json"})
    
    t0 = time.perf_counter()
    status_code = 0
    allowed = False
    try:
        with urllib.request.urlopen(req, timeout=5) as response:
            t1 = time.perf_counter()
            status_code = response.status
            body = json.loads(response.read().decode("utf-8"))
            allowed = body.get("data", {}).get("allowed", False)
    except urllib.error.HTTPError as e:
        t1 = time.perf_counter()
        status_code = e.code
        body = json.loads(e.read().decode("utf-8"))
        allowed = body.get("data", {}).get("allowed", False)
    except Exception as e:
        t1 = time.perf_counter()
        status_code = 500
        
    duration_ms = (t1 - t0) * 1000.0
    return duration_ms, status_code, allowed

def run_benchmark_for_concurrency(num_requests, concurrency):
    print(f"\n=======================================================")
    print(f"--- Benchmark: {num_requests} requests @ Concurrency={concurrency} ---")
    print(f"=======================================================")
    
    start_time = time.perf_counter()
    latencies = []
    allowed_count = 0
    rejected_count = 0
    errors = 0
    
    with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as executor:
        futures = [executor.submit(single_request, i) for i in range(num_requests)]
        for f in concurrent.futures.as_completed(futures):
            lat_ms, code, allowed = f.result()
            latencies.append(lat_ms)
            if code in (200, 429):
                if allowed:
                    allowed_count += 1
                else:
                    rejected_count += 1
            else:
                errors += 1
                
    total_time = time.perf_counter() - start_time
    latencies.sort()
    
    p50 = statistics.median(latencies)
    p90 = latencies[int(len(latencies) * 0.90)]
    p95 = latencies[int(len(latencies) * 0.95)]
    p99 = latencies[int(len(latencies) * 0.99)]
    avg_lat = statistics.mean(latencies)
    throughput = num_requests / total_time
    
    print(f"Total Requests: {num_requests}")
    print(f"Concurrency:    {concurrency} workers")
    print(f"Elapsed Time:   {total_time:.3f} s")
    print(f"Throughput:     {throughput:.2f} req/sec")
    print(f"Decisions:")
    print(f"  Allowed:      {allowed_count} ({allowed_count/num_requests*100:.1f}%)")
    print(f"  Rejected:     {rejected_count} ({rejected_count/num_requests*100:.1f}%)")
    print(f"  Errors:       {errors}")
    print(f"Latency Percentiles:")
    print(f"  Average:      {avg_lat:.2f} ms")
    print(f"  p50:          {p50:.2f} ms")
    print(f"  p90:          {p90:.2f} ms")
    print(f"  p95:          {p95:.2f} ms")
    print(f"  p99:          {p99:.2f} ms")
    print(f"  Max:          {max(latencies):.2f} ms")
    return {
        "concurrency": concurrency,
        "requests": num_requests,
        "throughput": throughput,
        "avg": avg_lat,
        "p50": p50,
        "p95": p95,
        "p99": p99,
        "allowed": allowed_count,
        "rejected": rejected_count
    }

def main():
    print("=== QueueGuard Expanded Multi-Concurrency Benchmark ===")
    print(f"Target URL: {TARGET_URL}")
    redis_info = get_redis_info()
    print(f"Redis Connected Clients: {redis_info.get('connected_clients', 'N/A')}")
    print(f"Redis Used Memory:       {redis_info.get('used_memory_human', 'N/A')}")
    
    concurrencies = [10, 25, 50]
    results = []
    for c in concurrencies:
        res = run_benchmark_for_concurrency(600, c)
        results.append(res)
        time.sleep(1)
        
    print("\n\n=======================================================")
    print("=== MULTI-CONCURRENCY SUMMARY TABLE ===")
    print("=======================================================")
    print(f"{'Concurrency':<12} | {'Reqs':<6} | {'Throughput':<12} | {'Allowed':<8} | {'Rejected':<8} | {'Avg (ms)':<10} | {'p50 (ms)':<10} | {'p95 (ms)':<10} | {'p99 (ms)':<10}")
    print("-" * 105)
    for r in results:
        print(f"{r['concurrency']:<12} | {r['requests']:<6} | {r['throughput']:<10.2f} r/s | {r['allowed']:<8} | {r['rejected']:<8} | {r['avg']:<10.2f} | {r['p50']:<10.2f} | {r['p95']:<10.2f} | {r['p99']:<10.2f}")
    
    redis_after = get_redis_info()
    print("-" * 105)
    print(f"Final Redis Used Memory: {redis_after.get('used_memory_human', 'N/A')}")
    print(f"Final Redis Peak Memory: {redis_after.get('used_memory_peak_human', 'N/A')}")

if __name__ == "__main__":
    main()
