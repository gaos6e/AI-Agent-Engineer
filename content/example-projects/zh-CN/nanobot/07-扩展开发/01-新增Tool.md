---
title: "新增 Tool"
tags:
  - nanobot
  - Tool
  - 扩展开发
lang: zh-CN
translation_key: examples/nanobot/07-扩展开发/01-新增Tool.md
translation_route: en/examples/nanobot/07-extension-development/01-add-a-tool
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/01-新增Tool

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Tool：从契约到真实注册

工具定义分三层：模型看到的 `name/description/parameters`，Registry 的参数处理，`execute` 的业务行为。description 帮助模型选择；schema 约束输入；工具实现仍须检查资源权限和业务条件。schema 本身不会阻止 shell、网络或文件副作用。

本课的 `examples/text-stats-tool-plugin` 是独立编写的教学包。`TextStatsTool` 只统计传入字符串：字符数用 Python `len`，不是 token 数或显示宽度；空白按 `str.isspace` 判定；行数按 `splitlines`。先读四个文件：`pyproject.toml`、`nanobot_text_stats/__init__.py`、`tool.py`、`tests/test_tool.py`。

安装的 Python distribution 提供 `nanobot.tools` entry point：键 `text-stats` 是发现身份；类返回的 `text_stats` 才是模型实际调用名。ToolLoader 还扫描内置工具，检查 scope、`enabled(ctx)`、`create(ctx)`，然后注册。插件不能覆盖本次加载的内置同名工具；其他冲突会警告且可能覆盖。直接 `registry.register()` 的同名行为不能代替 Loader 的冲突规则。

`read_only=True` 是作者对行为的声明。默认 `concurrency_safe` 取决于 read_only 和 exclusive；不是自动线程安全证明。不要给有隐藏写入、共享可变状态或不安全客户端的工具随意加这个标志。新增需要依赖的工具可覆盖 `create(ctx)`，从 ToolContext 获取能力；请求身份属于 RequestContext，不能存在跨会话共享实例的普通字段里随意修改。

Registry 先处理参数、校验，再执行；无效参数应证明执行体未被调用。普通异常变成工具错误，取消继续传播。新工具可显式返回 `ToolResult.error(...)`；外部插件的兼容包装还将旧式 `Error:` 字符串识别为失败，因此正常结果别使用这个前缀。

**实施顺序：**直接业务测试 → Registry 正反输入 → 安装 entry point 并经真实 Loader 注册 → scripted Provider 的 tool_call 完整回路。[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/08-源码实践/05-实现一个只读Tool插件|实践页]]给出命令与验收。实际模型选不选这个工具是额外实验，不能取代前四步。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/tools/base.py::Tool](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/base.py#L159)
- [nanobot/agent/tools/loader.py::ToolLoader.load](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/loader.py#L92)
- [nanobot/agent/tools/registry.py::ToolRegistry](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L19)
- [tests/agent/test_tool_loader_entrypoints.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_tool_loader_entrypoints.py)
