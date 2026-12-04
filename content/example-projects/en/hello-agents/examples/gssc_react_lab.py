#!/usr/bin/env python3
"""Independent dual-mode companion lab for studying GSSC context engineering,
cognitive memory recall, and classic Agent loops (ReAct, Plan-and-Solve, Reflection).

Copyright & Licensing Notice:
This module is 100% independently authored for educational study alongside
Datawhale's `hello-agents` curriculum (CC BY-NC-SA 4.0). It contains zero copied
code from upstream repositories and relies strictly on the Python 3.11+ stdlib.
"""

from __future__ import annotations

import argparse
import ast
from dataclasses import dataclass, field
import json
import math
import operator
import os
import re
import sys
import time
from typing import Any, Callable, Protocol
import urllib.error
import urllib.request


# ---------------------------------------------------------------------------
# 1. Core Data Contracts & Exceptions
# ---------------------------------------------------------------------------


class MissingAPIKeyError(RuntimeError):
    """Raised when live mode is requested without a configured API key."""


class LiveModelTransportError(RuntimeError):
    """Raised when the live HTTP endpoint returns an error or malformed payload."""


@dataclass(frozen=True)
class Message:
    """Normalized conversation turn passed inside the agent runtime."""

    role: str
    content: str
    priority: int = 2
    step: int = 0
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class ToolSpec:
    """Declarative Agent-Computer Interface (ACI) contract for a single tool."""

    name: str
    description: str
    parameters_schema: dict[str, Any]
    handler: Callable[[dict[str, Any]], str]
    read_only: bool = True


@dataclass(frozen=True)
class ToolCall:
    """Structured tool invocation requested by a model policy."""

    call_id: str
    name: str
    raw_arguments: str


@dataclass(frozen=True)
class ToolResult:
    """Structured observation returned to the model after tool execution."""

    call_id: str
    name: str
    ok: bool
    output: str
    error: str = ""

    def to_observation_text(self) -> str:
        if self.ok:
            return f"[tool:{self.name} ok=true] {self.output}"
        return f"[tool:{self.name} ok=false error={self.error}]"


@dataclass(frozen=True)
class ModelTurnResponse:
    """Normalized model turn returned by either the mock policy or a live API."""

    thought: str
    tool_calls: tuple[ToolCall, ...] = ()
    final_answer: str | None = None
    plan: tuple[str, ...] = ()
    raw_content: str = ""


@dataclass(frozen=True)
class MemoryItem:
    """Single item stored in working, episodic, or semantic memory."""

    memory_id: str
    tier: str  # "working" | "episodic" | "semantic"
    content: str
    tags: tuple[str, ...] = ()
    importance: float = 0.5
    created_step: int = 0
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class ContextBlock:
    """Unit of candidate context processed by the GSSC pipeline."""

    block_id: str
    section: str  # "system" | "memory" | "history" | "working" | "goal"
    priority: int  # 0 = pinned system, 1 = pinned goal, 2 = recent working, 3 = memory, 4 = old history
    text: str
    estimated_tokens: int
    score: float = 1.0
    compressed: bool = False


@dataclass(frozen=True)
class ContextBundle:
    """Final token-budgeted context package emitted by GSSCContextBuilder."""

    messages: list[dict[str, str]]
    blocks: list[ContextBlock]
    total_tokens: int
    budget_tokens: int
    effective_budget: int
    dropped_block_ids: tuple[str, ...]
    compressed_block_ids: tuple[str, ...]


@dataclass(frozen=True)
class AgentTraceStep:
    """Observable execution trace step for debugging and evaluation."""

    step: int
    phase: str
    thought: str
    action: str | None
    observation: str | None
    context_tokens: int
    dropped_blocks: int
    compressed_blocks: int


@dataclass(frozen=True)
class AgentRunResult:
    """Complete execution artifact returned by DualModeAgent.run()."""

    mode: str
    pattern: str
    goal: str
    final_answer: str
    succeeded: bool
    stop_reason: str
    steps: list[AgentTraceStep]
    reflection_attempts: int
    last_context_bundle: ContextBundle | None

    def to_summary_dict(self) -> dict[str, Any]:
        return {
            "mode": self.mode,
            "pattern": self.pattern,
            "goal": self.goal,
            "succeeded": self.succeeded,
            "stop_reason": self.stop_reason,
            "final_answer": self.final_answer,
            "step_count": len(self.steps),
            "reflection_attempts": self.reflection_attempts,
            "last_context": (
                {
                    "total_tokens": self.last_context_bundle.total_tokens,
                    "budget_tokens": self.last_context_bundle.budget_tokens,
                    "effective_budget": self.last_context_bundle.effective_budget,
                    "dropped_count": len(self.last_context_bundle.dropped_block_ids),
                    "compressed_count": len(self.last_context_bundle.compressed_block_ids),
                }
                if self.last_context_bundle is not None
                else None
            ),
            "steps": [
                {
                    "step": item.step,
                    "phase": item.phase,
                    "thought": item.thought,
                    "action": item.action,
                    "observation": item.observation,
                    "context_tokens": item.context_tokens,
                    "dropped_blocks": item.dropped_blocks,
                    "compressed_blocks": item.compressed_blocks,
                }
                for item in self.steps
            ],
        }


# ---------------------------------------------------------------------------
# 2. Deterministic Token Estimator (Zero-Dependency)
# ---------------------------------------------------------------------------

_WORD_OR_CJK_RE = re.compile(r"[\u4e00-\u9fff]|[A-Za-z0-9_]+|[^\sA-Za-z0-9_\u4e00-\u9fff]")


def estimate_tokens(text: str) -> int:
    """Estimate token count deterministically without third-party tokenizers.

    English words and punctuation count ~1.25 tokens per lexical piece; CJK
    characters count ~1.5 tokens to stay conservative under strict budgets.
    """
    if not text:
        return 0
    total = 0.0
    for match in _WORD_OR_CJK_RE.finditer(text):
        token = match.group(0)
        if "\u4e00" <= token <= "\u9fff":
            total += 1.5
        elif len(token) > 10:
            total += math.ceil(len(token) / 4.0)
        else:
            total += 1.0
    return max(1, int(math.ceil(total)))


def _tokenize_for_matching(text: str) -> set[str]:
    lowered = text.lower()
    latin = set(re.findall(r"[a-z0-9_]+", lowered))
    cjk = set(re.findall(r"[\u4e00-\u9fff]", lowered))
    return latin | cjk


# ---------------------------------------------------------------------------
# 3. Safe Built-In Tools & ToolRegistry
# ---------------------------------------------------------------------------

_ALLOWED_BINOPS: dict[type[ast.operator], Callable[[float, float], float]] = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}

_ALLOWED_UNARYOPS: dict[type[ast.unaryop], Callable[[float], float]] = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def safe_calculate(expression: str) -> str:
    """Safely evaluate basic arithmetic expressions via AST inspection."""
    stripped = expression.strip()
    if not stripped or len(stripped) > 120:
        raise ValueError("Expression must be non-empty and at most 120 characters.")
    try:
        parsed = ast.parse(stripped, mode="eval")
    except SyntaxError as exc:
        raise ValueError(f"Invalid arithmetic syntax: {exc.msg}") from exc

    def _eval(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return float(node.value)
        if isinstance(node, ast.UnaryOp) and type(node.op) in _ALLOWED_UNARYOPS:
            return _ALLOWED_UNARYOPS[type(node.op)](_eval(node.operand))
        if isinstance(node, ast.BinOp) and type(node.op) in _ALLOWED_BINOPS:
            left = _eval(node.left)
            right = _eval(node.right)
            if isinstance(node.op, ast.Pow) and abs(right) > 12:
                raise ValueError("Exponent exceeds safe limit (12).")
            if isinstance(node.op, (ast.Div, ast.FloorDiv, ast.Mod)) and right == 0:
                raise ValueError("Division by zero is not allowed.")
            return _ALLOWED_BINOPS[type(node.op)](left, right)
        raise ValueError(f"Unsupported syntax node: {type(node).__name__}")

    value = _eval(parsed)
    if math.isfinite(value) and value.is_integer():
        return str(int(value))
    return f"{value:.4f}".rstrip("0").rstrip(".")


_OFFLINE_CORPUS: tuple[dict[str, Any], ...] = (
    {
        "id": "doc-gssc",
        "title": "GSSC Context Pipeline",
        "tags": ("gssc", "context", "budget", "compress", "gather", "select", "structure"),
        "snippet": (
            "GSSC runs four deterministic stages: Gather candidate sources, "
            "Select highest-priority relevant blocks, Structure them with a stable prefix "
            "for KV-cache reuse, and Compress oversized blocks to stay inside token budgets."
        ),
    },
    {
        "id": "doc-kyoto-rail",
        "title": "Kyoto 3-Day Transit & Hotel Estimate",
        "tags": ("kyoto", "travel", "hotel", "budget", "rail", "itinerary"),
        "snippet": (
            "Mid-range Kyoto hotel averages 160 USD/night (2 nights = 320 USD). "
            "ICOCA + Shinkansen round-trip estimate is 190 USD. Daily meals/entries average 70 USD/day."
        ),
    },
    {
        "id": "doc-react-reflection",
        "title": "ReAct vs Plan-and-Solve vs Reflection",
        "tags": ("react", "plan", "reflection", "paradigm", "agent", "loop"),
        "snippet": (
            "ReAct interleaves reasoning and tool observation dynamically; Plan-and-Solve decomposes "
            "complex multi-step tasks upfront; Reflection critiques and revises outputs within a bounded retry cap."
        ),
    },
    {
        "id": "doc-protocols",
        "title": "MCP, A2A, and ANP Interoperability",
        "tags": ("mcp", "a2a", "anp", "protocol", "tool", "multi-agent"),
        "snippet": (
            "MCP standardizes Agent-to-Tool/Resource connections via JSON-RPC; A2A coordinates "
            "peer-to-peer Agent task handoffs via Agent Cards; ANP explores decentralized identity discovery."
        ),
    },
)

_OFFLINE_WEATHER: dict[str, str] = {
    "kyoto": "Kyoto: 19C, light breeze, 15% rain chance (ideal for walking outdoor temples).",
    "tokyo": "Tokyo: 21C, partly cloudy, 20% rain chance.",
    "hangzhou": "Hangzhou: 22C, clear skies, 10% rain chance.",
    "seattle": "Seattle: 14C, light drizzle, 65% rain chance (pack a waterproof layer).",
}


def offline_search_knowledge(query: str, max_results: int = 2) -> str:
    """Deterministic local knowledge search for offline companion labs."""
    query_tokens = _tokenize_for_matching(query)
    scored: list[tuple[int, dict[str, Any]]] = []
    for doc in _OFFLINE_CORPUS:
        doc_tokens = _tokenize_for_matching(doc["title"] + " " + doc["snippet"]) | set(doc["tags"])
        overlap = len(query_tokens & doc_tokens)
        if overlap > 0:
            scored.append((overlap, doc))
    scored.sort(key=lambda item: (-item[0], item[1]["id"]))
    top = [doc for _, doc in scored[: max(1, max_results)]]
    if not top:
        return "No matching records found in offline corpus."
    return " | ".join(f"{doc['title']}: {doc['snippet']}" for doc in top)


def offline_fetch_weather(city: str) -> str:
    """Deterministic weather fixture for travel planning scenarios."""
    key = city.strip().lower()
    if key in _OFFLINE_WEATHER:
        return _OFFLINE_WEATHER[key]
    return f"Weather unavailable for '{city}'. Known offline cities: {', '.join(sorted(_OFFLINE_WEATHER))}."


_JSON_TYPE_VALIDATORS: dict[str, Callable[[Any], bool]] = {
    "string": lambda v: isinstance(v, str),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "boolean": lambda v: isinstance(v, bool),
    "array": lambda v: isinstance(v, list),
    "object": lambda v: isinstance(v, dict),
}


class ToolRegistry:
    """Centralized tool registration, schema validation, and fail-closed execution."""

    def __init__(self) -> None:
        self._specs: dict[str, ToolSpec] = {}

    def register(self, spec: ToolSpec, *, overwrite: bool = False) -> None:
        if not spec.name or not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]*", spec.name):
            raise ValueError(f"Invalid tool name: {spec.name!r}")
        if not callable(spec.handler):
            raise TypeError(f"Tool handler for {spec.name!r} must be callable.")
        if spec.name in self._specs and not overwrite:
            raise ValueError(f"Tool {spec.name!r} is already registered.")
        self._specs[spec.name] = spec

    def get(self, name: str) -> ToolSpec | None:
        return self._specs.get(name)

    def list_specs(self) -> list[ToolSpec]:
        return [self._specs[name] for name in sorted(self._specs)]

    def tool_summary_text(self) -> str:
        lines = ["Available tools:"]
        for spec in self.list_specs():
            required = spec.parameters_schema.get("required", [])
            lines.append(f"- {spec.name}({', '.join(required)}): {spec.description}")
        return "\n".join(lines)

    def openai_tool_schemas(self) -> list[dict[str, Any]]:
        return [
            {
                "type": "function",
                "function": {
                    "name": spec.name,
                    "description": spec.description,
                    "parameters": spec.parameters_schema,
                },
            }
            for spec in self.list_specs()
        ]

    def validate_arguments(self, spec: ToolSpec, arguments: Any) -> str | None:
        if not isinstance(arguments, dict):
            return "Arguments payload must decode to a JSON object."
        schema = spec.parameters_schema
        required = schema.get("required", [])
        properties = schema.get("properties", {})
        for field_name in required:
            if field_name not in arguments:
                return f"Missing required parameter '{field_name}'."
        for key, value in arguments.items():
            if key not in properties:
                if schema.get("additionalProperties", True) is False:
                    return f"Unexpected parameter '{key}'."
                continue
            expected_type = properties[key].get("type")
            validator = _JSON_TYPE_VALIDATORS.get(expected_type)
            if validator is not None and not validator(value):
                return f"Parameter '{key}' expected type '{expected_type}'."
        return None

    def execute_call(self, call: ToolCall) -> ToolResult:
        """Parse raw JSON arguments, validate schema, and isolate handler errors."""
        spec = self.get(call.name)
        if spec is None:
            return ToolResult(
                call_id=call.call_id,
                name=call.name,
                ok=False,
                output="",
                error=f"Unknown tool '{call.name}'. Registered tools: {', '.join(sorted(self._specs))}.",
            )
        try:
            parsed = json.loads(call.raw_arguments)
        except json.JSONDecodeError as exc:
            return ToolResult(
                call_id=call.call_id,
                name=call.name,
                ok=False,
                output="",
                error=f"Malformed JSON arguments at pos {exc.pos}: {exc.msg}. Provide valid JSON object.",
            )
        validation_error = self.validate_arguments(spec, parsed)
        if validation_error is not None:
            return ToolResult(
                call_id=call.call_id,
                name=call.name,
                ok=False,
                output="",
                error=validation_error,
            )
        try:
            output = str(spec.handler(parsed))
        except Exception as exc:  # noqa: BLE001 - intentional fail-closed tool isolation
            return ToolResult(
                call_id=call.call_id,
                name=call.name,
                ok=False,
                output="",
                error=f"Tool execution failed ({type(exc).__name__}): {exc}",
            )
        return ToolResult(call_id=call.call_id, name=call.name, ok=True, output=output)


def build_default_tool_registry() -> ToolRegistry:
    """Create a deterministic read-only tool registry for companion labs."""
    registry = ToolRegistry()
    registry.register(
        ToolSpec(
            name="search_knowledge",
            description="Search the local curated knowledge corpus for travel, GSSC, and agent patterns.",
            parameters_schema={
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search query keywords."},
                    "max_results": {"type": "integer", "description": "Max snippets to return."},
                },
                "required": ["query"],
                "additionalProperties": False,
            },
            handler=lambda args: offline_search_knowledge(
                query=args["query"],
                max_results=args.get("max_results", 2),
            ),
        )
    )
    registry.register(
        ToolSpec(
            name="calculate",
            description="Evaluate a safe arithmetic expression (e.g. '320 + 190 + 70 * 3').",
            parameters_schema={
                "type": "object",
                "properties": {
                    "expression": {"type": "string", "description": "Arithmetic expression."},
                },
                "required": ["expression"],
                "additionalProperties": False,
            },
            handler=lambda args: safe_calculate(args["expression"]),
        )
    )
    registry.register(
        ToolSpec(
            name="fetch_weather",
            description="Look up deterministic weather summary for a destination city.",
            parameters_schema={
                "type": "object",
                "properties": {
                    "city": {"type": "string", "description": "City name, e.g. Kyoto."},
                },
                "required": ["city"],
                "additionalProperties": False,
            },
            handler=lambda args: offline_fetch_weather(args["city"]),
        )
    )
    return registry


# ---------------------------------------------------------------------------
# 4. Multi-Tier Cognitive Memory Store
# ---------------------------------------------------------------------------


class MemoryStore:
    """Cognitive-inspired memory store separating working, episodic, and semantic tiers."""

    VALID_TIERS = ("working", "episodic", "semantic")

    def __init__(self, max_working_items: int = 8) -> None:
        if max_working_items < 1:
            raise ValueError("max_working_items must be >= 1.")
        self._max_working_items = max_working_items
        self._items: list[MemoryItem] = []
        self._counter = 0

    def add_memory(
        self,
        tier: str,
        content: str,
        *,
        tags: tuple[str, ...] = (),
        importance: float = 0.5,
        step: int = 0,
        metadata: dict[str, Any] | None = None,
    ) -> MemoryItem:
        if tier not in self.VALID_TIERS:
            raise ValueError(f"Unsupported memory tier: {tier!r}")
        clamped_importance = max(0.0, min(1.0, float(importance)))
        self._counter += 1
        item = MemoryItem(
            memory_id=f"mem-{tier[:3]}-{self._counter:04d}",
            tier=tier,
            content=content.strip(),
            tags=tuple(tag.lower() for tag in tags),
            importance=clamped_importance,
            created_step=step,
            metadata=dict(metadata or {}),
        )
        self._items.append(item)
        if tier == "working":
            working_items = [entry for entry in self._items if entry.tier == "working"]
            if len(working_items) > self._max_working_items:
                drop_id = working_items[0].memory_id
                self._items = [entry for entry in self._items if entry.memory_id != drop_id]
        return item

    def list_by_tier(self, tier: str) -> list[MemoryItem]:
        return [item for item in self._items if item.tier == tier]

    def recall(
        self,
        query: str,
        *,
        top_k: int = 3,
        tiers: tuple[str, ...] = ("episodic", "semantic"),
        current_step: int | None = None,
    ) -> list[tuple[float, MemoryItem]]:
        """Score memories using weighted relevance + importance + recency decay."""
        query_tokens = _tokenize_for_matching(query)
        candidates = [item for item in self._items if item.tier in tiers]
        if not candidates:
            return []
        ref_step = current_step if current_step is not None else max(item.created_step for item in candidates)
        scored: list[tuple[float, MemoryItem]] = []
        for item in candidates:
            item_tokens = _tokenize_for_matching(item.content) | set(item.tags)
            overlap = len(query_tokens & item_tokens)
            relevance = overlap / max(1, len(query_tokens)) if query_tokens else 0.0
            age = max(0, ref_step - item.created_step)
            recency = math.exp(-0.15 * age)
            tier_bonus = 0.08 if item.tier == "semantic" else 0.0
            score = round(0.55 * relevance + 0.25 * item.importance + 0.20 * recency + tier_bonus, 6)
            if overlap > 0 or item.importance >= 0.85:
                scored.append((score, item))
        scored.sort(key=lambda pair: (-pair[0], -pair[1].created_step, pair[1].memory_id))
        return scored[: max(0, top_k)]

    def consolidate_to_semantic(
        self,
        summary: str,
        *,
        tags: tuple[str, ...] = (),
        importance: float = 0.85,
        step: int = 0,
        source_ids: tuple[str, ...] = (),
    ) -> MemoryItem:
        """Promote synthesized episodic lessons into durable semantic memory."""
        return self.add_memory(
            "semantic",
            summary,
            tags=tags,
            importance=importance,
            step=step,
            metadata={"consolidated_from": list(source_ids)},
        )


# ---------------------------------------------------------------------------
# 5. GSSC Context Engineering Pipeline (Gather -> Select -> Structure -> Compress)
# ---------------------------------------------------------------------------


def _compress_text_to_tokens(text: str, max_tokens: int) -> tuple[str, bool]:
    """Deterministically compress text preserving structured prefixes + head/tail inside max_tokens."""
    if estimate_tokens(text) <= max_tokens:
        return text, False
    if max_tokens <= 6:
        words = text.split()
        clipped = " ".join(words[: max(1, max_tokens - 1)]) if words else text[: max(1, max_tokens * 2)]
        return clipped.strip(), True

    marker = " ...[compressed]... "
    marker_tokens = estimate_tokens(marker)
    allowed_body = max(2, max_tokens - marker_tokens)

    # Preserve leading structured tag prefix (e.g. "Step 1 Observation: [tool:name ok=true]") when possible.
    header = ""
    body = text
    bracket_end = text.find("]")
    if 0 <= bracket_end < 80:
        candidate_header = text[: bracket_end + 1].strip()
        if estimate_tokens(candidate_header) <= max(4, allowed_body - 4):
            header = candidate_header + " "
            body = text[bracket_end + 1 :].strip()

    remaining_tokens = max(2, max_tokens - estimate_tokens(header) - marker_tokens)
    if not body:
        return header.strip(), True

    low = 2
    high = len(body)
    best = header + body[:2] + marker.rstrip()
    while low <= high:
        mid = (low + high) // 2
        head_len = max(1, int(mid * 0.65))
        tail_len = max(1, mid - head_len)
        candidate = header + body[:head_len].rstrip() + marker + body[-tail_len:].lstrip()
        if estimate_tokens(candidate) <= max_tokens:
            best = candidate
            low = mid + 1
        else:
            high = mid - 1
    if estimate_tokens(best) > max_tokens:
        pieces = body.split()
        best = (header + " ".join(pieces[: max(1, remaining_tokens)])).strip()
    return best, True


class GSSCContextBuilder:
    """Implements Gather -> Select -> Structure -> Compress under a strict token budget."""

    def __init__(
        self,
        token_budget: int = 600,
        reserved_output_tokens: int = 120,
        max_memory_items: int = 3,
    ) -> None:
        if token_budget < 80:
            raise ValueError("token_budget must be at least 80 tokens.")
        if reserved_output_tokens < 0 or reserved_output_tokens >= token_budget - 30:
            raise ValueError("reserved_output_tokens must leave at least 30 tokens for input context.")
        self.token_budget = token_budget
        self.reserved_output_tokens = reserved_output_tokens
        self.max_memory_items = max_memory_items

    @property
    def effective_budget(self) -> int:
        return self.token_budget - self.reserved_output_tokens

    def gather(
        self,
        *,
        system_prompt: str,
        tool_summary: str,
        goal: str,
        history: list[Message],
        working_notes: list[str],
        memory_store: MemoryStore,
        current_step: int,
    ) -> list[ContextBlock]:
        """Stage 1 (Gather): Collect heterogeneous sources into typed candidate blocks."""
        blocks: list[ContextBlock] = []
        pinned_system = f"{system_prompt.strip()}\n\n{tool_summary.strip()}".strip()
        blocks.append(
            ContextBlock(
                block_id="sys-00",
                section="system",
                priority=0,
                text=pinned_system,
                estimated_tokens=estimate_tokens(pinned_system),
                score=10.0,
            )
        )
        goal_text = f"Active Goal: {goal.strip()}"
        blocks.append(
            ContextBlock(
                block_id="goal-00",
                section="goal",
                priority=1,
                text=goal_text,
                estimated_tokens=estimate_tokens(goal_text),
                score=9.0,
            )
        )

        # Recent working observations / scratchpad (newest gets higher score)
        for idx, note in enumerate(working_notes):
            recency_score = 5.0 + (idx + 1) * 0.1
            blocks.append(
                ContextBlock(
                    block_id=f"work-{idx:02d}",
                    section="working",
                    priority=2,
                    text=note.strip(),
                    estimated_tokens=estimate_tokens(note),
                    score=recency_score,
                )
            )

        # Recalled long-term memory (episodic + semantic)
        recalled = memory_store.recall(goal, top_k=self.max_memory_items, current_step=current_step)
        for score, item in recalled:
            mem_text = f"[{item.tier.upper()} #{item.memory_id}] {item.content}"
            blocks.append(
                ContextBlock(
                    block_id=item.memory_id,
                    section="memory",
                    priority=3,
                    text=mem_text,
                    estimated_tokens=estimate_tokens(mem_text),
                    score=score,
                )
            )

        # Historical turns (older turns have lower priority=4)
        for idx, msg in enumerate(history):
            hist_text = f"[{msg.role}] {msg.content}"
            blocks.append(
                ContextBlock(
                    block_id=f"hist-{idx:02d}",
                    section="history",
                    priority=max(3, msg.priority),
                    text=hist_text,
                    estimated_tokens=estimate_tokens(hist_text),
                    score=1.0 + (idx + 1) * 0.05,
                )
            )
        return blocks

    def select(
        self,
        candidates: list[ContextBlock],
    ) -> tuple[list[ContextBlock], list[str], list[str]]:
        """Stage 2 (Select) & Stage 4 (Compress when pinned/high-priority blocks overflow)."""
        budget = self.effective_budget
        # Sort by ascending priority (0 first), then descending score, then stable block_id.
        ordered = sorted(candidates, key=lambda blk: (blk.priority, -blk.score, blk.block_id))

        selected: list[ContextBlock] = []
        dropped_ids: list[str] = []
        compressed_ids: list[str] = []
        used = 0

        # Always process pinned blocks (priority 0 & 1) first, compressing only if strictly required.
        pinned = [blk for blk in ordered if blk.priority <= 1]
        optional = [blk for blk in ordered if blk.priority > 1]

        for idx, blk in enumerate(pinned):
            remaining_pinned = len(pinned) - idx - 1
            reserve_for_next = remaining_pinned * 16
            allowed = max(12, budget - used - reserve_for_next)
            if blk.estimated_tokens <= allowed:
                selected.append(blk)
                used += blk.estimated_tokens
            else:
                new_text, did_compress = _compress_text_to_tokens(blk.text, allowed)
                new_tokens = estimate_tokens(new_text)
                selected.append(
                    ContextBlock(
                        block_id=blk.block_id,
                        section=blk.section,
                        priority=blk.priority,
                        text=new_text,
                        estimated_tokens=new_tokens,
                        score=blk.score,
                        compressed=did_compress,
                    )
                )
                if did_compress:
                    compressed_ids.append(blk.block_id)
                used += new_tokens

        # Select optional blocks greedily; allow compressing high-priority working blocks if tight.
        for blk in optional:
            remaining = budget - used
            if remaining <= 8:
                dropped_ids.append(blk.block_id)
                continue
            if blk.estimated_tokens <= remaining:
                selected.append(blk)
                used += blk.estimated_tokens
            elif blk.priority == 2 and remaining >= 24:
                new_text, did_compress = _compress_text_to_tokens(blk.text, remaining)
                new_tokens = estimate_tokens(new_text)
                if new_tokens <= remaining:
                    selected.append(
                        ContextBlock(
                            block_id=blk.block_id,
                            section=blk.section,
                            priority=blk.priority,
                            text=new_text,
                            estimated_tokens=new_tokens,
                            score=blk.score,
                            compressed=did_compress,
                        )
                    )
                    if did_compress:
                        compressed_ids.append(blk.block_id)
                    used += new_tokens
                else:
                    dropped_ids.append(blk.block_id)
            else:
                dropped_ids.append(blk.block_id)

        return selected, dropped_ids, compressed_ids

    def structure(self, selected: list[ContextBlock]) -> tuple[list[dict[str, str]], list[ContextBlock]]:
        """Stage 3 (Structure): Arrange blocks in KV-cache-friendly deterministic order."""
        section_order = {"system": 0, "memory": 1, "history": 2, "working": 3, "goal": 4}
        ordered = sorted(selected, key=lambda blk: (section_order.get(blk.section, 9), blk.block_id))

        system_blocks = [blk.text for blk in ordered if blk.section == "system"]
        memory_blocks = [blk.text for blk in ordered if blk.section == "memory"]
        history_blocks = [blk.text for blk in ordered if blk.section == "history"]
        working_blocks = [blk.text for blk in ordered if blk.section == "working"]
        goal_blocks = [blk.text for blk in ordered if blk.section == "goal"]

        messages: list[dict[str, str]] = [
            {"role": "system", "content": "\n\n".join(system_blocks)}
        ]

        user_sections: list[str] = []
        if memory_blocks:
            user_sections.append("## Recalled Long-Term Memory\n" + "\n".join(f"- {m}" for m in memory_blocks))
        if history_blocks:
            user_sections.append("## Prior Conversation Context\n" + "\n".join(history_blocks))
        if working_blocks:
            user_sections.append("## Current Trajectory & Tool Observations\n" + "\n".join(working_blocks))
        if goal_blocks:
            user_sections.append("## Task Objective\n" + "\n".join(goal_blocks))

        messages.append({"role": "user", "content": "\n\n".join(user_sections)})
        return messages, ordered

    def build(
        self,
        *,
        system_prompt: str,
        tool_summary: str,
        goal: str,
        history: list[Message],
        working_notes: list[str],
        memory_store: MemoryStore,
        current_step: int,
    ) -> ContextBundle:
        """Execute full Gather -> Select -> Structure -> Compress pipeline."""
        candidates = self.gather(
            system_prompt=system_prompt,
            tool_summary=tool_summary,
            goal=goal,
            history=history,
            working_notes=working_notes,
            memory_store=memory_store,
            current_step=current_step,
        )
        selected, dropped_ids, compressed_ids = self.select(candidates)
        messages, ordered = self.structure(selected)
        total_tokens = sum(blk.estimated_tokens for blk in ordered)
        return ContextBundle(
            messages=messages,
            blocks=ordered,
            total_tokens=total_tokens,
            budget_tokens=self.token_budget,
            effective_budget=self.effective_budget,
            dropped_block_ids=tuple(dropped_ids),
            compressed_block_ids=tuple(compressed_ids),
        )


# ---------------------------------------------------------------------------
# 6. Model Policy Clients (Deterministic Offline Mock + Pure-Stdlib Live API)
# ---------------------------------------------------------------------------


class ModelClient(Protocol):
    mode_name: str

    def complete(
        self,
        *,
        messages: list[dict[str, str]],
        tools: list[dict[str, Any]],
        pattern: str,
        phase: str,
        step: int,
        goal: str,
    ) -> ModelTurnResponse: ...


class MockPolicyClient:
    """100% offline deterministic policy exercising ReAct, Plan-and-Solve, and Reflection."""

    mode_name = "mock"

    def __init__(
        self,
        *,
        simulate_bad_json: bool = False,
        force_infinite_tool_loop: bool = False,
        always_reject_reflection: bool = False,
    ) -> None:
        self.simulate_bad_json = simulate_bad_json
        self.force_infinite_tool_loop = force_infinite_tool_loop
        self.always_reject_reflection = always_reject_reflection
        self._injected_bad_json = False

    def complete(
        self,
        *,
        messages: list[dict[str, str]],
        tools: list[dict[str, Any]],
        pattern: str,
        phase: str,
        step: int,
        goal: str,
    ) -> ModelTurnResponse:
        del tools
        combined_user = "\n".join(msg["content"] for msg in messages if msg["role"] == "user")
        goal_lower = goal.lower()

        if self.force_infinite_tool_loop:
            return ModelTurnResponse(
                thought=f"Loop stress step {step}: querying offline corpus repeatedly.",
                tool_calls=(
                    ToolCall(
                        call_id=f"mock-loop-{step}",
                        name="search_knowledge",
                        raw_arguments=json.dumps({"query": "gssc context"}),
                    ),
                ),
            )

        if pattern == "plan_and_solve":
            return self._plan_and_solve_turn(phase=phase, step=step, goal=goal, combined_user=combined_user)
        if pattern == "reflection":
            return self._reflection_turn(phase=phase, step=step, goal=goal, combined_user=combined_user)
        return self._react_turn(step=step, goal_lower=goal_lower, combined_user=combined_user)

    def _react_turn(self, *, step: int, goal_lower: str, combined_user: str) -> ModelTurnResponse:
        if self.simulate_bad_json and not self._injected_bad_json:
            self._injected_bad_json = True
            return ModelTurnResponse(
                thought="Attempting to call search_knowledge (simulated malformed JSON).",
                tool_calls=(
                    ToolCall(
                        call_id="mock-bad-json-1",
                        name="search_knowledge",
                        raw_arguments="{query: broken_json_without_quotes",
                    ),
                ),
            )

        has_search = "[tool:search_knowledge ok=true]" in combined_user
        has_weather = "[tool:fetch_weather ok=true]" in combined_user
        has_calc = "[tool:calculate ok=true]" in combined_user

        if not has_search:
            query = "kyoto travel budget" if "kyoto" in goal_lower or "travel" in goal_lower else "gssc react protocol"
            return ModelTurnResponse(
                thought="Gather grounded facts from local knowledge corpus before answering.",
                tool_calls=(
                    ToolCall(
                        call_id=f"mock-search-{step}",
                        name="search_knowledge",
                        raw_arguments=json.dumps({"query": query, "max_results": 2}),
                    ),
                ),
            )

        if ("kyoto" in goal_lower or "travel" in goal_lower) and not has_weather:
            return ModelTurnResponse(
                thought="Check destination weather so itinerary recommendations match outdoor conditions.",
                tool_calls=(
                    ToolCall(
                        call_id=f"mock-weather-{step}",
                        name="fetch_weather",
                        raw_arguments=json.dumps({"city": "Kyoto"}),
                    ),
                ),
            )

        if not has_calc:
            expr = "320 + 190 + 70 * 3" if ("kyoto" in goal_lower or "travel" in goal_lower) else "600 - 120"
            return ModelTurnResponse(
                thought="Use deterministic calculator tool to avoid mental-math errors.",
                tool_calls=(
                    ToolCall(
                        call_id=f"mock-calc-{step}",
                        name="calculate",
                        raw_arguments=json.dumps({"expression": expr}),
                    ),
                ),
            )

        if "kyoto" in goal_lower or "travel" in goal_lower:
            return ModelTurnResponse(
                thought="All travel evidence (lodging/rail, weather, exact budget arithmetic) is verified.",
                final_answer=(
                    "Kyoto 3-Day Plan (Mock Verified): Estimated total is 720 USD "
                    "(2 hotel nights = 320 USD, rail/transit = 190 USD, 3 days meals/entries = 210 USD). "
                    "Weather is 19C with 15% rain chance, suitable for outdoor walking temples."
                ),
            )
        return ModelTurnResponse(
            thought="Retrieved GSSC/Agent evidence and verified effective budget arithmetic.",
            final_answer=(
                "Architecture Summary (Mock Verified): GSSC enforces Gather -> Select -> Structure -> Compress "
                "within an effective input budget of 480 tokens (600 total - 120 reserved output), "
                "preventing silent context overflow during multi-step ReAct execution."
            ),
        )

    def _plan_and_solve_turn(
        self,
        *,
        phase: str,
        step: int,
        goal: str,
        combined_user: str,
    ) -> ModelTurnResponse:
        if phase == "plan":
            return ModelTurnResponse(
                thought="Decompose the objective into 3 explicit, verifiable sub-steps.",
                plan=(
                    "Step 1: Retrieve baseline facts from knowledge corpus.",
                    "Step 2: Fetch destination weather conditions for outdoor feasibility.",
                    "Step 3: Compute exact budget arithmetic and synthesize grounded answer.",
                ),
            )
        if phase == "execute":
            if step == 1:
                return ModelTurnResponse(
                    thought="Executing Plan Step 1: retrieve Kyoto hotel and transit rates.",
                    tool_calls=(
                        ToolCall(
                            call_id="plan-step-1",
                            name="search_knowledge",
                            raw_arguments=json.dumps({"query": "kyoto travel hotel rail", "max_results": 2}),
                        ),
                    ),
                )
            if step == 2:
                return ModelTurnResponse(
                    thought="Executing Plan Step 2: check Kyoto weather.",
                    tool_calls=(
                        ToolCall(
                            call_id="plan-step-2",
                            name="fetch_weather",
                            raw_arguments=json.dumps({"city": "Kyoto"}),
                        ),
                    ),
                )
            return ModelTurnResponse(
                thought="Executing Plan Step 3: calculate exact 3-day total.",
                tool_calls=(
                    ToolCall(
                        call_id="plan-step-3",
                        name="calculate",
                        raw_arguments=json.dumps({"expression": "320 + 190 + 70 * 3"}),
                    ),
                ),
            )
        return ModelTurnResponse(
            thought=f"Synthesizing all completed plan steps for goal: {goal}",
            final_answer=(
                "Plan-and-Solve Synthesis (Mock Verified): Completed 3 planned steps -> "
                "Kyoto 3-day budget totals 720 USD under mild 19C weather (15% rain chance)."
            ),
        )

    def _reflection_turn(
        self,
        *,
        phase: str,
        step: int,
        goal: str,
        combined_user: str,
    ) -> ModelTurnResponse:
        if phase == "draft":
            if step == 1:
                return ModelTurnResponse(
                    thought="Producing initial draft before critique.",
                    final_answer="Initial Draft: Kyoto trip costs roughly 700 USD and weather is usually pleasant.",
                )
            return ModelTurnResponse(
                thought="Revising draft to include exact itemized arithmetic (720 USD) and weather data (19C, 15% rain).",
                final_answer=(
                    "Revised Answer (Reflection Verified): Exact 3-day Kyoto budget is 720 USD "
                    "(320 hotel + 190 rail + 210 meals/entries), with forecast 19C and 15% rain chance."
                ),
            )
        # phase == "critique"
        if self.always_reject_reflection:
            return ModelTurnResponse(
                thought="Critic intentionally rejects to exercise bounded reflection retry cap.",
                final_answer="REVISE: Missing additional contingency margin.",
            )
        if "720 USD" in combined_user and "19C" in combined_user:
            return ModelTurnResponse(
                thought="Draft satisfies precision, arithmetic grounding, and weather constraints.",
                final_answer="APPROVED: All numeric and weather facts are grounded.",
            )
        return ModelTurnResponse(
            thought="Draft uses vague estimate ('roughly 700 USD') without itemized breakdown or exact temperature.",
            final_answer="REVISE: Replace rough estimate with exact itemized total (720 USD) and forecast (19C, 15% rain).",
        )


class OpenAICompatibleClient:
    """Zero-dependency OpenAI-compatible Chat Completions client using urllib.request."""

    mode_name = "live"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str | None = None,
        timeout_seconds: float = 30.0,
        urlopen_fn: Callable[..., Any] | None = None,
    ) -> None:
        resolved_key = (api_key if api_key is not None else os.environ.get("OPENAI_API_KEY", "")).strip()
        if not resolved_key:
            raise MissingAPIKeyError(
                "Live mode requires OPENAI_API_KEY to be set in the environment (or passed explicitly). "
                "Refusing to send an unauthenticated request."
            )
        self.api_key = resolved_key
        resolved_base = (base_url or os.environ.get("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
        self.endpoint = f"{resolved_base}/chat/completions"
        self.model = model or os.environ.get("OPENAI_MODEL") or "gpt-4o-mini"
        self.timeout_seconds = timeout_seconds
        self._urlopen = urlopen_fn or urllib.request.urlopen

    def complete(
        self,
        *,
        messages: list[dict[str, str]],
        tools: list[dict[str, Any]],
        pattern: str,
        phase: str,
        step: int,
        goal: str,
    ) -> ModelTurnResponse:
        del pattern, step, goal
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.1,
        }
        if tools and phase not in {"critique", "synthesize"}:
            payload["tools"] = tools
            payload["tool_choice"] = "auto"

        body = json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            self.endpoint,
            data=body,
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with self._urlopen(request, timeout=self.timeout_seconds) as response:
                raw_text = response.read().decode("utf-8")
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")[:300]
            raise LiveModelTransportError(f"HTTP {exc.code} from {self.endpoint}: {detail}") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise LiveModelTransportError(f"Network error contacting {self.endpoint}: {exc}") from exc

        try:
            data = json.loads(raw_text)
            choice_msg = data["choices"][0]["message"]
        except (json.JSONDecodeError, KeyError, IndexError, TypeError) as exc:
            raise LiveModelTransportError(f"Malformed Chat Completions response: {exc}") from exc

        content = str(choice_msg.get("content") or "").strip()
        raw_tool_calls = choice_msg.get("tool_calls") or []
        parsed_calls: list[ToolCall] = []
        for idx, item in enumerate(raw_tool_calls):
            func = item.get("function") or {}
            parsed_calls.append(
                ToolCall(
                    call_id=str(item.get("id") or f"live-call-{idx}"),
                    name=str(func.get("name") or ""),
                    raw_arguments=str(func.get("arguments") or "{}"),
                )
            )
        if parsed_calls:
            return ModelTurnResponse(
                thought=content or "Model requested external tool execution.",
                tool_calls=tuple(parsed_calls),
                raw_content=content,
            )
        if phase == "plan":
            plan_lines = tuple(line.strip("-* ").strip() for line in content.splitlines() if line.strip())
            return ModelTurnResponse(
                thought="Generated structured execution plan from live model.",
                plan=plan_lines[:5] or ("Execute task directly with available tools.",),
                raw_content=content,
            )
        return ModelTurnResponse(
            thought="Live model returned a direct final response.",
            final_answer=content,
            raw_content=content,
        )


# ---------------------------------------------------------------------------
# 7. Dual-Mode Agent Runtime (ReAct / Plan-and-Solve / Reflection + GSSC)
# ---------------------------------------------------------------------------


class DualModeAgent:
    """Minimal, inspectable Agent runtime wiring GSSC, MemoryStore, ToolRegistry, and Loops."""

    SYSTEM_PROMPT = (
        "You are a disciplined AI Agent engineer assistant. "
        "Prefer grounded tool observations over guesses, verify arithmetic with tools, "
        "and answer concisely with explicit evidence."
    )

    def __init__(
        self,
        *,
        client: ModelClient,
        registry: ToolRegistry | None = None,
        memory_store: MemoryStore | None = None,
        context_builder: GSSCContextBuilder | None = None,
        max_steps: int = 6,
        max_reflections: int = 2,
    ) -> None:
        if max_steps < 1:
            raise ValueError("max_steps must be >= 1.")
        if max_reflections < 0:
            raise ValueError("max_reflections must be >= 0.")
        self.client = client
        self.registry = registry or build_default_tool_registry()
        self.memory_store = memory_store or MemoryStore()
        self.context_builder = context_builder or GSSCContextBuilder()
        self.max_steps = max_steps
        self.max_reflections = max_reflections
        self.history: list[Message] = []
        self._global_step = 0

    def _next_step_clock(self) -> int:
        self._global_step += 1
        return self._global_step

    def _build_context(self, goal: str, working_notes: list[str], system_override: str | None = None) -> ContextBundle:
        return self.context_builder.build(
            system_prompt=system_override or self.SYSTEM_PROMPT,
            tool_summary=self.registry.tool_summary_text(),
            goal=goal,
            history=self.history,
            working_notes=working_notes,
            memory_store=self.memory_store,
            current_step=self._global_step,
        )

    def run(self, goal: str, *, pattern: str = "react") -> AgentRunResult:
        if pattern not in {"react", "plan_and_solve", "reflection"}:
            raise ValueError(f"Unsupported agent pattern: {pattern!r}")
        if pattern == "plan_and_solve":
            result = self._run_plan_and_solve(goal)
        elif pattern == "reflection":
            result = self._run_reflection(goal)
        else:
            result = self._run_react(goal)

        # Record conversation history & episodic memory for future turns
        step_now = self._next_step_clock()
        self.history.append(Message(role="user", content=goal, priority=4, step=step_now))
        self.history.append(Message(role="assistant", content=result.final_answer, priority=4, step=step_now))
        self.memory_store.add_memory(
            "episodic",
            f"Goal '{goal}' ({pattern}) -> {result.final_answer}",
            tags=tuple(sorted(_tokenize_for_matching(goal))[:6]),
            importance=0.8 if result.succeeded else 0.4,
            step=step_now,
        )
        return result

    def _run_react(self, goal: str) -> AgentRunResult:
        working_notes: list[str] = []
        traces: list[AgentTraceStep] = []
        last_bundle: ContextBundle | None = None

        for step in range(1, self.max_steps + 1):
            self._next_step_clock()
            last_bundle = self._build_context(goal, working_notes)
            response = self.client.complete(
                messages=last_bundle.messages,
                tools=self.registry.openai_tool_schemas(),
                pattern="react",
                phase="react",
                step=step,
                goal=goal,
            )

            if response.tool_calls:
                obs_parts: list[str] = []
                action_names: list[str] = []
                for call in response.tool_calls:
                    action_names.append(f"{call.name}({call.raw_arguments})")
                    tool_result = self.registry.execute_call(call)
                    obs_text = tool_result.to_observation_text()
                    obs_parts.append(obs_text)
                    working_notes.append(f"Step {step} Observation: {obs_text}")
                    self.memory_store.add_memory(
                        "working",
                        obs_text,
                        tags=(call.name, "observation"),
                        importance=0.6 if tool_result.ok else 0.7,
                        step=self._global_step,
                    )
                traces.append(
                    AgentTraceStep(
                        step=step,
                        phase="react",
                        thought=response.thought,
                        action="; ".join(action_names),
                        observation=" | ".join(obs_parts),
                        context_tokens=last_bundle.total_tokens,
                        dropped_blocks=len(last_bundle.dropped_block_ids),
                        compressed_blocks=len(last_bundle.compressed_block_ids),
                    )
                )
                continue

            answer = (response.final_answer or response.raw_content or "").strip()
            traces.append(
                AgentTraceStep(
                    step=step,
                    phase="finish",
                    thought=response.thought,
                    action=None,
                    observation=None,
                    context_tokens=last_bundle.total_tokens,
                    dropped_blocks=len(last_bundle.dropped_block_ids),
                    compressed_blocks=len(last_bundle.compressed_block_ids),
                )
            )
            return AgentRunResult(
                mode=self.client.mode_name,
                pattern="react",
                goal=goal,
                final_answer=answer,
                succeeded=bool(answer),
                stop_reason="final_answer",
                steps=traces,
                reflection_attempts=0,
                last_context_bundle=last_bundle,
            )

        return AgentRunResult(
            mode=self.client.mode_name,
            pattern="react",
            goal=goal,
            final_answer="Stopped safely: reached max_steps ceiling before obtaining a final answer.",
            succeeded=False,
            stop_reason="max_steps_exceeded",
            steps=traces,
            reflection_attempts=0,
            last_context_bundle=last_bundle,
        )

    def _run_plan_and_solve(self, goal: str) -> AgentRunResult:
        working_notes: list[str] = []
        traces: list[AgentTraceStep] = []

        # Phase 1: Plan
        self._next_step_clock()
        plan_bundle = self._build_context(goal, working_notes)
        plan_resp = self.client.complete(
            messages=plan_bundle.messages,
            tools=[],
            pattern="plan_and_solve",
            phase="plan",
            step=0,
            goal=goal,
        )
        plan_steps = plan_resp.plan or ("Gather facts and answer goal.",)
        working_notes.append("Plan: " + " | ".join(plan_steps))
        traces.append(
            AgentTraceStep(
                step=0,
                phase="plan",
                thought=plan_resp.thought,
                action="emit_plan",
                observation=f"{len(plan_steps)} planned steps",
                context_tokens=plan_bundle.total_tokens,
                dropped_blocks=len(plan_bundle.dropped_block_ids),
                compressed_blocks=len(plan_bundle.compressed_block_ids),
            )
        )

        # Phase 2: Bounded execution of each plan item
        last_bundle = plan_bundle
        executed = 0
        for idx, planned_item in enumerate(plan_steps[: self.max_steps], start=1):
            executed = idx
            self._next_step_clock()
            working_notes.append(f"Active Plan Item {idx}: {planned_item}")
            last_bundle = self._build_context(goal, working_notes)
            exec_resp = self.client.complete(
                messages=last_bundle.messages,
                tools=self.registry.openai_tool_schemas(),
                pattern="plan_and_solve",
                phase="execute",
                step=idx,
                goal=goal,
            )
            obs_parts: list[str] = []
            action_parts: list[str] = []
            for call in exec_resp.tool_calls:
                action_parts.append(f"{call.name}({call.raw_arguments})")
                result = self.registry.execute_call(call)
                obs = result.to_observation_text()
                obs_parts.append(obs)
                working_notes.append(f"Plan Step {idx} Result: {obs}")
            traces.append(
                AgentTraceStep(
                    step=idx,
                    phase="execute",
                    thought=exec_resp.thought,
                    action="; ".join(action_parts) if action_parts else "direct_reasoning",
                    observation=" | ".join(obs_parts) if obs_parts else (exec_resp.final_answer or "completed"),
                    context_tokens=last_bundle.total_tokens,
                    dropped_blocks=len(last_bundle.dropped_block_ids),
                    compressed_blocks=len(last_bundle.compressed_block_ids),
                )
            )

        # Phase 3: Synthesize
        self._next_step_clock()
        synth_bundle = self._build_context(goal, working_notes)
        synth_resp = self.client.complete(
            messages=synth_bundle.messages,
            tools=[],
            pattern="plan_and_solve",
            phase="synthesize",
            step=executed + 1,
            goal=goal,
        )
        answer = (synth_resp.final_answer or synth_resp.raw_content or "").strip()
        traces.append(
            AgentTraceStep(
                step=executed + 1,
                phase="synthesize",
                thought=synth_resp.thought,
                action=None,
                observation=None,
                context_tokens=synth_bundle.total_tokens,
                dropped_blocks=len(synth_bundle.dropped_block_ids),
                compressed_blocks=len(synth_bundle.compressed_block_ids),
            )
        )
        return AgentRunResult(
            mode=self.client.mode_name,
            pattern="plan_and_solve",
            goal=goal,
            final_answer=answer,
            succeeded=bool(answer),
            stop_reason="plan_completed",
            steps=traces,
            reflection_attempts=0,
            last_context_bundle=synth_bundle,
        )

    def _run_reflection(self, goal: str) -> AgentRunResult:
        working_notes: list[str] = []
        traces: list[AgentTraceStep] = []
        last_bundle: ContextBundle | None = None
        draft = ""
        reflections_used = 0

        for attempt in range(1, self.max_reflections + 2):
            self._next_step_clock()
            last_bundle = self._build_context(goal, working_notes)
            draft_resp = self.client.complete(
                messages=last_bundle.messages,
                tools=[],
                pattern="reflection",
                phase="draft",
                step=attempt,
                goal=goal,
            )
            draft = (draft_resp.final_answer or draft_resp.raw_content or "").strip()
            working_notes.append(f"Draft #{attempt}: {draft}")
            traces.append(
                AgentTraceStep(
                    step=attempt,
                    phase="draft",
                    thought=draft_resp.thought,
                    action=f"produce_draft_{attempt}",
                    observation=draft,
                    context_tokens=last_bundle.total_tokens,
                    dropped_blocks=len(last_bundle.dropped_block_ids),
                    compressed_blocks=len(last_bundle.compressed_block_ids),
                )
            )

            # Critique pass
            self._next_step_clock()
            critique_bundle = self._build_context(
                goal,
                working_notes,
                system_override=(
                    "You are a strict reviewer. Reply starting with 'APPROVED:' if grounded and complete, "
                    "otherwise start with 'REVISE:' and list concrete defects."
                ),
            )
            critique_resp = self.client.complete(
                messages=critique_bundle.messages,
                tools=[],
                pattern="reflection",
                phase="critique",
                step=attempt,
                goal=goal,
            )
            verdict = (critique_resp.final_answer or critique_resp.raw_content or "").strip()
            working_notes.append(f"Critique #{attempt}: {verdict}")
            traces.append(
                AgentTraceStep(
                    step=attempt,
                    phase="critique",
                    thought=critique_resp.thought,
                    action=f"critique_draft_{attempt}",
                    observation=verdict,
                    context_tokens=critique_bundle.total_tokens,
                    dropped_blocks=len(critique_bundle.dropped_block_ids),
                    compressed_blocks=len(critique_bundle.compressed_block_ids),
                )
            )
            last_bundle = critique_bundle

            if verdict.upper().startswith("APPROVED"):
                return AgentRunResult(
                    mode=self.client.mode_name,
                    pattern="reflection",
                    goal=goal,
                    final_answer=draft,
                    succeeded=True,
                    stop_reason="reflection_approved",
                    steps=traces,
                    reflection_attempts=reflections_used,
                    last_context_bundle=last_bundle,
                )

            if reflections_used >= self.max_reflections:
                return AgentRunResult(
                    mode=self.client.mode_name,
                    pattern="reflection",
                    goal=goal,
                    final_answer=draft,
                    succeeded=False,
                    stop_reason="max_reflections_exceeded",
                    steps=traces,
                    reflection_attempts=reflections_used,
                    last_context_bundle=last_bundle,
                )
            reflections_used += 1

        return AgentRunResult(
            mode=self.client.mode_name,
            pattern="reflection",
            goal=goal,
            final_answer=draft,
            succeeded=False,
            stop_reason="max_reflections_exceeded",
            steps=traces,
            reflection_attempts=reflections_used,
            last_context_bundle=last_bundle,
        )


# ---------------------------------------------------------------------------
# 8. CLI Entry Point
# ---------------------------------------------------------------------------


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Dual-mode companion lab for GSSC context engineering and ReAct/Plan-and-Solve/Reflection loops."
    )
    parser.add_argument("--mode", choices=("mock", "live"), default="mock", help="Execution mode (default: mock).")
    parser.add_argument(
        "--pattern",
        choices=("react", "plan_and_solve", "reflection"),
        default="react",
        help="Agent control loop paradigm (default: react).",
    )
    parser.add_argument(
        "--goal",
        default="Plan a 3-day Kyoto travel itinerary with exact budget calculation and weather check.",
        help="Task goal for the agent.",
    )
    parser.add_argument("--token-budget", type=int, default=600, help="Total GSSC token budget (default: 600).")
    parser.add_argument(
        "--reserved-output",
        type=int,
        default=120,
        help="Tokens reserved for model generation (default: 120).",
    )
    parser.add_argument("--max-steps", type=int, default=6, help="Maximum execution steps (default: 6).")
    parser.add_argument("--max-reflections", type=int, default=2, help="Maximum reflection retries (default: 2).")
    parser.add_argument("--model", default=None, help="Live-mode model name (or OPENAI_MODEL env var).")
    parser.add_argument("--base-url", default=None, help="Live-mode OpenAI-compatible base URL.")
    parser.add_argument(
        "--simulate-bad-json",
        action="store_true",
        help="Mock-only: inject one malformed JSON tool call on step 1 to verify fail-closed recovery.",
    )
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON summary to stdout.")
    return parser


def _seed_demo_memory(store: MemoryStore) -> None:
    store.add_memory(
        "semantic",
        "User prefers walking-friendly cultural itineraries and transparent itemized budgets in USD.",
        tags=("kyoto", "travel", "budget", "preference"),
        importance=0.9,
        step=0,
    )
    store.add_memory(
        "episodic",
        "Previous Kyoto trip review noted that morning temple visits avoid afternoon crowds.",
        tags=("kyoto", "travel", "itinerary"),
        importance=0.65,
        step=0,
    )


def main(argv: list[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    try:
        context_builder = GSSCContextBuilder(
            token_budget=args.token_budget,
            reserved_output_tokens=args.reserved_output,
        )
    except ValueError as exc:
        print(f"Configuration error: {exc}", file=sys.stderr)
        return 2

    if args.mode == "live":
        try:
            client: ModelClient = OpenAICompatibleClient(
                base_url=args.base_url,
                model=args.model,
            )
        except MissingAPIKeyError as exc:
            print(f"Live mode refused (fail-closed): {exc}", file=sys.stderr)
            return 2
    else:
        client = MockPolicyClient(simulate_bad_json=args.simulate_bad_json)

    memory_store = MemoryStore()
    _seed_demo_memory(memory_store)

    agent = DualModeAgent(
        client=client,
        registry=build_default_tool_registry(),
        memory_store=memory_store,
        context_builder=context_builder,
        max_steps=args.max_steps,
        max_reflections=args.max_reflections,
    )

    started = time.monotonic()
    try:
        result = agent.run(args.goal, pattern=args.pattern)
    except LiveModelTransportError as exc:
        print(f"Live API request failed: {exc}", file=sys.stderr)
        return 1
    elapsed_ms = int((time.monotonic() - started) * 1000)

    if args.json:
        payload = result.to_summary_dict()
        payload["elapsed_ms"] = elapsed_ms
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 0 if result.succeeded else 1

    print(f"=== GSSC + Dual-Mode Agent Lab ({result.mode.upper()} | {result.pattern}) ===")
    print(f"Goal: {result.goal}")
    for trace in result.steps:
        print(
            f"[Step {trace.step} | {trace.phase}] "
            f"ctx={trace.context_tokens} tok (dropped={trace.dropped_blocks}, compressed={trace.compressed_blocks})"
        )
        print(f"  Thought: {trace.thought}")
        if trace.action:
            print(f"  Action:  {trace.action}")
        if trace.observation:
            print(f"  Observ.: {trace.observation}")
    print(f"--- Final ({result.stop_reason}, {elapsed_ms} ms) ---")
    print(result.final_answer)
    return 0 if result.succeeded else 1


if __name__ == "__main__":
    raise SystemExit(main())
