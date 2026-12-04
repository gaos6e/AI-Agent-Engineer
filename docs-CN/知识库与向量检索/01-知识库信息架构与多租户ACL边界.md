---
title: "知识库信息架构：文档树、元数据 Schema 与多租户 ACL 权限边界"
tags:
  - ai-agent-engineer
  - knowledge-base
  - information-architecture
  - multi-tenant
  - acl
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 知识库与向量检索/01-知识库信息架构与多租户ACL边界.md
translation_route: en/knowledge-base-and-retrieval/01-knowledge-base-information-architecture-and-acl
translation_default_route: zh-CN/知识库与向量检索/01-知识库信息架构与多租户ACL边界
---

# 知识库信息架构：文档树、元数据 Schema 与多租户 ACL 权限边界

> [!abstract] 核心心智模型
> - **没有信息架构的知识库就是“一桶散沙”**：扁平地把几万份文件塞进一个默认 Collection 而不建文档树层级、领域分类和版本状态，很快就会陷入同名撞车、新旧打架与权限失控。
> - **元数据分为两类：不可妥协的“安全与生命周期字段”与面向业务的“筛选属性”**：前者（`tenant_id`、`acl`、`status`、`embedding_revision`）必须由服务端鉴权上下文强制锁定且 Fail-Closed，绝不能开放给客户端或 LLM 自由拼接；后者（`product`、`language`、`doc_type`）通过白名单 allow-list 受控暴露。
> - **ACL 权限镜像必须在检索前强制执行（Security Pre-Filtering）**：哪怕某份机密文档的语义得分排全场第一，只要调用方的 `subject_groups` 与文档 `acl` 交集为空，该文档绝不能进入候选列表、重排器、缓存或可观测日志。

## 一、问题与直觉：为什么“先把所有文档导进向量库再说”会迅速反噬？

某中型 SaaS 公司决定搭建内部 AI 知识助手，工程师在第一周用连接器把公司 Confluence、Google Drive、Jira 和客服工单全部同步进了同一个向量集合。上线第一天，员工 A 问了一句：

> “今年 Q4 绩效奖金系数怎么算？”

结果知识助手精准召回并总结了 HR 目录下的一份 `draft-2026-exec-bonus.docx`——那是 CFO 刚写了一半、仅限高管组可见的未发布草稿！紧接着第二天，客户支持人员查询 API 限流规则，系统召回了 2023 年已废弃的 v1 文档，因为那份旧文档字数更长、标题正好叫“API 限流说明”。

这两起事故都不是 Embedding 模型不够强，而是**知识库信息架构（Information Architecture）缺失**导致的必然结果：
1. 没有**文档状态机（`draft` / `published` / `archived`）**，草稿和过期文档直接上阵；
2. 没有**强制继承的文档树与多租户 ACL 权限模型**，高管私有目录被当成全员公开知识检索；
3. 没有**规范化元数据 Schema 与检索路由分区**，不同产品线、不同语言、不同版本的同名文档互相干扰。

## 二、企业知识库三层信息架构模型

生产级 AI 知识库应当像设计良好的文件系统 + 权限目录一样，显式分层建模：

```mermaid
flowchart TB
    Org["租户边界 Tenant\n(强制物理/逻辑分区: tenant_id)"] --> Space["知识空间 Space / Corpus\n(独立 Embedding 空间契约: space_id + model + dim + metric)"]
    Space --> Tree["逻辑文档树 Document Tree\n(Domain / Product / Folder -> 继承默认 ACL 与生命周期策略)"]
    Tree --> Doc["逻辑文档 Document\n(document_id + active_source_revision + status + owner)"]
    Doc --> Sec["结构化章节路径\n(section_path: H1 > H2 > H3)"]
    Sec --> Chunk["检索单元 Chunk / Point\n(继承 tenant_id + acl_snapshot + status + business_filters)"]
```

### 1. 强制把元数据拆为“安全控制面”与“业务筛选面”

把所有元数据混在一个无约束 `dict` 里并允许前端直接传 `filters: {...}` 是极危险的做法！如果允许客户端传 `filters={"tenant_id": "other_corp", "status": "draft"}`，就等于把保险箱钥匙交给调用方。

参考本课配套 [[知识库与向量检索/examples/vector_store/toy_vector_store.py|教学向量存储]] 中的严格边界设计，元数据 Schema 必须硬分三层：

| 字段分类 | 核心字段 | 来源归属 | 客户端/LLM 是否可覆盖？ |
| --- | --- | --- | --- |
| **安全隔离层（Mandatory Security）** | `tenant_id`、`acl`（去重字典序组列表）、`status`（仅在线查 `published`） | **服务端鉴权中间件 + 源系统 ACL 同步** | **严禁！** 缺任意一项立即 Fail-Closed 返回空或抛错 |
| **契约与血缘层（Contract & Lineage）** | `space_id`、`document_id`、`source_revision`、`embedding_revision`、`content_sha256`、`acl_snapshot_sha256` | **摄取与索引控制面自动计算** | 仅用于内部版本校验与引用溯源，不暴露写入口 |
| **业务筛选层（Allow-listed Filters）** | `product`、`language`、`doc_type`、`region`、`effective_year` | **文档树继承 + 受控词表（Controlled Vocabulary）** | **仅限白名单字段可筛选**，拒绝未知键名 |

### 2. 多租户物理隔离 vs. 逻辑隔离选型

| 隔离层级 | 实现方式 | 隔离强度 | 运维成本与资源利用率 | 适用场景 |
| --- | --- | --- | --- | --- |
| **共享索引 + 强制 Payload 预过滤** | 同一个 Collection 内靠 `tenant_id` 索引字段强制过滤 | 中-高（需审计全链路代码与查询拦截器） | 极低，适合数万个小型长尾租户 | 多租户 B2B SaaS 的中小客户池 |
| **单租户独立分区 / Partition Key** | Qdrant Tenant Payload Index / Milvus Partition Key / PG 分区表 | 高（数据物理聚簇，过滤几乎零召回损失） | 低-中（兼顾隔离与海量租户扩展） | **绝大多数成长型多租户 SaaS 首选** |
| **单租户独立 Collection / 独立集群** | 每个大客户独享向量集合甚至独立数据库实例 + 独立 KMS 密钥 | **最高（物理零交叉、一键删库退租）** | 高（租户数超几千时内存与句柄开销剧增） | 金融、政务、医疗大客户（Enterprise Dedicated） |

### 3. 企业 ACL 同步的两种模式与“权限延迟窗口”

企业内部文档权限常由 Okta / Azure AD / Google Workspace / Confluence 维护，如何把复杂嵌套用户组映射到知识库？
- **推模式（Index-Time ACL Expansion）**：索引文档时把允许访问的最小权限主体列表（如 `["group:eng", "group:sec", "user:u_99"]`）扁平化写入每条 Chunk 的 `acl` 字段；查询时从用户 JWT 取出他所属的全部组 `subject_groups`，在向量库做 `acl INTERSECT subject_groups != EMPTY` 过滤。
  - **优点**：查询极快（单次索引过滤完成）；
  - **注意**：需要监听群组变更事件及时更新，且当某个用户组权限变更涉及 10 万篇文档时，切记用上一课学的**仅元数据补丁更新（免重算向量）**！
- **混合模式（粗过滤 + 实时权限引擎复核）**：对极高保密级别文档（如 HR 薪酬、并购资料），先按 `tenant_id + workspace` 粗筛，再把 Top-50 文档 ID 批量送给企业统一权限服务（如 Google Zanzibar / OpenFGA 风格引擎）做 2ms 实时二次鉴权，彻底消除权限同步延迟窗口（注意：被权限引擎拒掉的文档绝不能进入模型上下文）。

## 三、代码实践：强制 Fail-Closed 的元数据与 ACL 门禁校验器

下面用 Python 3.12+ 实现一套生产可用的知识库查询契约校验器——展示 **Before（客户端直传滤镜导致越权漏洞）** 与 **After（服务端绑定安全上下文 + 业务白名单 + 空间契约签名）** 的鲜明对比：

### Before：把安全过滤与业务过滤混在同一用户入参里

```python
# 反模式：攻击者或被注入的 LLM 可以直接覆盖 tenant_id 或 status 查看草稿与别家数据！
def search_kb_vulnerable(vdb, query_vec, user_filters: dict):
    # 隐患 1：未强制 tenant_id 和 status="published"
    # 隐患 2：user_filters 如果为空字典，直接全库裸奔返回所有租户数据
    return vdb.search(vector=query_vec, filter=user_filters, limit=10)
```

### After：服务端鉴权上下文强绑定 + 白名单校验 + 空间契约防护

```python
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
from typing import Any, Mapping


ALLOWED_BUSINESS_FILTERS = frozenset({"product", "language", "doc_type", "region"})
ALLOWED_STATUSES = frozenset({"draft", "published", "archived"})


class SecurityContractError(ValueError):
    """任何鉴权、租户或过滤白名单违规必须 Fail-Closed 抛出。"""


@dataclass(frozen=True)
class AuthContext:
    """只能由服务端验签后的 JWT/Session 构造，绝不从 LLM 工具参数反序列化。"""
    tenant_id: str
    principal_id: str
    subject_groups: frozenset[str]

    def validate(self) -> None:
        if not self.tenant_id.strip() or not self.principal_id.strip():
            raise SecurityContractError("missing tenant_id or principal_id")
        if any(not g.strip() for g in self.subject_groups):
            raise SecurityContractError("blank group token in subject_groups")


@dataclass(frozen=True)
class KnowledgeChunkMeta:
    chunk_id: str
    tenant_id: str
    document_id: str
    source_revision: str
    status: str
    acl: frozenset[str]
    section_path: tuple[str, ...]
    product: str
    language: str
    doc_type: str = "guide"
    region: str = "global"

    def acl_snapshot_sha256(self) -> str:
        canonical = json.dumps(sorted(self.acl), separators=(",", ":"), ensure_ascii=False)
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def build_safe_filter_plan(
    auth: AuthContext,
    raw_business_filters: Mapping[str, str] | None = None,
) -> dict[str, Any] | None:
    """构建不可篡改的预过滤计划；若主体无任何组权限则 Fail-Closed 返回 None（空结果）。"""
    auth.validate()
    if not auth.subject_groups:
        return None  # Fail-closed：无任何所属组时不可见任何文档

    checked_business: dict[str, str] = {}
    for key, val in (raw_business_filters or {}).items():
        if key not in ALLOWED_BUSINESS_FILTERS:
            # 拦截试图通过业务 filter 覆盖 tenant_id / acl / status 的攻击
            raise SecurityContractError(f"forbidden filter key: {key}")
        if not isinstance(val, str) or not val.strip():
            raise SecurityContractError(f"invalid filter value for {key}")
        checked_business[key] = val.strip()

    return {
        "must": {
            "tenant_id": auth.tenant_id,
            "status": "published",
            "acl_any_of": sorted(auth.subject_groups),
            **checked_business,
        }
    }


def is_chunk_authorized(chunk: KnowledgeChunkMeta, filter_plan: dict[str, Any] | None) -> bool:
    """确定性执行预过滤契约，确保未授权或未发布块零泄露。"""
    if filter_plan is None:
        return False
    must = filter_plan["must"]
    if chunk.tenant_id != must["tenant_id"]:
        return False
    if chunk.status != must["status"]:
        return False
    if not chunk.acl.intersection(must["acl_any_of"]):
        return False
    for key in ALLOWED_BUSINESS_FILTERS:
        if key in must and getattr(chunk, key) != must[key]:
            return False
    return True


if __name__ == "__main__":
    chunks = [
        KnowledgeChunkMeta("c1", "acme", "d1", "r1", "published", frozenset({"eng"}), ("API", "Limits"), "payments", "en"),
        KnowledgeChunkMeta("c2", "acme", "d2", "r1", "draft", frozenset({"eng"}), ("API", "Limits"), "payments", "en"),
        KnowledgeChunkMeta("c3", "acme", "d3", "r1", "published", frozenset({"exec"}), ("HR", "Bonus"), "hr", "en"),
        KnowledgeChunkMeta("c4", "beta", "d9", "r1", "published", frozenset({"eng"}), ("API", "Limits"), "payments", "en"),
    ]

    alice = AuthContext(tenant_id="acme", principal_id="u_alice", subject_groups=frozenset({"eng"}))
    plan = build_safe_filter_plan(alice, {"product": "payments"})
    visible = [c.chunk_id for c in chunks if is_chunk_authorized(c, plan)]
    print("Alice visible chunks:", visible)  # 仅返回 ['c1']

    try:
        build_safe_filter_plan(alice, {"status": "draft"})
    except SecurityContractError as exc:
        print("Blocked privilege escalation attempt:", exc)
```

## 四、信息架构常见陷阱清单

1. **忽略继承带来的“反向权限扩大”**：把某个机密子页面从 `finance-private` 文件夹移到 `company-wiki` 时，若未触发 ACL 重算，可能意外对全员开放（或反之未收回旧权限）。任何目录移动操作必须触发 `acl_snapshot_sha256` 重算与增量同步。
2. **元数据枚举值自由拼写**：有的文档标 `language: "zh-CN"`，有的标 `"Chinese"`，有的标 `"cn"`——结果 `language == "zh-CN"` 筛选漏掉一半中文文档。所有可筛选业务字段必须在摄取契约层走**受控枚举表（ISO-639 / ISO-3166 / 统一产品 ID）**归一校验。
3. **把所有文档塞进单一无区分的“大杂烩索引”**：FAQ、API Reference、法律合同、排障工单的理想切分长度与检索权重截然不同。在信息架构层用 `doc_type` 或独立 Corpus 分区管理，才能为后续混合检索与重排留出路由抓手。

## 五、自我检验

1. **为什么在 `build_safe_filter_plan` 中，即使 `auth.tenant_id` 合法，但当 `auth.subject_groups` 为空集合时，系统必须 Fail-Closed 返回空结果而不是回退到“查该租户全部公开文档”？**

<details>
<summary>查看参考答案与解析</summary>

空 `subject_groups` 往往意味着鉴权中间件未能正确解析用户的群组声明（如 IdP 超时、Token 损坏或离职用户已被移除全部组）。如果此时静默降级为“返回租户默认可见文档”，可能让刚被停权的离职员工或异常匿名请求继续读取内部知识。正确做法是让真正公开的文档显式挂上 `group:public` 或 `group:all_employees`，并由鉴权服务为合法用户签发该组；若 `subject_groups` 为空，一律 Fail-Closed 拒绝返回任何文档。

</details>

2. **假设企业有 5,000 个中小租户（每个租户几百份文档）以及 10 个超大型金融 VIP 客户（要求物理隔离与独立 KMS 加密密钥）。你会如何设计多租户索引拓扑？**

<details>
<summary>查看参考答案与解析</summary>

采用**分层混合拓扑（Tiered Multi-Tenancy）**：
- 5,000 个中小租户放进共享集群，使用 **Tenant Partition Key / Payload Index**（数据按 `tenant_id` 物理聚簇，兼顾高密度资源利用率与毫秒级预过滤召回质量）；
- 10 个大型金融 VIP 客户分配**独立物理 Collection 或独立数据库实例 + 独立 KMS 密钥**，满足严格合规审计、噪声邻居隔离（Noisy Neighbor Isolation）以及一键退租销毁需求。两者向上暴露同一套带 `AuthContext` 强制校验的检索网关。

</details>

3. **为什么“推模式（Index-Time ACL 展开）”在面对员工刚刚离职或文档权限刚刚收紧的极高敏场景时存在盲区？如何弥补？**

<details>
<summary>查看参考答案与解析</summary>

推模式依赖异步事件同步把源系统（如 Google Drive/Confluence）的权限变更刷到向量库 Payload，存在秒级到分钟级的**权限同步延迟窗口（Permission Propagation Lag）**。对于普通文档可以接受；对于高敏文档（薪酬、源码、并购、客户合同），应当叠加**查询时实时二次鉴权（Query-Time ReBAC / OpenFGA 校验）**——向量库粗召回 Top-K 候选后，把 `(principal_id, candidate_doc_ids)` 批量发送给实时权限引擎复核，拦截掉刚刚失权的文档后再送给重排器与 LLM。

</details>

## 六、参考资料

- Google Research, [Zanzibar: Google's Consistent, Global Authorization System](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/)（现代细粒度 ReBAC 权限引擎基石）
- Qdrant Documentation, [Multitenancy and Partitioning Guide](https://qdrant.tech/documentation/guides/multiple-partitions/)（多租户分区与 Tenant Payload Index 实践）
- 本课程配套代码：[[知识库与向量检索/examples/vector_store/toy_vector_store.py|教学向量存储]]（查看严格的 `ALLOWED_FILTERS` 与 `subject_groups` Fail-Closed 实现）
