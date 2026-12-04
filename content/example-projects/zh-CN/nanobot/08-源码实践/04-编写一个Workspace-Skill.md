---
title: "编写一个 Workspace Skill"
tags:
  - nanobot
  - 源码实践
  - Skill
lang: zh-CN
translation_key: examples/nanobot/08-源码实践/04-编写一个Workspace-Skill.md
translation_route: en/examples/nanobot/08-source-practice/04-write-a-workspace-skill
translation_default_route: zh-CN/examples/nanobot/08-源码实践/04-编写一个Workspace-Skill
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 练习4：验证 Skill 真正进入当前 Turn

运行教学资源 `skill_lab.py`（与 offline_lab.py 放在同一目录）：

```powershell
python (Join-Path $nbExamples "skill_lab.py")
```

它临时创建 trace-review Skill，用真实 SkillsLoader 验证合法身份、摘要不含正文、显式调用含正文、disabled 不注入、缺环境依赖不注入，最后经真实 AgentLoop 检查第一份模型请求包含正文 marker。退出后删除临时 workspace。`summary_contains_body=false` 是预期，不是失败；`real_loop_request_contains_body=true` 才是端到端注入证据。

再独立写一个自己的 Skill，放在专用实例 workspace 的 `skills/trace-review/SKILL.md`，最小内容如下（name 与目录相同，保留可执行的具体要求）：

```markdown
---
name: trace-review
description: Review an Agent trace using request, tool, result, and response evidence.
---

# Trace review

Identify the request, tool call id, tool result, and final response.
Report observations separately from assumptions.
Do not invent events absent from the trace.
```

修改实验副本的 SKILL 常量，加入自己选的唯一 marker，确认 summary 和 explicit RuntimeContextBlock 的差异。把当前消息 `$trace-review` 改成普通“帮我复查”，预测显式块消失，但摘要仍在 system prompt；没有显式块不能证明模型无法按需读取 Skill。尝试 name 与目录不一致，观察 valid_skill_metadata=false，解释为何 raw load 仍可能读取本地文件。

**完成依据：**自己的 Skill 文本、独特 marker 的真实请求证据、无显式调用/禁用/缺依赖三个对照的解释。需要真实模型验证遵循时再运行在线实例，观察是否按步骤复查；本课离线结果不承诺模型服从。源码说明见 [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/07-扩展开发/02-新增Skill|Skill 契约]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/skills.py::SkillsLoader](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/skills.py#L51)
- [nanobot/agent/loop.py::AgentLoop._build_turn](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1865)
