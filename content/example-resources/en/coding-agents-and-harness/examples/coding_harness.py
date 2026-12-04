"""Minimal Verifiable Coding Agent Harness Lab.

Demonstrates AST repository mapping, sandboxed unique Search/Replace patching,
and deterministic test-oracle inner loop verification (zero third-party deps).
"""

from __future__ import annotations

import argparse
import ast
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any


def build_ast_repo_map(root: Path) -> list[dict[str, Any]]:
    """Generate a compact symbol map (classes & functions with line spans) for Coding Agents."""
    entries: list[dict[str, Any]] = []
    for py_file in sorted(root.rglob("*.py")):
        rel = py_file.relative_to(root).as_posix()
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=rel)
        symbols: list[dict[str, Any]] = []
        for node in tree.body:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                symbols.append({
                    "kind": "class" if isinstance(node, ast.ClassDef) else "function",
                    "name": node.name,
                    "lineno": node.lineno,
                    "end_lineno": getattr(node, "end_lineno", node.lineno),
                })
        entries.append({"file": rel, "symbols": symbols})
    return entries


def apply_unique_patch(root: Path, rel_path: str, search: str, replace: str) -> dict[str, Any]:
    target = (root / rel_path).resolve()
    try:
        target.relative_to(root.resolve())
    except ValueError as exc:
        raise PermissionError(f"Path escaped workspace root: {rel_path}") from exc
    if not target.is_file():
        raise FileNotFoundError(f"Missing target file: {rel_path}")
    original = target.read_text(encoding="utf-8")
    matches = original.count(search)
    if matches != 1:
        raise ValueError(f"Search block must match exactly once, got {matches}")
    updated = original.replace(search, replace, 1)
    # Fail closed on Python syntax errors before writing!
    if target.suffix == ".py":
        ast.parse(updated, filename=rel_path)
    target.write_text(updated, encoding="utf-8", newline="\n")
    return {"file": rel_path, "status": "applied", "delta_chars": len(updated) - len(original)}


def run_test_oracle(root: Path, test_file: str) -> dict[str, Any]:
    completed = subprocess.run(
        [sys.executable, "-B", "-m", "unittest", test_file],
        cwd=root,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=15,
        check=False,
    )
    return {
        "passed": completed.returncode == 0,
        "exit_code": completed.returncode,
        "summary": (completed.stderr or completed.stdout).strip().splitlines()[-1] if (completed.stderr or completed.stdout).strip() else "",
    }


def demo_tdd_loop() -> dict[str, Any]:
    with tempfile.TemporaryDirectory() as tmp:
        ws = Path(tmp)
        (ws / "calc.py").write_text("def discount(price: float, pct: float) -> float:\n    return price * (1 + pct)\n", encoding="utf-8")
        (ws / "test_calc.py").write_text(
            "import unittest\nimport calc\nclass T(unittest.TestCase):\n"
            "    def test_discount(self):\n        self.assertAlmostEqual(calc.discount(100.0, 0.2), 80.0)\n",
            encoding="utf-8",
        )
        repo_map = build_ast_repo_map(ws)
        before = run_test_oracle(ws, "test_calc.py")
        patch_res = apply_unique_patch(ws, "calc.py", "return price * (1 + pct)", "return price * (1 - pct)")
        after = run_test_oracle(ws, "test_calc.py")
        return {"repo_map": repo_map, "before": before, "patch": patch_res, "after": after}


def main() -> int:
    parser = argparse.ArgumentParser(description="Minimal Coding Agent Harness lab.")
    parser.parse_args()
    result = demo_tdd_loop()
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if (not result["before"]["passed"] and result["after"]["passed"]) else 1


if __name__ == "__main__":
    raise SystemExit(main())
