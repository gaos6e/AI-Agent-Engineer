"""Unit tests for the Coding Agent Harness lab."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import coding_harness as ch


class CodingHarnessTests(unittest.TestCase):
    def test_ast_repo_map_and_tdd_loop(self) -> None:
        res = ch.demo_tdd_loop()
        self.assertFalse(res["before"]["passed"])
        self.assertTrue(res["after"]["passed"])
        files = {e["file"] for e in res["repo_map"]}
        self.assertIn("calc.py", files)

    def test_rejects_sandbox_escape_syntax_error_and_ambiguous_patch(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            ws = Path(tmp)
            (ws / "m.py").write_text("x = 1\nx = 1\n", encoding="utf-8")
            with self.assertRaises(PermissionError):
                ch.apply_unique_patch(ws, "../escape.py", "a", "b")
            with self.assertRaises(ValueError):
                ch.apply_unique_patch(ws, "m.py", "x = 1", "x = 2")  # matches twice!
            (ws / "s.py").write_text("def ok():\n    return 1\n", encoding="utf-8")
            with self.assertRaises(SyntaxError):
                ch.apply_unique_patch(ws, "s.py", "return 1", "return (")  # syntax guard!
            self.assertIn("return 1", (ws / "s.py").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
