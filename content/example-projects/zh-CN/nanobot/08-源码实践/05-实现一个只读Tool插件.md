---
title: "实现一个只读 Tool 插件"
tags:
  - nanobot
  - 源码实践
  - Tool
  - Plugin
lang: zh-CN
translation_key: examples/nanobot/08-源码实践/05-实现一个只读Tool插件.md
translation_route: en/examples/nanobot/08-source-practice/05-build-a-read-only-tool-plugin
translation_default_route: zh-CN/examples/nanobot/08-源码实践/05-实现一个只读Tool插件
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 练习5：安装、发现并修改一个完整 Tool

沿用独立学习环境，先确认 nanobot-ai=0.3.5。资源包路径在 examples 下，安装只修改学习虚拟环境。

```powershell
$nbPlugin = Join-Path $nbExamples "text-stats-tool-plugin"
python -m pip install -e "$nbPlugin[test]"
python -m pytest -q (Join-Path $nbPlugin "tests")
python (Join-Path $nbExamples "plugin_roundtrip.py")
```

六项测试分别检查 schema、只读/并发声明、确定统计、字符串边界、Registry 在无效参数时不执行、安装 entry point 经真实 Loader 注册。roundtrip 用 fake Provider 请求 text_stats，真实 Runner 执行并把 stats-1 的 tool result 回填到第二份请求。应得到 characters=3、lines=2、non_whitespace_characters=2，requests=2。无真实 API；仅安装依赖需要联网。

**必须完成一次修改：**新增 words 字段，先定义语义为 `len(text.split())`（按空白切分，不是中文分词），再补带连续空白和中文无空白的测试，调整 description，运行全部六项与新增测试、roundtrip。roundtrip 的精确结果断言也必须同步。解释为什么增加输出字段不需要改输入 schema；若换成输入选项则必须改 schema、拒绝分支和测试。

再设计负面输入：缺 text、空串、20001字符、多余字段均应拒绝且执行计数0；“刚好20000”应成功。read_only 只是承诺，这个统计实现没有文件/网络；以后若加入缓存写入，要重新评估 concurrency_safe 与错误处理。entry-point 名与 tool name 差异见扩展页。

**完成依据：**六项原契约通过、自己的统计变更及有意义的边界测试通过、实际发现与完整 Runner 回路通过。截图或“代码可以导入”不够。真实模型选择行为可选；明确配置不会让模型必然调用。结束可用 `python -m pip uninstall nanobot-text-stats-tool` 撤销学习环境安装，不删除知识库文件。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/tools/loader.py::ToolLoader.load](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/loader.py#L92)
- [nanobot/agent/tools/registry.py::ToolRegistry.execute](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L187)
- [nanobot/agent/runner.py::AgentRunner](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L141)
