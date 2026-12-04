---
title: "Bounded Regular Expressions and ReDoS Defense"
tags:
  - AI-Agent-Engineer
  - regex
  - redos
  - security
  - data-contracts
difficulty: beginner
estimated_minutes: 25
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数据契约与数据结构/04-有界正则表达式与ReDoS防御.md
translation_source_hash: fef243ff053a08fd8fc8410a4cf1d50c73bcdcf621159e96de6b1ec44333fd46
translation_route: zh-CN/数据契约与数据结构/04-有界正则表达式与ReDoS防御
translation_default_route: zh-CN/数据契约与数据结构/04-有界正则表达式与ReDoS防御
---

# Bounded Regular Expressions and ReDoS Defense

> [!abstract] Core Mental Model
> - **Python's stdlib `re` is a backtracking NFA engine**: Whenever a pattern combines overlapping alternatives with nested quantifiers, worst-case runtime collapses from $O(n)$ to $O(2^n)$—just 30 characters can lock an entire `asyncio` event loop solid.
> - **LLM pipelines are prime ReDoS targets**: Models occasionally fall into repetition loops (emitting 2,000 spaces, asterisks, or unclosed tags), and scraped web content can carry adversarial strings. Running complex regexes over unbounded text plants a ticking outage bomb.
> - **Defend systematically, not by guesswork**: Cap input length before scanning, write unambiguous linear patterns (disjoint character classes, explicit `{1,N}` bounds, possessive quantifiers), route dynamic or complex patterns to linear-time engines (`re2` / `ripgrep`), and use real parsers for JSON/HTML/Markdown.

## Problem & Intuition: How 30 Characters Freeze an Async Agent Service

A real production postmortem pattern: a team ships a support agent that masks PII and extracts citation tokens `[doc-123]` before saving completions. To validate email-like addresses, an engineer writes an innocent-looking pattern:

```python
import re

# Classic catastrophic backtracking trap: outer `+` and inner `+` share an overlapping character set!
BAD_PATTERN = re.compile(r"^([a-zA-Z0-9]+)+@example\.com$")
```

On `"alice@example.com"`, it finishes in 0.002 ms. In production, a truncated model completion emits `"aaaaaaaaaaaaaaaaaaaaaaaaaaaa!"`—29 characters with no `@example.com` suffix.

Instantly, the entire FastAPI `asyncio` worker freezes. Health checks time out, 200 concurrent SSE streams stall, and Kubernetes enters a CrashLoopBackOff storm. Why?

Python's `re` module (like JavaScript `RegExp` and default PCRE) uses a **backtracking Nondeterministic Finite Automaton (NFA)**. Before conceding that the string cannot match, it tries every possible partition of those 28 `a` characters into groups for `([a-zA-Z0-9]+)+`: `(28)`, `(27, 1)`, `(26, 2)`, `(26, 1, 1)`... totaling $2^{n-1}$ paths!

| Consecutive `a` length $n$ | Backtracking paths $2^{n-1}$ | Approximate single-core runtime |
| --- | --- | --- |
| 15 | 16,384 | ~1 ms |
| 22 | 2,097,152 | ~150 ms |
| 28 | 134,217,728 | ~10 s (event loop frozen) |
| 35 | $1.7 \times 10^{10}$ | > 20 minutes |

This is **ReDoS (Regular Expression Denial of Service)**. Worse, you do not even need obvious `(a+)+` nesting to trigger quadratic or exponential blowups—three everyday agent patterns cause it quietly:

1. **Chained wildcards**: `r".*<think>.*</think>.*"` over long text containing multiple `<think>` tags without a closing `</think>` triggers $O(n^2)$ or $O(n^3)$ backtracking.
2. **Overlapping alternation inside a quantifier**: `r"(\w|\d)+$"` or `r"([a-z]+|[a-z0-9]+)+$"`—because `\w` already contains `\d`, identical characters have two valid paths on every step.
3. **Unanchored multi-line scans**: Running `re.search(r"foo[\s\S]*bar[\s\S]*baz", html)` across a 200 KB scraped page with many `foo` tokens and zero `baz` tokens explodes CPU time.

## Architecture & Mechanism: Backtracking NFA vs. Linear Thompson Engines

Knowing the two regex engine families lets you spot risk on sight:

```mermaid
flowchart TB
    Input["Input String (Enforce Hard Length Cap First)"] --> Choice{"Task Classification"}
    Choice -->|"Structured Grammar (JSON / HTML / Markdown / SQL)"| Parser["Dedicated Linear Parser (Never Parse Nesting with Regex)"]
    Choice -->|"Simple Pattern (ID / Date / Prefix / Light Redaction)"| Check{"Is Pattern Provably Unambiguous & Linear?"}
    Check -->|"Yes: Disjoint Classes + Bounded {1,N} + Anchored"| PyRe["Python re (Optional 3.11+ Atomic Groups / Possessive Quantifiers)"]
    Check -->|"No: Dynamic or Complex User/Model Pattern"| Engine["google-re2 (Thompson NFA O(n)) or ripgrep with Timeout"]
```

- **Backtracking NFA (Python `re`, JS `RegExp`)**: Depth-first search over matching states. Supports backreferences (`\1`) and arbitrary lookarounds, but revisits states without memoization, opening the door to exponential blowups.
- **Thompson NFA / DFA (Google RE2, Rust `regex`, Go `regexp`)**: Advances the entire set of active automaton states in lockstep one character at a time. Mathematically guarantees **$O(n \cdot m)$ linear time** (text length $n$, pattern size $m$), making ReDoS impossible—at the minor tradeoff of disallowing backreferences and arbitrary lookarounds.

> [!tip] Python 3.11+ Anti-Backtracking Tools: Atomic Groups & Possessive Quantifiers
> Since Python 3.11, stdlib `re` supports **atomic groups `(?>...)`** and **possessive quantifiers `*+`, `++`, `?+`, `{m,n}+`**. Once matched, the engine refuses to backtrack into those characters. Still, treat them as a secondary seatbelt—your primary discipline is always disjoint character classes plus strict length bounds.

## Engineering Practice: Before vs. After Bounded Extraction

### Scenario: Log Redaction and Citation / Reasoning-Block Extraction

Start with three fragile patterns commonly found in early agent codebases (Before):

```python
import re

# Before 1: Nested quantifiers — 35 chars without match freezes CPU
BAD_TAG = re.compile(r"^([a-z0-9_-]+)+$")

# Before 2: Greedy wildcard across tags + quadratic scanning on unclosed tag
BAD_THINK = re.compile(r"<think>.*</think>", re.DOTALL)

# Before 3: Unbounded input length + overlapping nested groups
BAD_EMAIL = re.compile(r"([\w.+-]+)+@([\w-]+\.)+[\w-]+")
```

Now rewrite them as bounded, linear-time production utilities (After):

```python
from __future__ import annotations

import re

# 1. Enforce an explicit scan budget before touching any regex engine
MAX_SCAN_CHARS = 32_768

# 2. Eliminate nested quantifiers, bound repetitions {1,N}, and use true anchors \A/\Z
SAFE_REQUEST_ID = re.compile(r"\Areq-[0-9]{4,12}\Z")

# 3. Simple bounded token capture
SAFE_CITATION = re.compile(r"\[doc-([0-9]{1,8})\]")

# 4. Disjoint character classes + explicit upper bounds on every segment
SAFE_EMAIL = re.compile(
    r"\b[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9-]{1,63}(?:\.[a-zA-Z0-9-]{1,63}){1,8}\b"
)


def extract_citations_bounded(text: str, *, max_chars: int = MAX_SCAN_CHARS, max_hits: int = 50) -> list[str]:
    """Extract citation IDs with both input-length and match-count caps."""
    if len(text) > max_chars:
        raise ValueError(f"input exceeds max scan budget ({max_chars} chars)")
    hits: list[str] = []
    for match in SAFE_CITATION.finditer(text):
        hits.append(match.group(1))
        if len(hits) >= max_hits:
            break
    return hits


def strip_think_blocks_linear(text: str, *, max_chars: int = 128_000) -> str:
    """Strip <think>...</think> via O(n) pointer scanning with zero regex backtracking."""
    if len(text) > max_chars:
        raise ValueError("input exceeds max length")
    open_tag, close_tag = "<think>", "</think>"
    out: list[str] = []
    pos = 0
    while True:
        start = text.find(open_tag, pos)
        if start == -1:
            out.append(text[pos:])
            break
        out.append(text[pos:start])
        end = text.find(close_tag, start + len(open_tag))
        if end == -1:
            # Truncated completion without closing tag: fail closed so raw chain-of-thought does not leak
            break
        pos = end + len(close_tag)
    return "".join(out).strip()


def redact_emails_bounded(text: str, *, max_chars: int = MAX_SCAN_CHARS) -> str:
    if len(text) > max_chars:
        raise ValueError("input exceeds max length")
    return SAFE_EMAIL.sub("[REDACTED_EMAIL]", text)


if __name__ == "__main__":
    raw = "<think>drafting with alice@example.com</think>See [doc-104] and [doc-209]."
    clean = strip_think_blocks_linear(raw)
    print("Clean:", redact_emails_bounded(clean))
    print("Citations:", extract_citations_bounded(clean))
```

Notice two subtle best practices here:
- Use `\A` and `\Z` (or `.fullmatch()`) rather than `^` and `$` for whole-string validation! In Python `re`, `$` silently matches *just before a trailing `\n`*, meaning `"req-0001\n"` slips past `re.match(r"^req-[0-9]{4}$", s)`—opening log-injection and path-handling bugs.
- For literal delimiters like `<think>...</think>` or YAML `---` fences, C-backed `str.find()` is 5–10x faster than regex and strictly $O(n)$ by construction.

### Local Micro-Benchmark: Seeing Backtracking Firsthand

Run this quick snippet to compare a catastrophic pattern on 25 characters against a bounded linear pattern on 100,001 characters:

**Bash (macOS / Linux):**

```bash
python3 -c '
import re, time
bad = re.compile(r"^([a-z]+)+$")
good = re.compile(r"\A[a-z]{1,64}\Z")

t0 = time.perf_counter()
bad.match("a" * 24 + "!")
print(f"bad (25 chars): {(time.perf_counter() - t0)*1000:.2f} ms")

t0 = time.perf_counter()
good.match("a" * 100_000 + "!")
print(f"good (100,001 chars): {(time.perf_counter() - t0)*1000:.4f} ms")
'
```

**PowerShell (Windows):**

```powershell
python -c "
import re, time
bad = re.compile(r'^([a-z]+)+$')
good = re.compile(r'\A[a-z]{1,64}\Z')

t0 = time.perf_counter()
bad.match('a' * 24 + '!')
print(f'bad (25 chars): {(time.perf_counter() - t0)*1000:.2f} ms')

t0 = time.perf_counter()
good.match('a' * 100_000 + '!')
print(f'good (100,001 chars): {(time.perf_counter() - t0)*1000:.4f} ms')
"
```

Whenever your application accepts **user-supplied or LLM-generated regex patterns** (for example, a coding agent's `grep_search` tool), **never** pass untrusted patterns into Python `re`. Delegate to `ripgrep` (Rust's linear-time regex crate) or `google-re2`, combined with subprocess timeouts and byte-output limits.

## Engineering Tradeoffs and Common Pitfalls

| Approach | Worst-Case Complexity | Feature Coverage | Engineering Guidance |
| --- | --- | --- | --- |
| Python stdlib `re` (linear, bounded) | $O(n)$ when unambiguous; $O(2^n)$ if careless | Full PCRE subset + 3.11+ possessive quantifiers | Only for **hardcoded, adversarial-tested patterns** paired with strict input length limits |
| `google-re2` / Rust `regex` / `ripgrep` | Guaranteed $O(n)$ | No backreferences or arbitrary lookarounds | **Mandatory** whenever users or LLMs supply dynamic search patterns |
| Third-party `regex` package with `timeout=` | Interruptible on timeout | Full PCRE + Unicode categories | Useful safety net for legacy complex patterns (still runs synchronously until timeout) |
| Dedicated parsers (`json`, `markdown-it-py`, `html.parser`, `ast`) | $O(n)$ | Arbitrary nested grammars | Always preferred over regex for JSON, HTML, Markdown, or source code |

**Common misconception: "Adding lazy `?` (`.*?`) prevents ReDoS."**
False! Lazy quantifiers merely flip the search order from longest-first to shortest-first; they do **not** eliminate backtracking states. Multiple chained `.*?` tokens failing at an end anchor still incur quadratic or worse blowups. Eliminating ambiguity—ensuring each substring has only one way to match—is what guarantees linear performance.

## Self-Check

1. **Why is an 8-second ReDoS regex inside an `asyncio` agent gateway dramatically worse than an 8-second external HTTP call?**

<details>
<summary>Show Reference Answer & Explanation</summary>

An 8-second `await client.get(...)` yields control back to the event loop while waiting on socket I/O, so the worker keeps serving hundreds of other sessions and health checks concurrently. Python's `re` runs synchronously in C while holding the GIL and never yields—freezing the entire event loop for 8 full seconds, stalling every active SSE stream, failing Kubernetes liveness probes, and triggering cascading retries and pod restarts.

</details>

2. **Which snippet below silently accepts `"req-1234\n"`, why, and how do you fix it?**
   - A: `re.compile(r"^req-[0-9]{4}$").match(s)`
   - B: `re.compile(r"^req-[0-9]{4}$").fullmatch(s)`

<details>
<summary>Show Reference Answer & Explanation</summary>

Snippet A accepts `"req-1234\n"` because in Python `re`, `$` matches either the true end of the string *or* right before a single trailing `\n` even without `re.MULTILINE`. As a result, `match()` succeeds after consuming `"req-1234"` and leaves the trailing newline unchecked (creating log-injection and path hazards). Fix it by calling `.fullmatch(s)` (as in B) or anchoring strictly with `\A...\Z`.

</details>

3. **You are building a coding agent and want to expose `search_code(pattern: str, path: str)` so the model can run regex searches over a repository. What four guardrails make that tool ReDoS- and context-safe?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Layer four protections: (1) **Linear-time engine**: never run `re.compile(pattern)` inside the Python agent process; execute `ripgrep` (`rg`, backed by Rust's linear-time regex automaton) or `google-re2`; (2) **Input validation**: cap `pattern` length (e.g., `<= 256` chars) and canonicalize `path` inside the workspace root; (3) **Hard execution timeout**: enforce a strict wall-clock timeout (e.g., 5 s) and kill runaway subprocesses; (4) **Output bounding**: cap match count (e.g., top 50 hits) and per-line character length so matching a 2 MB minified `bundle.min.js` line cannot blow up the agent's context window.

</details>

## References

- [Regular Expression Matching Can Be Simple And Fast (Russ Cox, 2007)](https://swtch.com/~rsc/regexp/regexp1.html) — The classic explanation of backtracking NFA vs. Thompson NFA performance.
- [OWASP Regular Expression Denial of Service (ReDoS)](https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS) — Vulnerability patterns and mitigation checklist.
- [Python `re` Standard Library Documentation (3.11+ Atomic Grouping & Possessive Quantifiers)](https://docs.python.org/3/library/re.html) — Semantics of `(?>...)`, possessive quantifiers, and `\A`/`\Z`.
- [Google RE2 Design Philosophy](https://github.com/google/re2/wiki/WhyRE2) — Why linear-time guarantees matter for untrusted pattern matching.
