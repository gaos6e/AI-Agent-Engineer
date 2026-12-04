---
title: "Claude Agent SDK：以计算机与 Shell 为中心的 Harness、确定性 Hooks 与进程内 MCP"
tags:
  - ai-agent-engineer
  - Claude-Agent-SDK
  - Harness工程
  - Hooks
  - MCP
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 现代Agent框架与SDK/04-Claude-Agent-SDK.md
translation_route: en/modern-agent-frameworks/04-claude-agent-sdk
translation_default_route: zh-CN/现代Agent框架与SDK/04-Claude-Agent-SDK
---

# Claude Agent SDK：以计算机与 Shell 为中心的 Harness、确定性 Hooks 与进程内 MCP

> [!abstract] 核心心智模型
> - **范式反转：“给 Agent 一台受控计算机，而不是给它写 50 个细碎定制 API”**：Claude Agent SDK（由 Claude Code 运行时内核抽象而来）的核心哲学认为，文件系统、代码搜索（`Glob`/`Grep`）、文本编辑与受限 Bash 是最通用的“元工具”——绝大多数复杂知识工作（排障、审计、数据整理、研发交付）本质上都是在沙箱计算机上执行“搜集上下文 → 采取行动 → 验证结果”的闭环。
> - **概率归模型，确定性归 Hooks**：不要只在 Prompt 里祈求“请千万不要修改 `.env` 或执行 `rm -rf`”。SDK 把策略执行前移为代码级的 **Hooks**（`PreToolUse`、`PostToolUse`、`Stop` 等），在工具真实执行前以确定性规则放行、改写参数或硬拒绝。
> - **进程内 MCP（In-Process MCP Server）消除 IPC 运维痛点**：除了连接外部标准 MCP Server，SDK 允许直接在宿主 Python / TypeScript 进程内用 `@tool` + `create_sdk_mcp_server` 暴露业务工具，零子进程、零序列化网络开销、可直接访问内存连接池。
> - **内置长程上下文管理与沙箱边界**：原生整合 `CLAUDE.md` / `Agent Skills` 渐进式披露、自动上下文压缩（Compaction）、会话持久化恢复（Session Resume）与隔离的子 Agent（Subagents）。

## 问题与直觉：为什么“封装 50 个 RPC 工具”经常输给“文件系统 + Bash + Hooks”

假设你要打造一个“SRE 生产事故根因分析 Agent”。按传统思路，团队往往会吭哧吭哧写 30 个专用工具：`get_nginx_log_by_minute`、`filter_json_field`、`diff_k8s_yaml`、`parse_stacktrace`、`count_5xx_by_pod`……结果上线第一天就卡壳了：运维现场冒出一个没写过专用工具的日志格式，Agent 束手无策；而且 30 个工具的 JSON Schema 光是塞进 System Prompt 就吃掉了 9,000 个 Token，模型选错工具的概率直线上升。

反过来，如果换用 **Claude Agent SDK 的计算机中心 Harness 范式**：
- 你把故障相关的只读日志快照、K8s 清单导出和历史 Runbook 挂载进一个**隔离的临时工作区（容器 / 微虚拟机沙箱）**；
- Agent 只用极少数基础元工具（`Read`、`Grep`、`Glob`、`Bash`）加上几个强类型业务工具（通过进程内 MCP 查指标平台 / 创建工单草稿）；
- Agent 自己写 `jq` / `awk` / Python 脚本完成任意维度的聚合交叉比对，并跑校验脚本验证结论；
- 同时，你的 **`PreToolUse` Hook** 在代码层硬性拦截一切写磁盘越界、访问敏感路径或出网命令，确保自主性被严密关在笼子里。

这就是 Anthropic 在 [[Coding Agent与Harness工程/00-目录|Coding Agent 与 Harness 工程]] 中验证并推广到通用领域的工程路线：**少而精的通用计算原语 + 确定性安全钩子 + 强隔离沙箱**，往往比堆砌几十个僵硬的专用工具泛化能力强一个数量级。

## 架构与机制：Harness 运行时、Hooks 拦截链与进程内 MCP

```mermaid
flowchart TD
    Host["宿主业务服务 (Python / TypeScript)"] --> Opt["ClaudeAgentOptions (allowed_tools / permission_mode / hooks / mcp_servers)"]
    Opt --> Harness["Claude Agent SDK 运行时 Harness"]

    subgraph Loop["自主执行循环 (带自动 Compaction & Session Resume)"]
        Harness --> Model["Claude 模型推理 + 渐进加载 Agent Skills"]
        Model --> Call["发起工具调用请求"]
        Call --> Pre{"PreToolUse Hooks (确定性代码拦截)"}
        Pre -- "permissionDecision='deny'" --> FeedErr["返回结构化拒绝原因给模型自我修正"]
        Pre -- "allow / updatedInput" --> Dispatch{"工具分发"}
        Dispatch --> Builtin["内置计算机工具 (Read / Edit / Grep / Glob / Sandboxed Bash)"]
        Dispatch --> InProc["进程内 MCP Server (宿主内存态业务工具)"]
        Dispatch --> ExtMCP["外部标准 MCP Server (stdio / Streamable HTTP)"]
        Dispatch --> Sub["隔离 Subagent (独立上下文窗口)"]
        Builtin --> Post["PostToolUse Hooks (审计日志 / 自动 Linter / 脱敏)"]
        InProc --> Post
        ExtMCP --> Post
        Sub --> Post
        Post --> Model
        FeedErr --> Model
    end

    Model -- "完成任务" --> Stop["Stop Hook (最终验收门禁)"]
    Stop --> Host
```

### 四个必须吃透的核心组件

1. **`query()` vs. `ClaudeSDKClient`（单次任务 vs. 连续双向会话）**
   - 一次性离线任务（例如 CI 中自动审查 PR、定时生成审计报告）使用轻量异步生成器 `query(prompt=..., options=...)`，逐条消费流式事件即可。
   - 多轮交互、需要中途打断（Interrupt）、动态追加用户输入或复用同一常驻会话上下文时，使用有状态异步上下文管理器 `ClaudeSDKClient`，并保留 `session_id` 支持断线后 `resume=session_id` 无缝续跑。
2. **确定性 Hooks 生命周期**
   Prompt 指令是**软约束**（概率生效），Hooks 是**硬约束**（100% 确定性执行）：
   - `PreToolUse`：按 `matcher`（如 `"Bash"`、`"Edit|Write"`）精准拦截，可返回 `deny` 阻断执行并向模型说明策略原因，甚至通过 `updatedInput` 改写危险参数（例如强制给命令注入只读标志）。
   - `PostToolUse`：在工具返回结果进入模型上下文**之前**做确定性后处理——例如自动运行 `ruff`/`pytest`、脱敏意外打印的密钥或记录合规审计日志。
   - `Stop`：在 Agent 宣称“任务完成”准备退出循环时做确定性验收（例如检查目标测试是否真的全部变绿），不达标可以直接把失败摘要打回循环迫使其继续修复。
3. **进程内 MCP（In-Process SDK MCP Server）**
   传统外部 MCP Server 需要单独拉起子进程（`stdio`）或维护远程 HTTP 服务。Claude Agent SDK 提供了 `create_sdk_mcp_server(...)`，让你在同一个 Python 进程里直接注册 `@tool` 函数：工具执行时无需跨进程序列化，还能直接复用主应用的 SQLAlchemy 会话、Redis 客户端或内存缓存，同时对外暴露标准 MCP 工具语义（命名空间如 `mcp__ops__query_slo`）。
4. **原生隔离的子 Agent（Subagents）与 Skills 渐进披露**
   通过 `AgentDefinition` 声明只读子专家（例如 `code-reviewer` 仅允许 `Read`/`Grep`/`Glob`，禁止 `Edit` 和 `Bash`），子 Agent 在**独立上下文窗口**里啃完几万行日志，只把精炼结论返回主会话，避免污染主上下文。同时，项目目录中的 [[Agent Skills/00-目录|Agent Skills]] 可以按需加载，不必在首轮把所有操作手册一次性塞进 Prompt。

## 工程实战代码：带 `PreToolUse` 安全闸门与进程内 MCP 的 SRE 排障 Agent

下面这段 Python 3.12+ 代码展示了 Claude Agent SDK 的完整工程骨架：通过进程内 MCP 注入业务 SLO 查询工具，通过 `PreToolUse` Hook 强拦截危险 Shell 命令，并显式限定工具白名单与最大预算：

```python
from __future__ import annotations

import asyncio
import os
import re
from typing import Any

from claude_agent_sdk import (
    AgentDefinition,
    AssistantMessage,
    ClaudeAgentOptions,
    ClaudeSDKClient,
    HookMatcher,
    ResultMessage,
    TextBlock,
    create_sdk_mcp_server,
    tool,
)

# 1. 确定性安全正则：绝不把“禁止危险命令”仅仅寄托在 System Prompt 上
FORBIDDEN_SHELL_PATTERNS = (
    re.compile(r"\brm\s+-rf\b"),
    re.compile(r"\bcurl\b|\bwget\b"),         # 禁止从排障沙箱外联下载或渗出数据
    re.compile(r"/etc/shadow|\.env\b"),       # 禁止读取敏感凭证文件
    re.compile(r"\bgit\s+push\b|\bkubectl\s+(apply|delete)\b"),
)


# 2. 定义进程内 MCP 工具：零子进程，直接复用宿主服务内存态依赖
@tool(
    "query_service_slo",
    "查询指定微服务在最近时间窗口内的错误率与 P99 延迟指标（只读）。",
    {"service_name": str, "window_minutes": int},
)
async def query_service_slo(args: dict[str, Any]) -> dict[str, Any]:
    service = str(args["service_name"]).strip()
    window = max(5, min(int(args["window_minutes"]), 1440))
    # 生产中此处直接复用宿主进程的 Prometheus / OpenTelemetry 客户端
    snapshot = {
        "service": service,
        "window_minutes": window,
        "error_rate_pct": 4.82,
        "p99_latency_ms": 1480,
        "top_error_code": "UPSTREAM_POOL_EXHAUSTED",
    }
    return {"content": [{"type": "text", "text": str(snapshot)}]}


ops_mcp_server = create_sdk_mcp_server(
    name="ops_telemetry",
    version="1.0.0",
    tools=[query_service_slo],
)


# 3. 确定性 PreToolUse Hook：在 Bash 命令真实执行前拦截违规操作
async def guard_bash_commands(
    input_data: dict[str, Any],
    tool_use_id: str | None,
    context: Any,
) -> dict[str, Any]:
    tool_input = input_data.get("tool_input", {})
    command = str(tool_input.get("command", ""))
    for pattern in FORBIDDEN_SHELL_PATTERNS:
        if pattern.search(command):
            return {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "deny",
                    "permissionDecisionReason": (
                        f"安全策略拦截了命令（命中规则 {pattern.pattern}）。"
                        "请仅使用只读本地分析命令排查当前工作区日志。"
                    ),
                }
            }
    return {}


async def run_incident_triage(workspace_dir: str, incident_brief: str) -> None:
    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("请先设置环境变量 ANTHROPIC_API_KEY 后再运行在线排障示例。")
        return

    options = ClaudeAgentOptions(
        cwd=workspace_dir,
        # 显式最小权限白名单：禁止 Write/Edit，只允许读文件、受控 Bash 与进程内只读 MCP
        allowed_tools=["Read", "Grep", "Glob", "Bash", "mcp__ops__query_service_slo"],
        mcp_servers={"ops": ops_mcp_server},
        # 注册只读子 Agent 用于独立吞吐大日志文件，防止撑爆主上下文
        agents={
            "log-miner": AgentDefinition(
                description="在工作区中批量检索并汇总错误堆栈模式的只读日志分析专家。",
                prompt="仅输出去重后的根因堆栈签名、出现频次与精确文件路径行号。",
                tools=["Read", "Grep", "Glob"],
                model="haiku",
            )
        },
        hooks={
            "PreToolUse": [
                HookMatcher(matcher="Bash", hooks=[guard_bash_commands]),
            ]
        },
        max_turns=12,
        max_budget_usd=1.50,
    )

    async with ClaudeSDKClient(options=options) as client:
        await client.query(incident_brief)
        async for message in client.receive_response():
            if isinstance(message, AssistantMessage):
                for block in message.content:
                    if isinstance(block, TextBlock):
                        print(block.text)
            elif isinstance(message, ResultMessage):
                print(
                    f"[SUMMARY] session={message.session_id} "
                    f"turns={message.num_turns} cost_usd={message.total_cost_usd}"
                )


if __name__ == "__main__":
    asyncio.run(
        run_incident_triage(
            workspace_dir="./incident_snapshot",
            incident_brief="checkout-api 最近 30 分钟错误率飙升，请结合 SLO 指标和本地快照日志定位根因。",
        )
    )
```

### 跨平台安装与启动配置

```bash
# macOS / Linux (Bash)
uv venv && source .venv/bin/activate
uv pip install claude-agent-sdk
export ANTHROPIC_API_KEY="YOUR_API_KEY"
```

```powershell
# Windows (PowerShell)
uv venv; .\.venv\Scripts\Activate.ps1
uv pip install claude-agent-sdk
$env:ANTHROPIC_API_KEY = "YOUR_API_KEY"
```

## 工程权衡与常见避坑

| 维度 | Claude Agent SDK 的核心优势 | 明确局限 / 需搭配解决的问题 |
| --- | --- | --- |
| **最佳适用任务** | 代码生成/重构、SRE 排障、深度研究、文档与数据目录分析等开放式计算机任务 | 极高 QPS、亚秒级延迟、纯单步分类或严格固定 DAG 的后台批处理 |
| **安全治理能力** | `PreToolUse`/`PostToolUse` Hooks + `allowed_tools` + `max_budget_usd` 非常趁手 | **Hooks 不是操作系统沙箱**！生产环境必须把 Agent 运行在隔离容器/微虚拟机（如 E2B / Firecracker / gVisor，参见 [[环境型Agent与沙箱/00-目录\|环境型 Agent、沙箱与 Computer Use]]）中，切勿直接挂载宿主机根目录 |
| **模型与生态锁定** | 与 Claude 模型工具行为、Prompt Caching 和 Skills 深度协同，支持通过 Bedrock / Vertex AI 部署 | **强厂商绑定**：底层运行时紧密围绕 Anthropic Claude 协议构建，不能像 LangGraph 或 OpenAI Agents SDK 那样一行切换给任意开源模型 |
| **状态与审批流** | 支持 `session_id` 会话恢复与权限回调 `can_use_tool` | 若需要跨多天、多人并发、支持任意历史节点分叉重放的业务状态机，仍建议外层使用 LangGraph 或 Temporal，把 Claude Agent SDK 作为其中一个受控执行节点 |

### 三个高频踩坑点

1. **只靠正则挡 Bash 注入却没有 OS 级沙箱**：`guard_bash_commands` 挡得住直接写的 `curl` 和 `rm -rf`，但挡不住模型运行 `python -c "import urllib.request..."` 或 Base64 解码绕过。正则 Hook 只能作为**第一道快速策略护栏与误操作防线**，真正的多租户隔离必须依赖无外网权限、只读根文件系统、最小凭证挂载的容器/微虚拟机沙箱。
2. **忘记配置 `setting_sources` 导致环境漂移**：如果开发机 `~/.claude/` 里放了个人配置或本地 MCP，上线到 CI/生产容器时没显式固定 `setting_sources` 与 `cwd`，会出现“我本地能跑、线上找不到 Skill 或行为不一致”的幽灵差异。生产服务必须显式锁定工作区、工具白名单和配置来源。
3. **无节制允许主 Agent 直接 `Read` 几十 MB 日志文件**：把超大原始日志塞进主会话会迅速触发压缩（Compaction），丢失关键细节。利用 `agents={...}` 把脏活交给廉价小模型子 Agent（如 `haiku` 级只读 `log-miner`）做离线摘要，是控制成本与保真度的关键技巧。

## 自检练习

### 问题 1
上面代码中的 `guard_bash_commands` Hook 拦截了 `curl` 和 `rm -rf`。为什么资深的平台安全工程师仍然会否决“仅靠这个 Hook 就把 Agent 部署在共享生产宿主机上”的方案？请说明至少一种绕过方式和正确的纵深架构。

<details>
<summary>查看参考答案与解析</summary>

**绕过方式举例：**
- 模型（或被间接提示注入劫持的指令）可以直接调用 `python3 -c "import shutil; shutil.rmtree(...)"` 或 `python3 -c "import socket..."`、利用环境变量拼接字符串 `c=cu; ${c}rl ...`，或修改已有脚本再执行，轻松绕过基于命令字符串前缀的静态正则检测。

**正确纵深架构（三层叠加）：**
1. **OS / 虚拟化硬隔离（底线防线）**：在无公网出口（Egress Deny）、非 root、只读挂载代码/日志卷、限定 CPU/内存/磁盘配额的容器或微虚拟机（Firecracker / gVisor / E2B）中运行；
2. **凭证零落地**：不在沙箱环境变量里放生产数据库密码或高权限 Cloud IAM Key，所有敏感业务查询全部经由宿主进程内受控 MCP 工具代理完成；
3. **Hooks 策略审计（业务防线）**：在沙箱之上用 `PreToolUse` / `PostToolUse` 实现细粒度业务规则拦截、结构化错误提示和全量审计日志。

</details>

### 问题 2
在什么情况下应该把工具写成**进程内 MCP（`create_sdk_mcp_server`）**，在什么情况下应该部署为**独立的外部 MCP Server（Streamable HTTP / stdio）**？

<details>
<summary>查看参考答案与解析</summary>

- **优先用进程内 MCP**：工具强依赖宿主应用内存状态（数据库连接池、当前请求的鉴权 Session、内存缓存）、需要极低调用延迟、且只服务于当前这一个 Agent 应用，不想引入额外的服务发现和进程运维负担。
- **优先用独立外部 MCP Server**：工具需要被组织内多个异构 Agent / IDE / 框架复用（如统一的公司 Jira、Confluence、数据仓库只读查询网关），或者工具本身拥有独立的高风险权限边界与发布周期，需要以独立微服务形态通过 OAuth 2.1 与审计网关对外暴露（详见 [[MCP/00-目录|MCP 模型上下文协议（2026）]]）。

</details>

### 问题 3
如果你的业务既有“多天跨部门审批流”，又希望在审批通过后的某一步调用 Claude Agent SDK 自动修复 Git 仓库里的一个 Bug 并提交 PR，应该如何组合框架而不是二选一？

<details>
<summary>查看参考答案与解析</summary>

**采用分层组合架构（外层 Durable Workflow + 内层 Computer-Use Harness）：**
- **外层编排**：用 LangGraph（配合 `PostgresSaver` 与 `interrupt()`）或 Temporal 管理跨天审批、工单状态机、重试策略和失败告警。
- **内层执行节点**：审批通过后，外层节点拉起一个一次性隔离沙箱容器，在容器内运行 Claude Agent SDK（设置严格 `max_turns`、`max_budget_usd` 和 `Stop` 测试验收 Hook）完成代码定位、修改与单测验证，只把生成的 Git Diff 与测试报告作为结构化产物回传给外层状态机，由外层决定是否再次人工 Review 后合并 PR。

</details>

## 参考资料

- [Anthropic Documentation: Claude Agent SDK Overview](https://platform.claude.com/docs/en/agent-sdk/overview) — 官方架构哲学、Python/TypeScript SDK 接口、Hooks 与进程内 MCP 指南。
- [Anthropic Engineering: Building Agents with the Claude Agent SDK](https://www.anthropic.com/engineering/building-agents-with-the-claude-agent-sdk) — 深入阐述“给 Agent 一台计算机”的 Harness 设计循环。
- 关联课程：[[Coding Agent与Harness工程/00-目录|Coding Agent 与 Harness 工程]]、[[环境型Agent与沙箱/00-目录|环境型 Agent、沙箱与 Computer Use]]、[[MCP/00-目录|MCP 模型上下文协议（2026）]]。
