"""Offline contract checks for Python snippets in the OpenAI Responses API lesson."""

from __future__ import annotations

import ast
import re
import unittest
from pathlib import Path


REPOSITORY_ROOT = Path(__file__).resolve().parents[5]
LESSON_PATH = (
    REPOSITORY_ROOT
    / "docs-EN"
    / "llm-api-integration"
    / "09-common-openai-responses-api-patterns.md"
)
PYTHON_FENCE = re.compile(r"```python\s*\n(.*?)\n```", re.DOTALL)


def dotted_name(node: ast.AST) -> str:
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        prefix = dotted_name(node.value)
        return f"{prefix}.{node.attr}" if prefix else node.attr
    return ""


class OpenAIMarkdownContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.markdown = LESSON_PATH.read_text(encoding="utf-8")
        cls.blocks = PYTHON_FENCE.findall(cls.markdown)

    def test_all_python_fences_parse(self) -> None:
        self.assertGreaterEqual(len(self.blocks), 12)
        for index, block in enumerate(self.blocks, start=1):
            with self.subTest(block=index):
                ast.parse(block, filename=f"openai-lesson-block-{index}.py")

    def test_model_name_comes_from_environment_not_hardcoded_calls(self) -> None:
        self.assertIn('os.environ["OPENAI_MODEL"]', self.blocks[0])
        responses_calls = 0
        for index, block in enumerate(self.blocks, start=1):
            tree = ast.parse(block)
            for node in ast.walk(tree):
                if not isinstance(node, ast.Call):
                    continue
                name = dotted_name(node.func)
                if name.endswith(".responses.create") or name.endswith(".responses.parse"):
                    responses_calls += 1
                    model_kw = next((kw for kw in node.keywords if kw.arg == "model"), None)
                    self.assertIsNotNone(model_kw, f"block {index} missing model keyword")
        self.assertGreaterEqual(responses_calls, 5)

    def test_state_strategies_cover_store_true_and_store_false(self) -> None:
        combined = "\n".join(self.blocks)
        self.assertIn("previous_response_id=", combined)
        self.assertIn("store=True", combined)
        self.assertIn("store=False", combined)
        self.assertIn("response.output", combined)

    def test_streaming_and_function_calling_patterns_present(self) -> None:
        combined = "\n".join(self.blocks)
        self.assertIn("stream=True", combined)
        self.assertIn("function_call", combined)
        self.assertIn("function_call_output", combined)

    def test_structured_outputs_and_caching_covered(self) -> None:
        combined = "\n".join(self.blocks)
        self.assertIn("responses.parse", combined)
        self.assertIn("prompt_cache_key", combined)


if __name__ == "__main__":
    unittest.main()
