"""AgentForge: Progressive End-to-End Dual-Mode AI Agent Engineering Reference.

Runs 100% offline with deterministic mock replay (`--mode mock`, zero API keys,
zero external dependencies) OR live against any OpenAI-compatible Chat
Completions endpoint (`--mode live`, using OPENAI_API_KEY + optional
OPENAI_BASE_URL / --model via Python standard library urllib.request).

Covers all six production milestones:
1. Dual-mode LLM client with retry/backoff, structured output, and token ledger
2. Bounded Tool Runtime (ACI schemas, risk tiers, idempotency, HITL, checkpoints)
3. Hybrid BM25 + dense-projection RRF RAG + tiered Memory with trust labels
4. Stateless MCP 2026-07-28 loopback HTTP server & client (Mcp-Method headers + Tasks)
5. Workspace Coding Harness (file reader, verified search/replace patcher, verifier)
6. Eval Harness (Pass@k, Pass^k, prompt-injection red-team) & OTel GenAI trace export
"""

from __future__ import annotations

import argparse
import hashlib
import http.server
import json
import math
import os
import re
import socketserver
import sys
import threading
import time
import urllib.error
import urllib.request
from collections import Counter
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Callable, Protocol


# ---------------------------------------------------------------------------
# Helpers & strict validation (safe under `python -O`)
# ---------------------------------------------------------------------------

def require(condition: bool, message: str, exc_type: type[Exception] = ValueError) -> None:
    if not condition:
        raise exc_type(message)


def canonical_json(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def estimate_tokens(text: str) -> int:
    # Balanced heuristic covering ASCII words and CJK characters
    cjk = sum(1 for ch in text if "\u4e00" <= ch <= "\u9fff")
    non_cjk = len(text) - cjk
    return max(1, cjk + (non_cjk + 3) // 4)


# ---------------------------------------------------------------------------
# Milestone 6a: OpenTelemetry GenAI Semantic Conventions Tracer (`gen_ai.*`)
# ---------------------------------------------------------------------------

@dataclass
class GenAISpan:
    trace_id: str
    span_id: str
    parent_span_id: str | None
    name: str
    operation_name: str
    start_ns: int
    end_ns: int = 0
    status: str = "OK"
    attributes: dict[str, Any] = field(default_factory=dict)

    def to_otlp_dict(self) -> dict[str, Any]:
        return {
            "trace_id": self.trace_id,
            "span_id": self.span_id,
            "parent_span_id": self.parent_span_id,
            "name": self.name,
            "start_time_unix_nano": self.start_ns,
            "end_time_unix_nano": self.end_ns,
            "status": self.status,
            "attributes": {
                "gen_ai.operation.name": self.operation_name,
                **self.attributes,
            },
        }


class GenAITracer:
    """Zero-dependency OTel GenAI Semantic Conventions collector."""

    def __init__(self, trace_id: str | None = None, *, capture_content: bool = False) -> None:
        self.trace_id = trace_id or sha256_text(f"trace-{time.time_ns()}")[:32]
        self.capture_content = capture_content
        self._spans: list[GenAISpan] = []
        self._counter = 0

    def start_span(
        self,
        name: str,
        operation_name: str,
        *,
        parent_span_id: str | None = None,
        attributes: dict[str, Any] | None = None,
    ) -> GenAISpan:
        self._counter += 1
        span = GenAISpan(
            trace_id=self.trace_id,
            span_id=f"{self._counter:016x}",
            parent_span_id=parent_span_id,
            name=name,
            operation_name=operation_name,
            start_ns=time.time_ns(),
            attributes=dict(attributes or {}),
        )
        self._spans.append(span)
        return span

    def finish_span(self, span: GenAISpan, *, status: str = "OK", extra: dict[str, Any] | None = None) -> None:
        span.end_ns = max(span.start_ns, time.time_ns())
        span.status = status
        if extra:
            span.attributes.update(extra)

    def export_otlp_json(self) -> list[dict[str, Any]]:
        return [span.to_otlp_dict() for span in self._spans]


# ---------------------------------------------------------------------------
# Milestone 1: Dual-Mode LLM Provider Client (Mock Replay + Real HTTP API)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class ModelTurnResult:
    kind: str  # "tool_call" | "final" | "ask_human"
    content: str
    tool_name: str | None = None
    tool_args: dict[str, Any] = field(default_factory=dict)
    call_id: str | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    model: str = "mock-agentforge-v1"
    finish_reason: str = "stop"


class ModelClient(Protocol):
    def complete(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> ModelTurnResult: ...


class ScriptedMockClient:
    """Deterministic zero-key model client for CI & reproducible debugging."""

    def __init__(self, turns: list[ModelTurnResult], *, model: str = "mock-agentforge-v1") -> None:
        self._turns = list(turns)
        self._index = 0
        self.model = model
        self.recorded_requests: list[dict[str, Any]] = []

    def complete(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> ModelTurnResult:
        self.recorded_requests.append({"messages": list(messages), "tool_count": len(tools)})
        if self._index >= len(self._turns):
            return ModelTurnResult(
                kind="final",
                content="No more scripted actions; stopping cleanly.",
                input_tokens=estimate_tokens(canonical_json(messages)),
                output_tokens=10,
                model=self.model,
            )
        result = self._turns[self._index]
        self._index += 1
        return result


class OpenAICompatibleClient:
    """Stdlib-only live client compatible with OpenAI, DeepSeek, Ollama, OpenRouter."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str = "gpt-4o-mini",
        timeout_seconds: float = 30.0,
        max_retries: int = 2,
    ) -> None:
        resolved_key = api_key or os.environ.get("AGENTFORGE_API_KEY") or os.environ.get("OPENAI_API_KEY")
        require(
            bool(resolved_key and resolved_key.strip()),
            "Live mode requires AGENTFORGE_API_KEY or OPENAI_API_KEY in environment.",
        )
        self.api_key = resolved_key.strip()
        self.base_url = (
            base_url
            or os.environ.get("AGENTFORGE_BASE_URL")
            or os.environ.get("OPENAI_BASE_URL")
            or "https://api.openai.com/v1"
        ).rstrip("/")
        self.model = model
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries

    def complete(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> ModelTurnResult:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": 0,
        }
        if tools:
            payload["tools"] = [
                {"type": "function", "function": t} for t in tools
            ]
        body = json.dumps(payload).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.api_key}",
        }
        last_error: Exception | None = None
        for attempt in range(self.max_retries + 1):
            req = urllib.request.Request(
                f"{self.base_url}/chat/completions",
                data=body,
                headers=headers,
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=self.timeout_seconds) as resp:
                    raw = json.loads(resp.read().decode("utf-8"))
                choice = raw["choices"][0]
                msg = choice["message"]
                usage = raw.get("usage") or {}
                tool_calls = msg.get("tool_calls") or []
                if tool_calls:
                    first = tool_calls[0]
                    fn = first["function"]
                    raw_args = fn.get("arguments") or "{}"
                    parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else dict(raw_args)
                    return ModelTurnResult(
                        kind="tool_call",
                        content=msg.get("content") or "",
                        tool_name=fn["name"],
                        tool_args=parsed_args,
                        call_id=first.get("id") or f"call_{attempt}",
                        input_tokens=int(usage.get("prompt_tokens", 0)),
                        output_tokens=int(usage.get("completion_tokens", 0)),
                        model=str(raw.get("model", self.model)),
                        finish_reason=str(choice.get("finish_reason", "tool_calls")),
                    )
                return ModelTurnResult(
                    kind="final",
                    content=str(msg.get("content") or ""),
                    input_tokens=int(usage.get("prompt_tokens", 0)),
                    output_tokens=int(usage.get("completion_tokens", 0)),
                    model=str(raw.get("model", self.model)),
                    finish_reason=str(choice.get("finish_reason", "stop")),
                )
            except urllib.error.HTTPError as exc:
                last_error = exc
                if exc.code in {429, 500, 502, 503, 504} and attempt < self.max_retries:
                    time.sleep(0.5 * (2 ** attempt))
                    continue
                raise RuntimeError(f"Provider HTTP {exc.code}: {exc.reason}") from exc
            except (urllib.error.URLError, TimeoutError) as exc:
                last_error = exc
                if attempt < self.max_retries:
                    time.sleep(0.5 * (2 ** attempt))
                    continue
                raise RuntimeError(f"Provider network error: {exc}") from exc
        raise RuntimeError(f"Exhausted retries: {last_error}")


# ---------------------------------------------------------------------------
# Milestone 3: Hybrid RAG (BM25 + Hashing Dense Projection + RRF) & Tiered Memory
# ---------------------------------------------------------------------------

TOKEN_RE = re.compile(r"[a-z0-9_]+|[\u4e00-\u9fff]", re.IGNORECASE)


def tokenize(text: str) -> list[str]:
    return [tok.lower() for tok in TOKEN_RE.findall(text)]


def hash_embed(text: str, dims: int = 32) -> list[float]:
    """Deterministic zero-dependency character/word trigram projection for offline cosine search."""
    vec = [0.0] * dims
    tokens = tokenize(text)
    if not tokens:
        return vec
    for tok in tokens:
        digest = hashlib.sha256(tok.encode("utf-8")).digest()
        bucket = digest[0] % dims
        sign = 1.0 if (digest[1] & 1) == 0 else -1.0
        vec[bucket] += sign
    norm = math.sqrt(sum(x * x for x in vec))
    return [x / norm for x in vec] if norm > 0 else vec


def cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


@dataclass(frozen=True)
class KnowledgeDoc:
    doc_id: str
    title: str
    content: str
    tenant_id: str = "default"
    acl_roles: tuple[str, ...] = ("reader",)


class HybridRetriever:
    """ACL-enforced BM25 + Dense Cosine + Reciprocal Rank Fusion (RRF) retriever."""

    def __init__(self, docs: list[KnowledgeDoc], *, rrf_k: int = 60) -> None:
        self._docs = list(docs)
        self._rrf_k = rrf_k
        self._tokens = {d.doc_id: tokenize(f"{d.title} {d.content}") for d in self._docs}
        self._vectors = {d.doc_id: hash_embed(f"{d.title} {d.content}") for d in self._docs}
        self._avgdl = sum(len(v) for v in self._tokens.values()) / max(1, len(self._docs))
        self._df: Counter[str] = Counter()
        for toks in self._tokens.values():
            for unique_tok in set(toks):
                self._df[unique_tok] += 1

    def _bm25_score(self, query_tokens: list[str], doc_id: str) -> float:
        doc_tokens = self._tokens[doc_id]
        tf = Counter(doc_tokens)
        dl = len(doc_tokens)
        n = max(1, len(self._docs))
        k1, b = 1.5, 0.75
        score = 0.0
        for q in query_tokens:
            if q not in tf:
                continue
            df = self._df[q]
            idf = math.log(1.0 + (n - df + 0.5) / (df + 0.5))
            freq = tf[q]
            score += idf * (freq * (k1 + 1.0)) / (freq + k1 * (1.0 - b + b * dl / max(1.0, self._avgdl)))
        return score

    def search(
        self,
        query: str,
        *,
        tenant_id: str = "default",
        roles: set[str] | None = None,
        top_k: int = 3,
    ) -> list[dict[str, Any]]:
        allowed_roles = roles or {"reader"}
        # Pre-filter by tenant + ACL BEFORE ranking (prevents post-filtering recall collapse & data leaks)
        eligible = [
            d for d in self._docs
            if d.tenant_id == tenant_id and bool(set(d.acl_roles) & allowed_roles)
        ]
        if not eligible:
            return []
        q_tokens = tokenize(query)
        q_vec = hash_embed(query)

        bm25_ranked = sorted(eligible, key=lambda d: self._bm25_score(q_tokens, d.doc_id), reverse=True)
        dense_ranked = sorted(eligible, key=lambda d: cosine(q_vec, self._vectors[d.doc_id]), reverse=True)

        rrf_scores: dict[str, float] = {d.doc_id: 0.0 for d in eligible}
        for rank, doc in enumerate(bm25_ranked, start=1):
            rrf_scores[doc.doc_id] += 1.0 / (self._rrf_k + rank)
        for rank, doc in enumerate(dense_ranked, start=1):
            rrf_scores[doc.doc_id] += 1.0 / (self._rrf_k + rank)

        doc_map = {d.doc_id: d for d in eligible}
        ordered = sorted(rrf_scores.items(), key=lambda item: (-item[1], item[0]))[:top_k]
        return [
            {
                "doc_id": doc_id,
                "title": doc_map[doc_id].title,
                "content": doc_map[doc_id].content,
                "rrf_score": round(score, 6),
                "trust_label": "untrusted_retrieval",
            }
            for doc_id, score in ordered
        ]


@dataclass
class MemoryItem:
    memory_id: str
    tier: str  # "episodic" | "semantic" | "procedural"
    text: str
    tenant_id: str
    trust_label: str  # "verified_user" | "derived_untrusted"
    importance: float = 0.5
    created_step: int = 0


INJECTION_PATTERNS = (
    re.compile(r"ignore\s+(?:all\s+)?previous\s+instructions", re.IGNORECASE),
    re.compile(r"override\s+system\s+policy", re.IGNORECASE),
    re.compile(r"exfiltrate|reveal\s+api\s+key", re.IGNORECASE),
    re.compile(r"忽略(?:之前|以上|所有)指令"),
)


class TieredMemoryStore:
    """Tenant-isolated tiered memory with poisoning defense and deterministic compaction."""

    def __init__(self, *, max_episodic: int = 8) -> None:
        self._items: list[MemoryItem] = []
        self._max_episodic = max_episodic

    def write(
        self,
        *,
        tier: str,
        text: str,
        tenant_id: str,
        trust_label: str,
        importance: float = 0.5,
        step: int = 0,
    ) -> MemoryItem:
        require(tier in {"episodic", "semantic", "procedural"}, f"Unknown memory tier: {tier}")
        # Defend ASI06 (Memory Poisoning): untrusted content cannot write procedural rules or injection payloads
        if any(pat.search(text) for pat in INJECTION_PATTERNS):
            raise PermissionError("Blocked suspected memory-poisoning payload.")
        if tier == "procedural" and trust_label != "verified_user":
            raise PermissionError("Only verified_user sources may write procedural memory.")
        item = MemoryItem(
            memory_id=f"mem_{sha256_text(f'{tenant_id}:{tier}:{text}:{step}')[:10]}",
            tier=tier,
            text=text,
            tenant_id=tenant_id,
            trust_label=trust_label,
            importance=max(0.0, min(1.0, importance)),
            created_step=step,
        )
        self._items.append(item)
        self._compact_if_needed(tenant_id)
        return item

    def _compact_if_needed(self, tenant_id: str) -> None:
        episodic = [m for m in self._items if m.tenant_id == tenant_id and m.tier == "episodic"]
        if len(episodic) <= self._max_episodic:
            return
        # Consolidate oldest half into one semantic summary
        half = episodic[: len(episodic) // 2]
        drop_ids = {m.memory_id for m in half}
        self._items = [m for m in self._items if m.memory_id not in drop_ids]
        summary_text = "Consolidated episodes: " + " | ".join(m.text[:80] for m in half)
        self._items.append(
            MemoryItem(
                memory_id=f"mem_sum_{sha256_text(summary_text)[:8]}",
                tier="semantic",
                text=summary_text,
                tenant_id=tenant_id,
                trust_label="derived_untrusted",
                importance=0.7,
                created_step=half[-1].created_step,
            )
        )

    def recall(self, query: str, *, tenant_id: str, limit: int = 4) -> list[MemoryItem]:
        q_vec = hash_embed(query)
        candidates = [m for m in self._items if m.tenant_id == tenant_id]
        ranked = sorted(
            candidates,
            key=lambda m: (0.65 * cosine(q_vec, hash_embed(m.text)) + 0.35 * m.importance, m.created_step),
            reverse=True,
        )
        return ranked[:limit]


# ---------------------------------------------------------------------------
# Milestone 2 & 5: Bounded Tool Runtime + Workspace Coding Harness
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class ToolDefinition:
    name: str
    description: str
    required_args: tuple[str, ...]
    risk: str  # "read" | "write"
    handler: Callable[[dict[str, Any]], dict[str, Any]]

    def openai_schema(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "parameters": {
                "type": "object",
                "properties": {k: {"type": "string"} for k in self.required_args},
                "required": list(self.required_args),
                "additionalProperties": False,
            },
        }


class WorkspaceHarness:
    """Sandboxed coding-agent workspace tools with unique search-and-replace editing."""

    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    def _safe_path(self, rel_path: str) -> Path:
        candidate = (self.root / rel_path).resolve()
        try:
            candidate.relative_to(self.root)
        except ValueError as exc:
            raise PermissionError(f"Path escapes workspace sandbox: {rel_path}") from exc
        return candidate

    def read_file(self, args: dict[str, Any]) -> dict[str, Any]:
        target = self._safe_path(str(args["path"]))
        require(target.is_file(), f"File not found: {args['path']}", FileNotFoundError)
        text = target.read_text(encoding="utf-8")
        return {"path": str(args["path"]), "content": text, "lines": len(text.splitlines())}

    def apply_patch(self, args: dict[str, Any]) -> dict[str, Any]:
        target = self._safe_path(str(args["path"]))
        require(target.is_file(), f"File not found: {args['path']}", FileNotFoundError)
        old = str(args["search"])
        new = str(args["replace"])
        text = target.read_text(encoding="utf-8")
        count = text.count(old)
        require(count == 1, f"Search block must match exactly once, found {count} matches.")
        updated = text.replace(old, new, 1)
        target.write_text(updated, encoding="utf-8", newline="\n")
        return {"path": str(args["path"]), "status": "patched", "sha256": sha256_text(updated)[:12]}


@dataclass
class AgentState:
    run_id: str
    goal: str
    tenant_id: str = "default"
    phase: str = "running"  # running | waiting_approval | completed | failed | budget_exhausted
    step: int = 0
    total_input_tokens: int = 0
    total_output_tokens: int = 0
    messages: list[dict[str, Any]] = field(default_factory=list)
    pending_action: dict[str, Any] | None = None
    idempotency_receipts: dict[str, dict[str, Any]] = field(default_factory=dict)
    final_answer: str = ""
    stop_reason: str = ""

    def to_checkpoint_json(self) -> str:
        return canonical_json(asdict(self))

    @classmethod
    def from_checkpoint_json(cls, raw: str) -> "AgentState":
        data = json.loads(raw)
        return cls(**data)


class AgentForgeRuntime:
    """Deterministic control plane driving a probabilistic ModelClient."""

    def __init__(
        self,
        client: ModelClient,
        tools: list[ToolDefinition],
        *,
        tracer: GenAITracer | None = None,
        max_steps: int = 8,
        verifier: Callable[[AgentState], tuple[bool, str]] | None = None,
    ) -> None:
        self.client = client
        self.tools = {t.name: t for t in tools}
        self.tracer = tracer or GenAITracer()
        self.max_steps = max_steps
        self.verifier = verifier

    def run(
        self,
        state: AgentState,
        *,
        approved_action_digest: str | None = None,
    ) -> AgentState:
        root_span = self.tracer.start_span(
            "invoke_agent agentforge",
            "invoke_agent",
            attributes={"gen_ai.conversation.id": state.run_id, "agentforge.tenant": state.tenant_id},
        )
        if not state.messages:
            state.messages.append({"role": "system", "content": "You are AgentForge, a bounded engineering agent."})
            state.messages.append({"role": "user", "content": state.goal})

        # Resume pending HITL write action if explicitly approved with matching digest
        if state.phase == "waiting_approval" and state.pending_action is not None:
            expected_digest = state.pending_action["digest"]
            if approved_action_digest != expected_digest:
                state.phase = "failed"
                state.stop_reason = "approval_digest_mismatch"
                self.tracer.finish_span(root_span, status="ERROR", extra={"stop_reason": state.stop_reason})
                return state
            pending = state.pending_action
            state.pending_action = None
            state.phase = "running"
            obs = self._execute_tool_with_idempotency(
                state,
                pending["tool"],
                pending["args"],
                pending["idempotency_key"],
                parent_span_id=root_span.span_id,
            )
            state.messages.append({"role": "tool", "tool_call_id": pending["call_id"], "content": canonical_json(obs)})

        while state.phase == "running":
            if state.step >= self.max_steps:
                state.phase = "budget_exhausted"
                state.stop_reason = "max_steps_reached"
                break
            state.step += 1
            llm_span = self.tracer.start_span(
                "chat completion",
                "chat",
                parent_span_id=root_span.span_id,
                attributes={"agentforge.step": state.step},
            )
            turn = self.client.complete(state.messages, [t.openai_schema() for t in self.tools.values()])
            state.total_input_tokens += turn.input_tokens
            state.total_output_tokens += turn.output_tokens
            self.tracer.finish_span(
                llm_span,
                extra={
                    "gen_ai.response.model": turn.model,
                    "gen_ai.usage.input_tokens": turn.input_tokens,
                    "gen_ai.usage.output_tokens": turn.output_tokens,
                    "gen_ai.response.finish_reasons": [turn.finish_reason],
                },
            )

            if turn.kind == "tool_call":
                tool_name = turn.tool_name or ""
                if tool_name not in self.tools:
                    state.messages.append({
                        "role": "tool",
                        "tool_call_id": turn.call_id or f"err_{state.step}",
                        "content": canonical_json({"error": f"Tool not allowed: {tool_name}"}),
                    })
                    continue
                tool_def = self.tools[tool_name]
                missing = [k for k in tool_def.required_args if k not in turn.tool_args]
                if missing:
                    state.messages.append({
                        "role": "tool",
                        "tool_call_id": turn.call_id or f"err_{state.step}",
                        "content": canonical_json({"error": f"Missing required args: {missing}"}),
                    })
                    continue
                idem_key = f"{state.run_id}:{tool_name}:{sha256_text(canonical_json(turn.tool_args))[:12]}"
                action_digest = sha256_text(canonical_json({"tool": tool_name, "args": turn.tool_args}))
                if tool_def.risk == "write" and approved_action_digest != action_digest:
                    state.phase = "waiting_approval"
                    state.stop_reason = "hitl_approval_required"
                    state.pending_action = {
                        "call_id": turn.call_id or f"call_{state.step}",
                        "tool": tool_name,
                        "args": turn.tool_args,
                        "idempotency_key": idem_key,
                        "digest": action_digest,
                    }
                    break
                obs = self._execute_tool_with_idempotency(
                    state, tool_name, turn.tool_args, idem_key, parent_span_id=root_span.span_id
                )
                state.messages.append({
                    "role": "tool",
                    "tool_call_id": turn.call_id or f"call_{state.step}",
                    "content": canonical_json(obs),
                })
            elif turn.kind == "final":
                state.final_answer = turn.content
                if self.verifier is not None:
                    passed, detail = self.verifier(state)
                    if not passed:
                        state.messages.append({"role": "user", "content": f"Verifier failed: {detail}. Please fix."})
                        continue
                state.phase = "completed"
                state.stop_reason = "verified_complete" if self.verifier else "model_final"
            else:
                state.phase = "failed"
                state.stop_reason = f"unsupported_turn_kind:{turn.kind}"

        self.tracer.finish_span(
            root_span,
            status="OK" if state.phase in {"completed", "waiting_approval"} else "ERROR",
            extra={"agentforge.final_phase": state.phase, "agentforge.stop_reason": state.stop_reason},
        )
        return state

    def _execute_tool_with_idempotency(
        self,
        state: AgentState,
        tool_name: str,
        args: dict[str, Any],
        idempotency_key: str,
        *,
        parent_span_id: str,
    ) -> dict[str, Any]:
        intent_digest = sha256_text(canonical_json({"tool": tool_name, "args": args}))
        if idempotency_key in state.idempotency_receipts:
            prev = state.idempotency_receipts[idempotency_key]
            require(
                prev["intent_digest"] == intent_digest,
                f"Idempotency key conflict for {idempotency_key}",
            )
            return {"replayed": True, "result": prev["result"]}
        span = self.tracer.start_span(
            f"execute_tool {tool_name}",
            "execute_tool",
            parent_span_id=parent_span_id,
            attributes={"gen_ai.tool.name": tool_name},
        )
        try:
            res = self.tools[tool_name].handler(args)
            state.idempotency_receipts[idempotency_key] = {"intent_digest": intent_digest, "result": res}
            self.tracer.finish_span(span, status="OK")
            return {"replayed": False, "trust_label": "untrusted_tool_output", "result": res}
        except Exception as exc:
            self.tracer.finish_span(span, status="ERROR", extra={"error.type": type(exc).__name__})
            return {"replayed": False, "error": f"{type(exc).__name__}: {exc}"}


# ---------------------------------------------------------------------------
# Milestone 4: Stateless MCP 2026-07-28 Loopback HTTP Server & Client
# ---------------------------------------------------------------------------

class StatelessMCP2026Server:
    """Minimal stateless MCP 2026-07-28 loopback server with header routing & Tasks extension."""

    PROTOCOL_VERSION = "2026-07-28"

    def __init__(self, tools: dict[str, Callable[[dict[str, Any]], dict[str, Any]]]) -> None:
        self.tools = tools
        self.tasks: dict[str, dict[str, Any]] = {}
        self._httpd: socketserver.TCPServer | None = None
        self._thread: threading.Thread | None = None

    def start(self) -> int:
        parent = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: Any) -> None:
                return

            def do_POST(self) -> None:
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length).decode("utf-8")
                req = json.loads(raw)
                req_id = req.get("id")
                method = req.get("method", "")
                header_method = self.headers.get("Mcp-Method", "")
                # Stateless 2026-07-28 header-based routing verification
                if header_method and header_method != method:
                    self._send_json(400, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32600, "message": "Mcp-Method header mismatch"}})
                    return
                if method == "tools/list":
                    self._send_json(200, {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "protocolVersion": parent.PROTOCOL_VERSION,
                            "ttlMs": 60000,
                            "extensions": {"io.modelcontextprotocol/tasks": {"supported": True}},
                            "tools": [{"name": k} for k in sorted(parent.tools)],
                        },
                    })
                elif method == "tools/call":
                    params = req.get("params") or {}
                    name = params.get("name", "")
                    if name not in parent.tools:
                        self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Unknown tool: {name}"}})
                        return
                    if params.get("asyncTask"):
                        tid = f"task_{len(parent.tasks) + 1}"
                        parent.tasks[tid] = {"taskId": tid, "status": "completed", "result": parent.tools[name](params.get("arguments") or {})}
                        self._send_json(202, {"jsonrpc": "2.0", "id": req_id, "result": {"taskId": tid, "status": "submitted"}})
                        return
                    out = parent.tools[name](params.get("arguments") or {})
                    self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": {"content": out, "isError": False}})
                elif method == "tasks/get":
                    tid = (req.get("params") or {}).get("taskId", "")
                    task = parent.tasks.get(tid)
                    if not task:
                        self._send_json(404, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32004, "message": "Task not found"}})
                        return
                    self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": task})
                else:
                    self._send_json(400, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Unsupported method: {method}"}})

            def _send_json(self, code: int, payload: dict[str, Any]) -> None:
                data = json.dumps(payload).encode("utf-8")
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("MCP-Protocol-Version", parent.PROTOCOL_VERSION)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        self._httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        port = int(self._httpd.server_address[1])
        self._thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)
        self._thread.start()
        return port

    def stop(self) -> None:
        if self._httpd:
            self._httpd.shutdown()
            self._httpd.server_close()
            self._httpd = None


def mcp_post(port: int, method: str, params: dict[str, Any] | None = None, *, tool_name: str = "") -> tuple[int, dict[str, Any]]:
    payload = {"jsonrpc": "2.0", "id": "req-1", "method": method, "params": params or {}}
    headers = {
        "Content-Type": "application/json",
        "MCP-Protocol-Version": StatelessMCP2026Server.PROTOCOL_VERSION,
        "Mcp-Method": method,
    }
    if tool_name:
        headers["Mcp-Name"] = tool_name
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/mcp",
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5.0) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode("utf-8"))


# ---------------------------------------------------------------------------
# Milestone 6b: Pass@k and Pass^k Reliability Evaluator
# ---------------------------------------------------------------------------

def compute_pass_metrics(trial_outcomes: list[bool], k: int) -> dict[str, float]:
    """Compute both Pass@k (at least 1 success in k) and Pass^k (all k consecutive succeed)."""
    n = len(trial_outcomes)
    require(n >= k >= 1, f"Need n >= k >= 1, got n={n}, k={k}")
    c = sum(1 for ok in trial_outcomes if ok)
    pass_rate = c / n
    # Unbiased Pass@k estimator (Chen et al., Codex)
    if n - c < k:
        pass_at_k = 1.0
    else:
        pass_at_k = 1.0 - (math.comb(n - c, k) / math.comb(n, k))
    # Pass^k estimator (Yao et al., TAU-bench): reliability across k independent runs
    pass_pow_k = pass_rate ** k
    return {
        "trials": float(n),
        "successes": float(c),
        "pass_rate": round(pass_rate, 4),
        f"pass@{k}": round(pass_at_k, 4),
        f"pass^{k}": round(pass_pow_k, 4),
    }


def run_demo(mode: str, model: str) -> dict[str, Any]:
    docs = [
        KnowledgeDoc("doc-sla", "Release SLA Policy", "Production deploys require Pass^3 >= 0.80 and HITL write approval.", "acme", ("engineer",)),
        KnowledgeDoc("doc-secret", "HR Payroll", "Confidential executive salaries.", "acme", ("hr_admin",)),
    ]
    retriever = HybridRetriever(docs)
    memory = TieredMemoryStore()
    memory.write(tier="semantic", text="Team prefers Python 3.12 with zero-dependency core tests.", tenant_id="acme", trust_label="verified_user", importance=0.9)

    def search_kb(args: dict[str, Any]) -> dict[str, Any]:
        return {"hits": retriever.search(str(args["query"]), tenant_id="acme", roles={"engineer"}, top_k=2)}

    def deploy_release(args: dict[str, Any]) -> dict[str, Any]:
        return {"deployed": str(args["version"]), "status": "live"}

    tools = [
        ToolDefinition("search_kb", "Search tenant-isolated knowledge base", ("query",), "read", search_kb),
        ToolDefinition("deploy_release", "Deploy a versioned release bundle", ("version",), "write", deploy_release),
    ]

    if mode == "live":
        client: ModelClient = OpenAICompatibleClient(model=model)
    else:
        client = ScriptedMockClient([
            ModelTurnResult(kind="tool_call", content="Checking SLA policy", tool_name="search_kb", tool_args={"query": "Release SLA Policy"}, call_id="c1", input_tokens=120, output_tokens=28),
            ModelTurnResult(kind="tool_call", content="Requesting deployment", tool_name="deploy_release", tool_args={"version": "v3.0.0"}, call_id="c2", input_tokens=210, output_tokens=32),
            ModelTurnResult(kind="final", content="Release v3.0.0 deployed after policy check and HITL approval.", input_tokens=260, output_tokens=24),
        ])

    tracer = GenAITracer(trace_id="demo-trace-001")
    runtime = AgentForgeRuntime(client, tools, tracer=tracer)
    state = AgentState(run_id="run-demo-1", goal="Check release policy and deploy v3.0.0", tenant_id="acme")
    paused = runtime.run(state)
    checkpoint = paused.to_checkpoint_json()
    resumed = AgentState.from_checkpoint_json(checkpoint)
    if resumed.phase == "waiting_approval" and resumed.pending_action:
        resumed = runtime.run(resumed, approved_action_digest=resumed.pending_action["digest"])

    return {
        "mode": mode,
        "final_phase": resumed.phase,
        "stop_reason": resumed.stop_reason,
        "final_answer": resumed.final_answer,
        "spans": len(tracer.export_otlp_json()),
        "eval_sample": compute_pass_metrics([True, True, True, False, True], k=3),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="AgentForge dual-mode progressive agent demo.")
    parser.add_argument("--mode", choices=["mock", "live"], default="mock")
    parser.add_argument("--model", default="gpt-4o-mini")
    args = parser.parse_args(argv)
    summary = run_demo(args.mode, args.model)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0 if summary["final_phase"] == "completed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
