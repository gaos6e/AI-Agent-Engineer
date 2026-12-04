---
title: "Capstone Project: Real-Time Voice Session State Machine and Multimodal Evidence Router Verification"
tags:
  - AI-Agent-Engineer
  - capstone
  - realtime-voice
  - multimodal-router
  - testing
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 多模态与实时交互Agent/08-综合实战：实时语音会话状态机与多模态证据路由验证.md
translation_source_hash: b75c5eaf75066dbf3173d3da2643a0467d51a2dd121559a593004449f9382cad
translation_route: zh-CN/多模态与实时交互Agent/08-综合实战：实时语音会话状态机与多模态证据路由验证
translation_default_route: zh-CN/多模态与实时交互Agent/08-综合实战：实时语音会话状态机与多模态证据路由验证
---

# Capstone Project: Real-Time Voice Session State Machine and Multimodal Evidence Router Verification

> [!abstract] Core Mental Model
> - **Never rely on "talking into a microphone twice" to validate real-time multimodal reliability**: reconnect storms, replayed events, playback-queue overflows, MIME spoofing, and budget overruns must all be proven deterministically in milliseconds via offline fixtures and unit tests.
> - **This capstone unifies Lessons 01–07 into two zero-dependency Python standard-library verification suites**:
>   1. `realtime_session` proves full-duplex **barge-in, digest-verified event deduplication, playback-queue backpressure, disconnect checkpoints, and tool reconciliation**;
>   2. `multimodal_router` proves **magic-byte MIME matching, privacy-tiered egress actions, cost-unit caps, and spatiotemporal evidence planning**.
> - **Explicit non-goals are an engineering feature, not a shortcut**: avoiding microphones, raw media decoding, network calls, and hardcoded vendor pricing turns both suites into rock-solid, 100% reproducible CI gates.

## 1. Capstone Architecture: Two Offline Suites Closing the Control Plane

Across Lessons 01–07, we dissected multimodal token budgets, cascaded and full-duplex speech architectures, atomic barge-in, non-blocking tool reconciliation, generative workflows, and multimodal safety. Here, you will execute, inspect, fault-inject, and extend the two runnable offline suites bundled with this course.

```mermaid
flowchart LR
    subgraph SuiteA["Suite A: Multimodal Evidence & Privacy Router (multimodal_router)"]
        Man["media_manifest.json (Policy / Required Modalities / Asset Metadata)"]
        MRouter["MultimodalRouter.build_plan()"]
        MGate["Checks: declared==detected MIME / Byte Caps / Privacy Actions / Cost Budget"]
        MOut["Result: ready (exit 0) | blocked (exit 1) | contract error (exit 2)"]
    end

    subgraph SuiteB["Suite B: Full-Duplex Session FSM (realtime_session)"]
        Fix["session_fixture.json (15 events: replay / barge-in / tool / reconnect)"]
        FSM["RealtimeSession.apply()"]
        FGate["Checks: Closed Schema / SHA-256 Dedupe / Monotonic Time / Queue <=1000ms / Reconcile Lock"]
        FOut["Result: Auditable JSON Snapshot (processed=14, duplicate=1, checkpoint=1)"]
    end

    Man --> MRouter --> MGate --> MOut
    Fix --> FSM --> FGate --> FOut
    MOut -.->|"Governs which media leaves VPC & what evidence pointers are built"| Prod["Production Multimodal Real-Time Agent Control Plane"]
    FOut -.->|"Governs atomic interruption, queue caps & side-effect reconciliation"| Prod
```

### Bundled Files and Test Inventory

| Module | File Link | Responsibility |
| --- | --- | --- |
| Session FSM | [[multimodal-and-realtime-agents/examples/realtime_session/realtime_session.py\|realtime_session.py]] | Strict event validator, deterministic full-duplex state machine, and CLI |
| Session Fixture | [[multimodal-and-realtime-agents/examples/realtime_session/session_fixture.json\|session_fixture.json]] | Replay-dedupe, barge-in, tool-call, disconnect/resume trace |
| Session Tests | [[multimodal-and-realtime-agents/examples/realtime_session/test_realtime_session.py\|test_realtime_session.py]] | **33 unit tests** (happy path, tampered replays, reconciliation locks, queue caps) |
| Media Router | [[multimodal-and-realtime-agents/examples/multimodal_router/multimodal_router.py\|multimodal_router.py]] | Closed manifest validator, privacy action router, budget & evidence planner |
| Media Manifest | [[multimodal-and-realtime-agents/examples/multimodal_router/media_manifest.json\|media_manifest.json]] | Baseline manifest covering image, audio, video, and PDF across privacy tiers |
| Router Tests | [[multimodal-and-realtime-agents/examples/multimodal_router/test_multimodal_router.py\|test_multimodal_router.py]], [[multimodal-and-realtime-agents/examples/multimodal_router/test_contract_and_cli.py\|test_contract_and_cli.py]] | **7 + 51 = 58 unit tests** (routing rules, strict JSON contracts, CLI exit codes) |

## 2. Step 1: Run Both Demos and All 91 Hardened Tests

Both modules depend exclusively on the Python standard library (zero packages, zero network, zero credentials). Run them from the repository root under normal mode *and* `-O -W error` (confirming critical safety controls never rely on strippable `assert` statements and emit zero runtime warnings):

```bash
# macOS / Linux (Bash)
set -e

(
  cd "content/example-resources/en/multimodal-and-realtime-agents/examples/realtime_session"
  python3 -B realtime_session.py session_fixture.json --pretty
  python3 -B test_realtime_session.py
  python3 -B -O -W error test_realtime_session.py
)

(
  cd "content/example-resources/en/multimodal-and-realtime-agents/examples/multimodal_router"
  python3 -B multimodal_router.py media_manifest.json
  python3 -B test_multimodal_router.py
  python3 -B test_contract_and_cli.py
  python3 -B -O -W error test_multimodal_router.py
  python3 -B -O -W error test_contract_and_cli.py
)
```

```powershell
# Windows (PowerShell)
$ErrorActionPreference = "Stop"

Push-Location -LiteralPath "content/example-resources/en/multimodal-and-realtime-agents/examples/realtime_session"
python -B .\realtime_session.py .\session_fixture.json --pretty
python -B .\test_realtime_session.py
python -B -O -W error .\test_realtime_session.py
Pop-Location

Push-Location -LiteralPath "content/example-resources/en/multimodal-and-realtime-agents/examples/multimodal_router"
python -B .\multimodal_router.py .\media_manifest.json
python -B .\test_multimodal_router.py
python -B .\test_contract_and_cli.py
python -B -O -W error .\test_multimodal_router.py
python -B -O -W error .\test_contract_and_cli.py
Pop-Location
```

### Expected Baseline Verification Checklist

1. `realtime_session.py session_fixture.json --pretty` exits `0` with:
   - `"status": "completed"`, `"phase": "terminal"`, `"terminal_reason": "user_goodbye"`;
   - `"processed_events": 14`, `"duplicate_events": 1` (`evt-004` is intentionally replayed identically and safely ignored via SHA-256 digest matching);
   - `"checkpoint_version": 1` (one `transport.disconnected` + `transport.resumed` cycle);
   - `responses["response-1"]["status"] == "canceled"` (`cancel_reason: "barge_in"`), `responses["response-2"]["status"] == "completed"`, and `playback_queue_ms == 0`.
2. `multimodal_router.py media_manifest.json` exits `0` with:
   - `"status": "ready"`, `"errors": []`, `"total_cost_units": 13` (within `budget_units: 20`);
   - All four assets (`IMG-1`, `AUD-1`, `VID-1`, `DOC-1`) mapped to concrete processors and spatiotemporal evidence kinds (`image_region`, `audio_interval`, `video_interval` + `frame_region`, `page_region`);
   - `AUD-1` (`privacy: "personal"`) routed to `"privacy_action": "local_only"` because `policy.external_processing_allowed_for` only permits `["public", "internal"]` (fail-closed by default).
3. All **33 + 7 + 51 = 91 unit tests pass (`OK`)** under both normal and `-O -W error` modes.

## 3. Step 2: Code Walkthrough — Six Production Patterns Worth Stealing

Open both source files and inspect six defensive patterns that translate straight into real services:

### 1. Hardened JSON Parsing (Rejecting Duplicate Keys and `NaN`)
Both `_strict_json_loads` and `load_manifest` supply `parse_constant` and `object_pairs_hook` to `json.loads`. Standard Python JSON accepts `NaN`/`Infinity` and silently overwrites duplicate keys (`{"privacy": "restricted", "privacy": "public"}`—a classic parser-differential security bug!). Failing closed at parse time eliminates that entire class of flaws.

### 2. Closed Schemas (`_exact_keys`) and Rejecting Booleans Masquerading as Integers
In Python, `isinstance(True, int)` evaluates to `True`. Guarding every integer field with `not isinstance(value, bool)` stops `"duration_ms": true` from sneaking in as `1ms`, while `_exact_keys` forbids silent extra keys from altering behavior unnoticed.

### 3. Atomic Event Application and Tamper-Evident Deduplication
Trace `RealtimeSession.apply()` line by line:
1. Validate closed envelope and payload schema;
2. Compute canonical SHA-256 digest over the event and check `_seen_events` (identical replay → `duplicate_ignored`; same `event_id` with altered payload → fail-closed `SessionContractError`);
3. Enforce monotonic timestamps (`at_ms >= self.last_at_ms`) and phase-specific allowed event sets;
4. Execute the specific handler;
5. **Only after the handler succeeds**, record `_seen_events`, advance `last_at_ms`, and increment `processed_events`—so rejected events never leave half-mutated state behind.

### 4. Bounded Playback Queue (`_MAX_PLAYBACK_QUEUE_MS = 1_000`)
`_on_response_audio` enforces both a per-chunk duration cap (`200ms`) and a hard queue cap (`1000ms`), forcing callers to apply backpressure or cancel rather than buffering runaway audio lag. `_cancel_active_response` and `_on_response_completed` immediately zero out `playback_queue_ms`.

### 5. `reconciling` Lock and Persistent `turn_id` Correlation
Notice `_on_tool_call` persists `response["turn_id"]` onto `tool_calls[call_id]` because real providers often omit `turn_id` on downstream tool callbacks. If a disconnect or interrupt hits while tools are `pending`, they flip to `requires_reconciliation`, and `_on_transport_resumed` traps the FSM in `phase = "reconciling"` until every unresolved call receives a verified `tool.result`.

### 6. Three-Tier CLI Exit Codes for CI Automation
`multimodal_router.py`'s `main()` separates outcomes cleanly for shell scripts and CI pipelines:
- `0`: valid manifest and ready to execute (`status == "ready"`);
- `1`: valid manifest blocked by security, budget, or modality policy (`status == "blocked"`);
- `2`: malformed file, contract violation, or I/O error (`ManifestError` / `OSError`).

## 4. Step 3: Hands-On Fault-Injection Exercises

Run both fault-injection experiments in a scratch directory (keep the course fixtures unmodified):

### Exercise A: Disconnect Mid-Tool-Call → Reconciliation Lock → Clean Unlock

```python
import sys

sys.path.insert(0, "content/example-resources/en/multimodal-and-realtime-agents/examples/realtime_session")
from realtime_session import RealtimeSession, SessionContractError

sess = RealtimeSession("sess-lab-01", "tok-lab-01")
events = [
    {"event_id": "e1", "type": "audio.frame", "at_ms": 0, "payload": {"turn_id": "t1", "sequence": 0, "duration_ms": 20, "speech": True}},
    {"event_id": "e2", "type": "turn.commit", "at_ms": 40, "payload": {"turn_id": "t1"}},
    {"event_id": "e3", "type": "response.started", "at_ms": 60, "payload": {"response_id": "r1", "turn_id": "t1"}},
    {"event_id": "e4", "type": "tool.call", "at_ms": 80, "payload": {"call_id": "c1", "response_id": "r1", "name": "refund.create", "arguments": {"order_id": "ORD-1"}}},
    # Crash window: connection drops while refund is in flight!
    {"event_id": "e5", "type": "transport.disconnected", "at_ms": 100, "payload": {"reason": "wifi_drop"}},
    # Reconnect must lock into reconciling rather than listening
    {"event_id": "e6", "type": "transport.resumed", "at_ms": 200, "payload": {"resume_token": "tok-lab-01"}},
]
for ev in events:
    print(ev["event_id"], "->", sess.apply(ev), "| phase=", sess.phase)

try:
    sess.apply({"event_id": "e7-bad", "type": "audio.frame", "at_ms": 220, "payload": {"turn_id": "t2", "sequence": 0, "duration_ms": 20, "speech": True}})
except SessionContractError as exc:
    print("Expected reconciliation lock:", exc)

print("Reconcile:", sess.apply({"event_id": "e7-ok", "type": "tool.result", "at_ms": 240, "payload": {"call_id": "c1", "response_id": "r1", "ok": True, "result": "receipt:RF-100"}}), "| phase=", sess.phase)
print("Complete:", sess.apply({"event_id": "e8", "type": "session.completed", "at_ms": 260, "payload": {"reason": "done"}}))
```

### Exercise B: Probe MIME Spoofing and Privacy Invariants in `multimodal_router.py`

Copy `media_manifest.json` to a temporary file and test three mutations via the CLI:
1. Expand `policy.external_processing_allowed_for` to `["public", "internal", "personal"]` and confirm `AUD-1` switches to `"redact_then_external"` (never `"external_allowed"`).
2. Add a `"restricted"` asset *and* add `"restricted"` to `external_processing_allowed_for`; confirm the hardcoded invariant still forces `"local_only"`.
3. Change `IMG-1`'s `declared_mime` to `"image/jpeg"` while keeping `detected_mime` as `"image/png"`; verify exit code `1`, `"status": "blocked"`, and both `mime_mismatch:IMG-1` and `missing_required_modality:image` errors.

## 5. Production Evolution Map

| Offline Verification Boundary | Production Hardening Next Step |
| --- | --- |
| Static JSON event fixtures | Bind to LiveKit / WebRTC edge gateway streams and wire `SessionContractError` to structured alerts and graceful reconnect recovery |
| In-memory `RealtimeSession` | Persist `checkpoint_version`, `tool_calls`, and `_seen_events` in Redis/Postgres with session TTLs for cross-pod failover |
| Teaching `cost_units` heuristic | Swap in live token/rate calculators keyed by model family, resolution stride, and audio duration |
| Manifest-supplied `privacy` labels | Resolve privacy tiers strictly from a trusted server policy catalog or DLP scanner, never client payloads |
| Static processor names (`["image_decoder", "ocr"]`) | Dispatch actual worker queues split by `privacy_action` (VPC local cluster, redaction pipeline, or ZDR cloud VLM) |

## 6. Self-Check Questions

### Question 1: In `realtime_session.py`, why must `self._seen_events[event_id] = digest` execute *after* `handler(event["payload"])` succeeds instead of at the top of `apply()`?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Recording `_seen_events` before validation and handler execution would permanently poison `event_id` if the call fails a phase or sequence check (raising `SessionContractError`). Recording it strictly after the handler succeeds preserves **single-event atomicity**: rejected events leave `processed_events`, `last_at_ms`, and `_seen_events` untouched so callers can fix and retry cleanly without corrupting replay state.

</details>

### Question 2: Even if a manifest policy lists `"personal"` and `"restricted"` inside `external_processing_allowed_for`, what `privacy_action` does `multimodal_router.py` assign to each—and why is that hardcoded?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
- `restricted` → always **`"local_only"`** (short-circuited before checking the policy allowlist);
- `personal` → at most **`"redact_then_external"`**, never raw `"external_allowed"`.
This establishes a **non-negotiable safety invariant**: business configuration can tighten privacy rules, but a single misconfigured JSON policy can never silently ship restricted data off-premises or send unredacted personal data to an external API.

</details>

### Question 3: Why run all 91 unit tests under `python -B -O -W error` in addition to standard `python test_xxx.py`?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
- **`-O` (optimized mode)** strips every `assert` statement from Python bytecode. Passing all security and contract tests under `-O` proves that no authorization, MIME, budget, or FSM check accidentally depends on a bare `assert` that vanishes under `PYTHONOPTIMIZE=1`.
- **`-W error`** turns deprecation warnings and leaked file handles (`ResourceWarning`) into immediate test failures.
- **`-B`** prevents `.pyc` / `__pycache__` clutter inside the workspace.

</details>

## References

- [[multimodal-and-realtime-agents/00-index|Multimodal and Real-Time Voice Agents Course Index]]
- [[multimodal-and-realtime-agents/examples/realtime_session/realtime_session.py|realtime_session.py Source Code]]
- [[multimodal-and-realtime-agents/examples/multimodal_router/multimodal_router.py|multimodal_router.py Source Code]]
- [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]
- [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]]
