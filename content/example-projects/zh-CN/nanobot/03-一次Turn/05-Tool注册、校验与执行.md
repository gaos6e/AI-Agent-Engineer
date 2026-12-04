---
title: "Tool 注册、校验与执行"
tags:
  - nanobot
  - Tool
  - ToolRegistry
lang: zh-CN
translation_key: examples/nanobot/03-一次Turn/05-Tool注册、校验与执行.md
translation_route: en/examples/nanobot/03-one-turn/05-tool-registration-validation-and-execution
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/05-Tool注册、校验与执行
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Tool：发现、校验、执行是不同步骤

模型看见的是 schema，Python 执行的是已注册的 Tool 实例。安装插件、生成 schema、执行工具三件事要分别验证。

`ToolLoader` 扫描内置模块并加载 `nanobot.tools` entry points，按上下文创建 Tool；`ToolRegistry.register()` 按 tool.name 保存实例并使 schema 缓存失效。schema 按内置工具在前、MCP 工具在后稳定排序，以减少输入无意义变化。直接 register 同名实例会覆盖，插件加载层另有与内置名称冲突的处理，不能假设 registry 总拒绝重名。

## 执行前发生什么

`prepare_call(name, params)` 精确查找工具名；归一化名称只用于错误建议，不用于执行。随后处理合法 JSON/object 包装、cast 参数、validate schema。不合法 JSON、array/scalar 和缺失必填字段应被拒绝，不根据“看起来像”猜出执行参数。

`execute()` 最终调用工具主体，并把普通执行异常转成 `ToolResult.error`；取消仍应传播。`ToolResult` 可携带错误语义，不能只根据字符串以 “Error” 开头判断。Runner 的 `execute_tool_calls()` 安排批次、hook、特殊错误和结果，再按原调用顺序关联 ID。

并发要求 `spec.concurrent_tools` 开启且工具 `concurrency_safe`。基类默认 `read_only=False`；默认 concurrency_safe 为 read_only 且非 exclusive。声明只读是开发者对行为的承诺，框架不会自动证明无副作用。写文件、共享状态或调用外部动作的工具需要单独判断。

## invalid 情形为什么还能继续

模型请求空 text；schema 的 minLength 拒绝；工具主体不执行；错误作为 tool result 进入下一轮，模型可以解释或纠正。工具错误不是模型网络错误。异常恢复、错误的软化策略见工程参考，不应说“所有错误都立即终止”。

**修改任务：**复制 CountTool，加一个执行计数器，断言 invalid 时为 0、tool 时为 1。再把名称改成不存在的字符串，验证出现名称错误。完整插件实践见[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/07-扩展开发/01-新增Tool|新增 Tool]]；主线下一步是[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/06-流式输出、错误与停止|流式与停止]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/tools/loader.py::ToolLoader](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/loader.py#L26)
- [nanobot/agent/tools/registry.py::ToolRegistry.prepare_call](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L110)
- [nanobot/agent/tools/registry.py::ToolRegistry.execute](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L187)
- [nanobot/agent/tools/execution.py::execute_tool_calls](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/execution.py#L56)
- [tests/agent/test_runner_tool_execution.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_tool_execution.py)
