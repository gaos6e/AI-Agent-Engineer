"""Check Skill discovery, explicit injection, and disabled/dependency cases offline.

All files are temporary. This script requires offline_lab.py in the same folder.
"""
from __future__ import annotations

import asyncio
import importlib.metadata
import json
import os
from pathlib import Path
import tempfile
from unittest.mock import patch

from nanobot.agent.loop import AgentLoop
from nanobot.agent.skills import SkillsLoader, parse_skill_metadata, valid_skill_metadata
from nanobot.agent.tools.registry import ToolRegistry
from nanobot.bus.queue import MessageBus
from nanobot.providers.base import LLMResponse
from nanobot.session.manager import SessionManager

from offline_lab import ScriptedProvider

SKILL = """---
name: trace-review
description: Review an Agent trace using request, tool, result, and response evidence.
---

# Trace review

TRACE_REVIEW_BODY: Identify the request, tool call id, tool result, and final response.
Report observations separately from assumptions. Do not invent events absent from the trace.
"""


async def check_skill() -> dict:
    with tempfile.TemporaryDirectory(prefix='nanobot-skill-') as temporary:
        root = Path(temporary)
        workspace = root / 'workspace'
        skill_dir = workspace / 'skills' / 'trace-review'
        skill_dir.mkdir(parents=True)
        (skill_dir / 'SKILL.md').write_text(SKILL, encoding='utf-8')
        builtins = root / 'empty-builtins'
        builtins.mkdir()
        loader = SkillsLoader(workspace, builtin_skills_dir=builtins)
        metadata = parse_skill_metadata(SKILL)
        assert metadata and valid_skill_metadata(metadata, 'trace-review')
        assert not valid_skill_metadata(metadata, 'another-name')
        summary = loader.build_skills_summary()
        assert 'trace-review' in summary and 'TRACE_REVIEW_BODY' not in summary
        block = loader.build_explicit_skill_runtime_context('Use $trace-review on this trace.')
        assert block and block.source == 'explicit_skills' and 'TRACE_REVIEW_BODY' in block.content
        disabled = SkillsLoader(workspace, builtin_skills_dir=builtins, disabled_skills={'trace-review'})
        assert disabled.load_skill('trace-review') is None
        assert disabled.build_explicit_skill_runtime_context('$trace-review') is None

        # Requirements filter discovery without installing anything.
        restricted = SKILL.replace('---\n\n#', 'metadata:\n  nanobot:\n    requires:\n      env: [NANOBOT_LEARNING_MISSING_ENV]\n---\n\n#')
        with patch.dict(os.environ):
            os.environ.pop('NANOBOT_LEARNING_MISSING_ENV', None)
            (skill_dir / 'SKILL.md').write_text(restricted, encoding='utf-8')
            assert not loader.list_skills(filter_unavailable=True)
            assert loader.load_skill('trace-review') is not None  # Raw loading is a different boundary.
            assert loader.build_explicit_skill_runtime_context('$trace-review') is None
        (skill_dir / 'SKILL.md').write_text(SKILL, encoding='utf-8')

        # Verify the body reaches the real AgentLoop's first model request.
        provider = ScriptedProvider([LLMResponse('Trace reviewed offline.')])
        sessions = SessionManager(workspace, sessions_root=root / 'sessions')
        agent = AgentLoop(MessageBus(), provider, workspace, tool_registry=ToolRegistry(),
                          session_manager=sessions, model='offline-model')
        try:
            await agent.process_direct('Use $trace-review to review this trace.', session_key='cli:skill-lab')
            request = provider.requests[0]
            assert 'TRACE_REVIEW_BODY' in json.dumps(request, ensure_ascii=False)
        finally:
            await agent.aclose()
        return {'metadata_valid': True, 'summary_contains_body': False, 'explicit_block_contains_body': True,
                'disabled_injection': False, 'missing_dependency_injection': False,
                'real_loop_request_contains_body': True, 'temporary_data_removed_after_run': True}


def run_skill_lab() -> dict:
    if importlib.metadata.version('nanobot-ai') != '0.3.5':
        raise RuntimeError('This lab requires nanobot-ai==0.3.5')
    with asyncio.Runner() as runner:
        runner.get_loop()
        with patch('socket.socket.connect', side_effect=AssertionError('Network is forbidden')), \
             patch('socket.create_connection', side_effect=AssertionError('Network is forbidden')):
            return runner.run(check_skill())


if __name__ == '__main__':
    print(json.dumps(run_skill_lab(), indent=2))
