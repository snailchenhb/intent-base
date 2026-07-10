#!/usr/bin/env python3
"""Write version_manifest.json beside a Chromium chrome.exe (F-011).

Usage:
  python tools/gen_chromium_version_manifest.py --chrome path/to/chrome.exe
  python tools/gen_chromium_version_manifest.py --version-file path/to/VERSION

If --version-file is omitted, reads ../../src/chrome/VERSION relative to this
script when present.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path


def parse_version_file(text: str) -> tuple[int, str]:
    major = None
    build = None
    patch = 0
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("MAJOR="):
            major = int(line.split("=", 1)[1])
        elif line.startswith("BUILD="):
            build = int(line.split("=", 1)[1])
        elif line.startswith("PATCH="):
            patch = int(line.split("=", 1)[1])
    if major is None or build is None:
        raise ValueError("VERSION file must contain MAJOR= and BUILD=")
    full = f"{major}.0.{build}.{patch}"
    return major, full


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--chrome", type=Path, help="Path to chrome.exe")
    parser.add_argument("--version-file", type=Path, help="Chromium VERSION file")
    args = parser.parse_args()

    version_file = args.version_file
    if version_file is None:
        candidate = Path(__file__).resolve().parents[2] / "src" / "chrome" / "VERSION"
        if candidate.is_file():
            version_file = candidate

    if version_file is None or not version_file.is_file():
        print("error: provide --version-file or ensure src/chrome/VERSION exists", file=sys.stderr)
        return 1

    major, full = parse_version_file(version_file.read_text(encoding="utf-8"))
    manifest = {"major": major, "full": full}

    if args.chrome:
        out = args.chrome.parent / "version_manifest.json"
    else:
        out = Path("runtime/bin/chromium/version_manifest.json")

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {out} -> {manifest}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
