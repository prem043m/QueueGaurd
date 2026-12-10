import time
import urllib.request
import urllib.parse
import json
import base64

def generate_traffic_and_verify():
    print("Sending requests to rate-limit-service to generate live metrics...")
    data = json.dumps({"ip": "10.99.1.1", "userId": "grafana-test-user", "path": "/api/v1/queues", "cost": 1}).encode("utf-8")
    for i in range(100):
        try:
            req = urllib.request.Request("http://localhost:8084/ratelimit/check", data=data, headers={"Content-Type": "application/json"})
            urllib.request.urlopen(req, timeout=2)
        except Exception as e:
            pass

    print("Waiting 16 seconds for Prometheus to complete scrape interval...")
    time.sleep(16)

    auth = base64.b64encode(b"admin:admin").decode("ascii")
    expr1 = 'histogram_quantile(0.95, sum by (le) (rate(queueguard_ratelimit_duration_seconds_bucket[1m])))'
    expr2 = 'histogram_quantile(0.95, sum by (le) (rate(queueguard_ratelimit_redis_duration_seconds_bucket[1m])))'

    for name, expr in [('Panel 3 (Evaluation Latency p95)', expr1), ('Panel 4 (Redis Lua Latency p95)', expr2)]:
        # 1. Query Prometheus Directly
        encoded_expr = urllib.parse.quote(expr)
        prom_url = f"http://localhost:9090/api/v1/query?query={encoded_expr}"
        with urllib.request.urlopen(prom_url) as res:
            p_data = json.loads(res.read().decode("utf-8"))
            p_status = p_data.get("status")
            p_result = p_data.get("data", {}).get("result", [])
            print(f"\n[Prometheus] {name}: Status={p_status}, Series returned={len(p_result)}")
            for r in p_result:
                val = r.get("value", [0, 0])[1]
                print(f"  Live metric value: {float(val)*1000:.3f} ms")

        # 2. Query via Grafana Datasource Proxy API
        grafana_url = f"http://localhost:3000/api/datasources/proxy/uid/prometheus/api/v1/query?query={encoded_expr}"
        req_grafana = urllib.request.Request(grafana_url, headers={"Authorization": f"Basic {auth}"})
        with urllib.request.urlopen(req_grafana) as res:
            g_data = json.loads(res.read().decode("utf-8"))
            g_status = g_data.get("status")
            g_result = g_data.get("data", {}).get("result", [])
            print(f"[Grafana Proxy] {name}: Status={g_status}, Series returned={len(g_result)}")
            for r in g_result:
                val = r.get("value", [0, 0])[1]
                print(f"  Grafana rendered value: {float(val)*1000:.3f} ms")

if __name__ == "__main__":
    generate_traffic_and_verify()
