"""Mock system calls to test both project initializers without changing Linux users."""
import os
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import Mock, patch

SETUP = Path(__file__).resolve().parents[1] / "科研集群学习站/实验环境/setup"
ALLOWED = ("HPC-Lab", "HPC-Lab-ReleaseTest")


class InitReached(Exception):
    """Stop just before the guest would create the private project registry."""


class ProjectInit(unittest.TestCase):
    def call_init(self, distro):
        main = runpy.run_path(str(SETUP / "hpc-project"))["main"]
        registry = Mock()
        registry.mkdir.side_effect = InitReached
        with (
            patch.dict(main.__globals__, {"STATE": registry}),
            patch.dict(os.environ, {"WSL_DISTRO_NAME": distro}),
            patch.object(sys, "argv", ["hpc-project", "_init"]),
            patch.object(os, "umask"),
            patch.object(os, "geteuid", return_value=0),
            patch.object(os, "uname", return_value=Mock(release="linux-microsoft-WSL2")),
            patch.object(Path, "read_text", return_value="ClusterName=hpc-lab\n"),
            patch.object(Path, "is_file", return_value=True),
        ):
            main()

    def test_default_and_isolated_can_initialize_projects(self):
        for name in ALLOWED:
            with self.subTest(distro=name), self.assertRaises(InitReached):
                self.call_init(name)

    def test_other_distributions_cannot_initialize_projects(self):
        for name in ("Ubuntu", "HPC-Lab-Other", "", "HPC-Lab-ReleaseTest-copy"):
            with self.subTest(distro=name), self.assertRaisesRegex(RuntimeError, "wrong distro"):
                self.call_init(name)

    def test_bootstrap_scripts_agree_on_distribution_names(self):
        for script in SETUP.rglob("*.sh"):
            body = script.read_text(encoding="utf-8")
            if "WSL_DISTRO_NAME" in body:
                for name in ALLOWED:
                    with self.subTest(file=script.name, distro=name):
                        self.assertIn(name, body)
