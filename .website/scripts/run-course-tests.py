#!/usr/bin/env python3
from __future__ import annotations

import argparse
import ast
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import tempfile
import time
import tomllib
from typing import Any


STATUSES = ("passed", "failed", "timeout", "excluded", "invalid")
TIERS = ("A", "B", "C", "non-test")
SAFE_PARENT_ENVIRONMENT = {
    "COMSPEC",
    "DYLD_LIBRARY_PATH",
    "LD_LIBRARY_PATH",
    "NUMBER_OF_PROCESSORS",
    "OS",
    "PATH",
    "PATHEXT",
    "PROCESSOR_ARCHITECTURE",
    "PROCESSOR_IDENTIFIER",
    "SYSTEMROOT",
    "WINDIR",
}
NETWORK_GUARD = r'''from __future__ import annotations

import importlib.metadata
import ipaddress
import os
from pathlib import Path
import socket
import subprocess
import sys

_MODE = os.environ.get("COURSE_TEST_NETWORK_MODE", "deny")
_SOCKET = socket.socket
_GETADDRINFO = socket.getaddrinfo
_GETFQDN = socket.getfqdn
_GETHOSTBYADDR = socket.gethostbyaddr
_GETHOSTBYNAME = socket.gethostbyname
_GETHOSTBYNAME_EX = socket.gethostbyname_ex
_GETNAMEINFO = socket.getnameinfo
_POPEN = subprocess.Popen
_PYTHON = os.path.normcase(str(Path(sys.executable).resolve()))


_ENTRY_POINTS = importlib.metadata.entry_points


def _normalized_entry_points(**params):
    discovered = _ENTRY_POINTS()
    if isinstance(discovered, importlib.metadata.EntryPoints):
        merged = discovered
    elif isinstance(discovered, dict):
        merged = importlib.metadata.EntryPoints(
            entry for group in dict.values(discovered) for entry in group
        )
    else:
        merged = importlib.metadata.EntryPoints(discovered)
    return merged.select(**params)


importlib.metadata.entry_points = _normalized_entry_points

try:
    import appdirs
except ImportError:
    pass
else:
    def _isolated_user_data_dir(appname=None, appauthor=None, version=None, roaming=False):
        del appauthor, roaming
        destination = Path(os.environ["COURSE_TEST_HOME"]) / "data" / str(appname or "app")
        if version:
            destination /= str(version)
        return str(destination)

    appdirs.user_data_dir = _isolated_user_data_dir


def _host(address):
    if isinstance(address, tuple) and address:
        return address[0]
    return None


def _is_loopback(host) -> bool:
    if isinstance(host, bytes):
        host = host.decode("ascii", "strict")
    if not isinstance(host, str):
        return False
    normalized = host.rstrip(".").lower()
    if normalized == "localhost":
        return True
    try:
        return ipaddress.ip_address(normalized).is_loopback
    except ValueError:
        return False


def _check(address, operation: str) -> None:
    if not isinstance(address, tuple):
        raise PermissionError(f"course test network access denied: {operation}")
    host = _host(address)
    if _MODE == "loopback" and _is_loopback(host):
        return
    raise PermissionError(f"course test network access denied: {operation}")


class GuardedSocket(_SOCKET):
    def bind(self, address):
        _check(address, "bind")
        return super().bind(address)

    def connect(self, address):
        _check(address, "connect")
        return super().connect(address)

    def connect_ex(self, address):
        _check(address, "connect_ex")
        return super().connect_ex(address)

    def sendto(self, data, *args):
        if args:
            _check(args[-1], "sendto")
        return super().sendto(data, *args)


def guarded_getaddrinfo(host, *args, **kwargs):
    if _MODE != "loopback" or not _is_loopback(host):
        raise PermissionError("course test network access denied: DNS resolution")
    return _GETADDRINFO(host, *args, **kwargs)


def _guarded_lookup(original, host, *args, **kwargs):
    if _MODE != "loopback" or not _is_loopback(host):
        raise PermissionError("course test network access denied: DNS resolution")
    return original(host, *args, **kwargs)


def guarded_getnameinfo(address, *args, **kwargs):
    _check(address, "reverse DNS resolution")
    return _GETNAMEINFO(address, *args, **kwargs)


class GuardedPopen(_POPEN):
    def __init__(self, args, *positional, **kwargs):
        if kwargs.get("shell") or isinstance(args, (str, bytes, os.PathLike)) or not args:
            raise PermissionError("course test external process denied")
        executable = kwargs.get("executable") or args[0]
        try:
            resolved = os.path.normcase(str(Path(os.fsdecode(executable)).resolve()))
        except (TypeError, ValueError, OSError) as error:
            raise PermissionError("course test external process denied") from error
        if resolved != _PYTHON or any(os.fsdecode(item) in {"-E", "-I", "-S"} for item in args[1:]):
            raise PermissionError("course test external process denied")
        super().__init__(args, *positional, **kwargs)


def denied_process(*args, **kwargs):
    del args, kwargs
    raise PermissionError("course test external process denied")


socket.socket = GuardedSocket
socket.getaddrinfo = guarded_getaddrinfo
socket.getfqdn = lambda host="": _guarded_lookup(_GETFQDN, host)
socket.gethostbyaddr = lambda host: _guarded_lookup(_GETHOSTBYADDR, host)
socket.gethostbyname = lambda host: _guarded_lookup(_GETHOSTBYNAME, host)
socket.gethostbyname_ex = lambda host: _guarded_lookup(_GETHOSTBYNAME_EX, host)
socket.getnameinfo = guarded_getnameinfo
subprocess.Popen = GuardedPopen
for _name in (
    "execl", "execle", "execlp", "execlpe", "execv", "execve", "execvp", "execvpe",
    "spawnl", "spawnle", "spawnlp", "spawnlpe", "spawnv", "spawnve", "spawnvp", "spawnvpe",
    "startfile", "system",
):
    if hasattr(os, _name):
        setattr(os, _name, denied_process)
'''


def relative(path: Path, root: Path) -> str:
    return path.relative_to(root).as_posix()


def discover_tests(root: Path) -> list[Path]:
    candidates = [
        *root.glob("docs-CN/**/test_*.py"),
        *root.glob("content/example-resources/zh-CN/**/test_*.py"),
        *root.glob("content/example-projects/zh-CN/**/test_*.py"),
        *root.glob("example/*/learning-CN/**/test_*.py"),
    ]
    return sorted({path.resolve() for path in candidates if path.is_file()}, key=lambda path: relative(path, root))


def discover_english_tests(root: Path) -> list[Path]:
    candidates = [
        *root.glob("docs-EN/**/test_*.py"),
        *root.glob("content/example-resources/en/**/test_*.py"),
        *root.glob("content/example-projects/en/**/test_*.py"),
        *root.glob("example/*/learning-EN/**/test_*.py"),
    ]
    return sorted({path.resolve() for path in candidates if path.is_file()}, key=lambda path: relative(path, root))


def course_name(path: Path, root: Path) -> str:
    parts = path.relative_to(root).parts
    if parts[0] == "content" and parts[1] in {"example-resources", "example-projects"}:
        return parts[3]
    if parts[0] in {"docs-CN", "docs-EN"} and parts[1] == "examples":
        return parts[2]
    if parts[0] == "docs-CN":
        return parts[1]
    return parts[1]


def english_course_roots(root: Path) -> dict[str, Path]:
    courses: dict[str, Path] = {}
    for index in sorted((root / "docs-EN").glob("*/00-index.md")):
        match = re.search(r"^translation_key:\s*(.+?)\s*$", index.read_text(encoding="utf-8"), re.MULTILINE)
        if match:
            key = match.group(1).strip().strip("\"'")
            courses[key] = index.parent
    return courses


def english_counterpart(path: Path, root: Path, courses: dict[str, Path]) -> tuple[Path | None, str]:
    parts = path.relative_to(root).parts
    if parts[:3] == ("content", "example-projects", "zh-CN"):
        english_root = root / "content" / "example-projects" / "en" / parts[3]
    elif parts[:3] == ("content", "example-resources", "zh-CN"):
        english_course = courses.get(f"{parts[3]}/00-目录.md")
        english_root = (
            root / "content" / "example-resources" / "en" / english_course.name
            if english_course is not None else None
        )
    elif parts[0] == "docs-CN" and parts[1] == "examples":
        english_root = root / "docs-EN" / "examples" / parts[2]
    elif parts[0] == "docs-CN":
        english_root = courses.get(f"{parts[1]}/00-目录.md")
    else:
        english_root = root / "example" / parts[1] / "learning-EN"
    if english_root is None or not english_root.is_dir():
        return None, "English course mapping is missing"
    matches = sorted(english_root.rglob(path.name))
    source_depth = len(path.relative_to(test_scope_root(path, root)).parts)
    same_depth = [candidate for candidate in matches if len(candidate.relative_to(english_root).parts) == source_depth]
    if len(same_depth) == 1:
        matches = same_depth
    if len(matches) != 1:
        return None, f"English test resource count for {path.name} is {len(matches)}, expected 1"
    return matches[0], ""


def test_scope_root(path: Path, root: Path) -> Path:
    parts = path.relative_to(root).parts
    if parts[0] == "content" and parts[1] in {"example-resources", "example-projects"}:
        return root.joinpath(*parts[:4])
    if parts[0] in {"docs-CN", "docs-EN"} and parts[1] == "examples":
        return root / parts[0] / parts[1] / parts[2]
    if parts[0] in {"docs-CN", "docs-EN"}:
        return root / parts[0] / parts[1]
    return root / parts[0] / parts[1] / parts[2]


def requirements_for(path: Path, root: Path) -> list[str]:
    boundary = test_scope_root(path, root).resolve()
    directory = path.parent
    while True:
        manifest = directory / "requirements.txt"
        if manifest.is_file():
            return [
                line.strip()
                for line in manifest.read_text(encoding="utf-8").splitlines()
                if line.strip() and not line.lstrip().startswith("#")
            ]
        if directory.resolve() == boundary:
            return []
        if boundary not in directory.resolve().parents:
            return []
        directory = directory.parent


def dependency_manifest_signature(path: Path, root: Path) -> tuple[str, tuple[str, ...]]:
    boundary = test_scope_root(path, root).resolve()
    directory = path.parent
    while True:
        requirements = directory / "requirements.txt"
        if requirements.is_file():
            dependencies = {
                line.strip().casefold()
                for line in requirements.read_text(encoding="utf-8").splitlines()
                if line.strip() and not line.lstrip().startswith("#")
            }
            return requirements.name, tuple(sorted(dependencies))
        pyproject = directory / "pyproject.toml"
        if pyproject.is_file():
            payload = tomllib.loads(pyproject.read_text(encoding="utf-8"))
            project = payload.get("project", {})
            build = payload.get("build-system", {})
            dependencies = {
                *(f"project:{item.strip().casefold()}" for item in project.get("dependencies", [])),
                *(f"build:{item.strip().casefold()}" for item in build.get("requires", [])),
            }
            if project.get("requires-python"):
                dependencies.add(f"python:{project['requires-python'].strip().casefold()}")
            if build.get("build-backend"):
                dependencies.add(f"backend:{build['build-backend'].strip().casefold()}")
            for group, items in project.get("optional-dependencies", {}).items():
                dependencies.update(f"optional:{group.casefold()}:{item.strip().casefold()}" for item in items)
            return pyproject.name, tuple(sorted(dependencies))
        if directory.resolve() == boundary or boundary not in directory.resolve().parents:
            return "", ()
        directory = directory.parent


def dependency_manifest_error(source: Path, counterpart: Path, root: Path) -> str:
    source_kind, source_dependencies = dependency_manifest_signature(source, root)
    counterpart_kind, counterpart_dependencies = dependency_manifest_signature(counterpart, root)
    if source_kind != counterpart_kind:
        return f"English dependency manifest is {counterpart_kind or 'missing'}, expected {source_kind or 'none'}"
    if source_dependencies != counterpart_dependencies:
        return "English dependency manifest does not match the Chinese source dependencies"
    return ""


class LocalizedStringNormalizer(ast.NodeTransformer):
    def visit_Constant(self, node: ast.Constant) -> ast.Constant:  # noqa: N802
        if isinstance(node.value, str):
            return ast.copy_location(ast.Constant("<localized text>"), node)
        return node


def python_structure_fingerprint(path: Path) -> str:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    normalized = LocalizedStringNormalizer().visit(tree)
    return ast.dump(normalized, include_attributes=False)


def english_structure_error(source: Path, counterpart: Path, entry: dict[str, Any], label: str) -> str:
    mode = entry.get("english_structure", "match")
    if mode not in {"match", "localized"}:
        raise SystemExit(f"Invalid English structure mode for {label}: {mode}")
    matches = python_structure_fingerprint(source) == python_structure_fingerprint(counterpart)
    if matches and mode == "localized":
        return "English test structure exception is no longer needed"
    if not matches and mode == "match":
        return "English test structure does not match the Chinese source"
    if mode == "localized" and not str(entry.get("english_structure_reason", "")).strip():
        raise SystemExit(f"English structure exception requires a reason: {label}")
    return ""


def is_exact_requirement(requirement: str) -> bool:
    pinned = requirement.split(";", 1)[0]
    return "*" not in pinned and bool(
        re.fullmatch(r"[A-Za-z0-9_.-]+(?:\[[^\]]+\])?==[^<>=!~;\s]+(?:\s*;.*)?", requirement)
    )


def write_requirements(path: Path, requirements: set[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(f"{item}\n" for item in sorted(requirements, key=str.casefold)), encoding="utf-8")


def load_classification(path: Path) -> dict[str, dict[str, Any]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("version") != 1 or not isinstance(payload.get("entries"), dict):
        raise ValueError("classification must contain version 1 and an entries object")
    return payload["entries"]


def failure_excerpt(output: str, root: Path) -> str:
    redacted = output
    replacements = {
        str(root): ".",
        root.as_posix(): ".",
        str(Path.home()): "<home>",
        Path.home().as_posix(): "<home>",
        str(Path(sys.prefix)): "<python>",
        Path(sys.prefix).as_posix(): "<python>",
        str(Path(sys.base_prefix)): "<python-base>",
        Path(sys.base_prefix).as_posix(): "<python-base>",
        tempfile.gettempdir(): "<temp>",
        Path(tempfile.gettempdir()).as_posix(): "<temp>",
    }
    for value, replacement in sorted(replacements.items(), key=lambda item: len(item[0]), reverse=True):
        redacted = redacted.replace(value, replacement)
    return redacted[-2000:]


def isolated_environment(home: Path, guard: Path, network_mode: str) -> dict[str, str]:
    environment = {
        key: value
        for key, value in os.environ.items()
        if key.upper() in SAFE_PARENT_ENVIRONMENT
    }
    cache = home / "cache"
    temp = home / "temp"
    appdata = home / "AppData" / "Roaming"
    local_appdata = home / "AppData" / "Local"
    config = home / "config"
    data = home / "data"
    state = home / "state"
    for directory in (home, cache, temp, appdata, local_appdata, config, data, state):
        directory.mkdir(parents=True, exist_ok=True)
    environment.update({
        "APPDATA": str(appdata),
        "CI": "true",
        "COURSE_TEST_ISOLATED": "1",
        "COURSE_TEST_HOME": str(home),
        "COURSE_TEST_NETWORK_MODE": network_mode,
        "HOME": str(home),
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
        "LOCALAPPDATA": str(local_appdata),
        "USERPROFILE": str(home),
        "USER": "course-test",
        "USERNAME": "course-test",
        "TMP": str(temp),
        "TEMP": str(temp),
        "TMPDIR": str(temp),
        "XDG_CACHE_HOME": str(cache),
        "XDG_CONFIG_HOME": str(config),
        "XDG_DATA_HOME": str(data),
        "XDG_STATE_HOME": str(state),
        "MPLCONFIGDIR": str(cache / "matplotlib"),
        "MPLBACKEND": "Agg",
        "HF_HOME": str(cache / "huggingface"),
        "PYTHONUTF8": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": str(guard),
        "DO_NOT_TRACK": "1",
        "OTEL_SDK_DISABLED": "true",
        "CREWAI_DISABLE_TELEMETRY": "true",
        "NO_PROXY": "127.0.0.1,localhost,::1",
        "TZ": "UTC",
    })
    return environment


def run_test(path: Path, root: Path, timeout: float, network_mode: str = "deny") -> dict[str, Any]:
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="course-test-") as temporary:
        guard = Path(temporary) / "guard"
        guard.mkdir()
        (guard / "sitecustomize.py").write_text(NETWORK_GUARD, encoding="utf-8")
        try:
            completed = subprocess.run(
                [sys.executable, "-B", "-m", "unittest", "-v", path.name],
                cwd=path.parent,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=False,
                timeout=timeout,
                env=isolated_environment(Path(temporary) / "home", guard, network_mode),
            )
        except subprocess.TimeoutExpired:
            return {
                "course": course_name(path, root),
                "test_path": relative(path, root),
                "tier": "A",
                "status": "timeout",
                "duration_seconds": round(time.monotonic() - started, 3),
                "platform": platform.system(),
                "python_version": platform.python_version(),
                "failure_summary": f"Timed out after {timeout:g} seconds",
                "exclusion_reason": "",
            }
    output = "\n".join(part for part in (completed.stdout.strip(), completed.stderr.strip()) if part)
    return {
        "course": course_name(path, root),
        "test_path": relative(path, root),
        "tier": "A",
        "status": "passed" if completed.returncode == 0 else "failed",
        "duration_seconds": round(time.monotonic() - started, 3),
        "platform": platform.system(),
        "python_version": platform.python_version(),
        "failure_summary": "" if completed.returncode == 0 else failure_excerpt(output, root),
        "exclusion_reason": "",
    }


def excluded_result(path: Path, root: Path, entry: dict[str, Any]) -> dict[str, Any]:
    return {
        "course": course_name(path, root),
        "test_path": relative(path, root),
        "tier": entry["tier"],
        "status": "excluded",
        "duration_seconds": 0.0,
        "platform": platform.system(),
        "python_version": platform.python_version(),
        "failure_summary": "",
        "exclusion_reason": entry["reason"],
    }


def invalid_result(path: Path, root: Path, message: str) -> dict[str, Any]:
    return {
        "course": course_name(path, root),
        "test_path": relative(path, root),
        "tier": "A",
        "status": "invalid",
        "duration_seconds": 0.0,
        "platform": platform.system(),
        "python_version": platform.python_version(),
        "failure_summary": message,
        "exclusion_reason": "",
    }


def write_report(path: Path, results: list[dict[str, Any]], root: Path) -> dict[str, Any]:
    counts = {status: sum(result["status"] == status for result in results) for status in STATUSES}
    report = {
        "schema_version": 1,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "root": ".",
        "platform": platform.system(),
        "python_version": platform.python_version(),
        "summary": counts,
        "results": results,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report


def write_summary(path: Path, report: dict[str, Any]) -> None:
    lines = [
        "## Tier A course tests",
        "",
        f"Python {report['python_version']} on {report['platform']}",
        "",
        "| Course | Test | Status | Seconds | Failure | Exclusion |",
        "| --- | --- | --- | ---: | --- | --- |",
    ]
    for result in report["results"]:
        failure = result["failure_summary"].replace("|", "\\|").replace("\n", "<br>")
        exclusion = result["exclusion_reason"].replace("|", "\\|").replace("\n", "<br>")
        lines.append(
            f"| {result['course']} | `{result['test_path']}` | {result['status']} | "
            f"{result['duration_seconds']:.3f} | {failure} | {exclusion} |"
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def print_terminal_summary(report: dict[str, Any]) -> None:
    print(f"Tier A course tests: Python {report['python_version']} on {report['platform']}")
    for result in report["results"]:
        detail = result["failure_summary"] or result["exclusion_reason"]
        suffix = f" - {detail}" if detail else ""
        print(
            f"{result['status'].upper():8} {result['course']} | {result['test_path']} | "
            f"{result['duration_seconds']:.3f}s{suffix}"
        )
    print("Summary: " + ", ".join(f"{status}={report['summary'][status]}" for status in STATUSES))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run deterministic Tier A course tests.")
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--classification", type=Path)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--summary", type=Path)
    parser.add_argument("--timeout", type=float, default=120.0)
    parser.add_argument("--requirements-output", type=Path)
    parser.add_argument("--requirements-only", action="store_true")
    return parser.parse_args()


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    args = parse_args()
    root = args.root.resolve()
    classification_path = args.classification or root / ".website" / "config" / "course-test-classification.json"
    classifications = load_classification(classification_path)
    discovered = discover_tests(root)
    tier_a_requirements: set[str] = set()
    for path in discovered:
        entry = classifications.get(relative(path, root), {})
        tier = entry.get("tier", "A")
        if tier not in TIERS:
            raise SystemExit(f"Invalid tier for {relative(path, root)}: {tier}")
        if tier != "A":
            continue
        configured_requirements = entry.get("requirements")
        if configured_requirements is not None and (
            not isinstance(configured_requirements, list)
            or not all(isinstance(item, str) for item in configured_requirements)
        ):
            raise SystemExit(f"requirements override must be a string list: {relative(path, root)}")
        requirements = configured_requirements if configured_requirements is not None else requirements_for(path, root)
        unpinned = [requirement for requirement in requirements if not is_exact_requirement(requirement)]
        if unpinned:
            raise SystemExit(f"Tier A requirements must be exact for {relative(path, root)}: {', '.join(unpinned)}")
        tier_a_requirements.update(requirements)
    if args.requirements_output:
        write_requirements(args.requirements_output, tier_a_requirements)
    if args.requirements_only:
        if not args.requirements_output:
            raise SystemExit("--requirements-only requires --requirements-output")
        return 0
    if args.timeout <= 0:
        raise SystemExit("--timeout must be greater than zero")
    results = []
    english_courses = english_course_roots(root)
    matched_english_tests: set[Path] = set()
    discovered_names = {relative(path, root) for path in discovered}
    for path in discovered:
        entry = classifications.get(relative(path, root), {})
        counterpart, counterpart_error = english_counterpart(path, root, english_courses)
        if counterpart_error and entry.get("english_resource") != "not-published":
            results.append(invalid_result(path, root, counterpart_error))
            continue
        if counterpart is not None:
            matched_english_tests.add(counterpart.resolve())
            structure_error = english_structure_error(path, counterpart, entry, relative(path, root))
            if structure_error:
                results.append(invalid_result(path, root, structure_error))
                continue
            manifest_error = dependency_manifest_error(path, counterpart, root)
            if manifest_error:
                results.append(invalid_result(path, root, manifest_error))
                continue
        tier = entry.get("tier", "A")
        if tier not in TIERS:
            raise SystemExit(f"Invalid tier for {relative(path, root)}: {tier}")
        if tier in {"B", "C", "non-test"}:
            if not isinstance(entry.get("reason"), str) or not entry["reason"].strip():
                raise SystemExit(f"Excluded candidate requires a reason: {relative(path, root)}")
            results.append(excluded_result(path, root, entry))
        else:
            network_mode = entry.get("network", "deny")
            if network_mode not in {"deny", "loopback"}:
                raise SystemExit(f"Invalid network mode for {relative(path, root)}: {network_mode}")
            results.append(run_test(path, root, args.timeout, network_mode))
    for name, entry in classifications.items():
        if name in discovered_names:
            continue
        candidate = (root / name).resolve()
        try:
            candidate.relative_to(root)
        except ValueError as error:
            raise SystemExit(f"Classification escapes the repository: {name}") from error
        if not candidate.is_file():
            raise SystemExit(f"Classified candidate does not exist: {name}")
        if entry.get("tier") not in {"B", "C", "non-test"}:
            raise SystemExit(f"Non-discovered candidate must be excluded: {name}")
        if not isinstance(entry.get("reason"), str) or not entry["reason"].strip():
            raise SystemExit(f"Excluded candidate requires a reason: {name}")
        results.append(excluded_result(candidate, root, entry))
    for path in discover_english_tests(root):
        if path not in matched_english_tests:
            results.append(invalid_result(path, root, "English test resource has no Chinese source counterpart"))
    results.sort(key=lambda result: result["test_path"])
    report_path = args.report or root / ".website" / ".generated" / "course-tests" / "report.json"
    summary_path = args.summary or (
        Path(os.environ["GITHUB_STEP_SUMMARY"]) if os.environ.get("GITHUB_STEP_SUMMARY") else report_path.with_suffix(".md")
    )
    report = write_report(report_path, results, root)
    write_summary(summary_path, report)
    print_terminal_summary(report)
    return 1 if any(result["status"] in {"failed", "timeout", "invalid"} for result in results) else 0


if __name__ == "__main__":
    raise SystemExit(main())
