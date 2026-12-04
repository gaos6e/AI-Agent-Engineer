---
title: "使用 DeepSeek 完成第一次 nanobot 请求"
tags:
  - nanobot
  - DeepSeek
  - 运行
lang: zh-CN
translation_key: examples/nanobot/02-运行与源码地图/01-使用DeepSeek完成第一次请求.md
translation_route: en/examples/nanobot/02-runtime-and-source-map/01-first-request-with-deepseek
translation_default_route: zh-CN/examples/nanobot/02-运行与源码地图/01-使用DeepSeek完成第一次请求



content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 可选在线分支：用 DeepSeek 观察真实请求

先完成[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/02-运行与源码地图/00-运行与源码地图|离线环境准备]]。这里需要有效 DeepSeek API key、可用额度和网络，会产生真实模型费用。它验证在线接入，不是学习主线的前置。本次维护没有执行带真实密钥的请求。

## 隔离配置和 workspace

```powershell
$nbInstance = Join-Path $nbLab "instance"
$nbConfig = Join-Path $nbInstance "config.json"
$nbWorkspace = Join-Path $nbInstance "workspace"
python -m nanobot onboard --refresh --config $nbConfig --workspace $nbWorkspace
$env:DEEPSEEK_API_KEY = Read-Host "DeepSeek API key" -MaskInput
```

PowerShell 7 的 `-MaskInput` 避免把真实 key 写进命令历史。不要把 key 或完整配置截图提交进仓库。`onboard --refresh` 是非交互初始化/补齐入口，已有实例仍须保留原值。打开 `$nbConfig`，合并以下字段；不要删除其他生成项。

```json
{
  "providers": {"deepseek": {"apiKey": "${DEEPSEEK_API_KEY}"}},
  "modelPresets": {
    "learning": {
      "provider": "deepseek",
      "model": "deepseek-flash",
      "reasoningEffort": "none"
    }
  },
  "agents": {"defaults": {"modelPreset": "learning"}},
  "tools": {"restrictToWorkspace": true}
}
```

`${DEEPSEEK_API_KEY}` 由配置加载器在内存解析，缺失变量应报错；环境变量本身不会因示例自动持久保存。明确写 provider 和 model，能把模型选择问题与协议适配问题分开。`restrictToWorkspace` 是文件边界设置，不能据此声称 shell 已获得操作系统沙箱。

## 模型名与 nanobot 版本是两种基线

2026-10-01 核查的 [DeepSeek 官方首次调用页](https://api-docs.deepseek.com/)推荐 `deepseek-flash`；该页说明旧 `deepseek-v4-flash` 名称仍可接受，但服务映射到新版 Flash。不能用 nanobot 固定源码内的模型目录推断供应商当前服务版本。本例选官方当前名称，其他模型应运行前重新核对官方文档和账户权限。

nanobot v0.3.5 的 DeepSeek registry 使用 `openai_compat` backend 与 `https://api.deepseek.com`，支持通用配置与供应商特定参数转换。`reasoningEffort: none` 用于该实例的非思考模式选择；不要推广为所有 Provider 都支持的参数含义。协议选择、reasoning 和 Responses 的细节见[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/05-运行表面/04-Provider解析与Fallback|Provider 参考]]。

## 检查与请求

```powershell
python -m nanobot status --config $nbConfig --workspace $nbWorkspace
python -m nanobot agent --config $nbConfig --workspace $nbWorkspace --logs --message "Reply with one short sentence."
```

新版 `status` 接受实例路径，检查配置与 readiness，**不调用模型**。真实成功依据：请求返回非空回复、没有认证或路由错误，并能在同一实例的 Session 中定位本轮；不要求逐字服从提示词。输出格式、耗时与模型措辞会变化。

继续用相同参数加 `--classic` 启动简化交互式 `agent`，发送“记住数字 37”，再问“刚才的数字是什么”。这只观察会话历史，不能证明长期 Memory。创建 `$nbWorkspace/hello.txt` 后要求读取；以实际 tool call 和回填结果作为工具路径证据，不能用回答碰巧正确代替。

失败时先查：导入版本 → 实例路径 → 环境变量是否存在 → preset/provider/model → HTTP 错误。401/402 通常指向认证/额度；429 要区分速率限制与配额语义；不要通过盲目增加重试修复配置。具体错误含义参考 [DeepSeek 错误码](https://api-docs.deepseek.com/quick_start/error_codes)。

**完成依据**：留下脱敏的模型选择、真实响应、工具调用与 Session 路径记录。只通过 status 时，记录“配置检查通过，真实调用未验证”。结束实验后 `Remove-Item Env:DEEPSEEK_API_KEY` 清除当前进程变量。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/config/loader.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/loader.py)
- [nanobot/config/schema.py::ModelPresetConfig](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/schema.py#L97)
- [nanobot/providers/registry.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/registry.py)
- [nanobot/providers/openai_compat_provider.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/openai_compat_provider.py)
- [nanobot/cli/commands.py::status](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/commands.py#L667)
