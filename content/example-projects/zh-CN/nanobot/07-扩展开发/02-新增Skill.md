---
title: "新增 Skill"
tags:
  - nanobot
  - Skill
  - Prompt工程
  - 扩展开发
lang: zh-CN
translation_key: examples/nanobot/07-扩展开发/02-新增Skill.md
translation_route: en/examples/nanobot/07-extension-development/02-add-a-skill
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/02-新增Skill

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Skill：让指令在正确时刻进入上下文

Skill 是 Markdown 工作说明，不能凭空增加 Python 工具或权限。文件位置是 `<agent-workspace>/skills/<name>/SKILL.md`。正式身份契约要求 frontmatter 的 name 与目录名相同，使用小写字母、数字和单连字符，长度 ≤64；description 非空且 ≤1024 字符。

当前目录扫描/`load_skill` 并不会统一把所有不合规本地文档拒绝掉；`valid_skill_metadata` 在插件、导入等路径检查身份。**实际宽松的加载行为**与**新内容应满足的契约**要分开理解。不要通过“能读到无 frontmatter 文件”推导这个格式没有要求。

同名优先级是 workspace → 已启用 Agent Plugin → builtin。disabled 列表和 CLI App 兼容别名也参与过滤。`metadata.nanobot.requires.bins/env` 检查 PATH 和环境变量；声明依赖不会安装依赖。`always: true` 让正文进入常驻上下文。通常只出现名字、description、路径等摘要，模型可以用 read_file 按需读取。

v0.3.5 还支持用户显式 `$skill-name`：SkillsLoader 找到已启用且满足依赖的 Skill，将非 always 的正文装入当前 Turn 的 `explicit_skills` RuntimeContextBlock。这与“模型看到摘要后主动读文件”是两条路径。always 的内容不会在显式块里重复加入。

先做 [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/08-源码实践/04-编写一个Workspace-Skill|离线 Skill 实验]]，观察摘要、显式块和禁用结果。第一次 Skill 可以只要求“按 request → tool → result → response 复查日志”，无需 shell 依赖。真实模型遵循程度需要另外观察；上下文包含文本只证明注入，不能证明模型会遵守每条指令。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/skills.py::SkillsLoader](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/skills.py#L51)
- [nanobot/agent/skills.py::valid_skill_metadata](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/skills.py#L39)
- [nanobot/agent/skills.py::SkillsLoader.build_explicit_skill_runtime_context](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/skills.py#L182)
- [tests/agent/test_skills_loader.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_skills_loader.py)
