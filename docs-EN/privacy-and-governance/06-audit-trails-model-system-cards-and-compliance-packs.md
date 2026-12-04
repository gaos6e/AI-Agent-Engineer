---
title: "Audit Trails, Model & System Cards, and Compliance Evidence Packs"
tags:
  - AI-Agent-Engineer
  - ai-governance
  - audit-trail
  - system-cards
  - compliance-pack
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 隐私工程与AI治理/06-审计追踪、模型系统卡与合规证据包.md
translation_source_hash: 5133693c221bf0154b5715731e72ae37c8aff27e46727de0775ac6461853ce23
translation_route: zh-CN/隐私工程与AI治理/06-审计追踪、模型系统卡与合规证据包
translation_default_route: zh-CN/隐私工程与AI治理/06-审计追踪、模型系统卡与合规证据包
---

# Audit Trails, Model & System Cards, and Compliance Evidence Packs

> [!abstract] Core Mental Model
> - **A vendor Model Card is never enough for an AI agent—you must maintain a versioned System Card**: real-world risk comes from the composed runtime (base model + prompt + RAG corpus + tools + policy gates), so the System Card documents your full application's intended scope, prohibited uses, non-AI baseline, slice evals, and known limitations.
> - **Mutable debug logs are not an Audit Trail**: production audit logs require **tamper evidence** (WORM immutable storage + SHA-256 hash chaining), **exact version attribution** (which model/prompt/tool set ran at that timestamp), and **explicit decision provenance** (policy allow/block + human approval receipts).
> - **Solve the audit-vs-privacy tension structurally**: never write raw SSNs, medical records, or API secrets into 7-year immutable WORM buckets! Store **redacted structured decision metadata + keyed/salted commitment hashes** in the immutable audit chain while keeping any short-lived raw evidence in TTL-governed encrypted vaults.
> - **Generate Compliance Evidence Packs automatically inside CI**: when an incident or regulatory inquiry hits, export a fingerprinted, secret-scanned, self-consistent JSON + Markdown bundle in five minutes instead of archeologizing months-old Slack threads.

## 1. Problem and Intuition: Why Engineering Teams Freeze When Auditors Ask Four Simple Questions

After a disputed loan-intake rejection, compliance gives engineering 24 hours to answer:
1. **Version attribution**: At 3:00 PM last Tuesday, which exact model snapshot, prompt revision, and tool versions were running?
2. **Decision provenance**: Did a human caseworker review the recommendation, or did the agent act autonomously? What policy gate ran?
3. **Pre-release evidence**: Which eval slices and non-AI baselines backed this release, and who signed off?
4. **Tamper evidence**: How do you prove today's log export wasn't quietly edited in the database last night?

Teams relying on ad-hoc `logger.info("llm called")` and unversioned prompt tables fail all four. Solving them upfront yields three concrete artifacts: **tamper-evident audit chains**, **System Cards**, and **versioned Compliance Evidence Packs**.

## 2. Architecture and Mechanism: Hash-Chained Audit Ledger & CI Evidence Bundle

```mermaid
flowchart LR
    subgraph Runtime["1. Production Runtime Decision Plane"]
        Act["Agent Decisions / Tool Calls / Policy Blocks / Human Approvals"]
        Scrub["Privacy & Secret Hygiene Gate (Strip Raw PII & api_key/bearer/password)"]
    end

    subgraph Audit["2. Tamper-Evident Audit Trail (WORM + Hash Chain)"]
        HashChain["Append-Only SHA-256 Chain (entry_hash = H(prev_hash || canonical_event))"]
        WORM["Immutable Storage (S3 Object Lock / Isolated Audit Account)"]
    end

    subgraph Artifacts["3. CI-Generated Compliance Evidence Pack"]
        Card["System Card (Scope / Prohibited Uses / Versions / Slice Evals / Limitations)"]
        Pack["Governance Pack JSON (System Register / RACI / Risk Tier / Approval / Monitoring / Retirement)"]
        Verify["Deterministic Gate (Schema Completeness + Fingerprint Integrity + Zero Secret Markers)"]
    end

    Act --> Scrub --> HashChain --> WORM
    Card --> Verify
    Pack --> Verify
    WORM -.->|"Correlated via trace_id / version_set_hash"| Verify
    Verify --> Bundle["Archived Auditable Release Bundle"]
```

### 1. Model Cards vs. System Cards

| Dimension | Model Card (Vendor-Provided) | System Card (Application-Owned) |
| --- | --- | --- |
| **Scope** | One standalone base model snapshot | **Your complete composed Agent** (model + prompt + RAG + tools + UI + oversight gates) |
| **Core Contents** | Generic benchmarks, knowledge cutoff, base safety evaluations | Intended purpose, explicit `prohibited_uses`, affected groups, `decision_role`, domain slice evals vs. non-AI baseline, human oversight design, known limitations |
| **Update Cadence** | When the vendor ships weights | **Every material change to model, prompt, tools, data sources, or deployment scope** |

### 2. Designing Privacy-Safe, Tamper-Evident Audit Records

Record every consequential runtime event (`tool_executed`, `policy_blocked`, `human_approved`, `emergency_stop`) in an append-only ledger with:
- **Attribution**: `event_id`, `timestamp_utc`, `system_id`, `version_set_hash`, pseudonymized `actor_pseudonym`;
- **Decision evidence**: `action`, `policy_decision`, `approval_receipt_id`, and redacted structured summary;
- **PII-free commitment**: `input_commitment_sha256` (salted/keyed hash proving payload integrity without storing raw PII inside eternal WORM storage);
- **Hash chaining**: `prev_hash` + `entry_hash = SHA256(prev_hash || canonical_json)`, backed by WORM Object Lock storage and periodic external KMS signing of the chain tip.

### 3. Eight Standard Sections of a Machine-Checkable Compliance Pack

Directly aligning with Lesson 07's [[privacy-and-governance/examples/governance_pack/governance_pack.py|governance_pack.py]]:
1. `metadata` (`pack_version`, `as_of`, canonical `scenario_sha256`);
2. `system_register` & `component_register` (exact data/model/prompt/tool/vendor versions + exit plan);
3. `role_assignment` (RACI + explicit sandbox, high-risk acceptance, and emergency-stop rights);
4. `risk_tiering` & `impact_assessment` (non-AI baseline, impact paths, controls, residual risk);
5. `approval` (version-bound, fingerprint-bound, expiring, `production_approved` guard);
6. `change_triggers` & `monitoring_plan` (unique named metrics, thresholds, owners);
7. `incident_and_hazard_plan` & `retirement_plan`;
8. `source_status`, legal-review boundary `disclaimer`, and automated **zero-secret hygiene verification** (`api_key`, `access_token`, `bearer `, `password`).

## 3. Concrete Code and Engineering Practice: Hash-Chained Audit Ledger & System Card Builder

### Before: Mutable Print Logs Leaking Secrets and PII

```python
# Anti-pattern: mutable, unchained, and dumps Authorization headers + raw PII into logs
def naive_audit_log(headers: dict, payload: dict) -> None:
    print(f"AUDIT: headers={headers} payload={payload}")
```

### After: Append-Only SHA-256 Hash Chain + Secret Hygiene + System Card Builder (Python 3.12+)

```python
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

FORBIDDEN_SECRET_MARKERS = ("api_key", "access_token", "bearer ", "password", "private_key")


def canonical_json(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def assert_no_secret_markers(obj: Any) -> None:
    """Reject any audit record or compliance bundle containing accidental credential strings."""
    rendered = canonical_json(obj).lower()
    found = [m for m in FORBIDDEN_SECRET_MARKERS if m in rendered]
    if found:
        raise ValueError(f"Secret hygiene violation: forbidden markers {found} detected in audit/pack")


@dataclass
class TamperEvidentAuditLedger:
    """Append-only SHA-256 hash-chained audit ledger (pair with WORM storage & external KMS anchoring)."""

    entries: list[dict[str, Any]] = field(default_factory=list)
    _tip_hash: str = "GENESIS"

    def append(
        self,
        *,
        event_id: str,
        system_id: str,
        version_set_hash: str,
        actor_pseudonym: str,
        action: str,
        policy_decision: str,
        redacted_summary: dict[str, Any],
        input_commitment_sha256: str,
    ) -> dict[str, Any]:
        body = {
            "seq": len(self.entries) + 1,
            "event_id": event_id,
            "timestamp_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "system_id": system_id,
            "version_set_hash": version_set_hash,
            "actor_pseudonym": actor_pseudonym,
            "action": action,
            "policy_decision": policy_decision,
            "redacted_summary": redacted_summary,
            "input_commitment_sha256": input_commitment_sha256,
            "prev_hash": self._tip_hash,
        }
        assert_no_secret_markers(body)
        entry_hash = hashlib.sha256(canonical_json(body).encode("utf-8")).hexdigest()
        record = {**body, "entry_hash": entry_hash}
        self.entries.append(record)
        self._tip_hash = entry_hash
        return record

    def verify_integrity(self) -> tuple[bool, str]:
        """Recompute the entire hash chain from GENESIS to catch deletions, reorders, or edits."""
        expected_prev = "GENESIS"
        for idx, entry in enumerate(self.entries, start=1):
            if entry.get("seq") != idx:
                return False, f"Sequence gap at index {idx}"
            if entry.get("prev_hash") != expected_prev:
                return False, f"Broken hash chain at seq={idx}"
            body = {k: v for k, v in entry.items() if k != "entry_hash"}
            recomputed = hashlib.sha256(canonical_json(body).encode("utf-8")).hexdigest()
            if recomputed != entry.get("entry_hash"):
                return False, f"Tampered payload detected at seq={idx} (event_id={entry.get('event_id')})"
            expected_prev = recomputed
        return True, f"verified {len(self.entries)} immutable audit entries"


def build_system_card_bundle(
    *,
    system_id: str,
    name: str,
    purpose: str,
    prohibited_uses: list[str],
    components: dict[str, str],
    eval_summary: dict[str, Any],
    known_limitations: list[str],
    audit_tip_hash: str,
) -> dict[str, Any]:
    """Assemble a fingerprinted, secret-checked System Card summary."""
    version_set_hash = hashlib.sha256(canonical_json(components).encode("utf-8")).hexdigest()
    card = {
        "schema_version": "system-card-1.0",
        "system_id": system_id,
        "name": name,
        "purpose": purpose,
        "prohibited_uses": prohibited_uses,
        "components": components,
        "version_set_hash": version_set_hash,
        "eval_summary": eval_summary,
        "known_limitations": known_limitations,
        "linked_audit_chain_tip": audit_tip_hash,
    }
    assert_no_secret_markers(card)
    card["card_sha256"] = hashlib.sha256(canonical_json(card).encode("utf-8")).hexdigest()
    return card


if __name__ == "__main__":
    components = {"MODEL-001": "frontier-2026-11", "PROMPT-001": "intake-v3", "TOOL-001": "doc-check-1.2"}
    vhash = hashlib.sha256(canonical_json(components).encode("utf-8")).hexdigest()

    ledger = TamperEvidentAuditLedger()
    ledger.append(
        event_id="aud-001",
        system_id="GOV-SYS-01",
        version_set_hash=vhash,
        actor_pseudonym="caseworker-hmac-91a",
        action="draft_missing_items_checklist",
        policy_decision="allowed_advisory_only",
        redacted_summary={"missing_items_count": 2, "pii_redacted": True},
        input_commitment_sha256=hashlib.sha256(b"salted-doc-commitment").hexdigest(),
    )
    ledger.append(
        event_id="aud-002",
        system_id="GOV-SYS-01",
        version_set_hash=vhash,
        actor_pseudonym="caseworker-hmac-91a",
        action="auto_reject_applicant",
        policy_decision="blocked_prohibited_use",
        redacted_summary={"reason": "decision_role=advisory_draft_only"},
        input_commitment_sha256=hashlib.sha256(b"salted-action-commitment").hexdigest(),
    )

    print("Initial chain check:", ledger.verify_integrity())

    card = build_system_card_bundle(
        system_id="GOV-SYS-01",
        name="intake-checklist-assistant",
        purpose="Draft missing-document checklists for trained human caseworkers",
        prohibited_uses=["decide eligibility", "auto-reject applicants"],
        components=components,
        eval_summary={"slice_pass_min": 0.94, "non_ai_baseline_minutes": 18, "agent_assisted_minutes": 6},
        known_limitations=["Requires human review before applicant notification", "English/Chinese only"],
        audit_tip_hash=ledger.entries[-1]["entry_hash"],
    )
    print("Generated System Card SHA-256:", card["card_sha256"])

    # Simulate post-hoc tampering of entry #1 -> caught immediately at seq=1
    ledger.entries[0]["policy_decision"] = "tampered_bypass"
    print("Post-tamper check:", ledger.verify_integrity())
```

Save as `audit_chain_and_card.py` and run locally:

```bash
# macOS / Linux (Bash)
python3 audit_chain_and_card.py
```

```powershell
# Windows (PowerShell)
python .\audit_chain_and_card.py
```

Mutating a single field on entry #1 breaks verification instantaneously at `seq=1`, while the System Card binds directly to the audit chain tip and fails closed if any credential token slips in.

## 4. Engineering Tradeoffs and Common Pitfalls

| Evidence Dimension | Weak Pattern | Production-Grade Practice |
| --- | --- | --- |
| **Audit verbosity** | Either empty `"200 OK"` logs or full raw-PII prompts in eternal storage | **Split persistence**: redacted structured decisions + version hash + commitment digest in WORM; raw short-lived payloads in encrypted TTL vaults |
| **Tamper resistance** | Hash chain stored inside a mutable app DB where a DBA can recompute the whole chain | **Hash chain + WORM Object Lock + periodic external KMS signature anchoring in an isolated security account** |
| **System Card freshness** | Hand-edited Confluence page that rots two weeks post-launch | **System Card as Code**: auto-generate component versions, eval slices, and approval digests in CI |
| **Evidence sharing** | Zipping raw environment configs containing internal tokens for external auditors | Run mandatory **secret-marker hygiene scans** before archiving or sharing any compliance bundle |

### Three Common Audit Failures

1. **Mutable local hash chains**: Without WORM immutability and external tip anchoring, a compromised DBA can edit row #100 and re-hash rows #100..N seamlessly.
2. **Logging only allowed actions, never blocked actions or overrides**: Auditors want proof your guardrails *worked*—always log `policy_blocked`, `human_override`, and `emergency_stop` events with equal rigor.
3. **Confusing SHA-256 digests with cryptographic signatures**: A SHA-256 fingerprint proves content integrity against accidental drift (as noted in `governance_pack.py`), not non-repudiable identity—add KMS/HSM digital signatures and trusted timestamps for formal regulatory archives.

## 5. Self-Check Questions

### Question 1: How do you resolve the apparent clash between "7-year immutable WORM audit retention" and "GDPR Right to Erasure deletion requests"?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Design the immutable WORM ledger to be **PII-free from day one**: store only redacted structured decision facts, pseudonymized actor references, exact system version hashes, and salted/keyed commitment digests in WORM. Any short-lived raw evidence lives in a separate `subject_id`-indexed encrypted store with short TTLs (or per-subject key **crypto-shredding**) so legitimate erasure requests never collide with immutable compliance logs (while respecting statutory retention overrides confirmed by legal counsel).

</details>

### Question 2: Why is an application-level SHA-256 hash chain stored in a standard PostgreSQL table insufficient on its own for tamper-evident auditing, and what two controls complete it?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Any privileged insider or attacker with `UPDATE` access to PostgreSQL can alter a historical row and recompute `entry_hash` from that row forward so local verification still reports valid. Complete the architecture with (1) **WORM immutable storage** (e.g., S3 Object Lock Compliance Mode) with append-only IAM separation, and (2) **periodic external KMS/HSM anchoring** of the chain tip hash into an isolated security account.

</details>

### Question 3: What four application-level sections must an AI Agent's System Card add beyond a base LLM vendor's Model Card?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
1. **Composed version inventory & explicit prohibited uses** (model snapshot + prompt version + RAG scope + tool permissions);
2. **Decision role & meaningful human oversight design** (advisory vs. autonomous, review UX, and emergency stop controls);
3. **Domain slice evaluation & non-AI baseline comparison** (residual risk and affected-group slices);
4. **Lifecycle governance contract** (RACI owners, expiring approval scope, material change triggers, monitoring thresholds, and retirement plan).

</details>

## References

- Mitchell et al., [Model Cards for Model Reporting (FAccT 2019)](https://arxiv.org/abs/1810.03993)
- [OpenAI System Cards Collection](https://openai.com/system-cards/)
- [Anthropic System Cards & Safety Documentation](https://www.anthropic.com/)
- [AWS S3 Object Lock (WORM) Compliance Documentation](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html)
- [[privacy-and-governance/examples/governance_pack/governance_pack.py|Course Reference Governance Pack Implementation (governance_pack.py)]]
