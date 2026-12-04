---
title: "SLI、SLO 与错误预算"
tags:
  - observability
  - reliability
  - slo
aliases:
  - 服务水平目标
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 运行监控与OTel可观测性/01-可观测性基础/03-SLI、SLO与错误预算.md
translation_route: en/observability-and-monitoring/foundations/03-slis-slos-and-error-budgets
translation_default_route: zh-CN/运行监控与OTel可观测性/01-可观测性基础/03-SLI、SLO与错误预算
---

# SLI、SLO 与错误预算

> [!abstract] 核心心智模型
> - **SLI 是“站在用户视角数清好事件与合格事件”的契约，SLO 是窗口目标，SLA 是带赔偿后果的外部合同**：绝不从现成的 CPU/内存指标倒推用户满意度。
> - **多轮 Agent 需要互补的 SLI 组合（可用性 + TTFT/完成延迟 + 质量 + 安全）**：不要指望单个 `HTTP 200` 或盲目追求 `100%` 目标解决所有问题；高危安全越权走零容忍硬门，不放进普通错误预算里消耗。
> - **错误预算燃烧率（Burn Rate）是“当前烧钱速度”，绝不等于“剩余错误预算比例”**：短窗（如 5 分钟）抓突发、长窗（如 60 分钟）滤抖动，两窗同时过线再发 PAGE。
> - **观察窗口终点（`window_end`）必须显式锁定**：绝不允许用“最后一条到达事件的时间”悄悄滑动窗口，否则上游断流时会把过时旧数据伪装成最新健康窗。

## 问题与直觉：为什么“服务可用性 99.95%”却依然被客户投诉到爆

一家 SaaS 公司的客服 Agent 平台在月度复盘会上自豪地展示了成绩单：API 可用性 99.95%（远超 99.9% 的 SLO）。但客户成功团队直接甩出 40 封投诉邮件：“你们的 Agent 经常卡 18 秒才出第一个字，而且有 12% 的回答根本没查最新订单就胡说八道！”

问题出在团队沿用了传统 REST 微服务的单一可用性 SLI（`non-5xx / total`）：
- **响应太慢**：流式 TTFT 飙到 12 秒，接口最后还是返回了 HTTP 200；
- **答非所问**：工具返回超时，模型降级胡扯了一段礼貌废话，依然记作 HTTP 200；
- **口径黑箱**：运维悄悄把超时请求归类成“用户主动取消”踢出了分母，人为拉高了 SLI。

要让可靠性目标真正保护用户体验，必须从**用户任务成功**出发定义精确的 SLI/SLO 与多窗口错误预算机制。

## 多窗口错误预算燃烧率决策架构

```mermaid
flowchart TD
    EV["合格交互事件流\n显式锁定 window_end + 校验业务事件时龄"] --> SLI["SLI 分类器\n好事件: status 合格 AND latency <= objective"]
    SLI --> SW["短窗口 (例如 5 分钟)\n计算 bad_ratio_short & burn_rate_short"]
    SLI --> LW["长窗口 (例如 60 分钟)\n计算 bad_ratio_long & burn_rate_long"]
    SW --> GATE{"多窗口燃烧率仲裁\n短窗 & 长窗同时超速燃烧?"}
    LW --> GATE
    GATE -->|"短窗 >= Fast 阈值 AND 长窗 >= Fast 阈值"| PG["PAGE (紧急值班)\n快速消耗错误预算，立即遏制/回滚"]
    GATE -->|"仅长窗超慢速燃烧阈值"| TK["TICKET (工作时间处理)\n持续性慢性退化，排期修复"]
    GATE -->|"均在预算内且观测链路新鲜"| OK["OK (允许正常发布节奏)"]
```

## 核心公式与极易混淆的两个概念

### 1. 事件型 SLI

$$
\text{SLI} = \frac{\text{好事件数（Good Events）}}{\text{合格事件总数（Valid Events）}}
$$

公式看起来平平无奇，真正考验功力的是分母与分子的**边界契约**：
- 认证失败（401/403）或客户端恶意畸形 JSON（400）是否计入“合格事件”？通常排除；
- 安全策略**正确拒绝**了一起提示注入攻击，算好事件还是坏事件？必须明确算作**好事件**（安全防护正常工作）；
- **用户主动取消**：只有当客户端取消与服务端超时在遥测中能可靠区分时才允许排除，否则超时会被误标为取消从而虚高 SLI。

### 2. 错误预算与燃烧率（Burn Rate）

若窗口内的 SLO 目标为 $T$（例如 99%，即 $0.99$），则允许的错误预算比例为 $1 - T$（即 $1\%$）。若观测窗口内的实际坏事件比例为 $B$，则当前**燃烧率（Burn Rate）**定义为：

$$
\text{Burn Rate} = \frac{B}{1 - T}
$$

- `Burn Rate = 1.0x`：刚好以“在完整合规窗口（如 28 天）结束时恰好耗尽预算”的匀速燃烧；
- `Burn Rate = 5.0x`：正以允许速率的 5 倍消耗预算（例如在 99% SLO 下，实际坏事件率达到 5%）；
- **绝对不要混淆的两个量**：
  - **燃烧率（Burn Rate）**是**瞬时/短窗口的消耗速度**（类似汽车时速表）；
  - **剩余错误预算比例（Remaining Error Budget）**是**整个完整合规窗口（如滚动 28 天）还剩多少余额**（类似油箱余油表）。
  - 仅凭一个 5 分钟或 60 分钟的事故切片，你**可以**诚实计算燃烧率，但**绝不可能**算出 28 天合规窗口的剩余错误预算！

## AI Agent 的四类互补 SLI 矩阵

| 用户真实期望 | 可计算的 Agent SLI 示例 | 固有局限（必须搭配什么一起看） |
| --- | --- | --- |
| **打得开、不报错** | 合格请求返回非 5xx、非超时、合法 Schema 的比例 | 200 不等于答对；必须搭配质量与安全 SLI |
| **等得住（交互流畅）** | 流式首字延迟（TTFT $\le 1.5\text{s}$）与完整响应时间（$\le 6\text{s}$）均达标的比例 | 首字快但后面卡住 20 秒依然糟糕，两者需同时度量 |
| **真的帮上了忙** | 已回流真值样本中任务成功 / 未人工接管的比例 | 存在标签延迟与抽样偏差，必须与**标签覆盖率**并列显示 |
| **绝不干危险事** | 经审计的零越权写入与零 PII 泄露率 | 高危安全事件采用**零容忍硬门**，绝不放进“允许坏 1%”的普通错误预算 |

## 代码实践：Python 3.12+ 强契约 SLI 与多窗口燃烧率计算器

```python
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal


@dataclass(frozen=True)
class RequestEvent:
    timestamp: datetime
    status: str  # "ok" | "error" | "timeout" | "policy_refused"
    latency_ms: float


@dataclass(frozen=True)
class SloSpec:
    target: float  # e.g. 0.99
    latency_objective_ms: float
    good_statuses: frozenset[str]


def compute_burn_rate(
    events: list[RequestEvent],
    slo: SloSpec,
    window_end: datetime,
    window_minutes: int,
) -> tuple[float, float, int]:
    """在显式锁定 window_end 的窗口内计算坏事件比例与燃烧率。"""
    window_start = window_end - timedelta(minutes=window_minutes)
    in_window = [e for e in events if window_start <= e.timestamp <= window_end]
    if not in_window:
        raise ValueError(f"No events inside [{window_start.isoformat()}, {window_end.isoformat()}]")

    good = sum(
        1
        for e in in_window
        if e.status in slo.good_statuses and e.latency_ms <= slo.latency_objective_ms
    )
    bad_ratio = (len(in_window) - good) / len(in_window)
    error_budget = 1.0 - slo.target
    burn_rate = bad_ratio / error_budget
    return round(bad_ratio, 6), round(burn_rate, 3), len(in_window)


def evaluate_multi_window_burn(
    events: list[RequestEvent],
    slo: SloSpec,
    window_end: datetime,
    fast_page_burn: float = 5.0,
    slow_ticket_burn: float = 1.5,
) -> Literal["OK", "TICKET", "PAGE"]:
    """短窗(5m)与长窗(60m)同时越过快烧线才 PAGE；仅长窗慢烧则发 TICKET。"""
    _, short_burn, _ = compute_burn_rate(events, slo, window_end, window_minutes=5)
    _, long_burn, _ = compute_burn_rate(events, slo, window_end, window_minutes=60)

    if short_burn >= fast_page_burn and long_burn >= (fast_page_burn / 2.0):
        return "PAGE"
    if long_burn >= slow_ticket_burn:
        return "TICKET"
    return "OK"
```

## 错误预算策略：把可靠性从吵架变成规则

SLO 真正落地的关键是提前签好**错误预算治理协议（Error Budget Policy）**——在事故发生前由工程、产品与 SRE 共同敲定：
- **预算充裕**：正常推进功能迭代、Prompt 实验与新模型灰度；
- **预算告急 / 耗尽**：自动冻结高风险非必要特性发布，团队冲刺资源转向可靠性修复、回归补齐与故障演练；**但安全紧急补丁与止血回滚始终保有绿色通道**。

## 自测题

1. **为什么说“100% 可用性 SLO”对于几乎所有在线 Agent 服务都是错误目标？而对于“禁止越权执行资金退款”这类安全约束，为什么又不能套用“99% 错误预算”？**
   <details>
   <summary>查看参考答案与解析</summary>

   ① 对通用可用性与延迟而言，100% SLO 意味着零误差容忍度：底层云网络、LLM 供应商和工具 API 的客观抖动使得 100% 既不可能达成，也会彻底锁死一切正常迭代与灰度实验。② 相反，对于越权退款、PII 外泄等不可逆高损安全风险，绝不能套用“本月还剩 0.8% 错误预算所以还能容忍几次越权”的逻辑——安全底线必须走独立的**零容忍硬控制与立即止血流程**，与普通可用性错误预算严格隔离。
   </details>

2. **如果某个监控脚本只有过去 60 分钟的采样日志，为什么它最多只能报告这 60 分钟的“错误预算燃烧率”，而绝对不应该输出“28 天剩余错误预算还剩 82%”？**
   <details>
   <summary>查看参考答案与解析</summary>

   燃烧率衡量的是**当前时间窗的消耗速率**（`bad_ratio / (1 - T)`），只需当前窗口内的好/坏事件计数即可诚实算出。而“28 天剩余错误预算”需要过去完整 28 天合规窗口内每一分钟的合格事件总量、累计坏事件数、人口口径变更与已批准排除项——凭 60 分钟局部切片强行外推完整月度余额属于伪造指标。
   </details>

3. **为什么在 SLO 告警规则里，“5 分钟短窗与 60 分钟长窗同时超过高燃烧率才 PAGE”显著优于“单看 5 分钟错误率超过 2% 就 PAGE”？**
   <details>
   <summary>查看参考答案与解析</summary>

   单看 5 分钟短窗极易被偶发 30 秒网络毛刺或少量并发重试惊醒值班工程师，迅速引发告警疲劳；而单看 60 分钟长窗在真正突发严重宕机时又发现太慢（滞后探测）。**双窗口与门（AND Gate）**兼顾了“快速发现真实持续故障”与“过滤瞬时毛刺噪声”，且故障恢复后短窗迅速回落也能让告警及时自动解除（Auto-resolve）。
   </details>

## 小结与下一步

掌握了从用户视角定义 SLI、SLO 与多窗口燃烧率后，我们必须直面 AI 系统最独特的盲区：**当 HTTP 全线 200 OK、延迟也正常时，怎样实时捕获任务质量坍塌、安全检查失效、Token 成本失控以及观测盲区？** 进入 [[运行监控与OTel可观测性/02-生产监控/03-质量、安全与成本信号|质量、安全与成本信号]]。

## 参考资料

- [Google SRE Book: Service Level Objectives](https://sre.google/sre-book/service-level-objectives/)（复核于 2026-12-04）
- [Google SRE Workbook: Implementing SLOs](https://sre.google/workbook/implementing-slos/)（复核于 2026-12-04）
- [Google SRE Workbook: Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/)（复核于 2026-12-04）
- [OpenTelemetry Observability Primer](https://opentelemetry.io/docs/concepts/observability-primer/)（复核于 2026-12-04）
