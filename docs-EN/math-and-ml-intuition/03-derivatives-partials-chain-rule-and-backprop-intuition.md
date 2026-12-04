---
title: "Derivatives, Partials, Chain Rule, and Backprop Intuition"
tags:
  - AI-Agent-Engineer
  - calculus
  - chain-rule
  - backpropagation
  - gradients
difficulty: intermediate
estimated_minutes: 25
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数学与机器学习直觉/03-导数、偏导、链式法则与反向传播直觉.md
translation_source_hash: 4c99f3fa6d31184ebf6a56ad0fc1c94161a5343b4c0b0bed9f5b8260ea6b5ee8
translation_route: zh-CN/数学与机器学习直觉/03-导数、偏导、链式法则与反向传播直觉
translation_default_route: zh-CN/数学与机器学习直觉/03-导数、偏导、链式法则与反向传播直觉
---

# Derivatives, Partials, Chain Rule, and Backprop Intuition

> [!abstract] Core Mental Model
> - **A gradient is a sensitivity ledger**: $\frac{\partial L}{\partial w_i}$ tells you exactly how much final scalar loss $L$ shifts if you nudge weight $w_i$ by $+\varepsilon$. Moving along the negative gradient takes the steepest local step downhill.
> - **Backpropagation is dynamic programming on the chain rule**: Deep learning scales to tens of billions of parameters because the loss is a single scalar $L \in \mathbb{R}$. Reverse-mode automatic differentiation computes exact gradients for all $P$ parameters in **1 forward + 1 backward pass** (~2–3x forward compute), rather than $P$ separate forward passes!
> - **Vanishing gradients, exploding gradients, and residual connections follow straight from multiplying derivatives**: Multiplying 50 local derivatives smaller than 1 decays exponentially to zero; adding a skip path $y = x + F(x)$ shifts the derivative to $1 + F'(x)$, opening a clean gradient highway straight to early layers.

## Problem & Intuition: Why You Cannot Train Neural Networks by Trial-and-Error Perturbation

Suppose you want to update a $P = 10^9$ (one-billion) parameter language model to lower next-token cross-entropy loss $L(\theta)$. The naive finite-difference approach nudges each parameter one at a time:

$$\frac{\partial L}{\partial w_i} \approx \frac{L(\dots, w_i + h, \dots) - L(\dots, w_i - h, \dots)}{2h}$$

Even if one forward pass takes 1 millisecond, computing a *single* gradient step over $10^9$ weights would take $2 \times 10^9$ passes—**23 days per step**!

**Reverse-mode automatic differentiation (backpropagation)** solves this by recording intermediate operations in a **computation graph** during the forward pass, then walking backward from the single scalar loss $L$ once, multiplying and summing local derivatives via the chain rule. Whether $P$ is 100 or 100 billion, one full gradient vector costs only ~2–3x one forward pass.

## Architecture & Mechanism: Forward Flow vs. Backward Gradient Routing

Trace a compact computation cell: $L = \text{ReLU}(w \cdot x + b)^2$, with intermediates $u = w \cdot x$, $z = u + b$, $a = \text{ReLU}(z)$, and $L = a^2$.

```mermaid
flowchart LR
    W["w = 2.0"] --> Mul["u = w * x = 6.0"]
    X["x = 3.0"] --> Mul
    Mul --> Add["z = u + b = 5.0"]
    B["b = -1.0"] --> Add
    Add --> Act["a = ReLU(z) = 5.0"]
    Act --> Sq["L = a^2 = 25.0"]

    Sq -. "dL/da = 2a = 10" .-> Act
    Act -. "dL/dz = 10 * 1 = 10" .-> Add
    Add -. "dL/du = 10, dL/db = 10" .-> Mul
    Mul -. "dL/dw = 10 * x = 30" .-> W
```

Four mental shortcuts let you read gradient flow through any Transformer diagram at a glance:

| Operation | Forward | Backward Gradient Routing | Practical Failure Mode |
| --- | --- | --- | --- |
| Addition (Residual Skip) | $y = a + b$ | **Distributor**: copies upstream gradient unchanged to both $a$ and $b$ | Residual stream $x + F(x)$ anchors deep gradient flow |
| Multiplication (Linear / Gate) | $y = w \cdot x$ | **Swapper & Scaler**: scales $w$'s grad by $x$ and $x$'s grad by $w$ | Unnormalized huge/tiny $x$ distorts weight gradients directly |
| `max` / `ReLU` | $y = \max(0, z)$ | **One-Way Switch**: passes gradient when $z > 0$, kills to `0` when $z \le 0$ | High LR pushes neurons negative permanently (**Dead ReLU** → modern LLMs use GELU / SiLU-SwiGLU) |
| Fan-out (tensor reused in multiple branches) | $x \to f(x), g(x)$ | **Accumulator**: sums gradients arriving from every branch ($\frac{\partial L}{\partial x} = \sum_k \frac{\partial L}{\partial y_k}\frac{\partial y_k}{\partial x}$) | Forgetting `optimizer.zero_grad()` accumulates gradients unintentionally across steps |

### Why Activation Memory Dominates Training VRAM

Look at multiplication's backward rule: computing $\frac{\partial L}{\partial w} = \frac{\partial L}{\partial y} \cdot x$ requires the **forward input $x$**! Frameworks must therefore keep every layer's intermediate activation tensors in GPU memory until the backward pass reaches that layer—which is exactly why **Activation Checkpointing** trades extra recomputation for dramatic VRAM savings in long-context training.

## Engineering Practice: 50-Line Pure-Python Autograd + Finite-Difference Gradient Check

Building a miniature reverse-mode engine and verifying it against centered finite differences (`gradcheck`) makes backpropagation permanently intuitive:

```python
from __future__ import annotations

import math


class Scalar:
    """Minimal reverse-mode autograd node using only the Python standard library."""

    def __init__(self, data: float, _children: tuple[Scalar, ...] = ()) -> None:
        self.data = float(data)
        self.grad = 0.0
        self._backward = lambda: None
        self._prev = set(_children)

    def __add__(self, other: Scalar | float) -> Scalar:
        other = other if isinstance(other, Scalar) else Scalar(other)
        out = Scalar(self.data + other.data, (self, other))

        def _backward() -> None:
            # Addition distributes upstream gradient; += accumulates across fan-out branches!
            self.grad += out.grad
            other.grad += out.grad

        out._backward = _backward
        return out

    def __mul__(self, other: Scalar | float) -> Scalar:
        other = other if isinstance(other, Scalar) else Scalar(other)
        out = Scalar(self.data * other.data, (self, other))

        def _backward() -> None:
            self.grad += other.data * out.grad
            other.grad += self.data * out.grad

        out._backward = _backward
        return out

    def silu(self) -> Scalar:
        """Smooth SiLU(x) = x * sigmoid(x) used inside modern SwiGLU LLM blocks."""
        sig = 1.0 / (1.0 + math.exp(-self.data))
        out = Scalar(self.data * sig, (self,))

        def _backward() -> None:
            local_grad = sig * (1.0 + self.data * (1.0 - sig))
            self.grad += local_grad * out.grad

        out._backward = _backward
        return out

    def backward(self) -> None:
        """Topologically sort the DAG, then propagate gradients in reverse order."""
        topo: list[Scalar] = []
        visited: set[Scalar] = set()

        def build(node: Scalar) -> None:
            if node not in visited:
                visited.add(node)
                for parent in node._prev:
                    build(parent)
                topo.append(node)

        build(self)
        self.grad = 1.0
        for node in reversed(topo):
            node._backward()


def eval_loss(w_val: float, x_val: float, b_val: float) -> tuple[Scalar, Scalar, Scalar]:
    """Residual block graph: y = x + SiLU(w * x + b), L = (y - 4.0)^2."""
    w, x, b = Scalar(w_val), Scalar(x_val), Scalar(b_val)
    y = x + (w * x + b).silu()  # x fans out into both skip and nonlinear branches!
    diff = y + Scalar(-4.0)
    loss = diff * diff
    loss.backward()
    return loss, w, x


def numerical_grad_check(w_val: float, x_val: float, b_val: float, h: float = 1e-6) -> None:
    loss, w, x = eval_loss(w_val, x_val, b_val)

    f_w_plus = eval_loss(w_val + h, x_val, b_val)[0].data
    f_w_minus = eval_loss(w_val - h, x_val, b_val)[0].data
    num_dw = (f_w_plus - f_w_minus) / (2 * h)

    f_x_plus = eval_loss(w_val, x_val + h, b_val)[0].data
    f_x_minus = eval_loss(w_val, x_val - h, b_val)[0].data
    num_dx = (f_x_plus - f_x_minus) / (2 * h)

    print(f"loss={loss.data:.6f}")
    print(f"dL/dw: autograd={w.grad:.8f} | numerical={num_dw:.8f} | diff={abs(w.grad - num_dw):.2e}")
    print(f"dL/dx: autograd={x.grad:.8f} | numerical={num_dx:.8f} | diff={abs(x.grad - num_dx):.2e}")
    assert abs(w.grad - num_dw) < 1e-7 and abs(x.grad - num_dx) < 1e-7


if __name__ == "__main__":
    numerical_grad_check(w_val=0.8, x_val=1.5, b_val=-0.2)
```

Notice why `+=` matters: `x` feeds *both* the skip connection and the `SiLU` branch. Overwriting `self.grad = ...` instead of `+=` silently drops one branch's derivative—and `numerical_grad_check` catches that bug instantly! Even for custom Triton/CUDA kernels today, `torch.autograd.gradcheck` remains the gold-standard correctness test.

## Engineering Tradeoffs and Common Pitfalls

| Differentiation Mode | Cost ($P$ params $\to 1$ scalar loss) | Precision | Production Role |
| --- | --- | --- | --- |
| Centered Finite Differences | $O(P)$ forward passes | Truncation + rounding ($\sim 10^{-7}$) | Never for training; gold-standard unit test for custom backward kernels |
| Forward-Mode AD (JVP) | $O(P)$ passes (fast when outputs $\gg$ inputs) | Machine precision | Sensitivity analysis, directional derivatives, physics sims |
| Reverse-Mode AD (Backprop) | **$O(1)$ forward + 1 backward pass** | Machine precision | **Universal engine for deep learning and LLM training** |

**Three diagnostic gradient symptoms:**
1. **Exploding gradients (`grad_norm` spikes to $10^4$ or `inf`)**: Multiplying Jacobians with spectral norm > 1 or corrupted outlier batches. Standard fix: **Global Gradient Clipping (`max_norm=1.0`)**, preserving gradient direction while bounding step magnitude.
2. **Vanishing gradients (early layers stop learning)**: Deep stacks without residuals plus saturating activations (`sigmoid` derivative peaks at `0.25`, so $0.25^{20} \approx 9 \times 10^{-13}$!). Fixed via **Pre-Norm residuals + non-saturating SiLU/GELU + variance-preserving init**.
3. **Forgetting `torch.inference_mode()` during serving/eval**: Leaving autograd enabled caches every intermediate activation for a backward pass that never arrives—wasting massive VRAM and throughput.

## Self-Check

1. **In a 30-layer plain network using `sigmoid` activations (max derivative $0.25$) with unit-scale weights, why does layer 1 barely move? How does adding a residual skip $x_{l+1} = x_l + F_l(x_l)$ transform the gradient formula?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Without skip connections, backpropagating across 30 layers multiplies 30 local derivatives, shrinking gradients by at least $0.25^{30} \approx 8.7 \times 10^{-19}$ (vanishing gradients). With residual skips $x_{l+1} = x_l + F_l(x_l)$, each layer Jacobian becomes $I + \frac{\partial F_l}{\partial x_l}$, so the expanded product always retains an unattenuated identity highway $I$ carrying $\frac{\partial L}{\partial x_{30}}$ straight back to layer 1.

</details>

2. **In our `Scalar` autograd engine, why must `backward()` topologically sort the graph and iterate in reverse order rather than recursively pushing gradients downward on the fly?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A computation graph is a **DAG** with diamond fan-out/fan-in patterns (like `x` feeding both a skip path and a nonlinear branch), not a tree. Naive recursive backward traversal triggers `x._backward()` *before* all downstream branches finish accumulating into `x.grad`—and visits shared ancestors exponentially many times. Reverse topological order guarantees every node finishes collecting all downstream gradients before executing `_backward()` exactly once in $O(V + E)$ time.

</details>

3. **Why does full fine-tuning an 8B-parameter model consume dramatically more GPU VRAM than serving the same model in `bf16`? Name the three main extra memory consumers.**

<details>
<summary>Show Reference Answer & Explanation</summary>

Serving in `bf16` mainly stores ~16 GB of weights plus KV Cache. Full training adds three massive pools: (1) **Parameter gradients** (~16 GB in `bf16`); (2) **Optimizer states** (AdamW stores `fp32` master weights + first moment $m$ + second moment $v$, totaling ~12 bytes/param $\approx 96\text{ GB}$); and (3) **Saved forward activations** needed to compute local derivatives during backprop, scaling strongly with batch size and context length.

</details>

## References

- [Calculus on Computational Graphs: Backpropagation (Christopher Olah, 2015)](https://colah.github.io/posts/2015-08-Backprop/) — Clear visual guide to reverse-mode differentiation as path summation.
- [PyTorch Autograd Mechanics Documentation](https://pytorch.org/docs/stable/notes/autograd.html) — Dynamic computation graphs, leaf tensors, and `inference_mode`.
- [Deep Residual Learning for Image Recognition (He et al., CVPR 2016)](https://arxiv.org/abs/1512.03385) — Landmark residual skip architecture resolving deep degradation.
- [Automatic Differentiation in Machine Learning: a Survey (Baydin et al., JMLR 2018)](https://arxiv.org/abs/1502.05767) — Comprehensive comparison of numerical, symbolic, forward, and reverse AD.
