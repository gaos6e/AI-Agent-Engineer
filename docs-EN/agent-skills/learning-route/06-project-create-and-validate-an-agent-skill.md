---
title: "Project: Create and Validate an Agent Skill"
aliases:
  - Agent Skill creation project
tags:
  - Agent-Skills
  - project
  - testing
difficulty: intermediate
estimated_minutes: 90
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
execution_verified: 2026-12-04
lang: en
translation_key: Agent Skills/学习路线/06-项目-创建并验证技能.md
translation_source_hash: 293f9647a6d6296e54d1d6b85da35b1292dc91e4ec8b7b70861aac792b96ace2
translation_route: zh-CN/Agent-Skills/学习路线/06-项目-创建并验证技能
translation_default_route: zh-CN/Agent-Skills/学习路线/06-项目-创建并验证技能
---

# Project: Create and Validate an Agent Skill

> [!abstract] Core Mental Model
> - **Verify a complete production-style minimal Skill end to end**: zero network, zero third-party packages—validate `text-statistics` across directory layout, YAML frontmatter, normalized POSIX resource paths, a 1 MiB bounded deterministic CLI, and 10 positive + 10 near-miss negative trigger cases.
> - **Prove your gates work with negative mutation tests**: run 56 offline regression tests across normal, `-O`, `-W error`, and `-O -W error` modes, then break a scratch copy intentionally to watch invalid names, path traversal, and oversized inputs fail closed.
> - **Keep teaching validation distinct from official certification**: `validate_skill.py` is a pure-stdlib offline profile; it does not replace a full YAML parser or the official `skills-ref validate` tool.

## Problem and Intuition: Why Even a Word-Counter Skill Deserves 56 Tests

At first glance, `text-statistics` looks tiny: count words, characters, and lines—why bother with 56 tests?

Because once a Skill enters a shared repository, 90% of real breakages hit edge contracts:
- Someone renames the directory to `text_stats` without updating `frontmatter.name`, silently breaking discovery in stricter hosts.
- Someone writes `scripts/../SKILL.md` or Windows backslashes `scripts\text_stats.py`, crashing Linux cloud sandboxes.
- Someone passes a 50 MiB log file to `--file` or `--text`, blowing up memory or echoing raw sensitive text straight back into model context.
- Someone writes a security cap using a bare Python `assert`, which disappears completely under `python -O`.

This offline capstone packs every one of those invariants into a fast, repeatable stdlib project.

## Architecture and Validation Pipeline

```mermaid
flowchart LR
    DIR["examples/text-statistics/"] --> P1["1. Folder & Frontmatter Check (name == folder / [a-z0-9-] / length caps)"]
    P1 --> P2["2. Resource Reference Contract (Normalized POSIX paths; reject '..' & escapes)"]
    P2 --> P3["3. Static Script Syntax Check (AST compile; no bytecode cache)"]
    P3 --> P4["4. Trigger Corpus Audit (evals.json: 10 positives + 10 near-miss negatives)"]
    P4 --> P5["5. Runtime Behavior Suite (56 tests: 1 MiB cap / UTF-8 / non-interactive CLI / JSON stdout)"]
    P5 --> OUT["status: ok + 56 tests OK (-O -W error)"]
```

### Project Layout

All runnable files live under `content/example-resources/en/agent-skills/examples/`:

```text
examples/
├── validate_skill.py                 # Strict teaching-profile validator (stdlib only)
├── test_validate_skill.py            # 56 positive & negative offline regression tests
└── text-statistics/
    ├── SKILL.md                      # Valid frontmatter + workflow & scope guardrails
    ├── scripts/
    │   └── text_stats.py             # 1 MiB bounded UTF-8 counter (pure JSON stdout)
    └── evals/
        └── evals.json                # 10 should-trigger + 10 near-miss should-not-trigger
```

| Key File | What to Inspect |
| --- | --- |
| [[agent-skills/examples/text-statistics/SKILL.md\|SKILL.md]] | Verify `name` matches parent folder, `description` scope bounds, and explicit invocation of `scripts/text_stats.py` |
| [[agent-skills/examples/text-statistics/scripts/text_stats.py\|text_stats.py]] | Inspect how both `--text` and `--file` enforce the same 1 MiB UTF-8 byte cap without echoing source text |
| [[agent-skills/examples/text-statistics/evals/evals.json\|evals.json]] | Review all 10 positive prompts and 10 near-miss negatives (rewriting, translation, charting) |
| [[agent-skills/examples/validate_skill.py\|validate_skill.py]] | Examine normalized POSIX reference checks and strict teaching-profile rules |
| [[agent-skills/examples/test_validate_skill.py\|test_validate_skill.py]] | Explore all 56 positive and adversarial regression tests |

## Running and Verifying the Project (Bash & PowerShell)

Run the following from the repository root against `content/example-resources/en/agent-skills`:

**Bash (macOS / Linux)**

```bash
cd "content/example-resources/en/agent-skills"
python3 -B examples/validate_skill.py examples/text-statistics
python3 -B examples/text-statistics/scripts/text_stats.py --text "Hello Agent World"
python3 -B examples/text-statistics/scripts/text_stats.py --help
python3 -B examples/test_validate_skill.py
python3 -B -O examples/test_validate_skill.py
python3 -B -W error examples/test_validate_skill.py
python3 -B -O -W error examples/test_validate_skill.py
```

**PowerShell (Windows)**

```powershell
Push-Location -LiteralPath "content/example-resources/en/agent-skills"
python -B .\examples\validate_skill.py .\examples\text-statistics
python -B .\examples\text-statistics\scripts\text_stats.py --text "Hello Agent World"
python -B .\examples\text-statistics\scripts\text_stats.py --help
python -B .\examples\test_validate_skill.py
python -B -O .\examples\test_validate_skill.py
python -B -W error .\examples\test_validate_skill.py
python -B -O -W error .\examples\test_validate_skill.py
Pop-Location
```

### Expected Verification Output

1. `validate_skill.py` exits `0` with JSON showing `"status": "ok"`, 10 positive and 10 negative trigger cases, checked scripts, and `"warnings": []`.
2. `text_stats.py --text "Hello Agent World"` prints clean JSON (`words`, `characters`, `lines`) to `stdout` without echoing the input text.
3. `text_stats.py --help` documents mutually exclusive `--text` / `--file` flags, the 1 MiB ceiling, and exit codes.
4. All four `test_validate_skill.py` runs report **`Ran 56 tests ... OK`**.

> [!note] Supplementing With Official `skills-ref`
> When the official `skills-ref` CLI is installed, also run `skills-ref validate ./examples/text-statistics` for full YAML spec validation. If unavailable in your environment, record it honestly as not run rather than presenting the local teaching validator as official certification.

## Mutation Experiments and Extension Task

### Negative Mutation Drills (Operate on a Temporary Copy Only)

1. Change `name` in your scratch copy's `SKILL.md` to `Text-Statistics` (uppercase) and confirm `validate_skill.py` rejects it immediately.
2. Replace `scripts/text_stats.py` with `scripts/../SKILL.md` and verify non-normalized path rejection.
3. Pass a >1 MiB UTF-8 string to `text_stats.py --text` and confirm a non-zero exit with clean `stderr` diagnostics and zero `stdout` pollution.

### Extension Exercise: Add `--top-words N`

Write the contract before writing code:
1. **Define the contract**: restrict `N` to integers `1..50`, specify tokenization/case-folding rules, and fix the JSON output schema.
2. **Update CLI & `--help`**: remain offline, non-interactive, and never echo raw source passages.
3. **Update `description` & `evals.json`**: because word frequency now enters scope, check whether formerly negative frequency-query examples need updating.
4. **Add tests**: cover normal input, empty text, and invalid `N` (`0`, `-5`, `999`)—keeping all tests green under `-O -W error`.

## Project Acceptance Checklist

- [ ] `validate_skill.py` exits `0` with empty `warnings`.
- [ ] `text_stats.py` is non-interactive, offline, emits JSON on `stdout`, and writes actionable errors to `stderr`.
- [ ] `description` covers both capability and activation cues while excluding rewriting, translation, and summarization.
- [ ] `evals.json` holds 10 positives and 10 near-miss negatives.
- [ ] All 56 tests pass under normal, `-O`, `-W error`, and `-O -W error`.
- [ ] You can articulate the boundary between this teaching validator and official `skills-ref validate`.

## Self-Check

1. Why does the Agent Skills specification require `frontmatter.name` to match the parent directory name verbatim?

<details>
<summary>Show Reference Answer & Explanation</summary>

Binding `name` to the folder name establishes an **unambiguous canonical identity**. When hosts scan multiple repository and user directories, they can deduplicate Skills reliably, resolve precedence deterministically, and support explicit `/skill-name` commands without folder-vs-metadata mismatches.

</details>

2. Why don't `should-not-trigger` entries in `evals.json` define an expected script output?

<details>
<summary>Show Reference Answer & Explanation</summary>

`should-not-trigger` cases test **Layer 2 (discovery & routing boundaries)**—the desired behavior is *not activating the Skill and never executing `scripts/text_stats.py`*. Therefore, success is measured by zero false activation rather than script output.

</details>

3. If you extend `text_stats.py` to write a summary report to disk, what four protections must you add?

<details>
<summary>Show Reference Answer & Explanation</summary>

(1) **Canonical output path allowlisting** via `realpath` (blocking `..`, symlink escapes, and sensitive directories); (2) **default `--dry-run` or explicit `--overwrite` protection**; (3) **atomic temp-file + replace or rollback support** to avoid corrupting files on crash; and (4) **redacted summary output + Host confirmation** before mutating disk.

</details>

4. Why does our verification checklist run `test_validate_skill.py` under `python -B -O -W error`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Python's `-O` flag strips all bare `assert` statements from runtime code. If a developer accidentally guarded a 1 MiB size cap or path check using `assert` instead of raising an explicit exception, normal runs pass while `-O` exposes the broken gate immediately. Combining `-W error` catches deprecation or resource warnings at the same time.

</details>

## Next Step

Congratulations on completing the Agent Skills curriculum! Return to the [[agent-skills/00-index|Agent Skills Course Index]] to review the mastery checklist, or continue to:
- [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]: see how production coding harnesses combine Skills, repo indexing, edit contracts, and test loops;
- [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]]: master browser/desktop grounding and 2026 production sandboxing architectures.

## Verified References

All sources below are primary specifications and guides verified on `2026-12-04`.

- [Agent Skills Specification](https://agentskills.io/specification)
- [Best Practices for Skill Creators](https://agentskills.io/skill-creation/best-practices)
- [Evaluating Skill Output Quality](https://agentskills.io/skill-creation/evaluating-skills)
- [Using Scripts in Skills](https://agentskills.io/skill-creation/using-scripts)
