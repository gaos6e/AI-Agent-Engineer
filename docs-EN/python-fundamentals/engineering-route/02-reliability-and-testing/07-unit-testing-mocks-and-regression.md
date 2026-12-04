---
title: "Unit Testing, Mocks, and Regression"
tags:
  - AI-Agent-Engineer
  - python
  - testing
aliases:
  - Python Unit Testing
  - Python Mocking
difficulty: beginner
estimated_minutes: 50
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/02-可靠性与测试/07-单元测试Mock与回归.md
translation_source_hash: 3d0dbcab70b9f8a67d6e0c178e398a0e997078b7b873bd306e40c99aebe7c540
translation_route: zh-CN/Python基础/Agent工程路线/02-可靠性与测试/07-单元测试Mock与回归
translation_default_route: zh-CN/Python基础/Agent工程路线/02-可靠性与测试/07-单元测试Mock与回归
---

# Unit Testing, Mocks, and Regression

> [!abstract] Core Mental Model
> - **Test public contracts, not private implementation details**: Valuable unit tests lock down "given input/state → execute public behavior → verify output, side effects, and specific error classes," surviving clean internal refactors intact.
> - **Prefer explicit dependency injection + lightweight fakes over brittle `mock.patch`**: When you must patch a module-level name, obey the golden rule—**patch where the code under test looks the name up, not where it is defined**.
> - **Determinism keeps suites fast and trustworthy**: Control files with `tempfile.TemporaryDirectory()`, time via injected `clock`/`sleep`, and randomness via fixed seeds—while remembering that passing mock tests never prove live external API integration.

## Problem and Intuition: Why a "95% Coverage Test Suite" Still Breaks on Refactor and Misses Bugs

Engineering teams repeatedly run into two dysfunctional test suites:
- **Brittle mock tangles**: Tests patch six private helpers and assert exact internal call counts. Refactoring a helper breaks 30 tests even though external behavior is unchanged—yet when a real upstream API renames a JSON key, every mock cheerfully stays green!
- **Slow, flaky live tests**: Tests call real `time.sleep(2)`, write to hard-coded home directories, or hit live LLM endpoints—taking 12 minutes per CI run and failing randomly on network blips until developers start ignoring red builds.

Strong agent backend testing separates test layers cleanly, replaces only true outer boundaries, and permanently freezes every real production bug as a regression test.

## Architecture and Mechanism: Test Pyramid and Arrange–Act–Assert (AAA)

| Test Layer | Primary Focus | Speed & External Dependencies | Concrete Example |
| --- | --- | --- | --- |
| **Unit Test** | Pure logic and single-boundary contracts | Milliseconds; zero network or secrets | Reject invalid enum, duplicate ID, backoff math |
| **Integration Test** | Real collaboration across two components | Seconds; isolated temp dir or test container | Atomic UTF-8 write read back cleanly from disk |
| **End-to-End (E2E)** | Full user path through CLI or HTTP entry | Seconds; real entry point invocation | CLI exits `2` with empty `stdout` on malformed JSON |
| **Regression Test** | Permanently guards against a fixed historical bug | Lives at any layer above | Proves boolean `true` is never accepted as integer `1` |

> [!note] Unit Tests ≠ Probabilistic AI Model Evals
> Unit tests verify **deterministic code contracts** (schemas, ACLs, retry budgets, CLI exit codes). Measuring hallucination rates or multi-step agent task success belongs to statistical evaluation—covered in [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]. You need both.

## Engineering Practice: AAA Structure, `subTest` Matrices, and Where to Patch

### 1. Clean AAA Tests with `subTest` and Zero Real Sleep

```python
import tempfile
import unittest
from pathlib import Path


class TaskContractTests(unittest.TestCase):
    def test_retry_succeeds_after_one_transient_failure(self) -> None:
        # Arrange: inject deterministic clock & sleep so test runs in 0 ms
        outcomes = iter([TemporaryDependencyError("503"), "ok"])
        recorded_delays: list[float] = []
        now = 100.0

        def fake_clock() -> float:
            return now

        def fake_sleep(seconds: float) -> None:
            nonlocal now
            recorded_delays.append(seconds)
            now += seconds

        def operation(_timeout: float) -> str:
            item = next(outcomes)
            if isinstance(item, Exception):
                raise item
            return item

        # Act
        result = retry_with_deadline(
            operation,
            max_attempts=3,
            total_budget_seconds=5.0,
            base_delay=0.2,
            clock=fake_clock,
            sleep=fake_sleep,
        )

        # Assert: check observable contract only
        self.assertEqual(result, "ok")
        self.assertEqual(recorded_delays, [0.2])

    def test_invalid_statuses_are_rejected(self) -> None:
        # subTest reports every failing case instead of stopping at the first
        for bad_status in ("", "DONE", " pending ", None, True, 3):
            with self.subTest(bad_status=bad_status):
                with self.assertRaises(TaskValidationError):
                    parse_task({"task_id": "t-1", "title": "sync", "status": bad_status})

    def test_file_boundary_uses_isolated_temp_dir(self) -> None:
        # Never write scratch files into repository paths
        with tempfile.TemporaryDirectory() as tmpdir:
            sample = Path(tmpdir) / "tasks.json"
            sample.write_text("[]", encoding="utf-8")
            self.assertEqual(load_json_bounded(sample), [])
```

### 2. The Golden Rule of `unittest.mock.patch`

Suppose `worker.py` begins with `from http_client import fetch_data`. When testing `worker.run()`:
- Wrong: `patch("http_client.fetch_data")` — `worker` already bound its own local reference at import time, so the patch is bypassed!
- Right: **`patch("worker.fetch_data", autospec=True)`** — always patch **where the tested module looks up the name**. Add `autospec=True` to catch signature typos, and use `AsyncMock` for async boundaries while still testing real timeout and cancellation paths.

### 3. Running This Course's 23 Offline Companion Tests

All 23 zero-dependency standard-library tests live in `content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples/`. Pass `-B` to keep `__pycache__` out of the working tree:

```bash
# macOS / Linux (Bash)
python3 -B -m unittest discover \
  -s "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples" \
  -p "test_*.py" -v
```

```powershell
# Windows (PowerShell 7)
python -B -m unittest discover `
  -s "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples" `
  -p "test_*.py" -v
```

### 4. Five-Step Regression Discipline

Whenever fixing a real bug:
1. Reduce the failure to a minimal input and write a test that **fails before your fix**;
2. Name the test after the contract bug (`test_rejects_boolean_as_priority_int`), not an opaque ticket ID;
3. Implement the smallest clean fix;
4. Run the new test alongside neighboring tests;
5. If external protocols or permissions changed, add a targeted integration test too.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Real Risk | Engineering Fix |
| --- | --- | --- |
| "Write `with self.assertRaises(Exception):`" | A typo raising `NameError` makes the test falsely pass! | Assert the exact domain exception class (e.g., `TaskValidationError`), not brittle prose |
| "Treat 100% line coverage as proof of correctness" | Executed lines can still lack boundary assertions and hide edge bugs | Use coverage to spot blind spots; drive quality with boundary matrices |
| "Green mocks prove third-party SDK integration" | Mocks stay green even when a vendor renames response fields | Keep 90% fast offline unit tests plus focused integration tests at real edges |
| "Call real `time.sleep(1)` inside timeout tests" | Slows feedback loops and flakes under CI CPU contention | Inject fake clocks/sleeps or use millisecond deterministic `asyncio.Event` sync |

## Practice and Self-Check

Hands-on drill: (1) Find one `mock.patch` in an existing project and eliminate it by passing the dependency as an explicit parameter; (2) run the 23 offline tests above, intentionally break one validation rule in a local copy, and verify how clearly the test failure points to the fault.

1. If `service.py` imports a function via `from storage import read_item`, why does `patch("storage.read_item")` fail to intercept calls inside `service.py`, and how should you patch it?
<details>
<summary>Show Reference Answer & Explanation</summary>

- `from storage import read_item` creates a direct local reference inside `service`'s module namespace; mutating `storage.read_item` later leaves `service.read_item` pointing at the original function.
- Patch where the name is looked up—`patch("service.read_item", autospec=True)`—or better yet, inject `read_item` as a parameter to eliminate patching altogether.
</details>

2. Why is `with self.assertRaises(Exception):` a dangerous anti-pattern in unit tests?
<details>
<summary>Show Reference Answer & Explanation</summary>

- `Exception` matches almost every programming bug (`NameError`, `AttributeError`, `TypeError`), turning accidental crashes into false greens. Always assert the specific expected domain error class (such as `TaskValidationError`).
</details>

3. Can 100% line coverage guarantee a tool validator has no bugs? Give a one-line counterexample.
<details>
<summary>Show Reference Answer & Explanation</summary>

- **No.** Line coverage tracks execution, not edge-case verification.
- Counterexample: `def is_valid_limit(n): return isinstance(n, int) and n > 0` hits 100% line coverage on `n = 5` alone, yet silently accepts boolean `True` (`isinstance(True, int) == True`) and absurdly huge integers like `10**9`.
</details>

4. Why should unit tests isolate file directories, clocks, sleeps, and random number generators?
<details>
<summary>Show Reference Answer & Explanation</summary>

- All four introduce external nondeterminism: shared paths cause parallel collisions and repo clutter; live clocks break across timezones or midnight rollovers; real sleeps slow CI; unseeded RNG hides flaky edge cases.
- Using `TemporaryDirectory`, injectable `clock`/`sleep`, and seeded `random.Random(42)` keeps suites instant and 100% reproducible everywhere.
</details>

## Next Steps and Related Courses

- Extend engineering tests into statistical agent and RAG evaluation in [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]].
- Continue to [[python-fundamentals/engineering-route/03-concurrency-and-delivery/08-async-concurrency-cancellation-and-rate-limits|08 Async Concurrency, Cancellation, and Rate Limits]] to master coroutines, `Task`s, `TaskGroup`, cooperative scheduling, and `asyncio.Event`!

## References

- [Python `unittest` Documentation](https://docs.python.org/3/library/unittest.html)
- [Python `unittest.mock` — Where to Patch](https://docs.python.org/3/library/unittest.mock.html#where-to-patch)
- [Python `tempfile` Documentation](https://docs.python.org/3/library/tempfile.html)
