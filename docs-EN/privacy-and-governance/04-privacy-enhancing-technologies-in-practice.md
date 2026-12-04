---
title: "Engineering Positioning of Privacy-Enhancing Technologies (PETs): Differential Privacy, Confidential Computing (TEE), and Federated/Local-First Tradeoffs"
tags:
  - AI-Agent-Engineer
  - privacy-engineering
  - differential-privacy
  - confidential-computing
  - federated-learning
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 隐私工程与AI治理/04-隐私增强技术工程定位.md
translation_source_hash: afd70c035f230d919381678ce28b5cf821e78760751dfc837a4b49e4cde76bec
translation_route: zh-CN/隐私工程与AI治理/04-隐私增强技术工程定位
translation_default_route: zh-CN/隐私工程与AI治理/04-隐私增强技术工程定位
---

# Engineering Positioning of Privacy-Enhancing Technologies (PETs): Differential Privacy, Confidential Computing (TEE), and Federated/Local-First Tradeoffs

> [!abstract] Core Mental Model
> - **No single PET protects every boundary—always separate Input Privacy (during compute) from Output Privacy (after release)**: Confidential Computing (TEEs), MPC, FHE, and Federated Secure Aggregation hide inputs *while computing*, yet cannot stop an overly revealing *final output* from leaking secrets; Differential Privacy (DP) bounds what *published results* reveal about any individual, yet does not stop an untrusted server from viewing raw inputs beforehand.
> - **Minimize first, add cryptography second**: dropping an unnecessary column costs nothing and yields 100% protection—wrapping bloated, redundant payloads in exotic cryptography is classic over-engineering.
> - **Differential Privacy lives or dies by its privacy unit (adjacency) and hard budget ledger**: quoting "$\varepsilon = 1.0$" means nothing without declaring event-level vs. person-level adjacency, enforcing per-person contribution bounds, and capping cumulative spend via exact `Decimal` ledgers.
> - **The highest-leverage PET stack for 2026 AI agents is Local-First on-device SLMs paired with GPU Confidential Computing (TEE)**: keep sensitive preprocessing and PII redaction on device, and verify hardware Remote Attestation before escalating scrubbed queries to cloud enclaves.

## 1. Problem and Intuition: Why "We Used Federated Learning + TEEs" Still Failed Privacy Review

Two banks and a cloud host designed a cross-institution fraud analytics agent boasting *"Federated Learning (raw data stays local) plus Cloud TEEs for aggregation."* The privacy reviewer halted launch immediately for two reasons:

1. **Federated Learning ≠ Output Privacy**: Unprotected gradient updates can leak sensitive training text via gradient-inversion attacks—and even with Secure Aggregation, publishing an unnoised regional count like `"District 4 VIP fraud incidents in Nov 2026 = 1"` immediately identifies the individual!
2. **TEEs never protect plaintext you choose to publish—or unverified nodes**: Confidential hardware blocks cloud host admins from reading RAM, yet it cannot prevent buggy app code from exposing detailed records, and skipping **Remote Attestation** means clients have zero proof they are even talking to a real non-debug enclave.

Choosing the right PET starts with mapping **exactly which adversary each technique defeats and which blind spots it leaves open**.

## 2. Architecture and Mechanism: Orthogonal PET Map and Architecture Decision Tree

```mermaid
flowchart TB
    Start["AI Workflow Requiring Privacy Protection"] --> Min["Step 0 (Mandatory): Data Minimization / Drop Unused Columns / ACLs / Short TTLs"]
    Min --> Q1{"Where Is the Core Privacy Threat?"}

    Q1 -->|"Threat A: Untrusted Compute Host (Hide Inputs During Inference/Agg)"| InputPET["Input-Computation Privacy"]
    Q1 -->|"Threat B: Published Stats or Shared Model Weights Infer Individuals"| OutputPET["Output-Release Privacy"]
    Q1 -->|"Both Threats A + B (Cross-Org Stats or Federated Fine-Tuning)"| Combo["Layered Stack: MPC / TEE / SecAgg + Differentially Private Output Release"]

    InputPET --> LocalFirst["Local-First / On-Device SLMs (Zero Egress; Bounded Device Compute)"]
    InputPET --> TEE["CPU/GPU Confidential Computing TEE (Memory Encryption + Remote Attestation; ~5%-15% Overhead)"]
    InputPET --> MPC["MPC / FHE (No Hardware Root of Trust; Heavy Compute/Network Overhead)"]

    OutputPET --> DP["Differential Privacy (Explicit Adjacency + Contribution Bounds + Hard Budget Ledger + Min Group Size)"]
```

### 1. Engineering Reality of Differential Privacy (DP)

An algorithm $\mathcal{M}$ satisfies $(\varepsilon, \delta)$-differential privacy if, for any two datasets $D$ and $D'$ differing by **one privacy unit** and any output set $S$:

$$
\Pr[\mathcal{M}(D) \in S] \le e^{\varepsilon} \cdot \Pr[\mathcal{M}(D') \in S] + \delta
$$

Before trusting any DP claim (see [NIST SP 800-226](https://csrc.nist.gov/pubs/sp/800/226/final) and Lesson 07's [[privacy-and-governance/examples/privacy_review/privacy_review.py|privacy_review.py]]), verify four operational questions:
1. **What is the adjacency unit?** Event-level (one row) or person-level across a reporting window? If one heavy user logs 500 events per month, event-level DP dilutes person-level protection 500x.
2. **Are contribution bounds enforced in code?** Clamp each person's maximum contribution to a fixed bound $C$ prior to aggregation so outliers cannot violate sensitivity assumptions.
3. **Is there a hard budget ledger?** Track cumulative $(\varepsilon, \delta)$ using exact decimal arithmetic (or audited tight accountants like OpenDP / Google `dp-accounting`) and fail closed once exhausted—never roll raw floating-point Laplace noise by hand.
4. **Right fit**: DP excels at **aggregate analytics, public dashboards, and population-scale fine-tuning (DP-SGD)**—not verbatim single-user personal assistant replies.

### 2. Confidential Computing (TEEs) in 2026

Modern CPU/GPU enclaves (Intel TDX, AMD SEV-SNP, NVIDIA H100/B200 Confidential Computing—similar to Apple Private Cloud Compute) encrypt RAM and GPU VRAM transparently with ~5%–15% throughput overhead.
- **Non-negotiable control — Remote Attestation**: Before transmitting any sensitive payload, the client or gateway must verify the hardware-signed **Attestation Quote**: valid manufacturer cert chain, fresh challenge `nonce` (anti-replay), exact `image_measurement_sha384` matching an audited zero-logging container image, and **`debug_mode_enabled == False`**.
- **Blind spots**: TEEs do not stop prompt injection, do not stop your own code from writing to external log buckets, and trust the silicon vendor's hardware root of trust.

### 3. Local-First Hybrid & Federated Learning Tradeoffs

- **Local-First Hybrid**: Run quantized 1B–8B models on-device for VAD, local search, and PII redaction (zero egress), escalating only scrubbed complex queries to cloud TEE/ZDR endpoints.
- **Federated Learning (FL)**: Keeping raw rows local does *not* guarantee privacy alone—production deployments require **Secure Aggregation** + **Differential Privacy** + **malicious client update validation**.

## 3. Concrete Code and Engineering Practice: Exact `Decimal` DP Ledger & TEE Attestation Gate

### Before: Sloppy Float Budgets & Blind Trust in "Confidential" URLs

```python
# Anti-pattern: binary float drift, no cap, no delta, no contribution check
eps_used = 0.0
def naive_dp_publish(eps: float) -> None:
    global eps_used
    eps_used += eps  # silently overspends privacy budget forever!
```

### After: Strict `Decimal` DP Budget Ledger + TEE Remote Attestation Verifier (Python 3.12+)

```python
from __future__ import annotations

import json
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal


class PrivacyBudgetExhaustedError(RuntimeError):
    """Fail closed whenever DP budget exhausts or an unapproved mechanism tries to publish."""


class AttestationVerificationError(PermissionError):
    """Refuse sending sensitive inference payloads to any unverified or debug-mode TEE."""


@dataclass(frozen=True)
class DPMechanismRelease:
    release_id: str
    epsilon: Decimal
    delta: Decimal
    approved: bool
    contribution_bound_enforced: bool


class DPBudgetLedger:
    """
    Illustrative basic-composition DP ledger using exact Decimal math.
    For production tight accounting, use audited libraries (OpenDP / dp-accounting).
    """

    def __init__(self, epsilon_limit: str, delta_limit: str, privacy_unit: str) -> None:
        self.epsilon_limit = Decimal(epsilon_limit)
        self.delta_limit = Decimal(delta_limit)
        self.privacy_unit = privacy_unit
        self.epsilon_used = Decimal("0")
        self.delta_used = Decimal("0")
        self.ledger: list[DPMechanismRelease] = []

    def authorize_release(self, release: DPMechanismRelease) -> dict[str, str]:
        if not release.approved:
            raise PrivacyBudgetExhaustedError(f"Mechanism {release.release_id} is not approved")
        if not release.contribution_bound_enforced:
            raise PrivacyBudgetExhaustedError(
                f"Mechanism {release.release_id} lacks per-unit contribution bound enforcement"
            )
        if release.epsilon < 0 or release.delta < 0 or release.delta >= Decimal("1"):
            raise ValueError("Invalid epsilon/delta bounds")

        next_eps = self.epsilon_used + release.epsilon
        next_delta = self.delta_used + release.delta
        if next_eps > self.epsilon_limit or next_delta > self.delta_limit:
            raise PrivacyBudgetExhaustedError(
                f"Budget exceeded for {release.release_id}: "
                f"next_eps={next_eps}>{self.epsilon_limit} or next_delta={next_delta}>{self.delta_limit}"
            )

        self.epsilon_used = next_eps
        self.delta_used = next_delta
        self.ledger.append(release)
        return {
            "release_id": release.release_id,
            "privacy_unit": self.privacy_unit,
            "epsilon_used": str(self.epsilon_used),
            "epsilon_remaining": str(self.epsilon_limit - self.epsilon_used),
            "delta_used": str(self.delta_used),
        }


@dataclass(frozen=True)
class TEEAttestationQuote:
    hardware_platform: Literal["intel_tdx", "amd_sev_snp", "nvidia_cc_h100"]
    signature_chain_valid: bool
    debug_mode_enabled: bool
    image_measurement_sha384: str
    nonce: str


def verify_tee_attestation(
    quote: TEEAttestationQuote,
    *,
    expected_nonce: str,
    approved_measurements: set[str],
) -> dict[str, object]:
    """Verify mandatory hardware TEE attestation invariants before sending sensitive payloads."""
    if not quote.signature_chain_valid:
        raise AttestationVerificationError("Hardware manufacturer signature chain verification failed")
    if quote.debug_mode_enabled:
        raise AttestationVerificationError("Refusing to trust TEE enclave with debug_mode enabled")
    if quote.nonce != expected_nonce:
        raise AttestationVerificationError("Attestation nonce mismatch (possible replay attack)")
    if quote.image_measurement_sha384 not in approved_measurements:
        raise AttestationVerificationError(
            f"Unrecognized enclave measurement hash: {quote.image_measurement_sha384}"
        )
    return {
        "verified": True,
        "platform": quote.hardware_platform,
        "measurement": quote.image_measurement_sha384,
    }


if __name__ == "__main__":
    ledger = DPBudgetLedger("1.0", "0.000001", privacy_unit="person_per_month")
    print("Release 1:", ledger.authorize_release(DPMechanismRelease("monthly-usage", Decimal("0.4"), Decimal("0.0000002"), True, True)))
    print("Release 2:", ledger.authorize_release(DPMechanismRelease("quarterly-rollup", Decimal("0.4"), Decimal("0.0000002"), True, True)))
    try:
        ledger.authorize_release(DPMechanismRelease("extra-slice-query", Decimal("0.3"), Decimal("0.0000001"), True, True))
    except PrivacyBudgetExhaustedError as exc:
        print("Blocked DP overspend:", exc)

    approved_hashes = {"sha384:9a8b7c6d-audited-zero-log-vllm-2026.12"}
    good_quote = TEEAttestationQuote(
        hardware_platform="nvidia_cc_h100",
        signature_chain_valid=True,
        debug_mode_enabled=False,
        image_measurement_sha384="sha384:9a8b7c6d-audited-zero-log-vllm-2026.12",
        nonce="challenge-8842",
    )
    print("TEE attestation OK:", json.dumps(verify_tee_attestation(good_quote, expected_nonce="challenge-8842", approved_measurements=approved_hashes)))

    bad_debug_quote = TEEAttestationQuote(
        hardware_platform="nvidia_cc_h100",
        signature_chain_valid=True,
        debug_mode_enabled=True,
        image_measurement_sha384="sha384:9a8b7c6d-audited-zero-log-vllm-2026.12",
        nonce="challenge-8842",
    )
    try:
        verify_tee_attestation(bad_debug_quote, expected_nonce="challenge-8842", approved_measurements=approved_hashes)
    except AttestationVerificationError as exc:
        print("Blocked insecure TEE node:", exc)
```

Save as `pets_guardrails_demo.py` and run locally:

```bash
# macOS / Linux (Bash)
python3 pets_guardrails_demo.py
```

```powershell
# Windows (PowerShell)
python .\pets_guardrails_demo.py
```

## 4. Engineering Tradeoffs and Common Pitfalls

| PET Family | What It Protects | What It Does **NOT** Protect | Overhead | 2026 Agent Production Maturity |
| --- | --- | --- | --- | --- |
| **Minimization + Local Redaction** | Shrinks exposure and retention surface at the root | Does not quantify inference from released statistics | Very low (<30ms) | **Mandatory foundation (100% mature)** |
| **Local-First On-Device SLMs** | Keeps raw data physically on user hardware | Constrained by device RAM/battery for complex reasoning | Low latency (no RTT) | **Highly mature (hybrid front-end)** |
| **Confidential Computing (TEE)** | Protects in-use memory from cloud host admins | Does not stop revealing outputs, app bugs, or silicon root trust | Low (~5%–15% GPU throughput) | **Mature (top choice for high-sensitivity cloud inference)** |
| **Differential Privacy (DP)** | Mathematically bounds individual inference from published stats/models | Does not hide raw inputs from a central collector; tiny $\varepsilon$ hurts small-sample utility | Very low (stats); moderate–high (DP-SGD) | **Mature (for aggregates & population training)** |
| **Federated Learning + SecAgg** | Keeps raw rows on client devices; hides per-client updates | Still vulnerable to output/model inversion without DP and client poisoning | Moderate–high (sync & bandwidth) | **Mature in niche cross-org / mobile setups** |
| **MPC / FHE** | Computes over secret shares/ciphertexts without hardware trust | Still vulnerable to revealing outputs; extreme overhead on frontier LLMs | **Very high** (orders of magnitude compute/network) | **Practical for cross-org joins/counts; impractical for live frontier LLM serving** |

### Three Marketing Traps to Call Out in Design Reviews

1. **Pitching FHE/MPC for live 70B LLM chat**: MPC shines for cross-institution scalar counts and private set intersection (as modeled in Lesson 07's `privacy_scenario_hardened.json`), not autoregressive token decoding—use Local-First + VPC / GPU TEEs for live inference.
2. **Privacy theater with $\varepsilon = 50$**: Because the probability ratio scales as $e^{\varepsilon}$, $\varepsilon = 50$ gives $e^{50} \approx 5 \times 10^{21}$—meaningless protection. Meaningful public statistical releases typically stay in low single digits ($0.1 \le \varepsilon \le 4$) with $\delta \ll 1/N$.
3. **Deploying both MPC servers under one cloud account**: MPC's non-collusion security model requires genuinely independent administrative operators; placing `mpc-node-a` and `mpc-node-b` under the same IAM root breaks the threat model completely.

## 5. Self-Check Questions

### Question 1: A company feeds exact customer salaries into an attested GPU TEE and publishes an "average income by ZIP and age band" table where one cell contains only 2 people. Does the TEE stop privacy leakage here? What control is missing?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
**No.** The TEE protects *input privacy during computation* (against the cloud host), not *output inference privacy*. In a 2-person bucket, either individual can subtract their own salary from the published sum to learn the other person's exact salary. You must layer **output-release controls**: minimum group size suppression plus audited **Differential Privacy** with enforced per-person contribution bounds and a hard budget ledger.

</details>

### Question 2: When reviewing a proposal claiming "$(\varepsilon=1.0, \delta=10^{-6})$ Differential Privacy," which three engineering specifics must you verify before approving?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
1. **Privacy unit (adjacency & time window) + contribution bounds**: Does $\varepsilon=1.0$ cover one event or one full person across the window, and is per-person contribution clipping enforced in code?
2. **Hard cumulative budget ledger**: How many releases run against this dataset, and is total composition strictly capped so repeated queries cannot drain privacy to zero?
3. **Audited implementation**: Does it use a vetted DP library/accountant (such as OpenDP) rather than hand-rolled floating-point noise prone to numerical side channels?

</details>

### Question 3: Why must a client validate `nonce`, `image_measurement_sha384`, and `debug_mode_enabled == False` inside a TEE Remote Attestation Quote before transmitting sensitive prompts?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
- **`nonce`**: proves freshness and blocks attackers from replaying a captured quote from an earlier session.
- **`image_measurement_sha384`**: cryptographically proves the enclave is running the exact audited zero-logging inference image rather than tampered code.
- **`debug_mode_enabled == False`**: debug enclaves allow host operators to inspect enclave memory, completely nullifying confidential computing guarantees.

</details>

## References

- [NIST SP 800-226: Guidelines for Evaluating Differential Privacy Guarantees (2025)](https://csrc.nist.gov/pubs/sp/800/226/final)
- [OpenDP Open-Source Differential Privacy Library](https://opendp.org/)
- [NVIDIA Confidential Computing for AI Workloads](https://www.nvidia.com/en-us/data-center/solutions/confidential-computing/)
- [Apple Private Cloud Compute Security & Attestation Architecture](https://security.apple.com/blog/private-cloud-compute/)
- [[privacy-and-governance/examples/privacy_review/privacy_review.py|Course Offline Privacy Design Reviewer (privacy_review.py)]]
