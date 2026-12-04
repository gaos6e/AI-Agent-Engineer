"""Contract tests for the learning Tool plugin."""

from __future__ import annotations

import asyncio
import json

from nanobot_text_stats import TextStatsTool
from nanobot.agent.tools.context import ToolContext
from nanobot.agent.tools.loader import ToolLoader
from nanobot.agent.tools.registry import ToolRegistry
from nanobot.config.schema import ToolsConfig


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


def test_registry_rejects_input_before_business_execution() -> None:
    class ObservedTool(TextStatsTool):
        executions = 0

        async def execute(self, **kwargs):
            self.executions += 1
            return await super().execute(**kwargs)

    tool = ObservedTool()
    registry = ToolRegistry()
    registry.register(tool)
    for arguments in ({}, {'text': ''}, {'text': 'x' * 20_001}, {'text': 'ok', 'unexpected': True}):
        result = asyncio.run(registry.execute('text_stats', arguments))
        assert result.is_error
    assert tool.executions == 0
    assert json.loads(asyncio.run(registry.execute('text_stats', {'text': 'abc'})))['characters'] == 3
    assert tool.executions == 1


def test_installed_entrypoint_registers_through_real_loader(tmp_path) -> None:
    # No built-ins in this test; external entry-point discovery remains real.
    loader = ToolLoader(test_classes=[])
    registry = ToolRegistry()
    registered = loader.load(ToolContext(config=ToolsConfig(), workspace=str(tmp_path)), registry)
    assert 'text_stats' in registered, 'Install this package with pip -e before running tests'
    assert registry.has('text_stats')
    result = asyncio.run(registry.execute('text_stats', {'text': 'a\nb'}))
    assert json.loads(result) == {'characters': 3, 'lines': 2, 'non_whitespace_characters': 2}
