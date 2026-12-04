---
title: "Codebase Perception and Context Indexing: Repo Maps, Tree-sitter ASTs, ripgrep, and LSP Semantic Tools"
tags:
  - coding-agent
  - repo-map
  - tree-sitter
  - ripgrep
  - lsp
  - context-indexing
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Coding Agent与Harness工程/02-代码库感知与上下文索引.md
translation_source_hash: acf594ff4cddb1b8752a6ca3a87ab73e5858a4083416689983c2904f0bdd56b6
translation_route: zh-CN/Coding-Agent与Harness工程/02-代码库感知与上下文索引
translation_default_route: zh-CN/Coding-Agent与Harness工程/02-代码库感知与上下文索引
---

# Codebase Perception and Context Indexing: Repo Maps, Tree-sitter ASTs, ripgrep, and LSP Semantic Tools

> [!abstract] Core Mental Model
> - **Naive vector RAG struggles on real codebases**: source code is a tightly coupled symbol graph (definitions, call sites, types, inheritance), not loose prose; fixed-character chunks sever function signatures from callers and drift out of date on every `git pull`.
> - **Modern 2026 coding agents use a four-layer progressive perception stack**: `AGENTS.md` architecture map $\to$ **Tree-sitter AST Repo Map** (PageRank-weighted symbol skeleton) $\to$ **`ripgrep` / `glob`** (zero-index lexical search) $\to$ **LSP** (compiler-grade definitions, references, and diagnostics).
> - **Decouple localization from editing**: spend minimal tokens pinpointing the exact 2–5 relevant files and line ranges first, then pull clean windowed slices into the active editing context.

## Why Dumping a 300K-LOC Repo Into a Vector DB Usually Disappoints

Engineers coming from document RAG instinctively slice `.py`/`.ts` files into 800-token chunks, embed them into a vector database, and feed Top-10 chunks to a coding agent. On real production repositories, four failure modes show up fast:
1. **Broken symbol boundaries**: querying "fix rounding in `InvoiceService.calculate_tax`" retrieves 10 log helpers mentioning `tax` and `round` while missing the abstract `TaxStrategy` base class defining the actual rounding contract.
2. **Incomplete refactoring recall**: changing a shared function signature requires **100% recall of all 47 call sites**, not the "top 20 semantically closest chunks."
3. **Stale indexes**: developers switch branches and edit files every minute; keeping embeddings synchronized adds latency, compute overhead, and stale line numbers.
4. **KV-cache thrashing**: shifting Top-K chunks inside the prompt prefix breaks prompt caching across turns.

That is why Aider, Claude Code, Codex, and Cursor converged on a sharper **four-layer perception stack**.

## The Four-Layer Codebase Perception Stack

```mermaid
flowchart TD
    Q["Task Input (Issue / Traceback / Spec)"] --> L1["L1: Structural Map (AGENTS.md + Top-Level Tree, ~300 Tokens)"]
    L1 --> L2["L2: AST Repo Map (Tree-sitter Symbols + Reference-Graph PageRank, ~1.5K Tokens)"]
    L2 --> L3["L3: Fast Lexical / Path Search (glob + ripgrep, zero-index latency)"]
    L3 --> L4["L4: Compiler-Grade Semantics (LSP: goto_definition / find_references / diagnostics)"]
    L4 --> READ["L5: Scoped Window Read (read_window loads only target symbols)"]
```

### 1. Tree-sitter AST + Personalized PageRank Repo Maps

How do you give an agent an accurate bird's-eye skeleton of a 100,000-line codebase inside a **1,500–2,000 token budget**? Aider's **Repo Map** solves it cleanly:
1. **Build the symbol reference graph**: parse files with **Tree-sitter** (fast, incremental, error-tolerant across 40+ languages) to extract **Definitions** (classes, methods, function signatures) and **References** (identifiers called or imported), forming a directed graph $G = (V, E)$.
2. **Run Personalized PageRank**: seed personalization weights on files or symbols already mentioned in the issue/chat so closely connected domain modules outrank generic utilities.
3. **Budget-fit signatures**: emit only file paths and class/function signatures (omitting bodies) in rank order until filling `max_map_tokens`.

### 2. `ripgrep` (`rg`) and `glob`: Real-Time Lexical Precision

Anthropic's Claude Code architecture demonstrated that frontier reasoning models paired with fast, `.gitignore`-aware `glob` and `ripgrep` outperform static vector search on live workspaces. Always wrap `rg` with ACI guardrails:
- Cap `max_results` (e.g., 50 hits) with a helpful overflow message ("612 total matches; narrow the path or pattern");
- Skip lockfiles, binaries, and minified bundles (`--glob '!*.lock' --glob '!*.min.js'`);
- Offer a `files_only` mode so the agent inspects candidate paths before pulling matching lines.

### 3. LSP (Language Server Protocol): Compiler-Grade Navigation

Lexical search still confuses comments, docs, and identically named methods across classes. Wrapping **LSP** servers (`basedpyright`, `tsserver`, `gopls`, `rust-analyzer`) exposes four razor-sharp tools:
- `lsp_definition(file, line, col)`: jumps cleanly across re-exports and inheritance;
- `lsp_references(file, line, col)`: finds **every single semantic call site** before signature refactors;
- `lsp_hover(file, line, col)`: retrieves inferred type signatures and docstrings without reading whole files;
- `lsp_diagnostics(file)`: surfaces type and undefined-name errors in 50ms—100x faster than a full test suite.

## Practical Code: Zero-Dependency Python AST + Personalized PageRank Repo Map

This self-contained Python 3.12+ module implements the exact Repo Map ranking algorithm (swap `ast.parse` for `tree-sitter` to support polyglot repos):

```python
import ast
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class FileSymbols:
    rel_path: str
    definitions: tuple[str, ...]
    signatures: tuple[str, ...]
    references: frozenset[str]


def extract_python_symbols(repo_root: Path, file_path: Path) -> FileSymbols | None:
    try:
        source = file_path.read_text(encoding="utf-8")
        tree = ast.parse(source, filename=str(file_path))
    except (OSError, SyntaxError, UnicodeDecodeError):
        return None

    defs: list[str] = []
    sigs: list[str] = []
    refs: set[str] = set()

    for node in ast.walk(tree):
        if isinstance(node, ast.ClassDef):
            defs.append(node.name)
            bases = ", ".join(ast.unparse(b) for b in node.bases)
            sigs.append(f"class {node.name}({bases}):" if bases else f"class {node.name}:")
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            defs.append(node.name)
            prefix = "async def" if isinstance(node, ast.AsyncFunctionDef) else "def"
            args = ast.unparse(node.args)
            ret = f" -> {ast.unparse(node.returns)}" if node.returns else ""
            sigs.append(f"  {prefix} {node.name}({args}){ret}")
        elif isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load):
            refs.add(node.id)
        elif isinstance(node, ast.Attribute) and isinstance(node.ctx, ast.Load):
            refs.add(node.attr)

    rel = file_path.relative_to(repo_root).as_posix()
    return FileSymbols(rel, tuple(defs), tuple(sigs), frozenset(refs))


def build_ranked_repo_map(
    repo_root: Path,
    *,
    focus_files: set[str] | None = None,
    max_chars: int = 4000,
    damping: float = 0.85,
    iterations: int = 20,
) -> str:
    """Rank repository files via Personalized PageRank over the symbol reference graph."""
    py_files = sorted(
        p for p in repo_root.rglob("*.py")
        if not any(part.startswith(".") or part in {"node_modules", "__pycache__", ".venv"} for part in p.parts)
    )
    parsed = [sym for p in py_files if (sym := extract_python_symbols(repo_root, p)) is not None]
    if not parsed:
        return "(no Python source files found)"

    # 1. Invert symbol -> defining files and build directed edges (caller -> definer)
    symbol_owners: dict[str, list[str]] = defaultdict(list)
    by_path = {item.rel_path: item for item in parsed}
    for item in parsed:
        for sym in item.definitions:
            symbol_owners[sym].append(item.rel_path)

    outbound: dict[str, dict[str, float]] = {p: defaultdict(float) for p in by_path}
    for src in parsed:
        for ref in src.references:
            for dst in symbol_owners.get(ref, ()):
                if dst != src.rel_path:
                    outbound[src.rel_path][dst] += 1.0

    # 2. Personalized PageRank biased toward active task focus_files
    nodes = list(by_path.keys())
    focus = focus_files or set()
    base_weight = {n: (5.0 if n in focus else 1.0) for n in nodes}
    norm = sum(base_weight.values())
    personalization = {n: w / norm for n, w in base_weight.items()}
    ranks = dict(personalization)

    for _ in range(iterations):
        next_ranks = {n: (1.0 - damping) * personalization[n] for n in nodes}
        for src, edges in outbound.items():
            total_w = sum(edges.values())
            if total_w == 0:
                for dst in nodes:
                    next_ranks[dst] += damping * ranks[src] * personalization[dst]
            else:
                for dst, weight in edges.items():
                    next_ranks[dst] += damping * ranks[src] * (weight / total_w)
        ranks = next_ranks

    # 3. Emit top-ranked file skeletons strictly within max_chars budget
    ranked_files = sorted(nodes, key=lambda n: ranks[n], reverse=True)
    chunks: list[str] = []
    used = 0
    for path in ranked_files:
        item = by_path[path]
        if not item.signatures:
            continue
        block = f"# {path} (rank={ranks[path]:.3f})\n" + "\n".join(item.signatures[:20]) + "\n"
        if used + len(block) > max_chars:
            break
        chunks.append(block)
        used += len(block)
    return "\n".join(chunks)
```

### Cross-Platform High-Signal `ripgrep` Invocation

```bash
# macOS / Linux (Bash)
rg --type py --line-number --max-count 5 --glob '!.venv/**' "def validate_" content/example-resources/en/
```

```powershell
# Windows (PowerShell)
if (Get-Command rg -ErrorAction SilentlyContinue) {
    rg --type py --line-number --max-count 5 --glob '!.venv/**' "def validate_" content\example-resources\en\
} else {
    Get-ChildItem -Path content\example-resources\en\ -Recurse -Filter *.py | Select-String -Pattern "def validate_" | Select-Object -First 20 Path, LineNumber, Line
}
```

## Comparing Perception Tools

| Tool | Freshness | Semantic Precision | Polyglot Cost | Token Efficiency | Irreplaceable Strength |
| --- | --- | --- | --- | --- | --- |
| **Tree-sitter Repo Map** | Very high (incremental ms) | High (AST signatures + graph rank) | Low (40+ grammars) | **Highest** | Instant architectural overview of unfamiliar repos |
| **`ripgrep` + `glob`** | **Real-time (zero index)** | Medium (lexical regex) | Zero | High (with result caps) | Exact error strings, config keys, env vars, filenames |
| **LSP (`pyright`/`tsserver`/`gopls`)** | High (warm daemon) | **Highest (compiler-complete)** | Moderate (per-language servers) | Very high | 100% call-site recall for refactors + 50ms type diagnostics |
| **Code Embeddings** | Lower (index lag) | Medium (semantic similarity) | Low | Medium | Auxiliary conceptual discovery in multi-million-LOC monorepos |

> [!tip] Delegate Heavy Exploration to an Isolated Read-Only Subagent
> When localizing an unfamiliar bug spans 30+ files, dispatch a read-only Explorer Subagent armed with `glob`, `rg`, `lsp`, and `read_window`. Let it burn 40K tokens in its own ephemeral window and return a crisp 600-token pointer map to the lead coding agent.

## Self-Check

1. When changing the signature of a shared function `compute_discount(cart)`, why can `ripgrep` still miss callers or hit false positives, whereas LSP `find_references` solves both?

<details>
<summary>Show Reference Answer & Explanation</summary>

`ripgrep` matches raw characters: it produces **false positives** in comments, docs, and unrelated classes sharing the method name, and **false negatives** whenever callers import under an alias (`from pricing import compute_discount as calc_disc`) or invoke through polymorphic overrides. LSP `find_references` walks the compiler's resolved symbol table, giving exact, complete call-site coverage.

</details>

2. In `build_ranked_repo_map`, why does **Personalized PageRank** (biasing restart probability toward `focus_files`) outperform standard uniform PageRank?

<details>
<summary>Show Reference Answer & Explanation</summary>

Uniform PageRank always elevates ubiquitous utility modules (`logger.py`, `constants.py`, `exceptions.py`) because every file imports them. When debugging `billing/checkout.py`, you want the symbol graph centered tightly around checkout's callers and dependencies—which Personalized PageRank surfaces automatically.

</details>

3. Why do local coding agents like Claude Code default to `glob` + `ripgrep` + on-demand reads rather than indexing every repository into a vector database upfront?

<details>
<summary>Show Reference Answer & Explanation</summary>

Four practical reasons: (1) zero index staleness across constant branch switches and edits; (2) no code exfiltration to external embedding APIs or background daemon footprint; (3) frontier models excel at iterative lexical narrowing when paired with Repo Maps; and (4) semantic indexing is better kept as an optional overlay for giant multi-million-line monorepos.

</details>

## References

- Aider Engineering Blog, *Building a Better Repository Map with Tree-sitter*: https://aider.chat/2023/10/22/repomap.html
- Tree-sitter Documentation: https://tree-sitter.github.io/tree-sitter/
- Microsoft Language Server Protocol Specification: https://microsoft.github.io/language-server-protocol/
- BurntSushi `ripgrep` Guide: https://github.com/BurntSushi/ripgrep/blob/master/GUIDE.md
