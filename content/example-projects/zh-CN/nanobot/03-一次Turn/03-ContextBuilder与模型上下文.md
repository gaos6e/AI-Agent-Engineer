---
title: "ContextBuilder 与模型上下文"
tags:
  - nanobot
  - ContextBuilder
  - 上下文工程
lang: zh-CN
translation_key: examples/nanobot/03-一次Turn/03-ContextBuilder与模型上下文.md
translation_route: en/examples/nanobot/03-one-turn/03-contextbuilder-and-model-context
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/03-ContextBuilder与模型上下文
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# ContextBuilder：模型输入由谁组织

用户输入不是模型的全部上下文。构建器把身份/指令、Memory、Skill、Session 摘要、历史和当前输入组合；Runner 请求前的治理与 Provider 协议转换还会继续改变实际请求。

## 区分三份消息

| 层 | 来源 | 为什么不同 |
| --- | --- | --- |
| Session 原始记录 | `Session.messages` | 保存对话与内部标记，不是逐次线上 payload |
| 可回放历史 | `Session.get_history()` | 排除不适合回放内容，遵守工具调用与摘要边界 |
| 本轮模型输入 | ContextBuilder + ContextGovernor + Provider | 加 system/当前运行信息，裁剪或压缩，适配协议 |

`TranscriptInput` 是结构化的构建输入，包含 history、current_message、media、current_role、session_summary、runtime_context_blocks。它保留输入边界，由 `build_transcript()` 生成消息列表。当前消息不会为了相同 role 自动并入前一条历史；Provider 自己可能为协议兼容做归一化，这属于另一层。

## System 与 Runtime Context

System prompt 使用模板身份、bootstrap 文件、tool contract、有效项目说明、非默认的 Memory 内容、always Skills、其他 Skills 索引和可用摘要。不是每个 Skill 都全文放进 prompt；普通 Skill 通常先给索引，模型按需读取。

配置的 agent workspace 拥有 SOUL、USER、Memory 和自定义 Skills；Session 可以选另一个 project workspace，其 AGENTS、相对工具路径与 shell 工作目录跟随项目。两者相同时不明显，WebUI 项目切换时尤其要区分。

Runtime Context 通过结构化块附在当前消息，携带本轮路由/时间/goal 等可用能力信息；持久化时会处理内部元信息，避免下一轮不断重复瞬时信息。不能把所有 `_meta` 原样转发线上或公开给客户端。

图片被筛选后可编码为图像块；文档附件通常按阅读能力与引用路径进入，不意味着所有 Provider 都支持同样媒体。媒体细节按需读运行表面。

**实验：**session 的第二个 request 应出现之前的输入和新的 system；stored_roles 没有 system。指出哪些内容来自 history、哪些本轮重新构建。继续到[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/04-AgentRunner的模型工具循环|Runner]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/context.py::TranscriptInput](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context.py#L73)
- [nanobot/agent/context.py::ContextBuilder.build_system_prompt](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context.py#L101)
- [nanobot/agent/context.py::ContextBuilder.build_transcript](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context.py#L276)
- [nanobot/agent/context.py::ContextBuilder.build_current_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context.py#L310)
- [tests/agent/test_context_builder.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_context_builder.py)
