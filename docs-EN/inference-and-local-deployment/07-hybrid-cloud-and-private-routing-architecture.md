---
title: "Hybrid Cloud and Private Routing Architecture: Cost Modeling, Capacity Planning, Load Testing, and Failover"
tags:
  - ai-agent-engineer
  - hybrid-cloud
  - capacity-planning
  - load-testing
  - failover
  - llmops
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 推理引擎与私有部署/07-混合云与私有化路由架构.md
translation_source_hash: 32c85a7c7f7ff6041204b3983e5007c969090fd35d924a4f5aa552dd568f2210
translation_route: zh-CN/推理引擎与私有部署/07-混合云与私有化路由架构
translation_default_route: zh-CN/推理引擎与私有部署/07-混合云与私有化路由架构
---

# Hybrid Cloud and Private Routing Architecture: Cost Modeling, Capacity Planning, Load Testing, and Failover

> [!abstract] Core Mental Model
> - **Optimal serving economics is almost always "Base Private + Burst Cloud," rarely 100% either way**: Real traffic swings 3–5x between night troughs and Monday 10 AM peaks. Buying 24/7 GPUs for the highest spike leaves 70% of silicon idle overnight, whereas hosting the steady 75–85% baseline privately and spilling bursts to serverless cloud APIs minimizes total monthly spend.
> - **Size GPU fleets from measured SLA-bounded Goodput—never marketing peak tokens/sec**: Always benchmark with realistic multi-turn prefix hit ratios and skewed input/output distributions, then layer N+1 redundancy and a 15–30% safety buffer.
> - **Data classification strictly governs failover boundaries**: Public or redacted traffic may spill over to approved cloud endpoints during peaks or node outages; **`CONFIDENTIAL` / raw-PII traffic must NEVER leave the private boundary**—fail closed to a local fallback model or bounded queue instead.
> - **Drive routing and circuit breakers from four live engine gauges**: `num_requests_waiting`, `gpu_cache_usage_perc`, P95 TTFT, and P95 TPOT.

## The Problem and Intuition: Why Fleets Sized to Daily Averages Melt at 10 AM Monday

A capacity-planning failure that catches almost every first-time platform team:
- Daily traffic totals **432,000 requests** → average $\frac{432,000}{86,400} = 5\ \text{req/s}$.
- One H100 handles $6\ \text{req/s}$, so the architect provisions 2×H100 for "plenty of active-active headroom."

At 10:00 AM Monday, reality hits: 85% of enterprise traffic lands inside 8 business hours with a 3.5x burst, pushing live arrival rate to **28 req/s**. Two H100s top out at 12 req/s; `gpu_cache_usage_perc` pins at 99%, queues hit 300+, TTFT climbs to 25 s, and naive client retries trigger a **retry storm** multiplying load 3x. Conversely, renting 8×H100 24/7 just for two peak hours a week burns over USD 100k/year in idle silicon.

**Hybrid Base + Burst routing** resolves both extremes cleanly.

## Architecture and Mechanics: Data Tiering, Prefix Affinity, Queue Spillover, and Circuit Breaking

```mermaid
flowchart TD
    Client["Multi-Turn Agent Client (session_id / data_tier / complexity)"] --> GW["Smart AI Routing Gateway (LiteLLM / Envoy + FastAPI)"]

    GW --> Policy{"1. Privacy Tier & Difficulty Routing"}
    Policy -- "Hard Reasoning (~15%) & Cloud-Allowed" --> CloudA["Primary Frontier Cloud API (Anthropic / OpenAI / Gemini)"]
    Policy -- "Strict On-Prem (CONFIDENTIAL)" --> PrivOnly["Zero-Egress Pool: Private Cluster Only (32B Primary -> 8B Fallback)"]
    Policy -- "Standard High-Volume (~85%)" --> Health{"2. Live Private Fleet Gauges (KV < 85% & Queue < 10)"}

    Health -- "Healthy Headroom" --> Hash["3. Prefix-Aware Consistent Hashing (Sticky by session_id)"]
    Hash --> P1["Private vLLM / SGLang Replica #1"]
    Hash --> P2["Private vLLM / SGLang Replica #2"]
    Hash --> P3["Private vLLM / SGLang Replica #N"]

    Health -- "Peak Overload / Circuit Open" --> Spill{"Cloud Spillover Allowed?"}
    Spill -- "Yes (Public / Redacted)" --> CloudB["Cloud Serverless Equivalent (Pay-Per-Token Burst)"]
    Spill -- "No (Confidential)" --> Fallback["Local High-Throughput Small Model or Controlled 429"]

    CloudA -. "Primary Cloud 5xx / 429 Circuit Open" .-> CloudBackup["Cross-Provider Backup Cloud API"]
```

### Four Production Routing Rules

1. **Enforce privacy tiering at the server boundary**: Tag every request with trusted server-side `data_tier` (`public`, `internal_redacted`, `confidential`), never trusting prompt contents—and make egress physically unreachable for `confidential` paths (see [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance]]).
2. **Prefix-aware + load-aware hybrid scheduling**: Stick sessions to warm replicas under normal load to protect Prefix Cache hit rates, but spill over to the least-loaded healthy sibling whenever the preferred replica's queue or KV gauge crosses threshold.
3. **Proactive spillover of *new* sessions before saturation**: Poll engine `/metrics` every 1–2 s. When fleet-wide KV usage exceeds 85% or waiting queues climb, spill **brand-new first-turn sessions** to cloud while letting active multi-turn sessions finish on private GPUs where their warm KV-cache already lives!
4. **Stop retry storms and cancel orphaned decodes**: Enforce exponential backoff with full jitter, cap retry budgets at ≤10%, and propagate client disconnects immediately so vLLM/SGLang cancels orphaned generations and reclaims KV blocks.

## Concrete Code: Hybrid Fleet Optimizer + Privacy-Safe Failover Router (Python 3.12+)

### Example A: Base + Burst Monthly TCO Optimizer

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class HourlyTrafficProfile:
    hourly_qps: tuple[float, ...]
    avg_in_tokens: int = 2500
    avg_out_tokens: int = 350
    cache_hit_ratio: float = 0.70


def optimize_hybrid_fleet(
    traffic: HourlyTrafficProfile,
    *,
    replica_goodput_qps: float,
    replica_hourly_gpu_usd: float,
    cloud_in_usd_per_1m: float = 0.80,
    cloud_cached_usd_per_1m: float = 0.20,
    cloud_out_usd_per_1m: float = 2.40,
    min_ha_replicas: int = 2,
    max_candidates: int = 10,
) -> list[dict[str, float | int]]:
    """Sweep private replica counts to find the minimum monthly Base (private) + Burst (cloud) TCO."""
    results: list[dict[str, float | int]] = []
    eff_in_price = (
        (1.0 - traffic.cache_hit_ratio) * cloud_in_usd_per_1m
        + traffic.cache_hit_ratio * cloud_cached_usd_per_1m
    )
    cloud_cost_per_req = (
        (traffic.avg_in_tokens * eff_in_price + traffic.avg_out_tokens * cloud_out_usd_per_1m)
        / 1_000_000
    )

    for replicas in range(0, max_candidates + 1):
        if 0 < replicas < min_ha_replicas:
            continue
        private_safe_qps = replicas * replica_goodput_qps * 0.85

        daily_private_reqs = 0.0
        daily_cloud_reqs = 0.0
        for qps in traffic.hourly_qps:
            served_priv = min(qps, private_safe_qps)
            spilled_cloud = max(0.0, qps - served_priv)
            daily_private_reqs += served_priv * 3600
            daily_cloud_reqs += spilled_cloud * 3600

        monthly_gpu_usd = replicas * replica_hourly_gpu_usd * 24 * 30
        monthly_cloud_usd = daily_cloud_reqs * 30 * cloud_cost_per_req
        total_monthly_usd = monthly_gpu_usd + monthly_cloud_usd
        priv_share = daily_private_reqs / max(1.0, daily_private_reqs + daily_cloud_reqs)

        results.append(
            {
                "private_replicas": replicas,
                "private_share_pct": round(priv_share * 100, 1),
                "monthly_private_gpu_usd": round(monthly_gpu_usd, 0),
                "monthly_cloud_burst_usd": round(monthly_cloud_usd, 0),
                "total_monthly_usd": round(total_monthly_usd, 0),
            }
        )
    return sorted(results, key=lambda row: row["total_monthly_usd"])


if __name__ == "__main__":
    # Realistic workday curve: 2 req/s overnight, 16-22 steady daytime, 34 req/s morning spike
    tidal_24h = (
        2, 2, 2, 2, 2, 3, 5, 10, 18, 34, 30, 22,
        16, 20, 26, 28, 22, 16, 10, 8, 6, 5, 3, 2,
    )
    ranking = optimize_hybrid_fleet(
        HourlyTrafficProfile(hourly_qps=tidal_24h),
        replica_goodput_qps=8.0,
        replica_hourly_gpu_usd=4.5,
    )
    print("=== Top Hybrid Fleet Configurations (Lowest Monthly Total USD First) ===")
    for row in ranking[:5]:
        print(" ", row)
```

### Example B: Privacy-Safe Prefix-Aware Failover Router

```python
from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Literal


@dataclass
class ReplicaTelemetry:
    url: str
    kv_cache_usage: float       # From Prometheus vllm:gpu_cache_usage_perc [0, 1]
    waiting_queue: int          # From Prometheus vllm:num_requests_waiting
    consecutive_errors: int = 0
    circuit_open_until: float = 0.0


class HybridAgentRouter:
    """Combines privacy tiering, prefix affinity, live KV headroom, and circuit breaking."""

    def __init__(self, private_replicas: list[ReplicaTelemetry], cloud_endpoint: str) -> None:
        self.private_replicas = private_replicas
        self.cloud_endpoint = cloud_endpoint

    def _is_healthy(self, r: ReplicaTelemetry, now: float) -> bool:
        return now >= r.circuit_open_until and r.kv_cache_usage < 0.85 and r.waiting_queue < 10

    def route(
        self,
        *,
        session_id: str,
        data_tier: Literal["public", "internal_redacted", "confidential"],
        is_first_turn: bool,
    ) -> dict[str, str]:
        now = time.monotonic()
        n = len(self.private_replicas)
        preferred = self.private_replicas[hash(session_id) % n]

        if self._is_healthy(preferred, now):
            return {"target": preferred.url, "reason": "prefix_affinity_private"}

        healthy_siblings = [r for r in self.private_replicas if self._is_healthy(r, now)]
        if healthy_siblings:
            best = min(healthy_siblings, key=lambda r: (r.waiting_queue, r.kv_cache_usage))
            return {"target": best.url, "reason": "least_loaded_private_sibling"}

        # Fleet saturated or circuit-open: enforce privacy boundary strictly!
        if data_tier == "confidential":
            return {"target": "local://fallback-8b-queue", "reason": "confidential_no_cloud_spillover"}

        return {
            "target": self.cloud_endpoint,
            "reason": "cloud_burst_spillover_first_turn" if is_first_turn else "cloud_failover",
        }


if __name__ == "__main__":
    replicas = [
        ReplicaTelemetry("http://vllm-0:8000/v1", kv_cache_usage=0.92, waiting_queue=14),
        ReplicaTelemetry("http://vllm-1:8000/v1", kv_cache_usage=0.89, waiting_queue=11),
    ]
    router = HybridAgentRouter(replicas, cloud_endpoint="https://api.example-cloud.com/v1")
    print("Redacted new session spillover:", router.route(session_id="s-101", data_tier="internal_redacted", is_first_turn=True))
    print("Confidential fail-closed:", router.route(session_id="s-202", data_tier="confidential", is_first_turn=True))
```

### Realistic Prefix-Aware Goodput Load Testing (Bash & PowerShell)

```bash
# macOS / Linux (Bash - benchmark realistic shared-prefix multi-turn agent traffic with vLLM)
vllm bench serve \
  --backend vllm \
  --model Qwen/Qwen2.5-32B-Instruct-AWQ \
  --base-url http://127.0.0.1:8000 \
  --dataset-name prefix_repetition \
  --prefix-len 4000 \
  --input-len 500 \
  --output-len 250 \
  --request-rate 8.0 \
  --num-prompts 400
```

```powershell
# Windows (PowerShell - run the hybrid capacity and failover router locally)
python .\hybrid_capacity_and_router.py
```

## Five-Point Production Readiness & Game-Day Checklist

| Verification Item | Test Method | Pass Criteria |
| --- | --- | --- |
| **1. Realistic prefix Goodput sweep** | Step `request-rate` using anonymized multi-turn logs or `prefix_repetition` | Exact single-replica QPS ceiling documented under P95 TTFT < 800 ms and P95 TPOT < 35 ms |
| **2. 3x burst spillover drill** | Jump load from 10 to 30 QPS for 5 minutes | Zero OOMs on private pods; non-confidential excess spills cleanly to cloud within 2 s (<0.1% errors) |
| **3. Confidential zero-egress drill** | Inject full private outage and send `data_tier=confidential` probes | Packet capture & audit logs prove **zero confidential bytes leave VPC** |
| **4. Disconnect cancellation cleanup** | Drop 20% of client TCP connections after 10 output tokens | Serving engine aborts generation and reclaims KV blocks immediately |
| **5. Graceful rolling drain** | Rolling-restart a vLLM pod (cold start + CUDA graph capture takes 2–4 min!) | Proper `readinessProbe`, `terminationGracePeriodSeconds >= 120`, and zero 502s during deploy |

## Self-Check Exercises

### Question 1
When private GPUs approach saturation, why should the router spill **newly starting first-turn sessions (`is_first_turn=True`)** to cloud first while keeping active turn-5 sessions pinned to private GPUs?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Preserve warm KV-cache investments**: Active turn-5 sessions already hold 15,000+ tokens of hot prefix KV in private HBM, finishing cheaply with minimal prefill—whereas moving them to cloud triggers a full cold prefill charge and multi-second latency hit.
2. **Avoid mid-conversation model drift**: Swapping models midway through a multi-turn tool loop risks subtle formatting or behavioral shifts; routing brand-new sessions cleanly from turn 1 keeps trajectories consistent.

</details>

### Question 2
A hospital operates a 4×H100 private cluster with cloud spillover serving (A) public medical-literature Q&A and (B) inpatient clinical record summarization with real patient identifiers. When datacenter cooling fails and all private GPUs go offline, how must the router handle App A vs. App B?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **App A (`public`)**: Fail over automatically to pre-approved cloud APIs to maintain uninterrupted availability.
- **App B (`confidential`)**: **Fail closed strictly**—never route PHI/patient records to an unapproved public cloud endpoint. Route to a compliant local disaster-recovery small model if available, or return a clear degraded-mode notice directing clinicians to manual workflows while paging on-call.

</details>

### Question 3
Why does reactive Kubernetes HPA scaling on GPU inference pods frequently lag 3–6 minutes behind traffic spikes, and how does a hybrid architecture close that gap?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Cold-start physics**: Provisioning a GPU node (1–3 min), pulling large container images, loading 32–64 GB of weights, and compiling/capturing CUDA graphs routinely takes **3–6 minutes**—orders of magnitude slower than stateless web pods.

**Hybrid solution**: Let serverless cloud spillover absorb sudden second-scale bursts instantly while pre-staged local NVMe weight caches plus scheduled pre-warming handle predictable workday peaks—shifting traffic smoothly back to private pods once readiness probes turn green.

</details>

## References

- [vLLM Documentation: Benchmarking & Production Metrics](https://docs.vllm.ai/en/latest/benchmarking/index.html) — Official `vllm bench serve` and Prometheus metrics reference.
- [SGLang Router Documentation](https://docs.sglang.ai/router/router.html) — Open-source cache-aware load balancer with overload spillover.
- [NVIDIA GenAI-Perf Documentation](https://docs.nvidia.com/deeplearning/triton-inference-server/user-guide/docs/client/src/c%2B%2B/perf_analyzer/genai-perf/README.html) — Standard benchmarking suite for TTFT, ITL, and SLA-bounded Goodput.
- Related courses: [[llmops/00-index|LLMOps, Release Governance, and FinOps]], [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]], [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance]].
