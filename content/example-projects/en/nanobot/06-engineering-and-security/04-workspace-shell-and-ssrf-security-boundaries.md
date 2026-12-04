---
title: "Workspace, shell, and SSRF security boundaries"
tags:
  - nanobot
  - Workspace
  - Shell
  - SSRF
  - security
lang: en
translation_key: "examples/nanobot/06-工程与安全/04-Workspace、Shell与SSRF安全边界.md"
translation_route: zh-CN/examples/nanobot/06-工程与安全/04-Workspace、Shell与SSRF安全边界
translation_default_route: zh-CN/examples/nanobot/06-工程与安全/04-Workspace、Shell与SSRF安全边界
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: b46f51aa8ff7b24b1be33f08b644fd79df6a264ba1ef125013d58a25aba59034
---

# Workspace, shell, and SSRF: one setting is not a complete sandbox

These are implementation boundaries needed for source study. Read-only declarations and prompt compliance are not permission enforcement.

## Files and project scope

`restrictToWorkspace` defaults to false; the learning instance sets it explicitly. WorkspaceScope also distinguishes WebUI restricted/full modes, effective project path, and platform sandbox status. Relative tools ordinarily use the project. Agent Memory/Skills receive capability-specific read access, not access to the entire agent workspace.

Path enforcement must handle normalization, absolute paths, `..`, symlinks/reparse points, and platform differences. Windows case, drives, and UNC differ from POSIX. String-prefix comparisons do not establish directory authorization. Keeping Session storage outside the agent workspace adds another boundary; ordinary file tools should not directly manipulate the Session database.

## Shell permissions differ from file Tools

ExecTool selects platform shell, working directory, environment, timeout, and available sandbox. Windows defaults to PowerShell; cmd uses different syntax. Process-tree/Job Object cleanup governs lifetime, not complete filesystem/network isolation. Linux bwrap and macOS Seatbelt depend on platform/install and cannot be copied to Windows.

restrictToWorkspace and deny patterns do not automatically provide OS enforcement. Inspect `WorkspaceSandboxStatus.enforced/provider/level` and launch behavior, then distinguish policy restrictions from system sandboxing. Plugins, MCP stdio servers, and installed packages are executable code too.

## SSRF and redirects

Network guards check addresses/resolution, private/loopback ranges, and redirects. Specific paths use pinned-DNS transports to align validation and connection targets. ssrfWhitelist creates exemptions; adding an entire private range expands reachability. Proxies and local-service access have additional controls. One URL-string check does not describe all network behavior.

**Offline exercise:** test an in-workspace fixture, `..` escape, disallowed external path, and fictional private URL through guard unit tests rather than real internal requests. Record rejection, function, and permission mode; test allowed and denied paths. This maintenance does not establish a Windows OS sandbox or conduct live service attacks.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/security/workspace_access.py::WorkspaceSandboxStatus](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/security/workspace_access.py#L43)
- [nanobot/security/workspace_policy.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/security/workspace_policy.py)
- [nanobot/security/network.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/security/network.py)
- [nanobot/agent/tools/path_utils.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/path_utils.py)
- [nanobot/agent/tools/shell.py::ExecTool](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/shell.py#L162)
- [tests/security/test_security_network.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/security/test_security_network.py)
