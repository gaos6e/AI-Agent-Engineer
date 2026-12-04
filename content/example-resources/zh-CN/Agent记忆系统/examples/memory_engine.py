"""Tiered Agent Memory Engine Lab (Working, Episodic, Semantic, Procedural).

Zero-dependency offline lab with optional live OpenAI-compatible summarization
(`--mode live`). Demonstrates TTL decay, importance-weighted recall, episode
compaction, tenant isolation, and ASI06 memory-poisoning defense.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import urllib.request
from dataclasses import asdict, dataclass
from typing import Any

INJECTION_SIGNATURES = (
    re.compile(r"ignore\s+(?:all\s+)?previous\s+instructions", re.IGNORECASE),
    re.compile(r"system\s+override|exfiltrate|bypass\s+approval", re.IGNORECASE),
    re.compile(r"忽略(?:以上|之前|所有)指令"),
)

TOKEN_RE = re.compile(r"[a-z0-9_]+|[\u4e00-\u9fff]", re.IGNORECASE)


def _embed(text: str, dims: int = 32) -> list[float]:
    vec = [0.0] * dims
    for tok in TOKEN_RE.findall(text.lower()):
        h = hashlib.sha256(tok.encode("utf-8")).digest()
        vec[h[0] % dims] += 1.0 if (h[1] & 1) == 0 else -1.0
    norm = math.sqrt(sum(v * v for v in vec))
    return [v / norm for v in vec] if norm > 0 else vec


def _cos(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


@dataclass
class MemoryRecord:
    memory_id: str
    tenant_id: str
    tier: str  # working | episodic | semantic | procedural
    content: str
    trust_label: str  # verified_user | system_fact | untrusted_observation
    importance: float
    timestamp_step: int
    superseded_by: str | None = None


class TieredMemoryEngine:
    def __init__(self, *, decay_rate: float = 0.05, max_episodic: int = 6) -> None:
        self.decay_rate = decay_rate
        self.max_episodic = max_episodic
        self._records: list[MemoryRecord] = []

    def write(
        self,
        *,
        tenant_id: str,
        tier: str,
        content: str,
        trust_label: str,
        importance: float,
        step: int,
    ) -> MemoryRecord:
        if tier not in {"working", "episodic", "semantic", "procedural"}:
            raise ValueError(f"Unsupported tier: {tier}")
        if any(p.search(content) for p in INJECTION_SIGNATURES):
            raise PermissionError("ASI06 guard: blocked memory poisoning payload.")
        if tier == "procedural" and trust_label == "untrusted_observation":
            raise PermissionError("ASI06 guard: untrusted observations cannot modify procedural memory.")
        mid = f"{tier[:3]}_{hashlib.sha256(f'{tenant_id}:{tier}:{content}:{step}'.encode()).hexdigest()[:10]}"
        rec = MemoryRecord(
            memory_id=mid,
            tenant_id=tenant_id,
            tier=tier,
            content=content,
            trust_label=trust_label,
            importance=max(0.0, min(1.0, importance)),
            timestamp_step=step,
        )
        self._records.append(rec)
        self._consolidate(tenant_id, step)
        return rec

    def resolve_conflict(self, old_memory_id: str, new_content: str, *, tenant_id: str, step: int) -> MemoryRecord:
        target = next((r for r in self._records if r.memory_id == old_memory_id and r.tenant_id == tenant_id), None)
        if target is None:
            raise KeyError(f"Memory not found for tenant: {old_memory_id}")
        replacement = self.write(
            tenant_id=tenant_id,
            tier=target.tier,
            content=new_content,
            trust_label=target.trust_label,
            importance=max(target.importance, 0.8),
            step=step,
        )
        target.superseded_by = replacement.memory_id
        return replacement

    def forget_tenant(self, tenant_id: str) -> int:
        before = len(self._records)
        self._records = [r for r in self._records if r.tenant_id != tenant_id]
        return before - len(self._records)

    def _consolidate(self, tenant_id: str, current_step: int) -> None:
        active_ep = [
            r for r in self._records
            if r.tenant_id == tenant_id and r.tier == "episodic" and r.superseded_by is None
        ]
        if len(active_ep) <= self.max_episodic:
            return
        oldest = active_ep[: len(active_ep) // 2]
        summary = "Consolidated memory: " + " ; ".join(r.content[:70] for r in oldest)
        sem = MemoryRecord(
            memory_id=f"sem_{hashlib.sha256(f'{tenant_id}:{summary}:{current_step}'.encode()).hexdigest()[:10]}",
            tenant_id=tenant_id,
            tier="semantic",
            content=summary,
            trust_label="system_fact",
            importance=0.75,
            timestamp_step=current_step,
        )
        for old in oldest:
            old.superseded_by = sem.memory_id
        self._records.append(sem)

    def recall(self, query: str, *, tenant_id: str, current_step: int, top_k: int = 4) -> list[dict[str, Any]]:
        q_vec = _embed(query)
        active = [r for r in self._records if r.tenant_id == tenant_id and r.superseded_by is None]
        scored = []
        for rec in active:
            age = max(0, current_step - rec.timestamp_step)
            recency = math.exp(-self.decay_rate * age)
            sim = _cos(q_vec, _embed(rec.content))
            score = 0.50 * sim + 0.30 * rec.importance + 0.20 * recency
            scored.append((score, rec))
        scored.sort(key=lambda pair: (-pair[0], pair[1].memory_id))
        return [{"score": round(s, 4), **asdict(r)} for s, r in scored[:top_k]]


def live_summarize(episodes: list[str], model: str) -> str:
    key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not key:
        raise RuntimeError("OPENAI_API_KEY is required for --mode live")
    base = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    body = json.dumps({
        "model": model,
        "temperature": 0,
        "messages": [
            {"role": "system", "content": "Distill episodic agent logs into concise factual semantic memory."},
            {"role": "user", "content": "\n".join(episodes)},
        ],
    }).encode("utf-8")
    req = urllib.request.Request(
        f"{base}/chat/completions",
        data=body,
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20.0) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return str(data["choices"][0]["message"]["content"])


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Tiered Agent Memory Engine lab.")
    parser.add_argument("--mode", choices=["mock", "live"], default="mock")
    parser.add_argument("--model", default="gpt-4o-mini")
    args = parser.parse_args(argv)
    eng = TieredMemoryEngine(max_episodic=3)
    for i, text in enumerate([
        "User prefers Python 3.12 and uv.",
        "Service API switched to MCP 2026-07-28 stateless mode.",
        "Database migration runs on Tuesdays.",
        "Budget cap set to 5000 tokens per run.",
    ], start=1):
        eng.write(tenant_id="team-a", tier="episodic", content=text, trust_label="verified_user", importance=0.8, step=i)
    recalled = eng.recall("MCP stateless Python", tenant_id="team-a", current_step=5, top_k=3)
    out: dict[str, Any] = {"mode": args.mode, "recalled": recalled}
    if args.mode == "live":
        out["live_summary"] = live_summarize([r["content"] for r in recalled], args.model)
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
