import json
from pathlib import Path
import stat
import tempfile
import unittest
import warnings
import zipfile
from unittest.mock import patch
import unpack


class UnpackTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.zip = self.root / "wrapped-site.zip"
        self.output = self.root / "site"

    def bundle(self, extra=None, manifest_version=1):
        files = {"index.html": b"<h1>Demo Wrapped</h1>", "wrapped.json": json.dumps({"app": "github-wrapped-published", "format": 1}).encode()}
        files.update(extra or {})
        manifest = {"format": manifest_version, "entries": [{"path": k, "bytes": len(v)} for k, v in files.items()]}
        with zipfile.ZipFile(self.zip, "w", zipfile.ZIP_DEFLATED) as archive:
            for name, content in files.items():
                archive.writestr(name, content)
            archive.writestr("manifest.json", json.dumps(manifest))

    def test_valid_bundle(self):
        self.bundle({"images/square-01-summary.png": b"png", "video.mp4": b"video"})
        unpack.unpack(self.zip, self.output)
        self.assertEqual((self.output / "video.mp4").read_bytes(), b"video")

    def test_unsafe_paths(self):
        for name in ("../escape", "/absolute", r"images\escape.png", ".github/workflows/pwn.yml", "tools/pwn.py", "images/../escape.png", "other.js"):
            with self.subTest(name=name):
                self.bundle({name: b"bad"})
                with self.assertRaises(ValueError):
                    unpack.unpack(self.zip, self.output)
                self.assertFalse(self.output.exists())

    def test_duplicate(self):
        self.bundle()
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            with zipfile.ZipFile(self.zip, "a") as archive:
                archive.writestr("index.html", "other")
        with self.assertRaises(ValueError):
            unpack.unpack(self.zip, self.output)

    def test_symlink(self):
        self.bundle()
        with zipfile.ZipFile(self.zip, "a") as archive:
            info = zipfile.ZipInfo("video.mp4")
            info.create_system = 3
            info.external_attr = (stat.S_IFLNK | 0o777) << 16
            archive.writestr(info, "../secret")
        with self.assertRaises(ValueError):
            unpack.unpack(self.zip, self.output)

    def test_limits_and_version(self):
        self.bundle()
        for limit in ("MAX_ZIP", "MAX_EXPANDED", "MAX_JSON", "MAX_ENTRIES"):
            with self.subTest(limit=limit), patch.object(unpack, limit, 1), self.assertRaises(ValueError):
                unpack.unpack(self.zip, self.output)
        self.bundle(manifest_version=2)
        with self.assertRaises(ValueError):
            unpack.unpack(self.zip, self.output)

    def test_manifest_mismatch(self):
        self.bundle()
        with zipfile.ZipFile(self.zip, "a") as archive:
            archive.writestr("video.mp4", b"undeclared")
        with self.assertRaises(ValueError):
            unpack.unpack(self.zip, self.output)


if __name__ == "__main__":
    unittest.main()
