"""A deliberately small, read-only Tool used by the learning exercises."""

from __future__ import annotations

import json
from typing import Any

from nanobot.agent.tools.base import Tool, tool_parameters
from nanobot.agent.tools.schema import StringSchema, tool_parameters_schema


@tool_parameters(
    tool_parameters_schema(
        required=["text"],
        text=StringSchema(
            "Text to measure without changing it.",
            min_length=1,
            max_length=20_000,
        ),
    )
)
class TextStatsTool(Tool):
    """Return deterministic statistics for a text value."""

    @property
    def name(self) -> str:
        return "text_stats"

    @property
    def description(self) -> str:
        return (
            "Measure characters, non-whitespace characters, and lines in text. "
            "Use this only when the user asks for exact text statistics."
        )

    @property
    def read_only(self) -> bool:
        return True

    async def execute(self, text: str, **_: Any) -> str:
        payload = {
            "characters": len(text),
            "non_whitespace_characters": sum(not char.isspace() for char in text),
            "lines": len(text.splitlines()) or 1,
        }
        return json.dumps(payload, ensure_ascii=False, sort_keys=True)
