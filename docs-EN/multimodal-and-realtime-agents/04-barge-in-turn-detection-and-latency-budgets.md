---
title: "Barge-in, Turn Detection, and Latency Budget Engineering: From TTFA to End-to-End Response SLOs"
tags:
  - AI-Agent-Engineer
  - barge-in
  - turn-detection
  - latency-slo
  - voice-agent
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 多模态与实时交互Agent/04-打断、轮次检测与延迟预算工程.md
translation_source_hash: 6ea667358a13ec95afd8221a99078dea8e522311abee2b3994c5e4ee62f507e3
translation_route: zh-CN/多模态与实时交互Agent/04-打断、轮次检测与延迟预算工程
translation_default_route: zh-CN/多模态与实时交互Agent/04-打断、轮次检测与延迟预算工程
---

# Barge-in, Turn Detection, and Latency Budget Engineering: From TTFA to End-to-End Response SLOs

> [!abstract] Core Mental Model
> - **Pure acoustic silence timers are trapped in an unsolvable lose-lose**: set the silence timeout short (300ms) and the agent jumps in while the caller pauses to think (*"My order number is..."*); set it long (1,200ms) and crisp replies (*"Confirmed"*) stall awkwardly. The fix is **hybrid acoustic VAD + semantic end-of-turn (EOT) detection**.
> - **Not every user sound is a barge-in**: separating brief backchannels (*"uh-huh"*, *"yeah"*, *"got it"*) from genuine interruptions (*"wait, wrong account"*) is what makes a voice agent feel patient rather than jittery.
> - **Clean barge-in is a four-step atomic cutoff, not merely muting the speaker**: ramp-down and flush playback in 15–30ms → cancel upstream LLM/TTS streams → drop stale in-flight audio carrying old `response_id`s → **truncate assistant conversation history at the actual `played_ms` playback cursor** so the model never assumes the user heard unspoken audio.
> - **Latency engineering lives in P95 and P99, not averages**: across a 10-turn voice session, a 5% tail stall rate guarantees that ~40% of callers suffer at least one jarring freeze.

## 1. Problem and Intuition: Why Voice Agents Either Cut You Off or Lag Behind

Anyone who has talked to a naive voice bot recognizes two maddening failure modes:

- **Failure A (Trigger-happy interruptions)**: You say, *"I want to check last month's..."* (glance at your phone for 600ms) *"...utility bill."* A fixed 500ms VAD timer fires prematurely and talks right over *"utility bill."*
- **Failure B (Phantom memory after interruption)**: The agent starts reciting a 20-second policy disclosure. At second 3 you interrupt: *"Stop—just tell me the cancellation fee."* The speaker stops, yet the backend already stored the full 20-second text in assistant history. Next turn, the model replies *"As I mentioned at the end..."*—referencing words the caller never heard.

Both bugs stem from treating **conversational turn-taking** as a naive energy threshold instead of a joint acoustic, semantic, and temporal state problem.

## 2. Architecture and Mechanism: Hybrid Endpointing, Atomic Barge-in, and SLO Budgets

### 1. Hybrid Acoustic + Semantic End-of-Turn Detection

Modern voice stacks (LiveKit's EOT model, OpenAI `semantic_vad`, or lightweight local ONNX turn classifiers running in 15–40ms) combine the interim transcript prefix $u$ with the current silence timer $s$ to estimate end-of-turn probability $p_{\text{EOT}}(u)$, dynamically scaling the wait threshold $T_{\text{wait}}$:

$$
T_{\text{wait}}(u) = T_{\min} + \left(1 - p_{\text{EOT}}(u)\right) \cdot \left(T_{\max} - T_{\min}\right)
$$

In practice:
- Complete utterance (*"Confirm cancellation."*, $p_{\text{EOT}} = 0.95$) → $T_{\text{wait}} \approx 240\text{ms}$ for snappy turnaround.
- Trailing conjunction or filler (*"I'm looking up the order because..."*, $p_{\text{EOT}} = 0.10$) → $T_{\text{wait}} \approx 1,350\text{ms}$, giving the caller breathing room without colliding.

```mermaid
flowchart TB
    Audio["Microphone Frames (20ms PCM)"] --> VAD["Acoustic VAD (Silero) + SNR Gate"]
    VAD -->|"Speech Active"| StateCheck{"Is Agent Currently Speaking?"}
    StateCheck -->|"No (Listening)"| ASR["Streaming ASR Updates Interim Text"]
    StateCheck -->|"Yes (Potential Barge-in)"| BargeCheck["Barge-in Classifier (Duration >= 180ms & Non-Backchannel)"]
    BargeCheck -->|"Backchannel / Cough"| Ignore["Continue Playback (Duck & Resume)"]
    BargeCheck -->|"True Barge-in"| AtomicCut["4-Step Atomic Cutoff: Ramp Flush + Cancel Upstream + Fence Old ID + Truncate at played_ms"]
    AtomicCut --> ASR

    VAD -->|"Silence Timer Running"| EOT["Lightweight Semantic EOT Model (15-30ms)"]
    ASR --> EOT
    EOT -->|"silence_ms >= T_wait(u)"| Commit["Emit turn.commit -> Start Response"]
    EOT -->|"Below Dynamic Threshold"| Wait["Keep Listening for Continuation"]
```

### 2. The Four-Step Atomic Barge-in Protocol

When genuine barge-in fires, client and server must execute four coordinated steps within **< 150ms**:

1. **Client ramp-down & queue flush (15–30ms fade)**: Never zero out PCM samples abruptly (a hard step produces an audible pop/click in headphones). Apply a 15ms linear gain ramp, clear all queued frames, and capture the exact playback cursor `played_ms`.
2. **Cancel upstream streams**: Emit `user.interrupt(response_id, played_ms)` so the orchestrator aborts in-flight LLM/TTS coroutines and sends `response.cancel` to the realtime API.
3. **Response-ID fencing**: Several stale audio packets are usually already in flight across the network. Both client player and server FSM must enforce `packet.response_id == active_response_id` and discard stale packets silently.
4. **Playback-cursor history truncation**: Using TTS word-level timestamps (or `conversation.item.truncate` with `audio_end_ms`), trim the stored assistant message to exactly what reached the speaker and append `[interrupted at Xms]`.

### 3. End-to-End Voice Latency SLO Budget

Track four granular SLIs across P50, P95, and P99 rather than a single blurred mean:

| Golden SLI | Definition | Cascaded SLO (P50 / P95) | Native S2S SLO (P50 / P95) | First Suspect on Breach |
| --- | --- | --- | --- | --- |
| **EOT Tail Latency** | Last user phoneme → `turn.commit` | ≤ 300ms / ≤ 550ms | ≤ 250ms / ≤ 480ms | Background noise keeping VAD high; overly cautious EOT threshold |
| **TTFA (Time to First Audio)** | `turn.commit` → first audible frame | ≤ 550ms / ≤ 950ms | ≤ 300ms / ≤ 600ms | LLM TTFT spikes, oversized first clause, cold TTS sockets |
| **End-to-End Turn Latency** | User finishes → first audible frame | ≤ 850ms / ≤ 1,400ms | ≤ 550ms / ≤ 1,050ms | Cross-region RTT, uncompacted audio history inflating prefill |
| **Barge-in Cutoff Latency** | User starts speaking → speaker silence | ≤ 150ms / ≤ 250ms | ≤ 150ms / ≤ 250ms | Waiting for remote server cancel instead of local/edge ducking |

> [!tip] Speculative Pre-Warming (Read-Only Only!)
> Once interim ASR text looks syntactically complete and silence hits ~150ms (prior to final `turn.commit`), you can speculatively kick off **read-only RAG queries and LLM prompt pre-warming**. If the caller finishes, you shave 150–250ms off TTFA; if they keep speaking, simply call `task.cancel()`. Never speculatively run side-effecting write tools!

## 3. Concrete Code and Engineering Practice: Hybrid Endpointing & Cursor Truncation

### Before: Fixed Silence Timer + Unclipped Assistant History

```python
# Anti-pattern: rigid 500ms timer and unclipped history after interruption
FIXED_SILENCE_MS = 500

def naive_should_commit(silence_ms: int) -> bool:
    return silence_ms >= FIXED_SILENCE_MS  # Cuts off callers mid-thought!

def naive_on_interrupt(history: list[dict], full_generated_text: str) -> None:
    # Bug: caller interrupted at 2s, yet 20s of unspoken text poisons conversation memory
    history.append({"role": "assistant", "content": full_generated_text})
```

### After: Dynamic Semantic EOT + Backchannel Filter + Word-Aligned Truncation (Python 3.12+)

```python
from __future__ import annotations

import re
from dataclasses import dataclass

_BACKCHANNELS = {
    "uh-huh", "uh huh", "mm-hmm", "yeah", "yep", "ok", "okay", "right", "got it", "sure",
}
_INCOMPLETE_TAILS = re.compile(
    r"(?:\b(?:and|but|so|because|or|if|um|uh|the|my|for|about)|\.\.\.)$",
    re.IGNORECASE,
)
_COMPLETE_ENDINGS = re.compile(r"[.!?]$")


@dataclass(frozen=True)
class TurnDecision:
    should_commit: bool
    eot_probability: float
    dynamic_wait_ms: int
    reason: str


def estimate_eot_probability(transcript: str) -> float:
    """
    Teaching heuristic placeholder; in production swap in a 15ms ONNX EOT transformer
    or provider semantic VAD confidence score.
    """
    text = transcript.strip()
    if not text:
        return 0.0
    if _INCOMPLETE_TAILS.search(text):
        return 0.12
    if _COMPLETE_ENDINGS.search(text):
        return 0.94
    if len(text.split()) <= 2:
        return 0.88
    return 0.65


def evaluate_turn_endpoint(
    transcript: str,
    silence_ms: int,
    *,
    t_min_ms: int = 220,
    t_max_ms: int = 1350,
) -> TurnDecision:
    p_eot = estimate_eot_probability(transcript)
    dynamic_wait = int(t_min_ms + (1.0 - p_eot) * (t_max_ms - t_min_ms))
    should_commit = silence_ms >= dynamic_wait and bool(transcript.strip())
    reason = "silence_reached_dynamic_threshold" if should_commit else "waiting_for_continuation"
    return TurnDecision(
        should_commit=should_commit,
        eot_probability=round(p_eot, 3),
        dynamic_wait_ms=dynamic_wait,
        reason=reason,
    )


def classify_barge_in(
    interim_text: str,
    speech_duration_ms: int,
    *,
    min_barge_ms: int = 180,
) -> str:
    """Separate transient clicks, polite backchannels, and real user interruptions."""
    normalized = re.sub(r"[\s,.!?]+", " ", interim_text.strip().lower()).strip()
    if speech_duration_ms < min_barge_ms:
        return "ignore_transient_noise"
    if normalized in _BACKCHANNELS and speech_duration_ms < 700:
        return "backchannel_continue_speaking"
    return "trigger_atomic_barge_in"


@dataclass(frozen=True)
class WordAlignment:
    text: str
    start_ms: int
    end_ms: int


def truncate_assistant_turn(
    alignments: list[WordAlignment],
    played_ms: int,
) -> str:
    """Clip assistant memory strictly at the client's actual playback offset."""
    heard = [w.text for w in alignments if w.start_ms < played_ms]
    if not heard:
        return "[assistant output interrupted before audible playback]"
    joined = " ".join(heard)
    if len(heard) < len(alignments):
        return f"{joined}... [interrupted at {played_ms}ms]"
    return joined


if __name__ == "__main__":
    print("Case 1 (complete):", evaluate_turn_endpoint("Cancel that order please.", silence_ms=300))
    print("Case 2 (mid-thought):", evaluate_turn_endpoint("I wanted to ask about", silence_ms=600))
    print("Case 3 (backchannel):", classify_barge_in("uh-huh", speech_duration_ms=260))
    print("Case 4 (true barge-in):", classify_barge_in("wait wrong order", speech_duration_ms=420))

    words = [
        WordAlignment("Your package arrives tomorrow,", 0, 1400),
        WordAlignment("and to change the address,", 1400, 2700),
        WordAlignment("the cancellation fee is five percent.", 2700, 4800),
    ]
    print("Case 5 (clipped at 1900ms):", truncate_assistant_turn(words, played_ms=1900))
```

Save as `turn_and_bargein_demo.py` and run locally:

```bash
# macOS / Linux (Bash)
python3 turn_and_bargein_demo.py
```

```powershell
# Windows (PowerShell)
python .\turn_and_bargein_demo.py
```

Notice how `"I wanted to ask about"` stretches the silence budget to ~1,214ms so the user is never cut off at 600ms, `"uh-huh"` leaves playback undisturbed, and an interruption at 1,900ms strips the unspoken cancellation-fee clause cleanly from conversation memory.

## 4. Engineering Tradeoffs and Common Pitfalls

| Mechanism | Advantage | Tradeoff / Risk | Recommended Practice |
| --- | --- | --- | --- |
| **Local client audio ducking + server confirm** | Sub-80ms perceived responsiveness | False positive cough dips volume briefly | Duck volume to 15% immediately on local VAD; flush & send `user.interrupt` only after 180ms confirmation |
| **Server-only barge-in cutoff** | Higher classification accuracy, simpler client | 350–600ms RTT lag leaves agent talking over user | Reserve for legacy PSTN telephony; interactive apps should duck locally |
| **Speculative RAG / LLM warmup** | Shaves 150–250ms off P50 TTFA | 10%–20% wasted compute when callers continue speaking | Restrict strictly to read-only lookups and prompt prefill; never touch mutations |
| **Deep 1s jitter buffer vs. 80ms adaptive buffer** | Deep buffer survives awful Wi-Fi without glitching | Adds massive dead latency and wastes TTS on barge-in | Use WebRTC adaptive jitter buffer (40–120ms) and cap FSM queue (e.g., `<= 1000ms`) |

### Three Subtle Production Traps

1. **Zero-crossing audio pops**: Hard-zeroing an active PCM buffer on barge-in creates an instant step function that clicks loudly in headphones. A 6-line 15ms linear fade-out inside the `AudioWorklet` eliminates it completely.
2. **Truncating history by generated characters instead of `played_ms`**: Network jitter and TTS lookahead mean the server can be 3 seconds ahead of the user's speaker. Always anchor truncation to the client-reported `played_ms` (or server send time minus measured playback buffer).
3. **Managing by P50 while ignoring tail magnification**: Even if P95 is 2.4s while P50 is 680ms, over a 10-turn phone call the probability of hitting at least one 2.4s freeze is $1 - 0.95^{10} \approx 40.1\%$. Enforce release gates on **P95 and P99** latency.

## 5. Self-Check Questions

### Question 1: Why does a 5% per-turn latency violation rate translate to a ~40% user-perceived stall rate across a 10-turn voice session, and how should this shape your SLO design?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Assuming roughly independent turns, the probability of 10 consecutive fast turns is $0.95^{10} \approx 0.599$, leaving a $1 - 0.599 \approx 40.1\%$ chance that the caller hits at least one jarring stall. Because multi-turn voice sessions magnify tail latency, SLOs and release gates must target **P95 and P99** by eliminating cold connection handshakes, uncompacted history growth, DNS hiccups, and slow retry backoffs.

</details>

### Question 2: How can you achieve sub-100ms perceived barge-in responsiveness without discarding the agent's entire reply every time a caller coughs or says "uh-huh"?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Use **two-stage Audio Ducking + delayed commit**:
1. Within 0–50ms of local VAD speech onset, smoothly duck speaker volume to ~15%–20% without dropping the buffer or cancelling upstream streams—giving instant psychological feedback that the agent heard them.
2. If speech stops within 180–250ms or ASR flags a brief backchannel (`"uh-huh"`, `"okay"`), ramp volume back up to 100% and finish speaking.
3. If sustained speech or a real interrupt phrase arrives, apply a 15ms fade-out flush and emit `user.interrupt(response_id, played_ms)` to cancel upstream generation and truncate conversation history.

</details>

### Question 3: In speculative execution for voice agents, which operations are safe to pre-warm ahead of `turn.commit` and which must strictly wait?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
- **Safe to pre-warm**: Read-only, side-effect-free, cheaply cancellable tasks—such as RAG retrieval, read-only order/profile lookups, and prompt-prefix prefill. Discarding them on revision carries zero business risk.
- **Strictly forbidden**: Any mutating, billed, or externally visible tool call (issuing refunds, creating orders, sending messages, updating memory). A caller can reverse intent in the final two words (*"Cancel my flight... actually don't!"*), turning speculative writes into irreversible incidents.

</details>

## References

- [LiveKit Turn Detection & Semantic End-of-Turn Engineering](https://docs.livekit.io/agents/build/turns/)
- [OpenAI Realtime API — Semantic VAD & Conversation Item Truncation](https://platform.openai.com/docs/guides/realtime-vad)
- Levinson & Torreira (2015), [Timing in turn-taking and its implications for processing models of language](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full)
- [Google SRE Book — Service Level Objectives & Tail Latency](https://sre.google/sre-book/service-level-objectives/)
