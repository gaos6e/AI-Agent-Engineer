---
title: "MCP 发布文章：把模型连接问题提升为开放协议"
aliases:
  - Introducing the Model Context Protocol 导读
tags:
  - ai-agent
  - landmark-readings
  - mcp
content_origin: original
content_status: validated
source_type: official-article
source_title: Introducing the Model Context Protocol
source_url: https://www.anthropic.com/news/model-context-protocol
source_version: web article
source_date: 2024-11-25
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/07-MCP-连接模型与外部系统的开放协议.md
translation_route: en/landmarks/07-mcp-an-open-protocol-for-external-systems
translation_default_route: zh-CN/landmarks/07-MCP-连接模型与外部系统的开放协议
---

# MCP 发布文章：把模型连接问题提升为开放协议

> [!info] 原始来源
> Anthropic，2024-11-25：[Introducing the Model Context Protocol](https://www.anthropic.com/news/model-context-protocol)。本页阅读的是发布时的历史文章；当前协议细节应以 MCP 最新规范为准。
>
> 本页是原创学习导读，不含原文复刻；文章版权与完整内容以原始来源为准。

## 一句话抓住它

这篇发布文章把“每个 AI 应用为每个数据源写一套定制集成”的问题，重新定义成一个可复用的 Client–Server 开放协议问题。

```mermaid
flowchart LR
    H["AI 应用 / Host"] --> C["MCP Client"]
    C <--> S1["MCP Server：代码与文件"]
    C <--> S2["MCP Server：数据库与业务系统"]
    C <--> S3["MCP Server：工具与服务"]
```

## 发布时的问题背景

模型能力快速进步，但真实应用仍被隔离在数据孤岛之外。没有统一边界时，应用 A 连接系统 X、应用 B 连接系统 X，往往各自实现认证、发现、参数和返回格式；新增一个数据源又要继续复制集成工作。

发布文章提出 MCP：数据或工具提供方实现 Server，AI 应用实现 Client，通过统一协议建立双向连接。首发内容同时包括规范与 SDK、本地客户端支持和一组 Server 示例。它的历史意义在于把连接能力从单个产品功能变成可由多方实现的生态接口。

## 最值得理解的抽象

- **Host** 决定用户体验、模型调用和总体权限边界。
- **Client** 在 Host 内维护与某个 Server 的协议连接。
- **Server** 暴露受控的资源、工具或其他上下文能力。
- **协议** 负责能力发现、请求与响应的共同语言，但不替业务系统做全部治理。

这使提供方可以维护一次 Server，让多个兼容客户端使用；客户端也能用同一种接入方式连接不同能力。

## 为什么它不只是“Tool Calling 的另一种写法”

Tool Calling 通常描述模型如何提出一个结构化调用；MCP 还关注应用与外部提供方之间如何发现能力、交换上下文并维护连接。模型可能通过 Host 使用 MCP 提供的工具，但协议边界位于模型调用之外。

> [!warning] 协议不自动带来安全
> Server 能被发现，不代表每个调用都应获准。Host 仍要处理用户同意、身份、最小权限、输入输出校验、日志、速率限制和危险操作确认。发布文章提出开放连接方向，不应替代当前安全规范。

## 今天仍然成立的工程原则

- 把外部能力放在稳定协议边界之后，减少客户端与服务的 N×M 集成。
- Server 描述必须清楚，让模型和人都能理解能力、参数与副作用。
- 本地与远程连接的信任模型不同，不能只换传输层就沿用同一权限假设。
- 协议兼容只说明“能通信”，不说明数据质量、工具可靠性或结果真实性。

## 与相邻原典的关系

[[02-Toolformer-让模型学会调用工具|Toolformer]] 讨论模型怎样获得工具使用行为；[[06-AutoGen-多Agent对话编排|AutoGen]] 讨论应用内角色怎样协作；MCP 处理外部能力怎样以共同协议接入。三者位于不同层级。

## 读完后自测

- [ ] 能画出 Host、Client、Server 与模型之间的边界。
- [ ] 能列出协议没有替你解决的三项安全责任。
- [ ] 能判断一个需求应做普通本地函数、MCP Server，还是业务 API。

上一篇：[[06-AutoGen-多Agent对话编排|AutoGen]] · 下一篇：[[08-SWE-bench-用真实Issue评测编码Agent|SWE-bench]] · 返回 [[index|里程碑原典目录]]
