---
title: "接入 MCP"
tags:
  - nanobot
  - MCP
  - 扩展开发
lang: zh-CN
translation_key: examples/nanobot/07-扩展开发/03-接入MCP.md
translation_route: en/examples/nanobot/07-extension-development/03-integrate-mcp
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/03-接入MCP

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# MCP：把远端能力接入 Registry

MCP 与 LLM Provider 解决不同问题：前者发现/调用外部工具、资源与 prompts，后者请求模型。这里的 MCPProvider 名称容易误导，它是连接和注册的生命周期管理者，不是 LLMProvider。

配置在 `tools.mcpServers`，每个 server 指定 stdio 的 command/args/env/cwd，或远端 url/type/headers。type 支持 stdio、sse、streamableHttp；省略时由实现推断。Windows 应先用 `Get-Command` 核对可执行文件；args 是参数数组，别把整段 shell 命令塞入 command。stdio server 的 stdout 属于协议，普通日志应发 stderr。

组合入口创建 MCPProvider，连接后将 wrapper 注册到传给 AgentLoop 的同一 ToolRegistry，退出时 aclose。不要假定 `AgentLoop.from_config` 会替你接管 MCP。资源所有者必须覆盖部分连接失败和取消路径。底层连接使用长期存活的 owner task，避免跨 Task 退出传输上下文产生清理错误。

模型名形如 `mcp_<server>_<tool>`，特殊字符经过净化。`enabledTools=["*"]` 开放 tools、resources、prompts；改为限制列表时只注册列出的工具，不再开放 resources/prompts。列表可接受原始工具名或包装后的名。`toolTimeout` 默认30秒，属于工具调用超时，不是模型 stream idle timeout。

**先做不收费验证：**阅读 MCP connection 测试，选成功注册、过滤、取消清理各一个案例；临时 server 只暴露只读 echo，无网络。用 Registry 列表确认 wrapper 名，再调用合法/非法参数，检查超时后连接关闭和子进程结束。远端服务、OAuth 和真实工具副作用是第二阶段；本次教材没有声称验证某个外部 server 或授权流程。

读源码时依次看 config → connect_mcp_servers → MCPToolWrapper → MCPProvider 的关闭路径。远端宣称 read-only 也须核验行为；本地 workspace 限制不会自动沙箱化独立 MCP 子进程。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/tools/mcp.py::connect_mcp_servers](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/mcp.py#L1000)
- [nanobot/agent/tools/mcp.py::MCPToolWrapper](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/mcp.py#L595)
- [nanobot/agent/tools/mcp.py::MCPProvider](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/mcp.py#L1346)
- [nanobot/config/schema.py::MCPServerConfig](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/schema.py#L362)
- [tests/agent/test_mcp_connection.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_mcp_connection.py)
