"""Inference Physics, Prefix-Cache Radix Tree & Constrained Decoding Lab.

Zero-dependency simulator for:
1. GQA KV-Cache VRAM sizing & Decode bandwidth bottleneck estimation
2. Prefix-cache hit ratio (RadixAttention-style prefix trie) showing why dynamic
   timestamps at the top of a system prompt destroy cache hit rates
3. Minimal FSM token masker guaranteeing 100% valid constrained JSON keys
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class ModelArchSpec:
    num_layers: int
    num_kv_heads: int
    head_dim: int
    bytes_per_elem: int = 2  # FP16/BF16 = 2, FP8 = 1


def kv_cache_bytes_per_token(spec: ModelArchSpec) -> int:
    # 2 tensors (K and V) * layers * kv_heads * head_dim * dtype_bytes
    return 2 * spec.num_layers * spec.num_kv_heads * spec.head_dim * spec.bytes_per_elem


def estimate_batch_vram_gb(spec: ModelArchSpec, *, seq_len: int, batch_size: int) -> float:
    total_bytes = kv_cache_bytes_per_token(spec) * seq_len * batch_size
    return round(total_bytes / (1024 ** 3), 4)


class PrefixRadixCache:
    """Minimal token-prefix trie simulating SGLang/vLLM prefix caching."""

    def __init__(self) -> None:
        self._root: dict[str, Any] = {}

    def match_and_insert(self, tokens: list[str]) -> dict[str, Any]:
        node = self._root
        matched = 0
        for tok in tokens:
            if tok in node:
                matched += 1
                node = node[tok]
            else:
                break
        # Insert remaining suffix
        for tok in tokens[matched:]:
            node[tok] = {}
            node = node[tok]
        ratio = matched / max(1, len(tokens))
        return {"total_tokens": len(tokens), "cached_tokens": matched, "hit_ratio": round(ratio, 4)}


class JsonObjectKeyFSM:
    """Minimal state machine illustrating grammar-constrained token masking."""

    TRANSITIONS: dict[str, set[str]] = {
        "START": {"{"},
        "EXPECT_KEY": {'"action"', '"status"'},
        "EXPECT_COLON": {":"},
        "EXPECT_VALUE": {'"ok"', '"retry"', '"stop"'},
        "EXPECT_END": {"}"},
        "DONE": set(),
    }
    NEXT_STATE = {
        "START": "EXPECT_KEY",
        "EXPECT_KEY": "EXPECT_COLON",
        "EXPECT_COLON": "EXPECT_VALUE",
        "EXPECT_VALUE": "EXPECT_END",
        "EXPECT_END": "DONE",
    }

    def __init__(self) -> None:
        self.state = "START"

    def allowed_tokens(self, vocab: list[str]) -> list[str]:
        valid = self.TRANSITIONS[self.state]
        return [tok for tok in vocab if tok in valid]

    def step(self, token: str) -> str:
        if token not in self.TRANSITIONS[self.state]:
            raise ValueError(f"Token {token!r} masked out in state {self.state}")
        self.state = self.NEXT_STATE[self.state]
        return self.state


def main() -> int:
    llama_70b_gqa = ModelArchSpec(num_layers=80, num_kv_heads=8, head_dim=128, bytes_per_elem=2)
    cache = PrefixRadixCache()
    sys_prefix = ["SYS", "TOOLS", "SCHEMA", "RULES"]
    r1 = cache.match_and_insert(sys_prefix + ["USER_A"])
    r2 = cache.match_and_insert(sys_prefix + ["USER_B"])
    r3_busted = cache.match_and_insert(["TIMESTAMP_1201"] + sys_prefix + ["USER_C"])
    print(json.dumps({
        "kv_gb_32k_bs16": estimate_batch_vram_gb(llama_70b_gqa, seq_len=32768, batch_size=16),
        "stable_prefix_turn2": r2,
        "busted_prefix_turn3": r3_busted,
        "cold_turn1": r1,
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
