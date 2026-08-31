"""Contract tests for the learning Tool plugin."""

from __future__ import annotations

import asyncio
import json

from nanobot_text_stats import TextStatsTool


def test_schema_requires_bounded_text() -> None:
    schema = TextStatsTool().parameters

    assert schema["required"] == ["text"]
    assert schema["additionalProperties"] is False
    assert schema["properties"]["text"]["minLength"] == 1
    assert schema["properties"]["text"]["maxLength"] == 20_000


def test_tool_is_read_only_and_concurrency_safe() -> None:
    tool = TextStatsTool()

    assert tool.read_only is True
    assert tool.concurrency_safe is True


def test_execute_returns_deterministic_statistics() -> None:
    result = asyncio.run(TextStatsTool().execute(text="第一行\nsecond line"))

    assert json.loads(result) == {
        "characters": 15,
        "lines": 2,
        "non_whitespace_characters": 13,
    }


def test_validation_rejects_empty_and_oversized_text() -> None:
    tool = TextStatsTool()

    assert tool.validate_params({"text": ""}) == [
        "text must be at least 1 chars"
    ]
    assert tool.validate_params({"text": "x" * 20_001}) == [
        "text must be at most 20000 chars"
    ]
