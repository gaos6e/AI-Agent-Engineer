---
title: "Add a Skill"
tags:
  - nanobot
  - Skill
  - prompt-engineering
  - extension-development
lang: en
translation_key: "examples/nanobot/07-扩展开发/02-新增Skill.md"
translation_route: zh-CN/examples/nanobot/07-扩展开发/02-新增Skill
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/02-新增Skill

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: f08924f0d3dbc26ff538d687495c82857597497336200df51a609f6060c74103
---

# Skills: put instructions into context at the right time

A Skill is a Markdown workflow description. It cannot create Python tools or grant permissions. Store it at `<agent-workspace>/skills/<name>/SKILL.md`. The identity contract requires frontmatter name to match the directory, lowercase letters/digits with single hyphens, at most 64 characters, and a nonempty description of at most 1024 characters.

Directory scanning and `load_skill` do not uniformly reject every malformed local document. `valid_skill_metadata` checks identity in paths such as plugin loading and imports. Distinguish **permissive observed loading** from **the contract new content should satisfy**. Reading a file without frontmatter does not prove that the format has no requirements.

Name precedence is workspace → enabled Agent Plugin → builtin. Disabled entries and CLI App compatibility aliases also affect filtering. `metadata.nanobot.requires.bins/env` checks PATH and environment variables; declaring a dependency does not install it. `always: true` adds the body to persistent context. Otherwise the model usually receives a summary containing identity, description, and path, and may use read_file on demand.

v0.3.5 also supports an explicit user `$skill-name` reference. SkillsLoader resolves enabled Skills with satisfied dependencies, then adds non-always bodies to this Turn's `explicit_skills` RuntimeContextBlock. This differs from a model choosing to read a Skill after seeing its summary. Always-active bodies are not repeated in that explicit block.

Start with the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/04-write-a-workspace-skill|offline Skill lab]] and inspect the summary, explicit block, and disabled case. A first Skill can simply require reviewing request → tool → result → response in a trace, without shell dependencies. A live model's adherence requires separate observation; text in context proves injection, not compliance.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/skills.py::SkillsLoader](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/skills.py#L51)
- [nanobot/agent/skills.py::valid_skill_metadata](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/skills.py#L39)
- [nanobot/agent/skills.py::SkillsLoader.build_explicit_skill_runtime_context](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/skills.py#L182)
- [tests/agent/test_skills_loader.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_skills_loader.py)
