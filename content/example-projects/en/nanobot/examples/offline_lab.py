"""Observe real nanobot 0.3.5 code with scripted responses and no network.

These experiments prove local control flow, not a hosted model's behavior.
Run: python offline_lab.py --scenario all
"""

from __future__ import annotations

import argparse
import asyncio
from copy import deepcopy
import importlib.metadata
import json
from pathlib import Path
import tempfile
from typing import Any
from unittest.mock import patch

from nanobot.agent.loop import AgentLoop
from nanobot.agent.progress_hook import AgentProgressHook
from nanobot.agent.runner import AgentRunner, AgentRunSpec
from nanobot.agent.tools.base import Tool, tool_parameters
from nanobot.agent.tools.registry import ToolRegistry
from nanobot.agent.tools.schema import StringSchema, tool_parameters_schema
from nanobot.bus.queue import MessageBus
from nanobot.events import EventSink
from nanobot.bus.outbound_events import StreamDeltaEvent
from nanobot.providers.base import GenerationSettings, LLMProvider, LLMResponse, ToolCallRequest
from nanobot.session.manager import SessionManager
from nanobot.utils.llm_runtime import LLMRuntime


@tool_parameters(tool_parameters_schema(required=['text'], text=StringSchema('Text to count.', min_length=1)))
class CountTool(Tool):
    def __init__(self):
        self.executions = 0

    @property
    def name(self) -> str:
        return 'count_text'

    @property
    def description(self) -> str:
        return 'Count Python Unicode code points; no files or network.'

    @property
    def read_only(self) -> bool:
        return True

    async def execute(self, text: str, **_: Any) -> str:
        self.executions += 1
        return json.dumps({'characters': len(text)})


class ScriptedProvider(LLMProvider):
    _CHAT_RETRY_DELAYS = (0,)

    def __init__(self, responses: list[LLMResponse], *, blocking: bool = False):
        super().__init__(provider_name='offline-script')
        self.responses = list(responses)
        self.requests: list[list[dict[str, Any]]] = []
        self.entered = asyncio.Event()
        self.cleaned = asyncio.Event()
        self.blocking = blocking

    def get_default_model(self) -> str:
        return 'offline-model'

    async def chat(self, messages, **kwargs) -> LLMResponse:
        self.requests.append(deepcopy(messages))
        self.entered.set()
        if self.blocking:
            try:
                await asyncio.Event().wait()
            finally:
                self.cleaned.set()
        if not self.responses:
            raise AssertionError('Unexpected extra model request')
        return self.responses.pop(0)

    async def chat_stream(self, messages, on_content_delta=None, **kwargs) -> LLMResponse:
        response = await self.chat(messages, **kwargs)
        if on_content_delta and response.content and response.finish_reason != 'error':
            middle = max(1, len(response.content) // 2)
            for chunk in (response.content[:middle], response.content[middle:]):
                if chunk:
                    await on_content_delta(chunk)
        return response


def spec(provider: ScriptedProvider, tools: ToolRegistry, *, events=EventSink()) -> AgentRunSpec:
    return AgentRunSpec(
        initial_messages=[{'role': 'system', 'content': 'Offline learning experiment.'},
                          {'role': 'user', 'content': 'Count abc when requested.'}],
        tools=tools,
        runtime=LLMRuntime(provider, 'offline-model', GenerationSettings(), 200_000),
        max_iterations=3,
        max_tool_result_chars=4_000,
        events=events,
        hook=AgentProgressHook(events, streaming=True) if events.publish else None,
    )


async def runner_case(name: str) -> dict[str, Any]:
    tools = ToolRegistry()
    counter = CountTool()
    tools.register(counter)
    tool_response = LLMResponse(None, [ToolCallRequest('call-1', 'count_text', {'text': 'abc'})], 'tool_calls')
    if name == 'plain':
        responses = [LLMResponse('offline answer')]
    elif name == 'tool':
        responses = [tool_response, LLMResponse('3 characters')]
    elif name == 'invalid':
        tool_response.tool_calls[0].arguments = {'text': ''}
        responses = [tool_response, LLMResponse('The argument was rejected.')]
    elif name == 'retry':
        responses = [LLMResponse('temporary failure', finish_reason='error', error_status_code=503),
                     LLMResponse('recovered')]
    elif name == 'stream':
        responses = [LLMResponse('streamed answer')]
    else:
        raise ValueError(name)
    provider = ScriptedProvider(responses)
    emitted = []

    async def collect(event) -> None:
        emitted.append(event)

    result = await AgentRunner().run(spec(provider, tools, events=EventSink(collect) if name == 'stream' else EventSink()))
    tool_messages = [m for m in result.messages if m.get('role') == 'tool']
    assert result.stop_reason == 'completed', result.stop_reason
    assert len(provider.requests) == (1 if name in {'plain', 'stream'} else 2)
    if name == 'tool':
        assert tool_messages[0]['tool_call_id'] == 'call-1'
        assert json.loads(tool_messages[0]['content']) == {'characters': 3}
        assert any(m.get('role') == 'tool' for m in provider.requests[1])
    if name == 'invalid':
        assert 'Error' in tool_messages[0]['content']
        assert counter.executions == 0, 'Invalid arguments reached execute'
    else:
        assert counter.executions == (1 if name == 'tool' else 0)
    chunks = [e.content for e in emitted if isinstance(e, StreamDeltaEvent)]
    if name == 'stream':
        assert ''.join(chunks) == result.final_content
    return {'scenario': name, 'requests': provider.requests, 'transcript': result.messages,
            'stop_reason': result.stop_reason, 'chunks': chunks, 'tool_executions': counter.executions}


async def cancel_case() -> dict[str, Any]:
    provider = ScriptedProvider([], blocking=True)
    task = asyncio.create_task(AgentRunner().run(spec(provider, ToolRegistry())))
    await asyncio.wait_for(provider.entered.wait(), timeout=5)
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass
    assert task.cancelled() and provider.cleaned.is_set()
    return {'scenario': 'cancel', 'task_cancelled': task.cancelled(), 'provider_cleaned': provider.cleaned.is_set()}


async def session_case() -> dict[str, Any]:
    with tempfile.TemporaryDirectory(prefix='nanobot-offline-') as temporary:
        root = Path(temporary)
        workspace = root / 'workspace'
        workspace.mkdir()
        sessions = SessionManager(workspace, sessions_root=root / 'sessions')
        provider = ScriptedProvider([LLMResponse('remembered 37'), LLMResponse('37')])
        loop = AgentLoop(MessageBus(), provider, workspace, session_manager=sessions,
                         tool_registry=ToolRegistry(), model='offline-model')
        try:
            first = await loop.process_direct('Remember 37.', session_key='cli:lab')
            second = await loop.process_direct('Which number?', session_key='cli:lab')
            assert first is not None and second is not None
            assert second.content == '37'
            assert any(m.get('role') == 'user' and 'Remember 37.' in str(m.get('content'))
                       for m in provider.requests[1])
            reloaded = SessionManager(workspace, sessions_root=root / 'sessions').get_or_create('cli:lab')
            roles = [m['role'] for m in reloaded.messages]
            assert roles == ['user', 'assistant', 'user', 'assistant'], roles
            files = list(sessions.sessions_dir.glob('*.jsonl'))
            assert len(files) == 1
            return {'scenario': 'session', 'stored_roles': roles,
                    'second_request': provider.requests[1], 'jsonl_files': len(files),
                    'temporary_data_removed_after_run': True}
        finally:
            await loop.aclose()


SCENARIOS = ('plain', 'tool', 'invalid', 'retry', 'stream', 'cancel', 'session')


async def run_scenario(name: str) -> dict[str, Any]:
    if name == 'cancel':
        return await cancel_case()
    if name == 'session':
        return await session_case()
    return await runner_case(name)


def offline_run(name: str) -> list[dict[str, Any]]:
    if importlib.metadata.version('nanobot-ai') != '0.3.5':
        raise RuntimeError('This lab requires nanobot-ai==0.3.5')

    async def run_all():
        return [await run_scenario(item) for item in (SCENARIOS if name == 'all' else (name,))]

    # Windows needs its own loopback socketpair while creating the event loop.
    # Create the loop first; forbid network connections during the experiments.
    with asyncio.Runner() as runner:
        runner.get_loop()
        with patch('socket.socket.connect', side_effect=AssertionError('Network is forbidden in this lab')), \
             patch('socket.create_connection', side_effect=AssertionError('Network is forbidden in this lab')):
            return runner.run(run_all())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scenario', choices=(*SCENARIOS, 'all'), default='all')
    args = parser.parse_args()
    print(json.dumps(offline_run(args.scenario), ensure_ascii=False, indent=2))
