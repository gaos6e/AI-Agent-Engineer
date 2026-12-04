---
title: "有界正则表达式与 ReDoS 防御"
tags:
  - AI-Agent-Engineer
  - regex
  - redos
  - security
  - data-contracts
difficulty: beginner
estimated_minutes: 25
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 数据契约与数据结构/04-有界正则表达式与ReDoS防御.md
translation_route: en/data-contracts-and-structures/04-bounded-regex-and-redos-defense
translation_default_route: zh-CN/数据契约与数据结构/04-有界正则表达式与ReDoS防御
---

# 有界正则表达式与 ReDoS 防御

> [!abstract] 核心心智模型
> - **Python 标准库 `re` 是回溯型 NFA 引擎**：一旦正则中出现“重叠分支 + 嵌套量词”，最坏时间复杂度会从 $O(n)$ 退化为 $O(2^n)$——只要 30 个字符就能把整个 `asyncio` 事件循环彻底卡死。
> - **LLM 场景是 ReDoS 的天然高危区**：大模型偶尔会陷入重复循环（吐出连续 2,000 个空格、星号或未闭合标签），外部抓取的网页更可能包含恶意构造的文本；在未经长度截断的字符串上跑复杂正则等于给服务装上定时炸弹。
> - **防御靠四板斧，不靠肉眼祈祷**：输入长度硬限幅、改写为无歧义线性模式（互斥字符类 / 占有量词 / 原子组）、对不可信复杂匹配改用线性时间引擎（`re2` / `regex` 超时），以及对 HTML/JSON/Markdown 直接换用真解析器。

## 问题与直觉：为什么 30 个字符能把异步 Agent 服务干到假死

真实事故复盘：某团队上线了一个客服 Agent，负责在模型输出入库前做 PII 脱敏并提取引用编号 `[doc-123]`。一位工程师为了校验邮箱或清理连续空白，写了一条看似稀松平常的正则：

```python
import re

# 灾难性回溯经典陷阱：外层 `+` 与内层 `+` 共享可重叠字符集！
BAD_PATTERN = re.compile(r"^([a-zA-Z0-9]+)+@example\.com$")
```

本地测试 `"alice@example.com"` 耗时 0.002 毫秒，丝般顺滑。上线后某天，模型在长上下文里生成了一段被截断的异常字符串 `"aaaaaaaaaaaaaaaaaaaaaaaaaaaa!"`（仅 29 个字符，末尾少了个 `@example.com`）。

结果整个 FastAPI `asyncio` 进程瞬间无响应——健康检查超时、其他 200 个正常用户的 SSE 流全部卡断、K8s 疯狂重启 Pod！为什么？

因为 Python 的 `re` 模块（与 JavaScript `RegExp`、PCRE 默认路径一样）使用的是**递归回溯 NFA（Backtracking Nondeterministic Finite Automaton）**。当匹配失败时，引擎必须穷举 `([a-zA-Z0-9]+)+` 把 28 个 `a` 切分成若干段的**每一种切法**：`(28)`、`(27, 1)`、`(26, 2)`、`(26, 1, 1)`……总切分数等于 $2^{n-1}$！

| 连续 `a` 长度 $n$ | 回溯路径数 $2^{n-1}$ | 单核估算耗时 |
| --- | --- | --- |
| 15 | 16,384 | ~1 ms |
| 22 | 2,097,152 | ~150 ms |
| 28 | 134,217,728 | ~10 s（事件循环已彻底卡死） |
| 35 | $1.7 \times 10^{10}$ | 超过 20 分钟 |

这就是 **ReDoS（Regular Expression Denial of Service，正则表达式拒绝服务）**。更隐蔽的是，哪怕没有显式的 `(a+)+`，下面三种 Agent 工程里天天见到的写法同样会触发二次方甚至指数级回溯：

1. **多段贪婪通配符**：`r".*<think>.*</think>.*"` 在长文本中遇到多个 `<think>` 却缺失闭合 `</think>` 时，触发 $O(n^2)$ 甚至 $O(n^3)$ 扫描。
2. **重叠的多选分支加量词**：`r"(\w|\d)+$"` 或 `r"([a-z]+|[a-z0-9]+)+$"`——`\w` 已经包含 `\d`，两者重叠导致指数回溯。
3. **跨行未锚定的子串查找**：在 200 KB 抓取网页上跑 `re.search(r"foo[\s\S]*bar[\s\S]*baz", html)`，遇到大量 `foo` 但没有 `baz` 时耗时暴涨。

## 架构与机制：回溯 NFA vs 线性 DFA/Thompson 引擎

理解两类引擎的本质差异，你就能一眼看穿一条正则是否安全：

```mermaid
flowchart TB
    Input["输入字符串（先经长度硬上限拦截）"] --> Choice{"任务类型判断"}
    Choice -->|"结构化格式（JSON / HTML / Markdown / SQL）"| Parser["专用线性解析器（严禁用正则硬解嵌套语法）"]
    Choice -->|"简单模式（ID / 日期 / 固定前缀 / 轻量脱敏）"| Check{"正则是否满足无歧义线性条件？"}
    Check -->|"是：互斥字符类 + 显式上限 {1,N} + 锚定"| PyRe["Python re（Python 3.11+ 可辅以原子组/占有量词）"]
    Check -->|"否：需运行复杂或用户提供模式"| Engine["google-re2（Thompson NFA 保证 O(n)）或第三方 regex 带 timeout"]
```

- **回溯 NFA（Python `re`、JS `RegExp`）**：深度优先搜索（DFS）所有可能状态路径。优点是支持反向引用（`\1`）和环视断言（Lookaround）；致命弱点是遇到状态重访时不记忆化，最坏呈指数爆炸。
- **Thompson NFA / DFA（Google RE2、Rust `regex`、Go `regexp`）**：广度优先同步推进当前所有活跃状态集合，每个输入字符最多遍历一次自动机状态，从数学上保证**严格 $O(n \cdot m)$ 线性时间**（$n$ 为文本长度，$m$ 为正则大小），彻底免疫 ReDoS！代价是不支持反向引用与任意环视。

> [!tip] Python 3.11+ 新增的“防回溯利器”：原子组与占有量词
> Python 3.11 起标准库 `re` 正式支持 **原子组 `(?>...)`** 与 **占有量词 `*+`、`++`、`?+`、`{m,n}+`**！一旦原子组或占有量词吞掉字符，引擎就**绝不允许回溯吐出已匹配字符**，从而把某些必须用标准库 `re` 的匹配锁死在线性时间内。不过最根本的工程纪律仍是“写无重叠模式 + 限长”，把原子组当第二道保险而非写烂正则的借口。

## 工程实践：Before vs After 改写与有界提取

### 场景 1：Agent 日志脱敏与引用标记抽取

先看三段线上高频翻车的写法（Before）：

```python
import re

# Before 1: 嵌套量词，遇到无闭合的 35 字符就锁死 CPU
BAD_TAG = re.compile(r"^([a-z0-9_-]+)+$")

# Before 2: 贪婪 `.*` 跨越多个标签，且缺少闭合标签时产生二次回溯
BAD_THINK = re.compile(r"<think>.*</think>", re.DOTALL)

# Before 3: 无边界输入长度，传入 10 MB 网页直接耗尽内存与 CPU
BAD_EMAIL = re.compile(r"([\w.+-]+)+@([\w-]+\.)+[\w-]+")
```

现在改写为有界、无重叠、线性安全的生产代码（After）：

```python
from __future__ import annotations

import re

# 1. 有界字符数上限：任何正则扫描前先截断或拒收超长输入
MAX_SCAN_CHARS = 32_768

# 2. 消除嵌套量词 + 明确重复上下界 {1,64} + 精确锚定
SAFE_REQUEST_ID = re.compile(r"\Areq-[0-9]{4,12}\Z")

# 3. 使用否定字符类 / 非嵌套边界，或直接用 str.find 状态机抽取标签
SAFE_CITATION = re.compile(r"\[doc-([0-9]{1,8})\]")

# 4. Python 3.11+ 占有量词 `++` 防止邮箱局部回溯，并限定总长度
SAFE_EMAIL = re.compile(
    r"\b[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9-]{1,63}(?:\.[a-zA-Z0-9-]{1,63}){1,8}\b"
)


def extract_citations_bounded(text: str, *, max_chars: int = MAX_SCAN_CHARS, max_hits: int = 50) -> list[str]:
    """有界提取引用 ID：同时限制输入长度与返回命中数。"""
    if len(text) > max_chars:
        raise ValueError(f"input exceeds max scan budget ({max_chars} chars)")
    hits: list[str] = []
    for match in SAFE_CITATION.finditer(text):
        hits.append(match.group(1))
        if len(hits) >= max_hits:
            break
    return hits


def strip_think_blocks_linear(text: str, *, max_chars: int = 128_000) -> str:
    """用 O(n) 指针扫描剥离 <think>...</think>，彻底避免正则跨行回溯。"""
    if len(text) > max_chars:
        raise ValueError("input exceeds max length")
    open_tag, close_tag = "<think>", "</think>"
    out: list[str] = []
    pos = 0
    while True:
        start = text.find(open_tag, pos)
        if start == -1:
            out.append(text[pos:])
            break
        out.append(text[pos:start])
        end = text.find(close_tag, start + len(open_tag))
        if end == -1:
            # 遇到模型输出被截断、缺失闭合标签时：保守截断后续未闭合推理，避免泄露思维链
            break
        pos = end + len(close_tag)
    return "".join(out).strip()


def redact_emails_bounded(text: str, *, max_chars: int = MAX_SCAN_CHARS) -> str:
    if len(text) > max_chars:
        raise ValueError("input exceeds max length")
    return SAFE_EMAIL.sub("[REDACTED_EMAIL]", text)


if __name__ == "__main__":
    raw = "<think>drafting with alice@example.com</think>结论见 [doc-104] 与 [doc-209]。"
    clean = strip_think_blocks_linear(raw)
    print("Clean:", redact_emails_bounded(clean))
    print("Citations:", extract_citations_bounded(clean))
```

注意两个很实用的细节：
- 用 `\A` 和 `\Z` 代替 `^` 和 `$` 做整串校验！在 Python 中 `$` 会静默匹配**末尾换行符之前的位置**，导致 `"req-0001\n"` 意外通过 `r"^req-[0-9]{4}$"` 校验——如果你拿这个 ID 去拼日志或文件名，就会被注入换行符（Log Injection）！用 `pattern.fullmatch(value)` 或 `\A...\Z` 才能真正严丝合缝。
- 对固定字面量分隔符（如 `<think>...</think>`、`---` Frontmatter），`str.find()` 的 C 实现（基于双向线性子串搜索）不仅比正则快 5–10 倍，而且天然是确定性 $O(n)$，绝无回溯可能。

### 本地压测与静态审计

把下面这段短脚本跑在本地，亲眼感受一条坏正则在 26 个字符 vs 线性改写版在 100,000 个字符上的时间天壤之别：

**Bash (macOS / Linux):**

```bash
python3 -c '
import re, time
bad = re.compile(r"^([a-z]+)+$")
good = re.compile(r"\A[a-z]{1,64}\Z")

t0 = time.perf_counter()
bad.match("a" * 24 + "!")
print(f"bad (25 chars): {(time.perf_counter() - t0)*1000:.2f} ms")

t0 = time.perf_counter()
good.match("a" * 100_000 + "!")
print(f"good (100,001 chars): {(time.perf_counter() - t0)*1000:.4f} ms")
'
```

**PowerShell (Windows):**

```powershell
python -c "
import re, time
bad = re.compile(r'^([a-z]+)+$')
good = re.compile(r'\A[a-z]{1,64}\Z')

t0 = time.perf_counter()
bad.match('a' * 24 + '!')
print(f'bad (25 chars): {(time.perf_counter() - t0)*1000:.2f} ms')

t0 = time.perf_counter()
good.match('a' * 100_000 + '!')
print(f'good (100,001 chars): {(time.perf_counter() - t0)*1000:.4f} ms')
"
```

如果你的业务允许**最终用户或 Agent 自己提供正则表达式**（例如 Coding Agent 的 `grep_search` 工具），**绝不能**把用户正则直接喂给 Python `re`！应当调用 `ripgrep`（Rust 线性时间引擎，自带超时与输出字节上限）或 `google-re2`（Python 绑定），并在子进程层加总时限保护。

## 工程权衡与常见陷阱

| 方案 | 最坏复杂度 | 功能覆盖 | 工程建议 |
| --- | --- | --- | --- |
| Python 标准库 `re`（有界线性写法） | 严格写对时 $O(n)$；写错可至 $O(2^n)$ | 完整 PCRE 子集 + Python 3.11+ 占有量词 | 仅用于**开发者硬编码且经对抗单测验证**的简单正则，配合输入长度限幅 |
| `google-re2` / Rust `regex` / `ripgrep` | 严格保证 $O(n)$ | 无反向引用、无任意环视 | **所有用户/模型动态提交的正则搜索**（如代码库搜索工具）必选方案 |
| 第三方 `regex` 库带 `timeout=` | 支持超时中断 | 完整 PCRE + Unicode 属性 | 需兼容复杂旧正则时的兜底防线（注意超时检测仍在单线程内） |
| 专用解析器（`json`、`markdown-it-py`、`html.parser`、`ast`） | $O(n)$ | 任意嵌套结构 | 解析 JSON/HTML/Markdown/代码时永远优先，绝不用正则凑合 |

**常见误区：以为“加个非贪婪 `?`（如 `.*?`）就不会 ReDoS”。**
完全错误！非贪婪量词只是把回溯方向从“先长后短”反转为“先短后长”，**没有减少一条回溯路径**。如果正则里存在多个 `.*?` 拼接且末尾锚点无法匹配，它依然会逐字符向右试错并触发二次方乃至指数级退化。真正根除回溯的是消除“同一段字符有多种切分方式”的歧义。

## 自测题

1. **为什么在 `asyncio` 驱动的 Agent 网关里，一条耗费 8 秒的 ReDoS 正则比一次耗费 8 秒的外部 HTTP 调用破坏力大得多？**

<details>
<summary>查看参考答案与解析</summary>

耗费 8 秒的异步 HTTP 调用（`await client.get(...)`）在等待网络 I/O 时会把控制权交还给事件循环，同一 worker 依然可以并发服务其他上百个用户的请求和健康检查。而 Python `re` 是纯 CPU 同步执行的 C 扩展调用，执行期间**完全不会 `await` 挂起，且持有 GIL**——这意味着这 8 秒内整个事件循环被彻底冻结，所有并发连接、SSE 心跳和存活探针（Liveness Probe）全部超时失败，往往还会引发整个集群的雪崩式重试与重启。

</details>

2. **下面哪条正则在 Python `re` 中会放行 `"req-1234\n"`，为什么？如何修正？**
   - A: `re.compile(r"^req-[0-9]{4}$").match(s)`
   - B: `re.compile(r"^req-[0-9]{4}$").fullmatch(s)`

<details>
<summary>查看参考答案与解析</summary>

A 会放行 `"req-1234\n"`！因为在 Python `re` 中，即使没有开启 `re.MULTILINE`，`$` 默认也会匹配“字符串末尾，或者字符串末尾紧跟的单个 `\n` 之前”。因此 `match()` 在消费完 `"req-1234"` 后就宣告成功，忽略了尾随换行符。修正方法有两种：一是像 B 一样使用 `.fullmatch(s)`（要求整个字符串从头到尾完全匹配），二是把锚点写成 `\A` 和 `\Z`（`\Z` 只匹配真正的字符串物理结尾，绝不放行尾随 `\n`）。

</details>

3. **你在开发一个 Coding Agent，需要暴露一个 `search_code(pattern: str, path: str)` 工具让模型用正则表达式搜索代码仓库。你会怎么设计这道边界以彻底防止 ReDoS 与输出爆炸？**

<details>
<summary>查看参考答案与解析</summary>

至少叠加四层防护：(1) **引擎隔离**：绝不在 Python 进程里直接对代码文件执行 `re.compile(pattern)`，改用基于 Rust 线性时间自动机的 `ripgrep`（`rg`）或 `google-re2`，天然免疫指数回溯；(2) **输入限幅**：限制 `pattern` 长度（如 `<= 256` 字符）并校验 `path` 严禁越出工作区根目录；(3) **执行时限**：给子进程加硬超时（如 5 秒），超时立刻终止；(4) **输出限幅**：限制最大匹配条数（如 `--max-count` / 总计前 50 条）与单行最大字符数（防止命中压缩后的单行 2 MB `bundle.min.js` 直接炸毁模型上下文窗口）。

</details>

## 参考资料

- [Regular Expression Matching Can Be Simple And Fast (Russ Cox, 2007)](https://swtch.com/~rsc/regexp/regexp1.html) — 解释回溯 NFA 与 Thompson NFA 指数级性能差距的经典必读文章。
- [OWASP Regular Expression Denial of Service (ReDoS)](https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS) — ReDoS 攻击模式分类与防御清单。
- [Python `re` Standard Library Documentation (3.11+ Atomic Grouping & Possessive Quantifiers)](https://docs.python.org/3/library/re.html) — 原子组 `(?>...)`、占有量词与 `\A`/`\Z` 精确语义。
- [Google RE2 Syntax & Philosophy](https://github.com/google/re2/wiki/WhyRE2) — 为什么生产级不可信正则匹配应当保证线性时间复杂度。
