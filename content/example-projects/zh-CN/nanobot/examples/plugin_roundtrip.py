"""Verify an installed text_stats entry point through a real Runner, without API calls."""
import asyncio
import json
import tempfile
from unittest.mock import patch

from nanobot.agent.runner import AgentRunner
from nanobot.agent.tools.context import ToolContext
from nanobot.agent.tools.loader import ToolLoader
from nanobot.agent.tools.registry import ToolRegistry
from nanobot.config.schema import ToolsConfig
from nanobot.providers.base import LLMResponse, ToolCallRequest

from offline_lab import ScriptedProvider, spec


async def roundtrip():
    with tempfile.TemporaryDirectory(prefix='nanobot-plugin-') as workspace:
        registry = ToolRegistry()
        ToolLoader(test_classes=[]).load(ToolContext(ToolsConfig(), workspace), registry)
        assert registry.has('text_stats'), 'Install text-stats-tool-plugin into this interpreter first'
        provider = ScriptedProvider([
            LLMResponse(None, [ToolCallRequest('stats-1', 'text_stats', {'text': 'a\nb'})], 'tool_calls'),
            LLMResponse('3 code points, 2 lines.'),
        ])
        result = await AgentRunner().run(spec(provider, registry))
        returned = next(m for m in provider.requests[1] if m.get('role') == 'tool')
        assert returned['tool_call_id'] == 'stats-1'
        assert json.loads(returned['content']) == {'characters': 3, 'lines': 2, 'non_whitespace_characters': 2}
        assert result.stop_reason == 'completed'
        return {'registered': registry.tool_names, 'tool_result': returned,
                'requests': len(provider.requests), 'final': result.final_content}


if __name__ == '__main__':
    with asyncio.Runner() as runner:
        runner.get_loop()
        with patch('socket.socket.connect', side_effect=AssertionError('Network is forbidden')), \
             patch('socket.create_connection', side_effect=AssertionError('Network is forbidden')):
            print(json.dumps(runner.run(roundtrip()), indent=2))
