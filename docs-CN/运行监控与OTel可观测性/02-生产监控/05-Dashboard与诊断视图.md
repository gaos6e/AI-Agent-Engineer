---
title: "Dashboard 与诊断视图"
tags:
  - observability
  - dashboard
  - opentelemetry
aliases:
  - AI 运行看板
difficulty: intermediate
estimated_minutes: 25
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 运行监控与OTel可观测性/02-生产监控/05-Dashboard与诊断视图.md
translation_route: en/observability-and-monitoring/production-monitoring/05-dashboards-and-diagnostic-views
translation_default_route: zh-CN/运行监控与OTel可观测性/02-生产监控/05-Dashboard与诊断视图
---

# Dashboard 与诊断视图

> [!abstract] 核心心智模型
> - **好 Dashboard 是一条 5 分钟排障路径，而不是塞满 40 张花哨图表的“指标墙”**：先定受众（应急值班 vs 周度质量/FinOps），再按“用户影响 → 范围切片 → RED/USE/GenAI 诊断 → 单次 Trace 证据”四层自上而下排布。
> - **绝不把“无数据（No Data）”画成 `0`**：在安全监控与错误率曲线上，“违规 = 0”代表天下太平，而“采集断流无数据”代表系统失明——两者必须用截然不同的视觉警示呈现。
> - **给每条时间线叠加发布与口径注释（Annotations）**：版本上线、Prompt 变更、模型快照切换、供应商公告与指标口径改版必须打在轴上，同时牢记“时间重合只是线索，不是因果证明”。
> - **保留分布、分母与覆盖率**：延迟报 p50/p95/p99，比率附分子/分母，质量与安全附覆盖率，拒绝误导性的双 Y 轴图表。

## 问题与直觉：为什么一张“40 格大屏”在事故现场毫无用处

很多团队喜欢把所有能采到的指标一股脑堆在一张大屏上：上面是双 Y 轴把“请求数”和“错误率”扭在一起制造虚假相关性，中间只画一条孤零零的“平均延迟”，底下安全违规数一直贴着 `0` 线——其实是因为采集器早挂了 4 小时，图表配置了 `fill(0)`！

真正救命的值班 Dashboard 像急诊室的监护仪：**第一眼确认病人有没有生命危险（用户 SLI 与安全硬门），第二眼锁定病灶在哪个切片（Release / Provider / Task），第三眼看内部器官指标（RED / USE / GenAI Token 与步数），第四眼一键带着相同过滤条件跳进单条 OTel Trace 和关联 Log 抓现场。**

## 四层“概览 → 下钻 → 证据”诊断视图架构

```mermaid
flowchart TD
    HDR["看板顶栏契约\n受众 / 负责人 / 时区 / SLI 口径版本 / 数据新鲜度 / Runbook 入口"] --> L1
    L1["第 1 层：用户影响概览\n可用性与延迟 SLI / 燃烧率 / 安全硬违例 / 质量与标签覆盖 / 观测完整性"] --> L2
    L2["第 2 层：低基数范围切片\n按 env / canary_cohort / release / gen_ai.provider.name / task_type 拆分"] --> L3
    L3["第 3 层：系统与 GenAI 诊断信号\nRED (网关/检索/模型/工具) + USE (队列/池) + Token/缓存/步数 + Collector 自监控"] --> L4
    L4["第 4 层：单次证据下钻 (自动透传时间窗与过滤条件)\n慢/错 OTel Trace 列表 -> invoke_agent/execute_tool Span -> 关联脱敏 Log"]
```

## 看板四层应该放什么、绝对不放什么

| 层级 | 核心视图内容 | 必须伴随的元信息 | 绝对反模式 |
| --- | --- | --- | --- |
| **1. 用户影响概览** | 可用性 SLI、TTFT 与端到端 p50/p95/p99、双窗口燃烧率、安全违例数、质量通过率、每成功任务成本 | 同步展示**标签覆盖率、安全检查覆盖率、业务事件时龄、Collector 导出时龄** | 把 `No Data` 填成 `0`；只展示均值延迟 |
| **2. 范围切片分解** | `canary_cohort`（Canary vs Baseline 对照）、`gen_ai.provider.name`、`gen_ai.request.model`、`task_type`、`status` | 叠加**发布与口径注释竖线**（Prompt / 模型 / 工具 / 策略变更） | 把 `user_id`、`trace_id` 塞进 Metric 下拉框导致查崩 |
| **3. 诊断信号** | 按 RED 看网关/检索/模型/工具；按 USE 看连接池/队列/CPU；按 OTel 看 `gen_ai.usage.*`、缓存命中率、平均 Agent 步数、死循环终止数 | 显式标注**价格表版本**与估算边界 | 用两条独立缩放的双 Y 轴制造“伪视觉相关” |
| **4. 单次证据下钻** | 通过 Exemplar 或上下文透传链接直接跳到过滤好的 OTel Trace 列表、Span 树与结构化 JSON Log | 自动带入 `start`/`end`/`release`/`status=ERROR`，无需值班员重选 | 在全员开放的 Dashboard 直接裸展示原始用户 Prompt |

## 五个让图表“撒谎”的常见视觉陷阱

1. **`fill(0)` 掩盖断流**：当安全检查服务或 Collector 挂掉时，图表把缺失点画成 `0` 线，看起来像“0 错误、0 违规”——正确做法是显式绘制断线（Gap）并点亮醒目的 **`NO DATA / STALE`** 徽章。
2. **双 Y 轴制造伪因果**：把左轴（0～10,000 请求）和右轴（0%～2% 错误率）叠在同一张图上，随意调整刻度就能让任何两条无关曲线看起来“高度同步”。改用上下对齐的共享时间轴子图。
3. **跨口径无缝拼接**：昨天把“好延迟”从 `3s` 改成了 `5s`，曲线瞬间从 94% 跳到 99%，老板以为团队连夜优化了性能——必须在看板上标注口径版本变更竖线，绝不无标记拼接。
4. **隐藏样本量分母**：Canary 只有 4 个请求里错了 1 个，错误率 25% 看起来触目惊心——比率卡片必须同时展示 `1 / 4 (25%)`。
5. **只看总费用不看单位成本**：大促流量翻 3 倍导致总费用涨 3 倍，但每成功任务成本其实稳如磐石——总费用、每请求成本、每成功任务成本必须三联并列。

## 代码实践：生成带完整元数据与断流校验的 Dashboard 面板契约检查

在大型平台中，Dashboard 同样应该以 **Dashboard-as-Code（JSON/YAML + CI 校验）** 管理，用自动化测试卡掉不写单位、漏配覆盖率或把 `null` 填成 `0` 的劣质面板：

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class DashboardPanelSpec:
    panel_id: str
    title: str
    metric_unit: str           # e.g. "ms", "ratio", "usd", "tokens/s"
    null_value_mode: str       # "null" (gap/no-data) | "zero" (FORBIDDEN for safety/error!)
    shows_denominator_or_n: bool
    paired_coverage_panel: str | None
    category: str              # "sli" | "quality" | "safety" | "cost" | "infra"


def lint_dashboard_panels(panels: list[DashboardPanelSpec]) -> list[str]:
    """CI 静态检查看板定义，阻断常见误导图表上线。"""
    errors: list[str] = []
    for p in panels:
        if not p.metric_unit or p.metric_unit in {"score", "value", "none"}:
            errors.append(f"{p.panel_id}: missing explicit physical unit (got {p.metric_unit!r})")
        if p.category in {"sli", "safety", "quality"} and p.null_value_mode == "zero":
            errors.append(
                f"{p.panel_id}: FORBIDDEN null_value_mode='zero' on {p.category} panel; "
                "must surface data gaps explicitly!"
            )
        if p.category in {"quality", "safety"} and not p.paired_coverage_panel:
            errors.append(
                f"{p.panel_id}: {p.category} panel must pair with a label/check coverage panel"
            )
        if p.category in {"sli", "quality"} and not p.shows_denominator_or_n:
            errors.append(f"{p.panel_id}: rate panel must display denominator or sample count n")
    return errors
```

## 自测题

1. **为什么在监控安全违规次数或错误率时，把采集缺失（`No Data`）配置成“补 0 绘制（Fill Zero）”是极度危险的反模式？**
   <details>
   <summary>查看参考答案与解析</summary>

   “测出 0 次违规”与“采集器或安全护栏宕机导致没有任何数据上报”在工程行动上截然相反：前者代表安全，后者代表**观测失明（P1 级事故）**。把缺失点补成 `0` 会制造虚假平安曲线，导致值班人员在系统完全盲飞数小时后才通过客诉发现事故。正确配置是显式断线并触发 `NO DATA / STALE` 告警。
   </details>

2. **Dashboard 时间线上刚出现一条 `release-v2.4 上线` 的注释竖线，紧接着 3 分钟后 p95 延迟飙升了 2 倍。能否立刻断定 `release-v2.4` 就是根因？应该怎么快速验证？**
   <details>
   <summary>查看参考答案与解析</summary>

   **不能直接断定**——时间重合只是高度可疑的相关线索（Correlation），而非因果证明（Causation）。极有可能恰好在同分钟上游 LLM 供应商区域抖动、外部物流 API 限流或某大客户发起突发流量洪峰。正确验证方式是立刻在看板第 2 层对比 **Canary 切片（`release-v2.4`）与同期 Baseline 切片（`release-v2.3`）**：如果只有 `v2.4` 飙升而 `v2.3` 平稳，且慢 Trace 指向新改动代码/Prompt，因果关系才真正成立。
   </details>

3. **为什么给值班应急工程师看的 Incident Dashboard 与给产品负责人看的周度质量/FinOps 看板不应该强行合并成同一张表？**
   <details>
   <summary>查看参考答案与解析</summary>

   两类受众的决策时间尺度与问题完全不同：值班工程师需要在 5 分钟内判断“现在有没有烧预算、要不要立刻回滚、慢在哪个 OTel Span”，需要高刷新率（5m/1h 窗口）、燃烧率、Canary 对照与一键 Trace 下钻；产品负责人关注周/月度趋势、延迟真值回流后的任务质量、单成功任务 ROI 和功能采纳率。强行混在一张大屏里会让应急信号被慢速报表淹没，拖慢 MTTR。
   </details>

## 小结与下一步

做好了四层排障看板，你就能在 5 分钟内顺着 OTel Trace 抓出实时故障。但还有一类比宕机更阴险的退化——**系统完全没有报错，延迟也没涨，但线上输入分布或业务逻辑悄悄变了（漂移），而且真值标签要一周后才回来**。下一节进入 [[运行监控与OTel可观测性/02-生产监控/06-漂移、反馈与标签延迟|漂移、反馈与标签延迟]]。

## 参考资料

- [Google SRE Book: Service Level Objectives](https://sre.google/sre-book/service-level-objectives/)（复核于 2026-12-04）
- [OpenTelemetry Observability Primer](https://opentelemetry.io/docs/concepts/observability-primer/)（复核于 2026-12-04）
- [Prometheus Metric and Label Naming Best Practices](https://prometheus.io/docs/practices/naming/)（复核于 2026-12-04）
- [Prometheus Histograms and Summaries](https://prometheus.io/docs/practices/histograms/)（复核于 2026-12-04）
