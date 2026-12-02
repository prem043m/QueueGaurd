import json
import urllib.request
import urllib.error
import time
import concurrent.futures

INST_1 = "http://localhost:18084/ratelimit/check"
INST_2 = "http://localhost:18085/ratelimit/check"

def send_check(url, ip, user_id=None, org_id=None, path="/api/test", method="GET", cost=1):
    payload = {
        "ip": ip,
        "path": path,
        "method": method,
        "cost": cost
    }
    if user_id:
        payload["userId"] = user_id
    if org_id:
        payload["orgId"] = org_id
    
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=5) as response:
            res_body = json.loads(response.read().decode("utf-8"))
            return res_body.get("data", {})
    except urllib.error.HTTPError as e:
        res_body = json.loads(e.read().decode("utf-8"))
        return res_body.get("data", {})

def test_alternating_instances_user():
    print("--- Test 1: Alternating Requests across Two Independent Docker Instances (User Quota) ---")
    user_id = f"docker-user-{int(time.time())}"
    
    # User burst limit is 60 tokens (* ~1.5 adaptive multiplier = ~90 tokens).
    # Cost = 10 per request -> exactly 9 requests allowed before exhaustion.
    results = []
    for i in range(25):
        url = INST_1 if i % 2 == 0 else INST_2
        ip = f"192.168.99.{i}"  # unique IP so IP policy doesn't trigger
        res = send_check(url, ip, user_id=user_id, cost=10)
        results.append((i % 2, res.get("allowed"), res.get("policyType")))
        
    inst1_allowed = sum(1 for inst, allowed, _ in results if inst == 0 and allowed)
    inst2_allowed = sum(1 for inst, allowed, _ in results if inst == 1 and allowed)
    inst1_rejected = sum(1 for inst, allowed, _ in results if inst == 0 and not allowed)
    inst2_rejected = sum(1 for inst, allowed, _ in results if inst == 1 and not allowed)
    total_allowed = inst1_allowed + inst2_allowed
    total_rejected = inst1_rejected + inst2_rejected
    
    print(f"Total Requests: 25 (cost=10 each)")
    print(f"Instance 1 (Port 18084): Allowed={inst1_allowed}, Rejected={inst1_rejected}")
    print(f"Instance 2 (Port 18085): Allowed={inst2_allowed}, Rejected={inst2_rejected}")
    print(f"Total Allowed across both instances: {total_allowed}")
    print(f"Total Rejected across both instances: {total_rejected}")
    
    assert 8 <= total_allowed <= 14, f"Expected 8-14 allowed (burst ~90 / cost 10), got {total_allowed}"
    assert total_rejected >= 8, f"Expected >= 8 rejected, got {total_rejected}"
    assert inst1_allowed > 0 and inst2_allowed > 0, "Both instances must have allowed requests from the shared bucket"
    assert inst1_rejected > 0 and inst2_rejected > 0, "Both instances must reject requests once quota is exhausted"
    print("✅ TEST 1 PASSED: Independent Docker instances share exact same distributed quota!")

def test_concurrent_load_distribution():
    print("\n--- Test 2: Highly Concurrent Requests Distributed 50/50 across Independent Docker Instances ---")
    org_id = f"docker-org-{int(time.time())}"
    # Queue endpoint policy burst = 100 (* ~1.5 adaptive multiplier = ~150 tokens)
    # 50 concurrent requests with cost=20 -> exactly ~8 allowed, ~42 rejected.
    total_reqs = 50
    
    def worker(i):
        url = INST_1 if i % 2 == 0 else INST_2
        user_id = f"worker-user-{i % 10}"
        ip = f"10.0.1.{i % 50}"
        res = send_check(url, ip, user_id=user_id, org_id=org_id, path=f"/api/v1/organizations/{org_id}/queues/1", cost=20)
        return (i % 2, res.get("allowed"), res.get("policyType"))
    
    with concurrent.futures.ThreadPoolExecutor(max_workers=25) as executor:
        results = list(executor.map(worker, range(total_reqs)))
        
    inst1_allowed = sum(1 for inst, allowed, _ in results if inst == 0 and allowed)
    inst2_allowed = sum(1 for inst, allowed, _ in results if inst == 1 and allowed)
    inst1_rejected = sum(1 for inst, allowed, _ in results if inst == 0 and not allowed)
    inst2_rejected = sum(1 for inst, allowed, _ in results if inst == 1 and not allowed)
    total_allowed = inst1_allowed + inst2_allowed
    total_rejected = inst1_rejected + inst2_rejected
    
    print(f"Total Concurrent Requests: {total_reqs}")
    print(f"Instance 1 (Port 18084): Allowed={inst1_allowed}, Rejected={inst1_rejected}")
    print(f"Instance 2 (Port 18085): Allowed={inst2_allowed}, Rejected={inst2_rejected}")
    print(f"Total Allowed: {total_allowed}")
    print(f"Total Rejected: {total_rejected}")
    
    assert 7 <= total_allowed <= 10, f"Expected 7-10 allowed for org endpoint burst, got {total_allowed}"
    assert total_rejected >= 40, f"Expected >= 40 rejected, got {total_rejected}"
    assert inst1_allowed > 0 and inst2_allowed > 0, "Both instances must participate in granting quota"
    assert inst1_rejected > 0 and inst2_rejected > 0, "Both instances must participate in rejecting requests"
    print("✅ TEST 2 PASSED: Strict concurrency enforcement verified across independent containers!")

if __name__ == "__main__":
    test_alternating_instances_user()
    test_concurrent_load_distribution()
