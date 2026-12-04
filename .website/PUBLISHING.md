# 公开发布策略（v3.0）

本项目按内容类型分离维护源，全部内容均为 100% 原创中英双语编写，不包含第三方原文复刻或空壳跳转页：

- `../docs-CN/` 与 `../docs-EN/`：严格一一对应的 **33 门正式课程**与双语课程地图（`All of AI.md` / `all-of-ai.md`）；
- `../content/example-resources/{zh-CN,en}/`：各门课程配套的双模/离线可运行 Python 代码、数据 fixture 与 Tier A 回归测试；
- `../content/example-projects/{zh-CN,en}/`：独立综合实战与源码学习项目（`agentforge`、`hello-agents`、`nanobot`），构建后映射至 `examples/<项目>/`；
- `../content/landmarks/{zh-CN,en}/`：18 篇 AI Agent 里程碑原典的双语原创机制导读，构建后映射至 `landmarks/`。

## 双语发布门禁

- 每个中文 Markdown 必须恰好对应一个英文 Markdown。英文源以根级 `translation_key` 指向其中文相对路径，以 `translation_source_hash` 记录当前 LF 归一化中文全文的 SHA-256，并声明 `lang: en`。
- 英文采用自然流畅的技术英语写作，禁止包含中文残留或未完成占位符；术语遵循 `.website/config/translation-glossary.yaml`。
- 中文路径与英文路径分别输出到 `/zh-CN/` 与 `/en/`，根路径默认跳转 `/zh-CN/`，每页均生成 `canonical`、`hreflang` 和 `x-default`。

## 学习路线元数据与 DAG 门禁

- 33 门顶层课程均声明 `ai_learning_schema: 2`、唯一 `ai_learning_id`、受控 8 大 `ai_learning_domain`、唯一 `ai_learning_catalog_order`、显式 `ai_learning_hard_prerequisites` 以及 4 条角色路径的 `order`/`kind`。
- 构建期使用固定版本 YAML AST 解析器校验未知字段、依赖存在性、全图无环、同角色前置可见且更早以及 `core` 前置闭包，并逐字校验 `All of AI.md` 与 `all-of-ai.md` 中的知识域表和角色路径表。

## 版权边界与安全门禁

- **原创导读边界**：`hello-agents`（上游 CC BY-NC-SA 4.0）、`nanobot`（固定 v0.3.5 commit）以及 18 篇里程碑原典均采用 100% 原创讲解、自绘图表与独立代码，保留完整上游署名与官方链接，不复制上游受版权保护的正文或完整源码镜像。
- **动态保鲜合同**：`.website/config/freshness-policy.json` 覆盖全部中文 `content_status: dynamic` 页面并校验双语元数据一致性。
- **静态资源与隐私安全**：Mermaid 11.16.0 与 KaTeX 0.16.47 均自托管为同源静态资源；`scan-public-repository.mjs` 与 `validate-site.mjs` 拒绝高置信凭据、本机绝对路径、禁止扩展名、KaTeX 错误和断链；本地进度默认仅保存在浏览器 `localStorage`，可选云同步通过 Supabase Auth + RLS 实现且不向浏览器暴露任何敏感密钥。
