"""Validate a Wrapped publishing ZIP before extracting static files, never executable tooling."""
import json
from pathlib import Path
import re
import stat
import sys
import zipfile

MAX_ZIP = 90 * 1024 * 1024
MAX_EXPANDED = 150 * 1024 * 1024
MAX_JSON = 5 * 1024 * 1024
MAX_ENTRIES = 500
IMAGE = re.compile(r"images/[a-z0-9-]+\.png")


def allowed(name):
    return name in {"index.html", "wrapped.json", "manifest.json", "video.mp4", "video.webm"} or IMAGE.fullmatch(name) is not None


def unpack(source, destination):
    source, destination = Path(source), Path(destination)
    if not source.is_file():
        raise ValueError("Add wrapped-site.zip to the repository root, commit, and push.")
    if source.stat().st_size > MAX_ZIP:
        raise ValueError("ZIP exceeds 90 MiB. Export without video or use a smaller video.")
    if destination.exists():
        raise ValueError("Output directory already exists; choose a fresh output directory.")
    with zipfile.ZipFile(source) as archive:
        infos = archive.infolist()
        if not 3 <= len(infos) <= MAX_ENTRIES:
            raise ValueError("Invalid number of archive entries.")
        names = set()
        expanded = 0
        for info in infos:
            name = info.filename
            mode = stat.S_IFMT(info.external_attr >> 16)
            if name != info.orig_filename or not allowed(name) or name.casefold() in names:
                raise ValueError("Unexpected or duplicate archive path.")
            if mode not in (0, stat.S_IFREG) or info.is_dir() or info.flag_bits & 1:
                raise ValueError("Only unencrypted regular files are allowed.")
            if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                raise ValueError("Unsupported archive compression.")
            names.add(name.casefold())
            expanded += info.file_size
            if expanded > MAX_EXPANDED:
                raise ValueError("Expanded archive exceeds 150 MiB.")
            if name in {"index.html", "manifest.json", "wrapped.json"} and info.file_size > MAX_JSON:
                raise ValueError("HTML or JSON exceeds 5 MiB.")
        if not {"index.html", "manifest.json", "wrapped.json"} <= names:
            raise ValueError("Missing required publishing files.")
        if {"video.mp4", "video.webm"} <= names:
            raise ValueError("Only one video is supported.")
        manifest = json.loads(archive.read("manifest.json"))
        if not isinstance(manifest, dict) or set(manifest) != {"format", "entries"} or type(manifest["format"]) is not int or manifest["format"] != 1:
            raise ValueError("Unsupported manifest.")
        entries = manifest["entries"]
        if not isinstance(entries, list) or len(entries) != len(infos) - 1:
            raise ValueError("Manifest must describe every file except itself.")
        declared = {}
        for entry in entries:
            if not isinstance(entry, dict) or set(entry) != {"path", "bytes"}:
                raise ValueError("Invalid manifest entry.")
            path, size = entry["path"], entry["bytes"]
            if not isinstance(path, str) or not allowed(path) or path == "manifest.json" or path in declared or type(size) is not int or size < 0:
                raise ValueError("Invalid manifest path or size.")
            declared[path] = size
        actual = {info.filename: info.file_size for info in infos if info.filename != "manifest.json"}
        if declared != actual:
            raise ValueError("Manifest does not match the archive.")
        snapshot = json.loads(archive.read("wrapped.json"))
        if not isinstance(snapshot, dict) or snapshot.get("app") != "github-wrapped-published" or type(snapshot.get("format")) is not int or snapshot["format"] != 1:
            raise ValueError("Not a supported Wrapped publication.")
        # Reading every bounded entry verifies CRCs before any output is created.
        files = {info.filename: archive.read(info) for info in infos}
    destination.mkdir(parents=True)
    for name, content in files.items():
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)


if __name__ == "__main__":
    try:
        if len(sys.argv) != 3:
            raise ValueError("Usage: python tools/unpack.py wrapped-site.zip NEW_OUTPUT_DIRECTORY")
        unpack(sys.argv[1], sys.argv[2])
    except (ValueError, OSError, zipfile.BadZipFile, UnicodeError) as error:
        print(f"Cannot publish: {error}", file=sys.stderr)
        sys.exit(1)
