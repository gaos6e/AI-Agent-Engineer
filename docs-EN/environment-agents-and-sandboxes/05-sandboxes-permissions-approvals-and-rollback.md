---
title: "Sandboxes, Permissions, Approvals, and Rollback (2026 Architectures)"
aliases:
  - Environment Agent Security Controls
  - 2026 Agent Sandboxing Architectures
tags:
  - environment-agent
  - sandbox
  - firecracker
  - gvisor
  - human-in-the-loop
difficulty: advanced
estimated_minutes: 60
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 环境型Agent与沙箱/05-沙箱权限审批与回滚.md
translation_source_hash: 8c0dfc916243e8e0b92ce91f70dece02d356624d24a0547246fcba3fcf1201e5
translation_route: zh-CN/环境型Agent与沙箱/05-沙箱权限审批与回滚
translation_default_route: zh-CN/环境型Agent与沙箱/05-沙箱权限审批与回滚
---

# Sandboxes, Permissions, Approvals, and Rollback (2026 Architectures)

> [!abstract] Core Mental Model
> - **Hard sandboxing is the physical floor for running model-generated code**: never treat plain Docker (`runc`) containers as a multi-tenant security boundary; 2026 production agents default to **Firecracker MicroVMs**, **gVisor (`runsc`)**, managed cloud sandboxes (**E2B / Modal / Daytona**), or capability-isolated **WebAssembly / WASI** for pure compute.
> - **Default-deny egress and zero-secret sandboxes decide whether data leaks**: locking down filesystems means nothing if an injected command can hit the open internet or cloud metadata (`169.254.169.254`); enforce **default-deny egress plus host-side L7 proxy credential injection** so raw secrets never enter the sandbox.
> - **Isolation is not business authorization, and snapshots cannot undo external writes**: keep identity, delegation, sandboxing, and out-of-model signed approvals strictly separate—and protect irreversible external mutations with pre-execution approvals, idempotency keys, and compensating transactions.

## Problem and Intuition: Why "We Use Docker + System Prompt Warnings" Fails Immediately

A team ships a general-purpose data-and-coding agent inside standard Docker containers and assumes they are safe. During the very first security audit, three critical findings drop:

1. **Shared host kernel escape surface**: plain Docker (`runc`) relies on Linux namespaces and cgroups while exposing 300+ shared host kernel syscalls directly to untrusted model-generated code; a single kernel bug or sloppy mount hands over the entire multi-tenant host.
2. **Open egress and cloud IMDS theft**: an indirect prompt injection tricks the agent into running `curl http://169.254.169.254/latest/meta-data/iam/security-credentials/`, harvesting host cloud IAM credentials and posting them to an external server.
3. **Live API keys stuffed into sandbox `ENV`**: to let the agent talk to Stripe and GitHub, engineers injected real tokens into container environment variables—one line of `print(os.environ)` dumped every credential straight into stdout, model context, and telemetry logs.

## Architecture 1: Five 2026 Production Sandboxing Architectures Compared

Choosing the right runtime balances **isolation boundary, cold-start latency, Linux compatibility, and operational complexity**:

| Sandbox Architecture | Core Isolation Mechanism | Typical Cold Start | Isolation Strength | Ecosystem Compatibility | 2026 Production Sweet Spot |
| --- | --- | --- | --- | --- | --- |
| **Plain Docker (`runc`)** | Linux namespaces + cgroups + seccomp/AppArmor (**shared host kernel**) | ~100–300 ms | Low–Medium (unsafe for untrusted multi-tenant code) | Very high (any Linux image) | Single-tenant trusted CI or local dev helper only; **avoid bare `runc` for untrusted multi-tenant agents** |
| **gVisor (`runsc`)** | User-space kernel (Go Sentry intercepts almost all syscalls, slashing host kernel exposure) | ~150–400 ms | High (strong syscall boundary without nested KVM) | High (most OCI images; niche kernel/eBPF features limited) | High-density multi-tenant Kubernetes agent pods on standard virtual cloud nodes without bare-metal KVM |
| **Firecracker MicroVMs** | KVM hardware virtualization + minimal Rust VMM + dedicated guest Linux kernel (tiny virtio surface) | **~125 ms** cold boot; memory snapshot restore **< 20 ms** | **Very High (hardware boundary)** | Very high (full Linux, compilers, browsers, desktops) | Gold standard for production coding agents, desktop Computer Use, and untrusted multi-tenant execution |
| **Managed Cloud Sandboxes (E2B / Modal / Daytona)** | Managed Firecracker/gVisor pools + pre-warmed memory snapshots + file/process APIs | **~50–300 ms** (warm pool / snapshot) | High–Very High (depends on underlying runtime) | Very high (ready-made Python/Node/Browser/Desktop templates) | Teams shipping elastic, per-second billed sandboxes fast without operating bare-metal KVM fleets |
| **WebAssembly / WASI** | Memory-safe bytecode sandbox + explicit capability grants (zero FS/network/clock by default) | **< 1–5 ms** (sub-millisecond) | Very High (capability-based, tiny footprint) | Narrow (pure compute, data transforms, Wasm-compiled JS/Python/Rust; no full Linux toolchain) | High-concurrency deterministic compute, edge plugins, and ultra-short-lived transforms |

> [!tip] Quick Architecture Rule of Thumb
> - **Pure deterministic compute / transforms**: pick **WASM / WASI** (sub-millisecond, minimal RAM).
> - **Multi-tenant agent pods on standard cloud K8s without bare-metal KVM**: pick **gVisor (`runsc`)**.
> - **Maximum hardware isolation, full Linux/browser/desktop stacks, and sub-second snapshot branching**: build on **Firecracker MicroVMs**, or adopt **E2B / Modal / Daytona** to offload fleet operations.

## Architecture 2: Defense-in-Depth Sandbox, Zero-Secret Egress Proxy, and Out-of-Model Approvals

Regardless of whether you run Firecracker or gVisor underneath, a production sandbox pairs three non-negotiable mechanisms: **default-deny egress proxying**, **fast snapshot/restore**, and an **out-of-model signed approval control plane**:

```mermaid
flowchart TB
    MODEL["Untrusted Proposer (LLM + External Web / Ticket Observations)"] --> CTRL["Out-of-Model Control Plane (Policy Engine + HMAC/KMS Approval Store)"]
    CTRL -- "1. Schema / Scope / Signed Approval Passed" --> SBX

    subgraph ISOLATION["Hardware or User-Space Hard Sandbox (Firecracker MicroVM / gVisor / E2B)"]
        SBX["Restricted Executor (Zero Long-Lived Secrets / Read-Only Base + CoW Overlay)"]
        SNAP["Sub-Second Memory & CoW Disk Snapshots (Fast Rollback & Parallel Trial Forking)"]
        SBX <--> SNAP
    end

    SBX -->|"All outbound traffic routed via controlled egress (Default-Deny Direct Internet)"| PROXY["Host-Side L7 Egress Proxy"]
    PROXY -->|"Block 169.254.169.254 / RFC1918 / Non-Allowlisted Domains & Raw DNS Tunneling"| DENY["Drop & Security Alert"]
    PROXY -->|"Allowlisted Host/Path + Inject Short-Lived Downstream Token at Proxy"| API["Approved External API (e.g., GitHub / Private PyPI)"]
```

### 1. Network Egress Filtering and "Zero-Secret Sandboxes"

- **Default-deny direct internet and raw DNS**: block arbitrary outbound IPs and direct UDP/TCP port 53 traffic so compromised code cannot tunnel secrets out via DNS subdomains (`secret123.attacker.com`).
- **Hard-block private networks and cloud IMDS**: drop `169.254.169.254` (cloud metadata), `127.0.0.0/8`, RFC 1918 ranges (`10/8`, `172.16/12`, `192.168/16`), and IPv6 link-local addresses at the host firewall and after DNS resolution.
- **Host-side credential injection at the egress proxy**: place only a harmless dummy placeholder inside the sandbox (`GITHUB_TOKEN=proxy-placeholder`). When sandbox code sends an HTTPS request to allowlisted `api.github.com` through the host L7 proxy, the proxy verifies host, path, HTTP verb, and active task scope—and **swaps in the real short-lived token only on the outbound hop**. Even full root compromise inside the sandbox yields zero live secrets.

### 2. Snapshot / Restore vs. Irreversible External Side Effects

- **Local filesystems & processes**: CoW overlays (OverlayFS/ZFS) and **Firecracker VM memory snapshots** restore broken test environments in milliseconds—and let coding agents fork one warm environment into 8 parallel search branches cheaply.
- **External irreversible mutations**: snapshots **cannot unsend an email, reverse a Stripe charge, or pull back leaked data**. Tier controls strictly by side-effect risk:

| Risk Tier | Examples | Default Controls | Rollback / Recovery |
| --- | --- | --- | --- |
| **Read-Only / Low Sensitivity** | Read allowlisted docs, run offline unit tests | Scope allowlist + resource/rate limits + redacted logs | None needed |
| **Reversible Local Write** | Edit source code inside sandbox worktree | CoW / VM snapshot + expected hash + path allowlist | Restore snapshot or reverse patch |
| **Compensatable External Write** | Create draft ticket, reserve cancelable booking | Scoped identity + preview + idempotency key + approval | Execute rehearsed compensating/cancel API |
| **Irreversible / High Impact** | Payments, deletes, public sends, IAM changes | **Deny by default**; strong identity + short-lived signed approval + dual-control/human execution | True rollback impossible; compensation & incident response |

### 3. Four Independent Identity Proofs and Out-of-Model Signed Approvals

Never accept "the model says the user agreed" or blanket "allow everything" flags. In Lesson 07's `environment_runtime.py`, approvals enter through an out-of-model `register_approval` seam verified by a separate trust root signing 13 explicit fields:

- `task_id`, `run_id`, `policy_version`, `action_id`, `idempotency_key`, `intent_digest`;
- `environment_version`, `environment_instance_id`, `state_fingerprint`, `environment_generation`;
- **Dual expiry**: **`expires_at_proposal`** (proposal-count ceiling) plus **`expires_at_unix_ms`** (trusted wall-clock deadline—preventing paused agents from holding approvals forever);
- One-time anti-replay **`nonce`** (consumed atomically at the authorization gate and persisted inside authenticated checkpoints).

Upon recovery, if a pending write's approval has expired by wall clock, the runtime does not falsely reject the checkpoint as corrupted—it **preserves the authenticated historical evidence while keeping execution frozen** until the control plane issues a fresh exact approval bound to the current environment (`refresh_pending_approval`).

> [!warning] Teaching HMAC vs. Production KMS/HSM
> Symmetric HMAC in our offline lab cleanly models the trust boundary ("the model process cannot forge signatures"). Production approval services should use **asymmetric KMS/HSM signing**, key rotation, revocation lists, and immutable audit trails.

## Concrete Code: Declarative Sandbox Spec and Zero-Secret Egress Proxy Policy

Here is a clean Python 3.12+ sandbox specification paired with a host-side L7 egress evaluator blocking IMDS/private IPs and mapping approved endpoints to host-vault secret references:

```python
from dataclasses import dataclass
from ipaddress import ip_address
from urllib.parse import urlparse
from typing import Literal

SandboxBackend = Literal["firecracker", "gvisor", "e2b", "wasm"]

@dataclass(frozen=True)
class ProxyCredentialRule:
    allowed_host: str
    allowed_path_prefixes: tuple[str, ...]
    allowed_methods: frozenset[str]
    secret_ref: str  # Host Vault/KMS handle only—never injected into sandbox env

@dataclass(frozen=True)
class SandboxSpec:
    backend: SandboxBackend
    vcpu_limit: float = 2.0
    memory_mib: int = 2048
    disk_mib: int = 4096
    wall_timeout_sec: int = 120
    default_deny_egress: bool = True
    egress_rules: tuple[ProxyCredentialRule, ...] = ()

def evaluate_egress_request(
    *,
    method: str,
    url: str,
    resolved_ip: str,
    spec: SandboxSpec,
) -> ProxyCredentialRule | None:
    """Host L7 egress gate: block private/IMDS IPs, allowlist hosts/paths, return secret handle."""
    ip_obj = ip_address(resolved_ip)
    if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_reserved:
        # Hard-block 169.254.169.254 (cloud IMDS), 127.0.0.1, and all RFC1918 ranges
        raise PermissionError(f"Blocked egress to non-public IP {resolved_ip} for {url!r}")

    parsed = urlparse(url)
    if parsed.scheme != "https":
        raise PermissionError(f"Only HTTPS egress is permitted; got scheme {parsed.scheme!r}")

    host = (parsed.hostname or "").lower()
    for rule in spec.egress_rules:
        if host == rule.allowed_host.lower() and method.upper() in rule.allowed_methods:
            if any(parsed.path.startswith(prefix) for prefix in rule.allowed_path_prefixes):
                return rule

    if spec.default_deny_egress:
        raise PermissionError(f"Default-deny egress blocked {method.upper()} {host}{parsed.path}")
    return None
```

## Engineering Tradeoffs and Common Pitfalls

| Pitfall | Real Incident Outcome | Sound Architecture |
| --- | --- | --- |
| Running multi-tenant coding agents in bare shared-kernel Docker | Kernel escape or misconfigured mount exposes all tenants on the host | Upgrade to Firecracker MicroVMs, gVisor, or managed isolation platforms |
| Read-only filesystem without egress filtering | Injected code reads in-memory input data and `POST`s it externally | Pair filesystem limits with **Default-Deny Egress** and DNS controls |
| Auto-renewing expired approvals after a pause | Stale approval commits against changed prices, targets, or revoked access | Freeze expired pending actions; require a fresh exact approval bound to latest `state_fingerprint` |
| Skipping authorization on idempotent replay | Attacker replays a cached idempotency key to bypass newly revoked policy | Require approval-gated actions to pass fresh authorization gates and verify authoritative adapter receipts |

## Self-Check

1. Comparing plain Docker (`runc`), gVisor (`runsc`), and Firecracker MicroVMs, why have 2026 multi-tenant agent platforms moved away from bare Docker—and when would you choose gVisor over Firecracker?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Why move off bare Docker**: `runc` containers share the host Linux kernel and hundreds of syscalls, giving untrusted model-generated code a broad escape surface against sibling tenants. Firecracker boots an isolated guest Linux kernel over KVM hardware virtualization in ~125 ms with a minimal virtio footprint.
2. **When gVisor wins**: on **standard virtualized cloud Kubernetes nodes that do not expose nested KVM** (where deploying bare-metal nodes for Firecracker is operationally prohibitive), gVisor intercepts almost all syscalls in user space via its Go Sentry, delivering strong multi-tenant isolation with standard OCI pod density.

</details>

2. How does host-side **proxy credential injection** maintain a "zero-secret sandbox" even if untrusted code achieves root inside the sandbox?

<details>
<summary>Show Reference Answer & Explanation</summary>

Real tokens never live in sandbox environment variables or files—only inert placeholders do. All outbound HTTPS calls route through a host-side L7 proxy that validates destination host, resolved public IP (blocking private ranges and `169.254.169.254`), HTTP method, and path prefix before substituting the live short-lived credential on the external hop. Dumping `env` or scanning full sandbox RAM yields zero usable secrets.

</details>

3. When an approval already sets `expires_at_proposal` (bounding proposal steps), why must the runtime also enforce `expires_at_unix_ms` (trusted wall-clock expiry)?

<details>
<summary>Show Reference Answer & Explanation</summary>

If an agent pauses for three days due to a crash, queue backlog, or offline worker, its proposal counter never increments—leaving a proposal-only expiry valid days later after account balances, permissions, or business state have shifted drastically. Wall-clock expiry guarantees approvals freeze strictly once their real-time window closes.

</details>

4. Why can Firecracker memory snapshots effortlessly roll back local code edits or desktop state, yet **fail completely** to roll back an external Stripe refund API call?

<details>
<summary>Show Reference Answer & Explanation</summary>

VM memory and CoW disk snapshots rewind only state **inside** the sandbox. Once an outbound request commits inside an external third-party database (payments, emails, cloud resources), rewinding the VM does not undo external reality—worse, it can erase the agent's local record of the call and cause a double-charge! External writes require pre-execution approvals, idempotency keys, receipt reconciliation, and compensating transactions.

</details>

## Next Step

Continue to [[environment-agents-and-sandboxes/06-long-running-task-checkpoints-and-idempotent-recovery|Long-Running Task Checkpoints and Idempotent Recovery]] to master crash windows, anti-rollback high-water marks, concurrent lease fencing, and `needs_review` conflict resolution.

## Verified References

All sources below are primary architecture docs or security standards verified on `2026-12-04`.

- [Firecracker MicroVM Official Documentation](https://firecracker-microvm.github.io/)
- [gVisor Security Architecture Guide](https://gvisor.dev/docs/architecture_guide/security/)
- [WASI (WebAssembly System Interface) Overview](https://wasi.dev/)
- [[ai-safety/00-index|Agent Security and Defense in Depth]] and [[agent-core/06-human-in-the-loop-and-control|Agent Core: Human-in-the-Loop and Control]]
- [OWASP AI Agent Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html)
- [OWASP MCP Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html)
