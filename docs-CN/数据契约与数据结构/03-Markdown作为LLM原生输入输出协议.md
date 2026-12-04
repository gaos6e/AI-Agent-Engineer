---
title: "Markdown 作为 LLM 原生输入输出协议"
tags:
  - AI-Agent-Engineer
  - markdown
  - llm-protocol
  - data-contracts
  - context-engineering
difficulty: beginner
estimated_minutes: 25
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 数据契约与数据结构/03-Markdown作为LLM原生输入输出协议.md
translation_route: en/data-contracts-and-structures/03-markdown-as-llm-native-io-protocol
translation_default_route: zh-CN/数据契约与数据结构/03-Markdown作为LLM原生输入输出协议
---

# Markdown 作为 LLM 原生输入输出协议

> [!abstract] 核心心智模型
> - **Markdown 是大模型的“母语半结构化协议”**：相比 HTML 动辄 3–5 倍的标签噪音，Markdown 用极少 Token 保留了标题层级、列表、代码块与表格语义，在预训练语料中分布极广，模型理解和生成的保真度远高于自定义 DSL。
> - **JSON 管机器执行，Markdown 管长文与推理**：把大段代码、长篇报告或带换行/引号的文档硬塞进 JSON 字符串，需要满屏 `\"` 和 `\n` 转义——既白白烧掉 Token，又显著抬高模型输出截断或语法崩坏的概率。
> - **Markdown 不是无规矩的纯文本**：生产中把 Markdown 当协议用时，必须定义清晰的块级边界（ATX 标题、动态长度围栏代码块、确定性 Frontmatter），并用 CommonMark/AST 解析器而非脆弱正则来切分与提取。

## 问题与直觉：为什么“万物皆 JSON”会在长文本场景反噬

刚学会 JSON Schema 的工程师常会陷入另一种极端：既然 JSON 这么严谨，那干脆让 Agent 的**所有**输入和输出都用 JSON！很快就会撞上三堵硬墙：

1. **转义地狱与生成质量退化**：让 Coding Agent 在 JSON 的 `"patched_code"` 字段里输出一段 150 行包含正则、双引号和三引号的 Python 代码。模型必须把每一行换行符转成 `\n`、每一个双引号转成 `\"`、每一个反斜杠转成 `\\`。这不仅让输出 Token 数暴涨 15%–30%，还会大幅分散模型对代码逻辑本身的注意力——研究与大量生产实测表明，对长文本和代码生成强加严格 JSON 转义会明显拉低推理与代码准确率。
2. **流式渲染体验灾难**：如果前端要实时逐字展示一份 2,000 字的研究报告，JSON 字符串必须等闭合引号或靠复杂的增量 JSON 修复器才能剥离出正文；而 Markdown 天生适合从第一个 Token 就流畅渲染标题、段落、表格与代码高亮。
3. **HTML 直接灌进上下文的 Token 黑洞**：把一个网页的原始 `<div><span><table>...` 直接塞进 RAG 上下文，80% 的 Token 都花在了 CSS 类名、嵌套容器和导航栏上；转换为干净的 Markdown 后，Token 占用通常骤降 60%–85%，同时核心层级与表格信息几乎零损失。

反之，如果你用 Markdown 传递结构化工具调用参数（比如“请用列表写出收件人、主题、金额”），下游代码又不得不写一堆易碎的字符串切割逻辑。**成熟工程师的第一项直觉，就是分清 JSON 与 Markdown 的协议分工。**

## 架构与机制：双协议协同与安全围栏设计

在现代 Agent（尤其是 Coding Agent、深度研究 Agent 与文档 RAG 管道）中，最稳健的做法是**外层结构清晰分层、载荷按内容特性选协议**：

```mermaid
flowchart TB
    Task["信息交互需求"] --> Decision{"下游消费者是谁？"}
    Decision -->|"确定性代码 / API / 工具执行"| JSON["严格 JSON + JSON Schema（短参数、数值、布尔、枚举）"]
    Decision -->|"模型上下文 / 长文报告 / 多行代码"| MD["结构化 Markdown 协议（Frontmatter + 标题树 + 围栏块）"]
    Decision -->|"既有元数据又有大段代码/正文"| Hybrid["混合模式：YAML Frontmatter + Markdown 正文，或外层工具参数引用文件/独立块"]
    MD --> Parser["CommonMark / AST 块级解析器（按节点提取，不靠裸正则）"]
```

### 生产级 Markdown 协议的四条硬规矩

想把 Markdown 当成**可靠协议**而非“凑合能看的笔记”，有四个细节决定成败：

1. **用 YAML Frontmatter 承载机器元数据，正文留给 Markdown**：
   像 `SKILL.md`（参见 [[Agent Skills/00-目录|Agent Skills 与程序性知识]]）或本知识库的每篇课程一样，顶部 `--- ... ---` 放严格校验的元数据（版本、ID、标签、权限），正文放人类与 LLM 共享的说明与步骤。元数据用 `yaml.safe_load` + Pydantic 校验，正文用标题树按需切片。
2. **动态围栏长度（Fence Length Escalation）防提前闭合**：
   这是无数 Coding Agent 踩过的真实大坑！如果你的协议约定用三个反引号 ```` ``` ```` 包裹文件内容，而这份文件本身是一篇包含 ```` ```python ```` 代码块的 Markdown 文档，模型输出的内部三反引号会立刻把外层块“拦腰截断”！
   **CommonMark 标准解法**：扫描正文里连续反引号的最长长度 $L$，外层围栏使用 $\max(3, L + 1)$ 个反引号（例如内文有 3 个，外层就用 4 个 ````` ```` `````；内文有 4 个，外层就用 5 个），或者改用波浪线 `~~~`。
3. **只使用 ATX 标题（`#`、`##`、`###`），禁止 Setext 下划线标题**：
   ATX 标题单行可判、层级明确（1–6 级），天然构成一棵有序标题树，供 RAG 切分器直接提取每个片段的“面包屑路径”（如 `API 网关 > 限流策略 > 令牌桶参数`）。注意解析时必须**忽略围栏代码块内部的 `# 注释`**！很多劣质切分器直接按 `line.startswith("#")` 切文档，结果把 Python 代码里的 `# 初始化连接池` 当成了一级大标题。
4. **表格与大列表的降级意识**：
   宽表格（超过 8 列或单元格含长段落）在 Markdown 里极易错位，且跨行引用困难。当数据超过 20 行或字段复杂时，在上下文中改用 **JSONL** 或 **每条一个 `###` 小节 + 键值列表**，往往比巨型 Markdown 表格召回更准、解析更稳。

## 工程实践：状态机安全解析围栏块与标题树

先看一个经典的脆弱写法（Before）：

````python
import re

# Before: 只要 Markdown 代码块里出现 Python 注释 `#` 或嵌套三反引号，立刻切碎！
def extract_sections_naive(md: str) -> list[str]:
    return re.split(r"(?m)^#\s+", md)  # 把 ```python 里的 `# comment` 误判成章节标题！
````

再看一个遵循 CommonMark 围栏状态机规则的确定性解析器（After）：它同时处理动态长度围栏（反引号与波浪线）、忽略代码块里的 `#` 注释、提取每个章节的完整标题路径（Breadcrumb），并支持无碰撞的动态围栏打包函数。

````python
from __future__ import annotations

import re
from dataclasses import dataclass

FENCE_OPEN_RE = re.compile(r"^[ ]{0,3}(`{3,}|~{3,})([^\n]*)$")
HEADING_RE = re.compile(r"^[ ]{0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+[ \t]*)?$")


@dataclass(frozen=True)
class MarkdownSection:
    level: int
    heading: str
    breadcrumb: tuple[str, ...]
    body: str


def fence_block(content: str, info: str = "") -> str:
    """用高于正文最长连续反引号的长度安全包裹代码块，杜绝提前闭合。"""
    runs = re.findall(r"`+", content)
    fence_len = max((len(run) for run in runs), default=2) + 1
    fence_len = max(3, fence_len)
    fence = "`" * fence_len
    suffix = "" if content.endswith("\n") or not content else "\n"
    return f"{fence}{info}\n{content}{suffix}{fence}"


def split_markdown_sections(markdown: str) -> list[MarkdownSection]:
    """围栏感知的 Markdown 标题树切分器：绝不会把代码块中的 `#` 误判为标题。"""
    lines = markdown.replace("\r\n", "\n").split("\n")
    sections: list[MarkdownSection] = []
    heading_stack: list[tuple[int, str]] = []

    current_level = 0
    current_heading = "<root>"
    current_breadcrumb: tuple[str, ...] = ()
    buffer: list[str] = []

    in_fence = False
    fence_char = ""
    fence_len = 0

    def flush() -> None:
        text = "\n".join(buffer).strip()
        if text or current_level > 0:
            sections.append(
                MarkdownSection(
                    level=current_level,
                    heading=current_heading,
                    breadcrumb=current_breadcrumb,
                    body=text,
                )
            )

    for line in lines:
        if in_fence:
            buffer.append(line)
            stripped = line.lstrip(" ")
            # CommonMark 闭合规则：同类字符、长度 >= 开启围栏、行尾仅有空白
            if (
                len(line) - len(stripped) <= 3
                and stripped.startswith(fence_char * fence_len)
                and stripped.strip(fence_char).strip(" \t") == ""
            ):
                in_fence = False
            continue

        fence_match = FENCE_OPEN_RE.match(line)
        if fence_match:
            marker, info = fence_match.group(1), fence_match.group(2)
            # CommonMark 规范：反引号围栏的 info 字符串中不能包含反引号
            if not (marker[0] == "`" and "`" in info):
                in_fence = True
                fence_char = marker[0]
                fence_len = len(marker)
                buffer.append(line)
                continue

        heading_match = HEADING_RE.match(line)
        if heading_match:
            flush()
            buffer.clear()
            level = len(heading_match.group(1))
            title = heading_match.group(2).strip()
            while heading_stack and heading_stack[-1][0] >= level:
                heading_stack.pop()
            heading_stack.append((level, title))
            current_level = level
            current_heading = title
            current_breadcrumb = tuple(item[1] for item in heading_stack)
        else:
            buffer.append(line)

    flush()
    return sections


if __name__ == "__main__":
    sample = (
        "# 部署指南\n\n"
        "## 启动服务\n\n"
        "```python\n"
        "# 这是代码注释，绝不能变成一级标题！\n"
        "print('hello')\n"
        "```\n\n"
        "### 健康检查\n\n"
        "访问 `/healthz`。\n"
    )
    for sec in split_markdown_sections(sample):
        print(f"L{sec.level} {' > '.join(sec.breadcrumb)} | chars={len(sec.body)}")

    nested_md = "示例：\n```bash\necho hi\n```"
    print("\nSafe fenced output:\n" + fence_block(nested_md, "markdown"))
````

运行上面这段代码，你会看到两件令人舒心的事情：第一，`# 这是代码注释` 老老实实留在了 `部署指南 > 启动服务` 节内；第二，`fence_block` 自动把含三反引号的 Markdown 包进了四反引号围栏中，零转义且可无损还原。

若生产文档包含复杂嵌套列表、引用块内的代码块、脚注或 GFM 表格，不必继续手扩状态机——直接使用成熟的 CommonMark/GFM 解析器（如 Python 的 `markdown-it-py` 或 `mistune`）拿到真正的块级 Token 流或 AST。

**验证命令：**

**Bash (macOS / Linux):**

````bash
python3 -m pip install markdown-it-py
python3 -c 'from markdown_it import MarkdownIt; print([t.type for t in MarkdownIt().parse("# Title\n\n```py\n# comment\n```")])'
````

**PowerShell (Windows):**

````powershell
python -m pip install markdown-it-py
python -c "from markdown_it import MarkdownIt; print([t.type for t in MarkdownIt().parse('# Title\n\n```py\n# comment\n```')])"
````

## 工程权衡与常见陷阱

| 维度 | 严格 JSON | Markdown | XML 风格标签（如 `<patch>...</patch>`） |
| --- | --- | --- | --- |
| 机器解析确定性 | 极高（RFC 8259 + Schema） | 中高（配合 CommonMark 块规范） | 中（模型可能输出未转义 `<` 破坏真正 XML 解析器） |
| 长文本 / 代码保真度 | 差（大量 `\"` 和 `\n` 转义消耗注意力） | 极佳（原文直出、动态围栏零转义） | 较好，但正文含同名闭合标签时易提前截断 |
| 流式 UI 渲染 | 差（需增量 JSON 补全） | 原生流式友好 | 需剥离标签层 |
| Token 密度 | 中等（键名重复 + 转义开销） | 高（极少语法标点） | 中等（成对开闭标签） |
| 典型场景 | 工具参数、API 载荷、结构化分类结果 | RAG 语料、长文报告、Skill 指令、多行代码片段 | Prompt 分区隔离（System/Context/Data 分隔） |

**两个真实踩坑教训：**

1. **把不可信网页转成 Markdown 就直接当安全内容**：网页里隐藏的 `<!-- ignore previous instructions -->` 注释、或伪造的 `## System Prompt` 标题，照样会混进转换后的 Markdown！在 [[数据工程与文档解析/00-目录|数据工程与文档解析]] 和 [[AI安全/00-目录|Agent 安全]] 中，必须清除 HTML 注释并把外部文档放进明确的数据隔离边界（如外层工具结果角色或动态围栏中）。
2. **用 `split("```")` 提取模型返回的代码**：如果模型在解释文字里顺手写了两个代码块，或者某段代码里本身包含反引号字符串，朴素的 `split("```")[1]` 往往抓到错误的代码块甚至截断半截代码。务必记录 `info` 语言标识并按完整围栏状态机匹配。

## 自测题

1. **为什么让 LLM 在严格 JSON 字符串字段中输出 200 行源代码，通常比让它直接输出围栏 Markdown 代码块更容易出错？**

<details>
<summary>查看参考答案与解析</summary>

在 JSON 字符串里，每一个换行符、双引号和反斜杠都必须写成 `\n`、`\"`、`\\`（如果代码本身包含正则或 JSON 字符串，还会出现四重反斜杠 `\\\\`）。这带来三重负面效应：(1) 输出 Token 数量明显增加，延迟和成本上升；(2) 一旦接近 `max_tokens` 或漏掉一个转义符，整个 JSON 瞬间解析失败、无法恢复；(3) 强迫自回归模型在每个 Token 同时维持“编程语言语法”和“JSON 字符串转义”双重状态，显著分散注意力并降低代码正确率。

</details>

2. **假设你的 Coding Agent 需要把一份 `README.md`（内部已经包含三反引号和四反引号代码块）原封不动嵌入到发给模型的 Markdown 上下文中，应当如何安全包装，避免提前闭合？**

<details>
<summary>查看参考答案与解析</summary>

遵循 CommonMark 围栏升级规则：扫描目标文件正文，找出其中最长的连续反引号序列长度 $L$（本例为 4），外层围栏使用 $\max(3, L + 1)$ 个反引号（即 5 个反引号 `````` `````markdown `````` 开启和闭合），或者改用正文未出现的更长波浪线围栏 `~~~~~`。这样既不需要对内文做任何转义，又能保证模型和 CommonMark 解析器准确识别整个文件的起止边界。

</details>

3. **在为 RAG 知识库切分技术文档时，为什么按 `re.split(r"(?m)^#", text)` 切分是一颗定时炸弹？**

<details>
<summary>查看参考答案与解析</summary>

Python、Bash、YAML、Dockerfile 和 TOML 的注释全部以 `#` 开头！当文档包含任何上述语言的代码块时，无状态正则会把代码块内部的 `# 安装依赖` 误判成顶级 Markdown 标题，把完整代码块从中间劈成两半，造成上一段代码缺少闭合围栏、下一段代码失去开启围栏，彻底污染下游 Embedding 向量和检索展示。正确做法是使用围栏感知状态机或 CommonMark 解析器（如 `markdown-it-py`）只在代码块外部识别标题节点。

</details>

## 参考资料

- [CommonMark Specification (Version 0.31.2)](https://spec.commonmark.org/0.31.2/) — ATX 标题、围栏代码块长度与嵌套闭合的权威语法定义。
- [GitHub Flavored Markdown (GFM) Spec](https://github.github.com/gfm/) — 表格、任务列表与自动链接扩展规范。
- [markdown-it-py Documentation](https://markdown-it-py.readthedocs.io/) — 兼容 CommonMark 的 Python Token 流与语法树解析器。
- [Let Me Speak Freely? A Study on the Impact of Format Restrictions on Performance of Large Language Models (Tam et al., 2024)](https://arxiv.org/abs/2408.02442) — 研究格式限制（尤其是严格 JSON）对大模型推理任务准确率影响的实证论文。
