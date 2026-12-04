---
title: "Reliable File Editing Protocols: Whole-File Rewrite, Unified Diff, Search/Replace Blocks, and AST-Level Edits"
tags:
  - coding-agent
  - file-editing
  - unified-diff
  - search-replace
  - ast
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Coding Agent与Harness工程/03-高可靠文件编辑协议.md
translation_source_hash: 41e2b3e74704688f95b11800fa020b6de881342e84202af21277bf7aa6a0c5b6
translation_route: zh-CN/Coding-Agent与Harness工程/03-高可靠文件编辑协议
translation_default_route: zh-CN/Coding-Agent与Harness工程/03-高可靠文件编辑协议
---

# Reliable File Editing Protocols: Whole-File Rewrite, Unified Diff, Search/Replace Blocks, and AST-Level Edits

> [!abstract] Core Mental Model
> - **The edit format is one of the highest-leverage bottlenecks in a coding agent**: models routinely figure out the exact logical fix, then lose 15%–30% solve rate purely to line-number off-by-two drift, indentation mismatches, or lazy truncation comments (`// ... existing code ...`).
> - **LLMs excel at copying local text anchors and fail at mental line arithmetic**: strict GNU unified diffs (`@@ -142,18 +142,21 @@`) break constantly on hunk math, which is why **unique-anchor Search/Replace blocks** and **context-anchored patches (`apply_patch`)** became the 2025–2026 industry standard.
> - **High-reliability editing combines strict uniqueness, controlled whitespace fallback, EOL preservation, and a write-time syntax gate**: reject ambiguous or zero-match patches cleanly while returning the closest matching window so the model recovers in one turn.

## Why Asking LLMs for Raw `git diff` Fails So Often

Almost every first-time coding-agent builder exposes an `apply_patch(unified_diff: str)` tool backed by GNU `patch` or `git apply`—and watches 20%–35% of valid fixes bounce with `error: patch failed: src/billing.py:142`. Autoregressive LLMs clash structurally with strict diffs in three ways:
1. **Line-number and hunk-count drift**: adding 3 lines in hunk 1 throws off every downstream `@@ -old,count +new,count @@` header by 1–2 lines, causing strict `git apply` to reject the entire patch.
2. **Invisible whitespace & EOL fragility**: CRLF vs. LF or a single trailing space breaks strict hunk matching.
3. **Whole-file "lazy elision"**: falling back to whole-file rewrites burns 5,000 output tokens on a 500-line file—and risks the model emitting `# ... rest of file unchanged ...`, silently wiping out 400 lines of production code!

Aider's edit-format benchmarks alongside Anthropic's Claude Code (`Edit`) and OpenAI's Codex (`apply_patch`) converged on surgical, context-anchored editing protocols.

## Comparing the Four File Editing Protocols

```mermaid
flowchart LR
    E1["1. Whole-File Rewrite"] --> P1["Pro: Zero match error on tiny files / Con: Slow, costly, lazy truncation on big files"]
    E2["2. Strict Unified Diff (Line Numbers)"] --> P2["Pro: Familiar to humans / Con: High fail rate from @@ arithmetic drift"]
    E3["3. Unique-Anchor Search/Replace (Workhorse)"] --> P3["Pro: Zero line math, uniqueness safety, O(delta) tokens / Con: Needs 2-3 context lines"]
    E4["4. AST / Symbol-Level Edits (Tree-sitter/LibCST)"] --> P4["Pro: Guaranteed syntax, instant repo-wide rename / Con: Per-language cost; skips configs"]
```

| Edit Protocol | First-Try Hit Rate | Cost on >500-LOC Files | Primary Failure Mode | 2026 Production Role |
| --- | --- | --- | --- | --- |
| **Whole-File Rewrite** | High on tiny files; poor on large | Terrible ($O(N)$ output) | Lazy `# ... unchanged ...` deletes production code | **Only for brand-new files or files under ~100 lines** |
| **Strict Unified Diff** | Medium-low (un-tuned models) | Excellent ($O(\Delta)$) | Wrong `@@` line numbers or hunk counts | Avoid raw GNU strict mode; use **line-number-free context patches** (`apply_patch`) |
| **Unique Search/Replace** | **Very high (default winner)** | **Excellent ($O(\Delta)$)** | Too-short anchor matching 2+ places; trailing whitespace | **Default workhorse for 90% of edits** (Claude Code `Edit`, Aider) |
| **Line-Hash Anchors (Hashline)** | Very high | Excellent | Requires harness to inject short per-line hashes during reads | Great optimization to cut output tokens when paired with windowed reads |
| **AST / Symbol Refactors** | 100% valid syntax | Excellent | Cannot edit YAML, Markdown, or Makefiles; heavier setup | **Specialist companion** for repo-wide renames & import surgery via LSP/LibCST |

### Five Engineering Details Behind a 97% Hit-Rate Search/Replace Tool

1. **Enforce strict uniqueness (`occurrences == 1`)**: unless `replace_all=True` is passed explicitly, reject any anchor matching 0 or $\ge 2$ sites so the editor never silently mutates the wrong duplicate line.
2. **Preserve original line endings (CRLF vs. LF)**: normalize to `\n` in memory during matching, then restore original `\r\n` or `\n` on disk so a 3-line patch never creates an 800-line whitespace diff.
3. **Controlled two-tier fallback**: try exact match first, then trailing-whitespace-insensitive unique match—**never** use blind fuzzy similarity replacement that might alter a subtly different branch.
4. **Write-time syntax gate**: parse the candidate in memory (`ast.parse` for Python, `json.loads` for JSON, or Tree-sitter for TS/Go/Rust) before writing; reject syntax errors immediately leaving disk untouched.
5. **Actionable closest-match feedback**: on a miss, locate the highest-similarity line window via `difflib.SequenceMatcher` and return those exact numbered lines in the error message so the model succeeds on the next turn.

## Practical Code: `SafeSearchReplaceEditor` with Uniqueness, EOL Preservation, and AST Gate

```python
import ast
import difflib
import json
import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class EditResult:
    ok: bool
    message: str
    diff_preview: str = ""
    hint_window: str = ""


class SafeSearchReplaceEditor:
    """High-reliability unique-anchor editor with syntax gating and atomic disk replace."""

    def __init__(self, repo_root: Path) -> None:
        self.repo_root = repo_root.resolve()

    def _resolve_in_repo(self, rel_path: str) -> Path:
        target = (self.repo_root / rel_path).resolve()
        if not target.is_relative_to(self.repo_root):
            raise PermissionError(f"Path outside repository root: {rel_path}")
        return target

    @staticmethod
    def _validate_syntax(path: Path, candidate_text: str) -> str | None:
        suffix = path.suffix.lower()
        if suffix == ".py":
            try:
                ast.parse(candidate_text, filename=str(path))
            except SyntaxError as exc:
                return f"Python SyntaxError at line {exc.lineno}, col {exc.offset}: {exc.msg}"
        elif suffix == ".json":
            try:
                json.loads(candidate_text)
            except json.JSONDecodeError as exc:
                return f"JSON DecodeError at line {exc.lineno}, col {exc.colno}: {exc.msg}"
        return None

    @staticmethod
    def _closest_window_hint(content_lines: list[str], search_lines: list[str]) -> str:
        """Return the closest numbered window so the model recovers in one step."""
        if not content_lines or not search_lines:
            return ""
        win = max(1, len(search_lines))
        best_ratio = 0.0
        best_start = 0
        search_block = "\n".join(search_lines)
        for idx in range(0, max(1, len(content_lines) - win + 1)):
            chunk = "\n".join(content_lines[idx : idx + win])
            ratio = difflib.SequenceMatcher(None, search_block, chunk).ratio()
            if ratio > best_ratio:
                best_ratio = ratio
                best_start = idx
        if best_ratio < 0.45:
            return ""
        lo = max(0, best_start - 2)
        hi = min(len(content_lines), best_start + win + 2)
        snippet = "\n".join(f"{i + 1:>5d} | {content_lines[i]}" for i in range(lo, hi))
        return f"Closest match (similarity={best_ratio:.2f}) around lines {lo + 1}-{hi}:\n{snippet}"

    def apply_edit(
        self,
        rel_path: str,
        old_string: str,
        new_string: str,
        *,
        replace_all: bool = False,
    ) -> EditResult:
        if not old_string:
            return EditResult(False, "old_string must be non-empty; use create_file for new files.")
        if old_string == new_string:
            return EditResult(False, "No-op edit rejected: old_string and new_string are identical.")

        target = self._resolve_in_repo(rel_path)
        if not target.is_file():
            return EditResult(False, f"Target file does not exist: {rel_path}")

        raw_bytes = target.read_bytes()
        original_eol = "\r\n" if b"\r\n" in raw_bytes else "\n"
        original_text = raw_bytes.decode("utf-8").replace("\r\n", "\n")
        norm_old = old_string.replace("\r\n", "\n")
        norm_new = new_string.replace("\r\n", "\n")

        # Tier 1: Exact match
        occurrences = original_text.count(norm_old)
        if occurrences == 1 or (replace_all and occurrences > 1):
            updated_text = original_text.replace(norm_old, norm_new)
        elif occurrences > 1:
            return EditResult(
                False,
                f"Ambiguous edit: old_string matched {occurrences} locations in {rel_path}. "
                "Include 2-3 more surrounding lines to uniquely anchor the edit (or pass replace_all=True).",
            )
        else:
            # Tier 2: Controlled fallback ignoring trailing whitespace only, still unique
            orig_lines = original_text.splitlines()
            old_lines = [line.rstrip() for line in norm_old.splitlines()]
            new_lines = norm_new.splitlines()
            matches: list[int] = []
            span = len(old_lines)
            for i in range(0, len(orig_lines) - span + 1):
                if [l.rstrip() for l in orig_lines[i : i + span]] == old_lines:
                    matches.append(i)
            if len(matches) == 1:
                idx = matches[0]
                trailing_nl = "\n" if original_text.endswith("\n") else ""
                updated_lines = orig_lines[:idx] + new_lines + orig_lines[idx + span :]
                updated_text = "\n".join(updated_lines) + trailing_nl
            else:
                hint = self._closest_window_hint(orig_lines, norm_old.splitlines())
                return EditResult(
                    False,
                    f"old_string not found in {rel_path}. Re-read the target window and copy exact lines.",
                    hint_window=hint,
                )

        # Write-time syntax gate: reject syntactically broken output before touching disk
        syntax_err = self._validate_syntax(target, updated_text)
        if syntax_err is not None:
            return EditResult(False, f"Edit rejected by write-time syntax gate: {syntax_err}")

        diff_text = "".join(
            difflib.unified_diff(
                original_text.splitlines(keepends=True),
                updated_text.splitlines(keepends=True),
                fromfile=f"a/{rel_path}",
                tofile=f"b/{rel_path}",
                n=2,
            )
        )
        final_bytes = updated_text.replace("\n", original_eol).encode("utf-8")
        tmp = target.with_name(f"{target.name}.edit.tmp")
        tmp.write_bytes(final_bytes)
        os.replace(tmp, target)
        return EditResult(True, f"Successfully updated {rel_path}", diff_preview=diff_text)
```

### Cross-Platform Dry-Run Patch Check

```bash
# macOS / Linux (Bash)
git apply --check --verbose candidate.patch
```

```powershell
# Windows (PowerShell)
git apply --check --verbose candidate.patch
```

## Common File-Editing Pitfalls and Fixes

| Failure Symptom | Root Cause | Concrete Fix |
| --- | --- | --- |
| **Bottom half of a large file vanishes** | Whole-file overwrite writes lazy `# ... unchanged ...` comments | Ban full rewrites on existing files >100 lines; guard against sudden >40% line-count drops |
| **3 straight `old_string not found` turns** | Bare error message forces guessing from stale memory | Include `hint_window` with exact numbered lines; require `read_window` before retrying |
| **Wrong duplicate block silently mutated** | Single-line anchor (`return True`) with default `replace(..., 1)` | Enforce strict `occurrences == 1`; fail closed on ambiguity |
| **2-line edit yields 500-line Windows diff** | Editor unconditionally saves `\n` over CRLF files | Detect original EOL bytes and preserve on atomic write |

## Self-Check

1. When `old_string` matches two locations in a file, why must `SafeSearchReplaceEditor` reject the edit instead of replacing the first occurrence with `str.replace(old, new, 1)`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Replacing the first match silently mutates the wrong code whenever two classes or functions share a common line (e.g., `status = "pending"` in `OrderV1` at line 40 and `OrderV2` at line 280), while reporting `"Successfully updated"`. Failing closed on `occurrences > 1` forces the agent to include 2–3 unique surrounding lines and prevents silent corruption.

</details>

2. If the write-time `ast.parse` syntax gate passes, does that mean the patched code is correct? What deterministic checks must follow?

<details>
<summary>Show Reference Answer & Explanation</summary>

No—`ast.parse` proves only lexical and grammatical validity (balanced brackets, valid indentation). It catches neither undefined names, wrong types, missing imports, nor logic bugs. It serves as an instant millisecond first gate, immediately followed by LSP/type checking (`pyright`/`mypy`), linting (`ruff`), and targeted unit tests (`pytest`).

</details>

3. When does an AST or LSP symbol-level edit dramatically outperform Search/Replace blocks?

<details>
<summary>Show Reference Answer & Explanation</summary>

During high-fan-out mechanical structural refactors—such as renaming a class or function parameter referenced across 65 files, updating imports after moving a module, or migrating an API signature repo-wide. An LSP rename or LibCST codemod applies all 65 edits atomically in under a second with zero missed call sites, whereas 65 LLM Search/Replace turns are slow, expensive, and error-prone.

</details>

## References

- Aider Documentation, *Edit Formats & Benchmarks*: https://aider.chat/docs/more/edit-formats.html
- OpenAI Cookbook, *Applying Code Patches with `apply_patch`*: https://cookbook.openai.com/
- LibCST Documentation: https://libcst.readthedocs.io/
- Related Capstone: [[coding-agents-and-harness/08-capstone-minimal-verifiable-coding-agent-harness|08-Minimal Verifiable Coding Agent Harness]]
