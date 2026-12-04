---
title: "Tensors, Computation Graphs, and Autograd"
tags:
  - AI-Agent-Engineer
  - deep-learning
  - tensors
  - autograd
  - pytorch
  - computation-graph
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 深度学习与Transformer/01-张量、计算图与自动微分机制.md
translation_source_hash: d3308a0661a85b231fe94eb591f66aa9e07f40ae99e2fc93c731c9e3f245ae17
translation_route: zh-CN/深度学习与Transformer/01-张量、计算图与自动微分机制
translation_default_route: zh-CN/深度学习与Transformer/01-张量、计算图与自动微分机制
---

# Tensors, Computation Graphs, and Autograd

> [!abstract] Core Mental Model
> - **A Tensor = flat 1D backing memory (`Storage`) + shape and stride metadata**: Views like `transpose()` and `slice` copy zero bytes—they just rewrite strides, which explains both their $O(1)$ speed and why `.view()` demands `.contiguous()` afterward.
> - **Broadcasting is a zero-copy superpower and the #1 silent shape bug**: Subtracting `(B, 1)` from `(B,)` raises zero errors while silently expanding into a `(B, B)` matrix that corrupts losses or blows VRAM! Always assert exact shapes before loss computations.
> - **Define-by-run autograd records backward closures on the fly**: Wrap every inference/eval path in `torch.inference_mode()`, call `zero_grad(set_to_none=True)`, avoid in-place mutations on saved tensors, and convert logged metrics with `.detach().item()` so stale graphs never leak VRAM.

## Problem & Intuition: Four Silent Bugs That Haunt New Deep-Learning Engineers

Four bugs pass Python syntax and type checks silently yet wreck training runs:

1. **Silent broadcasting corruption**: `pred` has shape `(32, 1)` and `target` has shape `(32,)`. Writing `loss = ((pred - target) ** 2).mean()` runs smoothly without error—while silently broadcasting `(32, 1) - (1, 32)` into a `(32, 32)` pairwise difference matrix comparing sample 1 against all 32 targets!
2. **VRAM leaks from logging live `Tensor`s**: Appending `loss_history.append(loss)` instead of `loss.detach().item()` keeps strong references to the entire computation graph of every training step until CUDA OOMs at step 500.
3. **Host-device sync stalls**: Calling `loss.item()` or `.cpu()` inside tight inner loops forces asynchronous GPU streams to block waiting on Python every step, cutting GPU utilization in half.
4. **In-place mutations (`x += 1`, `relu_(x)`) clobbering saved activations**: Overwriting a tensor needed by a backward closure triggers `RuntimeError: one of the variables needed for gradient computation has been modified by an inplace operation`.

Understanding tensor memory views and autograd lifecycles makes all four bugs obvious on sight.

## Architecture & Mechanism: Strides, Broadcasting, and Autograd Lifecycle

### 1. Memory Layout: `Storage` + `Shape` + `Stride`

A `(2, 3)` matrix `A` lives in flat 1D RAM `[a0, a1, a2, a3, a4, a5]` with `stride = (3, 1)` (element `(i, j)` lives at `i * 3 + j * 1`). Calling `B = A.transpose(0, 1)` copies **zero bytes**—it just swaps metadata to `shape = (3, 2)`, `stride = (1, 3)` pointing at the exact same storage. Because its strides are no longer descending-contiguous (`B.is_contiguous() == False`), operations expecting flat memory need `.reshape()` (view if contiguous, copy otherwise) or `.contiguous()`.

### 2. Dynamic Autograd Graph Lifecycle

```mermaid
flowchart TB
    subgraph Fwd["Forward Pass (Graph Built Only When requires_grad=True Outside inference_mode)"]
        X["Input Tensor X (B, T, D)"] --> Linear["Linear Projection Y = X @ W^T (Records grad_fn=MmBackward)"]
        W["Leaf Parameter W (requires_grad=True)"] --> Linear
        Linear --> Save["Save Required Activation X for dL/dW"]
        Linear --> Loss["Scalar Loss L = CrossEntropy(Y, target)"]
    end

    subgraph Bwd["Backward Pass (loss.backward())"]
        Loss -->|"Walk grad_fn in Reverse Topological Order"| GradW["Compute dL/dW and Accumulate into W.grad"]
        Save -. "Read Activation Then Free Intermediate Graph" .-> GradW
        GradW --> Step["optimizer.step() -> optimizer.zero_grad(set_to_none=True)"]
    end
```

### 3. The Two Laws of Broadcasting

Align two shapes **starting from the rightmost (trailing) dimension**:
1. Dimensions are compatible if equal, if one is `1`, or if one tensor has fewer dimensions (implicitly left-padded with `1`s).
2. Size-`1` dimensions expand virtually (often via stride `0`, zero copy) to match the other size.

## Engineering Practice: Pure-Python Stride View + Modern PyTorch Idioms

Verify zero-copy stride transposition and explicit shape assertions in zero-dependency Python first:

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class SimpleTensorView:
    """Pure-Python illustration of Storage + Shape + Stride memory views."""
    storage: list[float]
    shape: tuple[int, int]
    stride: tuple[int, int]

    def at(self, row: int, col: int) -> float:
        offset = row * self.stride[0] + col * self.stride[1]
        return self.storage[offset]

    def transpose(self) -> SimpleTensorView:
        """O(1) zero-copy transpose: shares storage, only swaps shape and stride."""
        return SimpleTensorView(
            storage=self.storage,
            shape=(self.shape[1], self.shape[0]),
            stride=(self.stride[1], self.stride[0]),
        )

    @property
    def is_contiguous(self) -> bool:
        return self.stride == (self.shape[1], 1)


def assert_same_shape(name_a: str, shape_a: tuple[int, ...], name_b: str, shape_b: tuple[int, ...]) -> None:
    """Fail loudly before computing losses to eliminate silent broadcasting bugs."""
    if shape_a != shape_b:
        raise ValueError(f"silent broadcast prevented: {name_a}{shape_a} != {name_b}{shape_b}")


if __name__ == "__main__":
    raw_mem = [10.0, 20.0, 30.0, 40.0, 50.0, 60.0]
    mat = SimpleTensorView(raw_mem, shape=(2, 3), stride=(3, 1))
    mat_t = mat.transpose()
    print(f"mat[1,2]={mat.at(1,2)} (contiguous={mat.is_contiguous})")
    print(f"mat_t[2,1]={mat_t.at(2,1)} (contiguous={mat_t.is_contiguous})")
    raw_mem[5] = 999.0
    print(f"after mutating storage[5]: mat_t[2,1]={mat_t.at(2,1)}")
```

Compare naive vs. production PyTorch training/inference idioms:

```python
# === Before: Four classic pitfalls ===
# loss_log = []
# for x, y in loader:
#     pred = model(x)                  # (B, 1) vs y (B,) -> silent (B, B) broadcast!
#     loss = ((pred - y) ** 2).mean()
#     loss.backward()                  # Missing zero_grad -> unbounded grad accumulation!
#     optimizer.step()
#     loss_log.append(loss)            # Retains full autograd graph -> CUDA OOM!

# === After: Clean modern PyTorch idioms ===
# import torch
#
# loss_log: list[float] = []
# for x, y in loader:
#     optimizer.zero_grad(set_to_none=True)         # Faster & saves write bandwidth
#     pred = model(x).squeeze(-1)
#     assert pred.shape == y.shape, f"{pred.shape} != {y.shape}"
#     loss = torch.nn.functional.mse_loss(pred, y)
#     loss.backward()
#     torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
#     optimizer.step()
#     loss_log.append(loss.detach().item())         # Plain Python float — zero graph retention
#
# # Inference/eval always uses inference_mode (lower overhead than no_grad)
# with torch.inference_mode():
#     val_pred = model(x_val)
```

**Verify local PyTorch backend (when installed):**

**Bash (macOS / Linux):**

```bash
python3 -c '
import torch
dev = "cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu")
x = torch.randn(2, 3, device=dev, requires_grad=True)
print("torch:", torch.__version__, "| device:", dev, "| contiguous transpose:", x.t().is_contiguous())
'
```

**PowerShell (Windows):**

```powershell
python -c "
import torch
dev = 'cuda' if torch.cuda.is_available() else 'cpu'
x = torch.randn(2, 3, device=dev, requires_grad=True)
print('torch:', torch.__version__, '| device:', dev, '| contiguous transpose:', x.t().is_contiguous())
"
```

## Engineering Tradeoffs and Common Pitfalls

| Mechanism | Behavior & Cost | Production Guidance |
| --- | --- | --- |
| `torch.inference_mode()` vs. `torch.no_grad()` | `inference_mode` disables both autograd and version-counter tracking | **Default for all serving, evals, and embedding extraction** |
| `zero_grad(set_to_none=True)` vs. `zero_grad(False)` | Drops grad tensor references instead of writing zeros across VRAM | Default in PyTorch 2.x; write explicitly for clarity |
| `x.detach()` vs. `x.clone()` | `detach()` stops grads but **shares memory**; `clone()` allocates memory but **keeps grads** | Use `x.detach().clone()` for an independent non-differentiable snapshot |
| `torch.compile(model)` | Captures graph and compiles fused Triton/C++ kernels (1.3–2x speedup) | Keep data-dependent Python `if` branches out of hot paths to prevent graph breaks |

**Debugging tip**: When a training step produces mysterious `NaN` gradients, wrap a single repro step in `with torch.autograd.detect_anomaly():` (debug only—too slow for production!) to pinpoint the exact forward line that originated the invalid derivative.

## Self-Check

1. **Why does `loss_history.append(loss)` leak GPU VRAM until OOM after ~500 steps, while `loss_history.append(loss.detach().item())` keeps VRAM flat?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`loss` is a live `Tensor` holding pointers (`grad_fn`) to the entire step's computation graph and saved intermediate activations. Storing `loss` in a list keeps every step's graph pinned in GPU memory so garbage collection can never reclaim it. `.detach().item()` extracts an 8-byte Python `float` and lets the entire graph free immediately after `backward()`.

</details>

2. **Given `logits` of shape `(4, 16, 128)` and `mask` of shape `(4, 16)`, what happens if you run `logits + mask`, and how do you fix it cleanly?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`logits + mask` raises a shape-mismatch error because broadcasting aligns from the right and `128 != 16` (with neither equal to `1`). Reshape the mask to `(4, 16, 1)` via `logits + mask.unsqueeze(-1)` so the trailing `1` broadcasts cleanly across all 128 hidden channels.

</details>

3. **Why can running `y = x.detach(); y[0] = 0` corrupt `x`, and when must you use `x.detach().clone()` instead?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`.detach()` returns a view sharing the exact same underlying storage as `x` with gradient tracking disabled, so mutating `y` overwrites `x`'s bytes directly (and triggers an autograd version-counter crash if `x` is still needed for backprop). Whenever you snapshot weights (e.g., EMA parameters, reference logits, or cached tensors that may be mutated), allocate independent memory with `x.detach().clone()`.

</details>

## References

- [PyTorch Internals — Storage, Strides & Autograd (Edward Z. Yang)](http://blog.ezyang.com/2019/05/pytorch-internals/) — Definitive engineering tour of PyTorch's tensor and autograd architecture.
- [PyTorch Documentation — Broadcasting Semantics](https://pytorch.org/docs/stable/notes/broadcasting.html) — Official broadcasting alignment rules.
- [PyTorch Documentation — Autograd Mechanics](https://pytorch.org/docs/stable/notes/autograd.html) — `inference_mode`, in-place version checks, and dynamic graphs.
