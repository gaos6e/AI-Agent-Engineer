---
title: "单元测试、Mock 与回归"
tags:
  - AI-Agent-Engineer
  - Python
  - testing
aliases:
  - Python 单元测试
  - Python Mock
difficulty: beginner
estimated_minutes: 50
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: Python基础/Agent工程路线/02-可靠性与测试/07-单元测试Mock与回归.md
translation_route: en/python-fundamentals/engineering-route/02-reliability-and-testing/07-unit-testing-mocks-and-regression
translation_default_route: zh-CN/Python基础/Agent工程路线/02-可靠性与测试/07-单元测试Mock与回归
---

# 单元测试、Mock 与回归

> [!abstract] 核心心智模型
> - **测公开契约，不测私有实现细节**：好的单元测试锁定“给定输入与边界状态 → 执行公开行为 → 验证输出、副作用与稳定错误类别”；重构内部函数名时，好测试不会碎成一地。
> - **优先用显式依赖注入 + 轻量 Fake，少用脆性全局 `mock.patch`**：只有在不得已替换第三方模块级符号时才用 `patch`，并且牢记铁律——**patch 被测模块查找名称的位置，而非定义位置**。
> - **确定性是测试稳定的生命线**：用 `tempfile.TemporaryDirectory()` 管文件、注入 `clock`/`sleep` 管时间、固定种子管随机数，让全套核心单测离线毫秒级跑完；但绝不把 Mock 单测通过冒充成真实 API 集成已验证。

## 问题与直觉：为什么“覆盖率 95% 的测试套件”在上线重构时毫无用处？

软件团队里有两种最让人头疼的测试套件：
- **脆弱 Mock 地狱**：测试把内部调用的 6 个私有 helper 全 `mock.patch` 了一遍，断言“函数 A 必须被调用 2 次且第 1 个参数等于 X”。结果稍微优化一下内部实现，业务行为完全没变，30 条单测全红；而真正外部 API 返回字段改名时，Mock 依然笑眯眯地全绿通过！
- **真休眠 + 真路径慢测试**：测试代码里真 `time.sleep(2)`、写死了本机桌面路径，甚至偷偷连公网调用真实 LLM，跑一次 CI 花 12 分钟还三天两头因为网络抖动随机变红（Flaky Tests），最后没人再信测试结果。

写好 Agent 后端测试的关键在于分清测试层级、严守边界替换原则，并把每次真实线上缺陷固化成永久回归测试。

## 架构与机制：测试分层与 AAA（Arrange–Act–Assert）

| 测试层级 | 验证核心 | 典型运行耗时与外部依赖 | 示例 |
| --- | --- | --- | --- |
| **单元测试（Unit）** | 单个纯函数或边界模块的计算与契约 | 毫秒级，零网络、零真实密钥 | 非法状态枚举、重复 ID、退避序列计算 |
| **集成测试（Integration）** | 多个真实组件或真实存储/协议协同 | 秒级，本地临时目录或受控测试容器 | 真实 UTF-8 文件原子写入后能被正确回读 |
| **端到端测试（E2E）** | 从 CLI/HTTP 入口到最终结果的完整路径 | 数秒级，子进程调用真实入口 | CLI 传入损坏 JSON 返回退出码 `2` 且 `stdout` 为空 |
| **回归测试（Regression）** | 防止已经修好的历史 Bug 悄悄复发 | 归属上述任一层级，永久留存 | 复现“布尔值 `true` 曾被误当成整数 `1`”的专项用例 |

> [!note] 单元测试 ≠ AI 模型质量评测
> 单元测试验证的是**确定性软件代码契约**（Schema 校验、权限拦截、重试预算、CLI 退出码）；而 LLM 回答有没有幻觉、多轮 Agent 任务成功率高不高，属于概率评测范畴，进入 [[评测体系/00-目录|Agent 评测体系与回归闭环]]。两者互补，不可互相替代。

## 工程实践：AAA 风格、`subTest` 边界矩阵与正确的 `patch` 姿势

### 1. 用 AAA 与 `subTest` 覆盖清晰边界矩阵

```python
import tempfile
import unittest
from pathlib import Path


class TaskContractTests(unittest.TestCase):
    def test_retry_succeeds_after_one_transient_failure(self) -> None:
        # Arrange：注入确定性替身，测试零真实等待
        outcomes = iter([TemporaryDependencyError("503"), "ok"])
        recorded_delays: list[float] = []
        now = 100.0

        def fake_clock() -> float:
            return now

        def fake_sleep(seconds: float) -> None:
            nonlocal now
            recorded_delays.append(seconds)
            now += seconds

        def operation(_timeout: float) -> str:
            item = next(outcomes)
            if isinstance(item, Exception):
                raise item
            return item

        # Act
        result = retry_with_deadline(
            operation,
            max_attempts=3,
            total_budget_seconds=5.0,
            base_delay=0.2,
            clock=fake_clock,
            sleep=fake_sleep,
        )

        # Assert：只断言公开契约结果与可观察行为
        self.assertEqual(result, "ok")
        self.assertEqual(recorded_delays, [0.2])

    def test_invalid_statuses_are_rejected(self) -> None:
        # 使用 subTest，一条失败不会阻断其余边界继续报告
        for bad_status in ("", "DONE", " pending ", None, True, 3):
            with self.subTest(bad_status=bad_status):
                with self.assertRaises(TaskValidationError):
                    parse_task({"task_id": "t-1", "title": "sync", "status": bad_status})

    def test_file_boundary_uses_isolated_temp_dir(self) -> None:
        # 绝不向仓库固定目录写临时文件
        with tempfile.TemporaryDirectory() as tmpdir:
            sample = Path(tmpdir) / "tasks.json"
            sample.write_text("[]", encoding="utf-8")
            self.assertEqual(load_json_bounded(sample), [])
```

### 2. 必须使用 `unittest.mock.patch` 时的头号铁律

假设 `worker.py` 顶部写了 `from http_client import fetch_data`。你在测试 `worker.run()` 时：
- ❌ 错误：`patch("http_client.fetch_data")` —— `worker` 模块命名空间里早就绑定了旧函数引用，打补丁根本不生效！
- ✅ 正确：**`patch("worker.fetch_data", autospec=True)`** —— 永远 patch **被测模块查找该名称的位置**！同时尽量开启 `autospec=True` 检查调用签名拼写错误；异步函数使用 `AsyncMock`，并务必真实测试取消、超时和并发控制流。

### 3. 一键运行本课程配套离线单元测试（23 项）

本课程的 23 项配套测试全部位于仓库 `content/example-resources/zh-CN/Python基础/Agent工程路线/04-项目与自测/examples/`，纯标准库零依赖，使用 `-B` 防止在目录中残留 `__pycache__`：

```bash
# macOS / Linux (Bash)
python3 -B -m unittest discover \
  -s "content/example-resources/zh-CN/Python基础/Agent工程路线/04-项目与自测/examples" \
  -p "test_*.py" -v
```

```powershell
# Windows (PowerShell 7)
python -B -m unittest discover `
  -s "content/example-resources/zh-CN/Python基础/Agent工程路线/04-项目与自测/examples" `
  -p "test_*.py" -v
```

### 4. 五步法沉淀高质量回归测试

每修一个真实线上 Bug，按固定五步执行：
1. 构造最小可复现失败输入，写出一条**修复前必红**的测试；
2. 测试名描述业务缺陷本身（如 `test_rejects_boolean_as_priority_int`），而不是无意义的 `test_bug_142`；
3. 做最小改动修复实现；
4. 运行该用例及周边全部测试确认全绿；
5. 若涉及协议、权限或外部依赖契约变更，补跑对应集成测试。

## 工程权衡与常见误区

| 常见误区 | 真实危害 | 工程替代方案 |
| --- | --- | --- |
| “只断言 `assertRaises(Exception)`” | 即使代码因为拼错变量名抛了 `NameError`，测试竟然也绿了！ | 断言具体稳定异常类型（如 `TaskValidationError`），避免脆弱地断言整句中文文案 |
| “把行覆盖率 100% 当成质量终点” | 只执行了一遍代码却没写强断言、没测空值和边界，照样上线出事故 | 把覆盖率当作发现未测分支的雷达，用边界矩阵验证真实契约 |
| “Mock 测试全绿，说明对接第三方接口没问题” | 真实服务端改了字段名、限流头或编码时 Mock 一无所知 | 核心逻辑 90% 离线单测 + 关键外部边界配少量受控集成/契约测试 |
| “测试里直接 `time.sleep(1)` 等超时” | 套件越跑越慢，在 CI 高负载机器上频繁随机抖动 | 注入虚拟时钟/休眠替身，或把异步超时窗口缩到毫秒级可控事件同步 |

## 练习与自测

动手练习：1）找出你最近写过的一处 `mock.patch`，尝试通过把外部依赖改为显式函数参数消除这个 `patch`；2）运行上方 23 项配套离线测试，尝试故意在本地副本里破坏一处校验逻辑，观察测试报错信息是否精准定位到了问题。

1. 如果 `service.py` 通过 `from storage import read_item` 导入函数，为什么测试 `service.py` 时写 `patch("storage.read_item")` 往往不生效？应该怎么写？
<details>
<summary>查看参考答案与解析</summary>

- Python 执行 `from storage import read_item` 时，会在 `service` 模块的命名空间里创建一个直接指向原函数对象的本地绑定；后续只替换 `storage.read_item` 不会改变 `service` 里已经绑定的旧引用。
- 必须 patch **被测模块查找该名字的位置**：`patch("service.read_item", autospec=True)`；或者更佳地，通过参数依赖注入彻底避免全局 `patch`。
</details>

2. 为什么断言异常时写 `with self.assertRaises(Exception):` 是一个非常危险的反模式？
<details>
<summary>查看参考答案与解析</summary>

- `Exception` 几乎覆盖了所有运行时错误（包括拼写失误导致的 `NameError`、`AttributeError`、`TypeError`）。
- 当实现里出现低级 Bug 崩溃时，`assertRaises(Exception)` 会把它误当成“预期的校验拒绝”而亮起假绿灯。必须断言具体的领域异常类（如 `TaskValidationError`）。
</details>

3. 测试覆盖率达到 100% 能否证明一个 Agent 工具函数已经没有 Bug？请举一个反例。
<details>
<summary>查看参考答案与解析</summary>

- **不能。** 覆盖率只说明“这行代码被跑过”，既不说明断言充分，也不说明边界值测全了。
- 反例：`def is_valid_limit(n): return isinstance(n, int) and n > 0` 只要传一次 `n = 5` 行覆盖率就是 100%，却完全漏掉了传入布尔值 `True`（`isinstance(True, int)` 为真）以及极大值 `10**9` 的逻辑缺陷！
</details>

4. 为什么在测试中需要同时控制“文件目录、系统时钟、休眠等待和随机数源”？
<details>
<summary>查看参考答案与解析</summary>

- 这四类都是非确定性外部状态：写固定目录会导致并行测试互相覆盖并污染仓库；依赖真实墙钟会让用例在跨午夜或跨时区时随机失败；真实休眠拖慢反馈循环；未固定种子的随机数会让失败无法复现。
- 用 `TemporaryDirectory`、注入 `clock`/`sleep` 与固定种子 `random.Random(42)`，才能让测试套件在任何机器、任何时间都 100% 确定且快速。
</details>

## 下一步与相关课程

- 想把工程测试视角延伸到概率型模型与 Agent 轨迹评测：[[评测体系/00-目录|Agent 评测体系与回归闭环]]。
- 下一节进入 [[Python基础/Agent工程路线/03-并发与交付/08-异步并发取消与限流|08 异步、并发、取消与限流]]，彻底吃透协程、`Task`、`gather`/`TaskGroup`、协作式调度与 `asyncio.Event` 并发控制！

## 参考资料

- [Python `unittest` 标准库文档](https://docs.python.org/3/library/unittest.html)
- [Python `unittest.mock`（Where to patch 官方说明）](https://docs.python.org/3/library/unittest.mock.html#where-to-patch)
- [Python `tempfile` 文档](https://docs.python.org/3/library/tempfile.html)
