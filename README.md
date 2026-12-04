<p align="center">
  <img src=".website/overlay/quartz/static/icon.svg" width="84" height="84" alt="AI Agent Engineer Logo" />
</p>

<h1 align="center">AI Agent Engineer v3.0</h1>

<p align="center"><strong>面向软件工程师的 100% 原创中英双语 AI Agent 工程知识库与实战路线</strong></p>

<p align="center">
  摒弃空壳资料堆砌与过时框架清单。以第一性原理直觉、双模可运行代码、真实工程取舍与自动化评测门禁为主线，<br />
  系统打通现代 LLM / 推理模型、上下文与记忆、现代 RAG、MCP 2026 / A2A / AG-UI、Coding Agent Harness、Agentic RL 与生产 LLMOps。
</p>

<p align="center">
  <a href="https://gaos6e.github.io/AI-Agent-Engineer/"><img src="https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E9%98%85%E8%AF%BB-GitHub%20Pages-181717?style=for-the-badge&amp;logo=github" alt="在线阅读" /></a>
  <a href="docs-CN/All%20of%20AI.md"><img src="https://img.shields.io/badge/%E8%AF%BE%E7%A8%8B%E5%9C%B0%E5%9B%BE-33%E9%97%A8%E8%AF%BE%20%C2%B7%204%E6%9D%A1%E8%B7%AF%E5%BE%84-6B5EEB?style=for-the-badge" alt="课程地图" /></a>
  <a href="https://github.com/gaos6e/AI-Agent-Engineer/actions/workflows/deploy-pages.yml"><img src="https://github.com/gaos6e/AI-Agent-Engineer/actions/workflows/deploy-pages.yml/badge.svg?branch=main" alt="部署状态" /></a>
</p>

<p align="center">
  <a href="https://gaos6e.github.io/AI-Agent-Engineer/"><strong>立即开始学习</strong></a> · <a href="docs-CN/All%20of%20AI.md">查看完整路线</a> · <a href="content/example-projects/zh-CN/agentforge/index.md">实战 AgentForge</a> · <a href="content/example-projects/zh-CN/hello-agents/index.md">Hello-Agents 导读</a> · <a href="content/landmarks/zh-CN/index.md">18 篇原典导读</a>
</p>

---

## v3.0 全面重构亮点（2026 年 12 月）

- **33 门零空壳精炼课程（8 大知识域）**：彻底清理旧版 308 篇第三方空壳跳转页与碎片微课程，补齐 **Coding Agent & Harness 工程**、**Agent 记忆系统**、**推理模型与 Test-Time Compute**、**MCP 2026-07-28（无状态核心 / Apps / Tasks）**、**A2A v1.0 与 AG-UI**、**2026 主流 Agent SDK 横向对比**、**模型微调与 Agentic RL（SFT/DPO/GRPO）**、**推理引擎与受约束解码（vLLM/SGLang）** 以及 **OpenTelemetry GenAI 可观测性**。
- **第一性原理教学体验**：全课程配齐 Mermaid 架构/状态图、macOS/Linux Bash + Windows PowerShell 跨平台命令、真实生产踩坑剖析与**折叠式自测参考答案**。
- **双模可运行实战 + 3 大综合项目库**：
  - **[AgentForge 旗舰端到端项目](content/example-projects/zh-CN/agentforge/index.md)**：6 大里程碑从零贯通双模 LLM 客户端（`--mode mock` 离线零密钥 + `--mode live` 一键接真实 API）、HITL 检查点、ACL 混合 RAG 与抗投毒记忆、无状态 MCP 2026 服务、Coding Harness 沙箱与 Pass@k/Pass^k + OTel 追踪。
  - **[Hello-Agents 原创架构导读与伴学实验](content/example-projects/zh-CN/hello-agents/index.md)**：围绕 Datawhale 经典开源项目《从零开始构建智能体》的原创 16 章映射、自建轻量框架拆解、GSSC 上下文管道剖析与独立双模实验。
  - **[nanobot v0.3.5 源码学习库](content/example-projects/zh-CN/nanobot/index.md)**：基于真实开源运行时源码的 6 步离线主线与插件开发实战。
- **18 篇里程碑原典导读**：从 ReAct、Toolformer、Generative Agents、MemGPT、GraphRAG、DeepSeek-R1、TAU-bench 一路读到 MCP、A2A/AG-UI、SWE-agent、Claude Code 与 Harness Engineering。
- **Modern Editorial 双主题学习站体验（v3.1）**：浅色暖纸 / 深色黑曜石自动适配（支持 `D` 键切换）、首页交互式 Agent 运行时蓝图与 33 门课程实时筛选、免登录本地章节/课程进度记录（可选 Supabase 云同步）、代码块语言栏一键复制与自动 Bash/PowerShell 选项卡、Mermaid 架构图全屏缩放平移灯箱、右侧目录滚动高亮、专注阅读模式（`Z`）与全站快捷键（`?`）。

## 8 大知识域全景

```mermaid
flowchart LR
    D1["01 工程与模型底座"] --> D2["02 模型、提示、上下文与记忆"]
    D2 --> D3["03 数据工程与现代 RAG"]
    D2 --> D4["04 Agent 运行时与开放协议"]
    D4 --> D5["05 编码、沙箱与多模态 Agent"]
    D4 --> D7["07 框架选型、微调与推理引擎"]
    D3 --> D6["06 评测、数据飞轮与 LLMOps"]
    D5 --> D6
    D6 --> D8["08 安全、隐私与工程治理"]
```

## 四条角色化学习路径

| 角色路径 | 核心交付目标 | 入口 |
| --- | --- | --- |
| **Agent 应用与编码工程师** | 端到端交付有状态、可审批、可恢复的工具型与 Coding Agent | [查看路径顺序](docs-CN/All%20of%20AI.md) |
| **RAG 与知识工程专家** | 交付多模态解析、ACL 隔离、精准引用与 Agentic/GraphRAG 系统 | [查看路径顺序](docs-CN/All%20of%20AI.md) |
| **Agent 平台、安全与可靠性工程师** | 交付具备 OTel 追踪、Pass^k 评测门禁、安全沙箱与推理底座的平台 | [查看路径顺序](docs-CN/All%20of%20AI.md) |
| **多模态与实时交互 Agent 工程师** | 交付低延迟、可打断、会调用工具的实时语音与视觉多模态 Agent | [查看路径顺序](docs-CN/All%20of%20AI.md) |

## 仓库目录结构

- `docs-CN/` 与 `docs-EN/`：严格一一对应的 33 门正式课程与双语课程地图（兼容 Obsidian Vault 与静态站点双端阅读）。
- `content/example-resources/{zh-CN,en}/`：按课程组织的双模/离线可运行 Python 代码、测试与数据 fixture。
- `content/example-projects/{zh-CN,en}/`：三大独立实战与源码学习项目（`agentforge`、`hello-agents`、`nanobot`）。
- `content/landmarks/{zh-CN,en}/`：18 篇 AI Agent 里程碑论文与工程原典的中英双语机制导读。
- `.website/`：基于 Quartz 5 的双语静态学习站构建、UI 组件、质量与安全门禁测试套件。

## 本地预览与验证（维护者）

<details>
<summary>展开查看本地构建与全量验证命令（Bash & PowerShell）</summary>

需要 Node.js 22+（CI 使用 Node.js 24）与 Python 3.11+。

```bash
# 运行全部 Tier A 课程离线测试
python .website/scripts/run-course-tests.py --root .

# 运行网站测试、双语/安全/保鲜门禁与完整构建
cd .website
npm ci
npm test
npm run build
npm run preview
```

```powershell
# 运行全部 Tier A 课程离线测试
python .\.website\scripts\run-course-tests.py --root .

# 运行网站测试、双语/安全/保鲜门禁与完整构建
Set-Location ".website"
npm ci
npm test
npm run build
npm run preview
```

本地预览地址：`http://127.0.0.1:8080/AI-Agent-Engineer/`。详细设计与发布边界见 [`.website/DESIGN.md`](.website/DESIGN.md) 与 [`.website/PUBLISHING.md`](.website/PUBLISHING.md)。

</details>
