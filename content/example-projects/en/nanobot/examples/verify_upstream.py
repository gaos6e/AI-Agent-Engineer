"""Run the course's selected upstream tests with temporary home/config paths.

Usage: python verify_upstream.py --source-root PATH --group core
Requires editable nanobot-ai==0.3.5, pytest, pytest-asyncio, and aiohttp.
This checks the pinned source before testing; it is not a full upstream suite.
"""
from __future__ import annotations
import argparse
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import tempfile
from unittest.mock import patch

TEST_GROUPS = {'core': ['tests/agent/test_runner_core.py', 'tests/agent/test_runner_tool_execution.py', 'tests/agent/test_runner_runtime_identity.py', 'tests/agent/test_loop_runner_integration.py', 'tests/agent/test_loop_save_turn.py', 'tests/agent/test_loop_concurrency.py', 'tests/agent/test_stop_preserves_context.py', 'tests/agent/test_context_builder.py', 'tests/agent/test_session_atomic.py', 'tests/agent/test_session_manager_history.py', 'tests/agent/test_session_lock_lifecycle.py', 'tests/agent/test_skills_loader.py', 'tests/agent/test_tool_loader_entrypoints.py', 'tests/agent/test_runner_errors.py', 'tests/agent/test_runner_fallback.py', 'tests/agent/test_memory_store.py', 'tests/agent/test_subagent_lifecycle.py', 'tests/agent/test_mcp_connection.py'], 'boundaries': ['tests/session/test_goal_state.py', 'tests/session/test_turn_continuation.py', 'tests/session/test_recovery.py', 'tests/triggers/test_local_triggers.py', 'tests/cron/test_cron_persistence.py', 'tests/cron/test_cron_service.py', 'tests/agent/test_agent_plugins.py', 'tests/channels/test_channel_plugins.py', 'tests/test_openai_api.py', 'tests/test_api_attachment.py', 'tests/test_api_stream.py', 'tests/test_sdk_streaming.py', 'tests/providers/test_provider_retry.py', 'tests/providers/test_llm_response.py', 'tests/providers/test_stream_idle_timeout_config.py', 'tests/security/test_workspace_policy.py', 'tests/security/test_workspace_sandbox.py', 'tests/security/test_security_network.py']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-root', type=Path, required=True)
    parser.add_argument('--group', choices=tuple(TEST_GROUPS), default='core')
    args = parser.parse_args()
    source = args.source_root.expanduser().resolve()
    lock = json.loads(Path(__file__).with_name('version-lock.json').read_text(encoding='utf-8'))
    if importlib.metadata.version('nanobot-ai') != lock['version']:
        raise RuntimeError('Installed nanobot-ai differs from version-lock.json')
    import nanobot
    if Path(nanobot.__file__).resolve() != source / 'nanobot/__init__.py':
        raise RuntimeError('Editable nanobot import does not point to --source-root')
    for name, expected in lock['source_sha256'].items():
        actual = hashlib.sha256((source / name).read_bytes()).hexdigest()
        if actual != expected:
            raise RuntimeError(f'Pinned source changed: {name}')
    import pytest
    from nanobot.config.loader import set_config_path
    previous = Path.cwd()
    with tempfile.TemporaryDirectory(prefix='nanobot-upstream-tests-') as temporary:
        isolated = Path(temporary)
        set_config_path(isolated / 'config.json')
        try:
            os.chdir(source)
            with patch('pathlib.Path.home', return_value=isolated):
                result = pytest.main(['-q', '--tb=short', *TEST_GROUPS[args.group]])
        finally:
            os.chdir(previous)
    return int(result)


if __name__ == '__main__':
    raise SystemExit(main())
