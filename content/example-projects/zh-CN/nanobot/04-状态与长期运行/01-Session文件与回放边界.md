---
title: "Session 文件与回放边界"
tags:
  - nanobot
  - Session
  - JSONL
  - 持久化
lang: zh-CN
translation_key: examples/nanobot/04-状态与长期运行/01-Session文件与回放边界.md
translation_route: en/examples/nanobot/04-state-and-long-running-work/01-session-files-and-replay-boundaries
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/01-Session文件与回放边界
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Session：保存的对话与模型回放不同

Session 有 key、messages、metadata、时间、归档边界和可选 provider_state。`SessionManager` 管缓存和高层操作，`SessionStore` 是存储协议，默认 `JsonlSessionStore` 实现文件持久化。不要把“SessionManager”理解成唯一可用数据库。

## 新版路径与 JSONL

默认存储是 **`<config-dir>/sessions/<workspace-id>/*.jsonl`**，不再是 `<workspace>/sessions/`。workspace 下 `.nanobot/workspace-id` 标识其命名空间。存储根必须位于 agent workspace 外，避免 Agent 普通文件工具直接修改自己的会话数据库；把 config 放在 workspace 内会违反这个约束。

CLI 学习实例令 config 与 workspace 成为同一个 instance 目录里的兄弟项。移动、复制 workspace 或共享存储涉及命名空间认领与迁移，不能简单推断“路径相同就会话相同”。工具读取会话应走明确的会话能力，而非任意文件路径。

JSONL 由元数据、消息和必要的 provider-state 记录构成。每行可独立 JSON 解码，但不代表任意行都可作为消息回放。provider state 是供应商协议的续接信息，不是用户可读的 Memory。

## 为什么 get_history 不是 messages 的别名

回放从已提交摘要边界之后开始，并处理合法起始、孤立工具结果、隐藏标记、命令记录及可选 token/message 限制。摘要存在时，旧记录可以仍保留在 transcript，模型回放却从摘要检查点继续。“模型没看到”不等于“磁盘已删除”。

`add_message()` 追加并更新时间；它不会自动调用存储层。保存使用文件锁、临时文件与替换，特定路径还处理检查点侧文件。原子替换避免半文件可见，不代表 Session、Memory 与外部工具副作用构成一个事务。损坏修复也不保证无损，先保留副本再研究恢复。

## 实践与自检

session 实验创建独立 SessionManager，执行两轮并新建 manager 重载。核对 stored_roles、jsonl_files 与 second_request。脚本结束会删除临时数据；若要研究文件格式，在复制版脚本的临时目录上下文结束前设断点，查看 `sessions.sessions_dir`，不要修改真实会话。

再构造一组 assistant tool_calls + tool result，研究 get_history 的合法后缀；用页末 history 与 store 测试核验。**完成依据：**解释存储协议/缓存/回放的分工，指出 system 为什么不作为新增用户历史保存，区分摘要替代与物理删除。主线可继续[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/07-扩展开发/01-新增Tool|Tool 扩展]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/session/manager.py::Session](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L276)
- [nanobot/session/manager.py::Session.get_history](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L344)
- [nanobot/session/manager.py::SessionStore](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L526)
- [nanobot/session/manager.py::JsonlSessionStore](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L548)
- [tests/session/test_session_store.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/session/test_session_store.py)
- [tests/agent/test_session_manager_history.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_session_manager_history.py)
