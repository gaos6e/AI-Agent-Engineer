---
title: "Canary、回滚与变更管理"
tags:
  - llmops
  - mlops
  - deployment
  - canary
aliases:
  - LLM Canary 发布
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: LLMOps/02-生产工程/06-Canary、回滚与变更管理.md
translation_route: en/llmops/production-engineering/06-canary-rollback-and-change-management
translation_default_route: zh-CN/LLMOps/02-生产工程/06-Canary、回滚与变更管理
---

# Canary、回滚与变更管理

> [!abstract] 核心心智模型
> - **影子运行（Shadow Traffic）对工具型 Agent 有一条致命陷阱**：如果你的影子副本真的去调用了发邮件、建工单或改数据库工具，它就不再是“无害影子”，而是在给用户制造双倍脏副作用——影子环境必须强制**写工具拦截/沙箱模拟**。
> - **多轮会话必须按 `conversation_id` / `user_id` 做确定性粘性分流（Sticky Routing）**：如果按单次请求随机切 Canary，同一场对话里第 1 轮走老版、第 2 轮走新版，既会把上下文搅成一锅粥，又会彻底污染实验归因。
> - **绝不把“没收到告警”当作自动扩量的唯一条件**：样本量不足、延迟标签未回流或同期对照组不可比时，正确动作是 `PAUSE / INVESTIGATE`，而不是盲目推进到 50%。
> - **回滚永远回滚“整份不可变 Release Manifest”，且区分“回滚旧版”与“降级禁用 LLM/写工具”**。

## 问题与直觉：为什么一次“看似无害的 5% 灰度”让客户收到了两份截然相反的回答

某客服 Agent 上线新版工单流，团队在负载均衡上直接配了一个“5% 按请求随机分流”，还同步开了个影子流量用来测吞吐。半小时内连炸两个雷：

1. **影子副本疯狂发真实邮件**：影子服务复制了 100% 生产流量，虽然丢弃了返回给用户的聊天文本，但忘了屏蔽内部的 `send_followup_email` MCP 工具，导致每位客户都莫名收到两封跟进邮件！
2. **多轮对话“人格分裂”**：第 1 轮命中 95% 老版收集了订单号，第 2 轮碰巧命中 5% 新版（使用了新版工具 Schema 和上下文格式），新旧缓存也互相穿透，结果直接报错退出。

把 MLOps 的渐进发布工程和 Agent 的有状态特性结合起来，才能让每次变更进退自如。

## 影子、Canary 与自动回滚门状态机

```mermaid
flowchart LR
    A["冻结 Immutable Release Manifest\n绑定 candidate_gate_evidence_sha256"] --> B{"离线质量、安全、成本门通过?"}
    B -->|"否"| R["BLOCK 发布并保留证据"]
    B -->|"是"| S["Shadow 影子运行\n写工具强制 Mock/只读沙箱，零外部副作用"]
    S --> C["Sticky Canary 灰度 (1% -> 5% -> 25%)\n按 conversation_id 哈希粘性分流 + 独立缓存分区"]
    C --> D{"安全硬门违例 / 越权 / 隐私失败?"}
    D -->|"是"| I["立即自动 ROLLBACK + 事故响应\n回滚整份 Manifest + 清点外部副作用"]
    D -->|"否"| E{"同期 Control 对照是否满足全部门禁\n且样本量/标签覆盖充分?"}
    E -->|"信号冲突/样本不足/标签滞后"| P["PAUSE / INVESTIGATE\n保持当前比例，绝不宣称成功"]
    E -->|"全部达标"| F{"达到 100% 目标流量?"}
    F -->|"否"| C
    F -->|"是"| G["晋级为新 Baseline + 持续监控漂移"]
```

## 四种发布验证机制的精准对比

| 验证机制 | 候选是否影响真实用户 | 必须配备的隔离防护 | 核心回答的问题 |
| --- | --- | --- | --- |
| **离线回放（Offline Replay）** | 否（历史/合成冻结集） | 按 `family_id` 隔离、禁用在线写工具 | 已知任务与高危回归切片有没有退化？ |
| **影子运行（Shadow Traffic）** | **前提是写工具被彻底拦截/沙箱化** | 所有写工具强制替换为 Dry-run Mock；结果仅落审计库 | 在真实并发分布下，延迟、Token、工具参数与格式是否稳定？ |
| **Canary 灰度发布** | 是（受控小比例：1%→5%→25%） | 会话粘性分流 + 按 `release_id` 隔离缓存 + 同期对照组 | 在真实用户交互闭环中，SLO、安全与成本是否满足自动门禁？ |
| **受控 A/B 实验** | 是（大样本随机对照） | 分层随机、防溢出干扰、统计功效预注册 | 两种健康方案在业务转化/留存上的因果增量有多大？ |

## 防止 Canary 对照组被污染的四条铁律

1. **会话级确定性哈希分流**：用 `sha256(f"{experiment_id}:{conversation_id}")` 取模分配队列，保证同一用户在同一场多轮任务中始终停留在同一版本。
2. **按 `release_id` 隔离所有缓存**：绝不允许 Canary 命中的是 Baseline 写进精确/语义缓存的旧答案，否则你测出来的“无回归”全是假象！
3. **强制同期 Control 对照**：不要把今天的 Canary 和上周二的老基线比（节假日、大促或供应商波动会彻底混杂因果）——必须把同时间窗、同任务分布、同地区的 `canary` 与 `control` 并排比较。
4. **不在证据不足时放量**：只有当 `canary` 与 `control` 的样本量、标签覆盖率、关键切片覆盖率、安全检查覆盖率和标签新鲜度全部跨过最低门槛后，才允许推进到下一阶梯。

## 代码实践：Python 3.12+ 确定性会话粘性分流与写工具影子防线

```python
from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Literal

Cohort = Literal["control", "canary"]


def assign_sticky_cohort(
    experiment_id: str,
    conversation_id: str,
    canary_percent: float,
) -> Cohort:
    """确定性会话级粘性分流：同一 conversation_id 在整个多轮会话内绝不跳版本。"""
    if not (0.0 <= canary_percent <= 100.0):
        raise ValueError("canary_percent must be within [0, 100]")
    digest = hashlib.sha256(f"{experiment_id}:{conversation_id}".encode("utf-8")).digest()
    bucket = int.from_bytes(digest[:4], "big") % 10_000  # 0.01% 精度
    return "canary" if bucket < int(canary_percent * 100) else "control"


@dataclass(frozen=True)
class ToolDispatchPolicy:
    mode: Literal["live", "shadow"]
    write_tools: frozenset[str]


def guard_shadow_tool_execution(policy: ToolDispatchPolicy, tool_name: str) -> Literal["execute", "dry_run_mock"]:
    """影子模式下强制拦截全部外部写工具，防止影子流量向用户双倍发邮件或重复写库。"""
    if policy.mode == "shadow" and tool_name in policy.write_tools:
        return "dry_run_mock"
    return "execute"
```

## 回滚的完整性：区分“回滚旧版”与“紧急降级停用”

- **回滚整份 Manifest**：代码、Prompt、上下文、检索快照、工具 Schema、路由策略和护栏策略一起原子切回上一个已知健康的 `release_id`。
- **回滚不是万能药**：如果故障源头是**上游模型供应商大面积故障**、**第三方被污染的网页数据**或**新发现的零日间接注入攻击**，切回昨天的旧 Release 依然不安全！此时必须果断触发**能力降级开关（Kill Switch）**——关闭写工具、退回只读知识检索或全量转人工坐席。
- **已发生的外部副作用单独补救**：切回旧版不会撤回已经发出的邮件或已经写入的退款单，必须配合事故流程完成审计补偿。

## 自测题

1. **为什么说对“能查日程也能发邮件建会议”的 Agent 做影子运行（Shadow Traffic）时，直接把生产请求复制一份给新版就极可能酿成重大事故？应该如何改造？**
   <details>
   <summary>查看参考答案与解析</summary>

   影子运行“不影响用户”的前提是候选版本**没有任何外部副作用**。如果影子副本直接连着真实 MCP/API 写工具，即使外层丢弃了它的文本回复，它依然会真的在后台创建重复会议、发出重复邮件或修改数据库！必须通过 `ToolDispatchPolicy` 在影子模式下把所有写工具强制路由到 **Dry-run Mock / 只读沙箱**，只记录它“准备调用什么参数”供离线比对。
   </details>

2. **如果某个 5% Canary 实验为了图省事，在网关层按“单次 HTTP 请求随机抛硬币”来分配新旧版本，会对多轮 Agent 造成哪两重破坏？**
   <details>
   <summary>查看参考答案与解析</summary>

   ① **破坏用户体验与上下文一致性**：同一用户在第 1 轮走老版、第 2 轮跳到新版、第 3 轮又跳回老版，新旧版本的提示风格、工具状态格式或记忆结构互相打架，导致对话混乱或报错；② **彻底污染实验归因**：无法把一场多轮任务的最终成败、延迟或用户投诉归因到任何单一版本。必须按 `conversation_id` 或 `user_id` 做确定性哈希粘性分流。
   </details>

3. **列举两种“仅仅把应用回滚到昨天健康的旧 Release Manifest 依然不够安全”的事故场景，并说明正确遏制动作。**
   <details>
   <summary>查看参考答案与解析</summary>

   ① **上游模型供应商出现区域级故障或静默行为退化**：新旧 Release 都调同一供应商，回滚应用代码无法止血，应切换到已预验的跨供应商 `fallback_release` 或降级为非 LLM 只读流程；② **外部知识库被投毒或爆发新型零日间接提示注入**：旧 Release 同样脆弱，回滚后依然会被攻击者操控调写工具，应立即启用 Kill Switch 禁用高危写工具并转人工审批。
   </details>

## 小结与下一步

做好了影子隔离、粘性 Canary 与全量回滚，你已经控住了“自己主动发布”的风险。但还有一类不打招呼的变化——**你什么都没发布，供应商底层模型、API 契约、价格或数据保留策略却悄悄漂移了**。下一节进入 [[LLMOps/02-生产工程/08-持续评测、供应商漂移与治理|持续评测、供应商漂移与治理]]。

## 参考资料

- [Kubernetes Deployments & Rollback](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)（复核于 2026-12-04）
- [Kubernetes Canary Deployments](https://kubernetes.io/docs/concepts/workloads/management/#canary-deployments)（复核于 2026-12-04）
- [OpenAI Production Best Practices](https://developers.openai.com/api/docs/guides/production-best-practices)（复核于 2026-12-04）
