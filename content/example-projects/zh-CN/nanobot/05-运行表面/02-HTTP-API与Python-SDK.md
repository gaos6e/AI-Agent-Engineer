---
title: "HTTP API 与 Python SDK"
tags:
  - nanobot
  - API
  - SDK
  - SSE
lang: zh-CN
translation_key: examples/nanobot/05-运行表面/02-HTTP-API与Python-SDK.md
translation_route: en/examples/nanobot/05-runtime-surfaces/02-http-api-and-python-sdk
translation_default_route: zh-CN/examples/nanobot/05-运行表面/02-HTTP-API与Python-SDK

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# HTTP API 与 Python SDK：相似入口，不同契约

## HTTP API 只兼容一个明确子集

`serve` 提供 `/v1/chat/completions`、`/v1/models` 和 health。当前 JSON 请求**只接受一条 user 消息**；不能把任意 OpenAI 完整对话原样发送。历史由服务端 Session 保持，无 session_id 时使用默认 API Session，指定时路由到 `api:<session_id>`。多租户应用需要另外设计身份与 Session 隔离，字符串 session_id 本身不是授权证明。

```json
{"model":"nanobot","messages":[{"role":"user","content":"Hello"}],"session_id":"learning","stream":false}
```

model 是服务公布的名称，必须与 server 配置匹配；不是客户端随意指定底层供应商模型。示例先用 `/v1/models` 查询，不保证每个服务都叫 nanobot。支持 data URL 图片和 multipart 上传；远程 image URL 被拒绝，不能与模型厂商 API 的图片能力混淆。

SSE 的 generation segment 结束回调不会立即关闭整个 HTTP 流；`process_direct` 完成后才写最终完成标记。服务的 request timeout 是额外边界，与 Provider stream idle timeout 不同。客户端断连、鉴权与错误状态需要读集成测试，不能只看正常回答。

## SDK 在本进程拥有资源

高层入口是 `nanobot.nanobot.Nanobot`，不是 `sdk/clients.py` 中的 SessionClient。`Nanobot.from_config()` 构建包装 runtime；async with/`aclose()` 管理资源。`run()` 返回结构化结果，`run_streamed()` 返回可消费的 RunStream，`stream()` 提供更简洁的流式使用；中途退出消费者应触发关闭/取消路径。

SessionClient 的 get/list 给显示快照；export 是可信完整快照，可能包含模型内部 runtime context，不能随意暴露。ingest 不调用模型；恢复/清空/删除有具体的空 Session 与状态清理契约。SDK 运行覆盖由 runtime controller 协调，不能在并发请求中直接改全局 provider/model。

**选择依据：**本进程 Python 集成用 SDK；需要跨语言服务用 API。先以 fake loop 验证一次输入、Session Key、流完成和提前退出，再考虑真实模型。页末 API/SDK 文档与测试供进一步对照；本次未验证真实远程 API 请求。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/api/server.py::_parse_json_content](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/api/server.py#L192)
- [nanobot/api/server.py::handle_chat_completions](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/api/server.py#L293)
- [nanobot/nanobot.py::Nanobot](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/nanobot.py#L68)
- [nanobot/sdk/streaming.py::RunStream](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/streaming.py#L26)
- [nanobot/sdk/clients.py::SessionClient](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/clients.py#L23)
- [docs/openai-api.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/openai-api.md)
- [docs/python-sdk.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/python-sdk.md)
- [tests/test_sdk_streaming.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/test_sdk_streaming.py)
