---
title: "End-to-End Realtime Multimodal API Architecture: WebRTC, Gemini Live / OpenAI Realtime, and Full-Duplex Session State Machines"
tags:
  - AI-Agent-Engineer
  - realtime-api
  - webrtc
  - gemini-live
  - state-machine
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 多模态与实时交互Agent/03-端到端实时语音多模态API架构.md
translation_source_hash: da294ffa7e808d7f6b6c3808fa74bf6c74d34877a2d3e61e558966b619661bec
translation_route: zh-CN/多模态与实时交互Agent/03-端到端实时语音多模态API架构
translation_default_route: zh-CN/多模态与实时交互Agent/03-端到端实时语音多模态API架构
---

# End-to-End Realtime Multimodal API Architecture: WebRTC, Gemini Live / OpenAI Realtime, and Full-Duplex Session State Machines

> [!abstract] Core Mental Model
> - **Native speech-to-speech (S2S) models remove the ASR and TTS translation hops**: by consuming audio (and optionally low-FPS video) directly and emitting audio tokens natively, they cut TTFA to 300–500ms while preserving hesitation, sighing, sarcasm, and pacing that text transcripts erase.
> - **Use WebRTC (UDP) for client-to-edge voice over public networks; reserve WebSocket (TCP) for datacenter hops**: on a commuter train with 3% packet loss, TCP Head-of-Line Blocking stalls live audio for 1.5 seconds waiting on one dropped packet; WebRTC's UDP + SRTP + Opus PLC drops one stale 20ms frame so live conversation keeps moving.
> - **Smarter realtime APIs still demand a deterministic session state machine around them**: the model manages its own audio buffer, not your event deduplication, monotonic timestamps, reconnect checkpoints, or in-flight tool reconciliation.
> - **Client-direct WebRTC never means shipping master API keys**: your backend must mint short-lived, narrowly scoped **ephemeral session tokens**, and state-mutating tools must stay behind your trusted server boundary.

## 1. Problem and Intuition: Why Mobile Voice Over WebSocket Stutters and Freezes

An ed-tech team migrated their language tutor from a cascaded pipeline to a native realtime voice API. On office Wi-Fi, TTFA was a crisp 380ms. The week they shipped to commuters, support tickets exploded: *"Halfway through a sentence on the subway, the AI goes dead silent for 3 seconds, suddenly blasts fast-forwarded audio at 3x speed, and drops the call."*

The model wasn't slow—**the transport protocol was wrong**. They streamed raw PCM frames from mobile clients straight over TCP WebSockets:

1. **TCP Head-of-Line (HoL) Blocking**: Because TCP enforces 100% lossless ordered delivery, dropping packet #101 in a tunnel causes the OS kernel to withhold already-arrived packets #102–#115 until #101 retransmits. When #101 finally lands, 15 queued chunks flood the audio buffer at once—producing a freeze followed by garbled burst playback.
2. **Missing browser/mobile DSP stack**: Native WebRTC stacks ship decades of battle-tested engineering for free—Acoustic Echo Cancellation (AEC), Automatic Gain Control (AGC), Noise Suppression (NS), adaptive jitter buffers, and Opus in-band Forward Error Correction (FEC). Hand-rolling raw PCM over WebSocket forces you to rebuild telecom engineering from scratch.
3. **Stateless reconnect amnesia**: When a cell tower handoff snapped the socket, the client blindly opened a fresh session—orphaning an in-flight tool call and making the user repeat themselves.

Fixing this requires cleanly separating **media transport topology**, **provider protocol normalization**, and a **deterministic full-duplex session state machine**.

## 2. Architecture and Mechanism: Topologies and the Full-Duplex State Machine

### Three Production Realtime Media Topologies

- **Topology A: Client-Direct WebRTC to Provider**
  Your backend authenticates the user and mints a short-lived **ephemeral token** (typically 60s TTL, single-session scope) from OpenAI Realtime or Gemini Live; the browser negotiates SDP directly with the provider's edge. Minimum hop count, but your backend sits outside the raw media/control loop—making server-enforced tool authorization and full compliance logging harder.
- **Topology B: Client WebRTC → Your Edge SFU (e.g., LiveKit) → Provider Realtime API (Recommended Production Default)**
  Browsers and mobile apps connect over WebRTC to the nearest edge SFU for UDP packet-loss resilience and native AEC. Your agent worker runs in the same region over a low-jitter backbone connection to the Realtime API, RAG stores, and enterprise tool gateway. You get **public-network media quality** plus **complete server-side policy, privacy, and tool authority**.
- **Topology C: Telephony SIP/PSTN → Media Bridge → Provider WebSocket**
  Used for traditional call centers (Twilio / Telnyx), bridging 8kHz G.711 μ-law calls into your server-side WebSocket orchestrator.

```mermaid
flowchart LR
    subgraph Client["Client (Browser / iOS / Android)"]
        MicSpk["Mic/Speaker + Native AEC/AGC/Opus"]
        UI["Control Signaling (DataChannel / UI State)"]
    end

    subgraph Auth["Your Trusted Control Plane"]
        TokenAPI["Auth & Ephemeral Token Minting"]
        ToolGW["Authorized Tool Gateway (Idempotency / Audit)"]
    end

    subgraph Edge["Edge Media & Agent Runtime (LiveKit / Custom Gateway)"]
        SFU["WebRTC Edge SFU (UDP/SRTP/ICE)"]
        FSM["Deterministic Full-Duplex FSM (Dedupe / Reconcile)"]
        Adapter["Provider Adapter (OpenAI Realtime / Gemini Live)"]
    end

    subgraph Model["End-to-End Realtime Model Edge"]
        LiveAPI["Native S2S / Multimodal Live API"]
    end

    UI -.->|"1. HTTPS request ephemeral grant"| TokenAPI
    MicSpk <-->|"2. WebRTC UDP audio/video"| SFU
    SFU <--> FSM
    FSM <--> Adapter
    Adapter <-->|"3. Backbone persistent WS/WebRTC"| LiveAPI
    FSM <-->|"4. Server-side tool execution & reconciliation"| ToolGW
```

### Provider-Agnostic Full-Duplex Session State Machine

While OpenAI Realtime (`input_audio_buffer.append`, `response.output_audio.delta`, `response.cancel`) and Google Gemini Live (`realtimeInput`, `serverContent.modelTurn`, `serverContent.interrupted`) use different wire names, they reduce to the exact same control-plane state machine:

```mermaid
stateDiagram-v2
    [*] --> listening: session_connected
    listening --> thinking: turn.commit (contains speech)
    thinking --> speaking: response.audio (first frame queued)
    thinking --> waiting_tool: tool.call (tool invoked)
    speaking --> listening: response.completed
    speaking --> listening: user.interrupt (barge-in clears playback queue)
    waiting_tool --> thinking: tool.result (all pending calls resolved)
    waiting_tool --> listening: user.interrupt (pending calls marked requires_reconciliation)
    listening --> disconnected: transport.disconnected (increment checkpoint_version)
    thinking --> disconnected: transport.disconnected (cancel active response + checkpoint)
    speaking --> disconnected: transport.disconnected (flush queue + checkpoint)
    waiting_tool --> disconnected: transport.disconnected (unresolved tools -> reconciliation)
    disconnected --> reconciling: transport.resumed (unreconciled calls exist)
    disconnected --> listening: transport.resumed (clean resume)
    reconciling --> listening: tool.result (all calls reconciled)
    listening --> terminal: session.completed / session.timeout
    disconnected --> terminal: session.timeout
```

Pay close attention to the **`reconciling`** state, which mirrors Lesson 08's offline reference implementation [[multimodal-and-realtime-agents/examples/realtime_session/realtime_session.py|realtime_session.py]]:
If the connection drops (`transport.disconnected`) while a `tool.call` (such as `refund.create`) is still pending, reconnecting (`transport.resumed`) **must not immediately accept new user turns**. The FSM locks into `reconciling` until every ambiguous side effect is resolved with a verified `tool.result`. That single invariant stops reconnects from double-executing mutations.

### Five Non-Negotiable Invariants for Full-Duplex FSMs

1. **Single active response exclusivity**: At most one `active_response_id` can own the speaker at any instant, eliminating overlapping double-voice playback.
2. **Digest-checked event idempotency**: Reconnect replays often redeliver the same `event_id`. Identical SHA-256 payload digests are safely ignored (`duplicate_ignored`); identical `event_id` with mutated content must fail closed immediately.
3. **Monotonic timestamps (`at_ms >= last_at_ms`)**: Out-of-order delayed packets are rejected rather than corrupting live phase transitions.
4. **Contiguous audio sequence numbers and bounded playback queues**: Enforce strict `0, 1, 2, ...` chunk ordering and hard queue caps (e.g., `1000ms`) so backpressure triggers cleanly instead of letting lag snowball.
5. **No silence-only turn commits**: Reject committing turns containing zero detected speech frames so ambient silence never triggers phantom model replies.

## 3. Concrete Code and Engineering Practice: Ephemeral Grants & Event Normalization

### Before: Shipping Master Keys to Browsers + Tight Provider Coupling

```python
# Anti-pattern: exposing a long-lived provider API key to untrusted client code
def bad_session_endpoint() -> dict:
    return {
        "realtime_ws_url": "wss://api.provider.example/v1/realtime",
        "api_key": "YOUR_LONG_LIVED_KEY_NEVER_SEND_TO_CLIENT",  # trivially stolen via DevTools
    }
```

### After: Short-Lived Ephemeral Grants + Provider-Neutral Event Normalizer (Python 3.12+)

The module below demonstrates both boundaries: minting tightly scoped, short-TTL session grants on the backend, and translating heterogeneous OpenAI Realtime / Gemini Live payloads into a single canonical FSM event envelope.

```python
from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import time
from dataclasses import dataclass
from typing import Any, Literal

ProviderName = Literal["openai_realtime", "gemini_live"]


@dataclass(frozen=True)
class EphemeralSessionGrant:
    session_id: str
    provider: ProviderName
    ephemeral_token: str
    expires_at_epoch: int
    allowed_modalities: tuple[str, ...]
    server_managed_tools: tuple[str, ...]


def mint_ephemeral_grant(
    user_id: str,
    provider: ProviderName,
    ttl_seconds: int = 60,
) -> EphemeralSessionGrant:
    """
    Illustrate backend ephemeral token issuance.
    In production, call the provider's session-token REST endpoint server-side;
    never expose os.environ["OPENAI_API_KEY"] or os.environ["GEMINI_API_KEY"] to clients.
    """
    if not 10 <= ttl_seconds <= 300:
        raise ValueError("ttl_seconds must be tightly bounded between 10 and 300")

    signing_secret = os.environ.get("SESSION_SIGNING_SECRET", "dev-only-local-hmac-key").encode("utf-8")
    session_id = f"rt-{secrets.token_hex(8)}"
    expires_at = int(time.time()) + ttl_seconds
    claims = f"{session_id}:{user_id}:{provider}:{expires_at}".encode("utf-8")
    sig = hmac.new(signing_secret, claims, hashlib.sha256).hexdigest()[:24]
    token = f"eph_{session_id}_{expires_at}_{sig}"
    return EphemeralSessionGrant(
        session_id=session_id,
        provider=provider,
        ephemeral_token=token,
        expires_at_epoch=expires_at,
        allowed_modalities=("audio", "text"),
        server_managed_tools=("order.lookup", "calendar.lookup"),
    )


def normalize_provider_event(
    provider: ProviderName,
    raw: dict[str, Any],
    *,
    event_id: str,
    at_ms: int,
    active_turn_id: str,
    active_response_id: str | None,
) -> dict[str, Any] | None:
    """Translate vendor-specific wire events into canonical FSM event envelopes."""
    if provider == "openai_realtime":
        etype = raw.get("type")
        if etype == "response.created":
            resp_id = raw["response"]["id"]
            return {
                "event_id": event_id,
                "type": "response.started",
                "at_ms": at_ms,
                "payload": {"response_id": resp_id, "turn_id": active_turn_id},
            }
        if etype == "response.output_audio.delta" and active_response_id:
            return {
                "event_id": event_id,
                "type": "response.audio",
                "at_ms": at_ms,
                "payload": {
                    "response_id": active_response_id,
                    "sequence": int(raw["sequence"]),
                    "duration_ms": int(raw["duration_ms"]),
                },
            }
        if etype == "input_audio_buffer.speech_started" and active_response_id:
            return {
                "event_id": event_id,
                "type": "user.interrupt",
                "at_ms": at_ms,
                "payload": {
                    "turn_id": raw["next_turn_id"],
                    "response_id": active_response_id,
                    "reason": "server_vad_barge_in",
                },
            }
        if etype == "response.function_call_arguments.done" and active_response_id:
            return {
                "event_id": event_id,
                "type": "tool.call",
                "at_ms": at_ms,
                "payload": {
                    "call_id": raw["call_id"],
                    "response_id": active_response_id,
                    "name": raw["name"],
                    "arguments": json.loads(raw["arguments"]),
                },
            }
        return None

    if provider == "gemini_live":
        server_content = raw.get("serverContent")
        if isinstance(server_content, dict):
            if server_content.get("interrupted") is True and active_response_id:
                return {
                    "event_id": event_id,
                    "type": "user.interrupt",
                    "at_ms": at_ms,
                    "payload": {
                        "turn_id": raw["next_turn_id"],
                        "response_id": active_response_id,
                        "reason": "gemini_live_interrupted",
                    },
                }
            if server_content.get("turnComplete") is True and active_response_id:
                return {
                    "event_id": event_id,
                    "type": "response.completed",
                    "at_ms": at_ms,
                    "payload": {"response_id": active_response_id},
                }
        tool_call = raw.get("toolCall")
        if isinstance(tool_call, dict) and active_response_id:
            fc = tool_call["functionCalls"][0]
            return {
                "event_id": event_id,
                "type": "tool.call",
                "at_ms": at_ms,
                "payload": {
                    "call_id": fc["id"],
                    "response_id": active_response_id,
                    "name": fc["name"],
                    "arguments": fc.get("args", {}),
                },
            }
        return None

    raise ValueError(f"Unsupported provider: {provider}")


if __name__ == "__main__":
    grant = mint_ephemeral_grant("user-42", "gemini_live", ttl_seconds=60)
    print("Ephemeral grant:", grant)

    sample_gemini_tool = {
        "toolCall": {
            "functionCalls": [
                {"id": "call-99", "name": "calendar.lookup", "args": {"date": "2026-12-05"}}
            ]
        }
    }
    normalized = normalize_provider_event(
        "gemini_live",
        sample_gemini_tool,
        event_id="evt-norm-1",
        at_ms=240,
        active_turn_id="turn-1",
        active_response_id="resp-1",
    )
    print("Normalized FSM event:", json.dumps(normalized, ensure_ascii=False))
```

Save as `realtime_adapter_demo.py` and run locally:

```bash
# macOS / Linux (Bash)
python3 realtime_adapter_demo.py
```

```powershell
# Windows (PowerShell)
python .\realtime_adapter_demo.py
```

With this thin adapter layer, you can swap OpenAI Realtime and Gemini Live underneath without changing a single line of barge-in logic, authorization policy, billing telemetry, or offline FSM unit tests.

## 4. Engineering Tradeoffs and Common Pitfalls

| Dimension | Cascaded Pipeline (ASR + LLM + TTS) | End-to-End Realtime API (S2S / Live) | Decision Rule |
| --- | --- | --- | --- |
| **Typical P50 TTFA** | 650–1,100ms | **280–500ms** | Choose S2S when natural turn-taking and rapid interruption define product quality |
| **Prosody & Emotion** | Mostly stripped by text transcription | **Native awareness of tone, laughter, hesitation** | Choose S2S for coaching, companionship, and voice-cued support |
| **Compliance & Guardrails** | Straightforward deterministic text filtering | Harder (audio streams straight out; requires shadow checks) | Regulated call centers needing pre-speech vetting often keep cascaded or hybrid seams |
| **Reasoning Depth & Cost** | Mix frontier text models with cheap TTS | Higher per-minute audio token cost; shallower multi-step reasoning | Many production apps pair an **S2S conversational front-end with a strong text reasoning tool** |
| **WebRTC vs. WebSocket** | WebRTC to edge gateway; WS to ASR/TTS | WebRTC strongly preferred to clients (via SFU or direct) | Never stream raw real-time voice over public-internet TCP WebSockets |

### Four Common Production Incidents

1. **Hitting hard session duration caps**: Realtime live APIs enforce strict connection ceilings (often 10–30 minutes, shorter with active video). Proactively trigger **seamless session rollover** a minute before expiry—injecting a compacted summary and open state into a warm replacement session during a natural silence gap.
2. **Quadratic cost creep from uncompacted audio history**: Every spoken second keeps accumulating audio tokens inside the live session window. Without sliding-window truncation or replacing older audio turns with concise text summaries, minutes 10–15 repeatedly re-bill minutes 1–10 on every turn.
3. **Reconnecting sockets without reconciling in-flight tools**: Replaying conversation context into a brand-new session while a prior mutation tool is still unverified invites silent duplicate writes.
4. **Skipping TURN relays**: Corporate firewalls and symmetric NATs block peer UDP cleanly; production WebRTC deployments must provision TLS/443 TURN fallbacks and alert on ICE failure ratios.

## 5. Self-Check Questions

### Question 1: Why does WebRTC (UDP + Opus) dramatically outperform WebSocket (TCP + PCM) for mobile voice under 3% packet loss?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
TCP enforces strict ordered, lossless byte delivery: a single dropped 20ms packet stalls the OS receive buffer and blocks all newer audio packets behind it until retransmission finishes (Head-of-Line Blocking), causing multi-second freezes followed by fast-forwarded audio bursts. WebRTC rides UDP/SRTP and drops stale lost packets while Opus in-band FEC and Packet Loss Concealment (PLC) mask 20ms glitches almost imperceptibly, keeping live pacing intact.

</details>

### Question 2: Why do enterprise voice agents with write-capable tools typically prefer "Client WebRTC → Edge SFU → Provider Realtime API" over "Client-Direct WebRTC"?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Client-direct connections place the orchestration loop on untrusted user devices, where authorization policies, PII redaction, idempotency ledgers, and audit trails cannot be trusted. Routing WebRTC through a nearby edge SFU adds only ~10–30ms on datacenter links while keeping full public-network UDP/AEC resilience *and* retaining complete server-side control over tools, state checkpoints, and compliance logging.

</details>

### Question 3: Why must the session state machine transition to `reconciling` instead of `listening` when `transport.resumed` succeeds after a disconnect during `waiting_tool`?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Disconnecting while a tool call is pending creates an ambiguous crash window: the external system may have already committed the mutation (with only the response lost) or never received it. Returning straight to `listening` lets new user turns trigger duplicate side effects or inconsistent reasoning. Locking into `reconciling` blocks new work until the runtime checks idempotent receipts and feeds back the authoritative `tool.result`.

</details>

## References

- [OpenAI Realtime API Guide (WebRTC & WebSocket)](https://platform.openai.com/docs/guides/realtime)
- [Google Gemini Live API Documentation](https://ai.google.dev/gemini-api/docs/live)
- [W3C WebRTC 1.0: Real-Time Communication Between Browsers](https://www.w3.org/TR/webrtc/)
- [RFC 8825: Overview: Real-Time Protocols for Browser-Based Applications](https://datatracker.ietf.org/doc/html/rfc8825)
- [LiveKit Agents Architecture (WebRTC Edge + Realtime Models)](https://docs.livekit.io/agents/)
