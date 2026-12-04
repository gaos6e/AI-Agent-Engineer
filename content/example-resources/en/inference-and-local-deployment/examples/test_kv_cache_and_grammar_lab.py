"""Unit tests for the Inference Physics, Prefix Cache & Constrained Decoding lab."""

from __future__ import annotations

import json
import unittest
import kv_cache_and_grammar_lab as lab


class InferenceLabTests(unittest.TestCase):
    def test_kv_cache_gqa_math_and_fp8_halving(self) -> None:
        fp16 = lab.ModelArchSpec(num_layers=80, num_kv_heads=8, head_dim=128, bytes_per_elem=2)
        fp8 = lab.ModelArchSpec(num_layers=80, num_kv_heads=8, head_dim=128, bytes_per_elem=1)
        self.assertEqual(lab.kv_cache_bytes_per_token(fp16), 2 * lab.kv_cache_bytes_per_token(fp8))
        self.assertAlmostEqual(lab.estimate_batch_vram_gb(fp16, seq_len=8192, batch_size=4), 10.0, places=2)

    def test_prefix_cache_rewards_stable_prefix_and_penalizes_leading_timestamp(self) -> None:
        cache = lab.PrefixRadixCache()
        prefix = ["SYS", "TOOLS", "POLICY", "SCHEMA"]
        cache.match_and_insert(prefix + ["Q1"])
        hit = cache.match_and_insert(prefix + ["Q2"])
        miss = cache.match_and_insert(["NOW_12_00"] + prefix + ["Q3"])
        self.assertAlmostEqual(hit["hit_ratio"], 0.8)
        self.assertEqual(miss["hit_ratio"], 0.0)

    def test_fsm_constrained_decoding_produces_valid_json(self) -> None:
        vocab = ["{", "}", ":", '"action"', '"status"', '"ok"', '"retry"', '"stop"', "HALLUCINATION"]
        fsm = lab.JsonObjectKeyFSM()
        emitted = []
        for tok in ["{", '"status"', ":", '"ok"', "}"]:
            self.assertIn(tok, fsm.allowed_tokens(vocab))
            self.assertNotIn("HALLUCINATION", fsm.allowed_tokens(vocab))
            fsm.step(tok)
            emitted.append(tok)
        self.assertEqual(fsm.state, "DONE")
        self.assertEqual(json.loads("".join(emitted)), {"status": "ok"})


if __name__ == "__main__":
    unittest.main()
