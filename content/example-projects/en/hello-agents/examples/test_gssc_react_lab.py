#!/usr/bin/env python3
"""Tier-A deterministic offline unittest suite for gssc_react_lab.py.

Runs cleanly with:
    python -B -O -W error -m unittest -v test_gssc_react_lab.py
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import unittest
from unittest import mock

import gssc_react_lab as lab


class _FakeHTTPResponse:
    """Minimal context-manager HTTP response stub for pure-offline live-client tests."""

    def __init__(self, payload: dict[str, object]) -> None:
        self._raw = json.dumps(payload).encode("utf-8")

    def read(self) -> bytes:
        return self._raw

    def __enter__(self) -> _FakeHTTPResponse:
        return self

    def __exit__(self, exc_type: object, exc: object, tb: object) -> bool:
        del exc_type, exc, tb
        return False


class TestTokenEstimatorAndCalculator(unittest.TestCase):
    def test_estimate_tokens_handles_empty_english_and_cjk(self) -> None:
        self.assertEqual(lab.estimate_tokens(""), 0)
        en_tokens = lab.estimate_tokens("Gather Select Structure Compress")
        cjk_tokens = lab.estimate_tokens("上下文工程管道")
        self.assertGreaterEqual(en_tokens, 4)
        self.assertGreaterEqual(cjk_tokens, 7)

    def test_safe_calculate_valid_arithmetic(self) -> None:
        self.assertEqual(lab.safe_calculate("320 + 190 + 70 * 3"), "720")
        self.assertEqual(lab.safe_calculate("(10 + 5) / 2"), "7.5")
        self.assertEqual(lab.safe_calculate("2 ** 8"), "256")
        self.assertEqual(lab.safe_calculate("-15 + 20"), "5")

    def test_safe_calculate_rejects_unsafe_or_invalid_inputs(self) -> None:
        for bad_expr in ("__import__('os').system('echo hi')", "len('abc')", "10 / 0", "2 ** 99", ""):
            with self.subTest(expr=bad_expr):
                with self.assertRaises(ValueError):
                    lab.safe_calculate(bad_expr)


class TestToolRegistry(unittest.TestCase):
    def setUp(self) -> None:
        self.registry = lab.build_default_tool_registry()

    def test_duplicate_registration_fails_without_overwrite(self) -> None:
        existing = self.registry.get("calculate")
        self.assertIsNotNone(existing)
        with self.assertRaises(ValueError):
            self.registry.register(existing)  # type: ignore[arg-type]

    def test_openai_tool_schemas_structure(self) -> None:
        schemas = self.registry.openai_tool_schemas()
        names = [item["function"]["name"] for item in schemas]
        self.assertEqual(names, ["calculate", "fetch_weather", "search_knowledge"])
        for schema in schemas:
            self.assertEqual(schema["type"], "function")
            self.assertIn("parameters", schema["function"])

    def test_execute_valid_tool_call(self) -> None:
        call = lab.ToolCall(call_id="c1", name="calculate", raw_arguments='{"expression": "100 + 250"}')
        res = self.registry.execute_call(call)
        self.assertTrue(res.ok)
        self.assertEqual(res.output, "350")
        self.assertEqual(res.error, "")

    def test_invalid_json_returns_fail_closed_result(self) -> None:
        call = lab.ToolCall(call_id="c2", name="search_knowledge", raw_arguments="{query: not_valid_json")
        res = self.registry.execute_call(call)
        self.assertFalse(res.ok)
        self.assertIn("Malformed JSON", res.error)

    def test_unknown_tool_returns_fail_closed_result(self) -> None:
        call = lab.ToolCall(call_id="c3", name="delete_database", raw_arguments="{}")
        res = self.registry.execute_call(call)
        self.assertFalse(res.ok)
        self.assertIn("Unknown tool", res.error)

    def test_schema_validation_catches_missing_and_wrong_types(self) -> None:
        missing = lab.ToolCall(call_id="c4", name="search_knowledge", raw_arguments="{}")
        res_missing = self.registry.execute_call(missing)
        self.assertFalse(res_missing.ok)
        self.assertIn("Missing required parameter", res_missing.error)

        wrong_type = lab.ToolCall(
            call_id="c5",
            name="search_knowledge",
            raw_arguments='{"query": "kyoto", "max_results": "two"}',
        )
        res_type = self.registry.execute_call(wrong_type)
        self.assertFalse(res_type.ok)
        self.assertIn("expected type 'integer'", res_type.error)

        extra_field = lab.ToolCall(
            call_id="c6",
            name="fetch_weather",
            raw_arguments='{"city": "Kyoto", "secret": true}',
        )
        res_extra = self.registry.execute_call(extra_field)
        self.assertFalse(res_extra.ok)
        self.assertIn("Unexpected parameter", res_extra.error)

    def test_handler_exception_is_isolated_into_tool_result(self) -> None:
        def _boom(_args: dict[str, object]) -> str:
            raise RuntimeError("simulated downstream timeout")

        self.registry.register(
            lab.ToolSpec(
                name="flaky_tool",
                description="Always fails to test isolation.",
                parameters_schema={"type": "object", "properties": {}, "required": []},
                handler=_boom,
            )
        )
        res = self.registry.execute_call(lab.ToolCall(call_id="c7", name="flaky_tool", raw_arguments="{}"))
        self.assertFalse(res.ok)
        self.assertIn("simulated downstream timeout", res.error)


class TestMemoryStore(unittest.TestCase):
    def test_working_memory_enforces_fifo_capacity(self) -> None:
        store = lab.MemoryStore(max_working_items=2)
        store.add_memory("working", "obs-1", step=1)
        store.add_memory("working", "obs-2", step=2)
        store.add_memory("working", "obs-3", step=3)
        contents = [item.content for item in store.list_by_tier("working")]
        self.assertEqual(contents, ["obs-2", "obs-3"])

    def test_recall_ranks_by_relevance_importance_and_recency(self) -> None:
        store = lab.MemoryStore()
        store.add_memory(
            "episodic",
            "Old note mentioning kyoto hotel prices.",
            tags=("kyoto", "hotel"),
            importance=0.4,
            step=1,
        )
        store.add_memory(
            "semantic",
            "User prefers kyoto walking itineraries and exact hotel budget.",
            tags=("kyoto", "budget", "hotel"),
            importance=0.95,
            step=10,
        )
        store.add_memory(
            "episodic",
            "Unrelated Kubernetes cluster restart log.",
            tags=("k8s", "ops"),
            importance=0.3,
            step=10,
        )
        recalled = store.recall("kyoto hotel budget", top_k=2, current_step=12)
        self.assertEqual(len(recalled), 2)
        self.assertEqual(recalled[0][1].tier, "semantic")
        self.assertIn("walking itineraries", recalled[0][1].content)

    def test_consolidate_to_semantic_records_provenance(self) -> None:
        store = lab.MemoryStore()
        ep1 = store.add_memory("episodic", "Tool timeout when query lacked city filter.", step=1)
        ep2 = store.add_memory("episodic", "Adding city filter cut search latency in half.", step=2)
        sem = store.consolidate_to_semantic(
            "Always pass explicit city filter to travel search tools.",
            tags=("travel", "best-practice"),
            step=3,
            source_ids=(ep1.memory_id, ep2.memory_id),
        )
        self.assertEqual(sem.tier, "semantic")
        self.assertEqual(sem.metadata["consolidated_from"], [ep1.memory_id, ep2.memory_id])


class TestGSSCContextBuilder(unittest.TestCase):
    def _make_memory(self) -> lab.MemoryStore:
        store = lab.MemoryStore()
        store.add_memory(
            "semantic",
            "User prefers walking-friendly Kyoto itineraries with itemized budgets.",
            tags=("kyoto", "budget"),
            importance=0.9,
            step=0,
        )
        return store

    def test_strict_budget_clamping_under_tight_budget(self) -> None:
        builder = lab.GSSCContextBuilder(token_budget=180, reserved_output_tokens=60)
        long_history = [
            lab.Message(role="user", content=f"Old turn {i}: " + ("filler context words " * 20), priority=4, step=i)
            for i in range(6)
        ]
        working_notes = [
            "Step 1 Observation: " + ("detailed API payload record about kyoto transit schedules " * 8),
        ]
        bundle = builder.build(
            system_prompt="You are an AI Agent assistant.",
            tool_summary="Tools: search_knowledge, calculate, fetch_weather",
            goal="Plan a 3-day Kyoto budget itinerary.",
            history=long_history,
            working_notes=working_notes,
            memory_store=self._make_memory(),
            current_step=10,
        )
        self.assertLessEqual(bundle.total_tokens, bundle.effective_budget)
        self.assertGreater(len(bundle.dropped_block_ids), 0)
        # Pinned system and goal must survive tight budgets
        sections = {blk.section for blk in bundle.blocks}
        self.assertIn("system", sections)
        self.assertIn("goal", sections)

    def test_priority_ordering_drops_low_priority_history_before_working_and_memory(self) -> None:
        builder = lab.GSSCContextBuilder(token_budget=160, reserved_output_tokens=60)
        history = [
            lab.Message(role="user", content="Ancient chatter " + ("alpha beta gamma " * 30), priority=4, step=1),
        ]
        working = ["Step 1 Observation: Kyoto hotel 320 USD."]
        bundle = builder.build(
            system_prompt="System prefix.",
            tool_summary="Tools: calculate",
            goal="Calculate Kyoto hotel budget.",
            history=history,
            working_notes=working,
            memory_store=self._make_memory(),
            current_step=5,
        )
        kept_ids = {blk.block_id for blk in bundle.blocks}
        self.assertIn("sys-00", kept_ids)
        self.assertIn("goal-00", kept_ids)
        self.assertIn("work-00", kept_ids)
        self.assertIn("hist-00", bundle.dropped_block_ids)

    def test_structure_keeps_stable_system_prefix_first_and_goal_last(self) -> None:
        builder = lab.GSSCContextBuilder(token_budget=800, reserved_output_tokens=100)
        bundle = builder.build(
            system_prompt="Stable system instructions.",
            tool_summary="Available tools: calculate",
            goal="Check Kyoto weather.",
            history=[lab.Message(role="user", content="Earlier question.", priority=4, step=1)],
            working_notes=["Observation: 19C clear."],
            memory_store=self._make_memory(),
            current_step=3,
        )
        self.assertEqual(bundle.messages[0]["role"], "system")
        self.assertIn("Stable system instructions.", bundle.messages[0]["content"])
        user_text = bundle.messages[1]["content"]
        self.assertLess(user_text.index("## Recalled Long-Term Memory"), user_text.index("## Task Objective"))
        self.assertLess(
            user_text.index("## Current Trajectory & Tool Observations"),
            user_text.index("## Task Objective"),
        )

    def test_compress_marks_oversized_working_block(self) -> None:
        builder = lab.GSSCContextBuilder(token_budget=180, reserved_output_tokens=50)
        huge_obs = "Start-Header: " + ("verbose trace line with repeated telemetry tokens " * 20) + " End-Footer."
        bundle = builder.build(
            system_prompt="Short system.",
            tool_summary="Tools: search",
            goal="Summarize trace.",
            history=[],
            working_notes=[huge_obs],
            memory_store=lab.MemoryStore(),
            current_step=2,
        )
        self.assertLessEqual(bundle.total_tokens, bundle.effective_budget)
        self.assertIn("work-00", bundle.compressed_block_ids)
        work_block = next(blk for blk in bundle.blocks if blk.block_id == "work-00")
        self.assertTrue(work_block.compressed)
        self.assertIn("...[compressed]...", work_block.text)


class TestDualModeAgentLoops(unittest.TestCase):
    def test_react_executes_tools_and_reaches_verified_answer(self) -> None:
        store = lab.MemoryStore()
        lab._seed_demo_memory(store)
        agent = lab.DualModeAgent(
            client=lab.MockPolicyClient(),
            memory_store=store,
            context_builder=lab.GSSCContextBuilder(token_budget=600, reserved_output_tokens=120),
            max_steps=6,
        )
        result = agent.run("Plan a 3-day Kyoto travel itinerary with budget and weather.", pattern="react")
        self.assertTrue(result.succeeded)
        self.assertEqual(result.stop_reason, "final_answer")
        self.assertIn("720 USD", result.final_answer)
        self.assertIn("19C", result.final_answer)
        actions = [step.action for step in result.steps if step.action]
        self.assertTrue(any("search_knowledge" in act for act in actions))
        self.assertTrue(any("fetch_weather" in act for act in actions))
        self.assertTrue(any("calculate" in act for act in actions))

    def test_react_recovers_from_invalid_json_tool_call(self) -> None:
        agent = lab.DualModeAgent(
            client=lab.MockPolicyClient(simulate_bad_json=True),
            max_steps=6,
        )
        result = agent.run("Plan Kyoto travel budget.", pattern="react")
        self.assertTrue(result.succeeded)
        self.assertIn("Malformed JSON", result.steps[0].observation or "")
        self.assertIn("720 USD", result.final_answer)

    def test_react_enforces_max_steps_ceiling(self) -> None:
        agent = lab.DualModeAgent(
            client=lab.MockPolicyClient(force_infinite_tool_loop=True),
            max_steps=3,
        )
        result = agent.run("Endless query.", pattern="react")
        self.assertFalse(result.succeeded)
        self.assertEqual(result.stop_reason, "max_steps_exceeded")
        self.assertEqual(len(result.steps), 3)

    def test_plan_and_solve_executes_plan_and_synthesizes(self) -> None:
        agent = lab.DualModeAgent(client=lab.MockPolicyClient(), max_steps=5)
        result = agent.run("Create a 3-day Kyoto travel budget.", pattern="plan_and_solve")
        self.assertTrue(result.succeeded)
        self.assertEqual(result.stop_reason, "plan_completed")
        phases = [step.phase for step in result.steps]
        self.assertEqual(phases[0], "plan")
        self.assertEqual(phases[-1], "synthesize")
        self.assertIn("720 USD", result.final_answer)

    def test_reflection_revises_draft_and_approves(self) -> None:
        agent = lab.DualModeAgent(client=lab.MockPolicyClient(), max_reflections=2)
        result = agent.run("Summarize Kyoto 3-day budget.", pattern="reflection")
        self.assertTrue(result.succeeded)
        self.assertEqual(result.stop_reason, "reflection_approved")
        self.assertEqual(result.reflection_attempts, 1)
        self.assertIn("720 USD", result.final_answer)

    def test_reflection_stops_cleanly_at_retry_limit(self) -> None:
        agent = lab.DualModeAgent(
            client=lab.MockPolicyClient(always_reject_reflection=True),
            max_reflections=2,
        )
        result = agent.run("Impossible standard draft.", pattern="reflection")
        self.assertFalse(result.succeeded)
        self.assertEqual(result.stop_reason, "max_reflections_exceeded")
        self.assertEqual(result.reflection_attempts, 2)

    def test_agent_persists_episodic_memory_for_subsequent_turn(self) -> None:
        store = lab.MemoryStore()
        agent = lab.DualModeAgent(client=lab.MockPolicyClient(), memory_store=store)
        agent.run("Explain GSSC context pipeline budget.", pattern="react")
        episodic = store.list_by_tier("episodic")
        self.assertEqual(len(episodic), 1)
        recalled = store.recall("GSSC context pipeline", tiers=("episodic",))
        self.assertEqual(len(recalled), 1)
        self.assertIn("480 tokens", recalled[0][1].content)


class TestLiveClientAndCLI(unittest.TestCase):
    def test_live_client_fails_closed_without_api_key(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(lab.MissingAPIKeyError):
                lab.OpenAICompatibleClient()

    def test_live_client_parses_mocked_tool_call_and_final_response(self) -> None:
        calls_seen: list[str] = []

        def _fake_urlopen(request: object, timeout: float = 30.0) -> _FakeHTTPResponse:
            del timeout
            calls_seen.append(getattr(request, "full_url", ""))
            if len(calls_seen) == 1:
                return _FakeHTTPResponse(
                    {
                        "choices": [
                            {
                                "message": {
                                    "role": "assistant",
                                    "content": "Let me calculate the exact sum.",
                                    "tool_calls": [
                                        {
                                            "id": "call_live_1",
                                            "type": "function",
                                            "function": {
                                                "name": "calculate",
                                                "arguments": '{"expression": "12 * 12"}',
                                            },
                                        }
                                    ],
                                }
                            }
                        ]
                    }
                )
            return _FakeHTTPResponse(
                {
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": "12 * 12 equals 144.",
                            }
                        }
                    ]
                }
            )

        client = lab.OpenAICompatibleClient(
            api_key="test-placeholder-key",
            base_url="https://example.invalid/v1",
            model="demo-model",
            urlopen_fn=_fake_urlopen,
        )
        agent = lab.DualModeAgent(client=client, max_steps=4)
        result = agent.run("What is 12 * 12?", pattern="react")
        self.assertTrue(result.succeeded)
        self.assertEqual(result.mode, "live")
        self.assertIn("144", result.final_answer)
        self.assertEqual(len(calls_seen), 2)

    def test_cli_mock_mode_json_exits_zero(self) -> None:
        stdout_buf = io.StringIO()
        stderr_buf = io.StringIO()
        with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
            code = lab.main(
                ["--mode", "mock", "--pattern", "react", "--token-budget", "280", "--reserved-output", "60", "--json"]
            )
        self.assertEqual(code, 0, msg=stderr_buf.getvalue())
        payload = json.loads(stdout_buf.getvalue())
        self.assertTrue(payload["succeeded"])
        self.assertEqual(payload["mode"], "mock")
        self.assertLessEqual(
            payload["last_context"]["total_tokens"],
            payload["last_context"]["effective_budget"],
        )
        self.assertGreater(
            payload["last_context"]["dropped_count"] + payload["last_context"]["compressed_count"],
            0,
        )

    def test_cli_live_mode_missing_key_exits_nonzero_fail_closed(self) -> None:
        stdout_buf = io.StringIO()
        stderr_buf = io.StringIO()
        with mock.patch.dict(os.environ, {}, clear=True):
            with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
                code = lab.main(["--mode", "live", "--goal", "Hello"])
        self.assertEqual(code, 2)
        self.assertIn("OPENAI_API_KEY", stderr_buf.getvalue())


if __name__ == "__main__":
    unittest.main()
