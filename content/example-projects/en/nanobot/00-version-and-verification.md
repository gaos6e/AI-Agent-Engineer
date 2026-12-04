---
title: "Version provenance, executed checks, and maintenance"
tags:
  - nanobot
lang: en
translation_key: "examples/nanobot/00-版本与验证.md"



content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 6ddb3b23c9a18e46aa3af736db330d38e4485313a8877de5b06be6799c0574d4
---

# Reproducible baseline and verification limits

The course upgrades its previous v0.2.2 baseline to **v0.3.5**. On 2026-10-01, the official GitHub releases/latest API returned this tag with draft=false and prerelease=false; PyPI also listed nanobot-ai 0.3.5 as the latest distribution. The course uses a stable release rather than main.

| Evidence | Value |
|---|---|
| Project / distribution | HKUDS/nanobot / nanobot-ai |
| Stable release | [v0.3.5 release](https://github.com/HKUDS/nanobot/releases/tag/v0.3.5), 2026-09-15T19:05:37Z |
| Annotated tag object | b9857d7455e75bea5ca5d124fedc7ab00aa31c70 |
| Peeled commit | 1bb712d3488915ca4ed9ccc1a93067ff722f5ab9 |
| Python requirement | PyPI/pyproject declare≥3.11; not every supported version was tested locally |
| Archive | [Official tag ZIP](https://codeload.github.com/HKUDS/nanobot/zip/refs/tags/v0.3.5) |
| ZIP SHA-256 | 782d56ce782cbab8ed4a265947006cd795f41b61fed6b728efdd83c0c532e93b |

[version-lock.json](examples/version-lock.json) records query endpoints, tag/commit, archive checksum, and raw-byte SHA-256 values for nine important files. git rev-parse HEAD must match the peeled commit; the tag object is not the checkout commit. Source links pin that commit against tag movement. Downloading the ZIP and cloning Git are alternative ways to obtain the version.

## Checks actually performed

Environment: Windows 11 10.0.26100, PowerShell 7, Python 3.14.7, Node 24.19.0 / npm 11.17.0. Official tag source installed into a dedicated venv; pytest 9.1.1, pytest-asyncio 1.4.0, aiohttp 3.14.3, pydantic 2.13.5, openai 3.22.1, anthropic 0.125.0, mcp 1.30.0. Upstream dependency ranges are not represented as a complete lock; later installations can resolve different transitive versions.

| Check | Observed result | Evidence boundary |
|---|---|---|
| Release and source | Release/PyPI/tag resolution, ZIP hash, key files agree | Snapshot on 2026-10-01; recheck future latest releases |
| CLI and config | --version/help, isolated onboard, DeepSeek schema/env/provider selection, pdb at both requests passed | Dummy key, Provider construction only; no API request |
| Teaching regression | Seven runtime scenarios and Skill controls/real Loop injection passed | Two unittest groups; network connections blocked |
| Tool plugin | Editable install, six pytest cases, real Loader and Runner round trip passed | Scripted Provider does not establish live model selection |
| Upstream core | 467 passed | Runner/Loop/Context/Session/Skills/Tool/Fallback/Subagent/MCP; temporary home/config |
| Upstream boundaries | 455 passed | Goal/recovery/triggers/Cron/plugins/Channel/API/SDK/retry/security; mocks/temp/loopback |
| Bilingual/source gates | One-to-one pages, Chinese-source hashes, byte-identical resources, source files and definition lines passed | Structure/location checks do not replace editorial verification |
| Website tests | npm test passed, 94 tests, in both maintenance and exported layouts | Build gates and contracts; no deployment was performed |
| Bilingual site build | Local build passed with zero broken links, forbidden files, progress leaks, sensitive-content leaks, or hreflang errors; local export scan, restaging, and snapshot tests passed | Local build only; no publication |
| Reading experience | Obsidian resolved 238 local links across 120 pages, with bilingual entry and Turn diagrams inspected; browser checks passed for 16 page views at 1280/390 px, 18 resource downloads, and language switching | Limited to explicitly inspected pages |

The two upstream groups total 922 tests, not the entire upstream suite. Tests linked on individual pages are not necessarily included. No live DeepSeek/other model API, remote MCP/OAuth, chat-platform messages, actual Dream consolidation, or production background tasks were exercised. Linux/macOS commands were not executed here. Site preview and Obsidian checks do not replace those integrations.

## Reproduce the checks

Use [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/02-runtime-and-source-map/00-index|setup]] for installation/regression and [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/05-build-a-read-only-tool-plugin|Lab 5]] for the plugin. Keep verify_upstream.py and version-lock.json in examples:

```powershell
python (Join-Path $nbExamples "verify_upstream.py") --source-root $nbSource --group core
python (Join-Path $nbExamples "verify_upstream.py") --source-root $nbSource --group boundaries
# Maintainer commands, from the learning repository root:
node .website/scripts/check-nanobot-learning.mjs --source-root $nbSource
```

The runner checks distribution version, editable import location, and pinned hashes before selected tests with temporary home/config paths, avoiding production configuration. Initial installation needs network access; fake/loopback results remain distinct from online capability. Modified upstream source cannot reuse the claim of verified official source.

## Sources, licensing, and maintenance

The tutorial and experiments are independently written and follow this knowledge base's public-content rules. Upstream nanobot is MIT-licensed and owned by its contributors; consult the pinned LICENSE. This course links source and official documentation without publishing a complete source mirror. Review permissions and retain required notices before copying substantial source or figures; a link does not grant redistribution rights.

Upgrade in this order: official stable release and PyPI → resolve tag and record commit/archive/key hashes → compare source/test contracts → synchronize Chinese/English and example dependencies → run offline/selected upstream tests → refresh Chinese-source hashes and pass website/Obsidian gates → record unverified integrations. Replacing version strings alone is insufficient.

Chinese is authoritative. translation_source_hash fingerprints the maintained Chinese document with normalized LF; staging computes another fingerprint after route transformations. Website builds automatically run check:nanobot; run `npm run check:nanobot` in .website separately if needed. It prevents stale versions, moving source links, missing translations, and resource drift, but cannot judge every prose claim. Existing page filenames retain URL compatibility while titles and explanations follow current mechanisms.

DeepSeek model names have their own freshness boundary. The example uses deepseek-flash according to official documentation checked on the recorded date, while the pinned catalog may contain older names. Recheck provider capability before running; changing nanobot versions cannot conceal external service changes.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [pyproject.toml](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/pyproject.toml)
- [LICENSE](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/LICENSE)
