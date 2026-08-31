from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap
import unittest


RUNNER = Path(__file__).parents[1] / "scripts" / "run-course-tests.py"


class CourseTestRunnerCliTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory(prefix="课程 runner ")
        self.addCleanup(self.temp_dir.cleanup)
        self.root = Path(self.temp_dir.name)
        (self.root / ".website" / "config").mkdir(parents=True)
        self.classification = self.root / ".website" / "config" / "course-test-classification.json"
        self.classification.write_text(
            json.dumps({"version": 1, "entries": {}}, ensure_ascii=False),
            encoding="utf-8",
        )

    def write_course_test(self, body: str, *, name: str = "test_ok.py") -> Path:
        chinese = self.root / "docs-CN" / "课程 空格"
        english = self.root / "docs-EN" / "course-space"
        test_path = self.root / "content" / "example-resources" / "zh-CN" / "课程 空格" / "examples" / name
        counterpart = self.root / "content" / "example-resources" / "en" / "course-space" / "examples" / name
        chinese.mkdir(parents=True, exist_ok=True)
        english.mkdir(parents=True, exist_ok=True)
        test_path.parent.mkdir(parents=True, exist_ok=True)
        counterpart.parent.mkdir(parents=True, exist_ok=True)
        (chinese / "00-目录.md").write_text("---\ntitle: 课程\n---\n", encoding="utf-8")
        (english / "00-index.md").write_text(
            "---\nlang: en\ntranslation_key: 课程 空格/00-目录.md\n---\n",
            encoding="utf-8",
        )
        source = textwrap.dedent(body).lstrip()
        test_path.write_text(source, encoding="utf-8")
        counterpart.write_text(source, encoding="utf-8")
        return test_path

    def run_cli(self, *extra: str, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
        report = self.root / "artifacts" / "report.json"
        summary = self.root / "artifacts" / "summary.md"
        command = [
            sys.executable,
            str(RUNNER),
            "--root",
            str(self.root),
            "--classification",
            str(self.classification),
            "--report",
            str(report),
            "--summary",
            str(summary),
            *extra,
        ]
        return subprocess.run(
            command,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            timeout=20,
            check=False,
        )

    def test_root_cli_discovers_unicode_path_and_runs_in_test_directory(self) -> None:
        test_path = self.write_course_test(
            """
            from pathlib import Path
            import unittest

            class WorkingDirectoryTest(unittest.TestCase):
                def test_cwd_is_the_test_directory(self):
                    self.assertEqual(Path.cwd(), Path(__file__).parent)

            if __name__ == "__main__":
                unittest.main()
            """
        )

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 0, completed.stderr)
        report = json.loads((self.root / "artifacts" / "report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["summary"], {"passed": 1, "failed": 0, "timeout": 0, "excluded": 0, "invalid": 0})
        self.assertEqual(report["results"][0]["test_path"], test_path.relative_to(self.root).as_posix())
        self.assertEqual(report["results"][0]["status"], "passed")
        self.assertIn("课程 空格", (self.root / "artifacts" / "summary.md").read_text(encoding="utf-8"))
        self.assertIn("Python", completed.stdout)
        self.assertIn(test_path.relative_to(self.root).as_posix(), completed.stdout)
        self.assertIn("passed=1", completed.stdout)

    def test_timeout_fails_the_cli_and_is_machine_readable(self) -> None:
        self.write_course_test(
            """
            import time
            import unittest

            class SlowTest(unittest.TestCase):
                def test_slow(self):
                    time.sleep(2)
            """
        )

        completed = self.run_cli("--timeout", "0.05")

        self.assertEqual(completed.returncode, 1)
        report = json.loads((self.root / "artifacts" / "report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["summary"]["timeout"], 1)
        self.assertEqual(report["results"][0]["status"], "timeout")
        self.assertIn("0.05", report["results"][0]["failure_summary"])

    def test_tier_b_candidate_is_reported_without_execution(self) -> None:
        test_path = self.write_course_test(
            """
            import unittest

            class MustNotRun(unittest.TestCase):
                def test_no(self):
                    raise AssertionError("excluded test executed")
            """
        )
        relative_path = test_path.relative_to(self.root).as_posix()
        self.classification.write_text(
            json.dumps(
                {
                    "version": 1,
                    "entries": {
                        relative_path: {
                            "tier": "B",
                            "reason": "requires a live third-party service",
                        }
                    },
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 0, completed.stderr)
        report = json.loads((self.root / "artifacts" / "report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["summary"]["excluded"], 1)
        self.assertEqual(report["results"][0]["tier"], "B")
        self.assertEqual(report["results"][0]["status"], "excluded")
        self.assertEqual(report["results"][0]["exclusion_reason"], "requires a live third-party service")

    def test_exported_example_library_keeps_its_english_counterpart_and_scope(self) -> None:
        relative = Path("content/example-projects/zh-CN/nanobot/examples/plugin/tests/test_tool.py")
        test_path = self.root / relative
        counterpart = self.root / "content/example-projects/en/nanobot/examples/plugin/tests/test_tool.py"
        test_path.parent.mkdir(parents=True)
        counterpart.parent.mkdir(parents=True)
        source = "raise AssertionError('Tier B example must not execute')\n"
        test_path.write_text(source, encoding="utf-8")
        counterpart.write_text(source, encoding="utf-8")
        self.classification.write_text(
            json.dumps({
                "version": 1,
                "entries": {
                    relative.as_posix(): {"tier": "B", "reason": "requires the adjacent nanobot source tree"}
                },
            }),
            encoding="utf-8",
        )

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 0, completed.stderr)
        report = json.loads((self.root / "artifacts" / "report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["summary"], {"passed": 0, "failed": 0, "timeout": 0, "excluded": 1, "invalid": 0})
        self.assertEqual(report["results"][0]["course"], "nanobot")

    def test_unknown_tier_fails_closed(self) -> None:
        test_path = self.write_course_test("import unittest\n")
        relative_path = test_path.relative_to(self.root).as_posix()
        self.classification.write_text(
            json.dumps(
                {"version": 1, "entries": {relative_path: {"tier": "unknown"}}},
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

        completed = self.run_cli()

        self.assertNotEqual(completed.returncode, 0)
        self.assertIn("Invalid tier", completed.stderr)

    def test_child_environment_hides_credentials_and_redirects_home_and_temp(self) -> None:
        self.write_course_test(
            """
            import os
            from pathlib import Path
            import unittest

            class IsolatedEnvironmentTest(unittest.TestCase):
                def test_environment(self):
                    self.assertNotIn("DEMO_API_KEY", os.environ)
                    self.assertNotIn("DEMO_DATABASE_URL", os.environ)
                    self.assertNotIn("DEMO_PAT", os.environ)
                    self.assertEqual(os.environ["COURSE_TEST_ISOLATED"], "1")
                    home = Path(os.environ["HOME"])
                    self.assertTrue(home.is_dir())
                    self.assertEqual(os.environ["HOME"], os.environ["USERPROFILE"])
                    self.assertEqual(os.environ["TMP"], os.environ["TEMP"])
                    self.assertTrue(Path(os.environ["APPDATA"]).is_relative_to(home))
                    self.assertTrue(Path(os.environ["LOCALAPPDATA"]).is_relative_to(home))
            """
        )
        env = {
            **os.environ,
            "APPDATA": "C:\\real-profile\\roaming",
            "LOCALAPPDATA": "C:\\real-profile\\local",
            "DEMO_API_KEY": "must-not-reach-child",
            "DEMO_DATABASE_URL": "must-not-reach-child",
            "DEMO_PAT": "must-not-reach-child",
        }

        completed = self.run_cli(env=env)

        self.assertEqual(completed.returncode, 0, completed.stderr)

    def test_external_network_is_denied_before_dns_resolution(self) -> None:
        self.write_course_test(
            """
            import asyncio
            import socket
            import subprocess
            import unittest

            class NetworkBoundaryTest(unittest.TestCase):
                def test_external_dns_is_denied(self):
                    self.assertTrue(callable(asyncio.run))
                    with self.assertRaisesRegex(PermissionError, "network access denied"):
                        socket.getaddrinfo("example.com", 443)
                    with self.assertRaisesRegex(PermissionError, "network access denied"):
                        socket.gethostbyname("example.com")
                    if hasattr(socket, "AF_UNIX"):
                        local = socket.socket(socket.AF_UNIX)
                        self.addCleanup(local.close)
                        with self.assertRaisesRegex(PermissionError, "network access denied"):
                            local.connect("ignored.sock")
                    with self.assertRaisesRegex(PermissionError, "external process denied"):
                        subprocess.run(["curl", "https://example.com"], check=False)
            """
        )

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 0, completed.stderr)

    def test_exact_loopback_exception_still_denies_external_dns(self) -> None:
        test_path = self.write_course_test(
            """
            import socket
            import unittest

            class LoopbackBoundaryTest(unittest.TestCase):
                def test_loopback_only(self):
                    server = socket.socket()
                    self.addCleanup(server.close)
                    server.bind(("127.0.0.1", 0))
                    server.listen(1)
                    client = socket.socket()
                    self.addCleanup(client.close)
                    client.connect(server.getsockname())
                    accepted, _ = server.accept()
                    accepted.close()
                    with self.assertRaisesRegex(PermissionError, "network access denied"):
                        socket.getaddrinfo("example.com", 443)
            """
        )
        relative_path = test_path.relative_to(self.root).as_posix()
        self.classification.write_text(
            json.dumps(
                {
                    "version": 1,
                    "entries": {
                        relative_path: {
                            "tier": "A",
                            "network": "loopback",
                        }
                    },
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 0, completed.stderr)

    def test_failure_propagates_without_leaking_the_absolute_repo_path(self) -> None:
        self.write_course_test(
            """
            import unittest

            class FailingTest(unittest.TestCase):
                def test_failure(self):
                    self.assertEqual("actual", "expected")
            """
        )

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 1)
        report = json.loads((self.root / "artifacts" / "report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["summary"]["failed"], 1)
        failure = report["results"][0]["failure_summary"]
        self.assertIn("actual", failure)
        self.assertNotIn(str(self.root), failure)
        self.assertNotIn(str(Path.home()), failure)

    def test_missing_english_test_resource_is_invalid(self) -> None:
        self.write_course_test(
            """
            import unittest

            class PassingTest(unittest.TestCase):
                def test_ok(self):
                    self.assertTrue(True)
            """
        )
        (self.root / "content" / "example-resources" / "en" / "course-space" / "examples" / "test_ok.py").unlink()

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 1)
        report = json.loads((self.root / "artifacts" / "report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["summary"]["invalid"], 1)
        self.assertIn("English", report["results"][0]["failure_summary"])

    def test_orphan_english_test_resource_is_invalid(self) -> None:
        self.write_course_test(
            """
            import unittest

            class PassingTest(unittest.TestCase):
                def test_ok(self):
                    self.assertTrue(True)
            """
        )
        orphan = self.root / "content" / "example-resources" / "en" / "course-space" / "examples" / "test_orphan.py"
        orphan.write_text("# no Chinese source counterpart\n", encoding="utf-8")

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 1)
        report = json.loads((self.root / "artifacts" / "report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["summary"]["invalid"], 1)
        orphan_result = next(
            result for result in report["results"]
            if result["test_path"] == orphan.relative_to(self.root).as_posix()
        )
        self.assertIn("no Chinese source", orphan_result["failure_summary"])

    def test_bilingual_dependency_manifests_must_match_semantically(self) -> None:
        test_path = self.write_course_test(
            """
            import unittest

            class PassingTest(unittest.TestCase):
                def test_ok(self):
                    self.assertTrue(True)
            """
        )
        source_manifest = test_path.parent / "requirements.txt"
        english_manifest = self.root / "content" / "example-resources" / "en" / "course-space" / "examples" / "requirements.txt"
        source_manifest.write_text("alpha==1\nbeta==2\n", encoding="utf-8")
        english_manifest.write_text("# localized comment\nbeta==2\nalpha==1\n", encoding="utf-8")
        self.assertEqual(self.run_cli().returncode, 0)

        english_manifest.write_text("alpha==1\nbeta==3\n", encoding="utf-8")
        completed = self.run_cli()

        self.assertEqual(completed.returncode, 1)
        report = json.loads((self.root / "artifacts" / "report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["summary"]["invalid"], 1)
        self.assertIn("dependency manifest", report["results"][0]["failure_summary"])

    def test_bilingual_test_structure_rejects_behavior_drift(self) -> None:
        self.write_course_test(
            """
            import unittest

            class PassingTest(unittest.TestCase):
                def test_ok(self):
                    self.assertTrue(True)
            """
        )
        counterpart = self.root / "content" / "example-resources" / "en" / "course-space" / "examples" / "test_ok.py"
        counterpart.write_text(counterpart.read_text(encoding="utf-8").replace("assertTrue", "assertFalse"), encoding="utf-8")

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 1)
        report = json.loads((self.root / "artifacts" / "report.json").read_text(encoding="utf-8"))
        self.assertIn("test structure", report["results"][0]["failure_summary"])

    def test_bilingual_test_structure_allows_localized_strings(self) -> None:
        self.write_course_test(
            """
            import unittest

            class PassingTest(unittest.TestCase):
                def test_ok(self):
                    self.assertEqual("中文", "中文")
            """
        )
        counterpart = self.root / "content" / "example-resources" / "en" / "course-space" / "examples" / "test_ok.py"
        counterpart.write_text(counterpart.read_text(encoding="utf-8").replace("中文", "English"), encoding="utf-8")

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 0, completed.stderr)

    def test_localized_structure_exception_requires_a_reason(self) -> None:
        test_path = self.write_course_test(
            """
            import unittest

            class PassingTest(unittest.TestCase):
                def test_ok(self):
                    self.assertTrue(True)
            """
        )
        counterpart = self.root / "content" / "example-resources" / "en" / "course-space" / "examples" / "test_ok.py"
        counterpart.write_text(counterpart.read_text(encoding="utf-8").replace("assertTrue", "assertFalse"), encoding="utf-8")
        relative_path = test_path.relative_to(self.root).as_posix()
        self.classification.write_text(
            json.dumps(
                {"version": 1, "entries": {relative_path: {"tier": "A", "english_structure": "localized"}}},
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

        completed = self.run_cli()

        self.assertNotEqual(completed.returncode, 0)
        self.assertIn("requires a reason", completed.stderr)

    def test_explicit_non_python_candidate_is_in_the_exclusion_report(self) -> None:
        candidate = self.root / "content" / "example-resources" / "zh-CN" / "课程 空格" / "examples" / "run-lab.sh"
        candidate.parent.mkdir(parents=True, exist_ok=True)
        candidate.write_text("#!/usr/bin/env bash\n", encoding="utf-8")
        relative_path = candidate.relative_to(self.root).as_posix()
        self.classification.write_text(
            json.dumps(
                {
                    "version": 1,
                    "entries": {
                        relative_path: {
                            "tier": "B",
                            "reason": "Linux-only shell lab",
                        }
                    },
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

        completed = self.run_cli()

        self.assertEqual(completed.returncode, 0, completed.stderr)
        report = json.loads((self.root / "artifacts" / "report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["summary"]["excluded"], 1)
        self.assertEqual(report["results"][0]["test_path"], relative_path)

    def test_requirements_only_collects_exact_tier_a_pins(self) -> None:
        test_path = self.write_course_test(
            """
            import unittest

            class PassingTest(unittest.TestCase):
                def test_ok(self):
                    self.assertTrue(True)
            """
        )
        (test_path.parent / "requirements.txt").write_text(
            "# direct test dependency\nexample-package==1.2.3\n",
            encoding="utf-8",
        )
        requirements = self.root / "artifacts" / "requirements.txt"

        completed = self.run_cli(
            "--requirements-output",
            str(requirements),
            "--requirements-only",
        )

        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertEqual(requirements.read_text(encoding="utf-8"), "example-package==1.2.3\n")
        self.assertFalse((self.root / "artifacts" / "report.json").exists())

    def test_stdlib_test_can_ignore_a_sibling_dependency_manifest(self) -> None:
        test_path = self.write_course_test(
            """
            import unittest

            class PassingTest(unittest.TestCase):
                def test_ok(self):
                    self.assertTrue(True)
            """
        )
        (test_path.parent / "requirements.txt").write_text("requests>=2.33,<3\n", encoding="utf-8")
        relative_path = test_path.relative_to(self.root).as_posix()
        self.classification.write_text(
            json.dumps(
                {
                    "version": 1,
                    "entries": {
                        relative_path: {
                            "tier": "A",
                            "requirements": [],
                        }
                    },
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        requirements = self.root / "artifacts" / "requirements.txt"

        completed = self.run_cli(
            "--requirements-output",
            str(requirements),
            "--requirements-only",
        )

        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertEqual(requirements.read_text(encoding="utf-8"), "")

    def test_wildcard_requirement_is_not_an_exact_tier_a_pin(self) -> None:
        test_path = self.write_course_test("import unittest\n")
        (test_path.parent / "requirements.txt").write_text("example-package==1.*\n", encoding="utf-8")
        requirements = self.root / "artifacts" / "requirements.txt"

        completed = self.run_cli(
            "--requirements-output",
            str(requirements),
            "--requirements-only",
        )

        self.assertNotEqual(completed.returncode, 0)
        self.assertIn("must be exact", completed.stderr)


if __name__ == "__main__":
    unittest.main()
