---
title: "跟踪 Tool Call 与 Session"
tags:
  - nanobot
  - 源码实践
  - ToolCall
  - Session
lang: zh-CN
translation_key: examples/nanobot/08-源码实践/02-跟踪ToolCall与Session.md
translation_route: en/examples/nanobot/08-source-practice/02-trace-a-tool-call-and-session
translation_default_route: zh-CN/examples/nanobot/08-源码实践/02-跟踪ToolCall与Session
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 练习2：工具结果怎么改变下一次请求

先预测：tool 与 invalid 都会请求几次？参数校验失败会不会调用 execute？

```powershell
python (Join-Path $nbExamples "offline_lab.py") --scenario tool
python (Join-Path $nbExamples "offline_lab.py") --scenario invalid
python (Join-Path $nbExamples "offline_lab.py") --scenario session
```

tool 的第二次请求应包含 assistant.tool_calls 与 role=tool；tool_call_id 都是 call-1；结果 characters=3；tool_executions=1。invalid 也有第二次请求，但工具结果是错误且 tool_executions=0。解释为何这是给模型反馈、不是模型 HTTP 重试。跟到 Registry.prepare_call 的拒绝点和 execution.py 的回填点。

在实验副本里将 ToolCallRequest 的 name 改为 CountText，预期不会执行 count_text；Registry 可能给建议，但不能自动改名执行。再把第二个 scripted response 删除，预期脚本暴露额外请求，说明工具结果不是直接等于最终回答。

session 输出应包含 user/assistant/user/assistant 四条持久消息和第二次请求中的第一次 user。断点设在 SessionManager.save 与 JsonlSessionStore.save，对比 JSONL metadata/message/provider_state 的结构；实验临时目录在退出后删除，因此需要在断点时观察，不能退出后寻找已删除文件。不要把原始文件每一行都当成一条模型消息。

**完成依据：**标注两次请求的差异和 ID；合法/非法的执行次数；同 key 重载成功；说明换 key 为什么没有同一历史。提示：scripted 答案不靠历史推理，真正的证据是 requests 和重载 Session，不是答案37。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/tools/registry.py::ToolRegistry.prepare_call](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L110)
- [nanobot/agent/tools/execution.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/execution.py)
- [nanobot/session/manager.py::JsonlSessionStore.save](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L1211)
